import './productivity.mjs';
import assert from 'node:assert/strict';
import {activation,appList,capacity,fitWidgets,demand,memorySize,meterLayout,overlap,parseAppointment,quotaWindows,search,wiredHeadset} from '../extension/model.js';
const onboard = 'alsa_output.pci-0000_00_1f.3.analog-stereo';
const usb = 'alsa_output.usb-Fiio-00.analog-stereo';
assert.deepEqual(wiredHeadset(onboard, 50, 'analog-output-headphones', 'Built-in Audio', 'internal'),
    {id:'wired:50', name:'Wired IEM', connection:'3.5 mm jack'});
assert.equal(wiredHeadset(onboard, 50, 'analog-output-speaker', 'Built-in Audio', 'internal'), null);
assert.equal(wiredHeadset('bluez_output.1', 10, 'headset-output', 'OnePlus Buds', 'headset'), null);
assert.equal(wiredHeadset(usb, 51, 'analog-output', 'USB Audio DAC', null).connection, 'USB audio');
assert.equal(wiredHeadset(usb, 51, 'analog-output-headphones', 'FiiO KA11', null).name, 'FiiO KA11');
assert.equal(wiredHeadset(usb, 51, 'analog-output', 'USB Audio Speakers', 'speaker'), null);
assert.equal(wiredHeadset(usb, 51, 'hdmi-output-0', 'USB Audio', null), null);
const chu = 'alsa_output.usb-KTMicro_Chu2_DSP_2020-02-20-0000-0000-0000-00.analog-stereo';
assert.deepEqual(wiredHeadset(chu,52,'analog-output','Chu2 DSP Analog Stereo',null),
    {id:'wired:52',name:'Chu2 DSP Analog Stereo',connection:'USB audio'});
for (const [id,name,metadata] of [
    [chu,'Analog Stereo',{}],
    [usb,'Aurora DSP',{}],
    [usb,'USB-C Earphones',{}],
    [usb,'In_Ear Monitors',{}],
    [usb,'USB Audio',{}],
    [usb,'Studio Earbuds',{}],
    [usb,'Type-C Adapter',{}],
    [usb,'Analog Stereo',{stream:'Travel IEM'}],
    [usb,'Analog Stereo',{icons:'audio-headphones-symbolic'}],
    ['alsa_output.usb-Vendor_Mini_DAC-00.analog-stereo','Stereo',{}],
    ['alsa_output.platform-audio.stereo','USB-C Audio',{sysfs:'/devices/pci/usb3/3-1/sound/card2'}],
]) assert.equal(wiredHeadset(id,52,'analog-output',name,'unknown',metadata)?.connection,'USB audio',name);
for (const name of ['USB Audio Dock','DSP Speakers','USB Audio Microphone','Webcam DSP',
    'USB-C Audio Interface','HDMI Monitor','USB Audio Soundbar','USB Audio Conference']) {
    assert.equal(wiredHeadset(usb,52,'analog-output',name,null,{remembered:true}),null,name);
}
assert.equal(wiredHeadset(usb,52,'analog-output','Orchid X',null),null);
assert.equal(wiredHeadset(usb,52,'analog-output','Orchid X',null,{remembered:true}).name,'Orchid X');
assert.equal(wiredHeadset(onboard,50,'analog-output','Internal DSP',null,{remembered:true}),null);
assert.equal(wiredHeadset('virtual_output.usb-DSP',52,'analog-output','USB Audio',null),null);
const app = id => ({get_id:()=>id});
const pins = Array.from({length:10},(_,i)=>app('pin'+i));
const win = monitor => ({get_monitor:()=>monitor});
const first = win(0), second = win(1);
const items = [{app:pins[0],win:first},{app:app('extra'),win:second}];
assert.equal(appList(pins,items,0).length,10);
assert.equal(appList(pins,items,1).length,11);
assert.equal(appList(pins,items,2)[0].windows.length,0);
assert.equal(activation([], [first],false).window,first);
assert.equal(activation([], [first],true).kind,'new');
assert.equal(activation([second],[first],true).window,second);
assert.equal(overlap({x:1920,y:0,width:1920},{x:0,y:0,width:1920,height:100},52),false);
assert.equal(overlap({x:1920,y:0,width:1920},{x:1920,y:12,width:500,height:100},52),true);
assert.deepEqual(search(['New editor','Text Editor'],'edi te',s=>s),['Text Editor']);
assert.equal(memorySize(2.4e9),'2.4 GB');
assert.equal(memorySize(512e6),'512 MB');
assert.equal(memorySize(undefined),'—');
assert.ok(capacity(1366).slots>=10);
const bars=[1920,1920,1366].map(width=>({...capacity(width),shown:true}));
assert.deepEqual(demand(bars,null),['claude','codex','cpu','gpu','ram']);
bars[0].shown=bars[1].shown=false;
bars[2].stats={ram:{visible:false},gpu:{visible:false}};
bars[2].ai={visible:false};
assert.deepEqual(demand(bars,null),['cpu']);
assert.deepEqual(demand(bars,'more'),['claude','codex','cpu','disk','gpu','ip','ram']);
bars[2].shown=false;
assert.deepEqual(demand(bars,null),[]);
console.log('Application, layout, input and visibility policies passed');
// A focus change updates window recency, without moving the app's button.
const unpinned = (id,seq)=>({app:app(id),win:{get_monitor:()=>1,get_stable_sequence:()=>seq}});
const a = unpinned('a',100), b = unpinned('b',200);
const before = appList(pins,[a,b],1);
const after = appList(pins,[b,a],1);
assert.deepEqual(before.map(g=>g.app.get_id()), after.map(g=>g.app.get_id()));
assert.deepEqual(before.slice(0,10).map(g=>g.app),pins);
assert.deepEqual(activation([],[],false),{kind:'new'});
assert.equal(capacity(1366).slots>=11,true);
assert.deepEqual(capacity(1920).metrics,['cpu','gpu','ram','claude','codex']);
const windows = [{minutes:300,used:34},{minutes:10080,used:58},{minutes:10080,label:'Sonnet',used:10}];
assert.deepEqual(quotaWindows(windows).map(w=>w.used),[58,34,10]);
assert.equal(windows[0].used,34);
assert.deepEqual(quotaWindows(undefined),[]);
assert.deepEqual(capacity(1366).metrics,capacity(1920).metrics);
const sizes=[{key:'cpu',small:80,full:120},{key:'ram',small:80,full:180},{key:'ai',small:110,full:190}];
assert.deepEqual([...fitWidgets(190,sizes).visible],['cpu','ram']);
assert.deepEqual([...fitWidgets(190,[...sizes].reverse()).visible],['ai','ram']);
assert.deepEqual([...fitWidgets(310,sizes).detailed],['cpu']);
assert.equal(fitWidgets(60,sizes).visible.size,0);
assert.deepEqual(demand(bars,'display'),['displays']);
assert.deepEqual(demand(bars,'usage'),['claude','codex']);
for (const providers of [[], ['claude'], ['codex'], ['claude','codex']]) {
    const overflow = [{shown:true, metrics:['cpu',...providers], ai:{visible:false}}];
    assert.deepEqual(demand(overflow,null),['cpu']);
    assert.deepEqual(demand(overflow,'usage'),[...providers,'cpu']);
    assert.deepEqual(demand(overflow,'more'),[...providers,'cpu','disk','gpu','ip','ram']);
}
assert.deepEqual(demand([{shown:true,metrics:['codex','claude'],ai:{visible:false}}],null),[]);
assert.deepEqual(meterLayout([
    {shown:false,m:{width:2732},scale:2,metrics:['cpu']},
    {shown:true,m:{width:1920},scale:1,metrics:['cpu','ram','codex','claude'],ai:{visible:false}},
],['gpu']),[
    {width:1366,hidden:true,visible:['cpu'],overflow:['ram','claude','codex']},
    {width:1920,hidden:false,visible:['cpu','ram'],overflow:['claude','codex']},
]);
assert.deepEqual(demand(bars,'stats','gpu'),['cpu','gpu','ram']);
assert.deepEqual(demand(bars,'stats','cpu'),['cores','cpu','gpu','ram','top-cpu']);
assert.deepEqual(demand(bars,'stats','ram'),['cpu','gpu','ram','top-ram']);
assert.deepEqual(demand([{shown:true,metrics:['ram']},{shown:false,metrics:['gpu','cpu']}],null),['ram']);
assert.equal(overlap({x:-1920,y:0,width:1920},{x:-200,y:52,width:50,height:100},52),false);
assert.equal(overlap({x:-1920,y:0,width:1920},{x:-200,y:51,width:50,height:100},52),true);
const screen = {x:0,y:50,width:1366,height:768};
assert.equal(overlap(screen,{x:5,y:50,width:300,height:720},48,true),false);
assert.equal(overlap(screen,{x:5,y:51,width:300,height:720},48,true),true);
const sunday = new Date(2026,11,27,9);
assert.deepEqual(parseAppointment('Dentist Friday 3pm',sunday,sunday),
    {title:'Dentist',start:new Date(2027,0,1,15).getTime()/1000});
assert.equal(parseAppointment('Lunch 12:15',sunday).start,new Date(2026,11,27,12,15).getTime()/1000);
assert.equal(parseAppointment('Review 12am',sunday).start,new Date(2026,11,27).getTime()/1000);
assert.equal(parseAppointment('Review 23:61',sunday),null);
assert.equal(parseAppointment('Review 15pm',sunday),null);
console.log('Additional multi-display and per-metric checks passed');
