"""GTK drag client for tests/today.sh only."""
from pathlib import Path
import os
import gi

assert os.getenv('WAYLAND_DISPLAY')=='luma-test' and os.environ['HOME'].startswith('/tmp/luma-session.')
gi.require_version('Gtk','4.0')
gi.require_version('Gdk','4.0')
from gi.repository import Gtk,GLib,Gdk

root = Path(os.environ['RUN'])
w = Gtk.Window(title='Luma drag fixture')
w.set_default_size(440,340)
label = Gtk.Label(label='Transfer a sample file')
w.set_child(label)
drag = Gtk.DragSource(actions=Gdk.DragAction.COPY)
uri = (root/'cover.png').as_uri()+'\r\n'
drag.set_content(Gdk.ContentProvider.new_for_bytes('text/uri-list',GLib.Bytes.new(uri.encode())))
label.add_controller(drag)
drop = Gtk.DropTarget.new(Gdk.FileList,Gdk.DragAction.COPY)

def received(_target, value, _x, _y):
    if any(f.get_uri()==uri.strip() for f in value.get_files()):
        (root/'received').write_text('passed')
        return True
    return False

drop.connect('drop',received)
label.add_controller(drop)
w.present()
GLib.MainLoop().run()
