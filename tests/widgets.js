import GLib from 'gi://GLib';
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
        for (const key of ['ai','ram']) {
            bar.widgets[key].emit('clicked',1);
            await wait(850);
            const pane = ext.pane;
            assert(pane && pane.actor.mapped && !pane.staged && !pane.motion.timeline &&
                pane.actor.opacity===255 && !pane.actor.has_clip && pane.content.get_children().some(c=>c.visible),
                'incomplete opening '+key);
            ext.close(true);
            await wait(150);
        }
        ext.settings.reset('widget-order');
        await wait(650);
        await check();
        assert(small().stats.cpu.mapped,'priority reset failed');
        save('done','passed');
    } catch(error) {
        console.error('LUMA widget test',error.message,error.stack);
        save('done','failed');
    }
}
