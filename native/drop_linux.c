// Files that the user drops on the window, with the XDND protocol of X11. The
// toolkit does not take them. The property XdndProxy sends the messages of the
// protocol to a window of this file, on its own connection and thread.
// https://freedesktop.org/wiki/Specifications/XDND/
#include "desktop_linux.h"

#if HEMO_DESKTOP
#include <pthread.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <xcb/xcb.h>

HEMO_LIB("xcb");

enum { VERSION = 5, MOST = 4 << 20 };

static xcb_connection_t *g_x;
static xcb_window_t g_proxy, g_window;
static xcb_atom_t a_aware, a_proxy, a_enter, a_position, a_status, a_leave, a_drop, a_finished, a_selection, a_types, a_copy, a_uris, a_data;

static xcb_atom_t atom(const char *name) {
    xcb_intern_atom_reply_t *r = xcb_intern_atom_reply(g_x, xcb_intern_atom(g_x, 0, (uint16_t)strlen(name), name), NULL);
    xcb_atom_t found = r == NULL ? XCB_ATOM_NONE : r->atom;
    free(r);
    return found;
}

static xcb_get_property_reply_t *property(xcb_connection_t *x, xcb_window_t window, xcb_atom_t name, xcb_atom_t type, uint32_t bytes) {
    return xcb_get_property_reply(x, xcb_get_property(x, 0, window, name, type, 0, bytes / 4), NULL);
}

// The window of this process. The toolkit gives it _NET_WM_PID.
static xcb_window_t find(xcb_connection_t *x, xcb_atom_t pid, xcb_window_t from, int depth) {
    xcb_get_property_reply_t *r = property(x, from, pid, XCB_ATOM_CARDINAL, 4);
    bool own = r != NULL && xcb_get_property_value_length(r) == 4 && *(uint32_t *)xcb_get_property_value(r) == (uint32_t)getpid();
    free(r);
    if (own) return from;
    // A window manager puts the window in its own frame.
    if (depth == 0) return XCB_NONE;
    xcb_query_tree_reply_t *tree = xcb_query_tree_reply(x, xcb_query_tree(x, from), NULL);
    xcb_window_t found = XCB_NONE;
    for (int i = 0; tree != NULL && found == XCB_NONE && i < xcb_query_tree_children_length(tree); i++) {
        found = find(x, pid, xcb_query_tree_children(tree)[i], depth - 1);
    }
    free(tree);
    return found;
}

uint32_t hemodiff_linux_window(void) { return g_window; }

static void answer(xcb_window_t source, xcb_atom_t type, uint32_t flags, uint32_t b, uint32_t c, uint32_t d) {
    xcb_client_message_event_t e = {.response_type = XCB_CLIENT_MESSAGE, .format = 32, .window = source, .type = type};
    e.data.data32[0] = g_window;
    e.data.data32[1] = flags;
    e.data.data32[2] = b;
    e.data.data32[3] = c;
    e.data.data32[4] = d;
    xcb_send_event(g_x, 0, source, XCB_EVENT_MASK_NO_EVENT, (const char *)&e);
    xcb_flush(g_x);
}

// True if the drag has files.
static bool has_files(const xcb_client_message_event_t *e) {
    if ((e->data.data32[1] & 1) == 0) return e->data.data32[2] == a_uris || e->data.data32[3] == a_uris || e->data.data32[4] == a_uris;
    // More than three types are in a property.
    xcb_get_property_reply_t *r = property(g_x, e->data.data32[0], a_types, XCB_ATOM_ATOM, 4096);
    bool found = false;
    for (int i = 0; r != NULL && r->format == 32 && i < xcb_get_property_value_length(r) / 4; i++) {
        found = found || ((xcb_atom_t *)xcb_get_property_value(r))[i] == a_uris;
    }
    free(r);
    return found;
}

// A place on the screen as a place in the width of the window.
static float place(uint32_t root_xy) {
    xcb_window_t root = xcb_setup_roots_iterator(xcb_get_setup(g_x)).data->root;
    xcb_translate_coordinates_reply_t *at = xcb_translate_coordinates_reply(
        g_x, xcb_translate_coordinates(g_x, root, g_window, (int16_t)(root_xy >> 16), (int16_t)(root_xy & 0xFFFF)), NULL);
    xcb_get_geometry_reply_t *size = xcb_get_geometry_reply(g_x, xcb_get_geometry(g_x, g_window), NULL);
    float x = at != NULL && size != NULL && size->width > 0 ? (float)at->dst_x / (float)size->width : 0;
    free(at);
    free(size);
    return x;
}

// Read the files of a drop. Returns false if there are none.
static bool take(float x) {
    xcb_get_property_reply_t *r = property(g_x, g_proxy, a_data, XCB_ATOM_ANY, MOST);
    xcb_delete_property(g_x, g_proxy, a_data);
    size_t len = r == NULL || r->format != 8 || r->bytes_after > 0 ? 0 : (size_t)xcb_get_property_value_length(r);
    char *paths = malloc(len + 1);
    size_t n = paths == NULL ? 0 : hemodiff_linux_paths(xcb_get_property_value(r), len, paths);
    if (n > 0) hemodiff_linux_post(HEMO_DROP, x, paths, n);
    free(paths);
    free(r);
    return n > 0;
}

static void *serve(void *unused) {
    (void)unused;
    xcb_window_t source = XCB_NONE;
    bool files = false;
    float x = 0;
    xcb_generic_event_t *event;
    while ((event = xcb_wait_for_event(g_x)) != NULL) {
        uint8_t kind = event->response_type & 0x7F;
        if (kind == XCB_CLIENT_MESSAGE) {
            const xcb_client_message_event_t *e = (const xcb_client_message_event_t *)event;
            const uint32_t *data = e->data.data32;
            if (e->type == a_enter) {
                source = data[0];
                files = has_files(e);
            } else if (e->type == a_position && data[0] == source) {
                if (files) hemodiff_linux_post(HEMO_DRAG, x = place(data[2]), NULL, 0);
                // Bit 1 asks for each movement, also in the same place.
                answer(source, a_status, files ? 3 : 2, 0, 0, files ? a_copy : XCB_ATOM_NONE);
            } else if (e->type == a_leave && data[0] == source) {
                hemodiff_linux_post(HEMO_DRAG_END, 0, NULL, 0);
                source = XCB_NONE;
            } else if (e->type == a_drop && data[0] == source) {
                if (files) {
                    xcb_convert_selection(g_x, g_proxy, a_selection, a_uris, a_data, data[2]);
                    xcb_flush(g_x);
                } else {
                    answer(source, a_finished, 0, XCB_ATOM_NONE, 0, 0);
                    source = XCB_NONE;
                }
            }
        } else if (kind == XCB_SELECTION_NOTIFY && source != XCB_NONE) {
            bool good = ((const xcb_selection_notify_event_t *)event)->property == a_data && take(x);
            if (!good) hemodiff_linux_post(HEMO_DRAG_END, 0, NULL, 0);
            answer(source, a_finished, good ? 1 : 0, good ? a_copy : XCB_ATOM_NONE, 0, 0);
            source = XCB_NONE;
        }
        free(event);
    }
    return NULL;
}

void hemodiff_linux_drops(void) {
    const char *display = getenv("DISPLAY");
    // The toolkit uses Wayland if this variable is there.
    const char *wayland = getenv("WAYLAND_DISPLAY");
    if (display == NULL || display[0] == 0 || (wayland != NULL && wayland[0] != 0)) return;
    g_x = xcb_connect(NULL, NULL);
    if (xcb_connection_has_error(g_x)) return;
    xcb_screen_t *screen = xcb_setup_roots_iterator(xcb_get_setup(g_x)).data;
    g_window = find(g_x, atom("_NET_WM_PID"), screen->root, 3);
    if (g_window == XCB_NONE) return;
    a_aware = atom("XdndAware");
    a_proxy = atom("XdndProxy");
    a_enter = atom("XdndEnter");
    a_position = atom("XdndPosition");
    a_status = atom("XdndStatus");
    a_leave = atom("XdndLeave");
    a_drop = atom("XdndDrop");
    a_finished = atom("XdndFinished");
    a_selection = atom("XdndSelection");
    a_types = atom("XdndTypeList");
    a_copy = atom("XdndActionCopy");
    a_uris = atom("text/uri-list");
    a_data = atom("HEMODIFF_DROP");
    g_proxy = xcb_generate_id(g_x);
    xcb_create_window(g_x, 0, g_proxy, screen->root, -10, -10, 1, 1, 0, XCB_WINDOW_CLASS_INPUT_ONLY, XCB_COPY_FROM_PARENT, 0, NULL);
    uint32_t version = VERSION;
    // The proxy also names itself. This shows that it is not an old value.
    xcb_window_t both[] = {g_proxy, g_window};
    for (int i = 0; i < 2; i++) {
        xcb_change_property(g_x, XCB_PROP_MODE_REPLACE, both[i], a_proxy, XCB_ATOM_WINDOW, 32, 1, &g_proxy);
        xcb_change_property(g_x, XCB_PROP_MODE_REPLACE, both[i], a_aware, XCB_ATOM_ATOM, 32, 1, &version);
    }
    xcb_flush(g_x);
    pthread_t thread;
    if (pthread_create(&thread, NULL, serve, NULL) == 0) pthread_detach(thread);
}
#endif
