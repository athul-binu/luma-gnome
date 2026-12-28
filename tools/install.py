#!/usr/bin/python3
"""Install Luma only for the current user. Never replace unrelated files."""
from pathlib import Path
import argparse
import os
import json
import shlex
import subprocess
import sys

UUID = 'luma@athul.local'
SOURCE = Path(__file__).resolve().parents[1] / 'extension'
LOADER = Path(__file__).with_name('loader.js')
sys.path.insert(0, str(SOURCE))
import doctor


def preflight():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--check', action='store_true', help='Check dependencies without installing anything')
    mode.add_argument('--first-run', action='store_true', help=argparse.SUPPRESS)
    mode.add_argument('--install-deps', action='store_true',
                      help='Offer to install missing Ubuntu packages before installing Luma')
    args = parser.parse_args()
    if not args.check and os.geteuid() == 0:
        sys.exit('Install as your desktop user.')
    if not os.path.samefile(sys.executable, '/usr/bin/python3'):
        sys.exit('Use /usr/bin/python3 for the same Python environment as Luma.')
    rows = doctor.dependencies()
    if args.check:
        rows.extend([doctor.gpu_check(),doctor.codex_check({})])
    print(doctor.report(rows), flush=True)
    missing = doctor.missing_packages(rows)
    if missing:
        print('Ubuntu repair command: sudo apt install ' + ' '.join(missing), flush=True)
        if args.install_deps and rows[0]['state'] == 'ok':
            if not sys.stdin.isatty() or input('Install the packages above and continue? [y/N] ').strip().lower() not in ('y','yes'):
                sys.exit('Cancelled. Luma was not changed.')
            if not all(Path(p).is_file() for p in ('/usr/bin/sudo','/usr/bin/apt-get')):
                sys.exit('Install these dependencies with your system package manager.')
            result = subprocess.run(['/usr/bin/sudo','/usr/bin/apt-get','--no-remove','install',*missing])
            if result.returncode:
                sys.exit('Package installation failed. Luma was not changed.')
            # Retry in a fresh interpreter to avoid stale import state.
            os.execv('/usr/bin/python3',['/usr/bin/python3','-B',str(Path(__file__).resolve())])
    if any(row['state']=='error' for row in rows):
        sys.exit('Required dependencies are unavailable. Luma was not changed.')
    if args.check:
        sys.exit(0)
    return args


metadata = json.loads((SOURCE/'metadata.json').read_text())
if metadata['uuid'] != UUID:
    sys.exit('Wrong source package')
args = preflight()
# These imports must follow the checks so a missing binding has a useful error.
from gi.repository import Gio, GLib
import deploy

target = deploy.target_dir()
control = Path.home()/'.local/bin/luma-desktop'
guard = Path(GLib.get_user_config_dir())/'autostart/luma-session-check.desktop'
for file in [control, guard]:
    if file.is_symlink() or (file.exists() and '# Luma managed file' not in file.read_text()):
        sys.exit('Existing unrelated file: ' + str(file))
fresh_install = not target.exists() and not target.is_symlink()
choices = {}
if args.first_run:
    if target.exists():
        sys.exit('Luma is already installed. Reopen setup to manage it.')
    from onboarding import validate
    try:
        choices = validate(json.load(sys.stdin))
    except ValueError as error:
        sys.exit(str(error))
elif fresh_install:
    from onboarding import DEFAULTS, validate
    choices = validate(DEFAULTS)
try:
    result = deploy.deploy(SOURCE, LOADER, metadata)
except (OSError, RuntimeError, subprocess.CalledProcessError, GLib.Error) as error:
    sys.exit(str(error))
if result is None:
    print('A fresh sign-in is needed to start the Luma loader.')
else:
    print('Luma reloaded.' if result else 'Luma is already up to date.')
schemas = Gio.SettingsSchemaSource.new_from_directory(str(target/'schemas'),Gio.SettingsSchemaSource.get_default(),False)
settings = Gio.Settings.new_full(schemas.lookup('org.gnome.shell.extensions.luma',False),None,None)
for key, value in choices.items():
    if not args.first_run and settings.get_user_value(key) is not None:
        continue
    if not settings.set_value(key, value):
        sys.exit('Could not save ' + key + '. Luma was not enabled.')
if settings.get_user_value('manage-session') is None:
    settings.set_boolean('manage-session', True)
home = os.environ.get('CODEX_HOME')
if home and not settings.get_string('codex-home') and Path(home).is_dir() and Path(home).is_relative_to(Path.home()):
    settings.set_string('codex-home', home)
Gio.Settings.sync()
guard.parent.mkdir(parents=True,exist_ok=True)
control.parent.mkdir(parents=True,exist_ok=True)
control.write_text('#!/bin/sh\n# Luma managed file\nunset LD_LIBRARY_PATH\n'
                   'if [ "$1" = update ]; then\n    shift\n    exec /usr/bin/python3 -B '
                   + shlex.quote(str(target/'update.py')) + ' "$@"\nfi\n'
                   'if [ "$1" = doctor ]; then\n    shift\n    exec /usr/bin/python3 -B '
                   + shlex.quote(str(target/'doctor.py')) + ' "$@"\nfi\n'
                   'exec /usr/bin/python3 -B '+ shlex.quote(str(target/'session.py'))+' "$@"\n')
control.chmod(0o755)
guard.write_text('[Desktop Entry]\n# Luma managed file\nType=Application\nName=Luma session check\n'
                 'OnlyShowIn=GNOME;\nNoDisplay=true\nExec="'+str(control)+'" guard\n')
print('Installed',target)
subprocess.run([str(control),'enable'],check=True)
subprocess.run([str(control),'status'],check=True)
print('Check widget availability in Luma settings → Diagnostics or run ~/.local/bin/luma-desktop doctor.')
