#!/usr/bin/python3
"""Graphical setup for both the installed Ubuntu package and extracted ZIP."""
import json
import os
from pathlib import Path
import subprocess
import sys
import threading

try:
    import gi
    gi.require_version('Adw', '1')
    gi.require_version('Gtk', '4.0')
    from gi.repository import Adw, Gio, GLib, Gtk
except (ImportError, ValueError):
    sys.exit('Setup requires python3-gi, gir1.2-gtk-4.0 and gir1.2-adw-1. Run tools/install.py --check for CLI setup.')

from onboarding import DEFAULTS, validate

TOOLS = Path(__file__).resolve().parent
ROOT = TOOLS.parent
sys.path.insert(0, str(ROOT/'extension'))
import deploy
import doctor

CENTER = Gtk.Align.CENTER


def text(label, style='body'):
    return Gtk.Label(label=label, wrap=True, xalign=0, css_classes=[style],
                     selectable=style in ('error', 'monospace'))


class Setup(Adw.ApplicationWindow):
    def __init__(self, app):
        super().__init__(application=app, title='Luma Setup', default_width=520, default_height=584)
        self.values = DEFAULTS.copy()
        css = Gtk.CssProvider()
        css.load_from_data(b'.luma-preview { border-radius: 99px; background: #101115; color: white; padding: 0 12px; }')
        Gtk.StyleContext.add_provider_for_display(self.get_display(), css, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
        self.busy = False
        self.connect('close-request', lambda *_: self.busy)
        view = Adw.ToolbarView()
        self.set_content(view)
        self.header = Adw.WindowTitle(title='Luma Setup')
        view.add_top_bar(Adw.HeaderBar(title_widget=self.header))
        self.stack = Gtk.Stack(vhomogeneous=False, hhomogeneous=False,
                               transition_type=Gtk.StackTransitionType.CROSSFADE)
        view.set_content(self.stack)
        footer = Gtk.Box(spacing=10, margin_start=24, margin_end=24, margin_bottom=20, margin_top=12)
        self.back = Gtk.Button(label='Back', css_classes=['pill'])
        self.back.connect('clicked', lambda *_: self.show_page(self.previous))
        self.next = Gtk.Button(css_classes=['pill', 'suggested-action'])
        self.next.connect('clicked', lambda *_: self.action())
        footer.append(self.back)
        footer.append(Gtk.Box(hexpand=True))
        footer.append(self.next)
        view.add_bottom_bar(footer)
        self.show_page('welcome')

    def page(self, title, description):
        body = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=14, margin_start=26,
                       margin_end=26, margin_bottom=12, margin_top=12)
        body.append(text(title, 'title-1'))
        body.append(text(description, 'dim-label'))
        old = self.stack.get_visible_child()
        scroll = Gtk.ScrolledWindow(hscrollbar_policy=Gtk.PolicyType.NEVER, child=body, vexpand=True)
        self.stack.add_child(scroll)
        self.stack.set_visible_child(scroll)
        if old:
            self.stack.remove(old)
        self.body = body
        self.group = Adw.PreferencesGroup()
        body.append(self.group)
        self.error = text('', 'error')
        body.append(self.error)

    def buttons(self, label, action, previous=None, destructive=False):
        self.next.set_label(label)
        self.next.set_css_classes(['pill', 'destructive-action' if destructive else 'suggested-action'])
        self.back.set_visible(bool(previous))
        self.previous = previous
        self.action = action

    def toggle(self, key, title, subtitle=''):
        row = Adw.SwitchRow(title=title, subtitle=subtitle, active=self.values[key])
        row.connect('notify::active', lambda r, *_: self.values.update({key: r.get_active()}))
        self.group.add(row)
        return row

    def show_page(self, name):
        self.current = name
        self.header.set_subtitle('')
        self.next.set_visible(True)
        if name == 'welcome':
            self.installed = deploy.target_dir().exists()
            self.page('Manage Luma' if self.installed else 'Welcome to Luma',
                      'Luma replaces the top panel and Ubuntu Dock while active. It pauses conflicting extensions and restores them when disabled.')
            logo = ROOT/'previews/luma-graphite.png'
            if logo.is_file():
                image = Gtk.Image.new_from_file(str(logo))
                image.set_pixel_size(76)
                image.set_halign(Gtk.Align.START)
                self.body.prepend(image)
            rows = doctor.dependencies()
            missing = doctor.missing_packages(rows)
            blocked = any(row['state'] == 'error' for row in rows)
            version = json.loads((ROOT/'extension/metadata.json').read_text())['version']
            self.group.add(Adw.ActionRow(title='Bundled Luma v' + str(version),
                                         subtitle='GNOME Shell · ' + rows[0]['detail']))
            if not missing and not blocked and not self.installed:
                self.group.add(Adw.ActionRow(title='Ready to set up',
                                             subtitle='All required components are available.'))
                self.body.append(text('Nothing changes until you choose Install Luma on the last screen.', 'dim-label'))
            if missing:
                self.body.append(text('Install missing packages, then check again.'))
                self.body.append(text('sudo apt install ' + ' '.join(missing), 'monospace'))
            if self.installed:
                try:
                    installed = deploy.installed_metadata()['version']
                except (ValueError, OSError, RuntimeError) as exc:
                    self.error.set_label(str(exc))
                    self.buttons('Close', self.close)
                    return
                self.group.add(Adw.ActionRow(title='Installed for this account · v' + str(installed),
                                              subtitle='Reinstalling or updating preserves your preferences.'))
                remove = Gtk.Button(label='Remove Luma…', halign=Gtk.Align.START, css_classes=['flat'])
                remove.connect('clicked', lambda *_: self.show_page('remove'))
                self.body.append(remove)
                if installed > version:
                    self.body.append(text('Your bar is newer than this installer. Use Updates in Luma settings to check for newer versions.'))
                    self.buttons('Close', self.close)
                    return
            if blocked:
                self.error.set_label(doctor.report([r for r in rows if r['state'] == 'error']))
                self.buttons('Check again', lambda: self.show_page('welcome'))
            elif self.installed:
                self.buttons('Reinstall' if installed == version else 'Update Luma', lambda: self.run_tool('install.py'))
            else:
                self.buttons('Get started', lambda: self.show_page('appearance'))
        elif name == 'appearance':
            self.header.set_subtitle('1 of 4')
            self.page('Position and size', 'The bar appears on each connected display. You can change it later in Luma settings.')
            position = self.toggle('bottom-bar', 'Place at the bottom', 'Leave off to use the top edge.')
            height = Adw.SpinRow.new_with_range(32, 48, 1)
            height.set_title('Bar height in pixels')
            height.set_value(self.values['pill-height'])
            height.connect('notify::value', lambda r, *_: self.values.update({'pill-height': int(r.get_value())}))
            self.group.add(height)
            preview = Gtk.Overlay()
            preview.set_child(Gtk.Picture.new_for_filename(str(ROOT/'extension/assets/mesh-tide.png')))
            preview.set_size_request(-1, 144)
            preview.get_child().set_content_fit(Gtk.ContentFit.COVER)
            bar = Gtk.Box(halign=CENTER, spacing=5, margin_top=9, margin_bottom=9)
            for label in ('Activities', 'Sat 26 Dec   12:30', '22°   84%'):
                pill = Gtk.Label(label=label, css_classes=['luma-preview', 'heading'])
                bar.append(pill)
            preview.add_overlay(bar)
            frame = Adw.Bin(child=preview, css_classes=['card'], overflow=Gtk.Overflow.HIDDEN)
            self.body.append(frame)
            def refresh(*_):
                bar.set_valign(Gtk.Align.END if self.values['bottom-bar'] else Gtk.Align.START)
                bar.set_size_request(-1, self.values['pill-height'])
            height.connect('notify::value', refresh)
            position.connect('notify::active', refresh)
            refresh()
            self.buttons('Next', lambda: self.show_page('location'), 'welcome')
        elif name == 'location':
            self.header.set_subtitle('2 of 4')
            self.page('Weather and world clocks', 'Enter a city to request forecasts from Open-Meteo. Leave it blank to keep weather off.')
            city = Adw.EntryRow(title='Weather city', text=self.values['weather-city'])
            zones = Adw.EntryRow(title='Time zones', text=', '.join(self.values['cities']))
            for row in (city, zones):
                self.group.add(row)
            self.body.append(text('Enter up to six time zones separated by commas, such as Asia/Kolkata, Europe/London. Leave blank to hide world clocks.', 'dim-label'))
            def save():
                self.values['weather-city'] = city.get_text().strip()
                self.values['cities'] = [s.strip() for s in zones.get_text().split(',') if s.strip()]
                try:
                    validate(self.values)
                except ValueError as exc:
                    self.error.set_label(str(exc))
                    return
                self.show_page('widgets')
            self.buttons('Next', save, 'appearance')
        elif name == 'widgets':
            self.header.set_subtitle('3 of 4')
            self.page('Choose your widgets', 'Luma moves extra readings into More on smaller screens.')
            for key, label in [('cpu','CPU'), ('ram','Memory'), ('gpu','NVIDIA GPU'), ('music','Music controls')]:
                self.toggle('show-' + key, label)
            self.buttons('Next', lambda: self.show_page('privacy'), 'location')
        elif name == 'privacy':
            self.header.set_subtitle('4 of 4')
            self.page('Privacy and accounts', 'These features are optional. You can change them later in Luma settings.')
            self.toggle('clipboard-enabled', 'Clipboard history', 'Pauses other supported clipboard managers. Pinned items are saved unencrypted on this computer.')
            self.toggle('notification-previews', 'Message previews', 'Show notification content on the unlocked desktop.')
            self.toggle('show-codex', 'Codex usage', 'The local CLI may contact your account service.')
            self.toggle('show-claude', 'Claude usage', 'Uses local readings after you connect Claude Code separately.')
            self.buttons('Install Luma', lambda: self.run_tool('install.py', '--first-run'), 'widgets')
        elif name == 'remove':
            self.page('Remove Luma for this account?', 'Restore the desktop, disconnect Luma’s Claude integration if configured and remove the extension and its launchers. Settings and saved pins stay on this computer by default.')
            if ROOT == Path('/usr/share/luma-setup'):
                self.body.append(text('Luma Setup stays installed. You can remove the luma-setup package separately.'))
            erase = Adw.SwitchRow(title='Also erase settings and pins', subtitle='This permanently deletes your saved Luma clipboard items.')
            self.group.add(erase)
            self.buttons('Remove Luma', lambda: self.run_tool('uninstall.py', '--yes',
                         *(['--erase'] if erase.get_active() else [])), 'welcome', True)

    def run_tool(self, script, *args):
        if self.busy:
            return
        self.busy = True
        self.next.set_visible(False)
        self.back.set_visible(False)
        self.header.set_subtitle('')
        removing = script == 'uninstall.py'
        self.page('Restoring your desktop…' if removing else 'Installing Luma…', 'Please keep this window open.')
        self.body.append(Gtk.Spinner(spinning=True, halign=CENTER, height_request=38))
        payload = json.dumps(self.values) if '--first-run' in args else ''
        def work():
            env = dict(os.environ)
            env.pop('LD_LIBRARY_PATH', None)
            try:
                result = subprocess.run(['/usr/bin/python3', '-B', str(TOOLS/script), *args],
                                        input=payload, text=True, env=env, stdout=subprocess.PIPE,
                                        stderr=subprocess.STDOUT)
                message = result.stdout.strip()
                if result.returncode:
                    raise RuntimeError(message)
                if not removing:
                    state = json.loads(next(line for line in reversed(message.splitlines())
                                           if line.startswith('{"registered"')))
                    if state.get('error'):
                        raise RuntimeError(state['error'])
                    if not state['enabled']:
                        raise RuntimeError('Luma is installed. Enable user extensions in GNOME Extensions.')
                    message = ('Sign out and back in to start Luma.' if state['pending'] else
                               'Open More → Luma settings to customize your bar.')
                GLib.idle_add(self.finished, 'Luma removed' if removing else 'Luma installed', message, True)
            except (OSError, RuntimeError, ValueError, StopIteration, KeyError) as exc:
                GLib.idle_add(self.finished, 'Setup needs attention', str(exc) or 'Check Luma status.', False)
        threading.Thread(target=work, daemon=True).start()

    def finished(self, title, message, ok):
        self.busy = False
        self.current = 'done' if ok else 'failed'
        self.page(title, message)
        self.next.set_visible(True)
        self.buttons('Done' if ok else 'Back to setup', self.close if ok else lambda: self.show_page('welcome'))
        return GLib.SOURCE_REMOVE


if __name__ == '__main__':
    if os.geteuid() == 0:
        sys.exit('Open setup as your desktop user.')
    app = Adw.Application(application_id='io.github.athul_binu.LumaSetup',
                          flags=Gio.ApplicationFlags.NON_UNIQUE)
    app.connect('activate', lambda a: Setup(a).present())
    sys.exit(app.run(sys.argv))
