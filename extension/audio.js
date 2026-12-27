import * as Main from 'resource:///org/gnome/shell/ui/main.js';

function isHeadphone(stream, device) {
    const port = device?.get_port() ??
        (stream?.get_ports()?.length ? stream.get_port()?.port : '');
    const hints = [port, device?.get_icon_name(), device?.description, device?.origin, stream?.get_form_factor(),
        stream?.get_icon_name(), stream?.get_description()];
    return hints.some(value => /headphones?|headset|earbuds?|airpods|\bbuds\b/i.test(value));
}

export function soundOutputs(mixer) {
    const sink = mixer.get_default_sink();
    // GNOME tracks separate ports (e.g. headphones and speakers) even when
    // both use the same sound card and the same mixer stream.
    const ids = Main.panel.statusArea.quickSettings?._volumeOutput?._output?._deviceItems;
    const outputs = [];
    if (ids?.size) {
        const active = sink && mixer.lookup_device_from_stream(sink);
        for (const id of ids.keys()) {
            const device = mixer.lookup_output_id(id);
            if (!device) continue;
            const stream = mixer.get_stream_from_device(device);
            outputs.push({
                name: [device.description, device.origin].filter(Boolean).join(' · ') || 'Output',
                active: active?.get_id() === id,
                headphones: isHeadphone(stream, device),
                select() {
                    const current = mixer.lookup_output_id(id);
                    if (current) mixer.change_output(current);
                },
            });
        }
    }
    if (outputs.length) return outputs;
    return (mixer.get_sinks() ?? []).map(stream => ({
        name: stream.get_description() || 'Output',
        active: stream === sink,
        headphones: isHeadphone(stream),
        select: () => mixer.set_default_sink(stream),
    }));
}
