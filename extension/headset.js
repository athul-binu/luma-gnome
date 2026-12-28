import Gio from 'gi://Gio';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {after, animate, box, cancel, center, label, panelHost, prepareChildStyles} from './support.js';
import {batteryMeter} from './design.js';
import {ClockMotion} from './motion.js';

const assets = Gio.File.new_for_uri(import.meta.url).get_parent().get_child('assets');
const earbuds = new Gio.FileIcon({file: assets.get_child('earbuds.png')});
const iem = new Gio.FileIcon({file: assets.get_child('iem.png')});

function cell(name, percent) {
    const item = box('lu-headset-cell');
    item.add_child(label(name, 'lu-caption'));
    item.add_child(batteryMeter(percent));
    item.add_child(label(percent + '%'));
    return item;
}

export class HeadsetCard {
    constructor(bar, device) {
        this.bar = bar;
        this.id = device.id;
        this.anchor = bar.clock;
        this.feed = bar.owner.feed;
        this.slot = 1;
        this.overlay = true;
        this.scale = bar.scale;
        this.levels = {};
        const width = Math.min(316 * bar.scale, bar.m.width - 16 * bar.scale);
        const panel = box('lu-panel lu-headset');
        this.actor = panelHost(panel, {
            x:bar.m.x + Math.round((bar.m.width-width)/2), y:bar.bottom ? bar.y + bar.h - 122*bar.scale : bar.y,
            width, height:122 * bar.scale, clip_to_allocation:true,
        });
        panel.add_child(new St.Icon({gicon:device.connection ? iem : earbuds, icon_size:76, y_align:center}));
        const info = box('lu-headset-info', true, {x_expand:true, y_align:center});
        info.add_child(label('Connected', 'lu-headset-status'));
        const name = label(device.name, 'lu-headset-name', {width:width - 129*bar.scale});
        name.clutter_text.single_line_mode = true;
        info.add_child(name);
        this.readings = box('lu-headset-info', true);
        if (device.connection) this.readings.add_child(label(device.connection, 'lu-caption'));
        info.add_child(this.readings);
        panel.add_child(info);
        this.actor.connect('button-press-event', () => {
            this.close();
            return true;
        });
        prepareChildStyles(panel);
        this.actor.show();
        Main.layoutManager.addTopChrome(this.actor, {affectsStruts:false});
        this.motion = new ClockMotion(this);
        this.motion.surface.restyle(this.feed, this.slot);
        this.motion.open();
        this.timer = after(5500, () => {
            this.timer = 0;
            this.close();
        });
    }

    update(data) {
        if (this.closing) return;
        if (data.battery !== undefined && (this.levels.left !== undefined || this.levels.right !== undefined))
            return;
        for (const key of ['left','right','case','battery']) {
            if (Number.isInteger(data[key]) && data[key] >= 0 && data[key] <= 100)
                this.levels[key] = data[key];
        }
        const {left, right, battery} = this.levels;
        this.readings.destroy_all_children();
        const buds = box('lu-headset-levels');
        if (left !== undefined) buds.add_child(cell('L', left));
        if (right !== undefined) buds.add_child(cell('R', right));
        if (left === undefined && right === undefined && battery !== undefined)
            buds.add_child(cell('Battery', battery));
        if (buds.get_n_children()) this.readings.add_child(buds);
        if (this.levels.case !== undefined) this.readings.add_child(cell('Case', this.levels.case));
        if (this.readings.mapped && St.Settings.get().enable_animations) {
            this.readings.opacity = 0;
            this.readings.translation_y = 3 * this.scale;
            animate(this.readings, 150, {opacity:255, translation_y:0});
        }
    }

    close(instant = false) {
        this.timer = cancel(this.timer);
        if (instant || !St.Settings.get().enable_animations) {
            this.destroy();
        } else if (!this.closing) {
            this.closing = true;
            this.motion.close(() => this.destroy());
        }
    }

    destroy() {
        this.motion.hide(true);
        Main.layoutManager.removeChrome(this.actor);
        this.actor.destroy();
        this.anchor.opacity = 255;
        this.bar.owner.headset = null;
        this.bar.owner.notices.next();
    }
}
