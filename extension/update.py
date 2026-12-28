#!/usr/bin/python3
"""User-initiated updates from a stable release, main (Beta) or a trusted ZIP."""
import argparse
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import zipfile

import doctor

REPO = 'athul-binu/luma-gnome'
API = f'repos/{REPO}'
MAX_ARCHIVE = 48 * 1024 * 1024
MAX_SOURCE = 24 * 1024 * 1024
ACCESS_ERROR = ('GitHub access is required. Sign in with the GitHub CLI using an account with '
                'repository access, or choose a trusted Luma ZIP.')


class UpdateError(Exception):
    pass


def metadata(raw):
    data = json.loads(raw)
    if (not isinstance(data,dict) or data.get('uuid') != doctor.UUID or
            type(data.get('version')) is not int or data['version'] <= 0 or
            data.get('settings-schema') != 'org.gnome.shell.extensions.luma' or
            not isinstance(data.get('shell-version'),list) or
            not all(isinstance(v,str) for v in data['shell-version'])):
        raise UpdateError('This is not a compatible Luma package.')
    return data


def public_get(host, path, limit):
    # No redirects or credentials. Only these two fixed GitHub hosts are used.
    conn = http.client.HTTPSConnection(host, timeout=15)
    try:
        conn.request('GET', '/'+path, headers={'User-Agent':'Luma-updater',
                                               'Accept':'application/vnd.github.raw+json'})
        response = conn.getresponse()
        if response.status in (401,403,404,429):
            raise PermissionError(ACCESS_ERROR)
        if response.status != 200:
            raise UpdateError(f'GitHub returned HTTP {response.status}. Try again later.')
        data = response.read(limit+1)
        if len(data) > limit:
            raise UpdateError('Download exceeds the size limit.')
        return data
    finally:
        conn.close()


def command(args, cwd, output=subprocess.PIPE):
    env = dict(os.environ, GH_PROMPT_DISABLED='1', GIT_TERMINAL_PROMPT='0', GIT_ASKPASS='/bin/false')
    # Never let an inherited checkout override the private staging directory.
    for key in ('GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR','GIT_OBJECT_DIRECTORY'):
        env.pop(key,None)
    result = subprocess.run(args,cwd=cwd,env=env,stdin=subprocess.DEVNULL,
                            stdout=output,stderr=subprocess.DEVNULL,timeout=60)
    if result.returncode:
        raise UpdateError(ACCESS_ERROR)
    return result.stdout


def release_commit(fetch, release):
    """Resolve lightweight and annotated release tags to an exact commit."""
    tag = release.get('tag_name', '')
    if (release.get('draft') is not False or release.get('prerelease') is not False
            or not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9._+-]{0,127}', tag)):
        raise UpdateError('Invalid stable release. Choose a trusted Luma ZIP.')
    obj = json.loads(fetch(f'{API}/git/ref/tags/{tag}'))['object']
    if obj['type'] == 'tag' and re.fullmatch('[0-9a-f]{40}', obj['sha']):
        obj = json.loads(fetch(f"{API}/git/tags/{obj['sha']}"))['object']
    if obj['type'] != 'commit':
        raise UpdateError('The release tag does not identify a commit.')
    return obj['sha']


def github(directory, development=False):
    """Resolve one revision and use it for both the check and download."""
    ref = f'{API}/git/ref/heads/main' if development else f'{API}/releases/latest'
    client = 'https'
    # A graphical session can have a shorter PATH than the user's terminal.
    gh = ['gh','api','--hostname','github.com','-H','Accept: application/vnd.github.raw+json']

    def fetch(path):
        if client == 'gh':
            return command([*gh,path],directory)
        return public_get('api.github.com',path,256*1024)

    try:
        head = fetch(ref)
    except PermissionError:
        # Authentication stays inside the user's existing GitHub or Git client.
        head = None
        cli = shutil.which('gh') or shutil.which('gh',path=os.pathsep.join(
            [str(Path.home()/'.local/bin'),'/usr/local/bin','/usr/bin','/snap/bin']))
        if cli:
            gh[0] = cli
            try:
                client = 'gh'
                head = fetch(ref)
            except UpdateError:
                client = 'https'
        if not head:
            if not development:
                raise UpdateError('No stable release is visible. For private access, sign in with GitHub CLI or choose a trusted ZIP.')
            if not shutil.which('git'):
                raise UpdateError(ACCESS_ERROR)
            return git_snapshot(directory)
    data = json.loads(head)
    revision = data['object']['sha'] if development else release_commit(fetch, data)
    if not re.fullmatch('[0-9a-f]{40}',revision):
        raise UpdateError('GitHub returned an invalid revision.')
    path = f'{API}/contents/extension/metadata.json?ref={revision}'
    raw = fetch(path)

    def download(dest):
        if client == 'gh':
            with dest.open('wb') as archive:
                command([*gh,f'{API}/zipball/{revision}'],directory,archive)
        else:
            dest.write_bytes(public_get('codeload.github.com',f'{REPO}/zip/{revision}',MAX_ARCHIVE))

    return metadata(raw),revision,download


def git_snapshot(directory):
    # Fallback for private installations already authorized with Git. No
    # checkout, pull or changes to the user's working tree are needed.
    repo = directory/'snapshot'
    command(['git','clone','--depth=1','--filter=blob:none','--no-tags','--no-checkout','--branch','main',
             f'https://github.com/{REPO}.git',str(repo)],directory)
    revision = command(['git','rev-parse','HEAD'],repo).decode().strip()
    raw = command(['git','show','HEAD:extension/metadata.json'],repo)

    def download(dest):
        with dest.open('wb') as archive:
            command(['git','archive','--format=zip','--prefix=Luma/','HEAD','extension','tools/loader.js'],
                    repo,archive)
    return metadata(raw),revision,download


def unpack(archive, directory):
    """Copy only runtime files. Never execute a downloaded installer."""
    if not archive.is_file() or archive.stat().st_size > MAX_ARCHIVE:
        raise UpdateError('Select a regular Luma ZIP smaller than 48 MB.')
    with zipfile.ZipFile(archive) as package:
        files = package.infolist()
        if len(files) > 1024:
            raise UpdateError('Too many files in this ZIP.')
        roots = [item.filename[:-len('extension/metadata.json')] for item in files
                 if re.fullmatch(r'(?:[^/]+/)?extension/metadata\.json',item.filename)]
        if len(roots) != 1:
            raise UpdateError('Expected one Luma extension in this ZIP.')
        root = roots[0]
        total = 0
        for item in files:
            name = item.filename
            kind = stat.S_IFMT(item.external_attr >> 16)
            if (name.startswith('/') or '\\' in name or any(p in ('','.','..') for p in name.rstrip('/').split('/')) or
                    kind not in (0,stat.S_IFDIR,stat.S_IFREG) or item.flag_bits & 1):
                raise UpdateError('The ZIP contains an unsafe or encrypted entry.')
            if item.is_dir() or not name.startswith(root):
                continue
            relative = name[len(root):]
            if relative != 'tools/loader.js' and not relative.startswith('extension/'):
                continue
            path = directory/relative
            font = relative in ('extension/assets/fonts/AlbertSans.ttf', 'extension/assets/fonts/OFL.txt')
            if not font and path.suffix not in ('.js','.py','.xml','.css','.png','.json'):
                continue
            total += item.file_size
            if total > MAX_SOURCE or item.file_size > 8*1024*1024 or path.exists():
                raise UpdateError('Duplicate or oversized file in the update.')
            path.parent.mkdir(parents=True,exist_ok=True)
            data = package.read(item)
            if path.suffix == '.py':
                compile(data,relative,'exec')
            path.write_bytes(data)
    source = directory/'extension'
    fonts = source/'assets/fonts'
    if (fonts/'AlbertSans.ttf').is_file() != (fonts/'OFL.txt').is_file():
        raise UpdateError('Missing Albert Sans font or license in the Luma update.')
    meta = metadata((source/'metadata.json').read_bytes())
    if meta['version'] < 34:
        raise UpdateError('This ZIP predates the Luma updater. Choose v34 or newer.')
    # codex.png is now a copy of our Lagoon texture, retained because older
    # installed updaters require this path before accepting a new release ZIP.
    required = ('extension.js','prefs.js','session.py','doctor.py','readings.py','stylesheet.css',
                'deploy.py','update.py','assets/codex.png','schemas/org.gnome.shell.extensions.luma.gschema.xml')
    if not (directory/'tools/loader.js').is_file() or any(not (source/f).is_file() for f in required):
        raise UpdateError('The Luma update is incomplete. Get a fresh v34 or newer ZIP.')
    return meta


def run(directory, *, archive=None, check=False, expected=None, development=False):
    import deploy
    current = deploy.installed_metadata()['version']
    source = directory/'package'
    if archive is None:
        candidate, revision, download = github(directory, development=development)
    else:
        # Check and apply the exact bytes selected in Settings, even if a file
        # at the same path is replaced between clicks.
        if not archive.is_file() or archive.stat().st_size > MAX_ARCHIVE:
            raise UpdateError('Select a regular Luma ZIP smaller than 48 MB.')
        local = directory/'local.zip'
        shutil.copyfile(archive,local)
        with local.open('rb') as stream:
            revision = hashlib.file_digest(stream,'sha256').hexdigest()
    if expected and revision != expected:
        raise UpdateError('The update changed. Check again before installing.')
    if archive is not None:
        candidate = unpack(local,source)
    version = candidate['version']
    result = dict(current=current,version=version,revision=revision)
    if version <= current:
        message = (f'Luma v{current} is up to date.' if version == current else
                   f'Installed v{current} is newer than v{version}. No changes made.')
        return dict(result,state='current',message=message)
    errors = [row['detail'] for row in doctor.dependencies(candidate['shell-version']) if row['state']=='error']
    if errors:
        raise UpdateError(' '.join(errors)+' See Diagnostics before updating.')
    if check:
        return dict(result,state='available',message=f'Luma v{version} is available.')
    if archive is None:
        local = directory/'github.zip'
        download(local)
        if unpack(local,source) != candidate:
            raise UpdateError('Downloaded metadata differs from the checked version.')
    active = deploy.deploy(source/'extension',source/'tools/loader.js',candidate,update=True)
    if active is None:
        return dict(result,state='pending',message=f'Installed v{version}. Sign out and back in to activate it.')
    return dict(result,state='updated',message=f'Luma v{version} installed and hot-reloaded.')


def selected_channel(args):
    if args.file:
        return None
    if args.channel:
        return args.channel
    from session import luma_settings
    return luma_settings().get_string('update-channel')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check',action='store_true',help='Check for updates without installing')
    source = parser.add_mutually_exclusive_group()
    source.add_argument('--file',type=Path,metavar='ZIP',help='Install a local ZIP from a trusted source')
    source.add_argument('--channel',choices=('stable','beta'),help='Override the channel saved in Settings for this command')
    source.add_argument('--development',dest='channel',action='store_const',const='beta',help='Alias for --channel beta')
    parser.add_argument('--json',action='store_true',help='Output the result as JSON')
    parser.add_argument('--expect',help=argparse.SUPPRESS)
    args = parser.parse_args()
    os.umask(0o077)
    try:
        if os.geteuid() == 0:
            raise UpdateError('Run the update as your desktop user.')
        with tempfile.TemporaryDirectory(prefix='luma-update-') as temp:
            channel = selected_channel(args)
            result = run(Path(temp),archive=args.file,check=args.check,expected=args.expect,development=channel=='beta')
            if channel:
                result['channel'] = channel
    except (UpdateError,RuntimeError) as exc:
        result = dict(state='error',message=str(exc))
    except (ImportError,subprocess.CalledProcessError):
        result = dict(state='error',message='Check system dependencies and package schemas in Diagnostics.')
    except (ValueError,KeyError,TypeError,SyntaxError,zipfile.BadZipFile,EOFError):
        result = dict(state='error',message='Invalid Luma package or metadata. Get a fresh copy.')
    except (OSError,subprocess.TimeoutExpired,http.client.HTTPException):
        result = dict(state='error',message='Could not read the update. Check your connection, file and available disk space.')
    except Exception:
        result = dict(state='error',message='Update failed. Check Luma status and try again in an unlocked GNOME session.')
    print(json.dumps(result) if args.json else result['message'])
    return int(result['state']=='error')


if __name__ == '__main__':
    sys.exit(main())
