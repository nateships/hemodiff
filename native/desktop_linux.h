// The parts of the window that only Linux has. The static build has no desktop
// libraries, so HEMO_DESKTOP is 0 there and hemodiff has no window.
#pragma once
#define _GNU_SOURCE
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include "shell.h"

#if __has_include(<wayland-client.h>) && __has_include(<xcb/xcb.h>) && __has_include(<fontconfig/fontconfig.h>) && __has_include(<dbus/dbus.h>)
#define HEMO_DESKTOP 1
// Blood links the libraries in this section. The static build has none of them.
#define HEMO_LIB(name) static const char hemo_lib[] __attribute__((used, section(".blood.deplibs"), aligned(1))) = name
#else
#define HEMO_DESKTOP 0
#endif

// Add an event. Each thread can do this. `data` can be NULL.
void hemodiff_linux_post(uint32_t kind, float x, const void *data, size_t len);

// Decode a list of file URIs, one on each line, to paths with a NUL between
// two. Returns the size. `out` has space for `len` bytes. Text that is not a
// file URI of this computer is left out.
size_t hemodiff_linux_paths(const char *text, size_t len, char *out);

// Take the files that the user drops on the X11 window of this process.
void hemodiff_linux_drops(void);
// The X11 window of this process, or 0.
uint32_t hemodiff_linux_window(void);

// Ask the desktop if its look is dark, and look for changes.
bool hemodiff_linux_dark(void);
void hemodiff_linux_watch_look(void);
