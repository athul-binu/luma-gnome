"""Exact-package fresh install/upgrade/restoration checks in isolated.sh only."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import time

from gi.repository import Gio, GLib

run = Path(os.environ['RUN'])
root = Path(os.environ['ROOT'])
assert run.parent == Path('/tmp') and run.name.startswith('luma-session.')
assert Path.home() == run / 'home'
assert os.environ.get('DBUS_SESSION_BUS_ADDRESS')
target = run / 'data/gnome-shell/extensions/luma@athul.local'
control = Path.home() / '.local/bin/luma-desktop'
uuid = 'luma@athul.local'
candidate = json.loads((root / 'extension/metadata.json').read_text())['version']
before = json.loads((run / 'desktop-before.json').read_text())


def status():
    return json.loads(subprocess.check_output([control, 'status'], text=True))


def wait_for(check):
    for _ in range(100):
        if check():
            return
        time.sleep(.3)
    raise AssertionError('Timed out waiting for release smoke state')


wait_for(lambda: status()['active'] and status()['handover'])
initial = status()
archive = os.environ.get('LUMA_SMOKE_UPGRADE_ZIP')
installer = os.environ.get('LUMA_SMOKE_UPGRADE_INSTALLER')
assert not (archive and installer), 'Choose ZIP or installer upgrade, not both'
if archive or installer:
    baseline = Path(os.environ['LUMA_SMOKE_BASELINE'])
    old_version = json.loads((baseline / 'extension/metadata.json').read_text())['version']
    assert old_version < candidate
    assert initial['installed_version'] == initial['running_version'] == old_version, initial
else:
    assert initial['installed_version'] == initial['running_version'] == candidate, initial
    schema = Gio.SettingsSchemaSource.new_from_directory(
        str(target / 'schemas'), Gio.SettingsSchemaSource.get_default(), False)
    fresh = Gio.Settings.new_full(schema.lookup('org.gnome.shell.extensions.luma', False), None, None)
    for key in ('clipboard-enabled', 'notification-previews', 'show-codex', 'show-claude', 'show-weather'):
        assert not fresh.get_boolean(key), key

schema = Gio.SettingsSchemaSource.new_from_directory(
    str(target / 'schemas'), Gio.SettingsSchemaSource.get_default(), False)
settings = Gio.Settings.new_full(schema.lookup('org.gnome.shell.extensions.luma', False), None, None)
choices = {'pill-height': GLib.Variant('i', 41), 'bottom-bar': GLib.Variant('b', True),
           'clipboard-enabled': GLib.Variant('b', False), 'show-weather': GLib.Variant('b', False),
           'show-codex': GLib.Variant('b', False), 'show-claude': GLib.Variant('b', False),
           'notification-previews': GLib.Variant('b', False)}
for key, value in choices.items():
    assert settings.set_value(key, value)
Gio.Settings.sync()
pin = run / 'data/luma/pins/11111111-1111-4111-8111-111111111111.txt'
pin.parent.mkdir(parents=True, exist_ok=True)
pin.write_text('Luma release smoke fixture')
pin_hash = hashlib.sha256(pin.read_bytes()).hexdigest()

if archive:
    check = json.loads(subprocess.check_output(
        [control, 'update', '--check', '--json', '--file', archive], text=True))
    assert check['state'] == 'available' and check['version'] == candidate, check
    subprocess.run([control, 'update', '--file', archive, '--expect', check['revision']], check=True)
    wait_for(lambda: status()['running_version'] == candidate)
elif installer:
    subprocess.run(['/usr/bin/python3', '-B', Path(installer) / 'tools/install.py'], check=True)
    wait_for(lambda: status()['running_version'] == candidate)

active = status()
assert active['installed_version'] == active['running_version'] == candidate, active
assert active['active'] and active['handover'] and not active['pending'], active
for key, value in choices.items():
    assert settings.get_value(key).equal(value), key
assert hashlib.sha256(pin.read_bytes()).hexdigest() == pin_hash
assert (target / 'extension.js').read_bytes() == (root / 'tools/loader.js').read_bytes()

subprocess.run(['/usr/bin/python3', '-B', root / 'tools/uninstall.py', '--yes'], check=True)
shell = Gio.Settings.new('org.gnome.shell')


def restored():
    return all(shell.get_strv(key) == value for key, value in before.items())


wait_for(restored)
assert not target.exists() and not control.exists()
assert not (run / 'config/autostart/luma-session-check.desktop').exists()
assert not (run / 'state/luma/handover.json').exists()
assert hashlib.sha256(pin.read_bytes()).hexdigest() == pin_hash
for key, value in choices.items():
    assert settings.get_value(key).equal(value), key

# Check that the real Ubuntu Dock is enabled again, not just its dconf flag.
bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)


def dock_restored():
    info = bus.call_sync('org.gnome.Shell', '/org/gnome/Shell',
        'org.gnome.Shell.Extensions', 'GetExtensionInfo',
        GLib.Variant('(s)', ('ubuntu-dock@ubuntu.com',)), None,
        Gio.DBusCallFlags.NO_AUTO_START, 2500, None).unpack()[0]
    return int(info.get('state', 0)) == 1


wait_for(dock_restored)
restored_ui = None


def panel_restored():
    global restored_ui
    encoded, = bus.call_sync('org.gnome.Shell', '/org/gnome/Shell/Extensions/LumaSmoke',
        'org.gnome.Shell.Extensions.LumaSmoke', 'Status', None, None,
        Gio.DBusCallFlags.NO_AUTO_START, 2500, None).unpack()
    restored_ui = json.loads(encoded)
    return restored_ui['panel_visible'] and restored_ui['luma_bars'] == 0


wait_for(panel_restored)
result = {'kind': 'zip-upgrade' if archive else 'deb-upgrade' if installer else 'fresh',
          'from': initial['installed_version'],
          'to': candidate, 'active_status': active, 'desktop_settings_restored': True,
          'ubuntu_dock_active_after_uninstall': True, 'restored_ui': restored_ui,
          'preferences_and_pins_preserved': True}
(run / 'release-smoke.json').write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps(result, indent=2), flush=True)
