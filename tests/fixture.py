"""A separate GTK client for temporary Wayland sessions only."""
import gi
import os
assert os.getenv('WAYLAND_DISPLAY') == 'luma-test' and os.environ['HOME'].startswith('/tmp/luma-session.')
gi.require_version('Gtk', '3.0')
from gi.repository import Gtk, GLib
GLib.set_prgname('org.luma.Fixture')
app = Gtk.Application(application_id='org.luma.Fixture')
def activate(app):
    w = Gtk.ApplicationWindow(application=app, title='Luma window ' + str(len(app.get_windows())+1))
    w.set_default_size(640, 360)
    w.add(Gtk.Label(label="Window placement test"))
    w.show_all()
    w.present()
app.connect('activate',activate)
app.run([])
