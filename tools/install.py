#!/usr/bin/python3
"""Install Luma only for the current user. Never replace unrelated files."""
from pathlib import Path
import argparse
import fcntl
import hashlib
import os
import json
import re
import shlex
import shutil
import subprocess
import sys
import tempfile

UUID = 'luma@athul.local'
SOURCE = Path(__file__).resolve().parents[1] / 'extension'
LOADER = Path(__file__).with_name('loader.js')
sys.path.insert(0, str(SOURCE))
import doctor


def preflight():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--check', action='store_true', help='Check dependencies without installing anything')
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


def stage(staging):
    # Hash exactly what was staged. A changed dependency must get a new URI
    # even when the developer hasn't bumped metadata.version yet.
    source = staging/'source'
    shutil.copytree(SOURCE, source, ignore=shutil.ignore_patterns('__pycache__', '*.pyc', 'gschemas.compiled'))
    digest = hashlib.sha256()
    for file in sorted(source.rglob('*')):
        if file.is_file():
            digest.update(str(file.relative_to(source)).encode() + b'\0')
            digest.update(hashlib.sha256(file.read_bytes()).digest())
    build = digest.hexdigest()
    release = staging/'releases'/build
    release.parent.mkdir()
    source.rename(release)
    subprocess.run(['glib-compile-schemas','--strict',str(release/'schemas')],check=True)
    shutil.copy2(LOADER, staging/'extension.js')
    # GNOME opens preferences separately. Keep root helpers and artwork
    # available to desktops still running a pre-loader version of Luma.
    for item in [release/'prefs.js', *release.glob('*.py')]:
        shutil.copy2(item, staging/item.name)
    for name in ('schemas', 'assets'):
        shutil.copytree(release/name, staging/name, copy_function=os.link)
    meta = json.loads((release/'metadata.json').read_text())
    if meta != metadata:
        sys.exit('The package changed during installation. Try again.')
    meta['luma-build'] = build
    meta['luma-loader'] = hashlib.sha256((staging/'extension.js').read_bytes()).hexdigest()
    (staging/'metadata.json').write_text(json.dumps(meta, indent=2) + '\n')
    (staging/'.luma-installed').touch()
    return meta


def deploy(temp):
    staging, old = temp/'new', temp/'old'
    meta = stage(staging)
    running = session.runtime_call('Status')
    if running and running['busy']:
        sys.exit('Another Luma update is in progress.')
    if target.exists():
        previous = json.loads((target/'metadata.json').read_text())
        keep = running['build'] if running else previous.get('luma-build')
        if keep and keep != meta['luma-build'] and re.fullmatch('[0-9a-f]{64}', keep):
            # Old code may still open an asset or launch a helper during import.
            shutil.copytree(target/'releases'/keep, staging/'releases'/keep, copy_function=os.link)
        target.rename(old)
    try:
        staging.rename(target)
        if running and running['loader'] == meta['luma-loader']:
            session.reload_installed(meta, running)
        else:
            print('A fresh sign-in is needed to start the Luma loader.')
    except BaseException as error:
        if target.exists():
            target.rename(temp/'failed')
        if old.exists():
            old.rename(target)
        raise SystemExit(f'Luma installation rolled back. {error}')

metadata = json.loads((SOURCE/'metadata.json').read_text())
if metadata['uuid'] != UUID:
    sys.exit('Wrong source package')
preflight()
# These imports must follow the checks so a missing binding has a useful error.
from gi.repository import Gio, GLib
import session

target = Path(GLib.get_user_data_dir())/'gnome-shell/extensions'/UUID
control = Path.home()/'.local/bin/luma-desktop'
guard = Path(GLib.get_user_config_dir())/'autostart/luma-session-check.desktop'
for file in [control, guard]:
    if file.exists() and '# Luma managed file' not in file.read_text():
        sys.exit('Existing unrelated file: ' + str(file))
if target.exists() and (target.is_symlink() or not (target/'.luma-installed').is_file()):
    sys.exit('Refusing to overwrite a separate extension at ' + str(target))
target.parent.mkdir(parents=True, exist_ok=True)
session.DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
with (session.DIR/'install.lock').open('a') as lock:
    fcntl.flock(lock, fcntl.LOCK_EX)
    with tempfile.TemporaryDirectory(dir=target.parent) as temp:
        deploy(Path(temp))
schemas = Gio.SettingsSchemaSource.new_from_directory(str(target/'schemas'),Gio.SettingsSchemaSource.get_default(),False)
settings = Gio.Settings.new_full(schemas.lookup('org.gnome.shell.extensions.luma',False),None,None)
if settings.get_user_value('manage-session') is None:
    settings.set_boolean('manage-session', True)
home = os.environ.get('CODEX_HOME')
if home and not settings.get_string('codex-home') and Path(home).is_dir() and Path(home).is_relative_to(Path.home()):
    settings.set_string('codex-home', home)
Gio.Settings.sync()
guard.parent.mkdir(parents=True,exist_ok=True)
control.parent.mkdir(parents=True,exist_ok=True)
control.write_text('#!/bin/sh\n# Luma managed file\nunset LD_LIBRARY_PATH\n'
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
