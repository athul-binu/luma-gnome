import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {after,box,button,cancel,center,connect,dispose,icon,label,row} from './support.js';
import {stashList} from './productivity.js';

const type = Meta.SelectionType.SELECTION_DND;
const mime = 'text/uri-list';
const maxFiles = 24;
const maxBytes = 65536;
const count = n=>n===1?'1 item':n+' items';
const centerBox = {x_align:center,y_align:center};

function localURI(uri) {
    if (typeof uri!=='string' || !uri.startsWith('file:///') || uri.length>8192) return null;
    try {
        const [path,host] = GLib.filename_from_uri(uri);
        if (host || !path || /[\r\n]/.test(path)) return null;
        return Gio.File.new_for_path(path).get_uri();
    } catch { return null; }
}

export class Stash {
    constructor(owner) {
        this.owner = owner;
        this.cleanup = [];
        this.selection = global.display.get_selection();
        this.items = owner.settings.get_strv('file-stash').map(localURI).filter(Boolean).slice(0,maxFiles);
        this.drag = null;
        // External Wayland drags have a separate selection. Only request a
        // URI list once the user points at the center drop target.
        const dnd = global.backend.get_dnd();
        connect(dnd,'dnd-enter',()=>{
            if (this.selection.get_mimetypes(type)?.includes(mime)) {
                this.cancelDrag();
                this.drag = {};
            }
        },this.cleanup);
        connect(dnd,'dnd-position-change',(_d,x,y)=>{
            if (this.drag) this.motion(x,y);
        },this.cleanup);
        connect(dnd,'dnd-leave',()=>this.leave(),this.cleanup);
    }

    motion(x,y) {
        const {owner,drag} = this;
        if (drag.released) return;
        if (!owner.live || Main.overview.visible || Main.sessionMode.isLocked ||
            owner.nativeMenu || (owner.pane && !owner.pane.hover)) return this.cancelDrag();
        // Mutter routes a file drag separately from normal pointer crossing
        // events. Use monitor coordinates even when the bar is unmapped.
        const bar = owner.bars.find(b=>!b.dead && (this.over(b,x,y) ||
            (b.inStrip(x,y) && (b===drag.bar || (b.bottom ? y>=b.y+b.h : y<b.y)))));
        if (bar!==drag.bar) {
            if (drag.bar) this.dismissDrop(!!bar);
            drag.bar = bar;
            if (!bar) return;
            drag.target = this.over(bar,x,y);
            owner.open(bar,'drop',bar.clock,null,true);
        }
        if (!bar || owner.pane?.kind!=='drop') return;
        const target = this.over(bar,x,y);
        if (drag.target!==target) {
            drag.target = target;
            owner.pane.refreshDrop();
        }
        if (!target) return;
        if (!drag.stream) {
            drag.stream = Gio.MemoryOutputStream.new_resizable();
            drag.cancel = new Gio.Cancellable();
            this.selection.transfer_async(type,mime,maxBytes,drag.stream,drag.cancel,(selection,res)=>{
                try {
                    selection.transfer_finish(res);
                    drag.stream.close(null);
                    const bytes = drag.stream.steal_as_bytes();
                    if (bytes.get_size()<maxBytes)
                        drag.uris = new TextDecoder().decode(bytes.get_data()).split(/\r?\n/).filter(Boolean);
                } catch { /* A canceled drag never changes the stash. */ }
                drag.uris ??= [];
                if (this.drag!==drag) return;
                if (drag.released) this.commitDrop();
                else if (this.owner.pane?.kind==='drop') this.owner.pane.refreshDrop();
            });
        }
    }

    over(bar,x,y) {
        if (bar.dead) return false;
        // Include the margin all the way to the physical screen edge.
        const halfWidth = Math.min(180*bar.scale,bar.m.width/2-12*bar.scale);
        if (bar.inStrip(x,y) && Math.abs(x-bar.m.x-bar.m.width/2)<=halfWidth) return true;
        const pane = this.owner.pane;
        if (pane?.kind==='drop' && pane.bar===bar && pane.actor?.has_allocation() && pane.motion.contains(x,y)) {
            const p = pane.actor;
            if (x>=p.x && x<p.x+p.width && y>=p.y && y<p.y+p.height) return true;
        }
        return false;
    }

    leave() {
        const drag = this.drag;
        if (!drag) return;
        const [x,y,mods] = global.get_pointer();
        // Escape and crossings to a different application end the compositor
        // drag while the mouse button is still held.
        if (!drag.bar || !drag.target || this.owner.pane?.kind!=='drop' || (mods & Clutter.ModifierType.BUTTON1_MASK) ||
            !this.over(drag.bar,x,y) || Main.sessionMode.isLocked) return this.cancelDrag();
        drag.released = true;
        if (drag.uris) this.commitDrop();
        else drag.timeout = after(1200,()=>{drag.timeout=0;this.cancelDrag();});
    }

    commitDrop() {
        const {uris,bar} = this.drag;
        this.drag.timeout = cancel(this.drag.timeout);
        this.drag = null;
        const panel = this.owner.pane;
        if (!this.owner.live || Main.sessionMode.isLocked || panel?.kind!=='drop' || panel.bar!==bar) return;
        panel.dropMessage = this.add(uris);
        panel.refreshDrop();
        this.dismiss = cancel(this.dismiss);
        this.dismiss = after(1150,()=>{
            this.dismiss = 0;
            if (this.owner.pane===panel) this.dismissDrop(false);
        });
    }

    dismissDrop(instant) {
        // Removing the hover surface underneath a stationary pointer creates
        // a synthetic clock enter. Escape must not immediately reopen Today.
        const panel = this.owner.pane;
        if (panel?.kind!=='drop') return;
        panel.bar.skipTodayUntil = GLib.get_monotonic_time()+550000;
        this.owner.close(instant);
    }

    cancelDrag() {
        this.dismiss = cancel(this.dismiss);
        if (this.drag) {
            cancel(this.drag.timeout);
            this.drag.cancel?.cancel();
            this.drag = null;
        }
        this.dismissDrop(true);
    }

    add(uris) {
        const list = [...new Set(uris.map(localURI).filter(Boolean))];
        if (!list.length) return 'Choose local files or folders';
        const next = stashList(this.items,list);
        if (next.length>maxFiles) return 'Stash holds up to '+maxFiles+' items';
        if (!this.save(next)) return 'Could not save files';
        return count(list.length)+' in File Stash';
    }

    save(next) {
        if (!this.owner.settings.set_strv('file-stash',next)) return false;
        this.items = next;
        this.owner.pane?.refreshStash?.();
        return true;
    }

    remove(uri) { this.save(this.items.filter(item=>item!==uri)); }

    open(uri) {
        this.owner.close();
        Gio.AppInfo.launch_default_for_uri_async(uri,global.create_app_launch_context(0,-1),null,(_o,res)=>{
            try { Gio.AppInfo.launch_default_for_uri_finish(res); }
            catch { Main.notify('File Stash','Could not open this item. It may have moved.'); }
        });
    }

    // GTK owns the native file chooser and outgoing Wayland drag source.
    // Neither process is kept resident. Paths never appear on a command line.
    helper(mode,bar) {
        if (this.child) return;
        this.owner.close(true);
        try {
            const child = this.child = Gio.Subprocess.new(['/usr/bin/python3','-B',this.owner.path+'/stash.py',mode],
                Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE);
            child.communicate_utf8_async(JSON.stringify(mode==='export'?this.items:[]),null,(_c,res)=>{
                let data;
                try {
                    const [,out] = child.communicate_utf8_finish(res);
                    if (child.get_successful()) data=JSON.parse(out);
                } catch { /* Report unavailable GTK below. */ }
                if (this.child!==child) return;
                this.child = null;
                if (!this.owner.live || Main.sessionMode.isLocked) return;
                if (!Array.isArray(data)) {
                    Main.notify('File Stash','File controls need GTK 4 and Python GI.');
                    return;
                }
                if (mode==='export') return;
                const message = data.length ? this.add(data) : '';
                if (!this.owner.pane && !Main.overview.visible && !bar.dead) {
                    this.owner.open(bar,'stash',bar.clock);
                    if (message && this.owner.pane?.stashHint) this.owner.pane.stashHint.text=message;
                }
            });
        } catch {
            this.child = null;
            Main.notify('File Stash','Could not open file controls.');
        }
    }

    destroy() {
        dispose(this.cleanup);
        this.cancelDrag();
        this.child?.force_exit();
        this.child = null;
    }
}

function fileName(uri) {
    return GLib.filename_display_basename(Gio.File.new_for_uri(uri).get_path());
}

function thumbnail(uri,size,caption=null) {
    const file=Gio.File.new_for_uri(uri);
    const tile = new St.Bin({style_class:'lu-stash-preview',height:size,y_align:center,child:icon('text-x-generic-symbolic',24)});
    const request = new Gio.Cancellable();
    tile.connect('destroy',()=>request.cancel());
    file.query_info_async('standard::icon,standard::size,standard::type,standard::content-type,thumbnail::path,thumbnail::is-valid',
        Gio.FileQueryInfoFlags.NONE,GLib.PRIORITY_LOW,request,(_file,result)=>{
            let info;
            try { info=file.query_info_finish(result); } catch { /* File moved or tile gone. */ }
            if (request.is_cancelled()) return;
            if (!info) {
                if (caption) caption.text='Unavailable';
                tile.child = icon('dialog-warning-symbolic',22);
                return;
            }
            if (caption) caption.text = info.get_file_type()===Gio.FileType.DIRECTORY?'Folder':GLib.format_size(info.get_size());
            const path = info.get_attribute_byte_string('thumbnail::path');
            const cached = path && info.get_attribute_boolean('thumbnail::is-valid');
            const smallImage = info.get_file_type()===Gio.FileType.REGULAR && info.get_size()<=6*1024*1024 &&
                ['image/png','image/jpeg','image/webp'].includes(info.get_content_type());
            // Let St load icons asynchronously. Prefer desktop thumbnails and
            // never decode an unbounded original just to draw a small tile.
            const source = cached ? Gio.File.new_for_path(path) : smallImage ? file : null;
            const gicon = source ? Gio.FileIcon.new(source) : info.get_icon();
            if (gicon) tile.child = new St.Icon({gicon,icon_size:source?(caption?36:46):30});
        });
    return tile;
}

export function stashTile(pane) {
    const stash = pane.owner.stash;
    const host = box('lu-stack',true,{width:302*pane.scale});
    const tile = button('File Stash',host,()=>pane.jump('stash'),'lu-stash-tile');
    pane.content.add_child(tile);
    let previous;
    pane.refreshStash=()=>{
        if (previous===stash.items) return;
        previous=stash.items;
        host.destroy_all_children();
        const heading = label('File Stash','lu-tab',{x_expand:true});
        host.add_child(row(icon('folder-download-symbolic',16),heading,label(count(previous.length),'lu-legend'),icon('go-next-symbolic',14)));
        if (!previous.length) {
            host.add_child(label('Drop files on the pill or click to add','lu-legend'));
            return;
        }
        const previews = row();
        const items=previous.slice(0,3);
        for (const uri of items) {
            const item = box('lu-file-sample',true,{x_expand:true});
            item.width = Math.floor((302-9*(items.length-1))/items.length)*pane.scale;
            item.add_child(thumbnail(uri,48*pane.scale));
            const name=label(fileName(uri),'lu-stash-caption');
            name.clutter_text.single_line_mode=true;
            item.add_child(name);
            previews.add_child(item);
        }
        host.add_child(previews);
    };
    if (!pane.prewarmed) pane.refreshStash();
}

export function stashView(pane) {
    const stash=pane.owner.stash;
    const heading=label('','lu-legend',{x_expand:true});
    const transfer=button('Drag out',row(icon('document-send-symbolic',14),label('Drag out','lu-tab')),
        ()=>stash.helper('export',pane.bar),'lu-side');
    pane.content.add_child(row(heading,transfer));
    const drop = box('lu-stash-drop',true,{width:326*pane.scale});
    drop.add_child(icon('folder-download-symbolic',25));
    drop.add_child(label('Add files','lu-tab',centerBox));
    drop.add_child(label('Or drag onto the clock from Files','lu-legend',centerBox));
    pane.content.add_child(button('Add files',drop,()=>stash.helper('files',pane.bar),'lu-stash-add'));
    const list = box('lu-stack',true);
    pane.content.add_child(list);
    pane.action('Add folder','folder-new-symbolic',()=>stash.helper('folder',pane.bar),null);
    pane.stashHint = label('Originals stay in place','lu-legend',centerBox);
    pane.content.add_child(pane.stashHint);
    pane.refreshStash=()=>{
        list.destroy_all_children();
        heading.text = count(stash.items.length);
        transfer.visible = stash.items.length>0;
        for (const uri of stash.items) {
            const name = fileName(uri);
            const title=label(name,'lu-tab');
            title.clutter_text.single_line_mode=true;
            const detail=label('','lu-legend');
            const image=thumbnail(uri,41*pane.scale,detail);
            image.width=47*pane.scale;
            const desc = box('lu-home-welcome',true,{x_expand:true,y_align:center});
            desc.add_child(title);
            desc.add_child(detail);
            const open=button('Open '+name,row(image,desc),()=>stash.open(uri),'lu-file-open');
            open.x_expand=true;
            open.child.width=262*pane.scale;
            const remove=button('Remove '+name+' from stash',icon('window-close-symbolic',14),
                ()=>stash.remove(uri),'lu-side');
            const line=row(open,remove);
            line.style_class='lu-stash-row';
            list.add_child(line);
        }
    };
    pane.refreshStash();
}

export function dropView(pane) {
    const area = box('lu-stash-drop',true);
    const title=label('Drop to stash','lu-day-title',centerBox);
    const detail=label('','lu-legend',centerBox);
    area.add_child(icon('folder-download-symbolic',28));
    area.add_child(title);
    area.add_child(detail);
    pane.content.add_child(area);
    pane.refreshDrop=()=>{
        const stash = pane.owner.stash;
        title.text = pane.dropMessage ?? (stash.drag?.target ? 'Release to stash' : 'Move here to stash');
        detail.text = pane.dropMessage ? count(stash.items.length)+' saved' :
            stash.drag?.uris?.length ? count(stash.drag.uris.length)+' selected' : 'Files and folders';
    };
    pane.refreshDrop();
}
