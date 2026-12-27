"""One short battery read per Bluetooth headset connection, outside GNOME Shell."""
import socket
import struct
import time
from threading import Event
from uuid import UUID

import dbus
from gi.repository import GLib

DEVICE = 'org.bluez.Device1'
BATTERY = 'org.bluez.Battery1'
FAST_PAIR = 'df21fe2c-2515-4fdb-8886-f12c4d67927c'
OPPO = ('0000079a-d102-11e1-9b23-00025b00a5a5', '00001107-d102-11e1-9b23-00025b00a5a5')
PARTS = ('left', 'right', 'case')
# Linux bluetooth.h values for Python releases predating the named constants.
SOL_BLUETOOTH = getattr(socket, 'SOL_BLUETOOTH', 274)
BT_SECURITY = getattr(socket, 'BT_SECURITY', 4)
BT_SECURITY_MEDIUM = getattr(socket, 'BT_SECURITY_MEDIUM', 2)


def channel_for(address, service):
    # SDP ServiceSearchAttributeRequest for just this service's ProtocolDescriptorList.
    query = bytes.fromhex('35 11 1c') + UUID(service).bytes + bytes.fromhex('01 00 35 03 09 00 04 00')
    with socket.socket(socket.AF_BLUETOOTH, socket.SOCK_SEQPACKET, socket.BTPROTO_L2CAP) as sdp:
        sdp.settimeout(.8)
        sdp.connect((address, 1))
        sdp.sendall(struct.pack('>BHH', 6, 1, len(query)) + query)
        reply = sdp.recv(512)
    if len(reply) < 8 or reply[:3] != b'\x07\x00\x01':
        return None
    size = int.from_bytes(reply[5:7], 'big')
    attrs = reply[7:7+size]
    # UUID16 RFCOMM, followed by the unsigned 8-bit server channel.
    marker = attrs.find(b'\x19\x00\x03\x08')
    if marker >= 0 and marker + 4 < len(attrs) and 1 <= attrs[marker+4] <= 30:
        return attrs[marker+4]
    return None


def battery_message(data, fast_pair):
    """Decode a possibly partial stream. Skip unrelated startup messages."""
    while data:
        if fast_pair:
            if len(data) < 4:
                break
            length = int.from_bytes(data[2:4], 'big')
            if len(data) < 4 + length:
                break
            if data[:2] == b'\x03\x03' and length == 3:
                return {key: raw & 127 for key, raw in zip(PARTS, data[4:7]) if raw & 127 <= 100}
            data = data[4+length:]
        else:
            if data[0] != 0xaa or len(data) < 3:
                break
            length = data[1]
            start = 2
            if length & 128:
                length = (length & 127) | (data[2] << 7)
                start = 3
            frame = data[start:start+length]
            if len(frame) < length:
                break
            data = data[start+length:]
            if len(frame) < 9 or frame[2:4] != b'\x06\x81' or frame[7] != 0:
                continue
            count = frame[8]
            if len(frame) == 9 + 2*count:
                # OPPO reports zero for unavailable components, e.g. a closed case.
                return {PARTS[part-1]: raw & 127 for part, raw in zip(frame[9::2], frame[10::2])
                        if 1 <= part <= 3 and 0 < raw & 127 <= 100}
    return {}


def read_cells(address, services, cancelled):
    # Wire formats documented by QuickBuds in docs/OPPO-PROTOCOL.md. Prefer
    # the independent, receive-only Fast Pair stream when QuickBuds is running.
    for service in (FAST_PAIR, *OPPO):
        if service not in services or cancelled.is_set():
            continue
        try:
            channel = channel_for(address, service)
            if not channel or cancelled.is_set():
                continue
            with socket.socket(socket.AF_BLUETOOTH, socket.SOCK_STREAM, socket.BTPROTO_RFCOMM) as link:
                link.setsockopt(SOL_BLUETOOTH, BT_SECURITY, bytes([BT_SECURITY_MEDIUM, 0]))
                link.settimeout(1)
                link.connect((address, channel))
                if cancelled.is_set():
                    return {}
                if service != FAST_PAIR:
                    link.sendall(bytes.fromhex('aa 07 00 00 06 01 f0 00 00'))  # Read battery
                deadline = time.monotonic() + 1.1
                data = b''
                while len(data) < 4096 and not cancelled.is_set():
                    remaining = deadline - time.monotonic()
                    if remaining <= 0:
                        break
                    link.settimeout(remaining)
                    chunk = link.recv(512)
                    if not chunk:
                        break
                    data += chunk
                    levels = battery_message(data, service == FAST_PAIR)
                    if levels:
                        return levels
        except OSError:
            continue
    return {}


class Headsets:
    def __init__(self, bus, workers, publish):
        self.bus = bus
        self.workers = workers
        self.publish = publish
        self.pending = {}
        self.active = None
        self.serial = 0
        for interface in (DEVICE, BATTERY):
            bus.add_signal_receiver(self.changed, 'PropertiesChanged', 'org.freedesktop.DBus.Properties',
                                    bus_name='org.bluez', arg0=interface, path_keyword='path')
        bus.add_signal_receiver(self.added, 'InterfacesAdded', 'org.freedesktop.DBus.ObjectManager',
                                bus_name='org.bluez')
        bus.add_signal_receiver(self.removed, 'InterfacesRemoved', 'org.freedesktop.DBus.ObjectManager',
                                bus_name='org.bluez')

    def added(self, path, interfaces):
        if interfaces.get(DEVICE, {}).get('Connected'):
            self.changed(DEVICE, interfaces[DEVICE], [], path)
        if BATTERY in interfaces:
            self.level(path, interfaces[BATTERY])

    def removed(self, path, interfaces):
        if DEVICE in interfaces:
            self.disconnect(path)

    def changed(self, interface, changes, invalidated, path):
        if interface == BATTERY:
            self.level(path, changes)
        elif 'Connected' in changes:
            if not changes['Connected']:
                self.disconnect(path)
            elif path not in self.pending and path != self.active:
                token = object()
                self.pending[path] = token
                self.properties(path, DEVICE, lambda props: self.connected(path, token, props))

    def properties(self, path, interface, callback):
        self.bus.call_async('org.bluez', path, 'org.freedesktop.DBus.Properties', 'GetAll',
                            's', (interface,), callback, lambda error: callback({}), timeout=2)

    def connected(self, path, token, props):
        if self.pending.get(path) is not token:
            return
        del self.pending[path]
        if not props.get('Connected') or props.get('Icon') not in ('audio-headset', 'audio-headphones'):
            return
        self.disconnect(self.active)
        self.active = path
        self.serial += 1
        self.started = time.monotonic()
        self.cancelled = Event()
        self.publish('headset', dict(event='connect', id=self.serial,
                                     name=str(props.get('Alias') or props.get('Name') or 'Headphones')))
        serial = self.serial
        self.properties(path, BATTERY, lambda battery: self.level(path, battery) if serial == self.serial else None)
        services = set(props.get('UUIDs', ()))
        if props.get('Paired') and props.get('Address') and services.intersection((FAST_PAIR, *OPPO)):
            task = self.workers.submit(read_cells, str(props['Address']), services, self.cancelled)
            task.add_done_callback(lambda done: GLib.idle_add(self.cells, serial, done))

    def cells(self, serial, task):
        if self.active and serial == self.serial and not task.exception() and task.result():
            self.publish('headset', dict(event='levels', id=serial, **task.result()))
        return False

    def level(self, path, battery):
        value = battery.get('Percentage')
        if path == self.active and time.monotonic() - self.started < 5.5 and value is not None and 0 <= value <= 100:
            self.publish('headset', dict(event='levels', id=self.serial, battery=int(value)))

    def disconnect(self, path):
        self.pending.pop(path, None)
        if path and path == self.active:
            self.cancelled.set()
            self.publish('headset', dict(event='disconnect', id=self.serial))
            self.active = None
