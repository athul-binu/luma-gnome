#!/usr/bin/python3
"""Reversible, user-scoped integration. No clipboard content is opened here."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import time

from gi.repository import Gio, GLib

UUID = 'luma@athul.local'
CONFLICTS = (
    'ubuntu-dock@ubuntu.com', 'hidetopbar@mathieu.bidon.ca', 'openbar@neuromorph',
    'panel-workspace-scroll@polymeilex.github.io', 'space-bar@luchrioh',
    'spotify-controls@Sonath21', 'clipboard-indicator@tudmotu.com',
)
CLIPBOARD = 'clipboard-indicator@tudmotu.com'
DIODON = 'net.launchpad.Diodon.clipboard'
PAUSE = ('use-clipboard', 'use-primary', 'add-images', 'keep-clipboard-content')
DIR = Path(GLib.get_user_state_dir()) / 'luma'
SNAPSHOT = DIR / 'handover.json'
ENABLED, DISABLED = 'enabled-extensions', 'disabled-extensions'


def shell_info():
    try:
        bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        return bus.call_sync('org.gnome.Shell', '/org/gnome/Shell', 'org.gnome.Shell.Extensions',
                             'GetExtensionInfo', GLib.Variant('(s)', (UUID,)), None,
                             Gio.DBusCallFlags.NO_AUTO_START, 2500, None).unpack()[0]
    except GLib.Error:
        return {}


def save(data):
    tmp = SNAPSHOT.with_suffix('.tmp')
    tmp.write_text(json.dumps(data, indent=2) + '\n')
    tmp.replace(SNAPSHOT)


def is_enabled(shell):
    return (UUID in shell.get_strv(ENABLED) and UUID not in shell.get_strv(DISABLED)
            and not shell.get_boolean('disable-user-extensions'))


def set_array(settings, key, values):
    if list(settings.get_strv(key)) != values:
        if not settings.set_strv(key, values):
            raise RuntimeError('Could not set ' + key)
        Gio.Settings.sync()


def clipboard_enabled():
    sources = Gio.SettingsSchemaSource.new_from_directory(
        str(Path(__file__).resolve().parent / 'schemas'), Gio.SettingsSchemaSource.get_default(), False)
    schema = sources.lookup('org.gnome.shell.extensions.luma', False)
    return Gio.Settings.new_full(schema, None, None).get_boolean('clipboard-enabled')


def resume_diodon(state, diodon):
    if not diodon:
        return
    for key, original in state['diodon'].items():
        if key not in PAUSE:
            continue
        if original is None:
            diodon.reset(key)
        else:
            diodon.set_boolean(key, original)
    Gio.Settings.sync()


def adopt(shell, diodon, clipboard=True):
    # Disabled takes priority over Ubuntu's mode defaults. Only record our additions.
    disabled = list(shell.get_strv(DISABLED))
    state = json.loads(SNAPSHOT.read_text()) if SNAPSHOT.exists() else dict(disabled=[], diodon={})
    if not clipboard:
        resume_diodon(state, diodon)
        state['diodon'] = {}
        if CLIPBOARD in state['disabled']:
            state['disabled'].remove(CLIPBOARD)
            disabled = [i for i in disabled if i != CLIPBOARD]
    elif diodon and not state['diodon']:
        for key in PAUSE:
            value = diodon.get_user_value(key)
            state['diodon'][key] = None if value is None else value.get_boolean()
    enabled = shell.get_strv(ENABLED)
    for uid in CONFLICTS:
        if uid == CLIPBOARD and not clipboard:
            continue
        if uid not in disabled and uid not in state['disabled'] and (uid in enabled or uid == 'ubuntu-dock@ubuntu.com'):
            state['disabled'].append(uid)
    save(state)
    if diodon:
        for key in state['diodon']:
            if key in PAUSE and diodon.get_boolean(key):
                diodon.set_boolean(key, False)
        Gio.Settings.sync()
    set_array(shell, DISABLED, disabled + [uid for uid in state['disabled'] if uid not in disabled and uid in CONFLICTS])


def release(shell, diodon):
    if not SNAPSHOT.exists():
        return
    state = json.loads(SNAPSHOT.read_text())
    resume_diodon(state, diodon)
    set_array(shell, DISABLED, [uid for uid in shell.get_strv(DISABLED)
                               if uid not in set(state['disabled']).intersection(CONFLICTS)])
    Gio.Settings.sync()
    SNAPSHOT.replace(DIR / 'last-handover.json')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['enable','adopt','release-if-disabled','restore','guard','status'])
    action = parser.parse_args().action
    os.umask(0o077)
    DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
    shell = Gio.Settings.new('org.gnome.shell')
    schema = Gio.SettingsSchemaSource.get_default().lookup(DIODON, True)
    diodon = Gio.Settings.new(DIODON) if schema else None
    if action == 'guard':
        # A login-only recovery check for a missing or broken Shell extension.
        for _ in range(25):
            if not is_enabled(shell) or int(shell_info().get('state', 0)) in (1,3,4):
                break
            time.sleep(1)
    if action == 'release-if-disabled':
        time.sleep(2)
    with (DIR/'settings.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if action == 'enable':
            set_array(shell, DISABLED, [i for i in shell.get_strv(DISABLED) if i != UUID])
            if UUID not in shell.get_strv(ENABLED):
                set_array(shell, ENABLED, list(shell.get_strv(ENABLED)) + [UUID])
            print('Enabled for the next Shell startup' if not shell_info() else 'Requested activation')
            return
        if action == 'restore':
            set_array(shell, ENABLED, [i for i in shell.get_strv(ENABLED) if i != UUID])
            time.sleep(.65)
            release(shell, diodon)
            print('Restored previous desktop integrations. Luma files and your history are preserved.')
            return
        info = shell_info()
        state = int(info.get('state',0))
        if action == 'status':
            print(json.dumps({'registered': bool(info), 'active': state==1, 'enabled':is_enabled(shell),
                              'handover': SNAPSHOT.exists(), 'error':info.get('error','')}))
            return
        if state == 1 and is_enabled(shell) and action in ('adopt','guard'):
            adopt(shell, diodon, clipboard_enabled())
        elif not is_enabled(shell) or state in (3,4) or (action=='guard' and state != 1):
            release(shell, diodon)


if __name__ == '__main__':
    main()
