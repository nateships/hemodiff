# A desktop portal for the tests. It shows no dialogs: standard input gives the
# answers, one JSON object on each line, and standard output gets each request.
#   {"code": 0, "uris": ["file:///a"]}   the answer of the next dialog
#   {"look": 1}                          the look of the desktop: 1 is dark, 2 is light
import json
import sys
import threading

import dbus
import dbus.mainloop.glib
import dbus.service
from gi.repository import GLib

LOOK = "org.freedesktop.appearance"
SETTINGS = "org.freedesktop.portal.Settings"


class Request(dbus.service.Object):
    @dbus.service.signal("org.freedesktop.portal.Request", signature="ua{sv}")
    def Response(self, code, results):
        pass


class Portal(dbus.service.Object):
    look = 1
    answers = []
    requests = {}

    def ask(self, method, sender, title, options):
        plain = {k: bytes(v).rstrip(b"\0").decode() if isinstance(v, dbus.Array) else v for k, v in options.items()}
        print(json.dumps({"method": method, "title": title, **plain}), flush=True)
        path = f"{self.__dbus_object_path__}/request/{sender[1:].replace('.', '_')}/{options['handle_token']}"
        request = Request(bus, path)
        answer = self.answers.pop(0)

        def respond():
            request.Response(dbus.UInt32(answer["code"]), {"uris": dbus.Array(answer.get("uris", []), signature="s")})
            request.remove_from_connection()

        GLib.timeout_add(50, respond)
        return dbus.ObjectPath(path)

    @dbus.service.method("org.freedesktop.portal.FileChooser", in_signature="ssa{sv}", out_signature="o", sender_keyword="sender")
    def OpenFile(self, parent, title, options, sender=None):
        return self.ask("OpenFile", sender, title, options)

    @dbus.service.method("org.freedesktop.portal.FileChooser", in_signature="ssa{sv}", out_signature="o", sender_keyword="sender")
    def SaveFile(self, parent, title, options, sender=None):
        return self.ask("SaveFile", sender, title, options)

    @dbus.service.method(SETTINGS, in_signature="ss", out_signature="v")
    def Read(self, space, key):
        # The real method also has two variants.
        return dbus.UInt32(self.look, variant_level=2)

    @dbus.service.signal(SETTINGS, signature="ssv")
    def SettingChanged(self, space, key, value):
        pass


def take(line):
    order = json.loads(line)
    if "look" in order:
        portal.look = order["look"]
        portal.SettingChanged(LOOK, "color-scheme", dbus.UInt32(portal.look, variant_level=1))
    else:
        portal.answers.append(order)


# A thread reads, because the buffer of standard input can have more than one line.
def read():
    for line in sys.stdin:
        GLib.idle_add(take, line)
    GLib.idle_add(loop.quit)


dbus.mainloop.glib.DBusGMainLoop(set_as_default=True)
bus = dbus.SessionBus()
name = dbus.service.BusName("org.freedesktop.portal.Desktop", bus)
portal = Portal(bus, "/org/freedesktop/portal/desktop")
loop = GLib.MainLoop()
threading.Thread(target=read, daemon=True).start()
print("ready", flush=True)
loop.run()
