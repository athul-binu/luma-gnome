#!/usr/bin/python3
"""Install Luma only for the current user. Never replace unrelated files."""
from pathlib import Path
from gi.repository import Gio, GLib
import os
import json
import re
import shutil
import subprocess
import sys
import tempfile

UUID = 'luma@athul.local'
SOURCE = Path(__file__).resolve().parents[1] / 'extension'
target = Path(GLib.get_user_data_dir())/'gnome-shell/extensions'/UUID
control = Path.home()/'.local/bin/luma-desktop'
guard = Path(GLib.get_user_config_dir())/'autostart/luma-session-check.desktop'
if os.geteuid() == 0:
    sys.exit('Install as your desktop user.')
metadata = json.loads((SOURCE/'metadata.json').read_text())
if metadata['uuid'] != UUID:
    sys.exit('Wrong source package')
shell_version = subprocess.check_output(['gnome-shell','--version'], text=True)
match = re.search(r'GNOME Shell (\d+)', shell_version)
if not match or match[1] not in metadata['shell-version']:
    sys.exit('This release supports GNOME Shell ' + ' and '.join(metadata['shell-version']) + '.')
for file in [control, guard]:
    if file.exists() and '# Luma managed file' not in file.read_text():
        sys.exit('Existing unrelated file: ' + str(file))
if target.exists() and (target.is_symlink() or not (target/'.luma-installed').is_file()):
    sys.exit('Refusing to overwrite a separate extension at ' + str(target))
target.parent.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory(dir=target.parent) as temp:
    staging = Path(temp)/'new'
    shutil.copytree(SOURCE, staging, ignore=shutil.ignore_patterns('__pycache__', '*.pyc', 'gschemas.compiled'))
    subprocess.run(['glib-compile-schemas','--strict',str(staging/'schemas')],check=True)
    (staging/'.luma-installed').touch()
    if target.exists():
        target.rename(Path(temp)/'old')
    try:
        staging.rename(target)
    except Exception:
        if (Path(temp)/'old').exists():
            (Path(temp)/'old').rename(target)
        raise
schemas = Gio.SettingsSchemaSource.new_from_directory(str(target/'schemas'),Gio.SettingsSchemaSource.get_default(),False)
settings = Gio.Settings.new_full(schemas.lookup('org.gnome.shell.extensions.luma',False),None,None)
settings.set_boolean('manage-session', True)
home = os.environ.get('CODEX_HOME')
if home and Path(home).is_dir() and Path(home).is_relative_to(Path.home()):
    settings.set_string('codex-home', home)
Gio.Settings.sync()
guard.parent.mkdir(parents=True,exist_ok=True)
control.parent.mkdir(parents=True,exist_ok=True)
import shlex
control.write_text('#!/bin/sh\n# Luma managed file\nunset LD_LIBRARY_PATH\nexec /usr/bin/python3 -B '+ shlex.quote(str(target/'session.py'))+' "$@"\n')
control.chmod(0o755)
guard.write_text('[Desktop Entry]\n# Luma managed file\nType=Application\nName=Luma session check\n'
                 'OnlyShowIn=GNOME;\nNoDisplay=true\nExec="'+str(control)+'" guard\n')
print('Installed',target)
subprocess.run([str(control),'enable'],check=True)
subprocess.run([str(control),'status'],check=True)
