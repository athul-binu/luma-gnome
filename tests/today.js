import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {after} from './support.js';
import {begin} from './productivity.js';
const wait=ms=>new Promise(resolve=>after(ms,resolve));
const dir=GLib.getenv('RUN');
function assert(a,msg){if(!a)throw new Error(msg);}
const descendants = a=>[a,...a.get_children().flatMap(descendants)];
export async function probe(ext){
 if (!dir?.startsWith('/tmp/luma-session.') || GLib.get_home_dir()!==dir+'/home' || global._lumaTesting) return;
 global._lumaTesting=true;
 try {
 await wait(2800); Main.overview.hide();await wait(1200);
 const bar = ext.bars.find(b=>b.m.width===1366), s=ext.sessions;
 const snap = async name=>{
    if(ext.pane){
        for(let i=0;i<60 && ext.pane?.motion?.timeline;i++) await wait(25);
        assert(ext.pane?.actor.opacity===255 && !ext.pane.actor.has_clip,'Incomplete transition '+name);
        await wait(90);
    }
    const {m}=bar;
    const stream = Gio.File.new_for_path(dir+'/'+name+'.png').replace(null,false,Gio.FileCreateFlags.PRIVATE,null);
    try { await new Shell.Screenshot().screenshot_area(m.x+m.width/2-206,m.y,412,Math.min(m.height,Math.ceil((ext.pane?.actor.height||44)+42)),stream); }
    finally { stream.close(null); }
 };
 const open=async k=>{ext.open(bar,k,bar.clock);await wait(490);assert(ext.pane?.kind===k,'missing '+k);await snap(k);};
 const click=async name=>{
   const el=descendants(ext.pane.actor).find(x=>x instanceof St.Button&&x.accessible_name===name);
   assert(el,'missing '+name);
   el.emit('clicked',1);
   await wait(430);
 };
 ext.notifications.set_boolean('show-banners',true);
 assert(!s.source,'idle timer present');
 const cover=Gio.File.new_for_path(dir+'/cover.png').get_uri();
 const other=Gio.File.new_for_path(dir+'/dark.png').get_uri();
 const folder=Gio.File.new_for_path(dir+'/home').get_uri();
 ext.stash.add([cover,other,folder,cover,'https://example.com','file://other/a']);
 assert(ext.stash.items.length===3,'file filter');
 await open('home');
 console.log('LUMA widgets Today',ext.pane.actor.width,ext.pane.actor.height);
 await click('Timer');
 assert(ext.pane.kind==='countdown','timer navigation');
 await snap('countdown');
 await click('5 minutes');
 assert(s.minutes.countdown===5,'preset');
 await click('Start timer');
 assert(s.current==='countdown'&&!ext.pane,'start');
 await snap('timerPill');
 const pointer=Clutter.get_default_backend().get_default_seat();
 const mouse=pointer.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
 pointer.warp_pointer(bar.m.x+240,bar.m.y+400); await wait(250);
 const press=async node=>{
    const [x,y]=node.get_transformed_position();
    pointer.warp_pointer(Math.round(x+node.width/2),Math.round(y+node.height/2));
    await wait(180);
    mouse.notify_button(GLib.get_monotonic_time(),1,Clutter.ButtonState.PRESSED);
    await wait(35);
    mouse.notify_button(GLib.get_monotonic_time(),1,Clutter.ButtonState.RELEASED);
    await wait(350);
 };
 await press(bar.sessionClock.toggle);
 console.log('LUMA widgets paused',s.runs.countdown.paused,ext.pane?.kind,bar.clock.width);
 assert(s.runs.countdown.paused&&!s.source&&!ext.pane,'pause pill');
 await press(bar.sessionClock.toggle);
 assert(!s.runs.countdown.paused&&s.source,'resume pill');
 await press(bar.sessionClock.time);
 assert(ext.pane?.kind==='countdown','timer reopen');
 await snap('run');
 await click('Back to Today');
 await click('Focus');
 await snap('focus');
 await click('Do Not Disturb, on');
 assert(!s.quiet,'toggle quiet off');
 await click('Do Not Disturb, off');
 assert(s.quiet,'toggle quiet on');
 await click('Start focus');
 assert(!ext.notifications.get_boolean('show-banners'),'focus DND');
 await snap('both');
 assert(s.current==='focus'&&s.runs.countdown,'independent runs');
 s.toggle('focus');
 assert(ext.notifications.get_boolean('show-banners'),'DND release on pause');
 s.toggle('focus');
 s.runs.focus=begin(150,Date.now());s.tick(true);await wait(310);
 assert(s.runs.focus.rest&&ext.notifications.get_boolean('show-banners'),'auto break');
 ext.notices.clear();await wait(310);
 s.end('focus');s.end('countdown');
 assert(!s.source,'leaked timer');
 ext.notifications.set_boolean('show-banners',false);
 s.toggle('focus');s.end('focus');
 assert(!ext.notifications.get_boolean('show-banners'),'DND override');
 s.toggle('focus');ext.notifications.set_boolean('show-banners',true);s.tick();
 assert(ext.notifications.get_boolean('show-banners'),'manual override during preexisting DND');
 s.end('focus');
 s.toggle('focus');ext.notifications.set_boolean('show-banners',true);s.end('focus');
 assert(ext.notifications.get_boolean('show-banners'),'manual override');
 await open('stash');
 await click('Remove cover.png from stash');
 assert(!ext.stash.items.includes(cover)&&GLib.file_test(dir+'/cover.png',GLib.FileTest.EXISTS),'stash removal');
 ext.close(true);
 ext.stash.save([]);
 await wait(250);
 await transfers(ext,pointer,mouse,cover);
 console.log('LUMA widgets P2 passed');
 Main.extensionManager.disableExtension('luma@athul.local');
 await wait(450);
 GLib.file_set_contents(dir+'/done','passed');
 }catch(e){console.error('LUMA widget test',e.message,e.stack);GLib.file_set_contents(dir+'/done','failed');}
}

async function transfers(ext,seat,ptr,cover) {
    seat.warp_pointer(260,440);
    await wait(520);
    ext.close(true);
    const fixture=Gio.Subprocess.new(['/usr/bin/python3',dir+'/fixture.py'],0);
    const getWindow=async title=>{
        for(let i=0;i<55;i++){
            const win=global.get_window_actors().map(a=>a.meta_window).find(w=>w.title===title);
            if(win?.get_frame_rect().width>100) {await wait(430);return win;}
            await wait(100);
        }
        throw Error('Missing window '+title);
    };
    const move=async(x,y)=>{
        const [a,b]=global.get_pointer();
        ptr.notify_relative_motion(GLib.get_monotonic_time(),Math.round(x-a),Math.round(y-b));
        await wait(110);
    };
    const press=async state=>{ptr.notify_button(GLib.get_monotonic_time(),1,state);await wait(120);};
    const win=await getWindow('Luma drag fixture');
    await wait(500);
    const bar=ext.bars.find(b=>b.m.index===win.get_monitor());
    const cx=bar.m.x+bar.m.width/2;
    const kb=seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const maximizeArgs=typeof win.set_maximize_flags==='function'?[]:[Meta.MaximizeFlags.BOTH];
    for(const mode of ['cancel','outside','edge']){
        if(mode==='outside'){
            await move(cx,bar.y+230);
            win.maximize(...maximizeArgs);
            await wait(1050);
        }
        const {x,y}=win.get_frame_rect();
        seat.warp_pointer(x+100,y+100);
        await wait(200);
        await move(x+160,y+150);
        await press(Clutter.ButtonState.PRESSED);
        await move(x+180,y+170);
        await move(x+200,y+210);
        await move(cx,bar.y+60);
        if(mode==='cancel'){
            await move(cx,bar.y+18);
            await move(cx+3,bar.y+18);
        } else {
            assert(!bar.shown,'Maximized window should hide the bar before a drag');
            await move(cx-320,bar.m.y);
            await wait(340);
            assert(bar.shown && ext.pane?.kind==='drop' && !ext.stash.drag?.stream,
                'Edge should reveal an unarmed target before reading the file list');
            if(mode==='edge') await move(cx,bar.m.y);
        }
        await wait(360);
        assert(ext.pane?.kind==='drop','No drop surface');
        if(mode==='cancel'){
            kb.notify_keyval(GLib.get_monotonic_time(),Clutter.KEY_Escape,Clutter.KeyState.PRESSED);
            await wait(140);
            kb.notify_keyval(GLib.get_monotonic_time(),Clutter.KEY_Escape,Clutter.KeyState.RELEASED);
            await wait(120);
        }
        await press(Clutter.ButtonState.RELEASED);
        await wait(250);
        assert(mode==='edge'?ext.stash.items[0]===cover:ext.stash.items.length===0,'Invalid drop state '+mode);
        if(mode==='outside'){
            await move(cx-320,bar.y+220);
            await wait(900);
        }
    }
    win.unmaximize(...maximizeArgs);
    console.log('LUMA widgets Wayland cancel, off-center release and hidden bar drop passed');
    await move(cx,bar.y+230);
    await wait(1300);
    ext.stash.helper('export',bar);
    const shelf=await getWindow('Luma · File Stash');
    win.move_frame(true,bar.m.x+60,bar.m.y+225);
    shelf.move_frame(true,bar.m.x+700,bar.m.y+200);
    await wait(450);
    const src=shelf.get_frame_rect(),dst=win.get_frame_rect();
    const x=src.x+src.width/2,y=src.y+src.height-40;
    console.log('LUMA widgets drag shelf',src.x,src.y,src.width,src.height,dst.x,dst.y);
    seat.warp_pointer(Math.round(x),Math.round(y));
    await wait(180);
    await move(x+3,y+1);
    await press(Clutter.ButtonState.PRESSED);
    await move(x+25,y+4);
    await move(x+50,y+5);
    await move(dst.x+140,dst.y+190);
    await move(dst.x+150,dst.y+197);
    await press(Clutter.ButtonState.RELEASED);
    await wait(500);
    assert(GLib.file_test(dir+'/received',GLib.FileTest.EXISTS),'Drag target did not receive file');
    assert(ext.stash.items[0]===cover,'Export removed the source');
    shelf.delete(global.get_current_time());
    fixture.force_exit();
    await wait(600);
    assert(!ext.stash.child,'Drag shelf did not close');
    ext.stash.helper('files',bar);
    await wait(1800);
    assert(ext.stash.child,'Picker exited early');
    kb.notify_keyval(GLib.get_monotonic_time(),Clutter.KEY_Escape,Clutter.KeyState.PRESSED);
    await wait(80);
    kb.notify_keyval(GLib.get_monotonic_time(),Clutter.KEY_Escape,Clutter.KeyState.RELEASED);
    await wait(750);
    assert(!ext.stash.child && ext.pane?.kind==='stash','Picker did not return to stash');
    ext.close(true);
}
