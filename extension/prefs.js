import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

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
        spin(layout,'pill-height','Pill height','Pixels at 100% display scaling');
        spin(layout,'pill-width','Pill width','Percentage of the original width. 100 restores the 166 px clock.');
        toggle(layout,'bottom-bar','Place bar at the bottom');
        const reveal = group(bar,'Visibility','Rest the pointer at the selected edge to reveal a hidden bar.');
        toggle(reveal,'auto-hide','Hide when windows overlap','Fullscreen apps always hide the bar until you hover.');
        spin(reveal,'reveal-delay','Reveal delay','Milliseconds at the edge before opening',5);
        spin(reveal,'hide-delay','Hide delay','Milliseconds after leaving the bar',50);

        const widgets = page('Widgets','view-grid-symbolic');
        const meters = group(widgets,'Bar widgets','Weather has priority. Extra readings are available in More.');
        for (const [key,title] of [
            ['show-weather','Weather'], ['show-cpu','CPU'], ['show-gpu','GPU'],
            ['show-ram','Memory'], ['show-codex','Codex usage'],
        ]) toggle(meters,key,title);
        const controls = group(widgets,'Media and apps');
        toggle(controls,'show-music','Show playing track in the clock');
        toggle(controls,'show-device-name','Show headphone name when space allows');
        toggle(controls,'show-tray','Show system tray shortcut');
        toggle(controls,'clipboard-enabled','Clipboard history','Capture recent items and use Ctrl + F9. Turning it off clears unpinned history.');

        const today = page('Today','x-office-calendar-symbolic');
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
    }
}
