import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';
import UPower from 'gi://UPowerGlib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as SystemActions from 'resource:///org/gnome/shell/misc/systemActions.js';
import {getInputSourceManager} from 'resource:///org/gnome/shell/ui/status/keyboard.js';
import {Slider} from 'resource:///org/gnome/shell/ui/slider.js';
import {soundOutputs} from './audio.js';
import {batteryReading,rounded} from './design.js';
import {after, animate, box, button, cancel, center, icon, label, launch, row} from './support.js';

const connections = {
    wifi: ['Wi-Fi','network-wireless-signal-excellent-symbolic','wifi'],
    bluetooth: ['Bluetooth','bluetooth-active-symbolic','bluetooth'],
    wired: ['Wired','network-wired-symbolic','network'],
    tether: ['Tether','phone-symbolic','network'],
    vpn: ['VPN','network-vpn-symbolic','network'],
    mobile: ['Mobile broadband','network-cellular-symbolic','network'],
};
const titles = {profiles:'Battery and power',power:'Power',more:'More controls',
    displays:'Displays',output:'Sound output',keyboard:'Keyboard',phone:'GSConnect',settings:'Settings'};
const pad = [
    ['mic','Mic','audio-input-microphone-symbolic','Microphone'],
    ['dnd','DND','notifications-disabled-symbolic','Do Not Disturb'],
    ['night','Night','night-light-symbolic','Night Light'],
    ['dark','Dark','dark-mode-symbolic','Dark style'],
    ['more','More','view-more-horizontal-symbolic','More controls'],
];
const flex = {x_expand:true};


// Keep native slider input and accessibility. Paint the fill at its exact
// percentage, including zero, instead of reserving space for a round handle.
// GTypes live for the whole Shell process, even after an update.
const FlowSlider = GObject.registerClass({
    GTypeName: 'LumaFlowSlider' + GLib.uuid_string_random().replaceAll('-', ''),
}, class LumaFlowSlider extends Slider {
    vfunc_repaint() {
        const cr = this.get_context();
        try {
            const [w,h] = this.get_surface_size();
            const theme = this.get_theme_node();
            rounded(cr,0,0,w,h,h/2);
            cr.clip();
            cr.setSourceColor(theme.get_color('-barlevel-background-color'));
            cr.paint();
            const width = w*this.value;
            const rtl = this.get_text_direction() === Clutter.TextDirection.RTL;
            cr.rectangle(rtl ? w-width : 0,0,width,h);
            cr.setSourceColor(theme.get_color('-barlevel-active-background-color'));
            cr.fill();
        } finally {
            cr.$dispose();
        }
    }
});

const single = (value,style) => {
    const line = label(value,style,flex);
    line.clutter_text.single_line_mode = true;
    return line;
};

function enabled(actor, value) {
    actor.reactive = actor.can_focus = Boolean(value);
    actor.opacity = value ? 255 : 120;
}

function selected(actor, value) {
    if (value) actor.add_style_class_name('on');
    else actor.remove_style_class_name('on');
}

function first(indicator) {
    return indicator?.quickSettingsItems?.[0];
}

// Keep Shell's own toggles and sliders in their original containers. Flow
// Invalidations during a short cache stay are consumed on the next open.
function shellControls(quick) {
    const network = quick._network;
    return {
        wifi:network?._wirelessToggle, wired:network?._wiredToggle, tether:network?._btToggle,
        vpn:network?._vpnToggle, mobile:network?._modemToggle, bluetooth:first(quick._bluetooth),
        airplane:first(quick._rfkill), dark:first(quick._darkMode), night:first(quick._nightLight),
        profiles:first(quick._powerProfiles),
    };
}

function flip(control) {
    // Gtk-style toggle buttons update checked before clicked. QuickMenuToggle
    // instead performs its action in a handler connected to clicked.
    if (control.toggle_mode) control.checked = !control.checked;
    else control.emit('clicked',1);
}

function displayControls(quick, manager) {
    const displays = [];
    const seen = new Set();
    const add = (name, target, external = false) => {
        if (!target || seen.has(target)) return;
        seen.add(target);
        displays.push({name:name || 'Display',target,external});
    };
    const native = first(quick._brightness);
    for (const scale of manager?.scales ?? []) add(scale.name,scale);
    if (!displays.length && native?.visible) add('Built-in display',native.slider);
    // DDC/CI and soft-brightness extensions expose their own value models.
    // Reuse those models so dragging never starts another bus-discovery loop.
    const providers = [...(quick._indicators?.get_children() ?? []),Main.panel.statusArea.DDCUtilBrightnessSlider];
    for (const provider of providers) {
        for (const item of provider?.getStoredSliders?.() ?? []) {
            if (item) add(item.display_name ?? item._displayName, item.ValueSlider ?? item.slider,true);
        }
    }
    for (const item of quick.menu?._grid?.get_children() ?? []) {
        if (!item.visible || item === native || !item.slider) continue;
        if (item.icon_name === 'display-brightness-symbolic' || item.display_name ||
            item.slider.accessible_name === 'Overlay Brightness')
            add(item.display_name ?? item.slider.accessible_name, item.slider,true);
    }
    return displays;
}

export class Flow {
    constructor(pane) {
        this.pane = pane;
        this.owner = pane.owner;
        this.host = pane.content;
        this.scale = pane.scale;
        this.quick = Main.panel.statusArea.quickSettings;
        this.system = SystemActions.getDefault();
        this.inputSources = getInputSourceManager();
        this.mixer = this.owner.mixer;
        this.stack = [];
    }

    destroy() {
        this.pending = cancel(this.pending);
        this.syncBattery = null;
        this.listeners?.destroy();
        this.listeners = null;
    }

    suspend() {
        if (this.pending) this.stale = true;
        this.pending = cancel(this.pending);
    }

    resume() {
        if (this.stale) this.show('main');
        else this.syncBattery?.();
    }

    // Page subscriptions are owned by the actors so removing a hot-plugged
    // Shell slider or switching pages releases both ends of the connection.
    watch(source, signal, callback) {
        if (source) source.connectObject(signal,(...args)=>{
            if (this.pane.dead) this.stale = true;
            else callback(...args);
        },this.listeners);
    }

    refresh() {
        if (this.pending || this.pane.dead) return;
        this.pending = after(90,()=>{
            this.pending = 0;
            if (!this.pane.dead) this.show(this.page,0);
        });
    }

    go(page) {
        this.stack.push(this.page);
        this.show(page,1);
    }

    back() {
        if (!this.stack.length) return false;
        this.show(this.stack.pop(),-1);
        return true;
    }

    finish(action) {
        this.owner.close(true);
        action();
    }

    show(page, direction = 0) {
        this.destroy();
        this.stale = false;
        const scroll = this.pane.scrollBody;
        const oldHeight = scroll.height;
        scroll.remove_transition('height');
        scroll.height = -1;
        this.listeners = new Clutter.Actor();
        this.page = page;
        this.host.destroy_all_children();
        const header = box('lf-head');
        this.host.add_child(header);
        this.controls = shellControls(this.quick);
        if (page==='main') this.watch(this.owner.settings,'changed::flow-display',()=>this.refresh());
        const theme = ()=>{
            selected(this.pane.actor,this.owner.interface.get_string('color-scheme') !== 'prefer-dark');
            this.syncBattery?.();
        };
        this.pane.actor.add_style_class_name('lf-panel');
        theme();
        this.watch(this.owner.interface,'changed::color-scheme',theme);
        if (page === 'main') {
            this.main(header);
        } else {
            const title = titles[page] ?? connections[page][0];
            header.add_child(this.round('Back','go-previous-symbolic',()=>this.back() || this.show('main',-1)));
            header.add_child(single(title,'lf-title'));
            header.add_child(this.round('Close','window-close-symbolic',()=>this.owner.close()));
            if (connections[page]) this.network(page);
            else this[page]();
        }
        if (direction) {
            scroll.vadjustment.value = 0;
            const [,height] = scroll.get_preferred_height(scroll.width);
            if (oldHeight > 0 && height > 0 && height !== oldHeight && St.Settings.get().enable_animations) {
                scroll.height = oldHeight;
                animate(scroll,185,{height,onComplete:()=>{ scroll.height = -1; }});
            }
            this.host.opacity = 55;
            this.host.translation_x = direction*12*this.scale;
            animate(this.host,185,{opacity:255,translation_x:0});
            this.pane.actor.grab_key_focus();
        }
    }

    round(name,glyph,action) {
        return button(name,icon(glyph,17),action,'lf-round');
    }

    option(name,glyph,detail,action,checked = null) {
        const info = box('lf-lines',true,{...flex,y_align:center});
        info.add_child(single(name,'lf-option-name'));
        if (detail) info.add_child(single(detail,'lf-sub'));
        const end = icon(checked === null ? 'go-next-symbolic' : 'object-select-symbolic',15);
        end.opacity = checked === false ? 0 : 255;
        const line = row(icon(glyph,18),info,end);
        line.x_expand = true;
        const choice = button(name,line,action,'lf-option');
        selected(choice,checked);
        this.host.add_child(choice);
        return choice;
    }

    settingsLink(name,panel) {
        this.option(name,'preferences-system-symbolic','',()=>this.pane.settingsApp(panel));
    }

    main(header) {
        const account = GLib.get_real_name().trim().split(/\s+/)[0];
        const name = account && account !== 'Unknown' ? account : GLib.get_user_name();
        const badge = label(name.charAt(0).toUpperCase(),'lf-avatar',{x_align:center});
        const avatar = new St.Bin({style_class:'lf-avatar-disc',child:badge,y_align:center});
        const info = box('lf-lines',true,{...flex,y_align:center});
        const status = single('Power settings','lf-sub');
        const cell = new St.Bin({y_align:center});
        let lastReading;
        this.syncBattery = ()=>{
            const {batteryPercent:percent,batteryPlugged:plugged,batteryState:state} = this.pane.bar;
            const light = this.pane.actor.has_style_class_name('on');
            const key = [percent,plugged,state,light].join('/');
            if (lastReading === key) return;
            lastReading = key;
            cell.child?.destroy();
            cell.visible = Number.isFinite(percent);
            if (!cell.visible) {
                status.text = 'Power settings';
                return;
            }
            cell.child = batteryReading(percent,plugged,light);
            let caption = 'On battery';
            if (plugged) {
                if (state === UPower.DeviceState.CHARGING) caption = 'Charging';
                else if (state === UPower.DeviceState.FULLY_CHARGED) caption = 'Charged';
                else caption = 'Plugged in';
            }
            status.text = '· '+caption;
        };
        this.syncBattery();
        info.add_child(single(name,'lf-name'));
        const line = row(cell,status);
        line.add_style_class_name('lf-charge');
        info.add_child(line);
        const identity = row(avatar,info);
        identity.x_expand = true;
        const profile = button('Battery and power',identity,()=>this.go('profiles'),'lf-profile');
        profile.x_expand = true;
        header.add_child(profile);
        header.add_child(this.round('Take screenshot','camera-photo-symbolic',
            ()=>this.finish(()=>this.system.activateScreenshotUI())));
        header.add_child(this.round('Settings','preferences-system-symbolic',()=>this.go('settings')));
        const lock = this.round('Lock screen','system-lock-screen-symbolic',
            ()=>this.finish(()=>this.system.activateLockScreen()));
        enabled(lock,this.system.canLockScreen);
        header.add_child(lock);
        header.add_child(this.round('Power options','system-shutdown-symbolic',()=>this.go('power')));
        this.host.add_child(row(this.tile('wifi',true),this.tile('bluetooth',true)));
        this.host.add_child(row(this.tile('wired',false),this.tile('tether',false)));
        const mixer = box('lf-mixer',true);
        this.host.add_child(mixer);
        const displays = this.displaysAvailable();
        const display = this.primaryDisplay(displays);
        if (display) this.brightness(mixer,display,true);
        else mixer.add_child(this.meterTitle('Brightness','Displays','displays'));
        this.audio(mixer);
        const profileToggle = this.controls.profiles;
        const mode = single('','lf-sub');
        const powerIcon = icon('power-profile-performance-symbolic',16);
        powerIcon.add_style_class_name('lf-cell');
        const syncMode = ()=>{
            mode.text = profileToggle?.subtitle || 'Power settings';
            powerIcon.icon_name = profileToggle?.icon_name || 'battery-symbolic';
        };
        this.watch(profileToggle,'notify::subtitle',syncMode);
        syncMode();
        const modeRow = row(powerIcon,label('Power mode','lf-option-name'),mode,icon('go-next-symbolic',14));
        modeRow.x_expand = true;
        mode.x_expand = false;
        modeRow.insert_child_at_index(new St.Widget(flex),2);
        this.host.add_child(button('Power mode',modeRow,()=>this.go('profiles'),'lf-option'));
        this.shortcuts();
    }

    tile(key,large) {
        const [name,glyph] = connections[key];
        const model = this.controls[key];
        const tile = box('lf-link '+key+(large?' lf-large':' lf-small'),large,flex);
        tile.width = Math.floor((this.pane.actor.width - 45*this.scale)/2);
        const toggle = button('Toggle '+name,icon(glyph,large?19:16),()=>{
            if (model?.visible && model.reactive) flip(model);
            else this.go(key);
        },'lf-radio');
        const info = box('lf-lines',true,{...flex,y_align:center});
        const sub = single('','lf-sub');
        info.add_child(single(name,'lf-link-name'));
        info.add_child(sub);
        const details = button(name+' options',info,()=>this.go(key),'lf-details');
        details.x_expand = true;
        const arrow = button(name+' details',icon('go-next-symbolic',14),()=>this.go(key),'lf-arrow');
        if (large) {
            tile.add_child(row(toggle,new St.Widget(flex),arrow));
            info.x_expand = true;
            tile.add_child(details);
        } else {
            tile.add_child(toggle);
            tile.add_child(details);
            tile.add_child(arrow);
        }
        const sync = ()=>{
            const available = model?.visible;
            const active = !!(available && model.checked);
            selected(tile,active);
            sub.text = !available ? 'Unavailable' : model.subtitle || (active ?
                (large ? 'On' : 'Connected') : 'Off');
            toggle.accessible_name = available ? (active?'Turn off ':'Turn on ')+name : name+' settings';
        };
        for (const prop of ['visible','checked','subtitle']) this.watch(model,'notify::'+prop,sync);
        sync();
        return tile;
    }

    shortcuts() {
        const keys = box('lf-pad');
        const source = this.mixer.get_default_source();
        for (const [key,name,glyph,description] of pad) {
            const group = box('lf-key-content',true,{x_align:center,y_align:center});
            const image = icon(glyph,18);
            image.x_align = center;
            const title = label(name,'lf-key-text',{x_align:center});
            group.add_child(image);
            group.add_child(title);
            const model = this.controls[key];
            const keyButton = button(description,group,()=>{
                if (key==='more') this.go('more');
                else if (key==='mic') source.change_is_muted(!source.is_muted);
                else if (key==='dnd') this.owner.notifications.set_boolean('show-banners',
                    !this.owner.notifications.get_boolean('show-banners'));
                else if (model?.visible) flip(model);
                else this.pane.settingsApp(key==='night'?'display':'appearance');
            },'lf-key '+key);
            keyButton.width = Math.floor((this.pane.actor.width - 60*this.scale)/5);
            keyButton.x_expand = true;
            const sync = ()=>{
                if (key==='mic') {
                    enabled(keyButton,source);
                    selected(keyButton,source && !source.is_muted);
                    title.text = source?.is_muted ? 'Muted' : name;
                    image.icon_name = source?.is_muted ? 'audio-input-microphone-muted-symbolic' : glyph;
                } else if (key==='dnd') {
                    selected(keyButton,!this.owner.notifications.get_boolean('show-banners'));
                } else if (model) selected(keyButton,model.checked);
            };
            if (key==='mic') this.watch(source,'notify::is-muted',sync);
            if (key==='dnd') this.watch(this.owner.notifications,'changed::show-banners',sync);
            this.watch(model,'notify::checked',sync);
            sync();
            keys.add_child(keyButton);
        }
        this.host.add_child(keys);
    }

    meterTitle(title,detail,page) {
        const line = row(label(title,'lf-option-name'),new St.Widget(flex),single(detail,'lf-sub'),
            icon('go-next-symbolic',14));
        line.x_expand = true;
        line.get_child_at_index(2).x_expand = false;
        return button(title+' · '+detail,line,()=>this.go(page),'lf-meter-title');
    }

    // Shell's slider supplies pointer grabs, touch, wheel, keyboard and ATK.
    // The icon and percentage are separate from its draggable range.
    meter(parent,name,kind,source,read,write,mute=null) {
        const track = new St.Widget({layout_manager:new Clutter.BinLayout(),x_expand:true});
        const slider = new FlowSlider(0);
        slider.accessible_name = name;
        slider.style_class = 'slider lf-slider '+kind;
        slider.height = 36*this.scale;
        const value = label('','lf-percent',{x_align:Clutter.ActorAlign.END,x_expand:true});
        const symbol = icon(kind==='sound'?'audio-volume-high-symbolic':'display-brightness-symbolic',16);
        const leading = mute ? button('Mute or unmute',symbol,mute,'lf-mute') : symbol;
        leading.add_style_class_name('lf-leading');
        leading.x_expand = true;
        leading.x_align = Clutter.ActorAlign.START;
        leading.y_align = center;
        track.add_child(slider);
        track.add_child(value);
        track.add_child(leading);
        let syncing = false;
        const update = ()=>{
            const percent = Math.round(slider.value*100);
            value.text = percent+'%';
            selected(value,percent>92);
            selected(leading,percent>=7);
            if (percent>=84 && percent<=97) value.add_style_class_name('boundary');
            else value.remove_style_class_name('boundary');
            if (mute) symbol.icon_name = percent?'audio-volume-high-symbolic':'audio-volume-muted-symbolic';
        };
        const sync = ()=>{
            // A prepared page needs its initial value. Writes remain disabled
            // until the panel is opened and live changes go through watch().
            if (this.pane.dead && !this.pane.prewarmed) return;
            syncing = true;
            slider.value = Math.max(0,Math.min(1,read()));
            syncing = false;
            update();
        };
        slider.connect('notify::value',()=>{
            if (syncing || this.pane.dead) return;
            write(slider.value);
            update();
        });
        this.watch(source,kind==='sound'?'notify::volume':'notify::value',sync);
        if (mute) this.watch(source,'notify::is-muted',sync);
        if (source instanceof Clutter.Actor) this.watch(source,'destroy',()=>{
            enabled(slider,false);
            this.refresh();
        });
        sync();
        parent.add_child(track);
    }

    displaysAvailable() {
        const changed = ()=>this.refresh();
        this.watch(Main.brightnessManager,'changed',changed);
        const grid = this.quick.menu?._grid;
        this.watch(grid,'child-added',changed);
        this.watch(grid,'child-removed',changed);
        return displayControls(this.quick,Main.brightnessManager);
    }

    primaryDisplay(controls) {
        const saved = this.owner.settings.get_string('flow-display');
        return controls.find(d=>d.name === saved) ??
            controls.find(d=>d.external && d.name !== 'Overlay Brightness') ?? controls[0];
    }

    brightness(parent,display,summary) {
        const {target,name} = display;
        const group = box('lf-meter',true);
        group.add_child(summary ? this.meterTitle('Brightness',name,'displays') : single(name,'lf-option-name'));
        this.meter(group,name+' brightness','brightness',target,()=>target.value,
            value=>{ target.value = value; });
        parent.add_child(group);
    }

    displays() {
        const controls = this.displaysAvailable();
        if (controls.length) {
            const mixer = box('lf-mixer',true);
            this.host.add_child(mixer);
            for (const display of controls) this.brightness(mixer,display,false);
            if (controls.length>1) {
                this.pane.section('BRIGHTNESS ON MAIN PANEL');
                const chosen = this.primaryDisplay(controls);
                for (const display of controls)
                    this.option(display.name,'video-display-symbolic','',()=>{
                        this.owner.settings.set_string('flow-display',display.name);
                        this.show('displays');
                    },chosen===display);
            }
        }
        if (!controls.some(d=>d.external && d.name!=='Overlay Brightness'))
            this.option('External displays','video-display-symbolic','DDC/CI brightness',()=>this.pane.jump('display'));
        this.settingsLink('Display settings','display');
    }

    audio(parent) {
        const mixer = this.mixer;
        const sink = mixer.get_default_sink();
        const max = mixer.get_vol_max_norm();
        const outputs = soundOutputs(mixer,this.owner.settings);
        const output = outputs.find(device=>device.active);
        for (const signal of ['active-output-update','default-sink-changed','default-source-changed',
            'output-added','output-removed']) this.watch(mixer,signal,()=>this.refresh());
        if (sink) this.watch(sink,'notify::port',()=>this.refresh());
        const group = box('lf-meter',true);
        const name = output?.name || sink?.get_description() || 'No output';
        group.add_child(this.page === 'output' ? single(name,'lf-option-name') :
            this.meterTitle('Sound',name,'output'));
        if (sink && max) {
            this.meter(group,'Output volume','sound',sink,()=>sink.is_muted?0:sink.volume/max,value=>{
                sink.volume = Math.round(max*value);
                sink.push_volume();
                if (sink.is_muted && value>0) sink.change_is_muted(false);
            },()=>sink.change_is_muted(!sink.is_muted));
        }
        parent.add_child(group);
        return outputs;
    }

    output() {
        const mixer = box('lf-mixer',true);
        this.host.add_child(mixer);
        const outputs = this.audio(mixer);
        for (const device of outputs)
            this.option(device.name,device.headphones?'audio-headphones-symbolic':'audio-speakers-symbolic','',
                device.select,device.active);
        const current = outputs.find(device=>device.active);
        if (current?.usbKey) {
            const settings = this.owner.settings;
            const key = current.usbKey;
            this.option('Treat as wired headphones','audio-headphones-symbolic','Remember this USB output',()=>{
                const saved = new Set(settings.get_strv('usb-iems'));
                if (!saved.delete(key)) saved.add(key);
                settings.set_strv('usb-iems',[...saved]);
                this.refresh();
            },settings.get_strv('usb-iems').includes(key));
        }
        this.option('Microphone','audio-input-microphone-symbolic','Input level and mute',()=>this.pane.jump('sound'));
        this.settingsLink('Sound settings','sound');
    }

    network(key) {
        const [title,glyph,panel] = connections[key];
        const toggle = this.controls[key];
        const refresh = ()=>this.refresh();
        for (const property of ['visible','checked','subtitle']) this.watch(toggle,'notify::'+property,refresh);
        if (toggle?.visible) {
            this.option(title,glyph,toggle.subtitle || (toggle.checked?'On':'Off'),()=>{
                if (toggle.reactive) flip(toggle);
            },toggle.checked);
        } else this.host.add_child(single(title+' unavailable','lf-sub'));
        if (key==='bluetooth' && toggle?.checked) {
            const client = toggle._client;
            this.watch(client,'devices-changed',refresh);
            const devices = Array.from(client?.getDevices?.() ?? []).filter(device=>device.connectable !== false);
            if (devices.length) this.pane.section('PAIRED DEVICES');
            for (const device of devices) {
                this.option(device.alias,device.icon ? device.icon+'-symbolic' : glyph,
                    device.connected?'Connected · Disconnect':'Connect',async btn=>{
                        enabled(btn,false);
                        try { await client.toggleDevice(device); }
                        catch (err) { Main.notify('Bluetooth',err.message); }
                        refresh();
                    },device.connected);
            }
        } else if (key==='wifi' && toggle?.checked) {
            if (this.lastScan === undefined || Date.now()-this.lastScan>15000) {
                this.lastScan = Date.now();
                toggle._scanDevices?.().catch(()=>{});
            }
            for (const item of toggle._items?.values() ?? []) {
                const networks = [...(item._networkItems?.keys() ?? [])];
                networks.sort((a,b)=>Number(b.is_active)-Number(a.is_active) || b.signal_strength-a.signal_strength);
                this.watch(item._device,'access-point-added',refresh);
                this.watch(item._device,'access-point-removed',refresh);
                for (const network of networks.slice(0,12)) {
                    this.option(network.name,network.icon_name || glyph,
                        network.is_active ? 'Connected' : network.secure ? 'Secured' : 'Open network',()=>{
                            if (!network.is_active) this.finish(()=>network.activate());
                        },network.is_active);
                }
            }
        } else if (key!=='bluetooth' && key!=='wifi') {
            for (const device of toggle?._items?.values() ?? []) {
                if (!device.visible) continue;
                const choices = device._connectionItems?.size ? device._connectionItems.values() : [device];
                for (const item of choices) {
                    this.option(item.name || device.name || title,glyph,item.is_active?'Disconnect':'Connect',
                        ()=>this.finish(()=>item.activate()),item.is_active);
                }
            }
        }
        this.settingsLink(title+' settings',panel);
    }

    profiles() {
        const profile = this.controls.profiles;
        this.watch(profile,'notify::subtitle',()=>this.refresh());
        const active = profile?._proxy?.ActiveProfile;
        for (const [id,item] of profile?._profileItems ?? []) {
            const name = item.label?.text ?? id;
            this.option(name,item._icon?.icon_name || 'battery-symbolic','',()=>item.activate(),active===id);
        }
        this.settingsLink('Power settings','power');
    }

    power() {
        this.option('Battery and power mode','battery-symbolic','',()=>this.go('profiles'));
        for (const [title,glyph,suffix] of [
            ['Lock screen','system-lock-screen-symbolic','LockScreen'],
            ['Suspend','weather-clear-night-symbolic','Suspend'],
            ['Sign out…','system-log-out-symbolic','Logout'],
            ['Restart…','system-reboot-symbolic','Restart'],
            ['Shut down…','system-shutdown-symbolic','PowerOff'],
        ]) {
            if (this.system['can'+suffix])
                this.option(title,glyph,'',()=>this.finish(()=>this.system['activate'+suffix]()));
        }
    }

    keyboard() {
        const current = this.inputSources.currentSource;
        for (const source of Object.values(this.inputSources.inputSources)) {
            this.option(source.displayName,'input-keyboard-symbolic',source.shortName,
                ()=>this.finish(()=>source.activate(true)),source===current);
        }
        this.settingsLink('Keyboard settings','keyboard');
    }

    mobileService() {
        return this.quick.menu?._grid?.get_children().find(item=>item.title==='GSConnect' && item.service);
    }

    phone() {
        const toggle = this.mobileService();
        if (toggle) {
            this.watch(toggle,'notify::checked',()=>this.refresh());
            this.watch(toggle,'notify::subtitle',()=>this.refresh());
            this.option('GSConnect','phone-symbolic',toggle.subtitle || (toggle.checked?'On':'Off'),
                ()=>flip(toggle),toggle.checked);
            for (const device of toggle.service.devices.filter(item=>item.connected && item.paired)) {
                this.pane.section(device.name);
                const actions = device.action_group;
                for (const [id,name,glyph] of [
                    ['ring','Ring phone','audio-volume-high-symbolic'],
                    ['share','Send files','document-send-symbolic'],
                    ['sms','Messages','mail-unread-symbolic'],
                ]) {
                    if (actions.has_action(id) && actions.get_action_enabled(id) && !actions.get_action_parameter_type(id))
                        this.option(name,glyph,'',()=>this.finish(()=>actions.activate_action(id,null)));
                }
            }
        }
        this.option('Mobile settings','preferences-system-symbolic','',()=>this.finish(()=>{
            const app = Gio.DesktopAppInfo.new('org.gnome.Shell.Extensions.GSConnect.Preferences.desktop');
            if (app) app.launch([],global.create_app_launch_context(0,-1));
            else launch(['gnome-extensions','prefs','gsconnect@andyholmes.github.io']);
        }));
    }

    more() {
        const airplane = this.controls.airplane;
        if (airplane?.visible) {
            this.watch(airplane,'notify::checked',()=>this.refresh());
            this.option('Airplane mode','airplane-mode-symbolic',airplane.checked?'On':'Off',
                ()=>flip(airplane),airplane.checked);
        }
        for (const key of ['vpn','mobile']) {
            const toggle = this.controls[key];
            if (toggle?.visible)
                this.option(connections[key][0],connections[key][1],toggle.subtitle,()=>this.go(key));
        }
        this.option('Keyboard','input-keyboard-symbolic',this.inputSources.currentSource?.displayName,()=>this.go('keyboard'));
        const mobile = this.mobileService();
        if (mobile || Main.extensionManager.lookup('gsconnect@andyholmes.github.io'))
            this.option('GSConnect','phone-symbolic',mobile?.subtitle,()=>this.go('phone'));
        this.option('System tray','view-grid-symbolic','',()=>this.pane.jump('tray'));
        this.option('Displays','video-display-symbolic','',()=>this.go('displays'));
        this.option('Sound output','audio-headphones-symbolic','',()=>this.go('output'));
        this.option('Additional GNOME controls','view-more-horizontal-symbolic','',
            ()=>this.owner.native(this.pane.bar,'quickSettings',this.pane.bar.quick));
    }

    settings() {
        this.option('System settings','preferences-system-symbolic','',()=>this.finish(()=>launch(['gnome-control-center'])));
        this.option('Luma settings','applications-system-symbolic','',()=>this.pane.preferences());
        this.option('Displays','video-display-symbolic','',()=>this.go('displays'));
        this.option('Sound','audio-volume-high-symbolic','',()=>this.go('output'));
        this.option('Power mode','battery-symbolic','',()=>this.go('profiles'));
        this.option('More controls','view-more-horizontal-symbolic','',()=>this.go('more'));
    }
}
