import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const TYPE = St.ClipboardType.CLIPBOARD;
const FORMATS = ['text/plain;charset=utf-8', 'UTF8_STRING', 'text/plain', 'image/png', 'image/jpeg', 'image/webp'];
const MAX = 12 * 1024 * 1024;
const extensions = {'image/png':'png', 'image/jpeg':'jpg', 'image/webp':'webp'};
const mime = {png:'image/png', jpg:'image/jpeg', webp:'image/webp', txt:'text/plain;charset=utf-8'};

function io(obj, name, ...args) {
    return new Promise((resolve, reject) => {
        obj[name + '_async'](...args, (src, res) => {
            try { resolve(src[name + '_finish'](res)); } catch (err) { reject(err); }
        });
    });
}

export class History {
    constructor(changed, previous = null) {
        this.changed = changed;
        this.entries = previous?.entries.slice() ?? [];
        this.paused = previous?.paused ?? false;
        this.serial = 0;
        this.clip = St.Clipboard.get_default();
        this.dir = GLib.build_filenamev([GLib.get_user_data_dir(), 'luma', 'pins']);
        this.selection = global.display.get_selection();
        this.id = this.selection.connect('owner-changed', (_s, type) => {
            if (type === Meta.SelectionType.SELECTION_CLIPBOARD) this.capture();
        });
        this.load();
    }

    snapshot() {
        if (this.entries.some(item => item.busy))
            throw new Error('Finish pinning clipboard items before updating Luma.');
        // Pins are reloaded from disk. Private entries only cross in memory.
        return {entries: this.entries.filter(item => !item.file), paused: this.paused};
    }

    async load() {
        const dir = Gio.File.new_for_path(this.dir);
        try {
            const e = await io(dir,'enumerate_children','standard::name,standard::size,standard::type',
                Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, GLib.PRIORITY_LOW, null);
            while (!this.closed) {
                const batch = await io(e,'next_files',16, GLib.PRIORITY_LOW, null);
                if (!batch.length) break;
                for (const f of batch) {
                    const name = f.get_name();
                    if (f.get_file_type() !== Gio.FileType.REGULAR || f.get_size() > MAX ||
                        !/^[0-9a-f-]{36}\.(txt|png|jpg|webp)$/.test(name)) continue;
                    const loaded = await io(dir.get_child(name),'load_bytes',null);
                    const bytes = Array.isArray(loaded) ? loaded[0] : loaded;
                    if (this.closed) return;
                    this.add(mime[name.split('.').pop()], bytes, name);
                }
            }
            await io(e,'close',GLib.PRIORITY_LOW, null);
        } catch (err) {
            if (!err.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND)) console.warn(err.message);
        }
    }

    capture() {
        const serial = ++this.serial;
        if (this.paused || Main.sessionMode.isLocked) return;
        const types = this.clip.get_mimetypes(TYPE) ?? [];
        if (types.some(t => /password|sensitive|x-kde-passwordManagerHint|x-keepass/i.test(t))) return;
        const format = FORMATS.find(t => types.includes(t));
        if (!format) return;
        this.clip.get_content(TYPE, format, (_c, bytes) => {
            if (!this.closed && !this.paused && serial === this.serial && !Main.sessionMode.isLocked &&
                bytes && bytes.get_size() && bytes.get_size() <= MAX)
                this.add(format === 'UTF8_STRING' ? FORMATS[0] : format, new GLib.Bytes(bytes.get_data().slice()));
        });
    }

    add(type, bytes, file = null) {
        const existing = this.entries.find(item => item.bytes.equal(bytes));
        if (existing) {
            if (file) existing.file = file;
            this.entries.splice(this.entries.indexOf(existing), 1);
            this.entries.unshift(existing);
        } else {
            const text = type.startsWith('text/');
            const summary = text ? new TextDecoder().decode(bytes.get_data().subarray(0, 512))
                .replace(/[\x00\s]+/g, ' ').trim().slice(0, 96) :
                type.split('/')[1].toUpperCase() + ' image · ' + Math.ceil(bytes.get_size() / 1024) + ' KB';
            this.entries.unshift({type, bytes, file, summary: summary || 'Whitespace', text});
        }
        this.trim();
        this.changed();
    }

    trim() {
        let n = 0, memory = 0;
        this.entries = this.entries.filter(e => e.file || e.busy ||
            (++n <= 15 && (memory += e.bytes.get_size()) <= 40 * 1024 * 1024));
        this.entries.sort((a, b) => Number(!!b.file) - Number(!!a.file));
    }

    select(item) { this.clip.set_content(TYPE, item.type, item.bytes); }
    clear() {
        this.entries = this.entries.filter(e => e.file || e.busy);
        this.changed();
    }

    async pin(item) {
        if (item.busy) return;
        item.busy = true;
        try {
            if (item.file) {
                await io(Gio.File.new_for_path(this.dir + '/' + item.file),'delete',GLib.PRIORITY_DEFAULT, null);
                item.file = null;
            } else {
                GLib.mkdir_with_parents(this.dir, 0o700);
                const file = GLib.uuid_string_random() + '.' + (extensions[item.type] || 'txt');
                const target = Gio.File.new_for_path(this.dir + '/' + file);
                await new Promise((resolve, reject) =>
                    target.replace_contents_bytes_async(item.bytes, null, false, Gio.FileCreateFlags.PRIVATE,
                        null, (src, result) => {
                            try { src.replace_contents_finish(result); resolve(); } catch (err) { reject(err); }
                        }));
                item.file = file;
            }
        } catch (err) { Main.notify('Luma', 'Could not update that pin. Check your storage.'); }
        item.busy = false;
        if (!this.closed) { this.trim(); this.changed(); }
    }

    destroy() {
        this.closed = true;
        this.selection.disconnect(this.id);
        this.entries = [];
    }
}
