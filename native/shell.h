// What hemodiff takes from macOS and the toolkit does not have: the File menu,
// files that the user drops on the window, and files from Finder.
#pragma once
#include <stdint.h>

// The kinds of an event. The same numbers are in src/native.blood.
enum {
    HEMO_OPEN = 1,       // File > Open
    HEMO_OPEN_GIT = 2,   // File > Open Git Repository
    HEMO_NEW = 3,        // File > New Window
    HEMO_SAVE = 4,       // File > Save
    HEMO_DRAG = 5,       // files are above the window, at `x`
    HEMO_DRAG_END = 6,   // the files left the window
    HEMO_DROP = 7,       // the user dropped files at `x`
    HEMO_FILES = 8,      // Finder gave files to the app
};

// Get ready for the files that Finder gives to the app. Call this one time,
// before the first window. The result is a file descriptor that is readable
// after an event, or -1.
int32_t hemodiff_shell_prepare(void);

// Install the menu and the drop target. Call this one time, when the window is
// open.
void hemodiff_shell_install(void);

// Take the next event. Returns 0 if there is none. `x` is the place in the
// width of the window, from 0 to 1. `len` is the size of the paths.
uint32_t hemodiff_shell_next(float *x, uint64_t *len);

// Copy the paths of the last event. A NUL is between two paths.
uint64_t hemodiff_shell_paths(uint8_t *out, uint64_t cap);
