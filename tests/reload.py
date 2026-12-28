"""Run only through LUMA_RELOAD_TEST=1 bash tests/isolated.sh."""
import json
import os
from pathlib import Path
import subprocess
import time
import zipfile

from gi.repository import Gio, GLib

run = Path(os.environ['RUN'])
assert run.parent == Path('/tmp') and run.name.startswith('luma-session.')
assert Path.home() == run/'home'
project = run/'project'
source = project/'extension'
control = Path.home()/'.local/bin/luma-desktop'
target = run/'data/gnome-shell/extensions/luma@athul.local'
marker = run/'active'


def status():
    return json.loads(subprocess.check_output([control, 'status']))


def wait_for(check):
    for _ in range(80):
        if check():
            return
        time.sleep(.2)
    raise AssertionError((status(), marker.read_text() if marker.exists() else None))


def install(failure=''):
    result = subprocess.run(['/usr/bin/python3', '-B', project/'tools/install.py'],
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=25)
    print(result.stdout, flush=True)
    assert bool(result.returncode) == bool(failure)
    assert failure in result.stdout
    assert len(list((target/'releases').iterdir())) <= 2
    return status()


def edit(path, before, after):
    text = path.read_text()
    assert before in text
    path.write_text(text.replace(before, after, 1))


def package():
    archive = run/'Luma test.zip'
    with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED) as bundle:
        for path in [*source.rglob('*'),project/'tools/loader.js']:
            if path.is_file() and path.suffix not in ('.compiled','.pyc'):
                bundle.write(path,Path('Luma')/path.relative_to(project))
        bundle.writestr('Luma/tools/install.py','raise SystemExit("Never run the ZIP installer")')
    return archive


def update(*args, state):
    outcome = subprocess.run([control,'update','--json','--file',package(),*args],
                             capture_output=True,text=True,cwd=run,timeout=25)
    report = json.loads(outcome.stdout)
    assert report['state']==state and outcome.returncode==int(state=='error'), (outcome,report)
    print(report['message'],flush=True)
    return report


wait_for(lambda: status()['hot_reload'] and status()['handover'])
original = status()
assert original['active'] and not original['pending']

if os.environ.get('LUMA_RELEASE_ZIP'):
    archive = Path(os.environ['LUMA_RELEASE_ZIP'])
    check = json.loads(subprocess.check_output([control,'update','--check','--json','--file',archive]))
    assert check['state']=='available' and check['version']==original['installed_version']+1
    subprocess.run([control,'update','--file',archive,'--expect',check['revision']],check=True)
    upgraded = status()
    assert upgraded['active'] and upgraded['hot_reload'] and not upgraded['pending']
    assert upgraded['running_version']==upgraded['installed_version']==check['version']
    assert upgraded['build']!=original['build']
    assert (target/'extension.js').read_bytes()==(project/'tools/loader.js').read_bytes()
    original = upgraded
    (source/'metadata.json').write_bytes((Path(os.environ['ROOT'])/'extension/metadata.json').read_bytes())
    print('Released ZIP hot-reloaded over the simulated older Debian installation',flush=True)


def verify_doctor():
    rows = json.loads(subprocess.check_output([control,'doctor','--json'],timeout=12))
    assert any(row['title']=='Readings helper' and row['state']=='ok' for row in rows), rows
    displays = [row for row in rows if row['title'].startswith('Display ')]
    assert len(displays)==3, rows
    # Real theme/icon widths can let every metric fit even on the small output.
    # The model and doctor unit tests separately exercise actual overflow.
    small = [row for row in displays if '1366' in row['title']]
    assert len(small)==1 and small[0]['detail'].startswith('On bar: '), displays
    for name in ('CPU', 'Memory', 'GPU', 'Codex', 'Claude'):
        assert name in small[0]['detail'], small
    assert all(row['state']!='error' for row in rows)


verify_doctor()
subprocess.run(['gsettings', '--schemadir', target/'schemas', 'set',
                'org.gnome.shell.extensions.luma', 'pill-height', '43'], check=True)
entry = source/'extension.js'
schema, = (source/'schemas').glob('*.xml')
edit(schema, '</schema>', '<key name="reload-test" type="i"><default>7</default></key></schema>')
bar = source/'bar.js'
edit(bar, 'this.owner = owner;', 'this.owner = owner; this.revision = 1;')
css = source/'stylesheet.css'
css.write_text(css.read_text() + '\n.lu-bar { -luma-test: 17px; }\n')
# The test hook only runs inside this temporary installation. Verify actual
# on-stage bars, CSS, settings, clipboard state and the restarted helper.
hook = """
            if (this.bars[0].revision === 1 && !this.history.entries.length) {
                this.history.add('text/plain', new GLib.Bytes(new TextEncoder().encode('fixture')));
                this.history.paused = true;
            }
            if (!this.history.paused || this.history.entries[0]?.summary !== 'fixture')
                throw new Error('Clipboard history lost');
            after(1200, () => {
                if (!this.live) return;
                const bars = Main.uiGroup.get_children().filter(a => a.has_style_class_name?.('lu-bar'));
                const css = this.bars[0].root.get_theme_node().get_length('-luma-test');
                const values = [this.bars[0].revision, bars.length, css, this.settings.get_int('reload-test'),
                    this.settings.get_int('pill-height'), this.feed.ready];
                GLib.file_set_contents(GLib.getenv('RUN')+'/active', JSON.stringify(values));
            });
"""
edit(entry, 'this.hidePanel();', 'this.hidePanel();' + hook)


def verify(revision, length):
    expected = [revision, 3, length, 7, 43, True]
    wait_for(lambda: marker.exists() and json.loads(marker.read_text()) == expected)
    build = json.loads((target/'metadata.json').read_text())['luma-build']
    helper = target/'releases'/build/'readings.py'
    bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
    pid, = bus.call_sync('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus',
                         'GetConnectionUnixProcessID', GLib.Variant('(s)', ('org.gnome.Shell.Extensions.Luma',)),
                         None, Gio.DBusCallFlags.NONE, 2500, None).unpack()
    assert str(helper).encode() in Path(f'/proc/{pid}/cmdline').read_bytes().split(b'\0')


first = install()
assert first['build'] != original['build'] and not first['pending']
verify(1, 17)
marker.unlink()
assert install() == first
assert 'already up to date' in subprocess.check_output([control,'reload'], text=True)
time.sleep(1.4)
assert not marker.exists()
edit(bar, 'this.revision = 1', 'this.revision = 2')
second = install()
assert second['build'] != first['build'] and not second['pending']
verify(2, 17)
edit(css, '-luma-test: 17px', '-luma-test: 21px')
third = install()
verify(2, 21)
marker.unlink()
edit(bar, 'this.revision = 2', 'this.revision = ;')
assert install('SyntaxError') == third
assert not marker.exists()
edit(bar, 'this.revision = ;', 'this.revision = 3')
good = entry.read_text()
edit(entry, 'this.hidePanel();', "this.hidePanel(); throw new Error('fixture activation failure');")
assert install('fixture activation failure') == third
verify(2, 21)
meta = source/'metadata.json'
data = json.loads(meta.read_text())
data['version'] += 1
meta.write_text(json.dumps(data))
assert 'rolled back' in update(state='error')['message']
assert status() == third
entry.write_text(good)
archive = package()
check = json.loads(subprocess.check_output([control,'update','--check','--json','--file',archive]))
assert check['state']=='available' and status()==third
subprocess.run([control,'update','--file',archive,'--expect',check['revision']],check=True,cwd=run)
last = status()
verify(3, 21)
verify_doctor()
assert last['running_version'] == last['installed_version'] == data['version'] and not last['pending']
assert update(state='current')['current'] == data['version']
loader = project/'tools/loader.js'
loader.write_text(loader.read_text() + '\n// Simulate a loader update.\n')
data['version'] += 1
meta.write_text(json.dumps(data))
update(state='pending')
pending = status()
assert pending['pending'] and pending['build'] == last['build']
subprocess.run([control, 'restore'], check=True)
wait_for(lambda: not status()['active'] and not status()['hot_reload'])
print('Passed live module, CSS, schema, helper, clipboard, no-op, rollback, version and loader checks')
