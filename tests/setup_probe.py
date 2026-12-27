"""Drive the GTK setup assistant in tests/setup.sh only."""
from pathlib import Path
import os
import subprocess
import sys
import time

root = Path.home().parent
if not (str(root).startswith('/tmp/luma-setup.') and Path.home() == root/'home'
        and os.environ.get('XDG_DATA_HOME') == str(root/'data') and os.environ.get('DBUS_SESSION_BUS_ADDRESS')):
    sys.exit('Run bash tests/setup.sh')
app_root = Path(sys.argv[1]).resolve()
os.chdir(app_root)
sys.path.insert(0, str(app_root/'tools'))
from setup import Adw, GLib, Setup, deploy

app = Adw.Application(application_id='io.github.athul_binu.LumaSetupTest')
app.register()
window = Setup(app)
window.present()
target = deploy.target_dir()
control = Path.home()/'.local/bin/luma-desktop'
guard = root/'config/autostart/luma-session-check.desktop'


def wait():
    start = time.monotonic()
    while window.busy or time.monotonic() - start < .35:
        if time.monotonic() - start > 30:
            raise TimeoutError('Setup did not finish')
        GLib.MainContext.default().iteration(False)
        time.sleep(.003)
    if window.current == 'failed':
        raise AssertionError(window.body.get_first_child().get_next_sibling().get_label())


def step(page):
    wait()
    assert window.current == page, window.current
    if Path('/usr/bin/import').exists():
        name = 'manage' if page == 'welcome' and window.installed else page
        subprocess.run(['import', '-window', 'root', '-trim', '+repage', str(root/(name+'.png'))],check=True)
    window.next.emit('clicked')


def setting(key):
    return subprocess.check_output(['gsettings', '--schemadir', target/'schemas', 'get',
                                    'org.gnome.shell.extensions.luma', key], text=True).strip()


step('welcome')
step('appearance')
window.show_page('welcome')
assert not target.exists() and not control.exists()
step('welcome')
step('appearance')
step('location')
step('widgets')
window.values['weather-city'] = 'London'
window.values['bottom-bar'] = True
step('privacy')
wait()
assert window.current == 'done' and target.exists() and control.exists() and guard.exists()
assert setting('weather-city') == "'London'" and setting('bottom-bar') == 'true'
assert setting('clipboard-enabled') == setting('notification-previews') == setting('show-codex') == 'false'
assert (target/'extension.js').read_bytes() == (app_root/'tools/loader.js').read_bytes()
assert (target/'update.py').read_bytes() == (app_root/'extension/update.py').read_bytes()
window.show_page('welcome')
step('welcome')
wait()
assert setting('weather-city') == "'London'" and setting('bottom-bar') == 'true'
pins = root/'data/luma/pins'
pins.mkdir(parents=True,exist_ok=True)
pin = pins/('11111111-1111-4111-8111-111111111111.txt')
pin.write_text('sample')
unrelated = pins/'notes.txt'
unrelated.write_text('keep')
window.show_page('remove')
step('remove')
wait()
assert not target.exists() and not control.exists() and not guard.exists() and pin.exists()
subprocess.run(['/usr/bin/python3','-B','tools/install.py'], check=True, stdout=subprocess.DEVNULL)
assert setting('weather-city') == "'London'"
guard.write_text('other launcher')
cmd = ['/usr/bin/python3','-B','tools/uninstall.py','--yes','--erase']
denied = subprocess.run(cmd,capture_output=True,text=True)
assert denied.returncode != 0 and 'Unrecognized file' in denied.stderr and target.exists() and pin.exists()
guard.unlink()
subprocess.run(cmd,check=True)
assert not target.exists() and not control.exists() and not pin.exists() and unrelated.exists()
window.close()
print('GTK setup, reinstallation, removal, marker checks and pin preservation passed')
