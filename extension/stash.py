#!/usr/bin/python3
"""Short-lived GTK file picker or native copy-only Wayland drag source."""
import json
import sys
import gi
gi.require_version('Gtk', '4.0')
gi.require_version('Gdk', '4.0')
from gi.repository import Gdk, Gio, GLib, Gtk


def choose(mode, loop):
    action = Gtk.FileChooserAction.SELECT_FOLDER if mode=='folder' else Gtk.FileChooserAction.OPEN
    dialog = Gtk.FileChooserNative.new('Add to File Stash',None,action,'Add','Cancel')
    dialog.set_select_multiple(True)
    result = []
    def response(picker, reply):
        if reply == Gtk.ResponseType.ACCEPT:
            result.extend(item.get_uri() for item in picker.get_files() if item.is_native())
        loop.quit()
    dialog.connect('response',response)
    dialog.show()
    loop.run()
    dialog.destroy()
    return result


def shelf(uris, loop):
    window = Gtk.Window(title='Luma · File Stash')
    window.set_default_size(340,-1)
    window.connect('close-request',lambda *_:loop.quit())
    outer = Gtk.Box(orientation=Gtk.Orientation.VERTICAL,spacing=12,
                    margin_top=16,margin_start=16,margin_end=16,margin_bottom=16)
    outer.append(Gtk.Label(label='Drag to another window to copy',xalign=0,css_classes=['heading']))
    scroll = Gtk.ScrolledWindow(propagate_natural_height=True,max_content_height=380)
    listing = Gtk.Box(orientation=Gtk.Orientation.VERTICAL,spacing=5)
    sources = [('All items',uris)] if len(uris)>1 else []
    sources += [(Gio.File.new_for_uri(uri).get_basename() or '/', [uri]) for uri in uris]
    for name,items in sources:
        line = Gtk.Box(spacing=10,css_classes=['card'],height_request=48)
        line.set_cursor_from_name('grab')
        line.append(Gtk.Image(icon_name='list-drag-handle-symbolic',margin_start=12))
        line.append(Gtk.Label(label=name,xalign=0,hexpand=True,ellipsize=3,max_width_chars=30,margin_end=10))
        payload = ('\r\n'.join(items)+'\r\n').encode()
        provider = Gdk.ContentProvider.new_for_bytes('text/uri-list',GLib.Bytes.new(payload))
        drag = Gtk.DragSource(actions=Gdk.DragAction.COPY,content=provider)
        line.add_controller(drag)
        listing.append(line)
    scroll.set_child(listing)
    outer.append(scroll)
    window.set_child(outer)
    window.present()
    loop.run()
    window.destroy()
    return []


if __name__ == '__main__':
    Gtk.init()
    GLib.set_application_name('Luma File Stash')
    mode = sys.argv[1]
    entries = json.load(sys.stdin)
    loop = GLib.MainLoop()
    print(json.dumps(shelf(entries,loop) if mode=='export' else choose(mode,loop)))
