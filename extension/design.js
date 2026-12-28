import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import {fallback,resolveServices} from './serviceIcons.js';
import Cairo from 'cairo';
import {animate,box,center,icon,label} from './support.js';

export const chartTones = {cpu:'#655ce5',gpu:'#359db5',ram:'#b98c37'};
const chipFills = {
    cpu:[0x68b9ff,0x287fd8],
    gpu:[0xf797db,0xd164bd],
    ram:[0xbe9dff,0x9771e7],
};
const tau = 2*Math.PI;
// Keep the compact bar, open panels and notifications on the same icon set.
export class ServiceIcons {
    constructor() {
        this.actors = new Map();
        this.icons = {};
        this.apps = Shell.AppSystem.get_default();
        this.theme = new St.IconTheme();
        this.refresh();
    }

    refresh() {
        this.pending?.cancel();
        const cancel = this.pending = new Gio.Cancellable();
        resolveServices(this.apps.get_installed(), name => !!this.theme.lookup_icon(name,24,0), cancel)
            .then(icons => {
                if (cancel.is_cancelled()) return;
                this.icons = icons;
                for (const [actor,key] of this.actors) actor.gicon = icons[key];
            }).catch(error => { if (!cancel.is_cancelled()) console.error(error); });
    }

    create(key, size) {
        const backup = fallback(key);
        const actor = new St.Icon({gicon:this.icons[key] ?? backup, fallback_gicon:backup,
            icon_size:size, y_align:center});
        this.actors.set(actor,key);
        actor.connect('destroy',()=>this.actors.delete(actor));
        return actor;
    }

    destroy() {
        this.pending?.cancel();
        this.actors.clear();
    }
}

export function batteryReading(percent, plugged, light = false) {
    const colors = light ? ['#172030','#537600','#bf332f'] : ['#f7faff','#c2fa42','#ff6661'];
    const [normal, external, low] = colors;
    const tint = plugged ? external : percent <= 20 ? low : normal;
    const group = box('',false,{style:'spacing: 4px;',y_align:center});
    group.add_child(drawing(20,20,cr=>{
        dialArc(cr,10,8,2.5,percent,tint,.2,normal);
        ink(cr,tint);
        if (plugged) {
            cr.moveTo(11.6,4.7);
            cr.lineTo(6.6,10.8);
            cr.lineTo(9.6,10.8);
            cr.lineTo(8.4,15.3);
            cr.lineTo(13.6,9);
            cr.lineTo(10.6,9);
            cr.closePath();
        } else {
            cr.arc(10,10,1.8,0,tau);
        }
        cr.fill();
    }));
    group.add_child(label(percent+'%','',{style:'font-size: 13px; font-weight: 700;'}));
    return group;
}

export function batteryMeter(percent) {
    return drawing(23,12,cr=>{
        ink(cr,'#ffffff',.65);
        cr.setLineWidth(1);
        rounded(cr,.5,.5,19,11,3);
        cr.stroke();
        rounded(cr,21,4,2,4,1);
        cr.fill();
        if (percent > 0) {
            ink(cr,percent <= 15 ? '#ff997f' : '#e8f9ff');
            rounded(cr,2,2,Math.max(1,16*percent/100),8,1.7);
            cr.fill();
        }
    });
}

function tint(rgb, base, amount) {
    const mean = rgb.reduce((a,b)=>a+b)/3;
    return rgb.map((v,i)=>Math.round(Math.max(3,Math.min(100,base[i]+amount*(.32*mean+1.15*(v-mean)))))).join(',');
}

const wallpaperTint = (feed,slot) => feed.get('palette')?.[slot] ?? [87,107,164];

// Use the wallpaper's blurred upper band, sampled once by the worker. No
// framebuffer reads or continuously redrawn backdrop effects on moving windows.
export function glass(widget,feed,slot,kind='bar') {
    const rgb = (kind==='media' && feed.get('art')?.accent) ||
        wallpaperTint(feed,slot);
    const top = tint(rgb,[13,14,18],.44);
    const bottom = tint(rgb,[6,7,10],.16);
    const style = 'background-gradient-direction: vertical; background-gradient-start: rgba('+top+','+
        '.96); background-gradient-end: rgba('+bottom+',.985);';
    if (widget.style !== style) widget.style = style;
}

function ink(cr, color, alpha=1) {
    const n = parseInt(color.slice(1),16);
    cr.setSourceRGBA((n>>16)/255,((n>>8)&255)/255,(n&255)/255,alpha);
}
export function rounded(cr,x,y,w,h,r) {
    r = Math.min(r,w/2,h/2);
    cr.newPath();
    cr.arc(x+w-r,y+r,r,-Math.PI/2,0);
    cr.arc(x+w-r,y+h-r,r,0,Math.PI/2);
    cr.arc(x+r,y+h-r,r,Math.PI/2,Math.PI);
    cr.arc(x+r,y+r,r,Math.PI,Math.PI*1.5);
    cr.closePath();
}

export function panelSurface(scale) {
    const surface = new St.DrawingArea({x_expand:true,y_expand:true});
    const base = [3,4,6].map(value=>value/255);
    let color;
    let gradient;
    let homeLight;
    surface.restyle = (feed,slot,mesh = null)=>{
        const next = tint(wallpaperTint(feed,slot),[13,16,19],.33);
        if (next === color && mesh === (homeLight?.name ?? null)) return;
        homeLight = mesh ? greetingTexture(mesh) : null;
        color = next;
        // A normalized gradient is reusable at every size during the morph.
        const top = color.split(',').map(value=>Number(value)/255);
        gradient = new Cairo.LinearGradient(0,0,0,1);
        const shoulder = base.map((value,i)=>value+(top[i]-value)*.43);
        gradient.addColorStopRGB(0,...top);
        gradient.addColorStopRGB(.27,...shoulder);
        gradient.addColorStopRGB(.61,...base);
        gradient.addColorStopRGB(1,...base);
        surface.queue_repaint();
    };
    surface.connect('repaint',area=>{
        const [w,h] = area.get_surface_size();
        if (!gradient || !w || !h) return;
        const cr = area.get_context();
        try {
            rounded(cr,0,0,w,h,25*scale);
            cr.clip();
            const amount = homeLight ? Math.min(1,Math.max(0,(h/scale-42)/280)) : 0;
            if (amount<1) {
                cr.save();
                cr.scale(w,h);
                cr.setSource(gradient);
                cr.paint();
                cr.restore();
            }
            if (homeLight && h > 42*scale) {
                cr.scale(w/homeLight.width,h/homeLight.height);
                cr.setSource(homeLight.pattern);
                cr.paintWithAlpha(amount);
            }
        } finally { cr.$dispose(); }
    });
    return surface;
}

function drawing(width,height,paint,flex=false) {
    const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
    const item = new St.DrawingArea({width:width*scale,height:height*scale,y_align:center,x_expand:flex});
    item.connect('repaint',area=>{
        const [w,h] = area.get_surface_size();
        const cr = area.get_context();
        try {
            cr.scale(flex ? scale : w/width,h/height);
            cr.setLineCap(1);
            cr.setLineJoin(1);
            paint(cr,flex ? w/scale : width,height);
        } finally {cr.$dispose();}
    });
    return item;
}

export function chip(key) {
    const [top, bottom] = key === 'ram' ? [4, 16] : [1, 19];
    const fill = new Cairo.LinearGradient(0, top, 0, bottom);
    chipFills[key].forEach((color, stop) => {
        fill.addColorStopRGB(stop, (color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255);
    });
    return drawing(20,20,cr=>{
        cr.setSource(fill);
        if (key==='ram') {
            rounded(cr,1,4,18,10.6,2); cr.fill();
            for(let i=3;i<18;i+=2.7) cr.rectangle(i,14,1.6,2.8);
            cr.fill();
            ink(cr,'#211730');
            for(let i=3;i<17;i+=5) {rounded(cr,i,6.3,3.6,5.8,.7); cr.fill();}
            return;
        }
        rounded(cr,3,3,14,14,3);cr.fill();
        cr.setLineWidth(1.55);
        for(let i=5.5;i<16;i+=3) {
            cr.moveTo(i,1.2); cr.lineTo(i,4);
            cr.moveTo(i,16); cr.lineTo(i,18.8);
            cr.moveTo(1.2,i); cr.lineTo(4,i);
            cr.moveTo(16,i); cr.lineTo(18.8,i);
        }
        cr.stroke();
        ink(cr,'#170f23');
        if (key==='gpu') {
            cr.moveTo(11.9,4.6); cr.lineTo(6,11); cr.lineTo(9.4,11); cr.lineTo(8,15.4);
            cr.lineTo(14.1,8.5); cr.lineTo(10.5,8.5); cr.closePath(); cr.fill();
        } else {
            rounded(cr,6.8,6.8,6.4,6.4,1.6); cr.stroke();
        }
    });
}

function dialArc(cr, center, radius, width, percent, color, trackAlpha = .115, trackColor = '#ffffff') {
    cr.setLineWidth(width);
    const arc = end => {
        cr.arc(center,center,radius,-Math.PI/2,end-Math.PI/2);
        cr.stroke();
    };
    ink(cr,trackColor,trackAlpha);
    arc(tau);
    if (Number.isFinite(percent) && percent > 0) {
        ink(cr,color);
        arc(tau*percent/100);
    }
}

export function ring(feed,key,size=54) {
    return drawing(size,size,cr=>dialArc(cr,size/2,size*.437,Math.max(2.6,size*.096),feed.get(key),chartTones[key]));
}

export const quotaTones = ['#74afe6','#c6def7'];

export function usageRings(windows) {
    return drawing(20,20,cr=>{
        const rows = windows();
        dialArc(cr,10,8.8,2.2,rows[0]?.used,quotaTones[0]);
        dialArc(cr,10,5.9,2.1,rows[1]?.used,quotaTones[1]);
    });
}

export function quotaRings(rows) {
    return drawing(78,78,cr=>{
        dialArc(cr,39,34.5,8,rows[0]?.used,quotaTones[0]);
        dialArc(cr,39,24,8,rows[1]?.used,quotaTones[1]);
    });
}

export function plot(feed,key,large=false) {
    return drawing(large ? 138 : 33,large ? 44 : 16,(cr,w,h)=>{
        const values=feed.series[key].slice(large?-40:-13);
        const color=chartTones[key];
        if (!large && key!=='cpu') {
            const n=feed.get(key);
            rounded(cr,0,5,w,6,3);ink(cr,'#ffffff',.18);cr.fill();
            if (Number.isFinite(n) && n>0) {
                rounded(cr,0,5,Math.max(6,w*n/100),6,3);ink(cr,color);cr.fill();
            }
            return;
        }
        const mapY = v=>h-3-(h-6)*v/100;
        ink(cr,'#ffffff',.09);
        if (large) {
            for(const y of [3,h/2,h-3]){cr.rectangle(0,y,w,1);cr.fill();}
        }
        const dx=(w-4)/(large ? 39 : Math.max(1,values.length-1));
        let last=null;
        const flush=()=>{
            if (!last) return;
            if(large) {
                cr.save();
                ink(cr,color,.24);cr.lineTo(last.x,h);cr.lineTo(last.x0,h);cr.closePath();cr.fill();cr.restore();
            }
            last=null;
        };
        const draw = fill=>{
            for(let i=0;i<values.length;i++) {
                const v=values[i],x=w-2-(values.length-i-1)*dx;
                if (!Number.isFinite(v)) { if (fill) flush(); else last=null; continue; }
                const y=mapY(v);
                if (!last) {cr.moveTo(x,y);last={x0:x};}
                else cr.lineTo(x,y);
                Object.assign(last,{x,y});
            }
            if (fill) flush();
            else {
                ink(cr,color);cr.setLineWidth(large?2:1.9);cr.stroke();
                if (last) {cr.arc(last.x,last.y,large?2:1.5,0,tau);cr.fill();}
            }
        };
        if (large) draw(true);
        draw(false);
    },large);
}

export function coreGroupSize(count) {
    return Math.max(1,Math.ceil(count/40));
}

export function coreActivity(feed) {
    return drawing(130,22,(cr,w,h)=>{
        const values=feed.get('cores');
        if (!values?.length) return;
        const group=coreGroupSize(values.length);
        const step=w/Math.ceil(values.length/group);
        const width=step-Math.min(4,step/3);
        for (let i=0;i<values.length;i+=group) {
            const samples=values.slice(i,i+group).filter(Number.isFinite);
            const x=i/group*step+(step-width)/2;
            ink(cr,'#ffffff',.095);
            rounded(cr,x,0,width,h,3);
            cr.fill();
            const usage=Math.max(0,...samples);
            if (usage<=0) continue;
            const fill=Math.max(1,h*usage/100);
            ink(cr,chartTones.cpu);
            rounded(cr,x,h-fill,width,fill,3);
            cr.fill();
        }
    },true);
}

export function capacityBar(color, fraction, {width=130,height=8,expand=true} = {}) {
    return drawing(width,height,(cr,w,h)=>{
        const ratio = fraction();
        ink(cr,'#ffffff',.17);
        rounded(cr,0,0,w,h,h/2);
        cr.fill();
        if (Number.isFinite(ratio) && ratio>0) {
            cr.save();
            rounded(cr,0,0,w,h,h/2);
            cr.clip();
            ink(cr,color);
            cr.rectangle(0,0,w*Math.min(1,ratio),h);
            cr.fill();
            cr.restore();
        }
    },expand);
}

export const artworkDrift = 'luma-artwork-drift';

// Keep only the selected texture. Each animation frame scales the same surface.
let cachedMesh;
function greetingTexture(name) {
    if (cachedMesh?.name !== name) {
        const file = Gio.File.new_for_uri(import.meta.url).get_parent()
            .resolve_relative_path('assets/mesh-'+name+'.png');
        const image = Cairo.ImageSurface.createFromPNG(file.get_path());
        const pattern = new Cairo.SurfacePattern(image);
        pattern.setExtend(Cairo.Extend.PAD);
        cachedMesh = {name, pattern, width:image.getWidth(), height:image.getHeight()};
    }
    return cachedMesh;
}

export function artworkBackdrop(feed, scale) {
    const backdrop = new St.Widget({clip_to_allocation:true,layout_manager:new Clutter.BinLayout(),
        x_expand:true,y_expand:true,visible:false});
    let artwork;
    let playing = false;
    const travel = 32*scale;
    const glows = [0,1].map(index=>{
        const glow = drawing(1,1,(cr,w,h)=>{
            const accent = artwork?.accents?.[index] ?? artwork?.accent;
            if (!accent) return;
            const [r,g,b] = tint(accent,[28,31,37],.95).split(',').map(value=>Number(value)/255);
            cr.scale(w,h);
            const light = new Cairo.RadialGradient(.5,.5,0,.5,.5,.5);
            light.addColorStopRGBA(0,r,g,b,.94);
            light.addColorStopRGBA(.52,r,g,b,.54);
            light.addColorStopRGBA(1,r,g,b,0);
            cr.setSource(light);
            cr.paint();
        });
        glow.x_align = center;
        glow.translation_x = index ? travel : -travel;
        backdrop.add_child(glow);
        return glow;
    });
    backdrop.connect('notify::allocation',()=>{
        const {width,height} = backdrop;
        // The transparent edges of each glow stay inside the rounded panel
        // throughout the sweep, including on the shortest media layout.
        glows.forEach((glow,index)=>{
            glow.set_size(Math.max(1,width-2*(travel+13*scale)),Math.max(1,height*.64));
            glow.translation_y = (index ? .14 : -.14)*height;
        });
    });

    // The glow textures are redrawn when the cover changes. Native transforms
    // move them while the player is visible, with no per-frame JS repaint.
    backdrop.syncMotion = ()=>{
        const active = playing && !!artwork?.accent && backdrop.mapped && St.Settings.get().enable_animations;
        glows.forEach((glow,index)=>{
            if (!active) {
                glow.remove_transition(artworkDrift);
                return;
            }
            if (glow.get_transition(artworkDrift)) return;
            const end = glow.translation_x < 0 ? travel : -travel;
            const motion = new Clutter.PropertyTransition({
                property_name:'translation-x',
                interval:new Clutter.Interval({value_type:glow.find_property('translation-x').value_type}),
                duration:index ? 6600 : 4900,
                progress_mode:Clutter.AnimationMode.EASE_IN_OUT_SINE,
                repeat_count:-1,
                auto_reverse:true,
            });
            glow.add_transition(artworkDrift,motion);
            motion.set_to(end);
        });
    };
    backdrop.refresh = (player,active)=>{
        const next = player ? feed.get('art') : null;
        if (next !== artwork) {
            artwork = next;
            for (const glow of glows) glow.queue_repaint();
        }
        playing = active;
        backdrop.visible = !!artwork?.accent;
        backdrop.syncMotion();
    };
    backdrop.stop = ()=>{
        playing = false;
        backdrop.syncMotion();
    };
    backdrop.connect('notify::mapped',()=>backdrop.syncMotion());
    return backdrop;
}

export function cover(size,scale) {
    const container = new St.Widget({width:size*scale,height:size*scale,y_align:center,
        layout_manager:new Clutter.BinLayout(),style_class:'lu-art'});
    const fallback=icon('audio-x-generic-symbolic',Math.round(size*.58));
    fallback.x_align = center;
    container.add_child(fallback);
    const image=new St.Icon({icon_size:size,opacity:0,x_align:center,y_align:center});
    container.add_child(image);
    let previous;
    container.refresh = feed=>{
        const current=feed.get('art')?.icon;
        if (previous===current) return;
        previous=current;
        image.remove_all_transitions();
        image.opacity=0;
        fallback.visible=!current;
        image.gicon=current ?? null;
        if (current && container.mapped) animate(image,145,{opacity:255});
        else if (current) image.opacity=255;
    };
    return container;
}
