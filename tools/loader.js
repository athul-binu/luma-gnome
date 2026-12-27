// Installed as the Shell entry point. Keep this file independent of the
// refreshable modules: GNOME caches the entire ES module graph by URI.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const api = `<node><interface name="org.gnome.Shell.Extensions.LumaRuntime">
    <method name="Status"><arg direction="out" type="s"/></method>
    <method name="Reload"><arg direction="out" type="s"/></method>
</interface></node>`;

export default class LumaLoader extends Extension {
    async enable() {
        const generation = this.generation = {};
        const release = await this.prepare();
        if (generation !== this.generation) return;
        this.switchTo(release);
        try {
            this.service = Gio.DBusExportedObject.wrapJSObject(api, this);
            this.service.export(Gio.DBus.session, '/org/gnome/Shell/Extensions/LumaRuntime');
        } catch (error) {
            this.disable();
            throw error;
        }
    }

    disable() {
        this.generation = null;
        this.service?.unexport();
        this.service = null;
        try {
            this.runtime?.disable();
        } finally {
            this.runtime = null;
            if (this.active) this.theme().unload_stylesheet(this.active.style);
            this.active = null;
        }
    }

    theme() {
        return St.ThemeContext.get_for_stage(global.stage).get_theme();
    }

    async prepare() {
        // No paths, module names or source code are accepted over D-Bus.
        const [, bytes] = this.dir.get_child('metadata.json').load_contents(null);
        const metadata = JSON.parse(new TextDecoder().decode(bytes));
        const build = metadata['luma-build'];
        if (metadata.uuid !== this.uuid || !/^[a-f0-9]{64}$/.test(build))
            throw new Error('Invalid Luma installation');
        if (metadata['luma-loader'] !== this.metadata['luma-loader']) {
            // GNOME may disable and re-enable us when locking the screen.
            if (this.last) return this.last;
            throw new Error('The Luma loader changed. Sign out and back in.');
        }
        if (build === this.last?.build) return this.last;
        const dir = this.dir.get_child('releases').get_child(build);
        const {default: Runtime} = await import(dir.get_child('extension.js').get_uri());
        if (typeof Runtime?.prototype?.enable !== 'function' ||
            typeof Runtime.prototype.disable !== 'function' ||
            typeof Runtime.prototype.snapshot !== 'function')
            throw new Error('Incompatible Luma runtime');
        return {Runtime, build, style: dir.get_child('stylesheet.css'),
            metadata: {...metadata, dir, path: dir.get_path()}};
    }

    switchTo(next) {
        // Import and validate before retiring the old bar. The handoff itself
        // stays in one main-loop turn, including recovery after a failed enable.
        const previous = this.active;
        const state = this.runtime?.snapshot();
        const runtime = new next.Runtime(next.metadata);
        const theme = this.theme();
        theme.load_stylesheet(next.style);
        try {
            this.runtime?.disable(true);
            runtime.enable(state);
        } catch (error) {
            theme.unload_stylesheet(next.style);
            if (previous) {
                this.runtime = new previous.Runtime(previous.metadata);
                this.runtime.enable(state);
            }
            throw error;
        }
        if (previous) theme.unload_stylesheet(previous.style);
        this.runtime = runtime;
        this.active = this.last = next;
    }

    Status() {
        return JSON.stringify({version: this.active?.metadata.version, build: this.active?.build,
            loader: this.metadata['luma-loader'], busy: !!this.busy});
    }

    async ReloadAsync(_params, invocation) {
        let result;
        if (this.busy || Main.sessionMode.isLocked) {
            result = {ok: false, error: 'Luma is busy or locked. Try again after unlocking.'};
        } else {
            this.busy = true;
            try {
                const generation = this.generation;
                const release = await this.prepare();
                if (!generation || generation !== this.generation || Main.sessionMode.isLocked)
                    throw new Error('Shell session changed while updating Luma');
                const changed = release !== this.active;
                if (changed) this.switchTo(release);
                result = {ok: true, changed, build: release.build};
            } catch (error) {
                result = {ok: false, error: String(error)};
            } finally {
                this.busy = false;
            }
        }
        invocation.return_value(new GLib.Variant('(s)', [JSON.stringify(result)]));
    }
}
