import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Config from 'resource:///org/gnome/shell/misc/config.js';

export const center = Clutter.ActorAlign.CENTER;
const boxOrientation = Number.parseInt(Config.PACKAGE_VERSION, 10) >= 48;
export function box(style_class = '', vertical = false, opts = {}) {
    const direction = boxOrientation
        ? {orientation: vertical ? Clutter.Orientation.VERTICAL : Clutter.Orientation.HORIZONTAL}
        : {vertical};
    return new St.BoxLayout({style_class, ...direction, ...opts});
}
// Keep stacking, input and focus on an unstyled actor. Otherwise a change
// in hover, focus or sibling order can invalidate styles on every control.
export function panelHost(panel, options = {}) {
    const host = new Clutter.Actor({reactive:true, visible:false,
        layout_manager:new Clutter.BinLayout(), ...options});
    panel.x_expand = panel.y_expand = true;
    host.add_child(panel);
    return host;
}

// Keep pointer tracking independent of St's :hover styles. A move
// between controls in the same panel is not an exit from that panel.
export function watchPanelHover(actor, change) {
    for (const signal of ['enter-event','leave-event']) {
        actor.connect(signal, (_actor,event) => {
            const related = event.get_related();
            if (!related || !actor.contains(related)) change(signal==='enter-event');
            return Clutter.EVENT_PROPAGATE;
        });
    }
}

// St normally assigns these pseudo-classes in an idle callback. Resolve the
// initial visible edges while the tree is hidden so that idle work doesn't
// restyle an entire mapped subtree during its first animation. St continues
// to manage later visibility and order changes.
export function prepareChildStyles(parent) {
    if (!(parent instanceof St.Widget) || !parent.first_child) return;
    const visible = parent.get_children().filter(child=>child.visible);
    const first = visible[0], last = visible.at(-1);
    if (first instanceof St.Widget) first.add_style_pseudo_class('first-child');
    if (last instanceof St.Widget) last.add_style_pseudo_class('last-child');
    for (const child of visible) prepareChildStyles(child);
}

export function layoutPanel(actor) {
    if (!actor.has_allocation())
        actor.allocate_preferred_size(actor.x,actor.y);
}

export const label = (text, style_class = '', opts = {}) =>
    new St.Label({text, style_class, y_align: center, ...opts});
export const icon = (icon_name, icon_size = 16) =>
    new St.Icon({icon_name, icon_size, y_align: center});
export function button(name, child, callback, style_class = 'lu-btn') {
    const b = new St.Button({accessible_name: name, child, style_class, can_focus: true,
        track_hover: true, reactive: true});
    b.connect('clicked', () => callback(b));
    b.set_pivot_point(.5,.5);
    b.connect('notify::pressed', () => {
        if (!b.mapped) return;
        const scale = b.pressed ? .96 : 1;
        animate(b,b.pressed ? 78 : 125,{scale_x:scale,scale_y:scale});
    });
    return b;
}
export function row(...actors) {
    const r = box('lu-row');
    for (const a of actors) r.add_child(a);
    return r;
}
export function after(ms, f) {
    return GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        f();
        return GLib.SOURCE_REMOVE;
    });
}
export function cancel(id) {
    if (id) GLib.Source.remove(id);
    return 0;
}
export function connect(obj, signal, f, cleanup) {
    const id = obj.connect(signal, f);
    cleanup.push(() => obj.disconnect(id));
}
export function dispose(list) {
    for (const f of list.splice(0).reverse()) {
        try { f(); } catch (err) { console.error(err); }
    }
}
export function launch(args) {
    try {
        return Gio.Subprocess.new(args, Gio.SubprocessFlags.NONE);
    } catch (e) {
        Main.notify('Luma', 'Could not open ' + args[0]);
        return null;
    }
}
export function animate(actor, ms, options) {
    // St adjusts the duration again for global slow-down settings.
    const factor = St.Settings.get().slow_down_factor || 1;
    actor.ease({duration: Math.ceil(ms / factor), mode: Clutter.AnimationMode.EASE_OUT_CUBIC, ...options});
}

const BUS = 'org.gnome.Shell.Extensions.Luma';
const PATH = '/org/gnome/Shell/Extensions/Luma';

export class Feed {
    constructor(path, settings, update) {
        this.path = path;
        this.settings = settings;
        this.update = update;
        this.readings = new Map();
        this.keys = [];
        this.series = {cpu:[],gpu:[],ram:[]};
        this.visuals = new Map();
        this.revision = 0;
        this.signal = Gio.DBus.session.signal_subscribe(BUS, BUS, 'Reading', PATH, null,
            Gio.DBusSignalFlags.NONE, (_bus, _sender, _path, _iface, _signal, params) => {
                try {
                    const data = JSON.parse(params.deepUnpack()[0]);
                    if (data.key === 'headset') {
                        update(data.key, data.value);
                        return;
                    }
                    const target = this.visuals.get(data.key);
                    if (target) {
                        if (target.rev !== data.value.rev) return;
                        const payload = data.value.result;
                        if (data.key === 'weather' && !payload) {
                            target.expires = GLib.get_monotonic_time() + 300*1000000;
                            const cached = this.readings.get('weather');
                            if (cached?.value) {
                                cached.value.stale = true;
                                update('weather');
                                return;
                            }
                        }
                        if (data.key === 'art' && payload?.png) {
                            payload.icon = Gio.BytesIcon.new(new GLib.Bytes(GLib.base64_decode(payload.png)));
                            delete payload.png;
                        }
                        data.value = payload;
                    } else if (!this.keys.includes(data.key)) return;
                    const history = this.series[data.key];
                    if (history) {
                        history.push(Number.isFinite(data.value) ? data.value : null);
                        if (history.length>40) history.shift();
                    }
                    this.readings.set(data.key, data);
                    update(data.key);
                } catch (err) { console.error(err); }
            });
        this.watcher = Gio.bus_watch_name(Gio.BusType.SESSION, BUS, Gio.BusNameWatcherFlags.NONE,
            () => {
                this.ready = true;
                this.retries = 0;
                this.sync();
                update(null);
                for (const key of this.visuals.keys()) this.sendVisual(key);
            },
            () => {
                this.ready = false;
                this.readings.clear();
                for (const history of Object.values(this.series)) history.length = 0;
                update(null);
                this.start();
            });
    }

    start() {
        // The Bluetooth connection listener is event-driven even with every bar hidden.
        if (this.closed || this.ready || this.child || this.retry) return;
        const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.NONE});
        const home = this.settings.get_string('codex-home');
        if (home) launcher.setenv('CODEX_HOME', home, true);
        try {
            this.child = launcher.spawnv(['/usr/bin/python3', '-B', this.path + '/readings.py']);
            this.child.wait_async(null, (proc, res) => {
                proc.wait_finish(res);
                this.child = null;
                if (!this.closed) {
                    this.retries = (this.retries || 0) + 1;
                    this.update(null);
                    this.retry = after(Math.min(60000, 1000 * 2 ** Math.min(6, this.retries)), () => {
                        this.retry = 0;
                        this.start();
                    });
                }
            });
        } catch (e) { console.error(e); }
    }

    call(method, args) {
        if (!this.ready) return;
        Gio.DBus.session.call(BUS, PATH, BUS, method, args, null, Gio.DBusCallFlags.NONE,
            3000, null, (bus, result) => {
                try { bus.call_finish(result); } catch (err) { if (!this.closed) console.warn(err.message); }
            });
    }

    want(keys) {
        if (this.closed || this.keys.join() === keys.join()) return;
        for (const k of this.keys) if (!keys.includes(k)) {
            this.readings.delete(k);
            if (this.series[k]) this.series[k].length = 0;
        }
        this.keys = keys;
        this.sync();
    }

    sync() {
        if (this.ready) this.call('Watch', new GLib.Variant('(as)', [this.keys]));
        else this.start();
    }

    visual(key, uri) {
        uri = uri || '';
        if ((this.visuals.get(key)?.uri ?? '') === uri) return;
        this.visuals.set(key,{uri,rev:++this.revision});
        this.readings.delete(key);
        this.sendVisual(key);
        this.update(key);
    }

    forecast(city, force = false) {
        const previous = this.visuals.get('weather');
        if (!city) {
            this.visuals.delete('weather');
            this.readings.delete('weather');
            return;
        }
        const now = GLib.get_monotonic_time();
        if (previous?.uri === city) {
            if (!force && now < previous.expires) return;
        } else {
            this.readings.delete('weather');
        }
        this.visuals.set('weather',{uri:city,rev:++this.revision,expires:now+1800*1000000});
        this.sendVisual('weather');
    }

    sendVisual(key) {
        const {uri,rev} = this.visuals.get(key);
        this.call('Visual',new GLib.Variant('(ssu)',[key,uri,rev]));
    }

    get(key) { return this.readings.get(key)?.value; }
    adjust(connector, percent) {
        this.call('Brightness', new GLib.Variant('(si)', [connector, percent]));
    }
    destroy() {
        this.closed = true;
        cancel(this.retry);
        Gio.bus_unwatch_name(this.watcher);
        Gio.DBus.session.signal_unsubscribe(this.signal);
        if (this.ready) this.call('Quit', null);
        else this.child?.force_exit();
    }
}
