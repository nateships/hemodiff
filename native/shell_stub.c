// The window is only for macOS. Other systems have no events.
#include "shell.h"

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
