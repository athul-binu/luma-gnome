// Use real Gio icon types with synthetic desktop metadata and a private XDG tree.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {resolveServices} from '../extension/serviceIcons.js';

const app = (name,id,icon) => ({get_id:()=>id+'.desktop',get_name:()=>name,
    get_icon:()=>typeof icon==='string' ? Gio.ThemedIcon.new(icon) : icon});
const run = (apps,theme) => resolveServices(apps,name=>theme.includes(name),new Gio.Cancellable());
function expect(icon, name) {
    const result = icon instanceof Gio.FileIcon ? icon.get_file().get_path() : icon.get_names()[0];
    if (result !== name) throw Error('Expected '+name+', got '+result);
}
const root = GLib.get_user_data_dir();
if (!root.startsWith('/tmp/luma-icon-test-')) throw Error('Use the disposable test profile');
const apps = [
    app('Claude Code URL Handler','example.claude-handler','handler'),
    app('Claude','example.assistant','vendor-claude'),
    app('Editor','example.codex-tool','utilities-terminal'),
    app('Codex (Studio)','example.studio','vendor-codex'),
    app('WhatsApp Personal','example.personal','browser-app-1'),
];
let icons = await run(apps,['handler','vendor-codex','codex','vendor-claude','claude','browser-app-1','whatsapp']);
expect(icons.codex,'vendor-codex');
expect(icons.claude,'vendor-claude');
expect(icons.whatsapp,'browser-app-1');
icons = await run(apps,['codex','claude-desktop','whatsapp']);
expect(icons.codex,'codex');
expect(icons.claude,'claude-desktop');
expect(icons.whatsapp,'whatsapp');
icons = await run(apps,[]);
expect(icons.codex,'utilities-terminal-symbolic');
expect(icons.claude,'starred-symbolic');
expect(icons.whatsapp,'chat-message-new-symbolic');

const dir = root+'/icons/Test/48x48/apps';
GLib.mkdir_with_parents(dir,0o700);
const iconFile = dir+'/whatsapp.svg';
GLib.file_set_contents(iconFile,'<svg xmlns="http://www.w3.org/2000/svg"/>');
const fileIcon = path=>Gio.FileIcon.new(Gio.File.new_for_path(path));
icons = await run([app('Codex','example.editor',fileIcon(iconFile)),
    app('Claude','example.chat',fileIcon(root+'/missing.svg'))],['codex','claude']);
expect(icons.codex,iconFile);
expect(icons.claude,'claude');
expect(icons.whatsapp,iconFile);
print('Desktop metadata, active theme, user theme, missing icons and generic defaults passed');
