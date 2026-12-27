// The parts of the window that need X11: its icon, and the files that the user
// drops on it, with the XDND protocol. The toolkit does not take them. The property XdndProxy sends them to a different
// window, but GNOME does not use it for a drag from a Wayland window.
// https://freedesktop.org/wiki/Specifications/XDND/
#include "desktop_linux.h"

#if HEMO_DESKTOP
#include <dlfcn.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <xcb/xcb.h>

HEMO_LIB("xcb");

enum { VERSION = 5, MOST = 4 << 20 };

static xcb_connection_t *g_x;
static xcb_window_t g_window;
static xcb_atom_t a_enter, a_position, a_status, a_leave, a_drop, a_finished, a_selection, a_types, a_copy, a_uris, a_data;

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
    xcb_get_property_reply_t *r = property(g_x, g_window, a_data, XCB_ATOM_ANY, MOST);
    xcb_delete_property(g_x, g_window, a_data);
    size_t len = r == NULL || r->format != 8 || r->bytes_after > 0 ? 0 : (size_t)xcb_get_property_value_length(r);
    char *paths = malloc(len + 1);
    size_t n = paths == NULL ? 0 : hemodiff_linux_paths(xcb_get_property_value(r), len, paths);
    if (n > 0) hemodiff_linux_post(HEMO_DROP, x, paths, n);
    free(paths);
    free(r);
    return n > 0;
}

// Do what a message of the protocol asks. Returns false for all other events.
static bool on_drag(const xcb_generic_event_t *event) {
    static xcb_window_t source = XCB_NONE;
    static bool files = false, dropped = false;
    static float x = 0;
    uint8_t kind = event->response_type & 0x7F;
    if (kind == XCB_SELECTION_NOTIFY && ((const xcb_selection_notify_event_t *)event)->selection == a_selection) {
        if (source == XCB_NONE) return true;
        bool good = ((const xcb_selection_notify_event_t *)event)->property == a_data && take(x);
        if (!good) hemodiff_linux_post(HEMO_DRAG_END, 0, NULL, 0);
        answer(source, a_finished, good ? 1 : 0, good ? a_copy : XCB_ATOM_NONE, 0, 0);
        source = XCB_NONE;
        return true;
    }
    if (kind != XCB_CLIENT_MESSAGE) return false;
    const xcb_client_message_event_t *e = (const xcb_client_message_event_t *)event;
    const uint32_t *data = e->data.data32;
    if (e->type == a_enter) {
        source = data[0];
        files = has_files(e);
        dropped = false;
    } else if (e->type == a_position) {
        if (data[0] != source) return true;
        if (files) hemodiff_linux_post(HEMO_DRAG, x = place(data[2]), NULL, 0);
        // Bit 1 asks for each movement, also in the same place.
        answer(source, a_status, files ? 3 : 2, 0, 0, files ? a_copy : XCB_ATOM_NONE);
    } else if (e->type == a_leave) {
        // GNOME also sends this after a drop, before its files are here.
        if (data[0] != source || dropped) return true;
        hemodiff_linux_post(HEMO_DRAG_END, 0, NULL, 0);
        source = XCB_NONE;
    } else if (e->type == a_drop) {
        if (data[0] != source) return true;
        if (files) {
            dropped = true;
            xcb_convert_selection(g_x, g_window, a_selection, a_uris, a_data, data[2]);
            xcb_flush(g_x);
        } else {
            answer(source, a_finished, 0, XCB_ATOM_NONE, 0, 0);
            source = XCB_NONE;
        }
    } else {
        return false;
    }
    return true;
}

// The toolkit calls this function of libxcb for each event, and the program uses
// this one in its place. The events of a drag stay here, because the toolkit
// drops them. The server sends them only to the connection of the toolkit.
xcb_generic_event_t *xcb_poll_for_event(xcb_connection_t *x) {
    static xcb_generic_event_t *(*next)(xcb_connection_t *);
    if (next == NULL) next = (xcb_generic_event_t * (*)(xcb_connection_t *)) dlsym(RTLD_NEXT, "xcb_poll_for_event");
    if (next == NULL) abort();
    g_x = x;
    xcb_generic_event_t *event;
    while ((event = next(x)) != NULL && g_window != XCB_NONE && on_drag(event)) free(event);
    return event;
}

// The icon for the title bar and the list of windows. A package has it beside
// the program: 64 rows of 64 pixels, with blue, green, red and alpha.
static void use_icon(void) {
    enum { SIDE = 64, COUNT = 2 + SIDE * SIDE };
    static uint32_t icon[COUNT];
    char path[PATH_MAX];
    ssize_t n = readlink("/proc/self/exe", path, sizeof path - sizeof ".icon");
    if (n <= 0) return;
    memcpy(path + n, ".icon", sizeof ".icon");
    FILE *file = fopen(path, "rb");
    if (file == NULL) return;
    if (fread(icon + 2, sizeof *icon, COUNT - 2, file) == COUNT - 2) {
        icon[0] = icon[1] = SIDE;
        xcb_change_property(g_x, XCB_PROP_MODE_REPLACE, g_window, atom("_NET_WM_ICON"), XCB_ATOM_CARDINAL, 32, COUNT, icon);
    }
    fclose(file);
}

void hemodiff_linux_drops(void) {
    // There is no connection if the toolkit uses Wayland.
    if (g_x == NULL) return;
    xcb_window_t window = find(g_x, atom("_NET_WM_PID"), xcb_setup_roots_iterator(xcb_get_setup(g_x)).data->root, 3);
    if (window == XCB_NONE) return;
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
    g_window = window;
    use_icon();
    uint32_t version = VERSION;
    xcb_change_property(g_x, XCB_PROP_MODE_REPLACE, window, atom("XdndAware"), XCB_ATOM_ATOM, 32, 1, &version);
    xcb_flush(g_x);
}
#endif
