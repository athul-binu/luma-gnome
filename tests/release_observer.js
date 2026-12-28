// Disposable test extension: observe the real panel and bar actors across removal.
import Gio from 'gi://Gio';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export default class ReleaseObserver extends Extension {
    enable() {
        const xml = '<node><interface name="org.gnome.Shell.Extensions.LumaSmoke">' +
            '<method name="Status"><arg type="s" direction="out"/></method></interface></node>';
        this.endpoint = Gio.DBusExportedObject.wrapJSObject(xml, {Status:()=>JSON.stringify({
            panel_visible: Main.layoutManager.panelBox.visible,
            luma_bars: Main.uiGroup.get_children().filter(a=>a.has_style_class_name?.('lu-bar')).length,
        })});
        this.endpoint.export(Gio.DBus.session, '/org/gnome/Shell/Extensions/LumaSmoke');
    }

    disable() {
        this.endpoint?.unexport();
        this.endpoint = null;
    }
}
