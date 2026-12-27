# A small window with files to drag, the same as a file manager. The arguments
# are the addresses of the files.
import sys

import gi

gi.require_version("Gdk", "3.0")
gi.require_version("Gtk", "3.0")
from gi.repository import Gdk, Gtk

window = Gtk.Window(title="hemodiff drag", type=Gtk.WindowType.POPUP)
window.set_default_size(100, 100)
window.move(0, 0)
box = Gtk.EventBox()
box.drag_source_set(Gdk.ModifierType.BUTTON1_MASK, [], Gdk.DragAction.COPY)
box.drag_source_add_uri_targets()
box.connect("drag-data-get", lambda _w, _c, data, _i, _t: data.set_uris(sys.argv[1:]))
box.connect("drag-end", lambda _w, _c: Gtk.main_quit())
window.add(box)
window.connect("map-event", lambda _w, _e: print("ready", flush=True))
window.show_all()
Gtk.main()
