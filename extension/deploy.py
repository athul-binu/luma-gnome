"""Shared local installation and update transaction."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import warnings

from gi.repository import GLib
import session


def target_dir():
    return Path(GLib.get_user_data_dir())/'gnome-shell/extensions'/session.UUID


def font_link():
    return Path(GLib.get_user_data_dir())/'fonts'/session.UUID


def manage_font(target, *, remove=False):
    # Fontconfig follows this stable directory through release swaps. Never
    # replace a user's font installation or remove a link to another directory.
    link = font_link()
    fonts = target/'assets/fonts'
    if remove:
        if link.is_symlink() and link.readlink() == fonts:
            link.unlink()
        return
    if not (fonts/'AlbertSans.ttf').is_file() or not (fonts/'OFL.txt').is_file():
        return
    link.parent.mkdir(parents=True, exist_ok=True)
    try:
        link.symlink_to(fonts, target_is_directory=True)
    except FileExistsError:
        pass


def installed_metadata():
    target = target_dir()
    if target.is_symlink() or not (target/'.luma-installed').is_file():
        raise RuntimeError('Install Luma once using tools/install.py before using the updater.')
    meta = json.loads((target/'metadata.json').read_text())
    if meta.get('uuid') != session.UUID or type(meta.get('version')) is not int:
        raise RuntimeError('Invalid local Luma metadata. Reinstall from a trusted package.')
    return meta


def stage(staging, source_dir, loader, metadata):
    # Hash exactly what was staged. A changed dependency must get a new URI
    # even when the developer hasn't bumped metadata.version yet.
    source = staging/'source'
    shutil.copytree(source_dir, source, ignore=shutil.ignore_patterns('__pycache__', '*.pyc', 'gschemas.compiled'))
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
    shutil.copy2(loader, staging/'extension.js')
    # GNOME opens preferences separately. Keep root helpers and artwork
    # available to desktops still running a pre-loader version of Luma.
    for item in [release/'prefs.js', *release.glob('*.py')]:
        shutil.copy2(item, staging/item.name)
    for name in ('schemas', 'assets'):
        shutil.copytree(release/name, staging/name, copy_function=os.link)
    meta = json.loads((release/'metadata.json').read_text())
    if meta != metadata:
        raise RuntimeError('The package changed during installation. Try again.')
    meta['luma-build'] = build
    meta['luma-loader'] = hashlib.sha256((staging/'extension.js').read_bytes()).hexdigest()
    (staging/'metadata.json').write_text(json.dumps(meta, indent=2) + '\n')
    (staging/'.luma-installed').touch()
    return meta


def deploy(source_dir, loader, metadata, *, update=False):
    """Install only from staged files, with a single writer and a live rollback."""
    target = target_dir()
    target.parent.mkdir(parents=True, exist_ok=True)
    session.DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (session.DIR/'install.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if target.is_symlink() or (target.exists() and not (target/'.luma-installed').is_file()):
            raise RuntimeError('Refusing to overwrite a separate extension at ' + str(target))
        if update:
            # A competing installer may have finished during the download.
            current = installed_metadata()
            if metadata['version'] <= current['version']:
                raise RuntimeError('The installed version changed. Check for updates again.')
        with tempfile.TemporaryDirectory(dir=target.parent) as temp:
            temp = Path(temp)
            meta = stage(temp/'new', source_dir, loader, metadata)
            result = activate(temp, target, meta)
            try:
                manage_font(target)
            except OSError as error:
                # The desktop fallback remains usable on read-only font paths.
                warnings.warn(f'Albert Sans unavailable: {error}')
            return result


def activate(temp, target, meta):
    staging, old = temp/'new', temp/'old'
    running = session.runtime_call('Status')
    if running and running['busy']:
        raise RuntimeError('Another Luma update is in progress.')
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
            return session.reload_installed(meta, running)
        return None
    except BaseException as error:
        if target.exists():
            target.rename(temp/'failed')
        if old.exists():
            old.rename(target)
        raise RuntimeError(f'Luma installation rolled back. {error}') from error
