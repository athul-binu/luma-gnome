#!/usr/bin/python3
"""Restore the user's desktop before removing a managed Luma installation."""
import argparse
import fcntl
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

from gi.repository import Gio, GLib

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'extension'))
import deploy
import session


def check_files(paths):
    for path in paths:
        if path.is_symlink() or (path.exists() and
                (not path.is_file() or '# Luma managed file' not in path.read_text().splitlines())):
            raise RuntimeError(f'Unrecognized file. Left in place: {path}')


def forget(target):
    data = Path(GLib.get_user_data_dir())/'luma'
    pins = data/'pins'
    if data.is_symlink() or pins.is_symlink():
        raise RuntimeError('Cannot erase pins in a linked directory.')
    source = Gio.SettingsSchemaSource.new_from_directory(
        str(target/'schemas'), Gio.SettingsSchemaSource.get_default(), False)
    schema = source.lookup('org.gnome.shell.extensions.luma', False)
    settings = Gio.Settings.new_full(schema, None, None)
    for key in schema.list_keys():
        settings.reset(key)
    Gio.Settings.sync()
    if pins.is_dir():
        for file in pins.iterdir():
            if (re.fullmatch(r'[0-9a-f-]{36}\.(txt|png|jpg|webp)', file.name)
                    and not file.is_symlink() and file.is_file()):
                file.unlink()
        if not any(pins.iterdir()):
            pins.rmdir()
    cache = Path(GLib.get_user_cache_dir())/'luma'
    if not cache.is_symlink():
        (cache/'claude-usage.json').unlink(missing_ok=True)
    (session.DIR/'last-handover.json').unlink(missing_ok=True)


def uninstall(erase):
    target = deploy.target_dir()
    control = Path.home()/'.local/bin/luma-desktop'
    guard = Path(GLib.get_user_config_dir())/'autostart/luma-session-check.desktop'
    if session.DIR.is_symlink():
        raise RuntimeError('Cannot remove a linked state directory.')
    session.DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (session.DIR/'install.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        deploy.installed_metadata()
        check_files([control, guard])
        if (target/'.luma-installed').is_symlink():
            raise RuntimeError('Cannot verify installation marker.')
        if (session.DIR/'claude-statusline.json').exists():
            subprocess.run(['/usr/bin/python3', '-B', str(target/'claude_connect.py'), 'disconnect'], check=True)
        subprocess.run(['/usr/bin/python3', '-B', str(target/'session.py'), 'restore'], check=True)
        shell = Gio.Settings.new('org.gnome.shell')
        if (session.UUID in shell.get_strv(session.ENABLED) or session.SNAPSHOT.exists()
                or session.runtime_call('Status') or int(session.shell_info().get('state', 0)) == 1):
            raise RuntimeError('Luma is still active. Sign out and back in, then retry removal.')
        if erase:
            forget(target)
        session.set_array(shell, session.DISABLED,
                          [i for i in shell.get_strv(session.DISABLED) if i != session.UUID])
        guard.unlink(missing_ok=True)
        control.unlink(missing_ok=True)
        deploy.manage_font(target, remove=True)
        shutil.rmtree(target)
    print('Luma removed. ' + ('Settings and pins erased.' if erase else 'Settings and pins preserved.'))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--erase', action='store_true', help='Also delete Luma settings and saved clipboard pins')
    parser.add_argument('--yes', action='store_true', help='Confirm removal')
    args = parser.parse_args()
    if os.geteuid() == 0 or not args.yes:
        sys.exit('Run as your desktop user with --yes to confirm removal.')
    try:
        uninstall(args.erase)
    except (GLib.Error, OSError, ValueError, RuntimeError, subprocess.CalledProcessError) as error:
        sys.exit(str(error))
