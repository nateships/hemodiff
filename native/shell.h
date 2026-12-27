// What hemodiff takes from the system and the toolkit does not have: the menus,
// files that the user drops on the window, and files from Finder.
#pragma once
#include <stdbool.h>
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
    HEMO_SETTINGS = 9,   // hemodiff > Settings
    HEMO_BIGGER = 10,    // View > Bigger
    HEMO_SMALLER = 11,   // View > Smaller
    HEMO_NORMAL = 12,    // View > Actual Size
    HEMO_WRAP = 13,      // View > Wrap Lines. `x` is 1 to turn it on
    HEMO_SPACE = 14,     // View > Ignore White Space. `x` is 1 to turn it on
    HEMO_FIND = 15,      // the Compare menu, in its order
    HEMO_FIND_NEXT = 16,
    HEMO_FIND_PREVIOUS = 17,
    HEMO_NEXT = 18,
    HEMO_PREVIOUS = 19,
    HEMO_COPY_RIGHT = 20,
    HEMO_COPY_LEFT = 21,
    HEMO_LOOK = 22,      // macOS has a new look. `x` is 1 if it is dark
    HEMO_FONT = 23,      // the user selected a font. Its name is in the paths
    HEMO_PINCH = 24,     // two fingers on the trackpad. `x` is the change of the size
    HEMO_LINE = 25,      // Compare > Go to Line
    HEMO_LANGUAGE = 26,  // the user selected a language. `x` is its place in the list
    HEMO_MEANING = 27,   // View > Compare by Meaning
    HEMO_COLLAPSE = 28,  // View > Collapse Unchanged Lines. `x` is 1 to turn it on
    HEMO_SWAP = 29,      // Compare > Swap Sides
    HEMO_INVISIBLES = 30,  // View > Show Invisibles. `x` is 1 to turn it on
    HEMO_PATCH = 31,     // Compare > Copy Change as Patch
    HEMO_PATCH_ALL = 32, // Compare > Copy All Changes as Patch
    HEMO_EDIT = 33,      // File > Open in Editor
    HEMO_EDITOR = 34,    // the user selected an editor. Its name is in the paths
    HEMO_ABOUT = 35,     // hemodiff > About hemodiff
    HEMO_CHECK = 36,     // hemodiff > Check for Updates
    HEMO_ANSWER = 37,    // the answer to the check. `x` is the HTTP status, and the paths have the newest release
    HEMO_PICKED = 38,    // the file dialog of Linux closed. The paths are empty if the user cancelled it. `x` is 1 if there is no dialog
    HEMO_CHOICES = 39,   // Linux shows this list in the window: the fonts (`x` is 0), the editors (1) or the languages (2)
};

// Returns 0 if this build has no window, 1 if it can open one, 2 if there is no
// display, or 3 if there is no Vulkan driver. Call this one time, before everything else.
uint32_t hemodiff_shell_window(void);

// Get ready for the files that Finder gives to the app. Call this one time,
// before the first window. The result is a file descriptor that is readable
// after an event, or -1.
int32_t hemodiff_shell_prepare(void);

// Install the menus and the drop target. Call this one time, when the window is
// open.
void hemodiff_shell_install(void);

// Take the next event. Returns 0 if there is none. `x` is the place in the
// width of the window, from 0 to 1. `len` is the size of the paths.
uint32_t hemodiff_shell_next(float *x, uint64_t *len);

// Copy the paths of the last event. A NUL is between two paths.
uint64_t hemodiff_shell_paths(uint8_t *out, uint64_t cap);

// Returns true if macOS uses its dark look.
bool hemodiff_shell_dark(void);

// Show a file dialog of the desktop: 0 selects files, 1 selects folders and 2
// selects the place of a new file. The answer is a HEMO_PICKED event. Returns
// false if the system has a dialog that waits (macOS), or none.
bool hemodiff_shell_pick(uint32_t kind, const uint8_t *title, uint64_t title_len, const uint8_t *folder, uint64_t folder_len,
                         const uint8_t *name, uint64_t name_len);

// Show in the View menu which options are on.
void hemodiff_shell_state(bool wrap, bool space, bool collapse, bool invisibles);

// Show a menu of the fixed-width fonts at the pointer. `name` is the font that
// is in use, or nothing for the font of the system.
void hemodiff_shell_fonts(const uint8_t *name, uint64_t len);

// Show a menu of languages at the pointer. A line feed is between two names.
// `used` is the place of the language that is in use.
void hemodiff_shell_languages(const uint8_t *names, uint64_t len, uint32_t used);

// Open a file at a line in an editor. `name` is an editor of the menu, or the
// path of a command that gets the file and the line. With no name, the system
// selects the editor. Returns false if nothing can open the file.
bool hemodiff_shell_edit(const uint8_t *name, uint64_t name_len, const uint8_t *path, uint64_t path_len, uint64_t line);

// Show a menu of the installed editors at the pointer. `name` is the editor
// that is in use, or nothing for the automatic selection.
void hemodiff_shell_editors(const uint8_t *name, uint64_t len);

// Show the About panel with this version.
void hemodiff_shell_about(const uint8_t *version, uint64_t len);

// Ask GitHub for the newest release. The answer is a HEMO_ANSWER event.
void hemodiff_shell_check(void);

// Show a message above the window. If there is a `value`, `button` opens it as
// an address or copies it as a command.
void hemodiff_shell_notice(const uint8_t *title, uint64_t title_len, const uint8_t *text, uint64_t text_len,
                           const uint8_t *button, uint64_t button_len, const uint8_t *value, uint64_t value_len);

#ifdef __OBJC__
// Add the answer to the check. `status` is 0 without an answer.
void hemodiff_shell_answer(uint32_t status, NSData *tag);
// Add an event with a text in its paths.
void hemodiff_shell_post(uint32_t kind, NSData *data);
#endif
