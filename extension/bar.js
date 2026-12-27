import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';
import UPower from 'gi://UPowerGlib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {batteryReading,chip,quotaIcon,cover,glass,plot,usageRings,whatsappIcon} from './design.js';
import {appList, capacity, memorySize, overlap, quotaKeys, quotaWindows} from './model.js';
import {after, animate, box, button, cancel, center, icon, label, row} from './support.js';
import {weatherSymbol} from './day.js';

export const metricName = {cpu:'CPU', ram:'RAM', gpu:'GPU', codex:'Codex', claude:'Claude'};
export const barInset = 9;
const pillGap = 7;
const centerReserve = 194;
const playbackTransition = 'luma-playback-level';
const playbackMotion = [
    {duration: 465, low: .36, high: .94},
    {duration: 610, low: .28, high: .97},
    {duration: 510, low: .34, high: .92},
    {duration: 685, low: .30, high: .93},
];
export function reading(feed, key) {
    const v = feed.get(key);
    const n = quotaKeys.includes(key) ? quotaWindows(v)[0]?.used : v;
    return Number.isFinite(n) ? n + '%' : '—';
}

export class Bar {
    constructor(owner, monitor) {
        this.owner = owner;
        this.m = monitor;
        this.scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const {width, x, y} = monitor;
        const scale = this.scale;
        this.bottom = owner.settings.get_boolean('bottom-bar');
        this.ratio = owner.settings.get_int('pill-width') / 100;
        this.readingPadding = Math.round(12*this.ratio/.98);
        this.h = owner.settings.get_int('pill-height') * scale;
        const offset = barInset * scale;
        const rootY = this.bottom ? y + monitor.height - this.h - offset : y;
        this.y = this.bottom ? rootY : y + offset;
        const {metrics: available, slots, compact} = capacity(width, scale, this.ratio);
        const metrics = available.filter(key=>owner.settings.get_boolean('show-'+key));
        Object.assign(this, {metrics, slots, compact});
        this.appSize = Math.min(Math.round(24*this.ratio), this.h/scale - 10);
        this.padding = Math.round((34*this.ratio-this.appSize)/2);
        const split = width/scale >= 1880;
        // Leave space for the approved RAM and CPU sizes beside the pinned apps.
        // Extra icons use the same overflow menu as on compact displays.
        const meterSpace = split ? (metrics.includes('ram') ? 176+pillGap : 0) +
            (metrics.includes('cpu') ? 116+pillGap : 0) : 0;
        const appRoom = width/scale/2 - 300 - meterSpace;
        this.slots = Math.min(slots,Math.max(1,Math.floor(appRoom/(this.appSize+2*this.padding))));
        this.shown = true;
        this.root = new St.Widget({style_class: 'lu-bar', reactive: false, track_hover: true,
            x, y:rootY, width, height: this.h + offset});
        this.edge = new St.Widget({x, y:this.bottom ? y+monitor.height-2*scale : y,
            width, height:2*scale, reactive:false});
        Main.layoutManager.addChrome(this.edge, {affectsStruts: false});
        Main.layoutManager.addChrome(this.root, {affectsStruts: false});
        // Disabling a reactive edge under a stationary pointer can leave its
        // St hover property set. Use crossing events and the fixed monitor bounds.
        this.edge.connect('enter-event', () => {
            this.edgeTimer = cancel(this.edgeTimer);
            this.edgeTimer = after(owner.settings.get_int('reveal-delay'), () => {
                this.edgeTimer = 0;
                if (this.dead || this.shown || Main.overview.visible || Main.sessionMode.isLocked) return;
                if (!this.inStrip(...global.get_pointer())) return;
                this.keepOpen();
                this.show(true);
            });
            return Clutter.EVENT_PROPAGATE;
        });
        this.edge.connect('leave-event', () => {
            if (!this.inStrip(...global.get_pointer())) this.edgeTimer = cancel(this.edgeTimer);
            return Clutter.EVENT_PROPAGATE;
        });
        this.left = box('lu-rail');
        this.right = box('lu-rail');
        for (const side of [this.left, this.right]) {
            side.y = this.y-rootY;
            side.height = this.h;
            this.root.add_child(side);
            side.connect('notify::width', () => this.align());
        }
        this.left.x = 24 * scale;
        const actions = this.island(this.left);
        this.launcher = this.small(actions, 'Search applications', 'system-search-symbolic',
            () => owner.open(this, 'launcher', this.launcher));
        this.spaceLabel = label('1');
        this.workspaces = button('Workspaces', row(icon('view-grid-symbolic'), this.spaceLabel),
            b => owner.open(this, 'workspaces', b), 'lu-mini');
        this.workspaces.connect('scroll-event', (_actor, event) => {
            const dir = event.get_scroll_direction();
            if (dir === Clutter.ScrollDirection.UP || dir === Clutter.ScrollDirection.DOWN)
                owner.workspace(dir === Clutter.ScrollDirection.UP ? -1 : 1);
            return Clutter.EVENT_STOP;
        });
        if (!compact) actions.add_child(this.workspaces);
        this.apps = this.island(this.left);
        this.timeLabel = label('');
        this.musicIcon = cover(Math.min(28, this.h/scale-6),scale);
        this.musicIcon.hide();
        this.date = label('', 'lu-caption',{x_expand:true});
        this.date.clutter_text.single_line_mode = true;
        this.levels = box('lu-levels',false,{y_align:center});
        for (const height of [7,14,10,16]) {
            const mark = new St.Widget({width:2.5*scale,height:height*scale,y_align:center,style_class:'lu-level'});
            mark.set_pivot_point(.5,.5);
            this.levels.add_child(mark);
        }
        this.levels.hide();
        this.levels.connect('notify::mapped', () => this.updatePlaybackIndicator());
        this.alertIcon = whatsappIcon();
        this.whatsappImage = this.alertIcon.gicon;
        this.alertIcon.hide();
        this.clock = button('Clock, media and calendar', row(this.alertIcon,this.musicIcon,this.date,this.levels,this.timeLabel),
            b => {
                if (this.preview) owner.activateNotice(this.preview);
                else if (this.alert) owner.openWhatsApp(this.alert);
                else owner.open(this,'home',b);
            }, 'lu-clock');
        this.clock.y = this.y-rootY;
        if (this.ratio < .98) this.clock.add_style_class_name('narrow');
        this.clock.height = this.h;
        this.clock.clip_to_allocation = true;
        this.clock.set_pivot_point(.5, 0);
        this.clock.connect('notify::width', () => this.align());
        this.root.add_child(this.clock);
        this.hover(this.clock, 'home');
        this.values = {};
        this.charts = {};
        this.stats = {};
        if (owner.settings.get_boolean('show-weather') && owner.settings.get_string('weather-city').trim()) {
            this.weatherIcon = icon('weather-few-clouds-symbolic',16);
            this.temperature = label('—');
            this.gauge = new St.Bin({style_class:'lu-weather-gauge',y_align:center,visible:false});
            const status = row(this.weatherIcon,this.temperature,this.gauge);
            status.add_style_class_name('lu-weather-status');
            this.weather = button('Weather',status,b=>owner.open(this,'weather',b),'lu-stat');
            this.right.add_child(this.weather);
        }
        const providers = metrics.filter(k=>quotaKeys.includes(k));
        for (const key of ['ram','cpu','gpu']) {
            if (!metrics.includes(key)) continue;
            const v = label('—', 'lu-read');
            this.values[key] = v;
            const name = metricName[key];
            const chart = plot(owner.feed,key);
            chart.width = 31*scale;
            this.charts[key] = chart;
            const symbol = chip(key);
            symbol.set_size(16*scale,16*scale);
            const contents = row(symbol,v);
            if (key === 'ram') {
                this.ramGB = label('','lu-gb');
                contents.add_child(this.ramGB);
            }
            contents.add_child(chart);
            contents.style = 'padding: 0 '+this.readingPadding+'px;';
            const node = button(name+' usage',contents,
                b => owner.open(this,'stats',b,key),'lu-stat lu-reading');
            node.height=this.h;
            this.stats[key]=node;
            const side = split && key !== 'gpu' ? this.left : this.right;
            side.add_child(node);
        }
        if (providers.length) this.buildUsage(providers);
        const tools = this.island(this.right);
        this.tray = this.small(tools,'System tray','pan-up-symbolic',b=>owner.open(this,'tray',b));
        this.tray.child.icon_name = this.bottom ? 'pan-up-symbolic' : 'pan-down-symbolic';
        this.tray.visible = false;
        if (!compact) {
            this.small(tools, 'Clipboard history', 'edit-paste-symbolic', b => owner.open(this, 'history', b));
            tools.add_child(button('WhatsApp',whatsappIcon(),b=>owner.open(this,'whatsapp',b),'lu-mini'));
        }
        this.ncount = label('', 'lu-badge');
        this.notices = button('Notifications', row(icon('preferences-system-notifications-symbolic'),
            this.ncount), b => owner.open(this,'alerts',b), 'lu-mini');
        tools.add_child(this.notices);
        this.more = this.small(tools, 'More widgets', 'view-more-horizontal-symbolic', b => owner.open(this, 'more', b));
        this.volumeIcon = icon('audio-volume-high-symbolic');
        this.headphoneIcon = icon('audio-headphones-symbolic',18);
        this.headphoneIcon.hide();
        this.soundName = label('');
        this.soundName.clutter_text.single_line_mode = true;
        this.soundName.hide();
        this.sound = button('Sound output', row(this.headphoneIcon,this.soundName,this.volumeIcon),
            b=>owner.open(this,'sound',b),'lu-stat');
        this.sound.connect('scroll-event', (_b,event)=>owner.volumeScroll(event));
        this.right.add_child(this.sound);
        const quick = this.island(this.right);
        this.networkIcon = icon('network-wireless-signal-excellent-symbolic');
        this.batteryIcon = new St.Bin({y_align:center});
        this.quick = button('Flow quick controls',
            row(this.networkIcon, this.batteryIcon), b => owner.open(this, 'flow', b), 'lu-mini');
        this.quick.connect('scroll-event', (_b, event) => owner.volumeScroll(event));
        quick.add_child(this.quick);
        this.root.connect('enter-event', (_actor, event) => {
            if (this.shown && this.inStrip(...event.get_coords())) this.keepOpen();
            return Clutter.EVENT_PROPAGATE;
        });
        this.root.connect('leave-event', () => { this.leave(); return Clutter.EVENT_PROPAGATE; });
        this.updateTime();
        this.refresh();
        this.align();
    }

    updateBattery(system) {
        const device = system?._systemItem?.powerToggle?._proxy;
        const indicator = system?._indicator;
        if (device?.IsPresent && Number.isFinite(device.Percentage)) {
            const percent = Math.max(0,Math.min(100,Math.round(device.Percentage)));
            const charging = device.State === UPower.DeviceState.CHARGING;
            const plugged = this.owner.onBattery == null
                ? charging || device.State === UPower.DeviceState.PENDING_CHARGE
                : !this.owner.onBattery;
            if (this.batteryPercent === percent && this.batteryState === device.State &&
                this.batteryPlugged === plugged) return;
            this.batteryPercent = percent;
            this.batteryState = device.State;
            this.batteryPlugged = plugged;
            if (this.weather) {
                this.gauge.child?.destroy();
                this.gauge.child = batteryReading(percent,plugged);
                this.gauge.show();
            }
            this.placeBattery();
            return;
        }
        // Keep GNOME's own indicator for desktops and unavailable battery data.
        this.batteryPercent = null;
        this.gauge?.hide();
        if (this.weather) this.weather.accessible_name = 'Weather';
        this.quick.style = null;
        this.quick.accessible_name = 'Flow quick controls';
        if (!(this.batteryIcon.child instanceof St.Icon)) {
            this.batteryIcon.child?.destroy();
            this.batteryIcon.child = icon('battery-symbolic');
        }
        if (indicator?.gicon) this.batteryIcon.child.gicon = indicator.gicon;
        else this.batteryIcon.child.icon_name = indicator?.icon_name || 'battery-symbolic';
        this.batteryIcon.visible = !!(indicator?.visible && (indicator.gicon || indicator.icon_name));
    }

    placeBattery() {
        if (this.batteryPercent == null) return;
        const charging = this.batteryState === UPower.DeviceState.CHARGING;
        const state = this.batteryPlugged ? (charging ? ', charging' : ', plugged in') : '';
        const name = 'battery '+this.batteryPercent+'%'+state;
        if (this.weather?.visible) {
            this.weather.accessible_name = 'Weather and '+name;
            this.batteryIcon.hide();
            this.quick.style = null;
            this.quick.accessible_name = 'Flow quick controls';
        } else {
            // Keep the percentage available when weather is disabled or overflows.
            this.batteryIcon.child?.destroy();
            this.batteryIcon.child = batteryReading(this.batteryPercent,this.batteryPlugged);
            this.batteryIcon.show();
            this.quick.style = 'padding: 0 1px;';
            this.quick.accessible_name = 'Flow quick controls, '+name;
        }
    }

    buildUsage(providers) {
        const group = box('lu-ai-row');
        group.style = 'padding: 0 '+this.readingPadding+'px;';
        for (const key of providers) {
            const value = this.values[key] = label('—','lu-ai-value');
            const chart = this.charts[key] = usageRings(()=>quotaWindows(this.owner.feed.get(key)));
            const part = this.stats[key] = row(quotaIcon(key,18),chart,value);
            group.add_child(part);
        }
        this.ai = button('AI usage',group,b=>this.owner.open(this,'usage',b),'lu-stat lu-reading');
        this.ai.height = this.h;
        this.right.add_child(this.ai);
    }

    island(side) {
        const node = box('lu-island');
        side.add_child(node);
        return node;
    }

    small(parent, name, glyph, f) {
        const item = button(name, icon(glyph, 17), f, 'lu-mini');
        parent.add_child(item);
        return item;
    }

    hover(node, kind, group = null) {
        node.connect('notify::hover', () => {
            if (node.hover) {
                const setting = kind === 'home' ? 'hover-today' : 'hover-previews';
                if (!this.owner.settings.get_boolean(setting)) return;
                this.hoverTimer = cancel(this.hoverTimer);
                this.hoverTimer = after(kind === 'home' ? 170 : 320, () => {
                    this.hoverTimer = 0;
                    if (node.hover && this.owner.settings.get_boolean(setting) &&
                        !(kind === 'home' && (this.alert || this.owner.headset)) &&
                        !Main.overview.visible && !this.owner.pane && !this.owner.nativeMenu)
                        this.owner.open(this, kind, node, group, true);
                });
            } else this.owner.pane?.leaveTrigger(node);
        });
        node.connect('destroy', () => { this.hoverTimer = cancel(this.hoverTimer); });
    }

    align() {
        if (!this.clock || this.dead) return;
        this.right.x = this.m.width - this.right.width - 24 * this.scale;
        this.clock.x = Math.round((this.m.width - this.clock.width) / 2);
        this.spread(this.panelWidth);
        if (this.right.width && !this.fitTimer &&
            (this.right.width !== this.measuredWidth || this.left.width !== this.measuredLeft)) {
            this.fitTimer = after(16,()=>{
                this.fitTimer = 0;
                this.measuredWidth = this.right.width;
                this.measuredLeft = this.left.width;
                this.fitMeters();
            });
        }
    }

    fitMeters() {
        this.fitSide(this.left);
        const free = this.fitSide(this.right);
        // Show the device name only in space left after fitting the meters.
        const room = Math.floor(free - 7*this.scale);
        this.soundName.visible = this.owner.settings.get_boolean('show-device-name') &&
            !!this.soundName.text && room >= 80*this.scale;
        if (this.soundName.visible) this.soundName.width = Math.min(room,130*this.scale);
    }

    fitSide(side) {
        const choices = [this.weather,this.stats.cpu,this.ai,this.stats.ram,this.stats.gpu]
            .filter(item=>item?.get_parent() === side);
        const gap = pillGap*this.scale;
        const controls = side.get_children().filter(child=>!choices.includes(child));
        let free = this.m.width/2 - centerReserve*this.scale - controls.reduce((n,item)=>n+item.width+gap,-gap);
        if (side === this.right && this.soundName.visible) free += this.soundName.width + 7*this.scale;
        const widths = choices.map(pill=>pill.get_preferred_width(this.h)[1]+gap);
        const count = choices.length - (choices.includes(this.weather) ? 1 : 0);
        if (count) {
            // Work from the unpadded sizes so a second allocation gives the
            // same result even after shrinking or revealing a meter.
            const spare = free - widths.reduce((sum,w)=>sum+w,0);
            const current = side.meterPadding ?? this.readingPadding;
            const roomPerSide = current + Math.floor(spare/(2*count*this.scale));
            const padding = roomPerSide >= 4 ? Math.min(this.readingPadding,roomPerSide) : this.readingPadding;
            if (padding !== current) {
                for (const [i,pill] of choices.entries()) {
                    if (pill === this.weather) continue;
                    pill.child.style = 'padding: 0 '+padding+'px;';
                    widths[i] += 2*(padding-current)*this.scale;
                }
                side.meterPadding = padding;
            }
        }
        let changed = false;
        for (const [i,pill] of choices.entries()) {
            const width = widths[i];
            if (pill.visible !== (width<=free)) {
                changed = true;
                pill.visible = width<=free;
                if (pill === this.weather) this.placeBattery();
            }
            if (pill.visible) free -= width;
        }
        if (changed) this.owner.monitoring();
        return free;
    }

    spread(panelWidth = 0) {
        if (this.dead) return;
        this.panelWidth = panelWidth;
        const width = Math.max(this.clock.width, panelWidth);
        const travel = Math.min(18*this.scale,Math.max(0,(width-162*this.scale)*.09));
        for (const side of [this.left,this.right]) {
            const needed = side.width + 30*this.scale - (this.m.width-width)/2;
            const shift = Math.min(22*this.scale,Math.max(needed,travel));
            side.translation_x = side === this.left ? -shift : shift;
        }
    }

    updateTime() {
        const now = GLib.DateTime.new_now_local();
        const track = this.owner.player();
        const active = this.owner.settings.get_boolean('show-music') && !this.alert &&
            track && track.status === 'Playing' && track.trackTitle && !this.compact;
        const account = this.alert === 'business' ? 'Business' : 'Personal';
        const title = this.preview ? this.preview.title : this.alert ? (this.compact ? account : 'WhatsApp '+account) :
            active ? track.trackTitle : now.format(this.owner.clock24 ? '%a  %e %b' : '%a %-d %b');
        const alertWidth = this.compact ? 122 : this.owner.clock24 ? 256 : 270;
        const width = this.alert ? alertWidth : active ? 270 : this.compact ? 94 : 165;
        const newWidth = Math.round(width * this.ratio) * this.scale;
        const trackChanged=this.date.text!==title;
        if (trackChanged) {
            this.date.text = title;
            if (this.shown && this.clockWidth && this.date.mapped) {
                this.date.opacity=100;
                this.date.translation_y=2*this.scale;
                animate(this.date,160,{opacity:255,translation_y:0});
            }
        }
        this.alertIcon.visible = !!this.alert;
        this.clock.accessible_name = this.preview?.title ?? (this.alert ? 'Open WhatsApp '+account : 'Clock, media and calendar');
        this.date.visible = !!this.alert || !this.compact;
        this.timeLabel.visible = !(this.alert && this.compact);
        this.timeLabel.text = now.format(this.owner.clock24 ? '%H:%M' : '%l:%M %p').trim();
        this.musicIcon.refresh(this.owner.feed);
        for (const actor of [this.musicIcon, this.levels]) {
            if (actor.visible === !!active) continue;
            actor.remove_transition('opacity');
            actor.visible = !!active;
            if (active && this.shown && this.clockWidth && St.Settings.get().enable_animations) {
                actor.opacity = 0;
                animate(actor, 155, {opacity:255, delay:42});
            } else actor.opacity = 255;
        }
        if (this.playing !== !!active) {
            this.playing=!!active;
            glass(this.clock,this.owner.feed,1,active?'media':'bar');
        }
        this.updatePlaybackIndicator();
        if (active) this.clock.add_style_class_name('music');
        else this.clock.remove_style_class_name('music');
        if (!active && !this.alert && !this.owner.clock24) this.clock.add_style_class_name('twelve-hour');
        else this.clock.remove_style_class_name('twelve-hour');
        this.date.style_class = active || this.alert ? 'lu-track' : 'lu-caption';
        this.date.width = active ? (this.owner.clock24 ? 126:101)*this.scale + newWidth-270*this.scale : -1;
        if (this.clockWidth && this.clockWidth !== newWidth && this.shown) animate(this.clock, 260, {width: newWidth});
        else if (this.clockWidth !== newWidth) {
            this.clock.remove_transition('width');
            this.clock.width = newWidth;
        }
        this.clockWidth = newWidth;
    }

    showAlert(account, preview = null) {
        this.alertTimer = cancel(this.alertTimer);
        if (this.alert !== account || this.preview !== preview) {
            this.alert = account;
            this.preview = preview;
            this.alertIcon.gicon = preview?.icon ?? this.whatsappImage;
            this.updateTime();
        }
        if (account) this.alertTimer = after(this.owner.settings.get_int('alert-duration'), () => {
            this.alertTimer = 0;
            this.showAlert(null);
        });
    }

    updatePlaybackIndicator() {
        const moving = !this.dead && this.playing && this.shown && this.levels.mapped &&
            !Main.overview.visible && !Main.sessionMode.isLocked && St.Settings.get().enable_animations;
        this.levels.get_children().forEach((mark, index) => {
            const current = mark.get_transition(playbackTransition);
            if (!moving) {
                if (current) mark.remove_transition(playbackTransition);
                mark.scale_y = 1;
                return;
            }
            if (current) return;
            const {duration, low, high} = playbackMotion[index];
            const from = index % 2 ? high : low;
            const to = index % 2 ? low : high;
            mark.scale_y = from;
            // Native transform animation, with no sampling of audio or JS on each frame.
            const transition = new Clutter.PropertyTransition({
                property_name: 'scale-y',
                interval: new Clutter.Interval({value_type: mark.find_property('scale-y').value_type}),
                duration,
                progress_mode: Clutter.AnimationMode.EASE_IN_OUT_SINE,
                repeat_count: -1,
                auto_reverse: true,
            });
            mark.add_transition(playbackTransition, transition);
            transition.set_to(to);
        });
    }

    refresh(changed = null) {
        const feed = this.owner.feed;
        if (this.weather && (!changed || changed === 'weather')) {
            const current = feed.get('weather')?.current;
            this.temperature.text = current ? Math.round(current.temperature_2m)+'°' : '—';
            this.weatherIcon.icon_name = weatherSymbol(current?.weather_code,current?.is_day);
        }
        if (!changed || changed==='palette') {
            for (const widget of this.left.get_children()) glass(widget,feed,0);
            for (const widget of this.right.get_children()) glass(widget,feed,2);
        }
        if (!changed || changed==='art' || changed==='palette') {
            glass(this.clock,feed,1,this.playing?'media':'bar');
            this.musicIcon.refresh(feed);
        }
        for (const key of this.metrics) {
            if (changed && changed !== key) continue;
            const value=reading(feed,key);
            if (key === 'ram') {
                const m = feed.readings.get('ram')?.metrics;
                const used = m?.total - m?.available;
                this.ramGB.visible = Number.isFinite(used) && used >= 0;
                if (this.ramGB.visible) this.ramGB.text = memorySize(used);
            }
            if (this.values[key].text !== value) this.values[key].text = value;
            if (quotaKeys.includes(key)) {
                const usage = feed.get(key)?.map(({minutes,used,label}) => {
                    const period = label ? label+' ' : !minutes ? '' : minutes % 1440 === 0 ? minutes/1440+'d ' :
                        minutes % 60 === 0 ? minutes/60+'h ' : minutes+'m ';
                    return period + used + '%';
                }).join(', ');
                this.stats[key].accessible_name = metricName[key]+' usage '+(usage || 'unavailable');
                this.ai.accessible_name = quotaKeys.map(k=>this.stats[k]?.accessible_name).filter(Boolean).join(', ');
            } else {
                const extra = key === 'ram' && this.ramGB.visible ? ', '+this.ramGB.text : '';
                this.stats[key].accessible_name = metricName[key]+' usage '+value+extra;
            }
            this.charts[key].queue_repaint();
        }
    }

    updateWindows(windows, pins) {
        const groupList = appList(pins, windows, this.m.index);
        this.groups = groupList;
        const focus = global.display.focus_window;
        this.spaceLabel.text = String(global.workspace_manager.get_active_workspace_index() + 1);
        const sig = groupList.map(g => g.app.get_id() + ':' + g.windows.map(w => w.get_stable_sequence()).sort().join(';')).join('|');
        if (sig !== this.signature && !this.tiles?.some(({tile})=>tile.pressed) && !this.apps.contains(global.stage.key_focus ?? this.root) &&
            !(this.owner.pane?.bar === this && this.apps.contains(this.owner.pane.anchor))) {
            const oldCount = this.tiles?.length ?? 0;
            this.signature = sig;
            this.apps.destroy_all_children();
            this.tiles = [];
            const count = groupList.length > this.slots ? this.slots - 1 : this.slots;
            for (const g of groupList.slice(0, count)) {
                const stack = box('', true, {y_align: center});
                stack.add_child(g.app.create_icon_texture(this.appSize));
                const dot = new St.Widget({style_class:'lu-dot', x_align:center, opacity:g.windows.length ? 255 : 0});
                stack.add_child(dot);
                const tile = button(g.app.get_name(), stack, () => {
                    this.owner.close();
                    this.owner.activate(g.app, this.m.index);
                }, 'lu-app');
                tile.style = 'padding: 0 '+this.padding+'px;';
                tile.set_button_mask(St.ButtonMask.ONE | St.ButtonMask.TWO | St.ButtonMask.THREE);
                tile.connect('button-press-event', (_actor, ev) => {
                    if (ev.get_button() === 3) {
                        this.owner.open(this, 'preview', tile, g);
                        return Clutter.EVENT_STOP;
                    }
                    if (ev.get_button() === 2) {
                        this.owner.activate(g.app, this.m.index, true);
                        return Clutter.EVENT_STOP;
                    }
                    return Clutter.EVENT_PROPAGATE;
                });
                tile.connect('notify::pressed', () => { if (!tile.pressed) this.owner.queue(); });
                tile.connect('key-focus-out', () => this.owner.queue());
                this.apps.add_child(tile);
                if (g.windows.length) this.hover(tile, 'preview', g);
                this.tiles.push({tile, dot, g});
                if (this.shown && oldCount && this.tiles.length > oldCount) {
                    tile.opacity = 0;
                    tile.translation_x = -6 * this.scale;
                    animate(tile,180,{opacity:255,translation_x:0});
                }
            }
            if (groupList.length > count)
                this.small(this.apps, 'All apps on this display', 'pan-down-symbolic', b => this.owner.open(this, 'apps', b));
            this.apps.visible = groupList.length > 0;
        }
        for (const {tile, dot, g} of this.tiles ?? []) {
            const fn = g.windows.includes(focus) ? 'add_style_class_name' : 'remove_style_class_name';
            tile[fn]('current');
            dot[fn]('current');
        }
        const strip = this.h + (barInset+4)*this.scale;
        this.blocked = !!this.m.inFullscreen || (this.owner.settings.get_boolean('auto-hide') && windows.some(({win}) => !win.minimized &&
            win.located_on_workspace(global.workspace_manager.get_active_workspace()) &&
            win.showing_on_its_workspace() && overlap(this.m, win.get_frame_rect(), strip, this.bottom)));
        this.check();
    }

    inStrip(x, y) {
        const top = this.bottom ? this.y : this.m.y;
        const bottom = this.bottom ? this.m.y+this.m.height : this.y+this.h;
        return x >= this.m.x && x < this.m.x + this.m.width && y >= top && y < bottom;
    }

    keepOpen() {
        this.hideTimer = cancel(this.hideTimer);
        this.hold = true;
        this.root.reactive = true;
    }

    leave() {
        if (this.dead || this.hideTimer) return;
        this.hideTimer = after(this.owner.settings.get_int('hide-delay'), () => {
            this.hideTimer = 0;
            if (this.inStrip(...global.get_pointer())) {
                this.keepOpen();
                return;
            }
            this.hold = false;
            this.root.reactive = false;
            this.check();
        });
    }

    check() {
        // Focus and window geometry updates must respect the same exit delay.
        if (this.hold && !this.inStrip(...global.get_pointer())) this.leave();
        const forced = this.owner.pane?.bar === this || this.owner.nativeMenu?.bar === this;
        this.show(!this.blocked || forced || this.hold);
    }

    show(yes) {
        yes = !!yes;
        if (this.shown === yes || this.dead) return;
        this.shown = yes;
        if (yes) {
            this.edgeTimer = cancel(this.edgeTimer);
            this.root.show();
            this.refresh();
        } else {
            this.hold = false;
            this.root.reactive = false;
            if (this.alert) this.showAlert(null);
        }
        this.updatePlaybackIndicator();
        this.edge.reactive = !yes;
        animate(this.root, yes ? 210 : 155, {
            translation_y: yes ? 0 : (this.bottom ? 1 : -1) * (this.h + (barInset+6)*this.scale),
            opacity: yes ? 255 : 0,
            onComplete: () => {
                if (this.dead) return;
                if (!this.shown) this.root.hide();
                else if (this.hold && !this.inStrip(...global.get_pointer())) this.leave();
            },
        });
        this.owner.monitoring();
    }

    destroy() {
        this.dead = true;
        for (const key of ['hoverTimer','edgeTimer','hideTimer','alertTimer','fitTimer']) this[key] = cancel(this[key]);
        for (const actor of [this.root,this.edge]) {
            Main.layoutManager.removeChrome(actor);
            actor.destroy();
        }
    }
}
