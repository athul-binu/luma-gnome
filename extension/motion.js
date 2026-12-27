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
        this.surface = panelSurface(pane.scale);
        const actor = pane.actor;
        actor.get_parent().insert_child_below(this.surface, actor);
    }

    restyle() {
        const {feed, slot, kind, artworkBackdrop} = this.pane;
        this.surface.restyle(feed, slot, kind === 'home' ? !artworkBackdrop.visible : !!kind);
    }

    capsule() {
        const {anchor, bar, scale} = this.pane;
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
            clockOpacity:this.pane.anchor.opacity};
    }

    setBounds([x, y, width, height]) {
        this.surface.set_position(x, y);
        this.surface.set_size(width, height);
        this.pane.bar.spread(width);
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
        this.restyle();
        this.surface.show();
        const {actor, scale} = this.pane;
        if (!St.Settings.get().enable_animations) {
            this.settle();
            return;
        }
        this.run(true, from ?? {bounds:this.capsule(), opacity:0, offset:(this.pane.bar.bottom ? 5 : -5) * scale,
            clockOpacity:this.pane.anchor.opacity});
        actor.get_parent().set_child_above_sibling(actor, null);
    }

    close(done) {
        this.run(false, this.snapshot(), done);
    }

    run(opening, from, done) {
        this.stop();
        const {actor, anchor, bar, scale, overlay} = this.pane;
        if (opening && bar.owner.settings.get_boolean('focus-blur') && Shell.BlurEffect && Shell.BlurMode) {
            this.blur = new Shell.BlurEffect({mode:Shell.BlurMode.ACTOR, brightness:1, radius:4*scale});
        }
        // Fade the compact clock into the expanding surface before revealing
        // the full-size controls. Both states share the same top edge.
        actor.get_parent().set_child_below_sibling(this.surface, overlay ? actor : bar.root);
        const progress = opening ? from.opacity / 255 : 1 - from.opacity / 255;
        const duration = Math.round(mix(opening ? OPEN_MS : CLOSE_MS, 95, progress));
        const timeline = new Clutter.Timeline({actor, duration});
        this.timeline = timeline;
        const draw = time => {
            const geometry = opening ? easeOut(time) : smooth(time);
            const content = opening ? smooth(clamp((time - .35) / .55)) : easeOut(clamp(time / .52));
            const to = opening ? this.panel() : this.capsule();
            if (!overlay) {
                const fade = opening ? easeOut(clamp(time / .24)) : smooth(clamp((time - .69) / .31));
                anchor.opacity = Math.round(mix(from.clockOpacity, opening ? 0 : 255, fade));
            }
            const bounds = from.bounds.map((value, i) => mix(value, to[i], geometry));
            this.setBounds(bounds);
            actor.opacity = Math.round(mix(from.opacity, opening ? 255 : 0, content));
            actor.translation_y = mix(from.offset, opening ? 0 : (bar.bottom ? 5 : -5)*scale, content);
            if (this.blur) {
                const radius = Math.round(4*scale*(1-actor.opacity/255));
                if (!radius) this.clearBlur();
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
        draw(0);
        timeline.connect('new-frame', () => draw(timeline.get_progress()));
        timeline.connect('completed', () => {
            this.timeline = null;
            if (opening) this.settle();
            else done();
        });
        timeline.start();
    }

    settle() {
        const {actor} = this.pane;
        this.clearBlur();
        this.pane.anchor.opacity = 0;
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
        if (this.surface.visible) {
            this.pane.anchor.opacity = 255;
            this.pane.bar.spread(0);
        }
        this.pane.actor.remove_clip();
        if (drop) this.surface.destroy();
        else this.surface.hide();
    }
}
