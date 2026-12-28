// Pure policy, shared by the Shell UI and the regression suite.
// PulseAudio and PipeWire often put the product name only in the sink ID.
// Separate words at underscores too, so e.g. "_DSP_2020" has a DSP token.
const earDevice = /\b(?:head\s?(?:phones?|sets?)|ear\s?(?:phones?|buds?|pieces?)|in\s?ears?|iems?|airpods?|buds)\b/i;
const usbAudio = /\b(?:dsp|dacs?|usb(?: c)? audio|(?:audio|type c|usb c) (?:adapter|dongle))\b/i;
const otherOutput = /speaker|sound\s?bar|hdmi|display\s?port|spdif|iec958|microphone|webcam|dock(?:ing)?\b|monitor|conference|audio interface|line out/i;

export function wiredHeadset(sink, card, port, description, form, metadata = {}) {
    // BlueZ has its own battery-aware connection path. Ignore virtual sinks too.
    if (!sink?.startsWith('alsa_output.')) return null;
    const usb = sink.startsWith('alsa_output.usb-') || /\/usb\d+\//.test(metadata.sysfs ?? '');
    const jack = /headphone|headset/i.test(port);
    if (!jack) {
        if (!usb) return null;
        const labels = [port, form, description, metadata.device, metadata.stream,
            sink.replace(/^alsa_output\.(?:usb-)?/, '')].join(' ').replace(/[-_.\s]+/g,' ')
            .replace(/\bin ?ear monitors?\b/gi,'IEM');
        // A generic speaker icon is common on real IEMs. Only use icons as
        // positive evidence, and give explicit speaker/dock labels priority.
        if (otherOutput.test(labels)) return null;
        if (!metadata.remembered && !earDevice.test(labels) && !usbAudio.test(labels) &&
            !earDevice.test((metadata.icons ?? '').replace(/[-_.]+/g,' '))) return null;
    }
    return {
        id: 'wired:' + card,
        name: usb && description ? description : 'Wired IEM',
        connection: usb ? 'USB audio' : '3.5 mm jack',
    };
}

export function appList(pins, windows, monitor) {
    const groups = new Map(pins.map(app => [app.get_id(), {app, windows: [], pinned: true}]));
    for (const {app, win} of windows) {
        if (!app || win.get_monitor() !== monitor) continue;
        const id = app.get_id();
        if (!groups.has(id)) groups.set(id, {app, windows: [], pinned: false});
        groups.get(id).windows.push(win);
    }
    const list = Array.from(groups.values());
    // The tab list is ordered by recency. Keep unpinned icons steady across focus changes.
    const oldest = g => Math.min(...g.windows.map(w => w.get_stable_sequence?.() ?? 0));
    return [...list.filter(g => g.pinned), ...list.filter(g => !g.pinned).sort((a,b)=>oldest(a)-oldest(b))];
}

export function activation(local, remote, canOpen) {
    if (local.length) return {kind: 'focus', window: local[0]};
    if (remote.length && !canOpen) return {kind: 'focus', window: remote[0]};
    return {kind: 'new'};
}

export function overlap(monitor, frame, strip, bottom = false) {
    const start = bottom ? monitor.y + monitor.height - strip : monitor.y;
    return frame.x < monitor.x + monitor.width && frame.x + frame.width > monitor.x &&
        frame.y < start + strip && frame.y + frame.height > start;
}

export const quotaKeys = ['claude', 'codex'];

// The same window drives the percentage, outer arc and remaining balance.
export function quotaWindows(rows) {
    if (!rows?.length) return [];
    const weekly = rows.find(r=>r.minutes === 10080 && !r.label);
    return weekly ? [weekly,...rows.filter(r=>r!==weekly)] : rows;
}

export function capacity(width, scale = 1, ratio = 1) {
    const side = (width / scale / 2 - 155) / Math.max(1,ratio);
    // Reserve room for the largest media capsule, launcher and workspace indicator.
    const slots = Math.max(1, Math.floor((side - 126) / 36));
    return {slots, metrics:['cpu','gpu','ram',...quotaKeys], compact: side < 438};
}

// Allocate in user order. Fit as many summaries as possible before restoring
// secondary detail. Every width includes the gap next to that pill.
export function fitWidgets(space, items) {
    const selected = [];
    for (const item of items) {
        if (item.small > space) continue;
        space -= item.small;
        selected.push(item);
    }
    const detailed = new Set();
    for (const item of selected) {
        const extra = item.full-item.small;
        if (extra <= space) {
            space -= extra;
            detailed.add(item.key);
        }
    }
    return {visible:new Set(selected.map(item=>item.key)),detailed,space};
}

export function meterVisible(bar, key) {
    const pill = quotaKeys.includes(key) ? bar.ai : bar.stats?.[key];
    return bar.metrics.includes(key) && pill?.visible !== false;
}

export function meterLayout(bars, disabled) {
    const enabled = ['cpu','ram','gpu',...quotaKeys].filter(key=>!disabled.includes(key));
    return bars.map(bar=>({
        width:Math.round(bar.m.width/bar.scale),
        hidden:!bar.shown,
        visible:enabled.filter(key=>meterVisible(bar,key)),
        overflow:enabled.filter(key=>!meterVisible(bar,key)),
    }));
}

export function demand(bars, panel, metric) {
    const values = new Set();
    // More and AI limits can show enabled providers that overflowed the bar.
    const showUsage = panel === 'more' || panel === 'usage';
    for (const bar of bars) {
        for (const key of bar.metrics) {
            if ((bar.shown && meterVisible(bar,key)) || (showUsage && quotaKeys.includes(key)))
                values.add(key);
        }
    }
    if (panel === 'more') for (const key of ['cpu', 'gpu', 'ram', 'disk', 'ip']) values.add(key);
    if (panel === 'stats') {
        for (const key of ['cpu', 'gpu', 'ram']) values.add(key);
        if (metric === 'cpu') {
            values.add('cores');
            values.add('top-cpu');
        } else if (metric === 'ram') values.add('top-ram');
    }
    if (panel === 'display') values.add('displays');
    return [...values].sort();
}

export function search(items, query, describe) {
    const words = query.toLowerCase().trim().split(/\s+/);
    return items.filter(item => {
        const text = describe(item).toLowerCase();
        return words.every(word => text.includes(word));
    });
}

export function memorySize(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return '—';
    return bytes >= 1e9 ? (bytes/1e9).toFixed(1)+' GB' : Math.round(bytes/1e6)+' MB';
}

// Local civil time keeps day changes correct across daylight-saving boundaries.
export function parseAppointment(input, selected, today = new Date()) {
    const match = input.trim().match(/^(.+?)\s+(?:(today|tomorrow|sun(?:day)?|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?)\s+)?(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
    if (!match) return null;
    const [,title,when,hour,minute,period] = match;
    let h = Number(hour);
    const m = Number(minute ?? 0);
    if (m > 59 || h > 23 || (period && (h < 1 || h > 12)) || (!period && !minute)) return null;
    if (period) h = h%12 + (period.toLowerCase()==='pm' ? 12 : 0);
    const date = new Date(when ? today : selected);
    const day = when?.toLowerCase();
    if (day === 'tomorrow') date.setDate(date.getDate()+1);
    else if (day && day !== 'today') {
        const weekday = ['sun','mon','tue','wed','thu','fri','sat'].indexOf(day.slice(0,3));
        date.setDate(date.getDate()+(7+weekday-date.getDay())%7);
    }
    date.setHours(h,m,0,0);
    if (date.getHours() !== h) return null;
    if (day && day !== 'today' && date < today) date.setDate(date.getDate()+7);
    return {title:title.trim(),start:date.getTime()/1000};
}
