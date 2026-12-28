import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {after} from './support.js';
const wait = ms=>new Promise(resolve=>after(ms,resolve));
const assert = (test,msg)=>{ if (!test) throw Error(msg); };

export async function probe(ext) {
    const dir = GLib.getenv('RUN');
    if (!dir?.startsWith('/tmp/luma-session.') || GLib.get_home_dir()!==dir+'/home' || global._lumaTesting) return;
    global._lumaTesting = true;
    const save = (name,value)=>GLib.file_set_contents(dir+'/'+name,value);
    try {
        await wait(2900);
        Main.overview.hide();
        await wait(1100);
        save('ready','yes');
        const small = ()=>ext.bars.find(b=>b.m.width/b.scale===1366);
        async function check() {
            // A changed widget can report its new natural width before Shell
            // allocates the matching x position. Only measure a settled layout.
            const ready = () => !ext.resizeTimer && ext.bars.length===3 && ext.bars.every(bar=>
                !bar.fitTimer && [bar.left,bar.clock,bar.right].every(actor=>actor.has_allocation()));
            for (let n=0; n<60 && !ready(); n++) await wait(25);
            assert(ext.bars.length===3,'missing monitor');
            assert(ready(),'bar layout did not settle');
            for (const bar of ext.bars) {
                const names = bar.order.filter(k=>bar.widgets[k].visible);
                console.log('LUMA widgets',bar.m.width/bar.scale,names.join(','));
                assert(bar.shown && bar.left.x+bar.left.width<=bar.clock.x &&
                    bar.clock.x+bar.clock.width<=bar.right.x,'overlapping bar');
                assert(bar.right.x+bar.right.width<=bar.m.width,
                    'clipped controls: x='+bar.right.x+' width='+bar.right.width+' monitor='+bar.m.width);
            }
        }
        if (GLib.getenv('LUMA_SCALE_TEST')) {
            await wait(1800);
            assert(ext.bars.some(b=>b.m.width/b.scale===1536),'missing 125% display');
        }
        await check();
        assert(small()?.stats.cpu.mapped,'no CPU on small display');
        // Exercise a resize immediately, without a sleep masking the race.
        const tray = small().tray;
        const wasVisible = tray.visible;
        tray.visible = !wasVisible;
        await check();
        tray.visible = wasVisible;
        await check();
        const order = ['ai','ram','gpu','cpu','weather'];
        ext.settings.set_strv('widget-order',order);
        await wait(800);
        await check();
        const bar = small();
        assert(bar.ai.mapped && bar.stats.ram.mapped,'failed to promote AI and memory');
        assert(bar.ai.x<bar.stats.ram.x,'wrong priority order');
        // Exercise clicks without pointer dwell. A delayed frame must not
        // skip the expansion, hold back the controls or restart the clock.
        for (const key of ['ai','ram','home','flow','sound']) {
            const anchor = ({home:bar.clock,flow:bar.quick,sound:bar.sound})[key] ?? bar.widgets[key];
            ext.discardWidgets();
            anchor.emit('clicked',1);
            const pane = ext.pane;
            const motion = pane.motion;
            const timeline = motion.timeline;
            assert(timeline && pane.actor.has_allocation() && timeline.get_duration()===260,'missing cold open '+key);
            const layout = pane.content.get_children().filter(row=>row.visible);
            const height = pane.actor.height;
            assert(layout.length && layout.every(row=>row.mapped && row.has_allocation()),
                'unallocated rows before opening '+key);
            const start = motion.surface.width;
            timeline.emit('new-frame',0);
            assert(motion.surface.width>start && pane.actor.opacity===0,'no first motion '+key);
            timeline.advance(130);
            timeline.emit('new-frame',130);
            assert(motion.surface.width<start+(pane.actor.width-start)/2 && pane.actor.opacity>0,
                'delayed frame skipped motion or withheld the controls '+key);
            assert(timeline.get_elapsed_time()===130,'opening clock rewound '+key);
            timeline.advance(235);
            timeline.emit('new-frame',235);
            assert(pane.actor.opacity===255 && timeline.get_elapsed_time()===235,
                'content still pending near the opening deadline '+key);
            assert(pane.actor.height===height && layout.every(row=>row.visible && row.mapped),
                'layout changed during expansion '+key);
            for (let n=0; n<80 && motion.timeline; n++) await wait(25);
            assert(pane && pane.actor.mapped && !pane.motion.timeline &&
                pane.actor.opacity===255 && !pane.actor.has_clip && pane.content.get_children().some(c=>c.visible),
                'incomplete opening '+key);
            ext.close(true);
            await wait(150);
        }
        ext.settings.reset('widget-order');
        await wait(650);
        await check();
        assert(small().stats.cpu.mapped,'priority reset failed');
        // A real hover should reuse the prepared week, even with all three
        // cache slots occupied. Crossing the clock must not evict a widget.
        const clockBar = small();
        const seat = Clutter.get_default_backend().get_default_seat();
        const away = () => seat.warp_pointer(clockBar.m.x+100,clockBar.m.y+360);
        const hoverClock = () => {
            const clock = clockBar.clock;
            const [x,y] = clock.get_transformed_position();
            seat.warp_pointer(Math.round(x+clock.width/2),Math.round(y+clock.height/2));
        };
        away();
        await wait(100);
        ext.settings.set_boolean('hover-today',false);
        hoverClock();
        await wait(230);
        assert(!ext.pane && !ext.prewarm,'disabled clock hover prepared a panel');
        away();
        await wait(100);
        ext.settings.set_boolean('hover-today',true);
        for (const node of [clockBar.stats.cpu,clockBar.weather,clockBar.quick]) {
            node.emit('clicked',1);
            ext.close(true);
        }
        assert(ext.widgetCache.size===3,'expected a full cache before clock hover');
        const saved = [...ext.widgetCache.values()];
        const focus = global.stage.get_key_focus();
        // Observe the handoff directly rather than relying on a narrow timer.
        const open = ext.open;
        let prepared, week, untouched;
        ext.open = function(...args) {
            if (args[1]==='home') {
                prepared = this.prewarm?.today;
                week = prepared?.agenda?.cells;
                untouched = prepared?.dead && prepared.actor.has_allocation() && !prepared.actor.opacity && !prepared.cleanup.length &&
                    !prepared.motion.surface.visible && !prepared.shownNotices && !prepared.mediaPlayer &&
                    !prepared.agenda.agenda.get_n_children() && global.stage.get_key_focus()===focus &&
                    saved.every(item=>this.widgetCache.get(item.kind)===item);
            }
            return open.apply(this,args);
        };
        hoverClock();
        for (let n=0; n<80 && !ext.pane; n++) await wait(25);
        ext.open = open;
        assert(untouched && prepared && ext.pane===prepared && prepared.hover &&
            week.length===7 && prepared.agenda.cells===week,'clock hover rebuilt the week or changed focus');
        for (let n=0; n<80 && prepared.motion.timeline; n++) await wait(25);
        assert(prepared.actor.opacity===255 && !prepared.actor.has_clip &&
            prepared.agenda.agenda.get_n_children()>0,'incomplete Today opening');
        // Crossing from the clock onto a child control must keep Today open.
        const [px,py] = prepared.actor.get_transformed_position();
        seat.warp_pointer(Math.round(px+prepared.actor.width/2),Math.round(py+155));
        await wait(280);
        assert(ext.pane===prepared && prepared.pointerInside,'entering Today dismissed it');
        away();
        for (let n=0; n<80 && (ext.pane || ext.retired.size); n++) await wait(25);
        assert(!ext.pane && !ext.prewarm && ext.widgetCache.size<=3,'clock hover failed to dismiss');
        // A disabled provider must stay absent from both entry points, even
        // when an old connection-status reading or a clock refresh arrives.
        const services = ['claude','codex'];
        const descendants = a => [a,...a.get_children().flatMap(descendants)];
        for (const enabled of [services,['codex'],[],['claude']]) {
            for (const key of services) ext.settings.set_boolean('show-'+key,enabled.includes(key));
            await check();
            const wide = ext.bars.find(b=>b.ai?.mapped) ?? small();
            const verify = () => {
                const pane = ext.pane;
                pane.update('clock');
                pane.update('claude');
                pane.update('codex');
                const labels = descendants(pane.actor).filter(a=>a instanceof St.Label).map(a=>a.text);
                for (const key of services) {
                    const active = enabled.includes(key);
                    assert(ext.bars.every(b=>!!b.stats[key]===active),'wrong provider on bar: '+key);
                    assert(ext.feed.keys.includes(key)===active,'wrong provider subscription: '+key);
                    assert(labels.includes(key==='claude'?'Claude':'Codex')===active,
                        'wrong provider in '+pane.kind+': '+key);
                }
                if (!enabled.includes('claude'))
                    assert(!labels.includes('Connect Claude Code in Widgets'),'disabled Claude connection prompt');
            };
            ext.feed.readings.set('claude',{value:null,metrics:{connected:false}});
            wide.more.emit('clicked',1);
            verify();
            const button = descendants(ext.pane.actor).find(a=>a.accessible_name==='AI usage');
            assert(!!button===!!enabled.length && !!wide.ai===!!enabled.length,'empty AI usage entry');
            if (button) {
                button.emit('clicked',1);
                verify();
                ext.close(true);
                wide.ai.emit('clicked',1);
                verify();
                const cached = ext.pane;
                ext.close(true);
                wide.ai.emit('clicked',1);
                assert(ext.pane===cached,'usage panel was not reused');
                verify();
            }
            ext.close(true);
            await wait(100);
        }
        console.log('LUMA widgets AI provider visibility, refresh and subscriptions OK');
        save('done','passed');
    } catch(error) {
        console.error('LUMA widget test',error.message,error.stack);
        save('done','failed');
    }
}
