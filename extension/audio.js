import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {wiredHeadset} from './model.js';

function isHeadphone(stream, device) {
    const port = device?.get_port() ??
        (stream?.get_ports()?.length ? stream.get_port()?.port : '');
    const hints = [port, device?.get_icon_name(), device?.description, device?.origin, stream?.get_form_factor(),
        stream?.get_icon_name(), stream?.get_description()];
    return hints.some(value => /headphones?|headset|earbuds?|airpods|\bbuds\b|\biems?\b|in-ear/i.test(value));
}

function audioDetails(stream, device, remembered) {
    if (!stream) return {wired:null,headphones:isHeadphone(stream,device)};
    // Use the available port, even when the user routes audio to another sink.
    const ports = device ? [] : stream.get_ports();
    const port = device ? device.get_port() : ports?.find(p =>
        p.available && /headphone|headset/i.test(p.port))?.port ?? (ports?.length ? stream.get_port()?.port : '');
    const sink = stream.get_name();
    const metadata = {
        sysfs:stream.get_sysfs_path?.(),
        device:device?.description,
        stream:stream.get_description(),
        icons:[device?.get_icon_name(),stream.get_icon_name()].join(' '),
    };
    const detect = () => wiredHeadset(sink,stream.get_card_index(),port,
        device?.origin || metadata.stream,stream.get_form_factor(),metadata);
    let wired = detect();
    let usbKey = null;
    if (!wired && sink?.startsWith('alsa_output.')) {
        // A model-only USB label can be ambiguous. Only offer the override
        // for an eligible USB output, never for a known speaker or dock.
        metadata.remembered = true;
        const manual = detect();
        if (manual) {
            usbKey = sink;
            if (remembered.includes(usbKey)) wired = manual;
        }
    }
    return {wired, usbKey, headphones: !!wired || isHeadphone(stream, device)};
}

export function soundOutputs(mixer, settings) {
    const ids = Main.panel.statusArea.quickSettings?._volumeOutput?._output?._deviceItems?.keys();
    return mixerOutputs(mixer,ids,settings.get_strv('usb-iems'));
}

export function mixerOutputs(mixer,ids,remembered = []) {
    const sink = mixer.get_default_sink();
    // GNOME tracks separate ports (e.g. headphones and speakers) even when
    // both use the same sound card and the same mixer stream.
    const outputs = [];
    const listed = new Set();
    if (ids) {
        const active = sink && mixer.lookup_device_from_stream(sink);
        for (const id of ids) {
            const device = mixer.lookup_output_id(id);
            if (!device) continue;
            const stream = mixer.get_stream_from_device(device);
            if (stream) listed.add(stream.get_id());
            outputs.push({
                name: [device.description, device.origin].filter(Boolean).join(' · ') || 'Output',
                active: active ? active.get_id() === id : !!stream && stream === sink,
                ...audioDetails(stream, device, remembered),
                select() {
                    const current = mixer.lookup_output_id(id);
                    if (current) mixer.change_output(current);
                },
            });
        }
    }
    // The Shell menu can lag hotplug or omit a non-default USB sink.
    // Preserve the menu's port controls and fill in missing wired devices.
    const hasMenu = outputs.length > 0;
    for (const stream of mixer.get_sinks() ?? []) {
        if (listed.has(stream.get_id())) continue;
        const details = audioDetails(stream,null,remembered);
        if (hasMenu && details.wired?.connection !== 'USB audio' && !details.usbKey) continue;
        outputs.push({
            name: stream.get_description() || 'Output',
            active: stream === sink,
            ...details,
            select: () => mixer.set_default_sink(stream),
        });
    }
    return outputs;
}
