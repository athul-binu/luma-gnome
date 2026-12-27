"""Change only the disposable headless Mutter display configuration."""
import os
from pathlib import Path
import time
from gi.repository import Gio,GLib

run=Path(os.environ['RUN'])
if not (run.parent == Path('/tmp') and run.name.startswith('luma-session.') and
        Path.home()==run/'home' and os.environ.get('WAYLAND_DISPLAY')=='luma-test'):
    raise SystemExit('Expected isolated.sh private session')
bus=Gio.bus_get_sync(Gio.BusType.SESSION,None)
def call(method,args=None):
    return bus.call_sync('org.gnome.Mutter.DisplayConfig','/org/gnome/Mutter/DisplayConfig',
                         'org.gnome.Mutter.DisplayConfig',method,args,None,
                         Gio.DBusCallFlags.NO_AUTO_START,3000,None).unpack()

for _ in range(100):
    if (run/'ready').is_file():
        break
    time.sleep(.15)
else:
    raise SystemExit('No private test probe')
serial,monitors,logical,props=call('GetCurrentState')
config=[]
x=0
scaled=False
for spec,modes,metadata in monitors:
    connector=spec[0]
    if not connector.startswith('Meta-') or len(monitors)!=3:
        raise SystemExit('Refusing non-virtual output '+connector)
    mode=next(m for m in modes if m[-1].get('is-current'))
    change=mode[1]==1920 and not scaled
    scale=1.25 if change else 1.
    if scale not in mode[5]:
        raise SystemExit(f'Unsupported scale on {connector} {mode}')
    config.append((x,0,scale,0,x==0,[(connector,mode[0],{})]))
    x+=round(mode[1]/scale)
    scaled |= change
assert scaled
call('ApplyMonitorsConfig',GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})',
     (serial,1,config,{'layout-mode':GLib.Variant('u',1)})))
print('Isolated scales', [item[2] for item in call('GetCurrentState')[2]])
