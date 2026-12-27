"""Explicit, reversible setup for Claude Code's user-level statusLine."""
import fcntl
import json
import os
from pathlib import Path
import shlex
import sys
import tempfile
from claude_usage import CACHE, CONNECTION

CONFIG = Path(os.environ.get('CLAUDE_CONFIG_DIR') or Path.home()/'.claude')/'settings.json'
BACKUP = CONNECTION
STATE = BACKUP.parent
FILTER = Path(__file__).resolve().with_name('claude_usage.py')


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with tempfile.NamedTemporaryFile('w', dir=path.parent, delete=False) as tmp:
        try:
            json.dump(value, tmp, ensure_ascii=False, indent=2)
            tmp.write('\n')
            tmp.close()
            os.replace(tmp.name, path)
        finally:
            Path(tmp.name).unlink(missing_ok=True)


def wrapped(previous):
    if previous is not None and (not isinstance(previous, dict) or previous.get('type') != 'command'
                                 or not isinstance(previous.get('command'), str) or not previous['command'].strip()):
        raise ValueError('The existing status line is not a supported command.')
    path = shlex.quote(str(FILTER))
    # Keep the previous command intact. If Luma is removed, its input still reaches it.
    command = f'if [ -r {path} ]; then /usr/bin/python3 -I -S -B {path}; else cat; fi'
    if previous:
        if 'claude_usage.py' in previous['command']:
            raise ValueError('A Luma command is already configured. Check the status line.')
        command += ' | (\n' + previous['command'] + '\n)'
    else:
        command += ' >/dev/null'
    return {**(previous or {}), 'type':'command', 'command':command}


def configure(action):
    if CONFIG.is_symlink():
        raise ValueError('Manage the linked Claude Code settings file manually.')
    original = CONFIG.read_bytes() if CONFIG.exists() else None
    settings = json.loads(original) if original is not None else {}
    if not isinstance(settings, dict):
        raise ValueError('Expected a JSON object in Claude Code settings.')
    current = settings.get('statusLine')
    backup = json.loads(BACKUP.read_bytes()) if BACKUP.exists() else None
    if backup and (backup['path'] != str(CONFIG) or current != backup['installed']):
        raise ValueError('Claude Code settings changed. Review the saved status line before reconnecting.')
    if action == 'status':
        return 'connected' if backup else 'disconnected'
    if (action == 'connect') == bool(backup):
        return 'connected' if backup else 'disconnected'
    if action == 'connect':
        settings['statusLine'] = wrapped(current)
        write(BACKUP, dict(path=str(CONFIG), previous=current, installed=settings['statusLine']))
    elif backup['previous'] is None:
        settings.pop('statusLine')
    else:
        settings['statusLine'] = backup['previous']
    try:
        if (CONFIG.read_bytes() if CONFIG.exists() else None) != original:
            raise ValueError('Claude settings changed. Try again.')
        write(CONFIG, settings)
    except Exception:
        if action == 'connect':
            BACKUP.unlink(missing_ok=True)
        raise
    if action == 'disconnect':
        BACKUP.unlink()
        CACHE.unlink(missing_ok=True)
        return 'disconnected'
    return 'connected'


if __name__ == '__main__':
    os.umask(0o077)
    if sys.argv[1:] not in (['status'], ['connect'], ['disconnect']):
        sys.exit('Choose status, connect or disconnect.')
    try:
        STATE.mkdir(parents=True, exist_ok=True, mode=0o700)
        with (STATE/'claude.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            print(configure(sys.argv[1]))
    except (OSError, ValueError, KeyError, TypeError) as error:
        sys.exit(str(error))
