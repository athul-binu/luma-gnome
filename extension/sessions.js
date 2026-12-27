import Clutter from 'gi://Clutter';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {after,box,button,cancel,center,icon,label,row} from './support.js';
import {begin,durationText,expire,pauseResume,remaining} from './productivity.js';

const kinds = ['countdown','focus'];
const glyph = {countdown:'alarm-symbolic',focus:'weather-clear-night-symbolic'};
const names = {countdown:'Timer',focus:'Focus'};
const settings = {quiet:'focus-quiet',autoBreak:'focus-break',sound:'timer-sound'};
const minute = 60000;
const mid = {x_align:center,y_align:center};
const play = 'media-playback-start-symbolic';
const pause = 'media-playback-pause-symbolic';
const banners = 'show-banners';
let suspended = null;

export class Sessions {
    constructor(owner, saved) {
        this.owner = owner;
        const state = saved ?? suspended;
        suspended = null;
        this.runs = state?.runs ?? {};
        this.last = state?.last ?? 'countdown';
        this.override = state?.override ?? false;
        this.minutes = {countdown:owner.settings.get_int('timer-minutes'),focus:owner.settings.get_int('focus-minutes')};
        for (const [key,setting] of Object.entries(settings)) this[key] = owner.settings.get_boolean(setting);
        this.changed = owner.notifications.connect('changed::show-banners',()=>{
            if (this.requested && owner.notifications.get_boolean(banners)) {
                // A user override in Flow or Settings always wins.
                this.muted = false;
                this.override = true;
                this.owner.pane?.sessionView?.refresh();
            }
        });
        this.tick(true);
    }

    snapshot() {
        return {runs:this.runs,last:this.last,override:this.override};
    }

    get current() {
        return this.runs[this.last] ? this.last : kinds.find(k=>this.runs[k]);
    }

    name(key) { return this.runs[key]?.rest ? 'Break' : names[key]; }
    text(key) {
        const run = this.runs[key];
        return durationText(run ? remaining(run,Date.now()) : this.minutes[key]*minute);
    }

    duration(key,n) {
        if (this.runs[key]) return;
        this.minutes[key] = Math.max(1,Math.min(99,n));
        this.owner.settings.set_int(key==='focus'?'focus-minutes':'timer-minutes',this.minutes[key]);
        this.owner.pane?.sessionView?.refresh();
    }

    option(key) {
        this[key] = !(this[key] && !(key==='quiet' && this.override));
        if (key==='quiet') this.override = false;
        this.owner.settings.set_boolean(settings[key],this[key]);
        this.tick(true);
    }

    toggle(key) {
        const now = Date.now();
        if (this.runs[key]) pauseResume(this.runs[key],now);
        else {
            this.runs[key] = begin(this.minutes[key]*minute,now);
            if (key==='focus') this.override = false;
        }
        this.last = key;
        this.tick(true);
    }

    end(key) {
        delete this.runs[key];
        this.tick(true);
    }

    quietMode(wanted) {
        if (!!wanted===this.requested) return;
        this.requested = !!wanted;
        const prefs = this.owner.notifications;
        if (wanted && !this.muted && prefs.get_boolean(banners)) {
            this.original = prefs.get_user_value(banners);
            this.muted = prefs.set_boolean(banners,false);
        } else if (!wanted && this.muted) {
            this.muted = false;
            if (prefs.get_boolean(banners)) return;
            if (this.original) prefs.set_value(banners,this.original);
            else prefs.reset(banners);
        }
    }

    tick(changed=false) {
        this.source = cancel(this.source);
        const now = Date.now();
        const events = expire(this.runs,now,this.autoBreak);
        if (!this.runs.focus) this.override = false;
        const f = this.runs.focus;
        this.quietMode(f && !f.rest && !f.paused && this.quiet && !this.override);
        changed ||= events.length>0;
        for (const bar of this.owner.bars) {
            if (changed) bar.updateTime();
            else if (bar.shown && !bar.clockMotion) bar.sessionClock.update();
        }
        const panel = this.owner.pane;
        panel?.sessionView?.refresh();
        panel?.refreshSessions?.();
        const messages = {countdown:'Time’s up',focus:'Focus complete',break:'Focus complete · 5 minute break',rested:'Break complete'};
        for (const event of events) {
            if (event==='countdown' && this.sound && this.owner.notifications.get_boolean(banners) && !Main.sessionMode.isLocked) {
                try { global.display.get_sound_player().play_from_theme('alarm-clock-elapsed','Luma timer',null); }
                catch (e) { console.warn('Luma timer sound',e.message); }
            }
            Main.notify('Luma',messages[event]);
        }
        // No repeating sources while idle or paused. A delayed callback never
        // counts missed seconds as extra time.
        const delays = Object.values(this.runs).filter(r=>!r.paused).map(r=>((r.end-now-1)%1000)+1);
        if (delays.length) this.source = after(Math.max(10,Math.min(...delays)),()=>{
            this.source = 0;
            this.tick();
        });
    }

    destroy(reloading) {
        this.source = cancel(this.source);
        this.owner.notifications.disconnect(this.changed);
        if (!reloading && Main.sessionMode.isLocked) suspended = this.snapshot();
        this.quietMode(false);
    }
}

function progress(area,sessions,key,dial) {
    const cr = area.get_context();
    try {
        const [w,h] = area.get_surface_size();
        const run = sessions.runs[key];
        const fraction = run ? remaining(run,Date.now())/run.duration : 1;
        const line = dial ? 4*w/166 : 2*h/35;
        const r = (h-line)/2;
        if (w<line || r<=0) return;
        if (dial) cr.arc(w/2,h/2,r,-Math.PI/2,Math.PI*1.5);
        else {
            cr.moveTo(w/2,line/2);
            cr.arc(w-h/2,h/2,r,-Math.PI/2,Math.PI/2);
            cr.arc(h/2,h/2,r,Math.PI/2,Math.PI*1.5);
            cr.closePath();
        }
        cr.setLineWidth(line);
        cr.setSourceRGBA(1,1,1,.14);
        cr.strokePreserve();
        if (!fraction) return;
        const length = 2*Math.PI*r + 2*Math.max(0,w-h);
        cr.setDash([length*fraction,length],0);
        if (key==='focus') cr.setSourceRGB(.79,.68,1);
        else cr.setSourceRGB(1,.73,.40);
        cr.stroke();
    } finally { cr.$dispose(); }
}

export class SessionClock {
    constructor(bar,normal) {
        this.sessions = bar.owner.sessions;
        this.normal = normal;
        this.host = new St.Widget({layout_manager:new Clutter.BinLayout(),x_expand:true,y_expand:true});
        this.host.add_child(normal);
        this.bar = bar;
    }

    build() {
        const {sessions:s,bar} = this;
        const rim = this.rim = new St.DrawingArea({x_expand:true,y_expand:true});
        rim.connect('repaint',area=>progress(area,s,this.key,false));
        this.host.add_child(rim);
        this.symbol = icon(glyph.countdown,16);
        this.name = label('','lu-session-name',{x_expand:true});
        this.time = label('','lu-session-time');
        this.other = button('Switch session',icon(glyph.focus,14),()=>{
            s.last = this.key==='focus'?'countdown':'focus';
            s.tick(true);
        },'lu-session-control');
        this.toggle = button('Pause',icon(pause,14),()=>s.toggle(this.key),'lu-session-control');
        const today = button('Open Today',icon('pan-down-symbolic',14),()=>bar.owner.open(bar,'home',bar.clock),'lu-session-control');
        this.strip = row(this.symbol,this.name,this.time,this.other,this.toggle,today);
        this.strip.style_class = 'lu-session-strip';
        this.strip.y_align = center;
        this.strip.x_expand = true;
        this.host.add_child(this.strip);
    }

    sync(key) {
        if (!key && !this.strip) return;
        if (!this.strip) this.build();
        const s = this.sessions;
        this.key = key;
        this.normal.visible = !key;
        this.strip.visible = this.rim.visible = !!key;
        if (!key) return;
        const other = key==='focus'?'countdown':'focus';
        this.other.visible = !!s.runs[other];
        this.other.child.icon_name = glyph[other];
        this.other.accessible_name = 'Show '+s.name(other);
        this.symbol.icon_name = glyph[key];
        this.name.text = s.runs[key].paused ? 'Paused' : s.name(key);
        this.symbol.style = this.name.style = key==='focus'?'color:#c8acff;':'color:#ffb965;';
        this.toggle.child.icon_name = s.runs[key].paused ? play : pause;
        this.toggle.accessible_name = (s.runs[key].paused?'Resume ':'Pause ')+s.name(key);
        this.update();
    }

    update() {
        if (!this.key || !this.sessions.runs[this.key]) return;
        this.time.text = this.sessions.text(this.key);
        this.rim.queue_repaint();
    }
}

export function sessionTiles(pane) {
    const s = pane.owner.sessions;
    const pair = row();
    const updates = [];
    for (const key of kinds) {
        const tile = box('lu-session-tile lu-'+key,true,{x_expand:true});
        tile.width = 157*pane.scale;
        const open = ()=>pane.jump(key);
        const info = row(icon(glyph[key],16),label(names[key],'lu-tab'));
        info.style_class = 'lu-session-heading';
        const heading = button(names[key],info,open,'lu-session-open');
        const value = label('','lu-session-big');
        const detail = button(names[key]+' controls',value,open,'lu-session-value');
        detail.x_expand = true;
        detail.x_align = heading.x_align = Clutter.ActorAlign.START;
        const action = button('Start',icon(play,15),()=>{
            const starting = !s.runs[key];
            if (starting) pane.owner.close();
            s.toggle(key);
        },'lu-session-play');
        const bottom = row(detail,action);
        tile.add_child(heading);
        tile.add_child(bottom);
        pair.add_child(tile);
        updates.push(()=>{
            const run = s.runs[key];
            const running = run && !run.paused;
            info.last_child.text = s.name(key);
            value.text = s.text(key);
            action.child.icon_name = running ? pause : play;
            action.accessible_name = (running?'Pause ':run?'Resume ':'Start ')+s.name(key);
        });
    }
    pane.refreshSessions = ()=>updates.forEach(update=>update());
    pane.refreshSessions();
    pane.content.add_child(pair);
}

export class SessionView {
    constructor(pane) {
        this.pane = pane;
        this.s = pane.owner.sessions;
        this.key = pane.kind;
        pane.content.add_style_class_name('lu-'+this.key);
        this.refresh();
    }

    refresh() {
        const {s,key,pane} = this;
        const run = s.runs[key];
        const phase = !run?'idle':run.rest?'rest':'active';
        if (this.phase!==phase) {
            this.phase = phase;
            this.draw(run);
        }
        pane.title.text = s.name(key);
        this.digits.text = s.text(key);
        this.status.text = !run?'Minutes':run.paused?'Paused':run.rest?'Take a break':key==='focus'?'Focusing':'Remaining';
        this.ring.queue_repaint();
        if (run) {
            this.primary.child.first_child.icon_name = run.paused ? play : pause;
            this.primary.child.last_child.text = this.primary.accessible_name = run.paused?'Resume':'Pause';
        } else {
            for (const [n,choice] of this.presets) choice.checked = n===s.minutes[key];
            this.minus.reactive = s.minutes[key]>1;
            this.plus.reactive = s.minutes[key]<99;
        }
        for (const [option,toggle] of this.options) {
            toggle.checked = s[option] && !(option==='quiet' && s.override);
            const knob = toggle.child.last_child.first_child;
            knob.translation_x = (toggle.checked?7:-7)*pane.scale;
            toggle.accessible_name = toggle.child.get_child_at_index(1).text + (toggle.checked?', on':', off');
        }
    }

    draw(run) {
        const {s,key,pane} = this;
        const host = pane.content;
        host.destroy_all_children();
        this.options = [];
        const face = box('lu-session-face',false,{x_align:center});
        const step = n=>button(n<0?'Subtract a minute':'Add a minute',icon(n<0?'list-remove-symbolic':'list-add-symbolic',17),
            ()=>s.duration(key,s.minutes[key]+n),'lu-session-step');
        if (!run) face.add_child(this.minus=step(-1));
        const dial = new St.Widget({layout_manager:new Clutter.BinLayout(),width:166*pane.scale,height:166*pane.scale});
        this.ring = new St.DrawingArea({x_expand:true,y_expand:true});
        this.ring.connect('repaint',area=>progress(area,s,key,true));
        dial.add_child(this.ring);
        const inside = box('lu-stack',true,mid);
        const symbol=icon(glyph[key],19);
        symbol.x_align=center;
        inside.add_child(symbol);
        this.digits = label('','lu-session-digits');
        this.status = label('','lu-legend',mid);
        inside.add_child(this.digits);
        inside.add_child(this.status);
        dial.add_child(inside);
        face.add_child(dial);
        if (!run) {
            face.add_child(this.plus=step(1));
            this.plus.y_align = this.minus.y_align = center;
        }
        host.add_child(face);
        this.presets = [];
        if (!run) {
            const picks = box('lu-presets');
            for (const n of key==='focus'?[15,25,45,60]:[1,5,10,15,30]) {
                const choice = button(n+' minutes',label(n+'m'),()=>s.duration(key,n),'lu-session-preset');
                choice.x_expand = true;
                picks.add_child(choice);
                this.presets.push([n,choice]);
            }
            host.add_child(picks);
        }
        const settings = box('lu-session-settings',true);
        const option = (id,name,symbol)=>{
            const knob = new St.Widget({style_class:'lu-knob',x_align:center,y_align:center});
            const track = new St.Bin({style_class:'lu-switch',child:knob,y_align:center});
            const toggle = button(name,row(icon(symbol,16),label(name,'lu-tab',{x_expand:true}),track),
                ()=>s.option(id),'lu-session-option');
            toggle.child.width=296*pane.scale;
            this.options.push([id,toggle]);
            settings.add_child(toggle);
        };
        if (key==='countdown') option('sound','Sound when finished','audio-volume-high-symbolic');
        else if (!run?.rest) {
            option('quiet','Do Not Disturb','notifications-disabled-symbolic');
            option('autoBreak','5 min break after focus','alarm-symbolic');
        }
        if (this.options.length) host.add_child(settings);
        else settings.destroy();
        const actions = row();
        if (run) {
            const end = button('End',row(icon('media-playback-stop-symbolic',15),label('End')),()=>{
                pane.owner.close();
                s.end(key);
            },'lu-btn');
            end.x_expand = true;
            actions.add_child(end);
        }
        const title = run?'Pause':'Start '+names[key].toLowerCase();
        this.primary = button(title,row(icon(play,16),label(title)),()=>{
            if (!run) pane.owner.close();
            s.toggle(key);
        },'lu-session-primary');
        this.primary.x_expand = true;
        actions.add_child(this.primary);
        host.add_child(actions);
    }
}
