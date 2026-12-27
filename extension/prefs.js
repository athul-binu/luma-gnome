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

function updatesPage(tab, window, extension, settings) {
    const group = new Adw.PreferencesGroup({title:'Luma updates',
        description:'Updates run on request and reload the bar without closing your apps.'});
    tab.add(group);
    const channels = ['stable','beta'];
    const channel = new Adw.ComboRow({title:'Update channel',model:Gtk.StringList.new(['Stable','Beta']),
        selected:channels.indexOf(settings.get_string('update-channel'))});
    const online = new Adw.ActionRow({title:'GitHub',
        subtitle:'Private updates require GitHub CLI signed in with access to Luma.'});
    const local = new Adw.ActionRow({title:'Update from a ZIP',
        subtitle:'Works offline without Git. Only choose packages you trust. They run in GNOME Shell.'});
    const status = new Adw.ActionRow({title:'Installed · v'+extension.metadata.version,use_markup:false});
    const check = new Gtk.Button({label:'Check for updates',valign:Gtk.Align.CENTER});
    const choose = new Gtk.Button({label:'Choose ZIP…',valign:Gtk.Align.CENTER});
    const install = new Gtk.Button({label:'Install and reload',valign:Gtk.Align.CENTER,
        css_classes:['suggested-action'],visible:false});
    const spinner = new Gtk.Spinner({visible:false});
    online.add_suffix(check);
    local.add_suffix(choose);
    status.add_prefix(spinner);
    status.add_suffix(install);
    for (const row of [channel,online,local,status]) group.add(row);
    let candidate = null;
    let busy = false;
    function showChannel() {
        channel.subtitle = channel.selected === 1 ?
            'Beta follows newer builds on the main branch. Features may change or break.' :
            'Stable checks published releases only. Recommended for everyday use.';
        candidate = null;
        install.visible = false;
        status.subtitle = 'Check for updates or choose a trusted ZIP.';
    }
    channel.connect('notify::selected',()=>{
        settings.set_string('update-channel',channels[channel.selected]);
        showChannel();
    });
    settings.connect('changed::update-channel',()=>{
        channel.selected = channels.indexOf(settings.get_string('update-channel'));
    });
    showChannel();
    async function run(file, revision, source = channels[channel.selected]) {
        if (busy) return;
        busy = true;
        candidate = null;
        install.visible = channel.sensitive = check.sensitive = choose.sensitive = false;
        spinner.visible = spinner.spinning = true;
        status.subtitle = revision ? 'Installing and reloading…' : 'Checking for updates…';
        try {
            const args = ['--json'];
            if (file) args.push('--file',file);
            else args.push('--channel',source);
            if (revision) args.push('--expect',revision);
            else args.push('--check');
            const result = JSON.parse(await runHelper(extension.path+'/update.py',args,true));
            if (!file && !revision && source !== channels[channel.selected]) return;
            if (result.state === 'available') {
                candidate = {file,revision:result.revision,source};
                install.label = 'Install v'+result.version;
                install.visible = true;
                status.subtitle = file ? 'From '+GLib.path_get_basename(file) :
                    (source==='beta' ? 'Beta · main' : 'Stable release')+' · '+result.revision.slice(0,8);
            } else {
                status.subtitle = result.message;
                if (result.state === 'updated') status.subtitle += ' Reopen settings for the latest controls.';
            }
            const version = ['updated','pending'].includes(result.state) ? result.version : result.current;
            if (version) status.title = 'Installed · v'+version;
        } catch {
            status.subtitle = 'Could not run the updater. Check Diagnostics and try again.';
        } finally {
            spinner.spinning = spinner.visible = false;
            channel.sensitive = check.sensitive = choose.sensitive = true;
            busy = false;
        }
    }
    check.connect('clicked',()=>run(null,null));
    install.connect('clicked',()=>{
        if (candidate) run(candidate.file,candidate.revision,candidate.source);
    });
    choose.connect('clicked',()=>{
        const chooser = new Gtk.FileChooserNative({title:'Choose a trusted Luma ZIP',transient_for:window,
            modal:true,action:Gtk.FileChooserAction.OPEN,accept_label:'Check ZIP'});
        const filter = new Gtk.FileFilter({name:'ZIP archives'});
        filter.add_pattern('*.zip');
        filter.add_mime_type('application/zip');
        chooser.add_filter(filter);
        chooser.connect('response',(_dialog,response)=>{
            if (response === Gtk.ResponseType.ACCEPT) {
                const path = chooser.get_file()?.get_path();
                if (path) run(path,null);
                else {
                    install.visible = false;
                    status.subtitle = 'Save the ZIP locally before opening it.';
                }
            }
            chooser.destroy();
        });
        chooser.show();
    });
}

async function runHelper(path,action,allowReport=false) {
    const launcher = new Gio.SubprocessLauncher({flags:Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE});
    launcher.unsetenv('LD_LIBRARY_PATH');
    const args = Array.isArray(action) ? action : [action];
    const process = launcher.spawnv(['/usr/bin/python3','-B',path,...args]);
    const [,out,error] = await new Promise((resolve,reject)=>{
        process.communicate_utf8_async(null,null,(proc,res)=>{
            try { resolve(proc.communicate_utf8_finish(res)); }
            catch (err) { reject(err); }
        });
    });
    // Diagnostics and updates also report actionable failures as JSON.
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
        const meters = group(widgets,'Bar widgets','Compact summaries keep readings visible. Extra widgets are available in More.');
        for (const [key,title] of [
            ['show-weather','Weather'], ['show-cpu','CPU'], ['show-gpu','GPU'],
            ['show-ram','Memory'],
        ]) toggle(meters,key,title);
        const priority = group(widgets,'Widget priority','Move a widget up to keep it visible first. Order applies within each side of the clock.');
        const names = {weather:'Weather',cpu:'CPU',ai:'AI usage',ram:'Memory',gpu:'GPU'};
        const order = ()=>[...new Set([...settings.get_strv('widget-order'),...Object.keys(names)])]
            .filter(key=>Object.hasOwn(names,key));
        const positions = Object.keys(names).map((_,i)=>{
            const row = new Adw.ActionRow();
            for (const delta of [-1,1]) {
                const move = new Gtk.Button({icon_name:delta<0?'go-up-symbolic':'go-down-symbolic',
                    tooltip_text:delta<0?'Move up':'Move down',valign:Gtk.Align.CENTER,
                    sensitive:i+delta>=0 && i+delta<Object.keys(names).length});
                move.connect('clicked',()=>{
                    const keys = order();
                    [keys[i],keys[i+delta]] = [keys[i+delta],keys[i]];
                    settings.set_strv('widget-order',keys);
                });
                row.add_suffix(move);
            }
            priority.add(row);
            return row;
        });
        const renderOrder = ()=>order().forEach((key,i)=>positions[i].title=(i+1)+'. '+names[key]);
        renderOrder();
        const orderId = settings.connect('changed::widget-order',renderOrder);
        window.connect('close-request',()=>{settings.disconnect(orderId); return false;});
        const reset = new Gtk.Button({label:'Reset order',valign:Gtk.Align.CENTER});
        reset.connect('clicked',()=>settings.reset('widget-order'));
        priority.set_header_suffix(reset);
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
        toggle(alerts,'notification-previews','Notification previews','Expand the clock for incoming notifications and show previews in Today. Turn off to use GNOME banners.');
        toggle(alerts,'headset-alerts','Headphone connection and battery alerts');
        spin(alerts,'alert-duration','Message duration','Milliseconds in the center pill',100);

        const interaction = group(bar,'Interaction');
        toggle(interaction,'hover-today','Open Today on hover');
        toggle(interaction,'hover-previews','Show window previews on hover');
        toggle(interaction,'focus-blur','Blur content as the center pill opens');
        diagnosticsPage(page('Diagnostics','dialog-information-symbolic'),this.path);
        updatesPage(page('Updates','software-update-available-symbolic'),window,this,settings);
    }
}
