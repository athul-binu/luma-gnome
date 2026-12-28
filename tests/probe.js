// Imported only by the disposable GNOME Shell used in isolated.sh.
import Meta from 'gi://Meta';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import {History} from './history.js';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import {after} from './support.js';
import {artworkDrift} from './design.js';
import {mixerOutputs} from './audio.js';
const wait = ms => new Promise(resolve => after(ms,resolve));
const settled = transition=>new Promise((resolve,reject)=>{
    if (!transition) {resolve(); return;}
    const timer=after(2000,()=>reject(new Error('Animation timed out')));
    transition.connect('stopped',(_t,finished)=>{
        GLib.Source.remove(timer);
        if (finished) resolve();
        else reject(new Error('Unexpected interruption'));
    });
});
const dir = GLib.getenv('RUN');
const sameBounds = (a, b) => a.every((value, i) => Math.abs(value - b[i]) < .05);
const descendants = actor => [actor,...actor.get_children().flatMap(descendants)];
const labels = actor => descendants(actor).filter(node=>node instanceof St.Label).map(node=>node.text);
async function checkUsbAudio(ext,assert) {
    const stream = (id,name,description,port) => ({
        get_id:()=>id, get_card_index:()=>id, get_name:()=>name,
        get_description:()=>description, get_form_factor:()=>null,
        get_icon_name:()=>'audio-speakers-symbolic',
        get_ports:()=>[{port,available:true}], get_port:()=>({port}),
    });
    const builtin = stream(61,'alsa_output.pci-onboard','Built-in Audio','analog-output-speaker');
    const usb = stream(62,'alsa_output.usb-KTMicro_Chu2_DSP_2020-02-20-0000-0000-0000-00.analog-stereo',
        'Chu2 DSP Analog Stereo','analog-output');
    const device = s=>({get_id:s.get_id,description:s.get_description(),get_icon_name:s.get_icon_name,
        get_port:()=>s.get_port().port,stream:s});
    const devices = [device(builtin),device(usb)];
    let sinks = [builtin];
    const mixer = {
        get_sinks:()=>sinks, get_default_sink:()=>builtin, lookup_device_from_stream:()=>devices[0],
        lookup_output_id:i=>devices[i], get_stream_from_device:d=>d.stream,
    };
    ext.wired = null;
    ext.syncWired(mixerOutputs(mixer,[0]));
    sinks.push(usb);
    const missing = mixerOutputs(mixer,[0]);
    assert(missing.length===2 && !missing[1].active && missing[1].headphones,
        'Missing non-default USB IEM before the menu updated');
    ext.syncWired(missing);
    const card = ext.headset;
    assert(card?.motion.timeline && labels(card.actor).join()==='Connected,Chu2 DSP Analog Stereo,USB audio',
        'USB connection did not animate');
    const listed = mixerOutputs(mixer,[0,1]);
    ext.syncWired(listed);
    assert(listed.length===2 && ext.headset===card,'Menu refresh duplicated the USB connection');
    sinks = [builtin];
    ext.syncWired(mixerOutputs(mixer,[0]));
    await wait(300);
    assert(!ext.headset,'USB removal left the card open');
    const unknown = stream(63,'alsa_output.usb-Orchid_X-00.analog-stereo','Orchid X','analog-output');
    sinks.push(unknown);
    const candidate = mixerOutputs(mixer,[0])[1];
    assert(candidate?.usbKey===unknown.get_name() && !candidate.wired,'Unknown USB device misclassified');
    const saved = mixerOutputs(mixer,[0],[candidate.usbKey])[1];
    assert(saved.wired?.name==='Orchid X' && saved.usbKey===candidate.usbKey,'USB preference ignored');
}
async function until(check) {
    for (let attempt=0;attempt<60;attempt++) {
        if (check()) break;
        await wait(100);
    }
    await wait(250);
}
async function snap(m,name,h=110) {
    const stream = Gio.File.new_for_path(dir+'/'+name+'.png').replace(null,false,Gio.FileCreateFlags.PRIVATE,null);
    try {
        await new Shell.Screenshot().screenshot_area(m.x,m.y,m.width,Math.min(m.height,h),stream);
    } finally { stream.close(null); }
}
export async function probe(ext) {
    if (!dir?.startsWith('/tmp/luma-session.') || GLib.get_home_dir() !== dir+'/home') return;
    if (global._lumaTesting) return;
    global._lumaTesting = true;
    try {
        const assert = (ok,msg) => { if (!ok) throw Error(msg); };
        await wait(2800);
        Main.overview.hide();
        await wait(1300);
        console.log('LUMA bars ' + ext.bars.map(b => [b.m.width,b.m.height,b.m.index,b.shown,b.groups.length]));
        console.log('LUMA readings '+ext.feed.keys+' ready '+ext.feed.ready);
        assert(Main.extensionManager.lookup('ubuntu-dock@ubuntu.com')?.state===2,'Dock handover');
        const small = ext.bars.find(b=>b.m.width===1366);
        const wide = ext.bars.find(b=>b.m.width===1920);
        if (!wide || !small) throw Error('missing display');
        {
            const device = Clutter.get_default_backend().get_default_seat();
            const away = ()=>device.warp_pointer(small.m.x+300,small.m.y+420);
            const point = node=>{
                const [x,y]=node.get_transformed_position();
                device.warp_pointer(Math.round(x+node.width/2),Math.round(y+node.height/2));
            };
            away();
            await wait(110);
            assert(!ext.widgetCache.size && !ext.prewarm,'Startup prepared a widget');
            const focus = global.stage.get_key_focus();
            point(small.weather);
            await wait(25);
            assert(ext.prewarm?.anchor===small.weather,'Missing weather dwell');
            away();
            await wait(110);
            assert(!ext.prewarm && !ext.widgetCache.size,'Passing over the bar built a panel');
            point(small.quick);
            await until(()=>ext.widgetCache.get('flow')?.built);
            const warm = ext.widgetCache.get('flow');
            assert(warm?.prewarmed && warm.dead && !warm.motion.surface.visible &&
                !warm.actor.opacity && !warm.grab && !warm.dismissGrab && !warm.motion.timeline &&
                !ext.pane && global.stage.get_key_focus()===focus,'Preparation affected the desktop');
            const mouse = device.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
            mouse.notify_button(GLib.get_monotonic_time(),1,Clutter.ButtonState.PRESSED);
            await wait(35);
            mouse.notify_button(GLib.get_monotonic_time(),1,Clutter.ButtonState.RELEASED);
            await wait(45);
            assert(ext.pane===warm && !warm.prewarmed && !warm.layoutTimer && !warm.pendingRows &&
                !ext.widgetCache.has('flow'),'Click failed to use the prepared Flow panel');
            away();
        }
        assert(ext.pane.motion && ext.pane.sidePill===small.quick.get_parent(),'Flow should expand from the status island');
        await settled(ext.pane.motion.timeline);
        await wait(100);
        const flow = ext.pane?.controls;
        assert(flow?.page==='main' && !ext.nativeMenu,'Quick settings should open Flow');
        assert(ext.pane.actor.y===small.y && ext.pane.sidePill.opacity===0,'Flow left a second pill');
        assert(ext.pane.actor.width===394*small.scale && ext.pane.actor.y+ext.pane.actor.height <
            small.m.y+small.m.height,'Flow exceeds the small monitor');
        assert(['Wi-Fi','Bluetooth','Wired','Tether','Power mode','More'].every(s=>labels(flow.host).includes(s)),
            'Incomplete Flow controls');
        for (const page of ['wifi','bluetooth','wired','tether','displays','output','profiles','power','more','keyboard','settings']) {
            flow.go(page);
            await wait(200);
            assert(flow.page===page && flow.host.get_n_children()>1,'Empty Flow page '+page);
            flow.back();
        }
        ext.close(true);
        const parkedFlow = ext.widgetCache.get('flow');
        assert(parkedFlow?.controls===flow && !parkedFlow.actor.mapped,'Flow was not parked after dismissal');
        wide.quick.emit('clicked',1);
        await settled(ext.pane.motion.timeline);
        assert(ext.pane===parkedFlow && ext.pane.sidePill===wide.quick.get_parent() &&
            !ext.pane.sidePill.opacity && small.quick.get_parent().opacity===255,'Flow reopened at the wrong pill');
        ext.close(true);
        // Allow the popup grab and the bar's delayed pointer check to settle.
        await wait(600);
        console.log('LUMA Flow pages OK');
        for (const bar of ext.bars) {
            const {clock, scale} = bar;
            assert(clock.width === 162*scale && clock.height === 35*scale, 'Idle clock size');
            assert(bar.y === bar.m.y + 9*scale,'Top margin');
            assert(clock.x + clock.width/2 === bar.m.width/2, 'Clock is off center');
            assert(sameBounds(clock.get_transformed_position(), [bar.m.x + clock.x,bar.y]),
                'Mismatched clock and expansion origin');
            for (const pill of [...bar.left.get_children(), ...bar.right.get_children()]) {
                if (!pill.visible) {
                    assert(pill===bar.ai || Object.values(bar.stats).includes(pill),'Unexpected missing bar control');
                    continue; // Overflow meters are available through More.
                }
                assert(pill.height === clock.height && pill.get_transformed_position()[1] === bar.y,
                    'Side pill is out of line with the clock');
            }
        }
        const using24Hours = ext.clock24;
        for (const format of [true,false]) {
            ext.clock24 = format;
            wide.updateTime();
            await wait(90);
            assert([wide.date,wide.timeLabel].every(node=>!node.clutter_text.get_layout().is_ellipsized()),
                'Clock clipped a date or time');
            await snap({x:wide.m.x+wide.clock.x-20,y:wide.m.y,width:wide.clock.width+40,height:54},
                format ? 'clock-24' : 'clock-12');
        }
        ext.clock24 = using24Hours;
        wide.updateTime();
        assert(descendants(wide.ai).filter(a=>a instanceof St.Icon).length===2,'Provider logos in one pill');
        const claude = wide.stats.claude;
        await until(()=>ext.feed.get('claude')?.length===2);
        assert(wide.stats.gpu.mapped && wide.stats.ram.mapped && wide.stats.cpu.mapped && wide.weather.mapped,
            'The unified pill displaced a default meter on a 1920px display');
        assert(wide.left.contains(wide.stats.cpu) && wide.left.contains(wide.stats.ram) &&
            wide.right.contains(wide.stats.gpu) && small.right.contains(small.stats.cpu),'Meter placement');
        const originalPower = ext.onBattery;
        const device = {IsPresent:true,Percentage:84,State:2};
        const powerFixture = {_systemItem:{powerToggle:{_proxy:device}}};
        ext.onBattery = true;
        wide.updateBattery(powerFixture);
        assert(labels(wide.gauge).includes('84%') && wide.gauge.visible && !wide.batteryIcon.visible &&
            wide.gauge.child.first_child instanceof St.DrawingArea,
            'Missing combined weather and battery');
        ext.onBattery = false;
        wide.updateBattery(powerFixture);
        assert(wide.batteryPlugged && wide.weather.accessible_name.includes('plugged in'),'AC change at fixed percentage');
        wide.updateBattery(null);
        assert(!wide.gauge.visible,'Battery remained after removal');
        ext.onBattery = originalPower;
        ext.status();
        const ram = ext.feed.readings.get('ram');
        ext.feed.readings.set('ram',{value:85,metrics:{total:32000000000,available:5000000000}});
        wide.refresh('ram');
        assert(wide.ramGB.visible && wide.ramGB.text==='27.0 GB' && wide.values.ram.text==='85%','RAM in use');
        ext.feed.readings.set('ram',{value:85});
        wide.refresh('ram');
        assert(!wide.ramGB.visible,'Stale RAM detail');
        if (ram) ext.feed.readings.set('ram',ram);
        else ext.feed.readings.delete('ram');
        wide.refresh('ram');
        assert(claude.mapped && labels(claude).join()==='58%' && claude.accessible_name.includes('5h 34%'),
            'Claude pill missing usage or reset windows');
        assert(descendants(wide.ai).filter(a=>a instanceof St.DrawingArea).length===2,'Missing usage rings');
        const pill = wide.stats.codex;
        const savedUsage = ext.feed.readings.get('codex');
        const sampleTime = Math.floor(Date.now()/1000);
        ext.feed.readings.set('codex',{time:sampleTime,value:[
            {minutes:300,used:46,reset:sampleTime+7200,badge:'Plus'},{minutes:10080,used:61,reset:sampleTime+215000}]});
        wide.refresh('codex');
        await wait(100);
        assert(wide.ai.contains(pill) && wide.ai.contains(claude) &&
            labels(pill).join() === '61%' && pill.accessible_name.includes('5h 46%'),
            'Codex pill should show a dial and primary usage, with both windows accessible');
        const [pillX,pillY] = wide.ai.get_transformed_position();
        await snap({x:Math.round(pillX)-8,y:Math.round(pillY)-8,
            width:wide.ai.width+16,height:wide.ai.height+16},'ai-usage');
        wide.ai.emit('clicked',1);
        assert(sameBounds(ext.pane.motion.snapshot().bounds,[pillX,pillY,wide.ai.width,wide.h]),'AI panel did not start at the usage pill');
        await settled(ext.pane.motion.timeline);
        const usagePanel = ext.pane.actor;
        assert(wide.ai.opacity===0 && usagePanel.y===wide.y,'Usage panel detached from pill');
        assert(ext.pane.anchor===wide.ai && ['Opus','Plus','42','39'].every(s=>labels(usagePanel).includes(s)),
            'Both providers should be visible together');
        await snap({x:usagePanel.x-12,y:wide.m.y,width:usagePanel.width+24,height:usagePanel.height+72},
            'ai-limits',usagePanel.height+72);
        ext.close(true);
        for (const node of [wide.stats.cpu,wide.stats.gpu,wide.stats.ram,wide.weather,wide.sound]) {
            const [x,y] = node.get_transformed_position();
            if (node===wide.stats.cpu) {
                const device = Clutter.get_default_backend().get_default_seat();
                const keys = ext.feed.keys.join();
                device.warp_pointer(Math.round(x+node.width/2),Math.round(y+node.height/2));
                await until(()=>ext.widgetCache.get('stats')?.built);
                const prepared = ext.widgetCache.get('stats');
                assert(prepared?.prewarmed && !prepared.appIcons && ext.feed.keys.join()===keys,
                    'CPU preparation started new monitoring or enumerated applications');
                device.warp_pointer(wide.m.x+300,wide.m.y+420);
            }
            node.emit('clicked',1);
            const moving = ext.pane.motion;
            assert(moving && sameBounds(moving.snapshot().bounds,[x,y,node.width,node.height]),
                'Widget failed to expand from its own pill');
            await settled(moving.timeline);
            assert(node.opacity===0 && ext.pane.actor.y===wide.y,'Detached side widget');
            ext.close();
            await settled(moving.timeline);
            assert(node.opacity===255 && [...wide.left.get_children(),...wide.right.get_children()]
                .every(a=>a.opacity===255 && !a.translation_x && !a.has_clip),'Unrestored neighboring pill');
        }
        // The panel close schedules a window sync and delayed pointer check.
        // Let them finish before forcing all bars hidden for the demand test.
        await until(()=>!ext.queued && !wide.hideTimer);
        assert(ext.widgetCache.size<=3,'Widget cache grew past its limit');
        assert([...ext.widgetCache.values()].every(item=>item.dead && !item.actor.mapped &&
            !item.motion.timeline && !item.motion.surface.visible),'Hidden widget is still animating');
        if (savedUsage) ext.feed.readings.set('codex',savedUsage);
        else ext.feed.readings.delete('codex');
        wide.refresh('codex');
        await snap(wide.m,'wide');
        await snap(small.m,'small');
        if (!ext.open || !ext.feed.ready) throw Error('helper missing');
        assert(ext.feed.get('cpu') !== undefined,'No CPU sample');
        console.log('LUMA APIs '+typeof Clutter.keysym_to_unicode+' '+typeof global.display.get_current_monitor);
        for (const bar of ext.bars) {
            assert(bar.left.x+bar.left.width<bar.clock.x && bar.clock.x+bar.clock.width<bar.right.x,'Overlapping groups');
            assert(bar.tiles.length===bar.groups.length,'pins overflow');
            bar.show(false);
        }
        await wait(330);
        assert(!ext.feed.keys.length, 'Hidden demand');
        small.show(true);
        await wait(320);
        const onBar = small.metrics.filter(key=>(['codex','claude'].includes(key) ? small.ai : small.stats[key]).visible);
        assert(onBar.includes('cpu') && ext.feed.keys.join()===onBar.sort().join(),'Small demand '+ext.feed.keys);
        const cb = St.Clipboard.get_default();
        cb.set_text(St.ClipboardType.CLIPBOARD,'Luma pinned sample');
        await wait(220);
        assert(ext.history.entries.length===1,'Clipboard capture');
        await ext.history.pin(ext.history.entries[0]);
        cb.set_text(St.ClipboardType.CLIPBOARD,'Ephemeral item');
        await wait(180);
        assert(ext.history.entries.length===2 && ext.history.entries[0].file,'Clipboard pin');
        const png = GLib.base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=');
        const png2 = GLib.base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVQI12P4DwABAQEAG7buVgAAAABJRU5ErkJggg==');
        cb.set_content(St.ClipboardType.CLIPBOARD,'image/png',new GLib.Bytes(png));
        await wait(240);
        const image = ext.history.entries.find(item=>!item.text);
        assert(image,'Image capture');
        await ext.history.pin(image);
        cb.set_content(St.ClipboardType.CLIPBOARD,'image/png',new GLib.Bytes(png2));
        await wait(240);
        assert(ext.history.entries.length===4,'Second image');
        for (const bar of ext.bars) {
            ext.open(bar,'history',bar.more);
            await wait(100);
            assert(ext.history.entries.filter(e=>e.file).length===2 && ext.pane,'Shared history');
            ext.close(true);
        }
        const h = new History(()=>{});
        await wait(220);
        assert(h.entries.length===2 && h.entries.some(e=>e.summary==='Luma pinned sample') &&
            h.entries.find(e=>!e.text)?.bytes.equal(new GLib.Bytes(png)),'Restored pins '+h.entries.length);
        await ext.history.pin(image);
        assert(!image.file,'Image unpin');
        h.destroy();
        console.log('LUMA clipboard OK');
        for (const kind of ['home','calendar','weather','alerts','tray','more','sound','stats','usage','whatsapp','history','workspaces','apps','launcher','display','preview']) {
            const start = ['home','weather','calendar'].includes(kind)?small.clock:kind==='launcher'?small.launcher:small.more;
            ext.open(small,kind,start,kind==='preview'?small.groups[0]:null);
            await wait(kind==='stats'?950:370);
            assert(ext.pane?.kind===kind,'Failed to open '+kind);
            const p = ext.pane.actor;
            if (kind==='home' || kind==='calendar') {
                const {pick,dots} = ext.pane.agenda.cells.find(cell=>cell.pick.has_style_class_name('selected'));
                const face = pick.child.first_child;
                await snap({x:p.x,y:p.y,width:p.width,height:p.height},kind+'-date',p.height);
                console.log('LUMA date layout',kind,pick.width,pick.height,face.width,face.height,face.y,dots.y,dots.height);
                assert(face.height===24*small.scale && face.width>face.height && dots.y>=face.y+face.height &&
                    pick.height>=face.height+dots.height,'Date highlight should exclude event dots in '+kind);
            }
            if (kind==='calendar') {
                const agenda = ext.pane.agenda;
                assert(agenda.cells.length===42,'Six calendar weeks');
                const current = agenda.selected.getMonth();
                agenda.month(1);
                assert(agenda.selected.getMonth()===(current+1)%12,'Month navigation');
                agenda.month(0);
                assert(agenda.selected.getMonth()===current,'Return to today');
                await wait(120);
            }
            if (kind==='home') {
                const home = ext.pane;
                assert(small.clock.opacity === 0 && p.y === small.clock.get_transformed_position()[1] &&
                    Math.abs(p.x + p.width/2 - small.m.x - small.m.width/2) <= .5,
                    'The clock should become one top-centered panel');
                assert(home.actor.has_style_class_name('lu-idle') && home.title.text.startsWith('Good ') &&
                    home.localTime.text === small.timeLabel.text && home.localDate.text.includes(','),
                    'Missing greeting, date or local time');
                await snap({x:p.x-24,y:small.m.y,width:p.width+48,height:small.m.height},'greeting',p.height+36);
                assert(home.mesh==='ember','Today should default to Ember');
                const area = {x:p.x,y:p.y,width:p.width,height:p.height};
                for (const name of ['ember','tide','lagoon','iris','juniper','obsidian']) {
                    ext.settings.set_string('today-background',name);
                    await wait(130);
                    assert(ext.pane===home && home.mesh===name && p.has_style_class_name('lu-mesh-'+name),
                        'Background did not update in place: '+name);
                    await snap(area,'mesh-'+name,area.height);
                }
                ext.settings.reset('today-background');
                assert(home.mesh==='ember','Reset should restore Ember');
            }
            if (kind==='more') {
                const usage = descendants(p).find(node=>node instanceof St.Button && node.accessible_name==='AI usage');
                assert(usage && ['Claude','Codex'].every(name=>labels(usage).includes(name)),
                    'Shared AI entry missing provider labels in More');
                ext.feed.readings.set('ip',{value:[['Local network','192.0.2.24']]});
                ext.pane.update('ip');
                await wait(220);
            }
            if (kind==='stats') {
                const detailKeys = {cpu:['cores','top-cpu'], gpu:[], ram:['top-ram']};
                for (const metric of ['cpu','gpu','ram']) {
                    ext.pane.selectMetric(metric);
                    assert(ext.pane.metric===metric && ext.pane.tabs[metric].checked,'Metric switching');
                    const demand = ext.feed.keys.filter(key => key === 'cores' || key.startsWith('top-'));
                    assert(demand.join()===detailKeys[metric].join(),'Unexpected detail sampling for '+metric);
                    await wait(220);
                    if (metric==='cpu') assert(descendants(ext.pane.metricBody).some(node=>
                        node instanceof St.DrawingArea && node.height===44*small.scale && node.width>p.width*.83),
                        'CPU history did not fill its panel row');
                    if (metric==='gpu') {
                        const actual = ext.feed.readings.get('gpu');
                        ext.feed.readings.set('gpu',{value:42,
                            metrics:{device:'Test NVIDIA GPU',used:2*1024**3,total:8*1024**3}});
                        ext.pane.update('gpu');
                        assert(labels(p).includes('Test NVIDIA GPU') && labels(p).includes('2.1 GB / 8.6 GB'),
                            'Missing device or VRAM');
                        await wait(35);
                        await snap(small.m,'stats-gpu',Math.ceil(p.height)+92);
                        if (actual) ext.feed.readings.set('gpu',actual);
                        else ext.feed.readings.delete('gpu');
                        ext.pane.update('gpu');
                    } else {
                        const fileManager = Shell.AppSystem.get_default().lookup_app('org.gnome.Nautilus.desktop')?.get_app_info();
                        assert(fileManager?.get_icon(),'Missing File Manager icon fixture');
                        const key = 'top-'+metric;
                        const actual = ext.feed.readings.get(key);
                        const amounts = metric==='ram' ? [2289,488] : [10,5];
                        ext.feed.readings.set(key,{value:[[fileManager.get_name(),amounts[0]],['fixture-unknown-process',amounts[1]]]});
                        ext.pane.update(key);
                        const comparisonBars = descendants(ext.pane.metricBody).filter(node=>
                            node instanceof St.DrawingArea && node.height===5*small.scale && node.get_parent().visible);
                        assert(comparisonBars.length===2,'Missing process comparison bars');
                        if (metric==='ram') assert(labels(p).includes('2.4 GB') && labels(p).includes('512 MB'),
                            'Missing automatic GB and MB formatting');
                        const icons = descendants(ext.pane.metricBody).filter(node=>node instanceof St.Icon);
                        assert(icons.some(node=>node.gicon?.equal(fileManager.get_icon())),'Missing native app icon');
                        assert(icons.some(node=>node.gicon?.equal(Gio.ThemedIcon.new('application-x-executable-symbolic'))),
                            'Missing fallback process icon');
                        if (actual) ext.feed.readings.set(key,actual);
                        else ext.feed.readings.delete(key);
                        ext.pane.update(key);
                        await snap(small.m,'stats-'+metric,Math.ceil(p.height)+92);
                    }
                    assert(p.height+p.y-small.m.y<small.m.height,'Oversized '+metric+' view');
                }
            }
            if (kind==='usage') {
                const actual = ext.feed.readings.get('codex');
                const time = Math.floor(Date.now()/1000);
                ext.feed.readings.set('codex',{time,value:[
                    {minutes:300,used:28,reset:time+6000},{minutes:10080,used:100,reset:time+259200},
                ]});
                ext.pane.update('codex');
                const limits = labels(p);
                assert(['Weekly   100%','5-hour   28%','Left   0%','Session   34%','Left   42%'].every(value=>limits.includes(value)) &&
                    limits.filter(value=>value.startsWith('resets ')).length===4,'Incomplete quota detail');
                assert(descendants(p).filter(node=>node instanceof St.DrawingArea).length===2,
                    'Expected one double ring per provider');
                await wait(100);
                if (actual) ext.feed.readings.set('codex',actual);
                else ext.feed.readings.delete('codex');
                ext.pane.update('codex');
            }
            console.log('LUMA '+kind+' '+p.width+'×'+p.height);
            assert(p.height+p.y-small.m.y<small.m.height,'oversized '+kind);
            if (kind==='launcher') {
                ext.pane.entry.set_text('files');
                assert(ext.pane.results.length,'Launcher filter');
            }
            await snap(small.m,kind,Math.min(768,Math.ceil(p.height+92)));
            ext.close(true);
        }
        for (const role of ['dateMenu','quickSettings']) {
            ext.native(small,role,role==='dateMenu'?small.clock:small.quick);
            await wait(430);
            assert(ext.nativeMenu?.menu.isOpen,role+' did not open');
            await snap(small.m,role,680);
            ext.close(true);
        }
        console.log('LUMA menus OK');
        await wait(400);
        St.Settings.get().slow_down_factor = .75;
        const sample = {trackTitle:'After the Rain',trackArtists:['Test player'],status:'Playing',
            trackCoverUrl:'file://'+dir+'/cover.png',
            duration:247000000,position:93000000,sourceName:'Spotify',
            canGoPrevious:true,canGoNext:true};
        if (GLib.getenv('LUMA_STRESS')) {
            await until(()=>ext.feed.get('codex')?.[0]?.used===28);
            assert(ext.feed.get('codex')?.length===2,'Two limit periods');
            const bytes = GLib.file_get_contents(dir+'/home/calls')[1];
            assert(new TextDecoder().decode(bytes).trim()==='read','Repeated Codex request');
            console.log('LUMA delayed Codex cache OK');
        }
        const fixture=Gio.Subprocess.new(['/usr/bin/python3',dir+'/fixture-player.py'],Gio.SubprocessFlags.NONE);
        await until(()=>ext.player()?.trackTitle==='After the Rain');
        assert(ext.player()?.trackTitle==='After the Rain','MPRIS discovery');
        const realPlayer = ext.player;
        ext.time();
        await until(()=>!!ext.feed.get('art')?.icon);
        assert(ext.feed.get('art')?.icon,'Missing cover');
        assert(small.clock.height === small.h && small.clock.get_transformed_position()[1] === small.y &&
            small.musicIcon.height <= small.h, 'Playing artwork exceeds the bar');
        assert(ext.feed.get('palette')?.length===3,'Missing wallpaper colors');
        const business = new MessageTray.Source({title:'WhatsApp Business'});
        const personal = new MessageTray.Source({title:'WhatsApp Personal'});
        const notice = (source,overrides={}) => {
            const notification = new MessageTray.Notification({source,title:'Sample sender',body:'Sample message',...overrides});
            source.addNotification(notification);
            return notification;
        };
        const destination = ext.target;
        const openWhatsApp = ext.openWhatsApp;
        const banners = ext.notifications.get_boolean('show-banners');
        try {
            ext.target = () => small;
            ext.notifications.set_boolean('show-banners',true);
            const messages = new MessageTray.Source({title:'Messages'});
            Main.messageTray.add(messages);
            const first = notice(messages,{title:'Design review',body:'Starts in 10 minutes · Meeting room 3',iconName:'x-office-calendar-symbolic'});
            const alert = ext.notices.active;
            assert(alert?.bar===small && alert.motion.timeline && wide.clock.opacity===255,
                'Incoming notification did not expand the focused clock');
            assert(first.acknowledged && !Main.messageTray._banner && !Main.messageTray.queueCount,
                'A second notification banner was displayed');
            await settled(alert.motion.timeline);
            assert(!small.clock.opacity,'Clock remained visible behind notification');
            assert(alert.actor.y===small.y && labels(alert.actor).includes('Design review') &&
                labels(alert.actor).includes('Starts in 10 minutes · Meeting room 3'),'Missing notification content');
            await snap({x:alert.actor.x-36,y:small.m.y,width:alert.actor.width+72,height:140},'notification',140);
            const second = notice(messages);
            assert(ext.notices.pending.length===1,'Burst was not queued');
            alert.dismiss.emit('clicked',1);
            const collapse = alert.motion.timeline;
            let crossfade = false;
            collapse.connect('new-frame',()=>{
                if (small.clock.opacity>0 && small.clock.opacity<255 && alert.actor.opacity>0) crossfade=true;
            });
            await settled(collapse);
            assert(crossfade,'Clock and notification did not crossfade');
            await settled(ext.notices.active?.motion.timeline);
            assert(ext.notices.active?.item.notification===second && ext.recentNotices().some(i=>i.notification===first),
                'Hiding the preview should keep the notification in history');
            let activated=0;
            second.connect('activated',()=>activated++);
            ext.notices.active.open.emit('clicked',1);
            assert(activated===1 && !ext.notices.active && small.clock.opacity===255,'Incorrect notification activation');
            const withdrawn = notice(messages);
            withdrawn.destroy();
            assert(!ext.notices.active && small.clock.opacity===255,'Withdrawn notification stayed visible');
            ext.player=()=>null;
            ext.time();
            await wait(330);
            notice(messages);
            const changing = ext.notices.active;
            await settled(changing.motion.timeline);
            changing.close();
            const widths = [];
            let switched = false;
            const transition = changing.motion.timeline;
            transition.connect('new-frame',()=>{
                widths.push(changing.motion.surface.width);
                if (!switched && transition.get_progress()>=.4) {
                    switched = true;
                    ext.player=realPlayer;
                    ext.time();
                }
            });
            await settled(transition);
            assert(switched && widths.every((w,i)=>!i || w<=widths[i-1]) && !small.clockMotion &&
                small.playing && small.clock.opacity===255,'Switching to music reversed the closing pill');
            const actionNotice = new MessageTray.Notification({source:messages,title:'Calendar',body:'A meeting is starting'});
            actionNotice.addAction('Snooze',()=>activated++);
            messages.addNotification(actionNotice);
            ext.notices.active.actor.last_child.first_child.emit('clicked',1);
            assert(activated===2 && !ext.notices.active,'Banner action did not run');
            notice(messages);
            ext.settings.set_boolean('notification-previews',false);
            assert(!ext.notices.active && !ext.recentNotices().length,'Disabled preview still visible');
            ext.settings.set_boolean('notification-previews',true);
            St.Settings.get().inhibit_animations();
            try {
                notice(messages);
                assert(ext.notices.active && !ext.notices.active.motion.timeline,'Reduced motion preview');
                ext.notices.active.close();
                assert(!ext.notices.active && small.clock.opacity===255,'Reduced motion restore');
            } finally { St.Settings.get().uninhibit_animations(); }
            messages.destroy();
            console.log('LUMA notification expansion, actions, queue and privacy OK');
            const jack = {wired:{id:'wired:50',name:'Wired IEM',connection:'3.5 mm jack'}};
            const previousWired = ext.wired;
            ext.wired = null;
            ext.syncWired([jack]);
            assert(!ext.headset, 'Existing jack triggered an alert on startup');
            ext.syncWired([]);
            ext.syncWired([jack]);
            const wiredCard = ext.headset;
            assert(wiredCard && labels(wiredCard.actor).join()==='Connected,Wired IEM,3.5 mm jack',
                'Wired connection card missing');
            ext.syncWired([{...jack, active:true}]);
            assert(ext.headset===wiredCard, 'Output switch replayed connection');
            ext.syncWired([]);
            await wait(300);
            assert(!ext.headset, 'Unplug did not dismiss wired connection');
            await checkUsbAudio(ext,assert);
            ext.wired = previousWired;
            const buds = {event:'connect',id:1,name:'OnePlus Buds 4'};
            ext.headsetNotice(buds);
            const card = ext.headset;
            assert(card?.bar === small && card.motion.timeline, 'Headset should expand the focused capsule');
            ext.headsetNotice({event:'levels',id:1,battery:73});
            assert(labels(card.actor).includes('73%'), 'BlueZ battery missing');
            ext.headsetNotice({event:'levels',id:1,left:80,right:70,case:40});
            ext.headsetNotice({event:'levels',id:2,left:12});
            await wait(370);
            assert(labels(card.actor).join() === 'Connected,OnePlus Buds 4,L,80%,R,70%,Case,40%',
                'Incorrect component values');
            assert(!small.clock.opacity && !card.motion.timeline && card.actor.y === small.clock.get_transformed_position()[1],
                'Headset motion did not settle at the clock');
            await snap({x:card.actor.x-42,y:small.m.y,width:card.actor.width+84,height:158},'headset',158);
            ext.headsetNotice({event:'disconnect',id:1});
            await wait(300);
            assert(!ext.headset && small.clock.opacity === 255 && small.playing,'Playback capsule did not return');
            small.show(false);
            await wait(200);
            ext.headsetNotice(buds);
            assert(ext.headset?.bar === small && !small.shown, 'Hidden bar missed the connection');
            await wait(5900);
            assert(!ext.headset && !small.shown && small.clock.opacity === 255, 'Auto-dismiss disturbed auto-hide');
            small.show(true);
            await wait(250);
            St.Settings.get().inhibit_animations();
            try {
                ext.headsetNotice(buds);
                assert(!ext.headset.motion.timeline,'Headset ignored reduced motion');
                ext.headsetNotice({event:'disconnect',id:1});
                assert(!ext.headset,'Reduced-motion headset dismissal');
            } finally { St.Settings.get().uninhibit_animations(); }
            console.log('LUMA headset connection and battery OK');
            Main.messageTray.add(business);
            Main.messageTray.add(personal);
            notice(business);
            const businessCard = ext.notices.active;
            assert(businessCard?.bar===small && wide.playing,'Wrong alert display');
            assert(descendants(businessCard.actor).some(a=>a instanceof St.Icon &&
                a.gicon?.get_names?.().includes('chat-message-new-symbolic')),'Missing generic messaging icon');
            assert(labels(businessCard.actor).filter(Boolean).join()==='WhatsApp Business,New message','Account preview exposed sender or text');
            await wait(300);
            await snap(small.m,'contextual-alert',130);
            await wait(4700);
            assert(!ext.notices.active && small.clock.opacity===255 && small.playing,'Alert did not expire back to media');
            notice(personal);
            let opened;
            ext.openWhatsApp = account=>{ opened=account; };
            ext.notices.active.open.emit('clicked',1);
            assert(opened==='personal' && !ext.pane,'Alert opened the wrong account');
            ext.activate({get_id:()=> 'vicinae-whatsapp-business.desktop'},small.m.index);
            assert(opened==='business','Pinned WhatsApp launch bypassed account window routing');
            ext.notifications.set_boolean('show-banners',false);
            ext.headsetNotice(buds);
            assert(!ext.headset,'Do Not Disturb allowed a headset alert');
            notice(business);
            assert(!ext.notices.active,'Do Not Disturb allowed a contextual alert');
        } finally {
            ext.target = destination;
            ext.openWhatsApp = openWhatsApp;
            ext.notifications.set_boolean('show-banners',banners);
            ext.notices.clear();
            business.destroy();
            personal.destroy();
        }
        console.log('LUMA contextual WhatsApp alerts OK');
        const levelScale = bar => bar.levels.get_children().map(mark => mark.scale_y).join(',');
        const levelMoves = bar => bar.levels.get_children().every(mark =>
            !!mark.get_transition('luma-playback-level'));
        await wait(2200);
        const initialLevels = ext.bars.map(levelScale);
        await wait(157);
        for (const [index, bar] of ext.bars.entries())
            assert(levelMoves(bar) && levelScale(bar)!==initialLevels[index],'Sustained playback motion');
        small.show(false);
        assert(!levelMoves(small) && levelMoves(wide),'Hidden display paused independently');
        small.show(true);
        await wait(260);
        assert(levelMoves(small),'Playback motion on reveal');
        St.Settings.get().inhibit_animations();
        try {
            assert(ext.bars.every(bar=>!levelMoves(bar)),'Reduced motion stops all playback bars');
        } finally {
            St.Settings.get().uninhibit_animations();
        }
        assert(ext.bars.every(levelMoves),'Playback motion resumes after reduced motion');
        await wait(380);
        ext.open(small,'home',small.clock);
        await wait(360);
        await until(()=>ext.pane.elapsed?.text.startsWith('1:'));
        assert(ext.pane.length.text==='4:07' && ext.pane.elapsed.text.startsWith('1:'),'Playback time');
        const backdrop = ext.pane.artworkBackdrop;
        ext.settings.set_string('today-background','iris');
        assert(!ext.pane.mesh && backdrop.visible,'Background changed the music artwork');
        ext.settings.reset('today-background');
        assert(!ext.pane.actor.has_style_class_name('lu-idle') && !small.clock.opacity,
            'Player has a second clock or idle background');
        const glows = backdrop.get_children().filter(node=>node instanceof St.DrawingArea);
        assert(backdrop.width===ext.pane.actor.width && backdrop.height===ext.pane.actor.height,
            'Artwork gradient must span the whole widget');
        assert(ext.pane.mediaBox.first_child.width===ext.pane.mediaBox.width,
            'Artwork background narrowed the player controls');
        assert(ext.feed.get('art')?.accents?.length===2 && glows.length===2 &&
            glows.every(glow=>glow.get_transition(artworkDrift)),'Missing artwork drift');
        const glowPositions = glows.map(glow=>glow.translation_x);
        await wait(300);
        assert(glows.every((glow,i)=>glow.translation_x!==glowPositions[i]),'Artwork gradient did not move');
        St.Settings.get().inhibit_animations();
        try {
            assert(glows.every(glow=>!glow.get_transition(artworkDrift)),'Artwork motion ignored reduced motion');
        } finally { St.Settings.get().uninhibit_animations(); }
        await snap(small.m,'media',Math.ceil(ext.pane.actor.height)+90);
        await wait(650);
        await snap(small.m,'media-flow',Math.ceil(ext.pane.actor.height)+90);
        await snap(wide.m,'playing');
        assert(ext.pane.actor.height<small.m.height-60,'Oversized music card');
        const panel = ext.pane.actor;
        const shadowBounds = [panel.x-small.m.x,panel.y-small.m.y,panel.width,panel.height];
        ext.close(true);
        assert(glows.every(glow=>!glow.get_transition(artworkDrift)),'Closed panel kept animating');
        await wait(380);
        // The same wallpaper pixels outside the widget must remain unchanged.
        await snap(small.m,'media-closed',Math.ceil(shadowBounds[3])+90);
        // The neighboring pills slide outward on open. Record the closed
        // positions so their pixels are not mistaken for panel shadows.
        const leftEnd = small.left.get_transformed_position()[0]+small.left.width-small.m.x;
        const rightStart = small.right.get_transformed_position()[0]-small.m.x;
        GLib.file_set_contents(dir+'/media-bounds.json',JSON.stringify([...shadowBounds,small.h,leftEnd,rightStart]));
        ext.open(small,'home',small.clock);
        await wait(350);
        const reused=ext.pane.actor;
        ext.player().playPause();
        await until(()=>ext.player()?.status==='Paused');
        assert(!small.playing && !small.levels.visible && ext.bars.every(bar=>!levelMoves(bar)) &&
            glows.every(glow=>!glow.get_transition(artworkDrift)),'Pause state');
        ext.player().playPause();
        await until(()=>ext.player()?.status==='Playing');
        assert(small.playing && small.levels.visible && ext.bars.every(levelMoves) &&
            glows.every(glow=>glow.get_transition(artworkDrift)),'Resume state');
        ext.close(true);
        ext.open(wide,'home',wide.clock);
        assert(ext.pane.actor===reused,'Warm player reuse');
        await wait(400);
        assert(small.clock.opacity === 255 && wide.clock.opacity === 0, 'Clock visibility leaked between displays');
        ext.close(true);
        fixture.force_exit();
        await until(()=>!ext.player());
        console.log('LUMA MPRIS cover, progress and controls OK');
        ext.player = ()=>sample;
        ext.time();
        const bg=new Gio.Settings({schema_id:'org.gnome.desktop.background'});
        const original=bg.get_string('picture-uri');
        const originalPalette=ext.feed.get('palette');
        bg.set_string('picture-uri','file://'+dir+'/light.png');
        await until(()=>ext.feed.get('palette') && ext.feed.get('palette')!==originalPalette);
        await wait(1000);
        assert(ext.feed.get('palette') && ext.feed.get('palette')!==originalPalette,'Changing palette');
        await snap(wide.m,'light');
        bg.set_string('picture-uri',original);
        await wait(750);
        const cycles = GLib.getenv('LUMA_STRESS') ? 30 : 1;
        for (const bar of ext.bars) {
            const lag = [], finish = [], readings = [];
            ext.open(bar,'home',bar.clock);
            const early = ext.pane;
            assert(early.motion.blur,'Missing single-actor focus blur');
            await new Promise(resolve => {
                const opening = early.motion.timeline;
                const id = opening.connect('new-frame', () => {
                    if (opening.get_progress() < .2) return;
                    opening.disconnect(id);
                    resolve();
                });
            });
            const partial = early.motion.snapshot();
            ext.close();
            assert(sameBounds(early.motion.snapshot().bounds,partial.bounds),'Closing jumped from a partial open');
            await settled(early.motion.timeline);
            assert(!early.motion.surface.visible,'Early close left a visible surface');
            for (let n=0;n<cycles;n++) {
                bar.show(true);
                const start = GLib.get_monotonic_time();
                ext.open(bar,'home',bar.clock);
                const {actor:p, motion} = ext.pane;
                const opening = motion.timeline;
                const capsule = motion.capsule();
                assert(opening?.get_duration()===260,'No open transition');
                assert(sameBounds(motion.snapshot().bounds, capsule),'Panel must begin inside the capsule');
                const now = ()=>(GLib.get_monotonic_time()-start)/1000;
                let first = false;
                let anchored = true;
                opening.connect('new-frame',(_t,t)=>{
                    const {bounds, opacity} = motion.snapshot();
                    anchored &&= Math.abs(bounds[1]-capsule[1]) < .1 &&
                        Math.abs(bounds[0]+bounds[2]/2 - (bar.m.x+bar.m.width/2)) <= .5;
                    if (n===0 && readings.length<6) readings.push([now(),t,bounds[3],opacity]);
                    if (!first && bounds[3]>capsule[3]) {first=true;lag.push(now());}
                });
                opening.connect('completed',()=>finish.push(now()));
                sample.trackTitle='Studio session '+(n+1);
                ext.time();
                await settled(opening);
                assert(anchored && bar.clock.opacity === 0, 'Clock moved off its center or remained visible');
                assert(p.opacity===255 && sameBounds(motion.snapshot().bounds, motion.panel()),'Opening stalled');
                assert(!motion.blur && bar.left.translation_x < 0 && bar.right.translation_x > 0,
                    'Blur remained or adjacent pills failed to move');
                assert(p.has_clip===false,'Controls remained clipped after opening');
                ext.close();
                const old = [...ext.retired][0];
                const closing = old.motion.timeline;
                assert(closing?.get_duration()===200,'Missing close animation');
                // Headless Mutter advances its synthetic frame clock faster than wall time.
                await new Promise(resolve=>{
                    let id = closing.connect('new-frame', () => {
                        if (old.actor && old.actor.opacity > 0 && old.actor.opacity < 255) {
                            closing.disconnect(id);
                            resolve();
                        }
                    });
                    closing.connect('stopped',resolve);
                });
                assert(old.actor?.opacity>0 && old.actor?.opacity<255,'No intermediate close frame');
                const state = old.motion.snapshot();
                ext.open(bar,'home',bar.clock);
                const resumed = ext.pane.motion.snapshot();
                assert(resumed.opacity===state.opacity && sameBounds(resumed.bounds,state.bounds),'Panel restart');
                await settled(ext.pane.motion.timeline);
                assert(ext.pane.actor.opacity===255,'Panel stuck');
                ext.close();
                await settled([...ext.retired][0]?.motion.timeline);
                await wait(16);
                assert(!ext.retired.size && bar.clock.opacity === 255,'Leaked panel or missing clock');
            }
            const p95 = list => list.sort((a,b)=>a-b)[Math.ceil(list.length*.95)-1];
            console.log('LUMA cycles '+cycles+' monitor '+bar.m.index+' first '+p95(lag)+' finished '+p95(finish)+' sample '+JSON.stringify(readings));
        }
        St.Settings.get().inhibit_animations();
        try {
            ext.open(small,'home',small.clock);
            const {actor, motion} = ext.pane;
            assert(actor.opacity===255 && small.clock.opacity===0 && !motion.timeline &&
                sameBounds(motion.snapshot().bounds,motion.panel()),'Reduce motion');
            ext.close();
            assert(!ext.retired.size && small.clock.opacity === 255,'Reduced motion close');
        } finally {St.Settings.get().uninhibit_animations();}
        ext.player = realPlayer;
        ext.time();
        console.log('LUMA reversals OK');
        const app = Shell.AppSystem.get_default().lookup_app('org.luma.Fixture.desktop');
        assert(app,'No test app');
        ext.activate(app,small.m.index);
        await until(()=>app.get_windows()[0]?.get_monitor()===small.m.index);
        const w = app.get_windows()[0];
        assert(w?.get_monitor()===small.m.index,'Initial placement '+w?.get_monitor()+' vs '+small.m.index);
        assert(small.groups.length===11 && wide.groups.length===10,'Local running group');
        assert(ext.target(w)===small,'Keyboard destination');
        const seat = Clutter.get_default_backend().get_default_seat();
        const pointer = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
        const moveTo = async (x, y) => {
            // Place the pointer on the intended monitor before injecting the click.
            seat.warp_pointer(Math.round(x), Math.round(y));
            await wait(65);
            let [pointerX, pointerY] = global.get_pointer();
            if (Math.abs(pointerX - x) > 1 || Math.abs(pointerY - y) > 1) {
                pointer.notify_relative_motion(GLib.get_monotonic_time(), x - pointerX, y - pointerY);
                await wait(90);
                [pointerX, pointerY] = global.get_pointer();
            }
            assert(Math.abs(pointerX - x) <= 1 && Math.abs(pointerY - y) <= 1,
                'Test pointer failed to reach ' + [x, y] + ' and landed at ' + [pointerX, pointerY]);
        };
        const click = async (x, y) => {
            await moveTo(x, y);
            pointer.notify_button(GLib.get_monotonic_time(), 1, Clutter.ButtonState.PRESSED);
            await wait(45);
            pointer.notify_button(GLib.get_monotonic_time(), 1, Clutter.ButtonState.RELEASED);
            await wait(70);
        };
        const frame = w.get_frame_rect();
        const clickActor = async actor => {
            const [x, y] = actor.get_transformed_position();
            const [width, height] = actor.get_transformed_size();
            await click(x + width / 2, y + height / 2);
        };
        const middle = wide.m.x + wide.m.width/2;
        await moveTo(middle, wide.m.y + 30);
        await wait(520);
        assert(ext.pane?.hover && ext.pane.bar === wide && !wide.clock.opacity,
            'Hover lost the center pill during expansion');
        await moveTo(middle, wide.m.y + 155);
        await wait(220);
        assert(ext.pane?.hover, 'Moving into the expanded pill dismissed it');
        await moveTo(middle, wide.m.y + 680);
        await wait(480);
        assert(!ext.pane && wide.clock.opacity === 255, 'Hover exit did not restore the clock');
        for (const bar of [small, wide]) {
            ext.open(bar, 'home', bar.clock);
            await wait(330);
            const pane = ext.pane;
            const [x, y] = pane.actor.get_transformed_position();
            await click(x + 20, y + 24);
            assert(ext.pane === pane, 'Clicking inside the widget should keep it open');
            // The taller Today panel now covers the center of the fixture window.
            const outsideX = frame.x + 24;
            assert(outsideX < x || outsideX >= x + pane.actor.width, 'Outside test point is over the panel');
            await click(outsideX, frame.y + frame.height - 25);
            assert(!ext.pane, 'Clicking a Wayland window should close the widget');
        }
        const other = ext.bars.find(bar => bar !== small && bar !== wide);
        ext.open(wide, 'more', wide.more);
        await wait(330);
        await click(other.m.x + 190, other.m.y + other.m.height - 120);
        assert(!ext.pane, 'Clicking the desktop on another display should close the widget');
        if (!small.shown) {
            await moveTo(small.m.x+small.m.width-140,small.m.y+1);
            await wait(350);
            assert(small.shown, 'Could not reveal the hidden bar on the small monitor');
        }
        ext.open(wide, 'more', wide.more);
        await wait(330);
        await clickActor(small.more);
        assert(ext.pane?.bar === small && ext.pane.kind === 'more', 'A click on another widget should switch to it');
        await clickActor(small.more);
        assert(!ext.pane, 'Clicking the opener again should close an ordinary widget');
        ext.open(wide, 'launcher', wide.launcher);
        await wait(330);
        await clickActor(wide.launcher);
        assert(!ext.pane, 'Clicking the opener again should close the modal launcher');
        ext.native(wide, 'quickSettings', wide.quick);
        await wait(330);
        assert(ext.nativeMenu?.menu.isOpen, 'Quick settings should open after dismissing the launcher');
        await click(other.m.x + 190, other.m.y + other.m.height - 120);
        assert(!ext.nativeMenu, 'Clicking outside quick settings should close it');
        console.log('LUMA outside clicks OK');
        const maximizeArgs = typeof w.set_maximize_flags === 'function' ? [] : [Meta.MaximizeFlags.BOTH];
        w.maximize(...maximizeArgs);
        await wait(650);
        assert(!small.shown && wide.shown,'Independent hide');
        // Today covers the clock and can consume the pointer's return to the
        // top margin. Catch even a single fade before the edge reveals it again.
        const returnX = small.m.x + small.m.width/2 - 59*small.scale;
        for (const offset of [0,1,3,6]) {
            await moveTo(returnX,small.m.y);
            await until(()=>small.root.opacity===255 && small.shown);
            await moveTo(returnX,small.y+small.h/2);
            await until(()=>ext.pane?.kind==='home');
            assert(ext.pane?.hover && ext.pane.bar===small,'Today did not open on hover');
            await moveTo(returnX,small.m.y+160*small.scale);
            ext.queue();
            await wait(ext.settings.get_int('hide-delay')+200);
            assert(ext.pane?.kind==='home' && !small.hold,'Today must be holding the bar open alone');
            let faded = false;
            const signal = small.root.connect('notify::opacity',()=>{faded ||= small.root.opacity<255;});
            try {
                await moveTo(returnX,small.m.y+offset);
                await wait(950);
                assert(!ext.pane && small.shown && small.hold && small.root.mapped && !faded,
                    'Bar flickered after returning from Today at offset '+offset);
            } finally {
                small.root.disconnect(signal);
            }
            await moveTo(returnX,small.m.y+small.m.height-60);
            await wait(ext.settings.get_int('hide-delay')+350);
            assert(!small.shown && !small.root.visible,'Bar remained after leaving the edge');
        }
        console.log('LUMA maximized Today return at 0, 1, 3 and 6 px OK');
        const checkReentry = async () => {
            const x = small.m.x + small.m.width/2 + 230;
            const inside = small.m.y + 18*small.scale;
            const outside = small.m.y + 160*small.scale;
            assert(!small.compositing,'Hidden bar retained a compositor request');
            await moveTo(x,small.m.y);
            await until(()=>small.shown && small.root.opacity===255);
            assert(small.shown && small.hold,'Edge did not reveal the bar');
            assert(small.compositing===small.builtIn && !wide.compositing,
                'Compositing should be requested only by a covered built-in display');
            // Use a real fading frame so the test follows the compositor's
            // frame clock even under load. Return below the two-pixel edge.
            let returned = false;
            const id = small.root.connect('notify::opacity',()=>{
                if (returned || small.shown || small.root.opacity>80 || !small.root.opacity) return;
                returned = true;
                pointer.notify_relative_motion(GLib.get_monotonic_time(),0,inside-outside);
            });
            try {
                await moveTo(x,outside);
                await wait(ext.settings.get_int('hide-delay')+600);
            } finally {
                small.root.disconnect(id);
            }
            assert(returned && small.inStrip(...global.get_pointer()),'Pointer missed closing strip');
            assert(small.shown && small.hold && small.root.mapped && small.root.opacity===255 &&
                !small.edge.reactive,'Returning during the fade failed to recover the bar');
            assert(small.compositing===small.builtIn,'Interrupted fade lost the compositor request');
            await moveTo(x,outside);
            await wait(ext.settings.get_int('hide-delay')+350);
            assert(!small.shown && !small.root.visible && small.edge.reactive &&
                small.edge.height===2*small.scale,'Recovery zone remained after closing');
            assert(!small.compositing,'Compositing remained active after the fade');
            await moveTo(x,inside);
            await wait(ext.settings.get_int('reveal-delay')+120);
            assert(!small.shown,'A fully hidden bar should only reveal from the edge');
            await moveTo(x,outside);
        };
        // Headless outputs are external. Exercise the laptop code path with
        // Mutter's actual API and the same input sequence used on an external.
        assert(!small.builtIn && !wide.builtIn,'Unexpected physical monitor in virtual session');
        await checkReentry();
        small.builtIn = true;
        await checkReentry();
        console.log('LUMA maximized mid-fade reentry OK');
        ext.settings.set_boolean('auto-hide',false);
        await wait(450);
        assert(small.shown,'Disabling window overlap hiding should reveal the bar');
        assert(!small.compositing,'Ordinary desktop must not force compositing');
        ext.settings.reset('auto-hide');
        w.unmaximize(...maximizeArgs);
        await wait(430);
        w.make_fullscreen();
        await until(()=>small.m.inFullscreen && !small.shown);
        assert(small.m.inFullscreen && !small.shown,'Fullscreen app must initially cover the bar');
        await checkReentry();
        console.log('LUMA fullscreen mid-fade reentry OK');
        for (const offset of [280,480]) {
            const x = small.m.x+offset;
            await moveTo(x,small.m.y);
            await wait(800);
            assert(small.shown && small.root.mapped && small.root.opacity===255,
                'The exposed bar must stay up while the pointer rests on the edge');
            await moveTo(x,small.y+small.h/2);
            await wait(550);
            assert(small.shown,'Moving from the edge over a pill dismissed the bar');
            // At the new icon spacing the second hover can open a window
            // preview. Leave the entire popup as well as the bar.
            const preview = ext.pane?.kind === 'preview' && ext.pane.bar === small;
            if (preview) console.log('LUMA fullscreen app preview',ext.pane.actor.y-small.m.y,ext.pane.actor.height);
            await moveTo(x,small.m.y+small.m.height-60);
            await wait(800 + (preview ? 180 : 0));
            assert(!ext.pane && !small.shown && !small.root.visible,'Bar did not hide after leaving fullscreen controls');
        }
        w.unmake_fullscreen();
        await wait(480);
        small.builtIn = false;
        small.syncCompositing();
        console.log('LUMA repeated fullscreen reveal and dismissal OK');
        console.log('LUMA placement and hide OK, new window support '+app.can_open_new_window());
        ext.activate(app,wide.m.index);
        await until(()=>app.get_windows().some(v=>v.get_monitor()===wide.m.index));
        assert(app.get_windows().length===2 && w.get_monitor()===small.m.index &&
            app.get_windows().some(v=>v.get_monitor()===wide.m.index),'New window on other display');
        ext.open(small,'preview',small.more,small.groups.find(g=>g.app===app));
        await wait(340);
        await snap(small.m,'windows',342);
        ext.close(true);
        ext.open(wide,'switcher',wide.clock,false);
        await wait(360);
        const switcher = ext.pane;
        assert(switcher.actor.y === wide.y+wide.h+5*wide.scale,'Switcher belongs under the display bar');
        assert(switcher.switchQuery.text==='Type to find a window','Switcher search prompt');
        assert(switcher.list.get_n_children()===2 && labels(switcher.list).includes('Luma Fixture'),
            'Switcher shows named window cards');
        const tile = switcher.list.get_first_child();
        const thumb = tile.first_child.child.first_child;
        assert(thumb.width === tile.width - 8*wide.scale && thumb.height === 116*wide.scale,
            'Alt+Tab preview should fill the card with a four-pixel inset');
        assert(switcher.list.get_child_at_index(1).x - tile.x - tile.width === 2*wide.scale,
            'Alt+Tab card spacing changed');
        const number = tile.get_child_at_index(1);
        const dismiss = tile.get_last_child();
        assert(number.x < tile.width/4 && dismiss.x > tile.width/2 &&
            number.y < tile.height/4 && dismiss.y < tile.height/4,'Window controls sit in the preview corners');
        const highlight = switcher.selection;
        const selectionMatches = () => highlight.visible && sameBounds(
            highlight.get_transformed_position(),switcher.selectedWindow.get_transformed_position());
        assert(selectionMatches(),'Initial switcher selection is misaligned');
        switcher.move(-1);
        assert(highlight.get_transition('translation-x'),'Switcher selection did not animate');
        switcher.move(1);
        await wait(190);
        assert(selectionMatches(),'Interrupted selection did not settle on its preview');
        await snap(wide.m,'switcher-highlight',Math.ceil(switcher.actor.y-wide.m.y+switcher.actor.height+28));
        const key = symbol=>({type:()=>Clutter.EventType.KEY_PRESS,get_key_symbol:()=>symbol});
        ext.pane.query='';
        ext.pane.capture(key(Clutter.KEY_l));
        assert(ext.pane.query==='l' && ext.pane.switchQuery.text==='l' && ext.pane.results.length===2,'Type to filter');
        ext.pane.capture(key(Clutter.KEY_Escape));
        assert(!ext.pane,'Escape');
        ext.open(small,'switcher',small.clock,false);
        await wait(320);
        assert(ext.pane.actor.y===small.y+small.h+5*small.scale,'Switcher follows the compact display bar');
        ext.pane.capture({type:()=>Clutter.EventType.KEY_RELEASE,get_key_symbol:()=>Clutter.KEY_Alt_L});
        assert(!ext.pane,'Selection');
        const win = app.get_windows().find(v=>v!==w);
        win.move_to_monitor(small.m.index);
        await wait(490);
        assert(wide.groups.length===10 && small.groups.find(g=>g.app===app)?.windows.length===2,'Moved indicator');
        win.minimize();
        await wait(380);
        ext.open(small,'preview',small.more,small.groups.find(g=>g.app===app));
        await wait(350);
        win.delete(global.get_current_time());
        await wait(520);
        assert(!ext.pane,'Closed preview');
        w.delete(global.get_current_time());
        console.log('LUMA lifecycle and switcher OK');
        await wait(460);
        // The private compositor and session bus have no access to the desktop seat.
        const keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        const keyEvent = (sym,state)=>keyboard.notify_keyval(GLib.get_monotonic_time(),sym,state);
        const chord = async (modifier,key)=>{
            keyEvent(modifier,Clutter.KeyState.PRESSED);
            await wait(55);
            keyEvent(key,Clutter.KeyState.PRESSED);
            await wait(40);
            keyEvent(key,Clutter.KeyState.RELEASED);
            keyEvent(modifier,Clutter.KeyState.RELEASED);
            await wait(400);
        };
        await chord(Clutter.KEY_Super_L,Clutter.KEY_s);
        assert(ext.pane?.kind==='flow','Quick settings shortcut should open Flow');
        await chord(Clutter.KEY_Super_L,Clutter.KEY_s);
        assert(!ext.pane,'Quick settings shortcut should dismiss Flow');
        await chord(Clutter.KEY_Control_L,Clutter.KEY_F9);
        assert(ext.pane?.kind==='history','History keybinding');
        ext.close(true);
        await chord(Clutter.KEY_Super_L,Clutter.KEY_slash);
        assert(ext.pane?.kind==='launcher','Launcher keybinding');
        ext.close(true);
        const pins = ext.favorites.getFavorites().map(a=>a.get_id());
        const settings = new Gio.Settings({schema_id:'org.gnome.shell'});
        const order = pins.slice();
        order[2] = app.get_id();
        settings.set_strv('favorite-apps',order);
        await wait(400);
        await chord(Clutter.KEY_Super_L,Clutter.KEY_3);
        await until(()=>app.get_windows().length===1);
        assert(app.get_windows().length===1,'Numbered shortcut');
        settings.set_strv('favorite-apps',pins);
        keyEvent(Clutter.KEY_Alt_L,Clutter.KeyState.PRESSED);
        await wait(60);
        keyEvent(Clutter.KEY_Tab,Clutter.KeyState.PRESSED);
        await wait(50);
        keyEvent(Clutter.KEY_Tab,Clutter.KeyState.RELEASED);
        await wait(250);
        assert(ext.pane?.kind==='switcher','Alt Tab');
        keyEvent(Clutter.KEY_l,Clutter.KeyState.PRESSED);
        await wait(55);
        keyEvent(Clutter.KEY_l,Clutter.KeyState.RELEASED);
        await wait(150);
        assert(ext.pane.query==='l','Alt Tab search query '+JSON.stringify(ext.pane.query));
        keyEvent(Clutter.KEY_Alt_L,Clutter.KeyState.RELEASED);
        await wait(420);
        assert(!ext.pane && global.display.focus_window===app.get_windows()[0],'Alt release');
        app.get_windows()[0].delete(global.get_current_time());
        console.log('LUMA shortcuts OK');
        await wait(420);
        const oldFeed = ext.feed.child;
        assert(oldFeed,'Reading process');
        oldFeed.force_exit();
        await wait(3700);
        assert(ext.feed.ready && ext.feed.child!==oldFeed && Number.isFinite(ext.feed.get('cpu')),'Failed helper recovery');
        console.log('LUMA recovery OK');
        ext.open(small,'more',small.more);
        await wait(210);
        ext.rebuild();
        await wait(400);
        assert(!ext.pane && ext.bars.length===3,'Hotplug rebuild');
        assert(!ext.widgetCache.size,'Monitor rebuild left cached panels');
        console.log('LUMA rebuild OK');
        ext.settings.set_int('pill-width',110);
        ext.settings.set_int('pill-height',48);
        await wait(650);
        for (const bar of ext.bars) {
            bar.tray.show();
            bar.ncount.text = '99+';
            bar.ncount.show();
            bar.headphoneIcon.show();
            bar.temperature.text = '28°';
        }
        await wait(350);
        for (const bar of ext.bars) {
            assert(bar.weather.visible && bar.weather.mapped && bar.weather.width>0,
                'Weather was displaced at maximum pill size');
            assert(bar.right.x+bar.right.translation_x >= bar.clock.x+bar.clock.width,
                'Weather overlapped the center clock');
            assert(bar.left.x+bar.left.width+bar.left.translation_x <= bar.clock.x,
                'Apps and memory overlapped the center clock');
        }
        ext.settings.set_boolean('show-weather',false);
        ext.settings.set_boolean('show-cpu',false);
        ext.settings.set_boolean('show-claude',false);
        await wait(500);
        assert(ext.bars.every(b=>!b.weather && !b.stats.cpu && !b.stats.claude),'Widget settings did not apply');
        for (const bar of ext.bars) {
            bar.updateBattery(powerFixture);
            assert(bar.batteryIcon.visible && bar.quick.accessible_name.includes('84%'),'Battery fallback in Flow');
        }
        ext.settings.reset('show-weather');
        ext.settings.reset('show-cpu');
        ext.settings.set_boolean('bottom-bar',true);
        ext.settings.set_int('pill-width',100);
        ext.settings.set_int('pill-height',42);
        await wait(700);
        const lower = ext.bars.find(bar=>bar.m.width===1366);
        assert(lower.bottom && lower.clock.width === 165*lower.scale && lower.h === 42*lower.scale,
            'Live pill dimensions');
        lower.weather.emit('clicked',1);
        await wait(340);
        assert(lower.weather.opacity===0 && ext.pane.actor.y+ext.pane.actor.height===lower.y+lower.h,
            'Bottom weather did not expand upward from its pill');
        ext.close();
        await wait(280);
        assert(lower.weather.opacity===255,'Bottom weather did not restore its pill');
        ext.open(lower,'home',lower.clock);
        await wait(400);
        assert(ext.pane.actor.y + ext.pane.actor.height === lower.y+lower.h,
            'The lower pill must expand upward');
        ext.close(true);
        ext.open(lower,'more',lower.more);
        await wait(340);
        assert(ext.pane.actor.y>=lower.m.y && ext.pane.actor.y+ext.pane.actor.height<lower.y,
            'Bottom control center crossed a display edge');
        ext.close(true);
        for (const key of ['bottom-bar','pill-height','pill-width']) ext.settings.reset(key);
        await wait(600);
        const diode = new Gio.Settings({schema_id:'net.launchpad.Diodon.clipboard'});
        assert(!diode.get_boolean('use-clipboard'),'Diodon pause');
        ext.settings.set_boolean('clipboard-enabled',false);
        await wait(820);
        assert(!ext.history && !ext.historyBound && diode.get_boolean('use-clipboard'),'Resuming Diodon');
        ext.settings.set_boolean('clipboard-enabled',true);
        await wait(810);
        assert(ext.history && ext.historyBound && !diode.get_boolean('use-clipboard'),'Pausing Diodon again');
        assert(ext.history.entries.length===1 && ext.history.entries[0].text,'Only pinned text after unpin');
        console.log('LUMA clipboard handback OK');
        await wait(500);
        assert(GLib.file_test(dir+'/state/luma/handover.json',GLib.FileTest.EXISTS),'Session handover');
        Main.extensionManager.disableExtension('luma@athul.local');
        await wait(3000);
        assert(!ext.live && Main.layoutManager.panelBox.visible && !ext.bars.length,'Restore panel');
        assert(!GLib.file_test(dir+'/state/luma/handover.json',GLib.FileTest.EXISTS),'Restore settings');
        assert(Main.extensionManager.lookup('ubuntu-dock@ubuntu.com')?.state===1,'Dock restoration');
        console.log('LUMA restoration OK');
        GLib.file_set_contents(dir+'/done','passed');
    } catch (err) {
        console.error('LUMA probe '+err+' '+err.stack);
        GLib.file_set_contents(dir+'/done','failed');
    }
}
