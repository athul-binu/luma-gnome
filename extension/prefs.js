import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

function backgroundPicker(settings, dir) {
    const grid = new Gtk.Grid({column_homogeneous:true,column_spacing:6,row_spacing:6});
    const actions = new Gio.SimpleActionGroup();
    actions.add_action(settings.create_action('today-background'));
    grid.insert_action_group('luma',actions);
    const key = settings.settings_schema.get_key('today-background');
    const names = key.get_range().deepUnpack()[1].deepUnpack();
    for (const [index,name] of names.entries()) {
        const picture = Gtk.Picture.new_for_file(dir.resolve_relative_path('assets/mesh-'+name+'.png'));
        picture.set_content_fit(Gtk.ContentFit.FILL);
        picture.set_can_shrink(true);
        const check = new Gtk.Image({icon_name:'object-select-symbolic',css_classes:['osd'],
            halign:Gtk.Align.END,valign:Gtk.Align.START,margin_top:5,margin_end:5});
        const preview = new Gtk.Overlay({child:picture,height_request:60,overflow:Gtk.Overflow.HIDDEN,
            css_classes:['card']});
        preview.add_overlay(check);
        const content = new Gtk.Box({orientation:Gtk.Orientation.VERTICAL,spacing:6});
        content.append(preview);
        content.append(new Gtk.Label({label:name[0].toUpperCase()+name.slice(1)}));
        const button = new Gtk.ToggleButton({child:content,hexpand:true,css_classes:['flat']});
        button.set_detailed_action_name('luma.today-background::'+name);
        button.bind_property('active',check,'visible',GObject.BindingFlags.SYNC_CREATE);
        grid.attach(button,index%3,Math.floor(index/3),1,1);
    }
    return grid;
}

function diagnosticsPage(tab, path) {
    const header = new Adw.PreferencesGroup({title:'Widget diagnostics',
        description:'Checks run locally. The report excludes account details, usage values and personal files.'});
    tab.add(header);
    const controls = new Adw.ActionRow({title:'Checking…'});
    const run = new Gtk.Button({label:'Recheck',valign:Gtk.Align.CENTER});
    const copy = new Gtk.Button({label:'Copy report',valign:Gtk.Align.CENTER,sensitive:false});
    controls.add_suffix(copy);
    controls.add_suffix(run);
    header.add(controls);
    const icons = {ok:'object-select-symbolic',info:'dialog-information-symbolic',
        warning:'dialog-warning-symbolic',error:'dialog-error-symbolic'};
    let groups = [], report = '', busy = false;
    function render(rows) {
        groups.forEach(group=>tab.remove(group));
        groups = [];
        const byName = new Map();
        for (const {group,title,state,detail} of rows) {
            if (!byName.has(group)) {
                const section = new Adw.PreferencesGroup({title:group});
                tab.add(section);
                groups.push(section);
                byName.set(group,section);
            }
            const row = new Adw.ActionRow({title,subtitle:detail,use_markup:false});
            const icon = new Gtk.Image({icon_name:icons[state],tooltip_text:state});
            if (state !== 'info') icon.add_css_class(state === 'ok' ? 'success' : state);
            row.add_prefix(icon);
            byName.get(group).add(row);
        }
        const issues = rows.filter(r=>['warning','error'].includes(r.state)).length;
        controls.title = issues ? (issues === 1 ? '1 issue' : issues+' issues') : 'Checks complete';
        report = rows.map(r=>'['+r.state.toUpperCase()+'] '+r.title+' — '+r.detail).join('\n');
        copy.sensitive = true;
    }
    async function refresh() {
        if (busy) return;
        busy = true;
        run.sensitive = copy.sensitive = false;
        controls.title = 'Checking…';
        copy.label = 'Copy report';
        try {
            const out = await runHelper(path+'/doctor.py','--json',true);
            render(JSON.parse(out));
        } catch {
            render([{group:'System',title:'Could not run diagnostics',state:'error',
                detail:'Run ~/.local/bin/luma-desktop doctor in Terminal. Check that /usr/bin/python3 is available.'}]);
        } finally {
            run.sensitive = true;
            busy = false;
        }
    }
    copy.connect('clicked',()=>{
        copy.get_clipboard().set(report);
        copy.label = 'Copied';
    });
    run.connect('clicked',refresh);
    tab.connect('map',refresh);
}

async function runHelper(path,action,allowReport=false) {
    const launcher = new Gio.SubprocessLauncher({flags:Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE});
    launcher.unsetenv('LD_LIBRARY_PATH');
    const process = launcher.spawnv(['/usr/bin/python3','-B',path,action]);
    const [,out,error] = await new Promise((resolve,reject)=>{
        process.communicate_utf8_async(null,null,(proc,res)=>{
            try { resolve(proc.communicate_utf8_finish(res)); }
            catch (err) { reject(err); }
        });
    });
    // doctor exits with status 1 for missing dependencies and still returns a report.
    if (!process.get_successful() && !(allowReport && out)) throw new Error(error.trim());
    return out;
}

export default class LumaPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        function page(title, iconName) {
            const tab = new Adw.PreferencesPage({title, icon_name:iconName});
            window.add(tab);
            return tab;
        }

        function group(tab, title, description = '') {
            const section = new Adw.PreferencesGroup({title, description});
            tab.add(section);
            return section;
        }

        function toggle(section, key, title, subtitle = '') {
            const control = new Adw.SwitchRow({title, subtitle});
            settings.bind(key, control, 'active', Gio.SettingsBindFlags.DEFAULT);
            section.add(control);
        }

        function spin(section, key, title, subtitle, step = 1) {
            const [,limits] = settings.settings_schema.get_key(key).get_range().deepUnpack();
            const [lower,upper] = limits.deepUnpack();
            const adjustment = new Gtk.Adjustment({
                lower, upper, step_increment:step, page_increment:step*5, value:settings.get_int(key),
            });
            const control = new Adw.SpinRow({title, subtitle, adjustment});
            settings.bind(key, control, 'value', Gio.SettingsBindFlags.DEFAULT);
            section.add(control);
        }

        const bar = page('Bar','preferences-desktop-symbolic');
        const layout = group(bar,'Size and placement','Changes apply to all displays.');
        spin(layout,'pill-height','Pill height','Default is 35 px at 100% display scaling.');
        spin(layout,'pill-width','Pill width','Default is 98% for a 162 px clock.');
        toggle(layout,'bottom-bar','Place bar at the bottom');
        const reveal = group(bar,'Visibility','Rest the pointer at the selected edge to reveal a hidden bar.');
        toggle(reveal,'auto-hide','Hide when windows overlap','Fullscreen apps always hide the bar until you hover.');
        spin(reveal,'reveal-delay','Reveal delay','Milliseconds at the edge before opening',5);
        spin(reveal,'hide-delay','Hide delay','Milliseconds after leaving the bar',50);

        const widgets = page('Widgets','view-grid-symbolic');
        const meters = group(widgets,'Bar widgets','Weather has priority. Extra readings are available in More.');
        for (const [key,title] of [
            ['show-weather','Weather'], ['show-cpu','CPU'], ['show-gpu','GPU'],
            ['show-ram','Memory'],
        ]) toggle(meters,key,title);
        const ai = group(widgets,'AI usage','Choose which providers share the AI usage pill.');
        toggle(ai,'show-codex','Codex');
        toggle(ai,'show-claude','Claude');
        const integration = new Adw.ActionRow({title:'Claude Code usage updates', use_markup:false});
        const link = new Gtk.Button({label:'Connect',valign:Gtk.Align.CENTER,sensitive:false});
        integration.add_suffix(link);
        ai.add(integration);
        let connected = false;
        const configure = async action => {
            link.sensitive = false;
            try {
                const out = await runHelper(this.path+'/claude_connect.py',action);
                connected = out.trim() === 'connected';
                link.label = connected ? 'Disconnect' : 'Connect';
                integration.subtitle = connected ? 'Start a new Claude Code session for updates. Disconnect to restore the previous command.' :
                    'Backs up your status line and saves percentages, reset times and model family locally.';
                if (action !== 'status') settings.set_boolean('show-claude',connected);
                link.sensitive = true;
            } catch (error) {
                integration.subtitle = error.message;
                link.sensitive = action !== 'status';
            }
        };
        link.connect('clicked',()=>configure(connected ? 'disconnect' : 'connect'));
        configure('status');
        const controls = group(widgets,'Media and apps');
        toggle(controls,'show-music','Show playing track in the clock');
        toggle(controls,'show-device-name','Show headphone name when space allows');
        toggle(controls,'show-tray','Show system tray shortcut');
        toggle(controls,'clipboard-enabled','Clipboard history','Capture recent items and use Ctrl + F9. Turning it off clears unpinned history.');

        const today = page('Today','x-office-calendar-symbolic');
        const background = group(today,'Background','Ember is the default. Music artwork takes over during playback.');
        background.add(backgroundPicker(settings,this.dir));
        const weather = group(today,'Weather','Open-Meteo supplies the forecast. Press Enter to apply a city or clear it to disable forecasts.');
        const city = new Adw.EntryRow({title:'Weather city',text:settings.get_string('weather-city'),show_apply_button:true});
        city.connect('apply',()=>settings.set_string('weather-city',city.text.trim()));
        weather.add(city);
        const help = 'Enter up to six time zones separated by commas, such as Asia/Kolkata, Europe/London. Clear the list to hide the clocks.';
        const clocks = group(today,'World clocks', help);
        const zones = new Adw.EntryRow({title:'Time zones',text:settings.get_strv('cities').join(', '),show_apply_button:true});
        zones.connect('apply',()=>{
            const names = [...new Set(zones.text.split(',').map(name=>name.trim()).filter(Boolean))];
            if (names.length > 6 || names.some(name=>!GLib.TimeZone.new_identifier(name))) {
                clocks.description = 'Check the time zone names and limit the list to six. The previous list is still in use.';
                zones.add_css_class('error');
                return;
            }
            zones.remove_css_class('error');
            clocks.description = help;
            settings.set_strv('cities',names);
        });
        clocks.add(zones);
        const alerts = group(today,'Alerts');
        toggle(alerts,'notification-previews','Notification previews','Show recent alerts in Today and the center pill while unlocked.');
        toggle(alerts,'headset-alerts','Headphone connection and battery alerts');
        spin(alerts,'alert-duration','Message duration','Milliseconds in the center pill',100);

        const interaction = group(bar,'Interaction');
        toggle(interaction,'hover-today','Open Today on hover');
        toggle(interaction,'hover-previews','Show window previews on hover');
        toggle(interaction,'focus-blur','Blur content as the center pill opens');
        diagnosticsPage(page('Diagnostics','dialog-information-symbolic'),this.path);
    }
}
