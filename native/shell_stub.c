// Linux. The window has no menus and no events from outside of it yet.
#define _POSIX_C_SOURCE 200809L  // unsetenv
#include <stdlib.h>
#include <string.h>
#include "shell.h"

static bool is_set(const char *name) {
    const char *value = getenv(name);
    return value != NULL && value[0] != 0;
}

uint32_t hemodiff_shell_window(void) {
// The static build has no desktop libraries, so the toolkit cannot open a window.
#if __has_include(<wayland-client.h>)
    if (!is_set("WAYLAND_DISPLAY") && !is_set("DISPLAY")) return 2;
    // GNOME draws no title bar for a Wayland window, and the toolkit does not
    // draw one. An X11 window gets the title bar of GNOME.
    const char *desktop = getenv("XDG_CURRENT_DESKTOP");
    if (desktop != NULL && strstr(desktop, "GNOME") != NULL && is_set("DISPLAY")) unsetenv("WAYLAND_DISPLAY");
    return 1;
#else
    return 0;
#endif
}

int32_t hemodiff_shell_prepare(void) { return -1; }

void hemodiff_shell_install(void) {}

uint32_t hemodiff_shell_next(float *x, uint64_t *len) {
    *x = 0;
    *len = 0;
    return 0;
}

uint64_t hemodiff_shell_paths(uint8_t *out, uint64_t cap) {
    (void)out;
    (void)cap;
    return 0;
}

bool hemodiff_shell_dark(void) { return true; }

void hemodiff_shell_state(bool wrap, bool space, bool collapse, bool invisibles) {
    (void)wrap;
    (void)space;
    (void)collapse;
    (void)invisibles;
}

void hemodiff_shell_fonts(const uint8_t *name, uint64_t len) {
    (void)name;
    (void)len;
}

void hemodiff_shell_languages(const uint8_t *names, uint64_t len, uint32_t used) {
    (void)names;
    (void)len;
    (void)used;
}

bool hemodiff_shell_edit(const uint8_t *name, uint64_t name_len, const uint8_t *path, uint64_t path_len, uint64_t line) {
    (void)name;
    (void)name_len;
    (void)path;
    (void)path_len;
    (void)line;
    return false;
}

void hemodiff_shell_editors(const uint8_t *name, uint64_t len) {
    (void)name;
    (void)len;
}

void hemodiff_shell_about(const uint8_t *version, uint64_t len) {
    (void)version;
    (void)len;
}

void hemodiff_shell_check(void) {}

void hemodiff_shell_notice(const uint8_t *title, uint64_t title_len, const uint8_t *text, uint64_t text_len,
                           const uint8_t *button, uint64_t button_len, const uint8_t *value, uint64_t value_len) {
    (void)title;
    (void)title_len;
    (void)text;
    (void)text_len;
    (void)button;
    (void)button_len;
    (void)value;
    (void)value_len;
}
