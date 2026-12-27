// The file dialogs and the look of the desktop, from the desktop portal:
// https://flatpak.github.io/xdg-desktop-portal/docs/
// GNOME, KDE and other desktops have a portal with their own dialogs.
#include "desktop_linux.h"

#if HEMO_DESKTOP
#include <dbus/dbus.h>
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

HEMO_LIB("dbus-1");

static const char *const NAME = "org.freedesktop.portal.Desktop";
static const char *const PATH = "/org/freedesktop/portal/desktop";
static const char *const SETTINGS = "org.freedesktop.portal.Settings";
static const char *const LOOK = "org.freedesktop.appearance";
static const char *const SCHEME = "color-scheme";

// Each thread has its own connection. NULL if there is no session bus.
static DBusConnection *join_bus(void) {
    const char *address = getenv("DBUS_SESSION_BUS_ADDRESS");
    if (address == NULL || address[0] == 0) {
        // Without an address, the library starts a new bus. Use only one that runs.
        const char *folder = getenv("XDG_RUNTIME_DIR");
        char file[4096];
        if (folder == NULL || snprintf(file, sizeof file, "%s/bus", folder) >= (int)sizeof file || access(file, F_OK) != 0) return NULL;
        char own[4200];
        snprintf(own, sizeof own, "unix:path=%s", file);
        setenv("DBUS_SESSION_BUS_ADDRESS", own, 1);
    }
    dbus_threads_init_default();
    DBusConnection *bus = dbus_bus_get_private(DBUS_BUS_SESSION, NULL);
    if (bus != NULL) dbus_connection_set_exit_on_disconnect(bus, FALSE);
    return bus;
}

static void leave_bus(DBusConnection *bus) {
    dbus_connection_close(bus);
    dbus_connection_unref(bus);
}

// The number in an answer, which can be in more than one variant.
static int number_in(DBusMessageIter *at) {
    DBusMessageIter inner = *at;
    while (dbus_message_iter_get_arg_type(&inner) == DBUS_TYPE_VARIANT) {
        DBusMessageIter next;
        dbus_message_iter_recurse(&inner, &next);
        inner = next;
    }
    dbus_uint32_t n = 0;
    if (dbus_message_iter_get_arg_type(&inner) == DBUS_TYPE_UINT32) dbus_message_iter_get_basic(&inner, &n);
    return (int)n;
}

// 1 is dark and 2 is light. 0 is no preference, which is light on each desktop
// that has this setting. -1 is a desktop without it.
static int read_look(DBusConnection *bus, int timeout) {
    DBusMessage *ask = dbus_message_new_method_call(NAME, PATH, SETTINGS, "Read");
    if (ask == NULL) return -1;
    dbus_message_append_args(ask, DBUS_TYPE_STRING, &LOOK, DBUS_TYPE_STRING, &SCHEME, DBUS_TYPE_INVALID);
    DBusMessage *reply = dbus_connection_send_with_reply_and_block(bus, ask, timeout, NULL);
    dbus_message_unref(ask);
    if (reply == NULL) return -1;
    DBusMessageIter at;
    int look = dbus_message_iter_init(reply, &at) ? number_in(&at) : -1;
    dbus_message_unref(reply);
    return look;
}

static bool g_dark = true;

bool hemodiff_linux_dark(void) {
    DBusConnection *bus = join_bus();
    if (bus == NULL) return true;
    // The window waits for this. A slow portal gives its answer to the thread below.
    int look = read_look(bus, 300);
    leave_bus(bus);
    g_dark = look == 1 || look == -1;
    return g_dark;
}

static void *watch_look(void *unused) {
    (void)unused;
    DBusConnection *bus = join_bus();
    if (bus == NULL) return NULL;
    dbus_bus_add_match(bus, "type='signal',interface='org.freedesktop.portal.Settings',member='SettingChanged',arg0='org.freedesktop.appearance'", NULL);
    int look = read_look(bus, 25000);
    if (look >= 0 && (look == 1) != g_dark) hemodiff_linux_post(HEMO_LOOK, look == 1 ? 1 : 0, NULL, 0);
    while (dbus_connection_read_write(bus, -1)) {
        DBusMessage *m;
        while ((m = dbus_connection_pop_message(bus)) != NULL) {
            const char *space = "", *key = "";
            DBusMessageIter at;
            if (dbus_message_is_signal(m, SETTINGS, "SettingChanged") && dbus_message_get_args(m, NULL, DBUS_TYPE_STRING, &space, DBUS_TYPE_STRING, &key, DBUS_TYPE_INVALID) &&
                strcmp(space, LOOK) == 0 && strcmp(key, SCHEME) == 0 && dbus_message_iter_init(m, &at) && dbus_message_iter_next(&at) && dbus_message_iter_next(&at)) {
                hemodiff_linux_post(HEMO_LOOK, number_in(&at) == 1 ? 1 : 0, NULL, 0);
            }
            dbus_message_unref(m);
        }
    }
    leave_bus(bus);
    return NULL;
}

void hemodiff_linux_watch_look(void) {
    pthread_t thread;
    if (pthread_create(&thread, NULL, watch_look, NULL) == 0) pthread_detach(thread);
}

typedef struct {
    uint32_t kind;
    char *title, *folder, *name;
} Pick;

static void free_pick(Pick *pick) {
    free(pick->title);
    free(pick->folder);
    free(pick->name);
    free(pick);
}

static void add_option(DBusMessageIter *options, const char *key, int type, const char *signature, const void *value) {
    DBusMessageIter entry, variant;
    dbus_message_iter_open_container(options, DBUS_TYPE_DICT_ENTRY, NULL, &entry);
    dbus_message_iter_append_basic(&entry, DBUS_TYPE_STRING, &key);
    dbus_message_iter_open_container(&entry, DBUS_TYPE_VARIANT, signature, &variant);
    if (type == DBUS_TYPE_ARRAY) {
        // A path is an array of bytes that ends with a NUL.
        DBusMessageIter bytes;
        dbus_message_iter_open_container(&variant, DBUS_TYPE_ARRAY, "y", &bytes);
        dbus_message_iter_append_fixed_array(&bytes, DBUS_TYPE_BYTE, &value, (int)strlen(value) + 1);
        dbus_message_iter_close_container(&variant, &bytes);
    } else {
        dbus_message_iter_append_basic(&variant, type, value);
    }
    dbus_message_iter_close_container(&entry, &variant);
    dbus_message_iter_close_container(options, &entry);
}

// Send the paths of an answer of the portal to the window.
static void take_answer(DBusMessage *m) {
    DBusMessageIter at, options;
    dbus_uint32_t code = 2;
    char *text = NULL;
    size_t len = 0;
    if (dbus_message_iter_init(m, &at) && dbus_message_iter_get_arg_type(&at) == DBUS_TYPE_UINT32) {
        dbus_message_iter_get_basic(&at, &code);
        if (code == 0 && dbus_message_iter_next(&at) && dbus_message_iter_get_arg_type(&at) == DBUS_TYPE_ARRAY) {
            for (dbus_message_iter_recurse(&at, &options); dbus_message_iter_get_arg_type(&options) == DBUS_TYPE_DICT_ENTRY; dbus_message_iter_next(&options)) {
                DBusMessageIter entry, variant, uris;
                const char *key = "";
                dbus_message_iter_recurse(&options, &entry);
                dbus_message_iter_get_basic(&entry, &key);
                if (strcmp(key, "uris") != 0 || !dbus_message_iter_next(&entry)) continue;
                dbus_message_iter_recurse(&entry, &variant);
                if (dbus_message_iter_get_arg_type(&variant) != DBUS_TYPE_ARRAY) continue;
                for (dbus_message_iter_recurse(&variant, &uris); dbus_message_iter_get_arg_type(&uris) == DBUS_TYPE_STRING; dbus_message_iter_next(&uris)) {
                    const char *uri;
                    dbus_message_iter_get_basic(&uris, &uri);
                    size_t n = strlen(uri);
                    char *more = realloc(text, len + n + 1);
                    if (more == NULL) break;
                    text = more;
                    memcpy(text + len, uri, n);
                    text[len + n] = '\n';
                    len += n + 1;
                }
            }
        }
    }
    char *paths = malloc(len + 1);
    size_t used = paths == NULL || len == 0 ? 0 : hemodiff_linux_paths(text, len, paths);
    // The code 1 is a person who cancelled, and 2 is a different end.
    hemodiff_linux_post(HEMO_PICKED, code == 2 ? 1 : 0, paths, used);
    free(paths);
    free(text);
}

static bool ask(DBusConnection *bus, const Pick *pick) {
    // The portal uses the name of the connection and this word for the path of the answer.
    char path[512], match[700], parent[32] = "";
    const char *word = "hemodiff";
    const char *own = dbus_bus_get_unique_name(bus);
    if (own == NULL) return false;
    snprintf(path, sizeof path, "/org/freedesktop/portal/desktop/request/%s/%s", own + 1, word);
    for (char *c = path; *c != 0; c++) if (*c == '.') *c = '_';
    snprintf(match, sizeof match, "type='signal',interface='org.freedesktop.portal.Request',member='Response',path='%s'", path);
    dbus_bus_add_match(bus, match, NULL);
    dbus_bus_add_match(bus, "type='signal',sender='org.freedesktop.DBus',member='NameOwnerChanged',arg0='org.freedesktop.portal.Desktop'", NULL);
    if (hemodiff_linux_window() != 0) snprintf(parent, sizeof parent, "x11:%x", hemodiff_linux_window());

    DBusMessage *m = dbus_message_new_method_call(NAME, PATH, "org.freedesktop.portal.FileChooser", pick->kind == 2 ? "SaveFile" : "OpenFile");
    if (m == NULL) return false;
    const char *title = pick->title, *above = parent;
    DBusMessageIter at, options;
    dbus_bool_t yes = TRUE;
    dbus_message_iter_init_append(m, &at);
    dbus_message_iter_append_basic(&at, DBUS_TYPE_STRING, &above);
    dbus_message_iter_append_basic(&at, DBUS_TYPE_STRING, &title);
    dbus_message_iter_open_container(&at, DBUS_TYPE_ARRAY, "{sv}", &options);
    add_option(&options, "handle_token", DBUS_TYPE_STRING, "s", &word);
    if (pick->kind != 2) add_option(&options, "multiple", DBUS_TYPE_BOOLEAN, "b", &yes);
    if (pick->kind == 1) add_option(&options, "directory", DBUS_TYPE_BOOLEAN, "b", &yes);
    if (pick->name[0] != 0) add_option(&options, "current_name", DBUS_TYPE_STRING, "s", &pick->name);
    if (pick->folder[0] != 0) add_option(&options, "current_folder", DBUS_TYPE_ARRAY, "ay", pick->folder);
    dbus_message_iter_close_container(&at, &options);
    DBusMessage *reply = dbus_connection_send_with_reply_and_block(bus, m, 25000, NULL);
    dbus_message_unref(m);
    if (reply == NULL) return false;
    dbus_message_unref(reply);
    for (;;) {
        while ((m = dbus_connection_pop_message(bus)) != NULL) {
            bool done = dbus_message_is_signal(m, "org.freedesktop.portal.Request", "Response") && dbus_message_has_path(m, path);
            // A portal that stops gives no answer.
            const char *name = "", *before = "", *after = "";
            bool gone = dbus_message_is_signal(m, "org.freedesktop.DBus", "NameOwnerChanged") &&
                dbus_message_get_args(m, NULL, DBUS_TYPE_STRING, &name, DBUS_TYPE_STRING, &before, DBUS_TYPE_STRING, &after, DBUS_TYPE_INVALID) &&
                strcmp(name, NAME) == 0 && before[0] != 0;
            if (done) take_answer(m);
            dbus_message_unref(m);
            if (done) return true;
            if (gone) return false;
        }
        if (!dbus_connection_read_write(bus, -1)) return false;
    }
}

static void *show(void *data) {
    Pick *pick = data;
    DBusConnection *bus = join_bus();
    if (bus == NULL || !ask(bus, pick)) hemodiff_linux_post(HEMO_PICKED, 1, NULL, 0);
    if (bus != NULL) leave_bus(bus);
    free_pick(pick);
    return NULL;
}

static char *text_of(const uint8_t *text, uint64_t len) {
    char *out = calloc(1, len + 1);
    if (out != NULL && len > 0) memcpy(out, text, len);
    return out;
}

bool hemodiff_shell_pick(uint32_t kind, const uint8_t *title, uint64_t title_len, const uint8_t *folder, uint64_t folder_len,
                         const uint8_t *name, uint64_t name_len) {
    Pick *pick = calloc(1, sizeof *pick);
    if (pick == NULL) return false;
    *pick = (Pick){kind, text_of(title, title_len), text_of(folder, folder_len), text_of(name, name_len)};
    pthread_t thread;
    if (pick->title == NULL || pick->folder == NULL || pick->name == NULL || pthread_create(&thread, NULL, show, pick) != 0) {
        free_pick(pick);
        return false;
    }
    pthread_detach(thread);
    return true;
}
#endif
