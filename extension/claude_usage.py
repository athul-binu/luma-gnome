"""Read local Claude usage summaries. As a filter, pass status-line input through unchanged."""
import json
import os
from pathlib import Path
import stat
import sys
import tempfile
import time
from datetime import datetime

CACHE = Path(os.environ.get('XDG_CACHE_HOME') or Path.home()/'.cache')/'luma/claude-usage.json'
CONNECTION = Path(os.environ.get('XDG_STATE_HOME') or Path.home()/'.local/state')/'luma/claude-statusline.json'
MAX_SIZE = 65536
FAMILIES = ('Opus', 'Sonnet', 'Haiku')
# Known limit names only. Never persist arbitrary fields from status-line input.
WINDOWS = {
    'five_hour': (300, None),
    'seven_day': (10080, None),
    'seven_day_sonnet': (10080, 'Sonnet · weekly'),
    'seven_day_opus': (10080, 'Opus · weekly'),
    'seven_day_cowork': (10080, 'Cowork · weekly'),
    'seven_day_oauth_apps': (10080, 'Apps · weekly'),
    'spend_limit': (None, 'Spend limit'),
    'extra_usage': (None, 'Extra usage'),
}


def summary(limits, now):
    result = {}
    if not isinstance(limits, dict):
        return result
    for name in WINDOWS:
        item = limits.get(name)
        if not isinstance(item, dict) or item.get('is_enabled') is False:
            continue
        used = item.get('used_percentage', item.get('utilization'))
        if type(used) not in (int, float) or not 0 <= used <= 100:
            continue
        reset = item.get('resets_at')
        if isinstance(reset, str):
            try:
                parsed = datetime.fromisoformat(reset.replace('Z', '+00:00'))
                reset = parsed.timestamp() if parsed.tzinfo else None
            except (ValueError, OverflowError, OSError):
                continue
        if reset is not None and (type(reset) not in (int, float) or not now < reset < 253402300800):
            continue
        result[name] = {'used_percentage': int(used + .5), 'resets_at': int(reset) if reset else None}
    return result


def save_status(raw):
    data = json.loads(raw)
    limits = summary(data.get('rate_limits'), time.time())
    if not limits:
        return
    model = data.get('model') or {}
    name = str(model.get('display_name') or model.get('id') or '').lower()
    limits['family'] = next((family for family in FAMILIES if family.lower() in name), None)
    CACHE.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile('w', dir=CACHE.parent, delete=False) as tmp:
        try:
            json.dump(limits, tmp)
            tmp.close()
            os.replace(tmp.name, CACHE)
        finally:
            Path(tmp.name).unlink(missing_ok=True)


def read_cache(now):
    fd = os.open(CACHE, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as stream:
        info = os.fstat(fd)
        if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or
                info.st_mode & 0o022 or not 0 <= now - info.st_mtime <= 86400 or info.st_size > MAX_SIZE):
            return None
        raw = stream.read(MAX_SIZE + 1)
        if len(raw) > MAX_SIZE:
            return None
        data = json.loads(raw)
        limits = summary(data, now)
    rows = []
    for name, item in limits.items():
        minutes, label = WINDOWS[name]
        reset = item['resets_at']
        if reset is None and now - info.st_mtime > 3600:
            continue
        rows.append(dict(used=item['used_percentage'], minutes=minutes, reset=reset, label=label))
    if rows and data.get('family') in FAMILIES:
        rows[0]['badge'] = data['family']
    return (int(info.st_mtime), rows) if rows else None


def claude():
    try:
        return read_cache(time.time())
    except (OSError, ValueError, RecursionError):
        return None


if __name__ == '__main__':
    raw = sys.stdin.buffer.read()
    try:
        # An existing Claude session can retain the command after disconnect.
        if CONNECTION.is_file():
            save_status(raw)
    except (OSError, AttributeError, ValueError, RecursionError):
        # Unavailable limits or read-only storage must not break the terminal.
        pass
    sys.stdout.buffer.write(raw)
