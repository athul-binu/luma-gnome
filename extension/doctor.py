#!/usr/bin/python3
"""Local diagnostics shared by the installer, luma-desktop and Preferences.

Keep top-level imports standard-library only. A broken Python binding is
exactly when users most need this command to work.
"""
import argparse
import importlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
from providers import Graphics, devices, find_codex

UUID = 'luma@athul.local'
ROOT = Path(__file__).resolve().parent
MODULES = {
    'python3-gi': ('Python bindings', 'gi.repository.Gio', 'gi.repository.GLib'),
    'python3-dbus': ('D-Bus bindings', 'dbus.service', 'dbus.mainloop.glib'),
    'python3-psutil': ('System metrics', 'psutil'),
    'gir1.2-upowerglib-1.0': ('Power management', 'gi.repository.UPowerGlib'),
    'python3-pil': ('Artwork and wallpaper', 'PIL.Image', 'PIL.ImageDraw', 'PIL.ImageFilter', 'PIL.ImageOps'),
}
COMPILER = 'libglib2.0-bin'
PACKAGES = (*MODULES, COMPILER)
NAMES = {'cpu':'CPU', 'ram':'Memory', 'gpu':'GPU', 'codex':'Codex', 'claude':'Claude'}


def check(group, title, state, detail, package=None):
    return dict(group=group, title=title, state=state, detail=detail, package=package)


def dependencies(supported=None):
    if supported is None:
        supported = json.loads((ROOT/'metadata.json').read_text())['shell-version']
    try:
        output = subprocess.check_output(['gnome-shell','--version'], text=True, timeout=5,
                                         stderr=subprocess.DEVNULL)
        version = re.search(r'GNOME Shell (\d+)', output)
    except (OSError, subprocess.SubprocessError):
        version = None
    compatible = bool(version and version[1] in supported)
    shell = version[1] if version else 'unavailable'
    detail = f'Version {shell}' if compatible else f'Found {shell}. Requires GNOME Shell ' + ' or '.join(supported)
    rows = [check('System','GNOME Shell','ok' if compatible else 'error',detail)]
    if not shutil.which('glib-compile-schemas'):
        rows.append(check('System','Settings compiler','error','Missing glib-compile-schemas',COMPILER))
    for package, (name, *modules) in MODULES.items():
        try:
            for module in modules:
                if module == 'gi.repository.UPowerGlib':
                    import gi
                    gi.require_version('UPowerGlib','1.0')
                importlib.import_module(module)
        except Exception:
            optional = package == 'python3-pil'
            state = 'warning' if optional else 'error'
            detail = f'{package} is missing or failed to load.'
            if optional:
                detail += ' Only image features are affected.'
            rows.append(check('System',name,state,detail,package))
        else:
            rows.append(check('System',name,'ok',package))
    return rows


def missing_packages(rows):
    # Never use error messages or user-provided strings as package names.
    missing = {row['package'] for row in rows}
    return [name for name in PACKAGES if name in missing]


def gpu_check():
    try:
        from readings import Nvidia
    except ImportError:
        return check('Readings','GPU','warning','Repair the Python dependencies first.')
    gpu = Graphics(Nvidia())
    try:
        value, details = gpu.read()
    except (OSError,AttributeError,ValueError):
        vendors = {v for v,_ in devices()}
        if '0x10de' in vendors:
            detail = 'NVIDIA counters unavailable. Check the driver with nvidia-smi.'
        elif '0x8086' in vendors:
            detail = 'Intel detected. No readable i915 or Xe counters for your running applications.'
        elif '0x1002' in vendors:
            detail = 'AMD detected. The driver does not expose a readable gpu_busy_percent.'
        else:
            detail = 'No supported GPU counters found.'
        return check('Readings','GPU','warning',detail)
    finally:
        gpu.close()
    if details.get('estimate'):
        return check('Readings','GPU','ok','Intel DRM counters readable. Estimates the busiest engine across accessible clients.')
    if value is None:
        return check('Readings','GPU','warning','The driver did not report GPU utilization.')
    return check('Readings','GPU','ok',(details.get('device') or 'NVIDIA')+' utilization is readable.')


def codex_check(live):
    # Prefer the desktop environment's view over an interactive terminal's PATH.
    found = find_codex()
    if live.get('codex') == 'available':
        return check('Readings','Codex','ok','The helper received account limits.')
    if not live.get('hasCodex',bool(found)):
        detail = ('Found in Terminal, but GNOME cannot find it.' if found else 'Codex CLI was not found.')
        return check('Readings','Codex','warning',detail+' Install Codex CLI or link its executable in ~/.local/bin.')
    if live.get('codex') == 'unavailable':
        return check('Readings','Codex','warning','CLI found, but no limits were returned. Check codex login status and the selected profile.')
    return check('Readings','Codex','info','CLI found. Open AI usage and recheck to verify quota data.')


def live_status():
    from gi.repository import Gio, GLib
    bus = Gio.bus_get_sync(Gio.BusType.SESSION,None)
    def call(service,path,interface,method,args=None):
        return bus.call_sync(service,path,interface,method,args,None,
                             Gio.DBusCallFlags.NO_AUTO_START,2500,None).unpack()[0]
    helper = call('org.freedesktop.DBus','/org/freedesktop/DBus','org.freedesktop.DBus',
                  'NameHasOwner',GLib.Variant('(s)',('org.gnome.Shell.Extensions.Luma',)))
    try:
        state = json.loads(call('org.gnome.Shell','/org/gnome/Shell/Extensions/LumaDiagnostics',
                                'org.gnome.Shell.Extensions.LumaDiagnostics','Status'))
    except GLib.Error:
        state = {}
    return helper, state


def layout_rows(live):
    rows = []
    disabled = [name for key,name in NAMES.items() if key in live['disabled']]
    rows.append(check('Bar layout','Widget switches','info' if disabled else 'ok',
                      'Off in Widgets: '+', '.join(disabled) if disabled else 'All usage widgets are enabled.'))
    for i,display in enumerate(live['displays'],1):
        shown = [name for key,name in NAMES.items() if key in display['visible']]
        overflow = [name for key,name in NAMES.items() if key in display['overflow']]
        detail = 'On bar: '+(', '.join(shown) or 'none')+'.'
        if overflow:
            detail += ' In More due to space: '+', '.join(overflow)+'.'
        if display['hidden']:
            detail += ' Bar temporarily hidden.'
        rows.append(check('Bar layout',f"Display {i} · {display['width']} logical px",
                          'info' if overflow or display['hidden'] else 'ok',detail))
    return rows


def diagnostics():
    rows = dependencies()
    try:
        helper,live = live_status()
    except Exception:
        helper,live = None,{}
    if live:
        rows.insert(0,check('Session','Luma','ok',f"Version {live['version']} is active."))
        rows.extend(layout_rows(live))
    else:
        rows.insert(0,check('Session','Luma','warning','No live layout report. Enable Luma v33 or newer in your GNOME session.'))
    ready = helper and live.get('ready',True)
    detail = ('Running' if ready else 'Unavailable. Run this in your GNOME session.' if helper is None else
              'Not connected. Check the packages below and recheck after Luma starts.')
    rows.insert(1,check('Session','Readings helper','ok' if ready else 'warning',detail))
    try:
        import psutil
        psutil.cpu_times()
        psutil.virtual_memory()
    except Exception:
        rows.append(check('Readings','CPU and memory','warning','System counters unavailable. Check python3-psutil.'))
    else:
        rows.append(check('Readings','CPU and memory','ok','Local CPU and memory counters are readable.'))
    if live.get('docks'):
        rows.append(check('Session','Dock conflict','warning',
                          'Still active: '+', '.join(live['docks'])+'. Disable the extra dock in GNOME Extensions.'))
    rows.extend([gpu_check(),codex_check(live)])
    missing = missing_packages(rows)
    if missing:
        rows.append(check('System','Ubuntu repair command','info','sudo apt install '+' '.join(missing)))
    order = ['Session','Bar layout','Readings','System']
    return sorted(rows, key=lambda row: order.index(row['group']))


def report(rows):
    return '\n'.join(f"[{row['state'].upper()}] {row['title']} — {row['detail']}" for row in rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--json',action='store_true',help='Output machine-readable checks')
    args = parser.parse_args()
    rows = diagnostics()
    print(json.dumps(rows) if args.json else report(rows))
    return int(any(row['state']=='error' for row in rows))


if __name__ == '__main__':
    sys.exit(main())
