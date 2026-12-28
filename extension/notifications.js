import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {NotificationDestroyedReason, Urgency} from 'resource:///org/gnome/shell/ui/messageTray.js';
import {ClockMotion} from './motion.js';
import {fallback} from './serviceIcons.js';
import {after, box, button, cancel, center, icon, label, panelHost, prepareChildStyles, row, watchPanelHover} from './support.js';

const accounts = new Map([['whatsapp personal','personal'],['whatsapp business','business']]);

function line(text, style) {
    const node = label(text,style,{x_expand:true});
    node.clutter_text.single_line_mode = true;
    return node;
}

function present(item) {
    return item.source.notifications.includes(item.notification);
}

function expire(item) {
    if (present(item) && item.notification.isTransient)
        item.notification.destroy(NotificationDestroyedReason.EXPIRED);
}

// Observe requests GNOME has already accepted. Never block the whole tray.
// GNOME skips acknowledged items when it selects its next native banner.
export class NotificationPills {
    constructor(owner) {
        this.owner = owner;
        this.pending = [];
    }

    allowed(bar) {
        const {owner} = this;
        return owner.live && bar && !bar.dead && !bar.m.inFullscreen && !bar.clock.pressed &&
            !owner.pane && !owner.nativeMenu && !owner.retired.size &&
            !Main.overview.visible && !Main.sessionMode.isLocked && Main.sessionMode.hasNotifications &&
            !Main.messageTray._bannerBlocked && !Main.messageTray._busy &&
            !Main.layoutManager.primaryMonitor?.inFullscreen &&
            owner.notifications.get_boolean('show-banners') &&
            owner.settings.get_boolean('notification-previews');
    }

    route() {
        const tray = Main.messageTray;
        const queue = tray._notificationQueue;
        if (!Array.isArray(queue) || !queue.length || this.routing || tray._notification) return;
        const bar = this.owner.target();
        if (!this.allowed(bar)) return;
        this.routing = true;
        try {
            for (const notification of [...queue]) {
                const {source,urgency,actions} = notification;
                if (notification.acknowledged || urgency===Urgency.LOW) continue;
                // Leave system prompts and complex interactions to GNOME.
                if (urgency===Urgency.CRITICAL || notification.forFeedback ||
                    !source?.policy?.showBanners || source.policy.forceExpanded ||
                    actions?.length>3 || actions?.some(a=>typeof a.activate!=='function')) break;
                const item = {notification,source,bar};
                if (this.active?.item.notification === notification) this.active.destroy(false);
                if (!this.active && !this.owner.headset) {
                    this.show(item);
                } else if (!this.pending.some(other=>other.notification===notification)) {
                    this.pending.push(item);
                    if (this.pending.length>3) expire(this.pending.shift());
                }
                notification.acknowledged = true;
                notification.playSound();
            }
        } catch (error) {
            console.error(error);
        } finally {
            this.routing = false;
        }
    }

    next() {
        if (this.active || this.owner.headset) return;
        while (this.pending.length) {
            const item = this.pending.shift();
            if (present(item) && item.source.policy?.showBanners && this.allowed(item.bar)) {
                this.show(item);
                break;
            }
            expire(item);
        }
    }

    show(item) {
        const card = this.spare ?? new NotificationCard(this);
        this.spare = null;
        this.expiry = cancel(this.expiry);
        try {
            card.show(item);
            this.active = card;
        } catch (error) {
            card.dispose();
            throw error;
        }
    }

    remove(source, notification) {
        const matches = item=>item.source===source && (!notification || item.notification===notification);
        this.pending = this.pending.filter(item=>!matches(item));
        if (this.active && matches(this.active.item)) this.active.close(true);
    }

    clear() {
        const queued = this.pending.splice(0);
        this.active?.close(true);
        this.expiry = cancel(this.expiry);
        this.spare?.dispose();
        this.spare = null;
        for (const item of queued) expire(item);
    }
}

class NotificationCard {
    constructor(manager) {
        this.manager = manager;
        this.overlay = true;
        this.panel = box('lu-panel lu-notification',true);
        this.actor = panelHost(this.panel,{clip_to_allocation:true});
        this.symbol = new St.Icon({icon_size:36,y_align:center});
        this.name = line('','lu-notification-app');
        this.heading = line('','lu-notification-title');
        this.body = line('','lu-notification-body');
        const lines = box('lu-notification-lines',true,{x_expand:true,y_align:center});
        for (const node of [this.name,this.heading,this.body]) lines.add_child(node);
        const content = row(this.symbol,lines);
        content.x_expand = true;
        this.open = button('Notification',content,()=>this.activate(),'lu-notification-open');
        this.open.x_expand = true;
        this.dismiss = button('Hide notification',icon('window-close-symbolic',13),
            ()=>this.close(),'lu-side');
        this.dismiss.y_align = center;
        const summary = row(this.open,this.dismiss);
        summary.y_expand = true;
        this.panel.add_child(summary);
        watchPanelHover(this.actor, inside=>{
            this.pointerInside=inside;
            this.schedule();
        });
        Main.layoutManager.addTopChrome(this.actor,{affectsStruts:false});
    }

    activate() {
        const {item,account,manager} = this;
        if (!item || this.closing || !present(item)) return;
        this.destroy(false);
        if (account) {
            manager.owner.openWhatsApp(account);
            expire(item);
        } else manager.owner.activateNotice(item);
    }

    show(item) {
        this.pointerInside = false;
        this.item = item;
        const {bar,notification,source} = item;
        this.bar = bar;
        this.anchor = bar.clock;
        this.scale = bar.scale;
        this.closing = false;
        const owner = this.manager.owner;
        const account = accounts.get(source.title?.trim().toLowerCase());
        const notice = owner.notice(source,notification);
        const name = account ? 'WhatsApp '+(account==='business'?'Business':'Personal') : source.title;
        const heading = account ? 'New message' : notice.heading;
        const body = account ? '' : notice.body;
        const actions = account ? [] : notification.actions ?? [];
        const width = Math.min(380*this.scale,bar.m.width-20*this.scale);
        const height = ((body ? 96 : 78)+(actions.length ? 40 : 0))*this.scale;
        this.actor.set_position(bar.m.x+Math.round((bar.m.width-width)/2),bar.bottom ? bar.y+bar.h-height : bar.y);
        this.actor.set_size(width,height);
        this.account = account;
        this.symbol.fallback_gicon = account ? fallback('whatsapp') : null;
        this.symbol.gicon = account ? owner.serviceIcons.icons.whatsapp ?? this.symbol.fallback_gicon : notice.icon;
        this.name.text = name || 'Notification';
        this.heading.text = heading;
        this.body.text = body;
        this.body.visible = !!body;
        this.open.accessible_name = [name,heading,body].filter(Boolean).join(', ');
        if (actions.length) {
            const strip = this.actions = row();
            for (const action of actions) {
                const control = button(action.label,line(action.label,'lu-tab'),()=>{
                    if (this.closing || !present(item) || !notification.actions.includes(action)) return;
                    this.destroy(false);
                    action.activate();
                    expire(item);
                    this.manager.next();
                },'lu-btn');
                control.x_expand = true;
                strip.add_child(control);
            }
            this.panel.add_child(strip);
        }
        prepareChildStyles(this.panel);
        this.actor.show();
        this.motion ??= new ClockMotion(this);
        this.motion.surface.restyle(owner.feed,1);
        this.motion.open();
        this.schedule();
    }

    schedule() {
        this.timer = cancel(this.timer);
        if (this.closing || this.pointerInside) return;
        this.timer = after(this.manager.owner.settings.get_int('alert-duration'),()=>{
            this.timer = 0;
            this.close();
        });
    }

    close(instant=false) {
        this.timer = cancel(this.timer);
        if (instant || !St.Settings.get().enable_animations) this.destroy();
        else if (!this.closing) {
            this.closing = true;
            this.motion.close(()=>this.destroy());
        }
    }

    destroy(cleanup=true) {
        if (this.manager.active!==this) return;
        this.closing = true;
        this.timer = cancel(this.timer);
        this.manager.active = null;
        this.motion.hide(false);
        this.actor.hide();
        // Cache one empty layout, never a message, icon or action closure.
        const item = this.item;
        this.item = this.account = null;
        this.actions?.destroy();
        this.actions = null;
        this.symbol.gicon = null;
        this.name.text = this.heading.text = this.body.text = '';
        this.open.accessible_name = 'Notification';
        this.manager.spare = this;
        this.manager.expiry = after(12000,()=>{
            this.manager.expiry = 0;
            this.manager.spare = null;
            this.dispose();
        });
        if (cleanup) {
            expire(item);
            this.manager.next();
        }
    }

    dispose() {
        this.timer = cancel(this.timer);
        this.closing = true;
        this.motion?.hide(true);
        Main.layoutManager.removeChrome(this.actor);
        this.actor.destroy();
    }
}
