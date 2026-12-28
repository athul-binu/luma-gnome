import Clutter from 'gi://Clutter';
import St from 'gi://St';
import Shell from 'gi://Shell';
import {panelSurface} from './design.js';

const OPEN_MS = 260;
const CLOSE_MS = 200;
const mix = (from, to, progress) => from + (to - from) * progress;
const easeOut = progress => 1 - (1 - progress) ** 3;
const smooth = progress => progress * progress * (3 - 2 * progress);
const clamp = value => Math.max(0, Math.min(1, value));

export class ClockMotion {
    constructor(pane) {
        this.pane = pane;
        this.opaquePanel = ['flow','usage'].includes(pane.kind);
        this.surface = panelSurface(pane.scale);
        if (pane.overlay) {
            // A notification's dimensions are fixed for its lifetime. Paint
            // its background at full resolution once and transform only that
            // layer. Text and icons remain unscaled and are revealed by clip.
            this.texture = this.surface;
            this.surface = new St.Widget();
            this.surface.add_child(this.texture);
            this.surface.restyle = (...args)=>this.texture.restyle(...args);
        }
        const actor = pane.actor;
        actor.get_parent().insert_child_below(this.surface, actor);
    }

    get origin() {
        return this.pane.sidePill ?? this.pane.anchor;
    }

    capsule() {
        const {anchor, bar, scale} = this.pane;
        if (this.pane.sidePill) {
            const [x] = this.origin.get_transformed_position();
            return [x,bar.y,this.origin.width,bar.h];
        }
        const width = bar.shown ? anchor.width : 94*scale;
        return [bar.m.x + (bar.m.width-width)/2, bar.y, width, bar.h];
    }

    panel() {
        const {actor} = this.pane;
        return [actor.x, actor.y, actor.width, actor.height];
    }

    snapshot() {
        const {actor} = this.pane;
        const {x, y, width, height} = this.surface;
        return {bounds:[x, y, width, height], opacity:actor.opacity, offset:actor.translation_y,
            clockOpacity:this.origin.opacity};
    }

    setBounds([x, y, width, height]) {
        // Clutter rasterizes in whole device pixels. Avoid reallocating a
        // drawing area for subpixel changes near the end of the easing curve.
        const w = Math.round(width), h = Math.round(height);
        if (!this.pane.sidePill) x += (width-w)/2;
        if (this.pane.bar.bottom) y += height-h;
        if (this.lastX !== x || this.lastY !== y) {
            this.surface.set_position(x,y);
            this.lastX = x;
            this.lastY = y;
        }
        if (this.lastW === w && this.lastH === h) return;
        this.surface.set_size(w,h);
        if (this.texture) this.texture.set_scale(w/this.texture.width,h/this.texture.height);
        this.lastW = w;
        this.lastH = h;
        if (this.pane.sidePill) {
            const extra = this.pane.actor.width-this.origin.width;
            this.shiftNeighbors(extra>0 ? clamp((width-this.origin.width)/extra) : 1);
        } else this.pane.bar.spread(width);
    }

    // Move adjacent pills as a group when there is room. Fade covered
    // neighbors without relayout so the opening pill never moves its origin.
    planNeighbors() {
        this.lastShift = null;
        const {bar,actor,scale,slot} = this.pane;
        const rail = this.origin.get_parent();
        const [railX] = rail.get_transformed_position();
        const [clockX] = bar.clock.get_transformed_position();
        const gap = 7*scale;
        const limits = slot===0 ? [bar.m.x+gap,clockX-gap] :
            [clockX+bar.clock.width+gap,bar.m.x+bar.m.width-gap];
        const items = rail.get_children().filter(child=>child.visible && child!==this.origin);
        this.neighbors = [];
        for (const sign of [-1,1]) {
            const side = items.filter(child=>sign*(child.x-this.origin.x)>0);
            if (sign<0) side.reverse();
            if (!side.length) continue;
            const edge = child=>railX+child.x;
            const far = side.at(-1);
            const room = sign<0 ? edge(far)-limits[0] : limits[1]-edge(far)-far.width;
            while (side.length) {
                const near = side[0];
                const shift = sign<0 ? edge(near)+near.width+gap-actor.x :
                    actor.x+actor.width+gap-edge(near);
                if (shift<=0) break;
                if (shift<=room) {
                    for (const child of side) this.neighbors.push({child,dx:sign*shift});
                    break;
                }
                this.neighbors.push({child:side.shift(),dx:0,fade:true});
            }
        }
    }

    shiftNeighbors(progress) {
        if (this.lastShift === progress) return;
        this.lastShift = progress;
        for (const {child,dx,fade} of this.neighbors ?? []) {
            if (fade) {
                child.opacity = Math.round(255*(1-smooth(clamp(progress*2))));
                if (!child.opacity) child.set_clip(0,0,0,0);
                else if (child.has_clip) child.remove_clip();
            } else child.translation_x = dx*progress;
        }
    }

    place() {
        if (!this.timeline) this.setBounds(this.panel());
    }

    contains(x, y) {
        if (!this.timeline) return true;
        const bounds = this.surface;
        return x >= bounds.x && x < bounds.x + bounds.width &&
            y >= bounds.y && y < bounds.y + bounds.height;
    }

    open(from) {
        this.lastW = null;
        if (this.texture) {
            const {width,height} = this.pane.actor;
            this.texture.set_size(width,height);
        }
        if (this.pane.sidePill) {
            this.planNeighbors();
        } else {
            const {bar} = this.pane;
            bar.clockMotion = this;
            if (bar.clock.get_transition('width')) {
                bar.clock.remove_transition('width');
                bar.clock.width = bar.clockWidth;
            }
        }
        this.surface.show();
        const {actor, scale} = this.pane;
        if (!St.Settings.get().enable_animations) {
            this.settle();
            return;
        }
        this.run(true, from ?? {bounds:this.capsule(), opacity:0, offset:(this.pane.bar.bottom ? 5 : -5) * scale,
            clockOpacity:this.origin.opacity});
        actor.get_parent().set_child_above_sibling(actor, null);
    }

    close(done) {
        this.run(false, this.snapshot(), done);
    }

    // Only the morph owns the pill width while closing. When music starts,
    // ease the remaining distance from the last painted width to the new one.
    retarget(width) {
        if (!this.returning) return true;
        if (width > this.lastW || this.returning.progress >= .94) {
            this.deferred = true;
            return false;
        }
        this.returning.start = this.lastW;
        this.returning.at = this.returning.progress;
        this.returning.width = width;
        return true;
    }

    run(opening, from, done) {
        this.stop();
        const {actor, bar, scale, overlay, sidePill} = this.pane;
        const anchor = this.origin;
        if (opening && bar.owner.settings.get_boolean('focus-blur') && Shell.BlurEffect && Shell.BlurMode) {
            this.blur = new Shell.BlurEffect({mode:Shell.BlurMode.ACTOR, brightness:1, radius:3*scale});
        }
        // Fade the compact clock into the expanding surface before revealing
        // the full-size controls. Both states share the same top edge.
        actor.get_parent().set_child_below_sibling(this.surface, sidePill || !bar.shown ? actor : bar.root);
        const progress = opening ? from.opacity / 255 : 1 - from.opacity / 255;
        const duration = Math.round(mix(opening ? OPEN_MS : CLOSE_MS, 95, progress));
        const timeline = new Clutter.Timeline({actor, duration});
        this.timeline = timeline;
        const to = opening ? this.panel() : this.capsule();
        const bounds = from.bounds.slice();
        if (!opening && !sidePill && bar.shown)
            this.returning = {start:from.bounds[2],width:to[2],at:0,progress:0};
        const staged = opening && !!this.pane.staged;
        const draw = (time, reveal = true) => {
            if (staged && reveal) this.pane.revealRows(time);
            const geometry = opening ? easeOut(time) : smooth(overlay ? clamp((time-.06)/.94) : time);
            const content = overlay
                ? smooth(clamp(opening ? (time-.2)/.58 : (time-.04)/.64))
                : opening ? smooth(clamp((time - .10) / .62)) : easeOut(clamp(time / .52));
            // Size changes from live content are allowed without querying
            // transformed stage coordinates or allocating new arrays per frame.
            if (opening) {
                to[0]=actor.x; to[1]=actor.y; to[2]=actor.width; to[3]=actor.height;
            }
            const fade = overlay
                ? smooth(clamp(opening ? time/.39 : (time-.4)/.36))
                : opening ? easeOut(clamp(time / .24)) : smooth(clamp((time - .69) / .31));
            anchor.opacity = Math.round(mix(from.clockOpacity, opening ? 0 : 255, fade));
            if (overlay && bar.shown)
                this.surface.opacity = Math.round(255*smooth(clamp(opening ? time/.22 : (1-time)/.26)));
            for (let i=0;i<4;i++) bounds[i] = mix(from.bounds[i],to[i],geometry);
            if (staged) {
                // Row allocations arrive over several frames. Accelerate the
                // vertical reveal after the horizontal motion has begun.
                const vertical = easeOut(time * (.5 + .5*time));
                bounds[3] = mix(from.bounds[3],Math.max(from.bounds[3],to[3]),vertical);
                bounds[1] = bar.bottom ? bar.y+bar.h-bounds[3] : bar.y;
            }
            if (this.returning) {
                const r = this.returning;
                r.progress = geometry;
                bounds[2] = mix(r.start,r.width,(geometry-r.at)/(1-r.at));
                bounds[0] = bar.m.x+(bar.m.width-bounds[2])/2;
            }
            this.setBounds(bounds);
            actor.opacity = Math.round(mix(from.opacity, opening ? 255 : 0, content));
            // Flow and AI limits paint their own rounded, opaque backgrounds.
            if (this.opaquePanel) this.surface.opacity = 255-Math.max(0,actor.opacity-204)*5;
            actor.translation_y = mix(from.offset, opening ? 0 : (bar.bottom ? 5 : -5)*scale, content);
            if (this.blur) {
                const radius = Math.round(3*scale*(1-actor.opacity/195));
                if (radius<=0) this.clearBlur();
                else if (actor.opacity > 0) {
                    if (!this.blur.get_actor()) actor.add_effect(this.blur);
                    if (radius !== this.blur.radius) this.blur.radius = radius;
                }
            }
            const [x, y, width, height] = bounds;
            // Reveal the content within the expanding surface. Its layout and
            // text size stay fixed, and only this panel has a frame callback.
            actor.set_clip(x - actor.x, y - actor.y - actor.translation_y, width, height);
        };
        draw(0, false);
        // The first tick is normally at zero. Move the pill a little on that
        // paint, before asking St to lay out any of the cold content.
        const lead = staged ? 6 : 0;
        let displayed = 0;
        timeline.connect('new-frame', (_timeline, elapsed) => {
            // Ease through a missed frame visually. Leave Clutter's clock
            // running so dropped frames never extend the opening deadline.
            if (opening && !overlay) {
                const gap = elapsed - displayed;
                const step = Math.max(18, gap * .23);
                // The visual lag cannot exceed the time left in the opening.
                const remaining = duration - elapsed;
                displayed = Math.max(Math.min(elapsed, displayed + step), elapsed - remaining);
            } else displayed = elapsed;
            draw(mix(lead / duration, 1, displayed / duration), elapsed > 0);
        });
        timeline.connect('completed', () => {
            this.timeline = null;
            if (opening) this.settle();
            else done();
        });
        timeline.start();
    }

    settle() {
        if (this.pane.staged) this.pane.revealRows(1);
        const {actor} = this.pane;
        this.clearBlur();
        this.origin.opacity = 0;
        this.surface.opacity = this.opaquePanel ? 0 : 255;
        actor.remove_clip();
        actor.opacity = 255;
        actor.translation_y = 0;
        this.place();
        actor.get_parent().set_child_below_sibling(this.surface, actor);
    }

    stop() {
        this.clearBlur();
        this.timeline?.stop();
        this.timeline = null;
    }

    clearBlur() {
        if (!this.blur) return;
        if (this.blur.get_actor()) this.pane.actor.remove_effect(this.blur);
        this.blur = null;
    }

    hide(drop) {
        this.stop();
        const {bar} = this.pane;
        this.returning = null;
        if (bar.clockMotion===this) {
            bar.clockMotion = null;
            if (this.deferred && !bar.dead && bar.owner.live) bar.updateTime();
        }
        this.deferred = false;
        if (this.surface.visible) {
            this.origin.opacity = 255;
            if (this.pane.sidePill) this.shiftNeighbors(0);
            else this.pane.bar.spread(0);
        }
        this.pane.actor.remove_clip();
        this.neighbors = null;
        if (drop) this.surface.destroy();
        else this.surface.hide();
    }
}
