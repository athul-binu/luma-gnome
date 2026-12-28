import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gvc from 'gi://Gvc';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';
import UPower from 'gi://UPowerGlib';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import * as Volume from 'resource:///org/gnome/shell/ui/status/volume.js';

import {ServiceIcons} from './design.js';
import {Bar,barInset} from './bar.js';
import {soundOutputs} from './audio.js';
import {HeadsetCard} from './headset.js';
import {NotificationPills} from './notifications.js';
import {History} from './history.js';
import {Pane} from './pane.js';
import {Sessions} from './sessions.js';
import {Stash} from './stash.js';
import {activation, demand, meterLayout, quotaKeys} from './model.js';
import {after, cancel, connect, dispose, Feed, launch} from './support.js';

const WIDGET_CACHE_LIMIT = 3;

const NORMAL = Shell.ActionMode.NORMAL;
const BOTH = NORMAL | Shell.ActionMode.OVERVIEW;
const HOT = Meta.KeyBindingFlags.IGNORE_AUTOREPEAT;

export default class Luma extends Extension {
    enable(previous = null) {
        this.live = true;
        this.bars = [];
        this.cleanup = [];
        this.sources = [];
        this.media = [];
        this.audio = [];
        this.traySignals = [];
        this.windows = [];
        this.watched = new Map();
        this.requests = new Map();
        this.pending = new Map();
        this.retired = new Set();
        this.widgetCache = new Map();
        this.whatsappLaunches = new Map();
        this.settings = this.getSettings();
        this.favorites = AppFavorites.getAppFavorites();
        this.tracker = Shell.WindowTracker.get_default();
        this.interface = new Gio.Settings({schema_id:'org.gnome.desktop.interface'});
        this.notifications = new Gio.Settings({schema_id:'org.gnome.desktop.notifications'});
        this.notices = new NotificationPills(this);
        this.mixer = Volume.getMixerControl();
        this.scale = St.ThemeContext.get_for_stage(global.stage);
        try {
            this.serviceIcons = new ServiceIcons();
            this.cleanup.push(()=>this.serviceIcons.destroy());
            for (const [obj,signal] of [[this.serviceIcons.apps,'installed-changed'],[this.serviceIcons.theme,'changed']])
                connect(obj,signal,()=>this.serviceIcons.refresh(),this.cleanup);
            this.sessions = new Sessions(this,previous?.sessions);
            this.stash = new Stash(this);
            this.feed = new Feed(this.path, this.settings, (key, value) => {
                if (key === 'headset') {
                    this.headsetNotice(value);
                    return;
                }
                for (const bar of this.bars) if (bar.shown || key==='art' || key==='palette') bar.refresh(key);
                this.pane?.update(key);
            });
            if (this.settings.get_boolean('clipboard-enabled'))
                this.history = new History(() => this.pane?.update('history'), previous?.history);
            const listen = (obj, event, fn) => connect(obj, event, fn, this.cleanup);
            for (const key of ['pill-width','pill-height','widget-order','bottom-bar','weather-city','cities',
                'show-weather','show-cpu','show-gpu','show-ram','show-codex','show-claude','show-device-name']) {
                listen(this.settings,'changed::'+key,()=>{
                    this.resizeTimer = cancel(this.resizeTimer);
                    this.resizeTimer = after(160,()=>{
                        this.resizeTimer = 0;
                        this.rebuild();
                    });
                });
            }
            listen(this.settings,'changed::auto-hide',()=>this.queue());
            listen(this.settings,'changed::show-tray',()=>this.queueTray());
            listen(this.settings,'changed::show-music',()=>this.time());
            listen(this.settings,'changed::headset-alerts',()=>this.headset?.close(true));
            for (const box of [Main.panel._leftBox,Main.panel._centerBox,Main.panel._rightBox]) {
                if (!box) continue;
                for (const event of ['child-added','child-removed'])
                    listen(box,event,()=>this.queueTray());
            }
            listen(this.settings, 'changed::clipboard-enabled', () => {
                this.close(true);
                if (this.settings.get_boolean('clipboard-enabled')) {
                    if (!this.history) {
                        this.history = new History(() => this.pane?.update('history'));
                        this.bindHistory();
                    }
                } else if (this.history) {
                    this.unbindHistory();
                    this.history.destroy();
                    this.history = null;
                }
                if (this.settings.get_boolean('manage-session'))
                    launch(['/usr/bin/python3','-B',this.path + '/session.py','adopt']);
            });
            const background = new Gio.Settings({schema_id:'org.gnome.desktop.background'});
            const theme = () => {
                const dark = this.interface.get_string('color-scheme') === 'prefer-dark';
                const uri = background.get_string(dark?'picture-uri-dark':'picture-uri');
                this.feed.visual('palette',uri.startsWith('file:///') ? uri : '');
            };
            listen(this.interface,'changed::color-scheme',theme);
            for (const key of ['picture-uri','picture-uri-dark']) listen(background,'changed::'+key,theme);
            theme();
            listen(Main.layoutManager, 'monitors-changed', () => this.rebuild());
            listen(this.scale, 'notify::scale-factor', () => this.rebuild());
            listen(global.display, 'notify::focus-window', () => this.queue());
            listen(global.display, 'window-created', (_d, win) => {
                if (this.requests.size) this.trackNew(win);
                this.queue();
            });
            for (const event of ['window-entered-monitor','window-left-monitor','in-fullscreen-changed'])
                listen(global.display, event, () => this.queue());
            listen(global.workspace_manager, 'active-workspace-changed', () => this.queue());
            listen(this.tracker, 'tracked-windows-changed', () => this.queue());
            listen(this.favorites, 'changed', () => this.queue());
            const updatePresentation = () => {
                for (const bar of this.bars) {
                    bar.updatePlaybackIndicator();
                    bar.syncCompositing();
                }
                this.pane?.artworkBackdrop?.syncMotion();
            };
            const clearAlerts = () => {
                this.notices.clear();
                this.headset?.close(true);
            };
            listen(global.display,'in-fullscreen-changed',()=>{
                if (this.notices.active?.bar.m.inFullscreen) this.notices.clear();
            });
            listen(St.Settings.get(), 'notify::enable-animations', updatePresentation);
            listen(this.notifications, 'changed::show-banners', ()=>{
                clearAlerts();
                this.status();
            });
            listen(this.settings,'changed::notification-previews',()=>{
                clearAlerts();
                this.status();
            });
            listen(Main.sessionMode, 'updated', () => {
                if (Main.sessionMode.isLocked) {
                    this.stash.cancelDrag();
                    clearAlerts();
                    this.close(true);
                    this.discardWidgets();
                }
                updatePresentation();
            });
            listen(Main.overview, 'showing', () => {
                this.close(true);
                this.monitoring();
                clearAlerts();
                updatePresentation();
            });
            listen(Main.overview, 'hidden', () => {
                this.queue();
                this.monitoring();
                updatePresentation();
            });
            listen(this.interface, 'changed::clock-format', () => this.time());
            listen(Main.messageTray, 'source-added', () => this.watchSources());
            listen(Main.messageTray, 'source-removed', (_tray,source) => {
                this.notices.remove(source);
                this.watchSources();
            });
            listen(Main.messageTray, 'queue-changed', () => {
                this.notices.route();
                this.status();
            });
            this.wired = null;
            const outputIds = new Set();
            const watchVolume = () => {
                dispose(this.audio);
                const sink = this.mixer.get_default_sink();
                const outputs = soundOutputs(this.mixer,this.settings);
                this.headphones = outputs.find(o=>o.active && o.headphones) ?? outputs.find(o=>o.headphones);
                // A jack change can rebuild multiple outputs in one burst.
                this.wiredTimer = cancel(this.wiredTimer);
                if (this.mixer.get_state() === Gvc.MixerControlState.READY) {
                    this.wiredTimer = after(180, () => {
                        this.wiredTimer = 0;
                        this.syncWired(soundOutputs(this.mixer,this.settings));
                    });
                } else {
                    this.wired = null;
                }
                outputIds.clear();
                for (const output of this.mixer.get_sinks() ?? []) {
                    outputIds.add(output.get_id());
                    connect(output,'notify::port',watchVolume,this.audio);
                }
                if (sink) for (const signal of ['notify::volume','notify::is-muted'])
                    connect(sink, signal, () => this.status(), this.audio);
                this.status();
            };
            for (const event of ['state-changed','active-output-update','active-input-update','default-sink-changed','output-added','output-removed'])
                listen(this.mixer, event, watchVolume);
            // A USB sink need not become the default or get a menu item.
            // Ignore ordinary application playback streams.
            listen(this.mixer,'stream-added',(_mixer,id)=>{
                if (!outputIds.has(id) && this.mixer.lookup_stream_id(id) instanceof Gvc.MixerSink)
                    watchVolume();
            });
            listen(this.mixer,'stream-removed',(_mixer,id)=>{
                if (outputIds.has(id)) watchVolume();
            });
            listen(this.settings,'changed::usb-iems',()=>{
                this.wired = null; // Changing a preference isn't a new connection.
                watchVolume();
            });
            watchVolume();
            const system = Main.panel.statusArea.quickSettings?._system;
            const power = system?._systemItem?.powerToggle?._proxy;
            const refreshBattery = () => {
                for (const bar of this.bars) bar.updateBattery(system);
                this.pane?.controls?.syncBattery?.();
            };
            if (power) listen(power,'g-properties-changed',refreshBattery);
            // A full battery can keep the same state when AC is disconnected.
            this.onBattery = null;
            const request = new Gio.Cancellable();
            this.cleanup.push(()=>request.cancel());
            UPower.Client.new_async(request,(_source,result)=>{
                let client;
                try {
                    client = UPower.Client.new_finish(result);
                } catch {
                    return; // The display device still supplies charging state.
                }
                if (request.is_cancelled()) return;
                const syncSource = () => {
                    this.onBattery = client.get_on_battery();
                    refreshBattery();
                };
                listen(client,'notify::on-battery',syncSource);
                syncSource();
            });
            listen(Gio.NetworkMonitor.get_default(), 'network-changed', () => this.status());
            const mediaSource = this.mediaSource();
            if (mediaSource) {
                listen(mediaSource, 'player-added', () => this.queueMedia());
                listen(mediaSource, 'player-removed', () => this.queueMedia());
            } else {
                const dbus = Gio.DBus.session;
                const sig = dbus.signal_subscribe('org.freedesktop.DBus', 'org.freedesktop.DBus',
                    'NameOwnerChanged', '/org/freedesktop/DBus', null, Gio.DBusSignalFlags.NONE,
                    (_c,_s,_p,_i,_m,args) => {
                        if (args.get_child_value(0).get_string()[0].startsWith('org.mpris.MediaPlayer2.'))
                            this.queueMedia();
                    });
                this.cleanup.push(() => dbus.signal_unsubscribe(sig));
            }
            this.rebuild();
            this.watchSources();
            this.queueMedia();
            this.bind();
            this.hidePanel();
            this.exportDiagnostics();
            const banner = Main.messageTray._bannerBin;
            if (banner) {
                const offset = banner.translation_y;
                const moveBanner = ()=>{
                    const top = !this.settings.get_boolean('bottom-bar');
                    banner.translation_y = offset + (top ? (this.settings.get_int('pill-height')+barInset+6)*this.scale.scale_factor : 0);
                };
                moveBanner();
                listen(this.settings,'changed::bottom-bar',moveBanner);
                listen(this.settings,'changed::pill-height',moveBanner);
                listen(this.scale,'notify::scale-factor',moveBanner);
                this.cleanup.push(()=>{
                    banner.translation_y = offset;
                });
            }
            if (this.settings.get_boolean('manage-session'))
                this.takeover = after(1500, () => {
                    this.takeover = 0;
                    launch(['/usr/bin/python3','-B',this.path + '/session.py','adopt']);
                });
        } catch (e) {
            this.disable(!!previous);
            throw e;
        }
    }

    exportDiagnostics() {
        // A read-only snapshot. No account identifiers, notification content,
        // clipboard data, paths or resource values leave the Shell here.
        const xml = `<node><interface name="org.gnome.Shell.Extensions.LumaDiagnostics">
            <method name="Status"><arg type="s" direction="out"/></method>
        </interface></node>`;
        const endpoint = Gio.DBusExportedObject.wrapJSObject(xml, {Status:()=>{
            const disabled = ['cpu','ram','gpu',...quotaKeys].filter(key=>!this.settings.get_boolean('show-'+key));
            const codex = this.feed.get('codex');
            return JSON.stringify({
                version:this.metadata.version,
                ready:!!this.feed.ready,
                displays:meterLayout(this.bars,disabled).map((display,i)=>({
                    ...display,builtIn:this.bars[i].builtIn,compositing:this.bars[i].compositing,
                })),
                disabled,
                docks:Main.extensionManager.getUuids().filter(id=>/dock|dash-to-panel/i.test(id) &&
                    Main.extensionManager.lookup(id)?.state===1),
                codex:codex?.length ? 'available' : codex === null ? 'unavailable' : 'idle',
            });
        }});
        endpoint.export(Gio.DBus.session,'/org/gnome/Shell/Extensions/LumaDiagnostics');
        this.cleanup.push(()=>endpoint.unexport());
    }

    hidePanel() {
        const layout = Main.layoutManager;
        const panel = layout.panelBox;
        const data = layout._trackedActors.find(x => x.actor === panel);
        const struts = data?.affectsStruts;
        const old = panel.visible;
        if (data) data.affectsStruts = false;
        panel.hide();
        layout._queueUpdateRegions();
        this.cleanup.push(() => {
            if (data) data.affectsStruts = struts;
            panel.visible = old;
            layout._queueUpdateRegions();
        });
        connect(panel, 'notify::visible', () => {
            if (panel.visible && this.live && !Main.sessionMode.isLocked) panel.hide();
        }, this.cleanup);
    }

    bind() {
        const defaults = new Gio.Settings({schema_id:'org.gnome.shell.keybindings'});
        const quickModes = BOTH | Shell.ActionMode.POPUP;
        const quickKey = 'toggle-quick-settings';
        Main.wm.removeKeybinding(quickKey);
        this.cleanup.push(()=>{
            Main.wm.removeKeybinding(quickKey);
            Main.wm.addKeybinding(quickKey, defaults, HOT, quickModes, ()=>Main.panel.toggleQuickSettings());
        });
        Main.wm.addKeybinding(quickKey, defaults, HOT, quickModes, (_display,win)=>{
            if (this.pane?.kind === 'flow') {
                this.close();
                return;
            }
            const bar = this.target(win);
            if (!bar || Main.sessionMode.isLocked) return;
            if (Main.overview.visible) Main.overview.hide();
            this.open(bar,'flow',bar.quick);
        });
        for (let index = 0; index < 10; index++) {
            const key = index === 9 ? 'luma-tenth' : 'switch-to-application-' + (index + 1);
            if (index !== 9) Main.wm.removeKeybinding(key);
            this.cleanup.push(() => {
                Main.wm.removeKeybinding(key);
                if (index !== 9) Main.wm.addKeybinding(key, defaults, HOT, BOTH, Main.wm._switchToApplication.bind(Main.wm));
            });
            Main.wm.addKeybinding(key, index === 9 ? this.settings : defaults, HOT, BOTH,
                (_display, win) => {
                    const app = this.favorites.getFavorites()[index];
                    const bar = this.target(win);
                    if (bar && app) this.activate(app, bar.m.index);
                });
        }
        if (this.history) this.bindHistory();
        this.cleanup.push(() => this.unbindHistory());
        Main.wm.addKeybinding('luma-launcher', this.settings, HOT, NORMAL, (_d, win) => {
            const bar = this.target(win);
            if (bar) this.open(bar,'launcher',bar.launcher);
        });
        this.cleanup.push(() => Main.wm.removeKeybinding('luma-launcher'));
        for (const name of ['switch-windows', 'switch-windows-backward']) {
            Main.wm.setCustomKeybindingHandler(name, NORMAL, (...args) => {
                // Shell 48 added the triggering event ahead of the binding.
                const [, win] = args;
                const binding = args.at(-1);
                const bar = this.target(win);
                if (!bar || !this.windows.length) return Main.wm._startSwitcher(...args);
                this.open(bar, 'switcher', bar.clock, binding.is_reversed());
                // Handle a tap where Alt was released before the modal grab.
                const mask = binding.get_mask() & ~Clutter.ModifierType.SHIFT_MASK;
                if (this.pane?.kind === 'switcher' && mask && !(global.get_pointer()[2] & mask))
                    this.pane.choose();
            });
            this.cleanup.push(() => Main.wm.setCustomKeybindingHandler(name, NORMAL, Main.wm._startSwitcher.bind(Main.wm)));
        }
    }

    bindHistory() {
        Main.wm.addKeybinding('luma-history', this.settings, HOT, NORMAL, (_d, win) => {
            const bar = this.target(win);
            if (bar) this.open(bar,'history',bar.more);
        });
        this.historyBound = true;
    }

    unbindHistory() {
        if (this.historyBound) Main.wm.removeKeybinding('luma-history');
        this.historyBound = false;
    }

    target(win = null) {
        const current = (win ?? global.display.focus_window)?.get_monitor();
        return this.bars.find(b => b.m.index === current) ??
            this.bars.find(b => b.m.index === global.display.get_current_monitor()) ?? this.bars[0];
    }

    workspace(step) {
        const wm = global.workspace_manager;
        wm.get_workspace_by_index(Math.min(wm.n_workspaces - 1,
            Math.max(0, wm.get_active_workspace_index() + step))).activate(global.get_current_time());
    }

    activate(app, monitor, force = false) {
        const account = app.get_id().match(/^vicinae-whatsapp-(personal|business)\.desktop$/)?.[1];
        if (account && !force) {
            this.openWhatsApp(account);
            return;
        }
        this.close();
        Main.overview.hide();
        const matches = app.get_windows().filter(w => !w.skip_taskbar);
        const local = matches.filter(w => w.get_monitor() === monitor);
        const decision = activation(force ? [] : local, matches, app.can_open_new_window());
        if (decision.kind === 'focus') {
            Main.activateWindow(decision.window);
            return;
        }
        const id = app.get_id();
        if (this.requests.has(id)) return;
        const expiry = after(6000, () => this.requests.delete(id));
        this.requests.set(id, {monitor, expiry, previous: new Set(matches)});
        if (matches.length || app.can_open_new_window())
            app.open_new_window(global.workspace_manager.get_active_workspace_index());
        else app.activate();
    }

    trackNew(win) {
        if (win.get_window_type() !== Meta.WindowType.NORMAL || win.get_transient_for()) return;
        const candidates = new Map(this.requests);
        let attempts = 0;
        const stop = () => {
            cancel(this.pending.get(win)?.timer);
            this.pending.delete(win);
            win.disconnect(id);
        };
        const id = win.connect('unmanaged', stop);
        const match = () => {
            const entry = this.pending.get(win);
            if (!entry) return;
            entry.timer = 0;
            const appId = this.tracker.get_window_app(win)?.get_id();
            const request = candidates.get(appId);
            if ((!appId || !win.get_compositor_private()?.mapped) && ++attempts < 35) {
                entry.timer = after(40, match);
                return;
            }
            stop();
            if (!request || request !== this.requests.get(appId) || request.previous.has(win) || win.skip_taskbar) return;
            cancel(request.expiry);
            this.requests.delete(appId);
            if (this.bars.some(bar => bar.m.index === request.monitor) && win.get_monitor() !== request.monitor)
                win.move_to_monitor(request.monitor);
            this.queue();
        };
        this.pending.set(win, {timer: after(25, match), stop});
    }

    rebuild() {
        this.stash.cancelDrag();
        this.close(true);
        this.discardWidgets();
        for (const request of this.requests.values()) cancel(request.expiry);
        this.requests.clear();
        for (const bar of this.bars) bar.destroy();
        this.bars = [];
        for (const monitor of Main.layoutManager.monitors) this.bars.push(new Bar(this, monitor));
        this.identifyPanels();
        this.refreshTray();
        this.time();
        this.sync();
        this.status();
        this.monitoring();
    }

    identifyPanels() {
        // Match physical connectors to Shell's logical monitors. The laptop
        // need not be primary, and monitor indices can change on hotplug.
        const bars = this.bars;
        const manager = global.backend.get_monitor_manager();
        const mark = connector => {
            const index = manager.get_monitor_for_connector(connector);
            const bar = bars.find(b=>b.m.index===index);
            if (!bar) return;
            bar.builtIn = true;
            bar.syncCompositing();
        };
        if (manager.get_monitors) {
            for (const monitor of manager.get_monitors() ?? [])
                if (monitor.is_builtin() && monitor.is_active()) mark(monitor.get_connector());
            return;
        }
        // GNOME 46 does not expose the physical monitor list in Mutter's GI API.
        Gio.DBus.session.call('org.gnome.Mutter.DisplayConfig','/org/gnome/Mutter/DisplayConfig',
            'org.gnome.Mutter.DisplayConfig','GetCurrentState',null,null,Gio.DBusCallFlags.NO_AUTO_START,
            2500,null,(bus,result)=>{
                try {
                    const [,monitors] = bus.call_finish(result).deepUnpack();
                    if (!this.live || bars!==this.bars) return;
                    for (const [[connector],,props] of monitors)
                        if (props['is-builtin']?.unpack()) mark(connector);
                } catch (error) {
                    if (this.live && bars===this.bars) console.warn('Luma display detection:',error.message);
                }
            });
    }

    queue() {
        if (this.queued || !this.live) return;
        this.queued = after(22, () => { this.queued = 0; this.sync(); });
    }

    sync() {
        const wins = global.display.get_tab_list(Meta.TabList.NORMAL_ALL, null)
            .filter(win => !win.skip_taskbar && !win.is_attached_dialog());
        this.windows = wins.map(win => ({win, app:this.tracker.get_window_app(win)}));
        for (const [win, handlers] of this.watched) if (!wins.includes(win)) {
            dispose(handlers);
            this.watched.delete(win);
        }
        for (const win of wins) {
            if (this.watched.has(win)) continue;
            const handlers = [];
            this.watched.set(win, handlers);
            for (const event of ['size-changed','position-changed','notify::minimized','workspace-changed'])
                connect(win, event, () => this.queue(), handlers);
            connect(win, 'unmanaged', () => {
                dispose(handlers);
                this.watched.delete(win);
                this.queue();
            }, handlers);
        }
        const pins = this.favorites.getFavorites();
        for (const bar of this.bars) bar.updateWindows(this.windows, pins);
        this.pane?.windowsChanged();
    }

    mediaSource() {
        return Main.panel.statusArea.dateMenu?._messageList?._messageView?._mediaSource;
    }

    playerList() {
        return this.mediaSource()?.players ??
            Array.from(Main.panel.statusArea.dateMenu?._messageList?._mediaSection?._players?.values() ?? []);
    }

    player() {
        const players = this.playerList().filter(p => (p.canPlay ?? p._visible) && p._playerProxy);
        const playing = players.filter(p => p.status === 'Playing');
        const spotify = p => p._busName?.startsWith('org.mpris.MediaPlayer2.spotify');
        return playing.find(spotify) ?? playing[0] ?? players.find(spotify) ?? players[0];
    }

    queueMedia() {
        this.mediaTimer = cancel(this.mediaTimer);
        this.mediaTimer = after(350, () => {
            this.mediaTimer = 0;
            dispose(this.media);
            for (const player of this.playerList()) {
                connect(player, 'changed', () => this.time(), this.media);
                if (!this.mediaSource()) {
                    for (const signal of ['show','hide'])
                        connect(player, signal, () => this.time(), this.media);
                    connect(player, 'closed', () => this.queueMedia(), this.media);
                }
            }
            this.time();
        });
    }

    time() {
        this.requestWeather();
        const player = this.player();
        const uri = player?.trackCoverUrl ?? '';
        this.feed.visual('art',uri.startsWith('file:///') || player?._busName?.startsWith('org.mpris.MediaPlayer2.spotify') ? uri : '');
        this.clock24 = this.interface.get_string('clock-format') !== '12h';
        for (const bar of this.bars) bar.updateTime();
        this.pane?.update('clock');
        this.minute = cancel(this.minute);
        this.minute = after(60025 - Date.now() % 60000, () => { this.minute = 0; this.time(); this.status(); });
    }

    watchSources() {
        dispose(this.sources);
        for (const src of Main.messageTray.getSources()) {
            connect(src,'notification-added',()=>this.status(),this.sources);
            connect(src,'notification-removed',(_source,notice)=>{
                this.notices.remove(src,notice);
                this.status();
            },this.sources);
            connect(src,'notify::count',()=>this.status(),this.sources);
        }
        this.status();
    }

    syncWired(outputs) {
        const previous = this.wired;
        this.wired = new Map();
        for (const {wired} of outputs)
            if (wired) this.wired.set(wired.id, wired);
        if (!previous) return; // Initial inventory and mixer restarts are silent.
        for (const id of previous.keys())
            if (!this.wired.has(id)) this.headsetNotice({event:'disconnect', id});
        for (const [id, device] of this.wired)
            if (!previous.has(id)) this.headsetNotice({event:'connect', ...device});
    }

    headsetNotice(device) {
        if (!this.settings.get_boolean('headset-alerts')) return;
        if (device.event !== 'connect') {
            if (device.id !== this.headset?.id) return;
            if (device.event === 'disconnect') this.headset.close();
            else this.headset.update(device);
            return;
        }
        const bar = this.target();
        if (!bar || bar.m.inFullscreen || bar.clock.pressed || this.pane || this.nativeMenu ||
            Main.overview.visible || Main.sessionMode.isLocked || Main.messageTray._bannerBlocked ||
            !this.notifications.get_boolean('show-banners')) return;
        this.notices.clear();
        this.headset?.close(true);
        this.headset = new HeadsetCard(bar, device);
    }

    notice(source, notification) {
        const title = notification.title || source.title || 'Notification';
        const body = (notification.body ?? '').replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim();
        return {notification,source,title:body ? title+' · '+body : title,heading:title,body,
            icon:notification.gicon ?? source.icon ?? new Gio.ThemedIcon({name:'preferences-system-notifications-symbolic'})};
    }

    recentNotices() {
        if (Main.sessionMode.isLocked || !this.settings.get_boolean('notification-previews') ||
            !this.notifications.get_boolean('show-banners')) return [];
        return Main.messageTray.getSources().filter(source=>source.policy?.showBanners !== false)
            .flatMap(source=>source.notifications.map(n=>this.notice(source,n)))
            .sort((a,b)=>(b.notification.datetime?.to_unix() ?? 0)-(a.notification.datetime?.to_unix() ?? 0));
    }

    activateNotice(item) {
        this.close(true);
        if (item.source.notifications.includes(item.notification)) item.notification.activate();
    }

    requestWeather(force = false) {
        if (!this.live || Main.sessionMode.isLocked || Main.overview.visible) return;
        if (this.bars.some(b=>b.weather?.visible && b.shown) || ['weather','home'].includes(this.pane?.kind))
            this.feed.forecast(this.settings.get_string('weather-city').trim(),force);
    }

    queueTray() {
        if (!this.live || this.trayTimer) return;
        this.trayTimer = after(80,()=>{
            this.trayTimer = 0;
            this.refreshTray();
        });
    }

    refreshTray() {
        dispose(this.traySignals);
        this.indicators = [];
        for (const [role,item] of Object.entries(Main.panel.statusArea)) {
            if (!role.startsWith('appindicator-') || !item) continue;
            let alive = true;
            const visibility = item.connect('notify::visible',()=>this.queueTray());
            const destroy = item.connect('destroy',()=>{
                alive = false;
                this.indicators = this.indicators.filter(entry=>entry.item !== item);
                this.queueTray();
            });
            this.traySignals.push(()=>{
                if (!alive) return;
                item.disconnect(visibility);
                item.disconnect(destroy);
            });
            if (!item.visible) continue;
            this.indicators.push({role,item});
        }
        const showTray = this.settings.get_boolean('show-tray') && this.indicators.length > 0;
        for (const bar of this.bars) bar.tray.visible = showTray;
        this.pane?.update('tray');
    }

    openWhatsApp(key) {
        this.close();
        const shortcut = Gio.DesktopAppInfo.new('vicinae-whatsapp-'+key+'.desktop');
        const delegate = shortcut?.get_commandline()?.match(/gtk-launch\s+([\w.-]+)/)?.[1]
            .replace(/\.desktop$/,'');
        const app = delegate ? Gio.DesktopAppInfo.new(delegate+'.desktop') : shortcut;
        const command = app?.get_commandline();
        const [, args] = command ? GLib.shell_parse_argv(command) : [false,[]];
        const option = name => args.find(arg=>arg.startsWith(name+'='))?.slice(name.length+1);
        const profile = option('--profile-directory') ??
            (key === 'business' ? this.settings.get_string('whatsapp-business-profile') : 'Default');
        const profileId = profile.replaceAll(' ','_');
        // Chrome's Wayland app ID includes the profile for URL app windows.
        // A title match alone could switch to the other WhatsApp account.
        const ids = new Set([
            'vicinae-whatsapp-'+key,
            'chrome-web.whatsapp.com__-'+profileId,
        ]);
        if (delegate) ids.add(delegate);
        const appId = option('--app-id');
        if (appId) ids.add('chrome-'+appId+'-'+profileId);
        const window = global.display.get_tab_list(Meta.TabList.NORMAL_ALL,null).find(win=>!win.skip_taskbar && [
            win.get_wm_class(),win.get_wm_class_instance(),this.tracker.get_window_app(win)?.get_id(),
        ].some(id=>id && ids.has(id.replace(/\.desktop$/,''))));
        if (window) {
            Main.activateWindow(window);
            return;
        }
        if (this.whatsappLaunches.has(key)) return;
        if (!app && (!/^(Default|Profile \d+)$/.test(profile) ||
            !GLib.file_test(GLib.build_filenamev([GLib.get_home_dir(),'.config/google-chrome',profile]),GLib.FileTest.IS_DIR))) {
            Main.notify(key === 'business' ? 'WhatsApp Business' : 'WhatsApp Personal',
                'Configure the correct Chrome profile first.');
            return;
        }
        const started = app ? app.launch([],global.create_app_launch_context(global.get_current_time(),-1)) :
            launch(['google-chrome-stable','--profile-directory='+profile,'--app=https://web.whatsapp.com/']);
        if (started) this.whatsappLaunches.set(key,after(6000,()=>this.whatsappLaunches.delete(key)));
    }

    status() {
        const count = Main.messageTray.getSources().reduce((n, s) => n + s.unseenCount, 0);
        const quick = Main.panel.statusArea.quickSettings;
        const net = quick?._network?.get_children()?.find(a => a.visible && a.icon_name);
        const sink = this.mixer.get_default_sink();
        const level = sink ? sink.volume / this.mixer.get_vol_max_norm() : 0;
        for (const b of this.bars) {
            b.ncount.text = count > 99 ? '99+' : String(count);
            b.ncount.visible = count > 0;
            b.volumeIcon.icon_name = 'audio-volume-' +
                (!level || sink?.is_muted ? 'muted' : level < .35 ? 'low' : level < .7 ? 'medium' : 'high') + '-symbolic';
            b.headphoneIcon.visible = !!this.headphones;
            b.headphoneIcon.opacity = this.headphones?.active ? 255 : 155;
            b.volumeIcon.visible = !this.headphones?.active || !level || sink?.is_muted;
            const deviceName = this.headphones?.name ?? '';
            if (b.soundName.text !== deviceName) {
                b.soundName.text = deviceName;
                b.measuredWidth = 0;
                b.align();
            }
            b.sound.accessible_name = this.headphones
                ? this.headphones.name + (this.headphones.active ? ' · Playing through headphones' : ' · Connected')
                : 'Sound output · ' + (sink?.get_description() || 'No device');
            b.networkIcon.icon_name = net?.icon_name || (Gio.NetworkMonitor.get_default().network_available ?
                'network-wired-symbolic' : 'network-offline-symbolic');
            b.updateBattery(quick?._system);
        }
        this.pane?.update('notifications');
    }

    volumeScroll(event) {
        const sink = this.mixer.get_default_sink();
        const dir = event.get_scroll_direction();
        if (sink && [Clutter.ScrollDirection.UP, Clutter.ScrollDirection.DOWN].includes(dir)) {
            const max = this.mixer.get_vol_max_norm();
            sink.volume = Math.round(Math.min(max, Math.max(0, sink.volume + (dir === Clutter.ScrollDirection.UP ? 1 : -1) * .04 * max)));
            sink.push_volume();
            this.status();
        }
        return Clutter.EVENT_STOP;
    }

    monitoring() {
        if (!this.live) return;
        this.requestWeather();
        this.feed.want(Main.overview.visible || Main.sessionMode.isLocked ? [] :
            demand(this.bars, this.pane?.kind, this.pane?.metric));
    }

    cancelPrewarm(anchor) {
        if (!this.prewarm || (anchor && this.prewarm.anchor!==anchor)) return;
        const {timer,today} = this.prewarm;
        this.prewarm = null;
        cancel(timer);
        today?.finish(true);
    }

    schedulePrewarm(bar,kind,anchor,detail) {
        this.cancelPrewarm();
        const needed = () => {
            if (kind==='home' && !bar.canHoverToday()) return false;
            const cached = this.widgetCache.get(kind);
            return !cached || ((cached.prewarmed || anchor.pressed) && !cached.canReuse(bar,anchor,detail));
        };
        const eligible = () => this.live && !bar.dead && bar.shown && anchor.mapped &&
            anchor.hover && !Main.overview.visible && !Main.sessionMode.isLocked &&
            !this.pane && !this.retired.size && !this.nativeMenu && !this.headset && !this.notices.active &&
            needed();
        if (!eligible()) return;
        // A press skips the dwell. Input and redraws still have priority,
        // and a release before this runs cancels it in open().
        const delay = anchor.pressed ? 0 : kind==='home' ? 24 : 65;
        const timer = GLib.timeout_add(GLib.PRIORITY_LOW,delay,()=>{
            this.prewarm = null;
            if (!eligible()) return GLib.SOURCE_REMOVE;
            // Hover alone must never evict an opened widget. A press can
            // reserve the slot that opening this widget would take anyway.
            if (kind!=='home') {
                this.discardPrediction();
                if (!anchor.pressed && this.widgetCache.size>=WIDGET_CACHE_LIMIT) return GLib.SOURCE_REMOVE;
            }
            let pane;
            try {
                pane = new Pane(this,bar,kind,anchor,detail,false);
                pane.prepare();
                // A clock hover has a definite end: open or leave. Keep it
                // separate so crossing the clock never evicts a side widget.
                if (kind==='home') this.prewarm = {anchor,today:pane};
                else this.cacheWidget(pane);
            } catch (error) {
                pane?.finish(true);
                console.error(error);
            }
            return GLib.SOURCE_REMOVE;
        });
        this.prewarm = {anchor,timer};
    }

    discardPrediction() {
        for (const cached of this.widgetCache.values())
            if (cached.prewarmed) this.takeWidget(cached.kind).finish(true);
    }

    discardWidgets() {
        this.cancelPrewarm();
        for (const kind of this.widgetCache.keys()) this.takeWidget(kind).finish(true);
    }

    takeWidget(kind) {
        const pane = this.widgetCache.get(kind);
        if (pane) {
            this.widgetCache.delete(kind);
            pane.expiry = cancel(pane.expiry);
        }
        return pane;
    }

    cacheWidget(pane) {
        const {kind} = pane;
        this.takeWidget(kind)?.finish(true);
        // Keep at most three recently used panel trees across all displays.
        if (this.widgetCache.size >= WIDGET_CACHE_LIMIT)
            this.takeWidget(this.widgetCache.keys().next().value).finish(true);
        this.widgetCache.set(kind,pane);
        pane.expiry = after(pane.prewarmed ? 4000 : 12000,()=>{
            pane.expiry = 0;
            this.takeWidget(kind)?.finish(true);
        });
    }

    open(bar, kind, anchor, detail = null, hover = false) {
        if (this.pane?.kind === kind && this.pane.anchor === anchor) {
            if (this.pane.hover && !hover) this.pane.pin();
            else if (!hover) this.close();
            return;
        }
        const closing = [...this.retired].find(old => old.anchor === anchor && old.kind === kind);
        let start = closing?.snapshot();
        if (this.pane?.fromClock && this.pane.anchor === anchor &&
            ['home','calendar','weather','alerts','countdown','focus','stash','drop'].includes(kind)) {
            start = {...this.pane.snapshot(),opacity:0,offset:0,clockOpacity:0};
        }
        let pane = kind==='home' && this.prewarm?.anchor===anchor ? this.prewarm.today : null;
        if (pane) this.prewarm = null;
        this.close(true);
        bar.show(true);
        pane ??= this.takeWidget(kind);
        this.discardPrediction();
        if (pane && !pane.canReuse(bar,anchor,detail)) {
            pane.finish(true);
            pane = null;
        }
        if (pane) pane.reuse(bar,anchor,detail,hover);
        else pane=new Pane(this, bar, kind, anchor, detail, hover);
        this.pane = pane;
        try {
            this.monitoring();
            pane.show(start);
        } catch (error) {
            pane.built=false;
            this.close(true);
            console.error(error);
        }
    }

    native(bar, role, anchor) {
        this.close(true);
        bar.show(true);
        const menu = Main.panel.statusArea[role].menu;
        if (menu.isOpen) menu.close(false);
        const original = menu.sourceActor;
        const focus = menu.focusActor;
        const pointer = menu._boxPointer;
        const side = pointer?.arrowSide;
        if (bar.bottom) pointer?.updateArrowSide?.(St.Side.BOTTOM);
        menu.sourceActor = menu.focusActor = anchor;
        const id = menu.connect('open-state-changed', (_menu, open) => {
            if (open) return;
            menu.disconnect(id);
            menu.sourceActor = original;
            menu.focusActor = focus;
            if (bar.bottom && side !== undefined) pointer?.updateArrowSide?.(side);
            this.nativeMenu = null;
            bar.leave();
        });
        this.nativeMenu = {menu, bar};
        menu.open(true);
    }

    close(instant = false) {
        this.cancelPrewarm();
        this.notices?.clear();
        this.headset?.close(true);
        this.nativeMenu?.menu.close(false);
        const pane = this.pane;
        this.pane = null;
        if (pane) {
            pane.destroy(instant);
            if (this.live) {
                pane.bar.leave();
                this.monitoring();
                this.queue();
            }
        }
        if (instant) for (const old of this.retired) old.finish();
    }

    snapshot() {
        return {history:this.history?.snapshot(),sessions:this.sessions?.snapshot()};
    }

    disable(reloading = false) {
        this.live = false;
        this.stash?.destroy();
        this.sessions?.destroy(reloading);
        this.close(true);
        this.discardWidgets();
        for (const name of ['queued','minute','mediaTimer','takeover','resizeTimer','trayTimer','wiredTimer']) this[name] = cancel(this[name]);
        for (const timer of this.whatsappLaunches.values()) cancel(timer);
        this.whatsappLaunches.clear();
        for (const info of this.pending.values()) info.stop();
        for (const req of this.requests.values()) cancel(req.expiry);
        for (const handlers of this.watched.values()) dispose(handlers);
        dispose(this.sources);
        dispose(this.audio);
        dispose(this.traySignals);
        dispose(this.media);
        dispose(this.cleanup);
        for (const bar of this.bars) bar.destroy();
        this.feed?.destroy();
        this.history?.destroy();
        this.bars = [];
        this.windows = [];
        this.watched.clear();
        this.requests.clear();
        this.history = this.feed = null;
        if (!reloading && this.settings?.get_boolean('manage-session') && !Main.sessionMode.isLocked)
            launch(['/usr/bin/python3','-B',this.path + '/session.py','release-if-disabled']);
    }
}
