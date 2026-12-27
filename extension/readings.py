#!/usr/bin/python3
"""Single per-session data source for Luma. Only the Shell can request readings."""
import ctypes
import json
import os
import re
import selectors
import shutil
import socket
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import dbus
import dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib
try:
    import psutil
except (ImportError, OSError):
    # A package removed after installation must not take down unrelated widgets.
    psutil = None
from earbuds import Headsets
from providers import Graphics, find_codex
from claude_usage import CONNECTION, claude

NAME = 'org.gnome.Shell.Extensions.Luma'
PATH = '/org/gnome/Shell/Extensions/Luma'
PERIOD = {'cpu': 1, 'cores': 1, 'ram': 1, 'gpu': 1, 'top': 2, 'top-cpu': 2, 'top-ram': 2,
          'disk': 10, 'ip': 10, 'codex': 300, 'claude': 15, 'displays': 60}


def cpu_totals(times):
    return (sum(times) - getattr(times, 'guest', 0) - getattr(times, 'guest_nice', 0),
            times.idle + getattr(times, 'iowait', 0))


def interval_percent(old, new):
    total = new[0] - old[0]
    if total <= 0:
        return None
    return max(0, min(100, round(100 * (1 - (new[1] - old[1]) / total))))


def usage(reply):
    by_id = reply.get('rateLimitsByLimitId') or {}
    data = by_id.get('codex') or reply.get('rateLimits') or {}
    rows = []
    for key in ('primary', 'secondary'):
        src = data.get(key)
        if not src or not isinstance(src.get('usedPercent'), (int, float)):
            continue
        rows.append({'used': round(src['usedPercent']), 'minutes': src.get('windowDurationMins'),
                     'reset': src.get('resetsAt')})
    if not rows:
        raise ValueError('No limit window')
    plan = data.get('planType')
    if plan in ('free', 'plus', 'pro', 'team', 'business', 'enterprise', 'edu'):
        rows[0]['badge'] = plan.title()
    return rows


def codex():
    cli = find_codex()
    if not cli:
        return None
    env = os.environ.copy()
    # npm wrappers often use /usr/bin/env node. Use the same Node installation.
    env['PATH'] = os.path.dirname(cli) + os.pathsep + env.get('PATH',os.defpath)
    # Only request the supported account limit summary. No token files or chat logs.
    with subprocess.Popen([cli, 'app-server', '--listen', 'stdio://'],
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          cwd='/', env=env, bufsize=0) as server, selectors.DefaultSelector() as poll:
        def send(method, params, ident=None):
            msg = dict(method=method, params=params)
            if ident:
                msg['id'] = ident
            server.stdin.write((json.dumps(msg) + '\n').encode())
        try:
            poll.register(server.stdout, selectors.EVENT_READ)
            send('initialize', {'clientInfo': {'name': 'luma', 'title': 'Luma', 'version': '1.0'}}, 1)
            end = time.monotonic() + 12
            buf = b''
            while time.monotonic() < end and poll.select(max(0, end - time.monotonic())):
                chunk = os.read(server.stdout.fileno(), 65536)
                if not chunk:
                    break
                buf += chunk
                while b'\n' in buf:
                    line, buf = buf.split(b'\n', 1)
                    message = json.loads(line)
                    if message.get('id') == 1:
                        send('initialized', {})
                        send('account/rateLimits/read', {}, 2)
                    elif message.get('id') == 2:
                        return usage(message.get('result') or {})
            raise TimeoutError()
        finally:
            server.terminate()
            try:
                server.wait(1)
            except subprocess.TimeoutExpired:
                server.kill()


def rank_processes(groups):
    ordered = sorted(groups.items(), key=lambda entry: (-entry[1], entry[0]))
    return [[name, round(value)] for name, value in ordered if round(value) > 0][:4]


def process_cpu():
    def collect():
        table = {}
        for p in psutil.process_iter():
            try:
                with p.oneshot():
                    t = p.cpu_times()
                    table[(p.pid, p.create_time())] = (p.name(), t.user + t.system)
            except (OSError, psutil.Error):
                continue
        return table
    first = collect()
    start = time.monotonic()
    time.sleep(.28)
    last = collect()
    dt = max(.01, time.monotonic() - start)
    groups = {}
    for key, (name, now) in last.items():
        activity = max(0, now - first.get(key, ('', now))[1]) * 100 / dt
        groups[name] = groups.get(name, 0) + activity
    return rank_processes(groups)


def process_memory():
    groups = {}
    for p in psutil.process_iter():
        try:
            with p.oneshot():
                name, rss = p.name(), p.memory_info().rss
        except (OSError, psutil.Error):
            continue
        groups[name] = groups.get(name, 0) + rss / 2**20
    return rank_processes(groups)


def disk_usage():
    usage = shutil.disk_usage(Path.home())
    return round(100 * usage.used / (usage.used + usage.free))


def memory():
    mem = psutil.virtual_memory()
    return round(mem.percent), dict(total=mem.total, available=mem.available)


def addresses():
    stats = psutil.net_if_stats()
    return [[nic, a.address] for nic, addrs in psutil.net_if_addrs().items()
            if nic in stats and stats[nic].isup for a in addrs if
            a.family == socket.AF_INET and not a.address.startswith('127.')][:5]


def command(*args, timeout=6):
    return subprocess.check_output(args, timeout=timeout, text=True, stderr=subprocess.DEVNULL,
                                   env={**os.environ, 'LC_ALL': 'C'})


def monitor_buses(result):
    matches = {}
    for block in re.split(r'\n\s*\n', result):
        connector = re.search(r'DRM connector:\s+card\d+-(\S+)', block)
        bus = re.search(r'/dev/i2c-(\d+)', block)
        if re.match(r'^\s*Display \d+', block) and connector and bus:
            matches[connector[1]] = bus[1]
    return matches


def displays():
    result = []
    for connector, bus in monitor_buses(command('ddcutil', 'detect', '--brief', timeout=12)).items():
        try:
            value = command('ddcutil', 'getvcp', '10', '--bus', bus, '--brief')
            match = re.search(r'VCP\s+10\s+C\s+(\d+)\s+(\d+)', value)
            if match and int(match[2]):
                result.append([connector, round(100 * int(match[1]) / int(match[2])), int(match[2])])
        except (OSError, subprocess.SubprocessError):
            continue
    return result


def set_brightness(connector, percent, maximum):
    bus = monitor_buses(command('ddcutil', 'detect', '--brief', timeout=12))[connector]
    raw = round(maximum * min(100, max(0, percent)) / 100)
    command('ddcutil', 'setvcp', '10', str(raw), '--bus', bus)


class NvidiaMemory(ctypes.Structure):
    _fields_ = [('total', ctypes.c_ulonglong), ('free', ctypes.c_ulonglong),
                ('used', ctypes.c_ulonglong)]


class Nvidia:
    def __init__(self):
        self.lib = None
        self.device = None

    def read(self):
        if not self.lib:
            lib = ctypes.CDLL('libnvidia-ml.so.1')
            if lib.nvmlInit_v2():
                raise OSError()
            self.lib = lib
        handle = ctypes.c_void_p()
        values = (ctypes.c_uint * 2)()
        if self.lib.nvmlDeviceGetHandleByIndex_v2(0, ctypes.byref(handle)):
            raise OSError()
        utilization = None
        if not self.lib.nvmlDeviceGetUtilizationRates(handle, ctypes.byref(values)):
            utilization = values[0]
        if self.device is None:
            name = ctypes.create_string_buffer(96)
            if not self.lib.nvmlDeviceGetName(handle, name, len(name)):
                self.device = name.value.decode(errors='replace')
        detail = dict(device=self.device)
        memory = NvidiaMemory()
        if not self.lib.nvmlDeviceGetMemoryInfo(handle, ctypes.byref(memory)):
            detail.update(total=memory.total, used=memory.used)
        return utilization, detail

    def close(self):
        self.device = None
        if self.lib:
            self.lib.nvmlShutdown()
            self.lib = None


class Readings(dbus.service.Object):
    def __init__(self, bus, owner, loop):
        self.bus, self.owner, self.loop = bus, owner, loop
        self.enabled, self.busy, self.generations = set(), set(), dict.fromkeys(PERIOD, 0)
        self.latest, self.timers = {}, {}
        self.workers = ThreadPoolExecutor(max_workers=5)
        self.gpu = Graphics(Nvidia())
        self.writing = False
        self.usage_cache = None
        self.images = {}
        self.rendering = set()
        self.cpu_base = {}
        self.methods = {'ram': memory, 'top-cpu': process_cpu, 'top-ram': process_memory,
                        # The loaded v5 Shell module may reconnect to this helper after an update.
                        'top': lambda: [process_cpu(), process_memory()],
                        'ip': addresses, 'codex': codex, 'claude': claude,
                        'displays': displays, 'gpu': self.gpu.read,
                        'disk': disk_usage}
        super().__init__(bus, PATH)
        self.name = dbus.service.BusName(NAME, bus, do_not_queue=True)
        self.watch = bus.watch_name_owner(owner, lambda current: None if current else loop.quit())
        try:
            self.headsets = Headsets(dbus.SystemBus(), self.workers, self.publish)
        except dbus.DBusException:
            self.headsets = None

    def check(self, sender):
        if sender != self.owner:
            raise dbus.exceptions.DBusException('Only the initiating desktop may use this service')

    def publish(self, key, value, timestamp=None, metrics=None):
        data = dict(key=key, value=value, time=timestamp or int(time.time()))
        if metrics is not None:
            data['metrics'] = metrics
            if key == 'ram':
                total = metrics['total']
                used = total - metrics['available']
                data['detail'] = f'{used/2**30:.1f} GiB of {total/2**30:.1f} GiB in use'
        self.latest[key] = value
        signal = dbus.lowlevel.SignalMessage(PATH, NAME, 'Reading')
        signal.set_destination(self.owner)
        signal.append(json.dumps(data, ensure_ascii=False), signature='s')
        self.bus.send_message(signal)

    @dbus.service.method(NAME, in_signature='ssu', out_signature='', sender_keyword='sender')
    def Visual(self, key, uri, revision, sender=None):
        self.check(sender)
        key = str(key)
        if key not in ('art', 'palette', 'weather') or len(uri)>4096:
            return
        self.images[key] = (str(uri), int(revision))
        if key not in self.rendering:
            self.request_image(key)

    def request_image(self,key):
        import visuals
        uri, rev = self.images[key]
        if not uri:
            return
        self.rendering.add(key)
        if key == 'weather':
            from weather import forecast
            render = forecast
        else:
            render = visuals.artwork if key=='art' else visuals.wallpaper
        job = self.workers.submit(render,uri)
        job.add_done_callback(lambda done: GLib.idle_add(self.visual_done,key,rev,done))

    def visual_done(self,key,rev,job):
        self.rendering.discard(key)
        if self.images[key][1]!=rev:
            self.request_image(key)
        else:
            result = None if job.exception() else job.result()
            self.publish(key,dict(rev=rev,result=result))
        return False

    def schedule(self, key, seconds):
        if key in self.timers:
            GLib.source_remove(self.timers.pop(key))
        self.timers[key] = GLib.timeout_add(round(seconds * 1000), self.run, key)

    def run(self, key):
        self.timers.pop(key, None)
        if key not in self.enabled or key in self.busy:
            return False
        global psutil
        if psutil is None and key in ('cpu','cores','ram','top','top-cpu','top-ram','ip'):
            try:
                # A user can repair the package while the rest of Luma stays live.
                import psutil
            except (ImportError, OSError):
                self.publish(key, None)
                self.schedule(key,30)
                return False
        if key == 'codex' and self.usage_cache:
            expiry, timestamp, data = self.usage_cache
            remaining = expiry - time.monotonic()
            if remaining > 0:
                self.publish(key, data, timestamp)
                self.schedule(key, remaining)
                return False
        if key in ('cpu', 'cores'):
            per_cpu = key == 'cores'
            try:
                times = psutil.cpu_times(percpu=per_cpu)
            except (OSError, psutil.Error):
                self.cpu_base.pop(key,None)
                self.publish(key,None)
                self.schedule(key,12)
                return False
            now = [cpu_totals(t) for t in times] if per_cpu else cpu_totals(times)
            previous = self.cpu_base.get(key)
            self.cpu_base[key] = now
            if previous is not None:
                if per_cpu:
                    value = ([interval_percent(old, new) for old, new in zip(previous, now)]
                             if len(previous) == len(now) else None)
                else:
                    value = interval_percent(previous, now)
                self.publish(key, value)
            self.schedule(key, PERIOD[key] if previous is not None else .2)
            return False
        self.busy.add(key)
        gen = self.generations[key]
        job = self.workers.submit(self.methods[key])
        job.add_done_callback(lambda done: GLib.idle_add(self.done, key, gen, done))
        return False

    def done(self, key, gen, task):
        self.busy.discard(key)
        value = None if task.exception() else task.result()
        metrics = None
        timestamp = None
        if key == 'claude':
            if value is not None:
                timestamp, value = value
            else:
                metrics = {'connected': CONNECTION.is_file()}
        if value is not None and key in ('gpu', 'ram'):
            value, metrics = value
        if key == 'codex':
            # Preserve the reading's age across quick reveal/hide cycles.
            self.usage_cache = (time.monotonic() + (300 if value else 60), int(time.time()), value)
        if key not in self.enabled:
            if key == 'gpu':
                self.gpu.close()
        elif gen != self.generations[key]:
            self.run(key)
        else:
            if timestamp is not None:
                self.publish(key, value, timestamp)
            else:
                self.publish(key, value, metrics=metrics)
            interval = PERIOD[key] if value is not None else (60 if key == 'codex' else max(12, PERIOD[key]))
            if key == 'gpu' and metrics and metrics.get('estimate'):
                interval = 1
            self.schedule(key, interval)
        return False

    @dbus.service.method(NAME, in_signature='as', out_signature='', sender_keyword='sender')
    def Watch(self, requested, sender=None):
        self.check(sender)
        wanted = set(map(str, requested)) & PERIOD.keys()
        before, self.enabled = self.enabled, wanted
        for k in before - wanted:
            self.generations[k] += 1
            if k in self.timers:
                GLib.source_remove(self.timers.pop(k))
            self.cpu_base.pop(k, None)
            if k == 'gpu' and k not in self.busy:
                self.gpu.close()
        for k in wanted - before:
            self.run(k)

    @dbus.service.method(NAME, in_signature='si', out_signature='', sender_keyword='sender')
    def Brightness(self, connector, level, sender=None):
        self.check(sender)
        if self.writing or 'displays' not in self.enabled:
            return
        for name, _, maximum in self.latest.get('displays') or []:
            if name == connector:
                self.writing = True
                job = self.workers.submit(set_brightness, name, int(level), maximum)
                job.add_done_callback(lambda done: GLib.idle_add(self.written))
                break

    def written(self):
        self.writing = False
        if 'displays' in self.enabled:
            self.schedule('displays', .1)
        return False

    @dbus.service.method(NAME, in_signature='', out_signature='', sender_keyword='sender')
    def Quit(self, sender=None):
        self.check(sender)
        self.loop.quit()


if __name__ == '__main__':
    DBusGMainLoop(set_as_default=True)
    session = dbus.SessionBus()
    main = GLib.MainLoop()
    service = Readings(session, session.get_name_owner('org.gnome.Shell'), main)
    main.run()
    try:
        session.release_name(NAME)
    except dbus.exceptions.DBusException:
        pass  # Session bus already stopped.
    service.workers.shutdown(cancel_futures=True)
    service.gpu.close()
