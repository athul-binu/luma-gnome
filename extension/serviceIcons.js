// Resolve desktop metadata once for all monitors. Never start a desktop entry,
// inspect its command line, or fetch an icon from the network.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const names = {
    codex: ['codex', 'openai-codex', 'com.openai.Codex', 'chatgpt', 'com.openai.ChatGPT'],
    claude: ['claude-desktop', 'claude', 'com.anthropic.Claude'],
    whatsapp: ['whatsapp', 'whatsapp-desktop', 'whatsapp-for-linux', 'com.whatsapp.WhatsApp'],
};
const generic = {
    codex: ['utilities-terminal-symbolic', 'application-x-executable-symbolic'],
    claude: ['starred-symbolic'],
    whatsapp: ['chat-message-new-symbolic', 'mail-message-new-symbolic'],
};
const services = Object.keys(names);
const placeholder = /^(?:application-x-executable|utilities-terminal|web-browser|google-chrome(?:-stable)?|chromium|firefox|image-missing)(?:-symbolic)?$/i;

export function fallback(key) {
    return Gio.ThemedIcon.new_from_names(generic[key]);
}

function serviceCandidates(apps) {
    const found = {codex: [], claude: [], whatsapp: []};
    for (const app of apps) {
        const title = (app.get_name() ?? '').trim().toLowerCase();
        const id = (app.get_id() ?? '').toLowerCase().replace(/\.desktop$/, '');
        if (/url.handler|uninstall/.test(title+' '+id)) continue;
        const tokens = id.split(/[._-]/);
        const key = services.find(k => title === k || title.startsWith(k+' ') ||
            tokens.includes(k) || (k === 'whatsapp' && title === 'whatsappdesktop'));
        if (!key) continue;
        const icon = app.get_icon();
        if (!icon) continue;
        const rank = title === key ? 0 : title.startsWith(key+' ') ? 1 : 2;
        found[key].push({icon,rank,id});
    }
    for (const key of services) {
        found[key].sort((a,b) => a.rank-b.rank || a.id.localeCompare(b.id));
        const list = [];
        for (const {icon} of found[key]) {
            if (icon instanceof Gio.ThemedIcon)
                list.push(...icon.get_names().filter(name => !placeholder.test(name)));
            else if (icon instanceof Gio.FileIcon && icon.get_file().is_native())
                list.push(icon);
        }
        found[key] = [...new Set([...list, ...names[key]])];
    }
    return found;
}

// File icons and secondary, user-installed themes are checked asynchronously.
// Keep the search shallow and bounded even for large icon packs.
const priority = GLib.PRIORITY_LOW;
function query(file, cancel) {
    return new Promise(resolve => {
        file.query_info_async('standard::type', Gio.FileQueryInfoFlags.NONE, priority, cancel, (f,res) => {
            try { resolve(f.query_info_finish(res).get_file_type() === Gio.FileType.REGULAR); }
            catch { resolve(false); }
        });
    });
}

function localThemes(cancel) {
    const base = Gio.File.new_for_path(GLib.build_filenamev([GLib.get_user_data_dir(),'icons']));
    return new Promise(resolve => {
        base.enumerate_children_async('standard::name,standard::type', Gio.FileQueryInfoFlags.NONE,
            priority, cancel, (f,result) => {
                let dir;
                try { dir = f.enumerate_children_finish(result); }
                catch { resolve([]); return; }
                dir.next_files_async(24,priority,cancel,(entries,res) => {
                    try {
                        resolve(entries.next_files_finish(res)
                            .filter(info => info.get_file_type() === Gio.FileType.DIRECTORY)
                            .map(info => info.get_name()).sort().slice(0,8).map(name => base.get_child(name)));
                    } catch { resolve([]); }
                    entries.close_async(priority,null,null);
                });
            });
    });
}

export async function resolveServices(apps, hasIcon, cancel) {
    const choices = serviceCandidates(apps);
    let themes;
    async function resolve(key) {
        for (const choice of choices[key]) {
            if (cancel.is_cancelled()) return null;
            if (typeof choice === 'string') {
                if (hasIcon(choice)) return Gio.ThemedIcon.new(choice);
            } else if (await query(choice.get_file(),cancel)) return choice;
        }
        themes ??= localThemes(cancel);
        for (const theme of await themes) {
            for (const path of ['scalable/apps/'+key+'.svg','48x48/apps/'+key+'.svg','48x48/apps/'+key+'.png']) {
                if (cancel.is_cancelled()) return null;
                const file = theme.resolve_relative_path(path);
                if (await query(file,cancel)) return Gio.FileIcon.new(file);
            }
        }
        return fallback(key);
    }
    return Object.fromEntries(await Promise.all(services.map(async key => [key,await resolve(key)])));
}
