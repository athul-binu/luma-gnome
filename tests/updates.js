// Run only with updates.sh in a temporary home and private session bus.
import Adw from 'gi://Adw?version=1';
import Gtk from 'gi://Gtk?version=4.0';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {updatesPage} from './extension/prefs.js';

Adw.init();
const assert = (ok,reason)=>{ if (!ok) throw Error(reason); };
const path = GLib.getenv('GSETTINGS_SCHEMA_DIR')+'/..';
const metadata = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(path+'/metadata.json')[1]));
const settings = new Gio.Settings({schema_id:metadata['settings-schema']});
const page = new Adw.PreferencesPage();
const win = new Adw.PreferencesWindow();
win.add(page);
updatesPage(page,win,{path,metadata:{version:metadata.version-2}},settings);
win.present();
function* tree(parent) {
    yield parent;
    for (let child=parent.get_first_child();child;child=child.get_next_sibling())
        yield* tree(child);
}
const all = [...tree(page)];
const channel = all.find(w=>w instanceof Adw.ComboRow);
const check = all.find(w=>w instanceof Gtk.Button && w.label==='Check for updates');
const install = all.find(w=>w instanceof Gtk.Button && w.label==='Install and reload');
const status = all.find(w=>w instanceof Adw.ActionRow && w.title.startsWith('Installed'));
async function click(button) {
    assert(button.visible && button.sensitive,'Unavailable button '+button.label);
    button.emit('clicked');
    assert(!channel.sensitive && !check.sensitive,'Channel changed while checking');
    for (let n=0;n<400 && !check.sensitive;n++)
        await new Promise(resolve=>GLib.timeout_add(GLib.PRIORITY_DEFAULT,25,()=>{
            resolve(); return GLib.SOURCE_REMOVE;
        }));
    assert(check.sensitive && channel.sensitive,'Update timed out');
}
assert(channel.selected===0 && !install.visible,'Stable must be the default');
await click(check);
assert(install.label==='Install v'+(metadata.version-1) && status.subtitle.includes('aaaaaaaa'),status.subtitle);
channel.selected=1;
assert(!install.visible && settings.get_string('update-channel')==='beta','Stale Stable install');
await click(check);
assert(install.label==='Install v'+metadata.version && status.subtitle.includes('bbbbbbbb'),status.subtitle);
channel.selected=0;
assert(!install.visible,'Stale Beta install');
await click(check);
await click(install);
assert(status.title.endsWith('v'+(metadata.version-1)) && !install.visible,status.subtitle);
channel.selected=1;
await click(check);
await click(install);
assert(status.title.endsWith('v'+metadata.version) && !install.visible,status.subtitle);
Gio.Settings.sync();
const [ok,output]=Gio.Subprocess.new(['/usr/bin/python3','-B',path+'/update.py','--check','--json'],
    Gio.SubprocessFlags.STDOUT_PIPE).communicate_utf8(null,null);
assert(ok && JSON.parse(output).channel==='beta','Channel was not persisted for the CLI');
channel.selected=0;
await click(check);
assert(!install.visible && status.subtitle.includes('newer'),status.subtitle);
win.close();
print('Stable and Beta selection, switching, pinned installs, persistence and no downgrade passed');
