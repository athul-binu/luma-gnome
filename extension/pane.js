import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Slider} from 'resource:///org/gnome/shell/ui/slider.js';
import {soundOutputs} from './audio.js';
import {Flow} from './flow.js';
import * as Screenshot from 'resource:///org/gnome/shell/ui/screenshot.js';
import {after, animate, box, button, cancel, center, connect, dispose, icon, label, launch, row} from './support.js';
import {artworkBackdrop,capacityBar,chartTones,chip,coreActivity,coreGroupSize,cover,panelSurface,plot,quotaRings,quotaTones,ring} from './design.js';
import {memorySize,quotaKeys,quotaWindows,search} from './model.js';
import {reading, metricName} from './bar.js';
import {ClockMotion} from './motion.js';
import {sessionTiles,SessionView} from './sessions.js';
import {stashTile,stashView,dropView} from './stash.js';
import {Agenda,renderWeather} from './day.js';

const titles = {countdown:'Timer',focus:'Focus',stash:'File Stash',drop:'File Stash',more:'Control center', whatsapp:'WhatsApp', history:'Clipboard', apps:'On this display',
    calendar:'Calendar',weather:'Weather',alerts:'Notifications',tray:'System tray',flow:'Quick controls',
    workspaces:'Workspaces', usage:'AI limits', stats:'System activity', display:'Brightness',
    sound:'Sound', launcher:'Applications', switcher:'Switch windows', home:'Today', preview:'Windows'};
const flex = {x_expand: true};
const go = 'go-next-symbolic';
const text = (s, cls='') => label(s, cls, flex);
const clock = (date, format) => date.format(format).trim();
const metricTitles = {cpu:'Processor',gpu:'Graphics',ram:'Memory'};
const switchPadding = 12;
const switchGap = 2;
const switchInset = 4;
const processAliases = new Map([
    ['google-chrome.desktop','chrome'],
    ['com.google.Chrome.desktop','chrome'],
    ['chromium.desktop','chrome'],
    ['chromium_chromium.desktop','chrome'],
    ['org.chromium.Chromium.desktop','chrome'],
]);

function preview(win, app, width, height, scale, trimShadow = false) {
    const outer = new St.Bin({width:width * scale, height:height * scale, x_align:center});
    const actor = win?.get_compositor_private();
    let content;
    if (actor && !win.minimized && actor.mapped && actor.width > 0 && actor.height > 0) {
        const frame = trimShadow ? win.get_frame_rect() : actor;
        const ratio = scale * Math.min(width / frame.width, height / frame.height, 1);
        const clone = new Clutter.Clone({source:actor, width:actor.width*ratio, height:actor.height*ratio});
        if (trimShadow) {
            // GTK buffers include invisible resize handles and a compositor shadow.
            // Fit the visible frame without cropping or stretching the window itself.
            const buffer = win.get_buffer_rect();
            content = new St.Widget({width:frame.width*ratio, height:frame.height*ratio,
                clip_to_allocation:true, x_align:center, y_align:center});
            clone.set_position((buffer.x-frame.x)*ratio, (buffer.y-frame.y)*ratio);
            content.add_child(clone);
        } else {
            clone.x_align = clone.y_align = center;
            content = clone;
        }
    } else content = app?.create_icon_texture(44) ?? icon('application-x-executable-symbolic',36);
    outer.child = content;
    return outer;
}

export class Pane {
    constructor(owner, bar, kind, anchor, detail, hover) {
        Object.assign(this, {owner, bar, kind, anchor, detail, hover});
        this.scale = bar.scale;
        this.cleanup = [];
        this.feed = owner.feed;
        this.actor = new St.Widget({style_class:'lu-panel',layout_manager:new Clutter.BinLayout(),
            reactive:true,track_hover:true,can_focus:true});
        this.fromClock = anchor===bar.clock && ['home','calendar','weather','alerts','countdown','focus','stash','drop'].includes(kind);
        // Individual meters own a pill. Flow's network button lives inside
        // one, while toolbar shortcuts share their background with other buttons.
        const origin = anchor === bar.quick ? anchor.get_parent() : anchor;
        if ([bar.left,bar.right].includes(origin.get_parent()) && origin !== bar.apps)
            this.sidePill = origin;
        this.actor.set_pivot_point(.5, 0);
        this.actor.width = Math.min(bar.m.width - 24*this.scale,
            (kind === 'switcher' ? 1008 : kind === 'launcher' ? 490 : kind === 'flow' ? 394 :
                ['stats','history','preview','usage'].includes(kind) ? 400 : 360)*this.scale);
        this.title = text(titles[kind], 'lu-title');
        this.content = box('lu-stack', true);
        this.nodes = {};
        this.active = 0;
        this.query = '';
        this.results = [];
    }

    canReuse(bar,anchor,detail) {
        if (this.scale!==bar.scale || this.actor.width>bar.m.width-24*bar.scale) return false;
        if (this.kind==='home')
            return this.cities.join()===this.owner.settings.get_strv('cities').slice(0,6).join();
        if (this.kind==='flow') return anchor===bar.quick && !detail;
        if (this.kind==='weather') return anchor===bar.weather;
        if (this.kind==='usage') return anchor===bar.ai;
        return this.kind==='stats' && this.metric===detail && anchor===bar.stats[detail];
    }

    reuse(bar,anchor,detail,hover) {
        Object.assign(this,{bar,anchor,detail,hover});
        if (this.sidePill) this.sidePill = anchor===bar.quick ? anchor.get_parent() : anchor;
    }

    mount() {
        const p = this.actor;
        const body = box('lu-panel-body',true,{x_expand:true,y_expand:true});
        if (this.kind === 'usage') {
            p.accessible_name = titles.usage;
            body.add_style_class_name('lu-ai-panel');
            this.content.add_style_class_name('lu-ai-list');
            this.title.style_class = 'lu-ai-title';
            body.add_child(this.title);
        } else if (this.kind === 'flow') {
            p.accessible_name = titles.flow;
            body.add_style_class_name('lu-flow');
            this.content.add_style_class_name('lu-flow-content');
        } else if (this.kind === 'switcher') {
            body.style = 'padding: '+switchPadding+'px;';
            this.content.add_style_class_name('lu-switch-content');
            p.accessible_name = titles.switcher;
        } else {
            const close = button('Close', icon('window-close-symbolic',15), () => this.owner.close(), 'lu-side');
            if (this.kind === 'home') {
                body.add_style_class_name('lu-home');
                close.y_align = center;
                const profile = GLib.get_real_name().trim().split(/\s+/)[0];
                this.firstName = profile === 'Unknown' ? '' : profile;
                const welcome = box('lu-home-welcome', true, flex);
                this.title.style_class = 'lu-greeting';
                this.title.clutter_text.single_line_mode = true;
                this.localDate = label('', 'lu-home-date');
                this.localDate.clutter_text.single_line_mode = true;
                welcome.add_child(this.title);
                welcome.add_child(this.localDate);
                this.localTime = label('', 'lu-home-time');
                body.add_child(row(welcome, this.localTime, close));
            } else {
                const heading = row(this.title,close);
                if (['countdown','focus','stash'].includes(this.kind)) {
                    this.title.style_class = 'lu-session-title';
                }
                if (this.fromClock) {
                    const back = button('Back to Today',icon('go-previous-symbolic',14),()=>this.jump('home'),'lu-side');
                    heading.insert_child_at_index(back,0);
                }
                if (this.kind!=='drop') body.add_child(heading);
                else heading.destroy();
            }
        }
        if (['home','calendar','weather','more','flow','usage','stash','countdown','focus'].includes(this.kind)) {
            this.scrollBody = new St.ScrollView({overlay_scrollbars:true});
            this.scrollBody.set_policy(St.PolicyType.NEVER, St.PolicyType.AUTOMATIC);
            this.scrollBody.child = this.content;
            body.add_child(this.scrollBody);
        } else body.add_child(this.content);
        if (this.kind === 'home') {
            this.artworkBackdrop = artworkBackdrop(this.feed,this.scale);
            p.add_child(this.artworkBackdrop);
        } else if (!this.fromClock && !this.sidePill && !['flow','usage'].includes(this.kind)) {
            this.surface = panelSurface(this.scale);
            p.add_child(this.surface);
        }
        p.add_child(body);
        // Map the completed tree once, avoiding repeated style and
        // allocation work as the individual tiles are appended.
        this.buildHidden = this.sidePill || ['countdown','focus','stash','drop'].includes(this.kind);
        if (this.buildHidden) p.hide();
        Main.layoutManager.addTopChrome(p, {affectsStruts:false});
        if (this.fromClock || this.sidePill) this.motion = new ClockMotion(this);
        p.connect('notify::height', () => this.place());
        p.connect('notify::hover', () => {
            if (this.dead) return;
            if (p.hover) this.timer = cancel(this.timer);
            else this.leaveTrigger(this.anchor);
        });
    }

    sizeScroll() {
        if (this.scrollBody) {
            const reserved = this.fromClock ? 162 : (this.kind === 'flow' ? 65 : 120) + this.bar.h/this.scale;
            this.scrollBody.style = 'max-height: '+Math.floor(this.bar.m.height/this.scale-reserved)+'px;';
            this.scrollBody.vadjustment.value = 0;
        }
    }

    prepare() {
        // Lay out the panel outside the stage without input, focus or paint.
        this.dead = this.prewarmed = true;
        this.slot = this.bar.left.contains(this.anchor) ? 0 : 2;
        this.mount();
        this.motion.surface.hide();
        this.sizeScroll();
        this.restyle();
        this[this.kind]();
        this.built = true;
        const p = this.actor;
        p.can_focus = false;
        p.opacity = 0;
        p.set_clip(0,0,0,0);
        p.set_position(-p.width-10,-10);
        // Resolve styles one row at a time. Changing St's reactive state
        // would invalidate the styles again on the first click.
        this.pendingRows = this.content.get_children().filter(row=>row.visible);
        for (const row of this.pendingRows) row.hide();
        this.layoutTimer = GLib.timeout_add(GLib.PRIORITY_LOW,10,()=>{
            if (this.anchor.hover && this.bar.shown && !this.owner.pane &&
                !this.owner.notices.active && !this.owner.headset && !Main.overview.visible &&
                this.pendingRows.length) {
                if (!p.visible) p.show();
                this.pendingRows.shift().show();
                return GLib.SOURCE_CONTINUE;
            }
            p.hide();
            this.layoutTimer = 0;
            return GLib.SOURCE_REMOVE;
        });
    }

    // Let the capsule move before mapping a cold panel's expensive rows.
    // Share the existing timeline and finish before the content fades in.
    revealRows(progress) {
        if (!this.staged) return;
        const {rows,total} = this.staged;
        const pending = Math.max(0,Math.floor(total*(1-progress/.30)));
        if (rows.length<=pending) return;
        // Live weather or Flow updates can replace rows during the morph.
        const children = this.content.get_children();
        while (rows.length>pending) {
            const row = rows.shift();
            if (children.includes(row)) row.show();
        }
        if (!rows.length) this.staged = null;
    }

    show(start) {
        const p = this.actor;
        const stageRows = !this.built && this.sidePill && !start &&
            ['flow','stats','weather','usage'].includes(this.kind) && St.Settings.get().enable_animations;
        this.slot = this.anchor===this.bar.clock ? 1 : this.bar.left.contains(this.anchor) ? 0 : 2;
        this.dead=false;
        if (!this.built) {
            this.mount();
        } else {
            if (this.prewarmed) {
                this.layoutTimer = cancel(this.layoutTimer);
                const rows = this.pendingRows;
                if (rows.length && !start && St.Settings.get().enable_animations)
                    this.staged = {rows,total:rows.length};
                else for (const row of rows) row.show();
                this.pendingRows = null;
                p.remove_clip();
                p.can_focus = true;
            }
            p.reactive=true;
            p.show();
            p.get_parent().set_child_above_sibling(p,null);
        }
        this.prewarmed = false;
        this.sizeScroll();
        this.place();
        // A modal grab starts event propagation at its actor, below the stage.
        const modal = this.kind === 'switcher' || this.kind === 'launcher';
        connect(modal ? p : global.stage, 'captured-event', (_stage, event) => this.capture(event), this.cleanup);
        connect(this.anchor,'destroy', () => this.owner.close(true), this.cleanup);
        if (this.fromClock || ['weather','calendar'].includes(this.kind))
            connect(this.owner.settings,'changed::today-background',()=>this.restyle(),this.cleanup);
        if (this.kind !== 'home') this.restyle();
        if (!this.built) this[this.kind]();
        else if (this.kind==='home') {
            this.refreshHome();
            this.refreshDay();
        } else if (this.kind==='stats') this.refreshReadings();
        else if (this.kind==='weather') this.weather();
        else if (this.kind==='usage') for (const key of quotaKeys) this.refreshQuota(key);
        else if (this.kind==='flow') this.controls.resume();
        this.agenda?.show();
        this.built=true;
        if (stageRows) {
            const rows = this.content.get_children().filter(child=>child.visible);
            if (rows.length) {
                this.staged = {rows,total:rows.length};
                for (const row of rows) row.hide();
            }
        }
        if (this.buildHidden) p.show();
        p.ensure_style();
        if (modal) {
            this.grab = Main.pushModal(p);
            if (this.entry) this.entry.grab_key_focus();
        } else if (!this.hover) this.pin();
        if (this.motion) {
            this.motion.open(start);
            return;
        }
        if (this.controls && !start) {
            Object.assign(p,{opacity:0,scale_x:.84,scale_y:.72,translation_y:(this.bar.bottom?10:-10)*this.scale});
            animate(p,255,{opacity:255,scale_x:1,scale_y:1,translation_y:0});
            return;
        }
        Object.assign(p, start ?? {opacity:22, scale_x:.975, scale_y:.92, translation_y:(this.bar.bottom?7:-7)*this.scale});
        animate(p, start ? Math.max(70,Math.round(260*(1-start.opacity/255))) : 260, {opacity:255, scale_x:1, scale_y:1, translation_y:0});
    }

    restyle() {
        const surface = this.motion?.surface ?? this.surface;
        if (!surface) return;
        const themed = this.fromClock || ['weather','calendar'].includes(this.kind);
        const mesh = themed && !this.artworkBackdrop?.visible ?
            this.owner.settings.get_string('today-background') : null;
        if (this.mesh !== mesh) {
            if (this.mesh) this.actor.remove_style_class_name('lu-mesh-'+this.mesh);
            if (mesh) this.actor.add_style_class_name('lu-mesh-'+mesh);
            this.mesh = mesh;
        }
        surface.restyle(this.feed,this.slot,mesh);
    }

    place() {
        if (this.dead) return;
        const {m, scale} = this.bar;
        const a = this.sidePill ?? this.anchor;
        const [x] = a.get_transformed_position();
        const middle = this.kind === 'switcher' || this.fromClock ? m.x + m.width/2 : x + a.width/2;
        let min = m.x + 10*scale;
        let max = m.x+m.width-this.actor.width-10*scale;
        if (this.sidePill) {
            const clock = this.bar.clock;
            const [cx] = clock.get_transformed_position();
            if (this.slot === 2) {
                min = Math.min(max,cx+clock.width+7*scale);
            } else {
                max = Math.max(min,cx-this.actor.width-7*scale);
                const apps = this.bar.apps;
                min = Math.min(max,apps.get_transformed_position()[0]+apps.width+7*scale);
            }
        }
        const start = Math.round(Math.max(min,Math.min(max,middle-this.actor.width/2)));
        const gap = this.kind === 'switcher' ? 5 : 7;
        const offset = this.motion ? 0 : this.bar.h + gap*scale;
        const y = this.bar.bottom ? this.bar.y + this.bar.h - offset - this.actor.height : this.bar.y + offset;
        this.actor.set_position(start, y);
        this.actor.set_pivot_point(Math.max(0,Math.min(1,(middle-start)/this.actor.width)), this.bar.bottom ? 1 : 0);
        this.motion?.place();
    }

    snapshot() {
        const {opacity, scale_x, scale_y, translation_y} = this.actor;
        return this.motion?.snapshot() ?? {opacity, scale_x, scale_y, translation_y};
    }

    pin() {
        this.hover = false;
        this.timer = cancel(this.timer);
        // While open, receive outside presses that Wayland would otherwise
        // deliver directly to a client. Use the stage so other bars stay clickable.
        if (!this.grab && !this.dismissGrab) {
            this.dismissGrab = Main.pushModal(global.stage, {
                actionMode: Shell.ActionMode.NORMAL | Shell.ActionMode.POPUP,
            });
        }
        this.actor.grab_key_focus();
    }

    leaveTrigger(node) {
        if (this.kind==='drop' || !this.hover || node !== this.anchor) return;
        this.timer = cancel(this.timer);
        this.timer = after(180, () => {
            this.timer = 0;
            if (this.hover && !this.anchor.hover && !this.actor.hover) this.owner.close();
        });
    }

    capture(event) {
        const t = event.type();
        if (this.dead) return Clutter.EVENT_PROPAGATE;
        if (t === Clutter.EventType.BUTTON_PRESS || t === Clutter.EventType.TOUCH_BEGIN) {
            const [x, y] = event.get_coords();
            const [valid, localX, localY] = this.actor.transform_stage_point(x, y);
            const inside = valid && localX >= 0 && localX < this.actor.width &&
                localY >= 0 && localY < this.actor.height && (this.motion?.contains(x, y) ?? true);
            const target = global.stage.get_event_actor(event);
            if (!inside) {
                const modal = Boolean(this.grab);
                // A grabbed popup handles clicks on its opener itself. For an
                // ordinary widget, let the opener's click handler toggle it.
                if (modal || !target || !this.anchor.contains(target))
                    this.owner.close();
                return modal ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;
            }
            if (this.hover) this.pin();
        }
        const sw = this.kind === 'switcher';
        if (sw && t === Clutter.EventType.KEY_RELEASE &&
            [Clutter.KEY_Alt_L, Clutter.KEY_Alt_R].includes(event.get_key_symbol())) {
            this.choose();
            return Clutter.EVENT_STOP;
        }
        if (t !== Clutter.EventType.KEY_PRESS) return Clutter.EVENT_PROPAGATE;
        const key = event.get_key_symbol();
        if (key === Clutter.KEY_Escape) {
            if (this.controls?.back()) return Clutter.EVENT_STOP;
            this.owner.close();
            return Clutter.EVENT_STOP;
        }
        if (!sw && this.kind !== 'launcher') {
            if (this.hover) return Clutter.EVENT_PROPAGATE;
            if (key === Clutter.KEY_Tab || key === Clutter.KEY_ISO_Left_Tab) {
                const dir = event.get_state() & Clutter.ModifierType.SHIFT_MASK ?
                    St.DirectionType.TAB_BACKWARD : St.DirectionType.TAB_FORWARD;
                this.actor.navigate_focus(global.stage.key_focus, dir, true);
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        }
        if (key === Clutter.KEY_Return || key === Clutter.KEY_KP_Enter) this.choose();
        else if ([Clutter.KEY_Up,Clutter.KEY_Down,Clutter.KEY_Tab,Clutter.KEY_ISO_Left_Tab].includes(key) ||
            (sw && [Clutter.KEY_Left,Clutter.KEY_Right].includes(key))) {
            const backward = key === Clutter.KEY_Up || key === Clutter.KEY_Left ||
                key === Clutter.KEY_ISO_Left_Tab || key === Clutter.KEY_Tab && event.get_state() & Clutter.ModifierType.SHIFT_MASK;
            this.move(backward ? -1 : 1);
        } else if (sw) {
            if (key === Clutter.KEY_BackSpace) this.query = this.query.slice(0,-1);
            else if (key === Clutter.KEY_Delete) {
                this.results[this.active]?.win.delete(global.get_current_time());
                return Clutter.EVENT_STOP;
            } else if (key >= Clutter.KEY_1 && key <= Clutter.KEY_9 && !this.query) {
                const i = key - Clutter.KEY_1;
                if (i < this.results.length) { this.active = i; this.drawSwitch(); }
                return Clutter.EVENT_STOP;
            } else {
                const char = Clutter.keysym_to_unicode(key);
                if (!char || char < 32) return Clutter.EVENT_STOP;
                this.query += typeof char === 'string' ? char : String.fromCodePoint(char);
            }
            this.active = 0;
            this.drawSwitch();
        } else return Clutter.EVENT_PROPAGATE;
        return Clutter.EVENT_STOP;
    }

    move(delta) {
        const size = this.results.length;
        if (!size) return;
        this.active = (size + this.active + delta) % size;
        if (this.kind === 'switcher') this.drawSwitch();
        else this.drawApps();
    }

    choose() {
        const item = this.results[this.active];
        if (this.kind === 'switcher') {
            this.owner.close(true);
            if (item) Main.activateWindow(item.win);
        } else if (item) this.owner.activate(item, this.bar.m.index);
    }

    jump(kind) { this.owner.open(this.bar,kind,this.anchor); }
    native(role) { this.owner.native(this.bar,role,this.bar.clock); }
    flow() {
        this.controls = new Flow(this);
        this.controls.show(this.detail || 'main');
    }
    openFlow(page) { this.owner.open(this.bar,'flow',this.bar.quick,page); }
    action(name, glyph, f, end=go, parent=this.content) {
        const line = row(typeof glyph === 'string' ? icon(glyph,18) : glyph,text(name));
        if (end) line.add_child(icon(end,14));
        const b = button(name,line,f);
        parent.add_child(b);
        return b;
    }

    pair(a,b) {
        const r = row();
        for (const [name,glyph,f] of [a,b]) {
            const btn = this.action(name,glyph,f,null,r);
            btn.x_expand = true;
        }
        this.content.add_child(r);
    }

    section(name) { this.content.add_child(label(name,'lu-kicker')); }
    line(name, key, value = '—') {
        const val = label(value, 'lu-value');
        this.nodes[key] = val;
        this.content.add_child(row(text(name,'lu-caption'),val));
    }

    scroll(height) {
        const scroll = new St.ScrollView({overlay_scrollbars:true, style:'max-height: '+height+'px;'});
        scroll.set_policy(St.PolicyType.NEVER,St.PolicyType.AUTOMATIC);
        const inner = box('lu-stack',true);
        scroll.child = inner;
        this.content.add_child(scroll);
        return inner;
    }

    countdown() { this.sessionView = new SessionView(this); }
    focus() { this.sessionView = new SessionView(this); }
    stash() { stashView(this); }
    drop() { dropView(this); }

    home() {
        this.sky = box('',true);
        this.content.add_child(this.sky);
        this.mediaBox = box('lu-stack',true);
        this.content.add_child(this.mediaBox);
        sessionTiles(this);
        stashTile(this);
        const shortcuts = row();
        this.musicShortcut=box('',false,{x_expand:true});
        shortcuts.add_child(this.musicShortcut);
        for (const [name,symbol,kind] of [
            ['Calendar','x-office-calendar-symbolic','calendar'],
            ['Alerts','preferences-system-notifications-symbolic','alerts'],
            ['Weather','weather-few-clouds-symbolic','weather'],
        ]) {
            const control = button(name,row(icon(symbol,15),label(name,'lu-tab')),()=>this.jump(kind),'lu-btn');
            control.x_expand = true;
            shortcuts.add_child(control);
            if (kind === 'weather') this.forecastButton = control;
        }
        this.latest = box('',true);
        this.content.add_child(this.latest);
        const week = box('lu-week-card',true);
        this.content.add_child(week);
        this.agenda = new Agenda(this,week,false);
        this.content.add_child(shortcuts);
        this.cities = this.owner.settings.get_strv('cities').slice(0,6);
        const clocks = row(label(this.cities.length?'World clocks':'Open Clocks','lu-tab',{x_expand:true}),
            icon('go-next-symbolic',14));
        clocks.width=310*this.scale;
        this.content.add_child(button('Open Clocks',clocks,()=>{
            this.owner.close();
            launch(['gnome-clocks']);
        },'lu-clocks-link'));
        for (let i=0;i<this.cities.length;i+=2) {
            const pair = row();
            for (const city of this.cities.slice(i,i+2)) {
                const cityName = city.split('/').pop().replaceAll('_',' ');
                const card = box('lu-city lu-zone',false,{x_expand:true});
                card.width = 157*this.scale;
                const cityLabel=label(cityName,'lu-legend',{x_expand:true});
                cityLabel.clutter_text.single_line_mode=true;
                card.add_child(cityLabel);
                this.nodes[city] = label('','lu-zone-value');
                card.add_child(this.nodes[city]);
                pair.add_child(card);
            }
            this.content.add_child(pair);
        }
        this.refreshHome();
        this.refreshDay();
    }

    refreshDay() {
        this.refreshSessions();
        this.refreshStash();
        renderWeather(this,this.sky,false);
        this.refreshNotices();
    }

    preferences() {
        this.owner.close(true);
        this.owner.openPreferences();
    }

    weather() {
        renderWeather(this,this.content,true);
    }

    calendar() {
        this.agenda = new Agenda(this,this.content,true);
    }

    alerts() {
        this.latest = this.scroll(Math.min(410,this.bar.m.height/this.scale-205));
        this.refreshNotices();
        this.action('All notifications','preferences-system-notifications-symbolic',()=>this.native('dateMenu'));
    }

    refreshNotices() {
        if (!this.latest) return;
        const items = this.owner.recentNotices();
        const compact = this.kind==='home';
        const visible = items.slice(0,compact?1:20);
        if (this.shownNotices?.length === visible.length && visible.every((n,i)=>
            n.notification === this.shownNotices[i].notification && n.title === this.shownNotices[i].title)) return;
        this.shownNotices = visible;
        this.latest.destroy_all_children();
        this.latest.visible = !compact || items.length>0;
        if (!items.length && !compact)
            this.latest.add_child(label('No recent previews','lu-caption'));
        for (const item of visible) {
            const lines = box('lu-switch-meta',true,flex);
            for (const [value,style] of [[item.heading,'lu-value'],[item.body || item.source.title,'lu-caption']]) {
                const line = text(value,style);
                line.clutter_text.single_line_mode = true;
                lines.add_child(line);
            }
            const glyph = new St.Icon({gicon:item.icon,icon_size:20,y_align:center});
            const content = row(glyph,lines);
            content.x_expand = true;
            this.latest.add_child(button(item.title,content,()=>this.owner.activateNotice(item),'lu-btn'));
        }
    }

    tray() {
        this.content.destroy_all_children();
        const list = this.scroll(Math.min(400,this.bar.m.height/this.scale-180));
        if (!this.owner.indicators.length) list.add_child(label('No active tray apps','lu-caption'));
        for (const {role,item} of this.owner.indicators) {
            const indicator = item._indicator;
            const title = indicator?.title || item.accessible_name || indicator?.id || role.slice(13);
            const glyph = item._icon?.gicon ? new St.Icon({gicon:item._icon.gicon,icon_size:20,y_align:center})
                : icon(indicator?.icon?.name || item._icon?.icon_name || 'application-x-executable-symbolic',20);
            const openMenu = () => {
                if (Main.panel.statusArea[role] === item && item.menu?.numMenuItems)
                    this.owner.native(this.bar,role,this.bar.tray);
            };
            const line = row();
            const activate = button(title,row(glyph,text(title)),()=>{
                if (!indicator || indicator.supportsActivation === false || indicator._proxy?.ItemIsMenu) {
                    openMenu();
                    return;
                }
                const [x,y] = global.get_pointer();
                this.owner.close(true);
                indicator.open(x,y,global.get_current_time());
            });
            activate.x_expand = true;
            activate.connect('button-press-event',(_btn,event)=>{
                if (!indicator && item._icon?.click) {
                    item._icon.click(event);
                    this.owner.close();
                    return Clutter.EVENT_STOP;
                }
                if (event.get_button()!==3) return Clutter.EVENT_PROPAGATE;
                openMenu();
                return Clutter.EVENT_STOP;
            });
            line.add_child(activate);
            if (item.menu?.numMenuItems)
                line.add_child(button('Menu for '+title,icon('view-more-symbolic'),openMenu,'lu-side'));
            list.add_child(line);
        }
    }

    progress(player) {
        const metadata = player?._playerProxy?.Metadata;
        const duration = Number(metadata?.['mpris:length']?.unpack?.() ?? player?.duration ?? 0)/1000000;
        const token = [player?._busName,player?.trackTitle,player?.status,duration].join('|');
        if (this.trackId===token) return;
        this.trackId=token;
        this.progressTimer=cancel(this.progressTimer);
        this.seek.visible = duration > 0;
        if (!duration) return;
        const fmt = seconds => Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0');
        let base=0, sampled=GLib.get_monotonic_time();
        const tick=()=>{
            if (this.dead || token!==this.trackId) return;
            const position=Math.max(0,Math.min(duration,base+(player.status==='Playing'?
                (GLib.get_monotonic_time()-sampled)/1000000:0)));
            this.elapsed.text=fmt(position);
            this.length.text=fmt(duration);
            this.progressBar.scale_x=position/duration;
            if (player.status==='Playing' && position<duration)
                this.progressTimer=after(1000,()=>{this.progressTimer=0;tick();});
        };
        const start=position=>{
            if (this.dead || token!==this.trackId) return;
            base=position/1000000;
            sampled=GLib.get_monotonic_time();
            tick();
        };
        if (!player._busName) {start(player.position ?? 0);return;}
        Gio.DBus.session.call(player._busName,'/org/mpris/MediaPlayer2','org.freedesktop.DBus.Properties',
            'Get',new GLib.Variant('(ss)',['org.mpris.MediaPlayer2.Player','Position']),null,
            Gio.DBusCallFlags.NO_AUTO_START,1250,null,(bus,res)=>{
                try {start(bus.call_finish(res).get_child_value(0).get_variant().unpack());}
                catch {if (!this.dead && this.trackId===token) this.seek.hide();}
            });
    }

    refreshHome() {
        const now = GLib.DateTime.new_now_local();
        const hour = now.get_hour();
        const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
        this.title.text = this.firstName ? greeting + ', ' + this.firstName : greeting;
        this.localDate.text = clock(now, '%A, %-d %B');
        this.localTime.text = clock(now, this.owner.clock24 ? '%H:%M' : '%l:%M %p');
        this.localTime.style_class = this.owner.clock24 ? 'lu-home-time' : 'lu-home-time lu-home-12h';
        const player = this.owner.player();
        this.sky.visible = !player && !!this.owner.settings.get_string('weather-city').trim();
        this.forecastButton.visible = !!player;
        if (player !== this.mediaPlayer || !this.mediaReady) {
            this.mediaReady=true;
            this.mediaPlayer=player;
            this.trackId=null;
            this.progressTimer=cancel(this.progressTimer);
            const media = this.mediaBox;
            media.destroy_all_children();
            if (player) {
                const card = box('lu-player',true);
                const info=box('',true,{x_expand:true,y_align:center});
                this.track = text('','lu-song');
                this.artist = text('','lu-artist');
                this.track.clutter_text.single_line_mode=true;
                this.artist.clutter_text.single_line_mode=true;
                this.playerTag=label('NOW PLAYING','lu-kicker');
                info.add_child(this.playerTag);
                info.add_child(this.track);
                info.add_child(this.artist);
                this.art = cover(76,this.scale);
                this.art.add_style_class_name('lu-cover-large');
                card.add_child(row(this.art,info));
                this.seek=row();
                this.elapsed=label('','lu-duration');
                this.length=label('','lu-duration');
                const groove=box('lu-meter',false,{x_expand:true,y_align:center});
                this.progressBar = new St.Widget({style_class:'lu-meter-fill',x_expand:true,scale_x:0});
                this.progressBar.set_pivot_point(0,.5);
                groove.add_child(this.progressBar);
                this.seek.add_child(this.elapsed);
                this.seek.add_child(groove);
                this.seek.add_child(this.length);
                card.add_child(this.seek);
                const controls=box('lu-row',false,{x_align:center});
                this.previous=button('Previous',icon('media-skip-backward-symbolic',17),()=>player.previous(),'lu-choice');
                this.pauseIcon=icon('media-playback-start-symbolic',20);
                this.toggle=button('Play',this.pauseIcon,()=>player.playPause(),'lu-play');
                this.next=button('Next',icon('media-skip-forward-symbolic',17),()=>player.next(),'lu-choice');
                for (const b of [this.previous,this.toggle,this.next]) controls.add_child(b);
                card.add_child(controls);
                media.add_child(card);
            } else if (!this.musicShortcut.first_child) this.action('Music','audio-x-generic-symbolic',()=>{
                const app = Shell.AppSystem.get_default().lookup_app('spotify_spotify.desktop') ??
                    Shell.AppSystem.get_default().lookup_app('spotify.desktop');
                if (app) this.owner.activate(app,this.bar.m.index);
                else {
                    this.owner.close();
                    try { Gio.AppInfo.launch_default_for_uri('spotify:',global.create_app_launch_context(0,-1)); }
                    catch { Main.notify('Music','Open a media player to use playback controls.'); }
                }
            },null,this.musicShortcut).x_expand=true;
        }
        this.mediaBox.visible=!!player;
        this.musicShortcut.visible=!player;
        if (player) {
            const playing=player.status==='Playing';
            const spotify=player._busName?.startsWith('org.mpris.MediaPlayer2.spotify') || player.sourceName==='Spotify';
            this.playerTag.text=(spotify?'SPOTIFY  ·  ':'') + (playing?'NOW PLAYING':'PAUSED');
            this.track.text=player.trackTitle || 'Media';
            this.artist.text=player.trackArtists.join(', ');
            this.toggle.accessible_name = playing?'Pause':'Play';
            this.pauseIcon.icon_name='media-playback-'+(playing?'pause':'start')+'-symbolic';
            for (const [b,can] of [[this.previous,player.canGoPrevious],[this.next,player.canGoNext]]) {
                b.reactive=!!can; b.can_focus=!!can;b.opacity=can?255:80;
            }
            this.art.refresh(this.feed);
            this.progress(player);
        }
        this.artworkBackdrop.refresh(player,player?.status==='Playing');
        if (this.artworkBackdrop.visible) this.actor.remove_style_class_name('lu-idle');
        else this.actor.add_style_class_name('lu-idle');
        this.restyle();
        for (const city of this.cities) {
            const zone = GLib.TimeZone.new_identifier(city);
            this.nodes[city].text = zone ? clock(GLib.DateTime.new_now(zone),this.owner.clock24?'%H:%M':'%l:%M %p') : '—';
        }
    }

    more() {
        const stats = row();
        for (const key of ['cpu','gpu','ram']) {
            const cell = box('lu-stack',true);
            const line=row(chip(key),label(metricName[key]));
            line.style='spacing: 4px;';
            cell.add_child(line);
            const value = label('—');
            cell.add_child(value);
            this.nodes[key] = value;
            const btn = button(metricName[key],cell,
                ()=>this.owner.open(this.bar,'stats',this.anchor,key),'lu-pick');
            btn.x_expand = true;
            stats.add_child(btn);
        }
        this.content.add_child(stats);
        const quotas = row();
        for (const key of quotaKeys) {
            const value = this.nodes[key] = label('—','lu-value');
            quotas.add_child(this.owner.serviceIcons.create(key,20));
            quotas.add_child(text(metricName[key],'lu-tab'));
            quotas.add_child(value);
        }
        this.content.add_child(button('AI usage',quotas,()=>this.owner.open(this.bar,'usage',this.anchor),'lu-pick'));
        this.section('SYSTEM & NETWORK');
        this.line('Home storage used','disk');
        this.ips=box('lu-stat-body',true);
        this.content.add_child(this.ips);
        this.lastIP=null;
        this.section('WORKSPACE');
        this.pair(['Clipboard','edit-paste-symbolic',()=>this.jump('history')],
            ['WhatsApp',this.owner.serviceIcons.create('whatsapp',18),()=>this.jump('whatsapp')]);
        this.pair(['Screenshot','camera-photo-symbolic',()=>{
            this.owner.close(true);
            Screenshot.showScreenshotUI();
        }],['Spaces','view-grid-symbolic',()=>this.jump('workspaces')]);
        this.pair(['Brightness','display-brightness-symbolic',()=>this.jump('display')],
            ['Calendar','x-office-calendar-symbolic',()=>this.jump('calendar')]);
        this.pair(['Weather','weather-few-clouds-symbolic',()=>this.jump('weather')],
            ['System tray','view-grid-symbolic',()=>this.jump('tray')]);
        this.action('Luma settings','preferences-system-symbolic',()=>this.preferences());
        this.section('CONNECTIONS & POWER');
        this.pair(['Wi-Fi','network-wireless-symbolic',()=>this.openFlow('wifi')],
            ['Bluetooth','bluetooth-active-symbolic',()=>this.openFlow('bluetooth')]);
        this.pair(['Sound','audio-volume-high-symbolic',()=>this.jump('sound')],
            ['Microphone','audio-input-microphone-symbolic',()=>this.jump('sound')]);
        this.action('Battery and power menu','system-shutdown-symbolic',()=>this.openFlow('power'));
        this.refreshReadings();
    }

    sound() {
        const mixer = this.owner.mixer;
        const outputs = soundOutputs(mixer,this.owner.settings);
        const current = outputs.find(output=>output.active);
        const max = mixer.get_vol_max_norm();
        const sink = mixer.get_default_sink();
        const source = mixer.get_default_source();
        const streams = [[sink, 'Output', 'audio-volume-high-symbolic','audio-volume-muted-symbolic'],
            [source, 'Microphone', 'audio-input-microphone-symbolic','microphone-disabled-symbolic']];
        for (const [stream,name,on,off] of streams) {
            this.section(name.toUpperCase());
            if (!stream || !max) {
                this.content.add_child(label('No device available','lu-caption'));
                continue;
            }
            this.content.add_child(text((stream===sink && current?.name) || stream.get_description() || name,'lu-caption'));
            const glyph = icon(on);
            const toggle = button('Mute or unmute '+name,glyph,
                ()=>stream.change_is_muted(!stream.is_muted),'lu-side');
            const slider = new Slider(Math.min(1,stream.volume/max));
            slider.accessible_name = name;
            slider.x_expand = true;
            slider.y_align = center;
            const value = label('','lu-value');
            value.width = 48*this.scale;
            let syncing = false;
            const sync = () => {
                syncing = true;
                slider.value = Math.min(1,stream.volume/max);
                glyph.icon_name = stream.is_muted ? off : on;
                value.text = stream.is_muted ? 'Muted' : Math.round(stream.volume*100/max)+'%';
                syncing = false;
            };
            connect(stream,'notify::volume',sync,this.cleanup);
            connect(stream,'notify::is-muted',sync,this.cleanup);
            slider.connect('notify::value',()=>{
                if (syncing || this.dead) return;
                stream.volume = Math.round(max*slider.value);
                stream.push_volume();
                if (stream.is_muted && stream.volume>0) stream.change_is_muted(false);
                sync();
            });
            sync();
            this.content.add_child(row(toggle,slider,value));
        }
        if (outputs.length>1) {
            this.section('AUDIO OUTPUT');
            const list = this.scroll(180);
            for (const output of outputs)
                this.action(output.name,output.headphones?'audio-headphones-symbolic':'audio-card-symbolic',
                    output.select,output.active?'object-select-symbolic':null,list);
        }
        this.action('Sound settings','preferences-system-symbolic',()=>this.settingsApp('sound'));
        for (const sig of ['default-source-changed','default-sink-changed','active-output-update','output-added','output-removed'])
            connect(mixer,sig,()=>{
                if (this.audioTimer) return;
                this.audioTimer = after(90,()=>{
                    this.audioTimer = 0;
                    if (this.dead) return;
                    this.owner.close(true);
                    this.owner.open(this.bar,'sound',this.anchor);
                });
            },this.cleanup);
        this.cleanup.push(()=>cancel(this.audioTimer));
    }

    settingsApp(panel) {
        this.owner.close();
        launch(['gnome-control-center',panel]);
    }

    stats() {
        this.tabs={};
        const strip=row();
        for (const [key,name] of Object.entries(metricTitles)) {
            const amount = label('—','lu-metric-tab-value');
            this.nodes[key]=amount;
            const tab=button(name,row(chip(key),label(metricName[key],'lu-metric-tab-label'),amount),
                ()=>this.selectMetric(key),'lu-metric-tab');
            tab.x_expand=true;
            this.tabs[key]=tab;
            strip.add_child(tab);
        }
        this.content.add_child(strip);
        this.metricBody=box('lu-stack',true);
        this.content.add_child(this.metricBody);
        this.selectMetric(this.tabs[this.detail] ? this.detail : 'cpu');
    }

    selectMetric(key) {
        if (this.metric===key) return;
        this.title.text=metricTitles[key];
        if (this.metric) this.tabs[this.metric].checked=false;
        this.metric=key;
        this.tabs[key].checked=true;
        this.metricBody.destroy_all_children();
        this.updateMetric=this[key+'View']();
        this.updateProcesses=key==='gpu' ? null : this.processView(key);
        if (!this.dead) this.owner.monitoring();
        this.refreshReadings();
        if (this.metricBody.mapped) {
            this.metricBody.remove_transition('opacity');
            this.metricBody.opacity=165;
            animate(this.metricBody,125,{opacity:255});
        }
    }

    cpuView() {
        const card=box('lu-metric-card',true);
        const summary=box('lu-stat-body',true);
        const usage=label('—','lu-metric-reading');
        summary.add_child(label('Overall usage','lu-legend'));
        summary.add_child(usage);
        card.add_child(summary);
        const recent=box('lu-stat-body',true);
        const graph=plot(this.feed,'cpu',true);
        recent.add_child(label('Recent CPU activity','lu-legend'));
        recent.add_child(graph);
        card.add_child(recent);
        const coreLabel=text('Logical CPU load','lu-metric-heading');
        const coreCaption=label('Measuring…','lu-legend');
        const cores=coreActivity(this.feed);
        card.add_child(row(coreLabel,coreCaption));
        card.add_child(cores);
        this.metricBody.add_child(card);
        return changed=>{
            if (!changed || changed==='cpu') {
                usage.text=reading(this.feed,'cpu');
                graph.queue_repaint();
            }
            if (!changed || changed==='cores') {
                const data=this.feed.get('cores');
                const count=data?.length ?? 0;
                const group=coreGroupSize(count);
                coreLabel.text=count ? count+(count===1?' logical CPU':' logical CPUs') : 'Logical CPU load';
                coreCaption.text=count ? (group>1 ? 'Peak per group of '+group : 'Current load') :
                    data===null || this.feed.retries ? 'See Diagnostics' : 'Measuring…';
                cores.queue_repaint();
            }
        };
    }

    gpuView() {
        const card=box('lu-metric-card',true);
        const hardware=box('lu-stat-body',true,flex);
        const name=label('NVIDIA graphics','lu-metric-device');
        const state=label('Measuring utilization…','lu-legend');
        hardware.add_child(name);
        hardware.add_child(state);
        const dial=new St.Widget({layout_manager:new Clutter.BinLayout(),y_align:center});
        const gauge=ring(this.feed,'gpu',64);
        const usage=label('—','lu-metric-dial',{x_align:center});
        dial.add_child(gauge);
        dial.add_child(usage);
        card.add_child(row(hardware,dial));
        const graph=plot(this.feed,'gpu',true);
        const activity=label('Recent GPU activity','lu-legend');
        card.add_child(activity);
        card.add_child(graph);
        this.metricBody.add_child(card);
        const memory=box('lu-metric-card',true);
        const vramUsed=label('','lu-value');
        const detail=()=>this.feed.readings.get('gpu')?.metrics;
        const meter=capacityBar(chartTones.gpu,()=>detail()?.used/detail()?.total);
        memory.add_child(row(text('Video memory','lu-metric-heading'),vramUsed));
        memory.add_child(meter);
        this.metricBody.add_child(memory);
        return ()=>{
            const value=this.feed.get('gpu');
            const info=detail();
            name.text=info?.device || 'Graphics processor';
            usage.text=reading(this.feed,'gpu');
            state.text=info?.estimate ? (value===null ? 'Sampling Intel engines…' : 'Busiest engine · visible clients') :
                value===null || this.feed.retries ? 'Unavailable · See Diagnostics' :
                value===undefined ? 'Measuring utilization…' : 'GPU utilization';
            dial.visible=activity.visible=graph.visible=value!==null;
            if (graph.visible) {
                graph.queue_repaint();
                gauge.queue_repaint();
            }
            memory.visible=Number.isFinite(info?.used) && info?.total>0;
            if (memory.visible) {
                vramUsed.text=memorySize(info.used)+' / '+memorySize(info.total);
                meter.queue_repaint();
            }
        };
    }

    ramView() {
        const card=box('lu-metric-card',true);
        const used=label('—','lu-metric-reading');
        const available=label('—','lu-metric-available');
        const left=box('lu-stat-body',true,flex);
        const right=box('lu-stat-body',true,{x_align:Clutter.ActorAlign.END});
        left.add_child(label('In use','lu-legend'));
        left.add_child(used);
        right.add_child(label('Available','lu-legend',{x_align:Clutter.ActorAlign.END}));
        available.x_align=Clutter.ActorAlign.END;
        right.add_child(available);
        card.add_child(row(left,right));
        const detail=()=>this.feed.readings.get('ram')?.metrics;
        const meter=capacityBar(chartTones.ram,()=>{
            const info=detail();
            return (info?.total-info?.available)/info?.total;
        });
        card.add_child(meter);
        const total=text('—','lu-legend');
        const ratio=label('—','lu-legend');
        card.add_child(row(total,ratio));
        this.metricBody.add_child(card);
        return ()=>{
            const info=detail();
            const value=this.feed.get('ram');
            used.text=memorySize(info?.total-info?.available);
            available.text=memorySize(info?.available);
            total.text=Number.isFinite(info?.total) ? memorySize(info.total)+' total' :
                value===null || this.feed.retries ? 'Unavailable · See Diagnostics' : 'Measuring capacity…';
            ratio.text=Number.isFinite(value) ? value+'% in use' : '';
            meter.queue_repaint();
        };
    }

    processIcons() {
        const appIcons=new Map();
        for (const app of Shell.AppSystem.get_default().get_installed()) {
            const appIcon=app.get_icon();
            if (!appIcon) continue;
            const executable=app.get_executable();
            const id=app.get_id();
            for (const alias of [executable && GLib.path_get_basename(executable),app.get_name(),
                id?.replace(/\.desktop$/,''),processAliases.get(id)]) {
                if (!alias) continue;
                const key=alias.toLowerCase();
                const previous=appIcons.get(key);
                if (previous===undefined) appIcons.set(key,appIcon);
                else if (previous && !previous.equal(appIcon)) appIcons.set(key,null);
            }
        }
        return appIcons;
    }

    processView(metric) {
        const cpu=metric==='cpu';
        const card=box('lu-metric-card lu-process-card',true);
        const unit=cpu ? '% of one logical CPU' : 'Combined RSS';
        card.add_child(row(text(cpu?'Top CPU processes':'Top memory processes','lu-metric-heading'),
            label(unit,'lu-legend')));
        const fallback=Gio.ThemedIcon.new('application-x-executable-symbolic');
        const items=[];
        for (let i=0;i<4;i++) {
            const appIcon=new St.Icon({gicon:fallback,icon_size:18,y_align:center});
            const name=text('','lu-process');
            name.clutter_text.single_line_mode = true;
            const value=label('','lu-value',{x_align:Clutter.ActorAlign.END});
            const amount=new St.Bin({width:68*this.scale,child:value,y_align:center});
            const line=row(appIcon,name,amount);
            const item={line,appIcon,name,value,ratio:0};
            item.meter=capacityBar(chartTones[metric],()=>item.ratio,{width:56,height:5,expand:false});
            line.add_child(item.meter);
            card.add_child(line);
            items.push(item);
        }
        const hint=label('Measuring process activity…','lu-legend');
        card.add_child(hint);
        this.metricBody.add_child(card);
        return ()=>{
            const top=this.feed.get('top-'+metric);
            hint.visible=!top?.length;
            if (hint.visible) hint.text=top===undefined ? 'Measuring process activity…' :
                top===null ? 'Process readings unavailable' : cpu ? 'No measurable CPU activity' : 'No memory readings';
            const peak = top?.[0]?.[1] || 0;
            items.forEach((item,i)=>{
                const {line,appIcon,name,value,meter} = item;
                const entry=top?.[i];
                line.visible=!!entry;
                if (!entry) return;
                if (name.text!==entry[0]) {
                    // Do not enumerate installed applications on a hover.
                    this.appIcons ??= this.processIcons();
                    appIcon.gicon=this.appIcons.get(entry[0].toLowerCase()) ?? fallback;
                    name.text=entry[0];
                }
                const amount=cpu ? entry[1]+'%' : memorySize(entry[1]*2**20);
                if (value.text!==amount) value.text=amount;
                const ratio = peak > 0 ? entry[1]/peak : 0;
                if (item.ratio!==ratio) {
                    item.ratio=ratio;
                    meter.queue_repaint();
                }
            });
        };
    }

    refreshReadings(changed=null) {
        if (this.metric && (!changed || changed===this.metric || this.metric==='cpu' && changed==='cores'))
            this.updateMetric(changed);
        if (!this.dead && this.updateProcesses && (!changed || changed==='top-'+this.metric)) this.updateProcesses();
        for (const key of ['cpu','gpu','ram',...quotaKeys,'disk']) {
            if (changed && changed!==key || !this.nodes[key]) continue;
            const next=reading(this.feed,key);
            if (this.nodes[key].text!==next) this.nodes[key].text=next;
        }
        if (!this.ips || changed && changed!=='ip') return;
        const ips=this.feed.get('ip');
        const digest=JSON.stringify(ips);
        if (this.lastIP===digest) return;
        this.lastIP=digest;
        this.ips.destroy_all_children();
        if (!ips?.length) this.ips.add_child(label(ips===undefined?'Finding local addresses…':'No local IPv4 address','lu-caption'));
        for (const [nic,ip] of (ips ?? []).slice(0,3)) {
            this.ips.add_child(row(text(nic+' IPv4','lu-caption'),label(ip,'lu-value')));
        }
    }

    display() {
        this.action('Display brightness','display-brightness-symbolic',()=>this.openFlow('displays'));
        this.section('EXTERNAL DISPLAYS');
        const list = this.feed.get('displays');
        if (!list?.length) this.content.add_child(label(list === undefined ? 'Checking DDC/CI support…':'No supported controls available','lu-caption'));
        for (const [connector,level] of list ?? []) {
            const change = pct => {
                this.feed.adjust(connector,pct);
                state.text = 'Updating…';
            };
            const state = text(connector+'   '+level+'%');
            this.content.add_child(row(state,
                button('Dim '+connector,icon('list-remove-symbolic'),()=>change(level-5)),
                button('Brighten '+connector,icon('list-add-symbolic'),()=>change(level+5))));
        }
        this.action('Display settings','video-display-symbolic',()=>this.settingsApp('display'));
    }

    usage() {
        this.providers = {};
        for (const key of quotaKeys) {
            const section = box('lu-ai-section',true);
            const heading = row(this.owner.serviceIcons.create(key,30),label(metricName[key],'lu-ai-name'));
            const badge = label('','lu-ai-badge');
            heading.add_child(badge);
            const url = key === 'claude' ? 'https://claude.ai/settings/usage' : 'https://chatgpt.com/codex/settings/usage';
            const link = button('Open '+metricName[key]+' usage',heading,()=>{
                this.owner.close();
                Gio.AppInfo.launch_default_for_uri(url,null);
            },'lu-ai-link');
            link.x_align = Clutter.ActorAlign.START;
            section.add_child(link);
            const details = box('lu-stack',true);
            section.add_child(details);
            this.content.add_child(section);
            this.providers[key] = {badge,details};
            this.refreshQuota(key);
        }
    }

    refreshQuota(key) {
        const provider = this.providers[key];
        const {badge,details} = provider;
        const data = this.feed.readings.get(key);
        const rows = quotaWindows(data?.value);
        const now = Math.floor(Date.now()/1000);
        const signature = JSON.stringify([rows,Math.floor(now/60),this.owner.clock24,!!data,data?.metrics?.connected,!!this.feed.retries]);
        if (provider.signature === signature) return;
        provider.signature = signature;
        details.destroy_all_children();
        badge.text = rows.find(r=>r.badge)?.badge ?? '';
        badge.visible = !!badge.text;
        if (!rows.length) {
            if (data && key === 'claude') {
                const state = data.metrics?.connected ? 'Waiting for Claude Code usage' : 'Connect Claude Code in Widgets';
                this.action(state,'preferences-system-symbolic',
                    ()=>this.preferences(),go,details);
            } else if (data || this.feed.retries) {
                this.action('Check Luma settings → Diagnostics','dialog-information-symbolic',
                    ()=>this.preferences(),go,details);
            } else details.add_child(label('Checking usage…','lu-caption'));
            return;
        }
        const left = Math.max(0,100-rows[0].used);
        const dial = new St.Widget({layout_manager:new Clutter.BinLayout(),y_align:center});
        dial.add_child(quotaRings(rows));
        const balance = box('',true,{x_align:center,y_align:center});
        balance.add_child(label(String(left),'lu-ai-left',{x_align:center}));
        balance.add_child(label('LEFT','lu-ai-unit',{x_align:center}));
        dial.add_child(balance);
        const lines = box('lu-ai-lines',true,{...flex,y_align:center});
        const line = (title,amount,hint,color,muted=false) => {
            const dot = new St.Widget({style_class:'lu-quota-mark',y_align:center,style:'background-color: '+color+';'});
            const titleText = label(title+'   '+amount+'%',muted?'lu-ai-muted':'lu-ai-limit');
            const spacer = new St.Widget({x_expand:true});
            const note = label(hint,'lu-ai-note');
            note.clutter_text.single_line_mode=true;
            lines.add_child(row(dot,titleText,spacer,note));
        };
        const format = this.owner.clock24 ? '%a %H:%M' : '%a %-l:%M %p';
        rows.forEach(({minutes,reset,label: name,used},index)=>{
            const period = name ?? (minutes===10080 ? 'Weekly' : minutes===300 ?
                (key==='claude'?'Session':'5-hour') : minutes ? minutes+' min' : 'Current');
            let hint = '';
            if (reset && reset<=now) hint = 'refreshing';
            else if (reset && minutes===300) {
                const remaining = Math.ceil((reset-now)/60);
                hint = 'resets in '+(remaining>=60 ? Math.floor(remaining/60)+'h ' : '')+remaining%60+'m';
            } else if (reset) {
                const at = GLib.DateTime.new_from_unix_local(reset);
                if (at) hint = 'resets '+clock(at,format);
            }
            line(period,used,hint,quotaTones[index] ?? '#868990');
        });
        const days = (rows[0].reset-now)/86400;
        const budget = days>=1 && rows[0].minutes===10080 ? 'about '+Math.round(left/days)+'% a day' : '';
        line('Left',left,budget,'#47484c',true);
        details.add_child(row(dial,lines));
        if (data.time && now - data.time > 900)
            details.add_child(label('Updated '+clock(GLib.DateTime.new_from_unix_local(data.time),format),'lu-ai-note'));
    }

    whatsapp() {
        const sources = Main.messageTray.getSources();
        for (const [key,title] of [['personal','Personal'],['business','Business']]) {
            const source = sources.find(s => s.title?.toLowerCase() === 'whatsapp '+key);
            this.action(title + (source?.unseenCount ? '   ·   '+source.unseenCount : ''),
                key === 'business' ? 'folder-publicshare-symbolic':'avatar-default-symbolic',
                ()=>this.owner.openWhatsApp(key));
        }
        this.content.add_child(label('Badges depend on the notification source.','lu-caption'));
    }

    history() {
        const h = this.owner.history;
        if (!h) { this.content.add_child(label('History is disabled')); return; }
        this.pair([h.paused?'Resume':'Pause',h.paused?'media-playback-start-symbolic':'media-playback-pause-symbolic',
            ()=>{h.paused=!h.paused;this.update('history');}],['Clear recent','edit-clear-all-symbolic',()=>h.clear()]);
        const list = this.scroll(430);
        if (!h.entries.length) list.add_child(label('Copy text or an image to begin.','lu-caption'));
        for (const item of h.entries) {
            const copy = button('Copy '+item.summary,row(icon(item.text?'text-x-generic-symbolic':'image-x-generic-symbolic'),
                text(item.summary)),()=>{h.select(item);this.owner.close();});
            copy.x_expand = true;
            const pin = button(item.file?'Unpin':'Pin',icon(item.file?'starred-symbolic':'non-starred-symbolic'),
                ()=>h.pin(item),'lu-side'+(item.file?' selected':''));
            list.add_child(row(copy,pin));
        }
        this.content.add_child(label('Only starred items survive sign-out.','lu-caption'));
    }

    workspaces() {
        const wm = global.workspace_manager;
        const list = this.scroll(440);
        for (let index=0;index<wm.n_workspaces;index++) {
            const space = wm.get_workspace_by_index(index);
            const count = space.list_windows().filter(w=>!w.skip_taskbar).length;
            const b = this.action('Workspace '+(index+1)+'   ·   '+count+(count===1?' window':' windows'),
                'view-grid-symbolic',()=>{this.owner.close();space.activate(global.get_current_time());},go,list);
            if (index === wm.get_active_workspace_index()) b.add_style_class_name('selected');
        }
        this.action('Overview','view-reveal-symbolic',()=>{this.owner.close(true);Main.overview.show();});
    }

    apps() {
        const list = this.scroll(500);
        for (const group of this.bar.groups) {
            const item = row(group.app.create_icon_texture(24), text(group.app.get_name()),
                label(group.windows.length ? String(group.windows.length):'','lu-value'));
            list.add_child(button(group.app.get_name(),item,()=>this.owner.activate(group.app,this.bar.m.index)));
        }
    }

    preview() {
        const {app,windows} = this.detail;
        this.title.text = app.get_name();
        const list = this.scroll(420);
        for (const win of windows) {
            const title = win.get_title() ?? app.get_name();
            const contents = row(preview(win,app,116,70,this.scale),text(title));
            const focus = button(title,contents,()=>{this.owner.close();Main.activateWindow(win);});
            focus.x_expand = true;
            list.add_child(row(focus,button('Close window',icon('window-close-symbolic'),()=>{
                this.owner.close(true);
                win.delete(global.get_current_time());
            },'lu-side')));
        }
        if (app.can_open_new_window()) this.action('New window here','window-new-symbolic',
            ()=>this.owner.activate(app,this.bar.m.index,true));
        const fav = this.owner.favorites;
        const pinned = fav.isFavorite(app.get_id());
        if (!app.is_window_backed()) this.action(pinned?'Unpin from all displays':'Pin to all displays','starred-symbolic',()=>{
            this.owner.close(true);
            if (pinned) fav.removeFavorite(app.get_id());
            else fav.addFavorite(app.get_id());
        });
    }

    launcher() {
        this.entry = new St.Entry({style_class:'lu-entry',hint_text:'Search applications…',can_focus:true,track_hover:true});
        this.content.add_child(this.entry);
        this.list = box('lu-stack',true);
        this.content.add_child(this.list);
        this.count = label('','lu-caption');
        this.content.add_child(this.count);
        const system = Shell.AppSystem.get_default();
        const favorites = this.owner.favorites.getFavorites();
        const appList = system.get_installed().filter(i=>i.should_show()).map(i=>system.lookup_app(i.get_id()))
            .filter(Boolean).sort((a,b)=>a.get_name().localeCompare(b.get_name()));
        this.all = [...new Set([...favorites,...appList])];
        const filter = () => {
            this.active = 0;
            this.results = search(this.all,this.entry.get_text(),app=>app.get_name()+' '+app.get_id());
            this.drawApps();
        };
        this.entry.clutter_text.connect('text-changed',filter);
        filter();
    }

    drawApps() {
        this.list.destroy_all_children();
        const n = Math.min(8,Math.max(3,Math.floor((this.bar.m.height/this.scale-250)/52)));
        const start = Math.floor(this.active/n)*n;
        this.results.slice(start,start+n).forEach((app,i)=>{
            const item = row(app.create_icon_texture(28), text(app.get_name()));
            if (this.owner.favorites.isFavorite(app.get_id())) item.add_child(icon('starred-symbolic',13));
            this.list.add_child(button(app.get_name(),item,()=>this.owner.activate(app,this.bar.m.index),
                'lu-choice'+(start+i===this.active?' selected':'')));
        });
        this.count.text = this.results.length ? (this.active+1)+' / '+this.results.length+'     ↑ ↓   Select      Enter   Open' : 'No applications found';
    }

    switcher() {
        this.switchWidth = this.actor.width;
        const room = this.switchWidth / this.scale;
        const available = room - 2*switchPadding;
        this.switchColumns = Math.max(1,Math.min(5,Math.floor((available+switchGap)/180)));
        this.switchTileWidth = Math.floor((available-(this.switchColumns-1)*switchGap)/this.switchColumns);
        this.list = row();
        this.list.style = 'spacing: '+switchGap+'px;';
        this.list.x_align = center;
        this.selection = new St.Widget({style_class:'lu-switch-selection',visible:false});
        const highlight = new St.Widget({
            layout_manager:new Clutter.FixedLayout(),
            x_expand:true,y_expand:true,x_align:Clutter.ActorAlign.FILL,y_align:Clutter.ActorAlign.FILL,
        });
        highlight.add_child(this.selection);
        const stack = new St.Widget({layout_manager:new Clutter.BinLayout()});
        stack.add_child(highlight);
        stack.add_child(this.list);
        this.content.add_child(stack);
        this.switchQuery = text('','lu-switch-query');
        this.switchQuery.clutter_text.single_line_mode = true;
        this.count = label('','lu-legend');
        const footer = row(icon('system-search-symbolic',15),this.switchQuery,this.count);
        if (room >= 470) footer.add_child(label('Tab  Next   ·   Del  Close   ·   Esc  Cancel','lu-legend'));
        this.content.add_child(footer);
        this.active = this.detail ? this.owner.windows.length-1 : Math.min(1,this.owner.windows.length-1);
        this.drawSwitch();
    }

    drawSwitch() {
        this.results = search(this.owner.windows,this.query,
            item => (item.win.get_title() ?? '')+' '+(item.app?.get_name() ?? ''));
        const n = this.results.length;
        this.active = Math.min(Math.max(this.active,0),Math.max(0,n-1));
        const start = Math.floor(this.active / this.switchColumns)*this.switchColumns;
        const shown = this.results.slice(start,start+this.switchColumns);
        const width = this.switchTileWidth;
        const rowWidth = 2*switchPadding + shown.length*width + Math.max(0,shown.length-1)*switchGap;
        this.actor.width = Math.min(this.switchWidth,Math.max(470,rowWidth)*this.scale);
        this.place();
        if (shown.length !== this.shown?.length || shown.some((it,i)=>it.win !== this.shown[i].win)) {
            this.selection.remove_all_transitions();
            this.selection.hide();
            this.selectedWindow = null;
            this.list.destroy_all_children();
            this.shown = shown;
            shown.forEach(({win,app},i)=>this.addSwitchTile(win,app,start+i,width));
        }
        if (n) this.placeSelection(this.list.get_child_at_index(this.active-start));
        this.switchQuery.text = this.query || 'Type to find a window';
        this.count.text = n ? (this.active+1)+' / '+n : 'No matches';
    }

    addSwitchTile(win,app,index,width) {
        const tile = new St.Widget({layout_manager:new Clutter.BinLayout(),width:width*this.scale});
        const group = box('lu-switch-stack',true);
        const innerWidth = width - 2*switchInset;
        const thumbnail = preview(win,app,innerWidth,Math.min(116,Math.round(innerWidth*.63)),this.scale,true);
        thumbnail.add_style_class_name('lu-switch-thumbnail');
        group.add_child(thumbnail);
        const name = app?.get_name() ?? 'Window';
        const title = win.get_title() || name;
        const meta = box('lu-switch-meta',true,flex);
        for (const [value,style] of [[title,'lu-switch-title'],
            [win.minimized ? name+' · Minimized' : name,'lu-switch-app']]) {
            const line = text(value,style);
            line.clutter_text.single_line_mode = true;
            meta.add_child(line);
        }
        const caption = row(app?.create_icon_texture(17) ?? icon('application-x-executable-symbolic',17),meta);
        caption.add_style_class_name('lu-switch-caption');
        group.add_child(caption);
        const pick = button(title,group,()=>{this.active=index;this.choose();},'lu-switch-card');
        pick.style = 'padding: '+switchInset+'px;';
        pick.x_expand = pick.y_expand = true;
        tile.add_child(pick);
        if (index<9) tile.add_child(label(String(index+1),'lu-switch-key',{
            x_expand:true,y_expand:true,x_align:Clutter.ActorAlign.START,y_align:Clutter.ActorAlign.START,
        }));
        const close = button('Close '+title,icon('window-close-symbolic',13),
            ()=>win.delete(global.get_current_time()),'lu-switch-close');
        close.x_expand = close.y_expand = true;
        close.x_align = Clutter.ActorAlign.END;
        close.y_align = Clutter.ActorAlign.START;
        tile.add_child(close);
        this.list.add_child(tile);
        tile.connect('notify::allocation',()=>{
            if (index===this.active) this.placeSelection(tile);
        });
    }

    placeSelection(tile) {
        if (this.dead || !tile.has_allocation()) return;
        const mark = this.selection;
        const layer = mark.get_parent();
        const x = this.list.x + tile.x - layer.x;
        mark.translation_y = this.list.y + tile.y - layer.y;
        mark.set_size(tile.width,tile.height);
        if (this.selectedWindow !== tile) {
            if (mark.visible) animate(mark,150,{translation_x:x});
            else mark.translation_x = x;
            this.selectedWindow = tile;
        } else if (!mark.get_transition('translation-x')) {
            mark.translation_x = x;
        }
        mark.show();
    }

    windowsChanged() {
        if (this.kind === 'preview' && this.detail.windows.some(w=>!this.owner.windows.some(item=>item.win===w)))
            this.owner.close();
        if (this.kind !== 'switcher') return;
        const before = this.results[this.active]?.win;
        if (before && !this.query) {
            const found = this.owner.windows.findIndex(item=>item.win===before);
            if (found >= 0) this.active = found;
        }
        this.drawSwitch();
    }

    update(key) {
        if (this.dead) return;
        if (key==='weather') {
            if (this.kind==='home') renderWeather(this,this.sky,false);
            if (this.kind==='weather') this.weather();
        }
        if (key==='notifications') this.refreshNotices();
        if (key==='tray' && this.kind==='tray') this.tray();
        if (key==='clock') {
            this.agenda?.checkDate();
            if (this.lastClock24 !== this.owner.clock24) {
                this.lastClock24 = this.owner.clock24;
                this.agenda?.refresh();
                if (this.kind === 'weather') this.weather();
                if (this.kind === 'home') renderWeather(this,this.sky,false);
            }
        }
        if (['more','stats'].includes(this.kind)) this.refreshReadings(key);
        if (this.kind==='home' && ['clock','art','palette'].includes(key)) {
            this.refreshHome();
        } else if (key==='palette') {
            this.restyle();
        }
        if (this.providers) {
            if (this.providers[key]) this.refreshQuota(key);
            else if (!key || key==='clock') for (const provider of quotaKeys) this.refreshQuota(provider);
        }
        if (key === 'history' && this.kind === 'history' || key === 'displays' && this.kind === 'display' ||
            key === 'notifications' && this.kind === 'whatsapp') {
            this.content.destroy_all_children();
            this[this.kind]();
        }
    }

    destroy(instant) {
        if (this.dead) return;
        this.dead = true;
        this.revealRows(1);
        this.controls?.suspend();
        this.artworkBackdrop?.stop();
        this.timer=cancel(this.timer);
        this.progressTimer=cancel(this.progressTimer);
        this.trackId=null;
        dispose(this.cleanup);
        const grab = this.grab ?? this.dismissGrab;
        this.grab = null;
        this.dismissGrab = null;
        if (grab) Main.popModal(grab);
        else if (global.stage.key_focus && this.actor.contains(global.stage.key_focus))
            global.stage.set_key_focus(null);
        if (instant || !St.Settings.get().enable_animations) this.finish();
        else {
            this.owner.retired.add(this);
            this.actor.reactive = false;
            if (this.motion) this.motion.close(() => this.finish());
            else animate(this.actor, 190, {opacity:0, translation_y:(this.bar.bottom?8:-8)*this.scale, scale_y:.9,
                scale_x:.98,onComplete:()=>this.finish()});
        }
    }

    finish(drop=false) {
        if (!this.actor) return;
        this.layoutTimer = cancel(this.layoutTimer);
        this.owner.retired.delete(this);
        const actor = this.actor;
        actor.remove_all_transitions();
        const cache = !drop && this.owner.live && this.built && !Main.sessionMode.isLocked &&
            (this.kind==='home' || (this.sidePill && (['stats','weather','usage'].includes(this.kind) ||
                (this.kind==='flow' && this.controls.page==='main'))));
        this.motion?.hide(!cache);
        if (cache) {
            actor.hide();
            this.owner.cacheWidget(this);
            return;
        }
        this.controls?.destroy();
        this.actor = null;
        // An instant dismissal in the opening frame can still have an allocation
        // queued. Let that frame finish with an invisible, unresponsive actor.
        if (!actor.has_allocation() && this.owner.live) {
            actor.opacity = 0;
            actor.reactive = false;
            actor.hide();
            after(70,()=>actor.destroy());
        } else actor.destroy();
    }
}
