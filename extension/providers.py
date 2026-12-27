"""Local executable discovery and Linux DRM counters. No shell startup or privilege changes."""
import os
from pathlib import Path
import re
import shutil
import time


def find_codex():
    home = Path.home()
    paths = [p for p in os.get_exec_path() if os.path.isabs(p)]
    paths += [str(home/p) for p in ('.local/bin', 'bin', '.npm-global/bin', '.npm/bin',
              '.volta/bin', '.local/share/pnpm', '.local/share/mise/shims',
              '.asdf/shims', '.bun/bin', '.cargo/bin', '.nvm/current/bin')]
    paths += ['/usr/local/bin', '/usr/bin', '/snap/bin', '/home/linuxbrew/.linuxbrew/bin']
    found = shutil.which('codex', path=os.pathsep.join(paths))
    if found:
        return found
    for pattern in ('.nvm/versions/node/v*/bin', '.local/share/fnm/node-versions/v*/installation/bin',
                    '.fnm/node-versions/v*/installation/bin', '.local/share/mise/installs/node/*/bin'):
        versions = sorted(home.glob(pattern), key=lambda p:tuple(map(int,re.findall(r'\d+',str(p.relative_to(home))))), reverse=True)
        for directory in versions:
            found = shutil.which('codex', path=str(directory))
            if found:
                return found
    return None


def devices(root=Path('/sys/class/drm')):
    result = []
    for path in sorted(root.glob('card[0-9]*')):
        if not re.fullmatch(r'card\d+',path.name):
            continue
        try:
            device = path/'device'
            result.append(((device/'vendor').read_text().strip().lower(), device))
        except OSError:
            continue
    return result


class Amd:
    def __init__(self, device):
        self.device = device

    def read(self):
        def counter(name):
            return int((self.device/name).read_text())
        value = counter('gpu_busy_percent')
        if not 0 <= value <= 100:
            raise ValueError('Invalid AMD utilization')
        info = dict(device='AMD graphics')
        try:
            total = counter('mem_info_vram_total')
            used = counter('mem_info_vram_used')
            if 0 <= used <= total and total:
                info.update(total=total, used=used)
        except (OSError, ValueError):
            pass
        return value, info


def drm_client(text, pci):
    fields = dict(line.split(':',1) for line in text.splitlines() if ':' in line)
    if fields.get('drm-driver','').strip() not in ('i915','xe'):
        return None
    if fields.get('drm-pdev',pci).strip() != pci:
        return None
    client = fields.get('drm-client-id','').strip()
    if not client.isdigit():
        return None
    def number(key):
        parts = fields.get(key,'').split()
        return int(parts[0]) if parts and parts[0].isdigit() else None
    engines = {}
    for key in fields:
        if key.startswith('drm-engine-capacity-'):
            continue
        if key.startswith('drm-engine-'):
            engine = key.removeprefix('drm-engine-')
            total = None
        elif key.startswith('drm-cycles-'):
            engine = key.removeprefix('drm-cycles-')
            total = number('drm-total-cycles-'+engine)
            if total is None or 'drm-engine-'+engine in fields:
                continue
        else:
            continue
        busy = number(key)
        if busy is not None:
            engines[engine] = (busy,total,number('drm-engine-capacity-'+engine) or 1)
    return (client, engines) if engines else None


class Intel:
    """Estimate the busiest engine from accessible same-user DRM clients."""
    def __init__(self, device, proc=Path('/proc')):
        self.proc = proc
        self.pci = device.resolve().name
        self.nodes = {'/dev/dri/'+p.name for p in (device/'drm').glob('*')
                      if re.fullmatch(r'(card|renderD)\d+',p.name)}
        self.paths = []
        self.refresh = 0
        self.previous = {}

    def discover(self):
        if not self.nodes:
            return
        for process in self.proc.iterdir():
            if not process.name.isdigit():
                continue
            try:
                if process.stat().st_uid != os.getuid():
                    continue
                for fd in (process/'fd').iterdir():
                    try:
                        if os.readlink(fd) in self.nodes:
                            yield process/'fdinfo'/fd.name
                    except OSError:
                        continue
            except OSError:
                continue

    def read(self):
        if time.monotonic() >= self.refresh:
            self.paths = list(self.discover())
            self.refresh = time.monotonic()+15
        samples = {}
        active = []
        seen = set()
        loads = {}
        now = time.monotonic_ns()
        for path in self.paths:
            try:
                # Descriptors may have been reused since discovery.
                if os.readlink(path.parent.parent/'fd'/path.name) not in self.nodes:
                    continue
                client = drm_client(path.read_text(), self.pci)
            except (OSError,UnicodeError):
                continue
            if not client:
                continue
            ident, engines = client
            if ident in seen:
                continue
            seen.add(ident)
            active.append(path)
            for name,(busy,total,capacity) in engines.items():
                key = (ident,name)
                ticks = now if total is None else total
                previous = self.previous.get(key)
                if previous:
                    old, start = previous
                    busy = max(busy,old)
                    if ticks > start:
                        loads[name] = loads.get(name,0)+(busy-old)/((ticks-start)*capacity)
                samples[key] = busy,ticks
        self.paths = active
        self.previous = samples
        if not samples:
            raise OSError('No readable Intel DRM client counters')
        value = min(100,round(100*max(loads.values()))) if loads else None
        return value,dict(device='Intel graphics',estimate=True)


class Graphics:
    def __init__(self, nvidia):
        self.nvidia = nvidia
        self.active = None

    def read(self):
        if self.active:
            try:
                return self.active.read()
            except (OSError,ValueError,AttributeError):
                self.close()
        cards = devices()
        if not cards or any(code=='0x10de' for code,_ in cards):
            try:
                result = self.nvidia.read()
                if result[0] is not None or len(cards)<2:
                    self.active = self.nvidia
                    return result
            except (OSError,AttributeError):
                pass
            self.nvidia.close()
        for code,device in cards:
            provider = {'0x1002':Amd, '0x8086':Intel}.get(code)
            if provider:
                try:
                    backend = provider(device)
                    result = backend.read()
                except (OSError,ValueError):
                    continue
                self.active = backend
                return result
        raise OSError('No supported GPU counters')

    def close(self):
        self.active = None
        self.nvidia.close()
