// See shell.h. The window has no menu bar on Linux, so the menus of macOS are a
// list in the window (src/choose.blood) or keys (src/keys.blood).
#include "desktop_linux.h"
#include <stdlib.h>
#include <string.h>

#if HEMO_DESKTOP
#include <dlfcn.h>
#include <fcntl.h>
#include <fontconfig/fontconfig.h>
#include <pthread.h>
#include <spawn.h>
#include <stdio.h>
#include <sys/wait.h>
#include <unistd.h>

HEMO_LIB("fontconfig");

typedef struct Event {
    struct Event *next;
    uint32_t kind;
    float x;
    size_t len;
    char data[];
} Event;

static pthread_mutex_t g_lock = PTHREAD_MUTEX_INITIALIZER;
static Event *g_first, *g_last;
static Event *g_taken;  // the event that the window reads now
static int g_pipe[2] = {-1, -1};

void hemodiff_linux_post(uint32_t kind, float x, const void *data, size_t len) {
    Event *event = calloc(1, sizeof *event + len);
    if (event == NULL) return;
    event->kind = kind;
    event->x = x;
    event->len = len;
    if (len > 0) memcpy(event->data, data, len);
    pthread_mutex_lock(&g_lock);
    if (kind == HEMO_DRAG && g_last != NULL && g_last->kind == HEMO_DRAG) {
        // Only the last place of a drag is important.
        g_last->x = x;
        free(event);
    } else {
        if (g_last != NULL) g_last->next = event;
        else g_first = event;
        g_last = event;
    }
    pthread_mutex_unlock(&g_lock);
    // The byte wakes the window loop. A full pipe already has a byte that does.
    ssize_t n = write(g_pipe[1], "", 1);
    (void)n;
}

static bool is_set(const char *name) {
    const char *value = getenv(name);
    return value != NULL && value[0] != 0;
}

// The toolkit draws with Vulkan. The window is often a separate process that
// cannot report a problem, so look for a driver before.
static bool has_vulkan(void) {
    // The start of VkInstanceCreateInfo. The other fields are 0.
    struct { uint32_t type; const void *next[7]; } info = {.type = 1};
    void *vulkan = dlopen("libvulkan.so.1", RTLD_NOW | RTLD_LOCAL);
    if (vulkan == NULL) return false;
    int32_t (*create)(const void *, const void *, void **) = (int32_t (*)(const void *, const void *, void **))dlsym(vulkan, "vkCreateInstance");
    int32_t (*devices)(void *, uint32_t *, void *) = (int32_t (*)(void *, uint32_t *, void *))dlsym(vulkan, "vkEnumeratePhysicalDevices");
    void (*destroy)(void *, const void *) = (void (*)(void *, const void *))dlsym(vulkan, "vkDestroyInstance");
    void *instance = NULL;
    uint32_t count = 0;
    if (create == NULL || devices == NULL || destroy == NULL || create(&info, NULL, &instance) != 0) return false;
    bool good = devices(instance, &count, NULL) == 0 && count > 0;
    destroy(instance, NULL);
    return good;
}

uint32_t hemodiff_shell_window(void) {
    if (!is_set("WAYLAND_DISPLAY") && !is_set("DISPLAY")) return 2;
    if (!has_vulkan()) return 3;
    // Under Wayland, the toolkit draws no title bar and takes no dropped files,
    // and some desktops (such as GNOME) draw no title bar either. An X11 window
    // has both, so use Wayland only if there is no X11.
    if (is_set("WAYLAND_DISPLAY") && is_set("DISPLAY")) {
        // The editor that hemodiff opens gets the variable back.
        setenv("HEMODIFF_WAYLAND", getenv("WAYLAND_DISPLAY"), 1);
        unsetenv("WAYLAND_DISPLAY");
    }
    return 1;
}

int32_t hemodiff_shell_prepare(void) { return pipe2(g_pipe, O_NONBLOCK | O_CLOEXEC) == 0 ? g_pipe[0] : -1; }

void hemodiff_shell_install(void) {
    if (g_pipe[1] < 0) return;
    hemodiff_linux_drops();
    hemodiff_linux_watch_look();
}

uint32_t hemodiff_shell_next(float *x, uint64_t *len) {
    char bytes[64];
    while (g_pipe[0] >= 0 && read(g_pipe[0], bytes, sizeof bytes) > 0) {}
    pthread_mutex_lock(&g_lock);
    Event *event = g_first;
    if (event != NULL) {
        g_first = event->next;
        if (g_first == NULL) g_last = NULL;
    }
    pthread_mutex_unlock(&g_lock);
    free(g_taken);
    g_taken = event;
    *x = event == NULL ? 0 : event->x;
    *len = event == NULL ? 0 : event->len;
    return event == NULL ? 0 : event->kind;
}

uint64_t hemodiff_shell_paths(uint8_t *out, uint64_t cap) {
    if (g_taken == NULL || g_taken->len > cap) return 0;
    memcpy(out, g_taken->data, g_taken->len);
    return g_taken->len;
}

bool hemodiff_shell_dark(void) { return hemodiff_linux_dark(); }

static int hex(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
}

size_t hemodiff_linux_paths(const char *text, size_t len, char *out) {
    size_t used = 0;
    for (size_t at = 0; at < len;) {
        size_t end = at;
        while (end < len && text[end] != '\n' && text[end] != '\r' && text[end] != 0) end++;
        const char *line = text + at;
        size_t n = end - at;
        at = end + 1;
        if (n < 8 || strncmp(line, "file://", 7) != 0) continue;
        // The name of a computer can be before the path.
        const char *path = memchr(line + 7, '/', n - 7);
        if (path == NULL) continue;
        size_t host = (size_t)(path - (line + 7));
        char own[256] = "";
        gethostname(own, sizeof own - 1);
        if (host > 0 && !(host == 9 && strncmp(line + 7, "localhost", 9) == 0) && !(host == strlen(own) && strncmp(line + 7, own, host) == 0)) continue;
        size_t start = used == 0 ? 0 : used + 1;
        size_t to = start;
        bool good = true;
        for (const char *c = path; c < line + n; c++) {
            if (*c != '%') { out[to++] = *c; continue; }
            int high = c + 2 < line + n ? hex(c[1]) : -1;
            int low = c + 2 < line + n ? hex(c[2]) : -1;
            if (high < 0 || low < 0 || high + low == 0) { good = false; break; }
            out[to++] = (char)(high * 16 + low);
            c += 2;
        }
        if (!good) continue;
        if (used > 0) out[used] = 0;
        used = to;
    }
    return used;
}

// The names of a list, with a NUL between two.
typedef struct {
    char *data;
    size_t len;
} Names;

static void add_name(Names *names, const char *name) {
    size_t n = strlen(name);
    char *data = realloc(names->data, names->len + n + 1);
    if (data == NULL) return;
    memcpy(data + names->len, name, n + 1);
    names->data = data;
    names->len += n + 1;
}

static int by_name(const void *a, const void *b) { return strcasecmp(*(char *const *)a, *(char *const *)b); }

void hemodiff_shell_fonts(const uint8_t *name, uint64_t len) {
    (void)name;
    (void)len;
    FcPattern *pattern = FcPatternCreate();
    FcPatternAddInteger(pattern, FC_SPACING, FC_MONO);
    FcPatternAddBool(pattern, FC_SCALABLE, FcTrue);
    // A font of emojis is not a font for text.
    FcPatternAddBool(pattern, FC_COLOR, FcFalse);
    FcObjectSet *what = FcObjectSetBuild(FC_FAMILY, (char *)NULL);
    FcFontSet *fonts = FcFontList(NULL, pattern, what);
    int count = fonts == NULL ? 0 : fonts->nfont;
    char **families = calloc((size_t)count + 1, sizeof *families);
    int n = 0;
    for (int i = 0; families != NULL && i < count; i++) {
        FcChar8 *family = NULL;
        if (FcPatternGetString(fonts->fonts[i], FC_FAMILY, 0, &family) == FcResultMatch) families[n++] = (char *)family;
    }
    Names names = {0};
    if (n > 0) qsort(families, (size_t)n, sizeof *families, by_name);
    for (int i = 0; i < n; i++) {
        if (i == 0 || strcmp(families[i], families[i - 1]) != 0) add_name(&names, families[i]);
    }
    hemodiff_linux_post(HEMO_CHOICES, 0, names.data, names.len);
    free(names.data);
    free(families);
    if (fonts != NULL) FcFontSetDestroy(fonts);
    FcObjectSetDestroy(what);
    FcPatternDestroy(pattern);
}

void hemodiff_shell_languages(const uint8_t *names, uint64_t len, uint32_t used) {
    (void)used;
    char *list = malloc(len + 1);
    if (list == NULL) return;
    for (uint64_t i = 0; i < len; i++) list[i] = names[i] == '\n' ? 0 : (char)names[i];
    hemodiff_linux_post(HEMO_CHOICES, 2, list, len);
    free(list);
}

// How an editor gets the number of the line.
typedef enum { GOTO, COLON, PLUS, SHORT, LONG } LineStyle;
typedef struct {
    const char *name;
    const char *command;
    LineStyle style;
} Editor;

// If a person has more than one, the first one is the automatic selection.
static const Editor EDITORS[] = {
    {"Visual Studio Code", "code", GOTO},
    {"Cursor", "cursor", GOTO},
    {"Windsurf", "windsurf", GOTO},
    {"VSCodium", "codium", GOTO},
    {"Zed", "zed", COLON},
    {"Zed", "zeditor", COLON},
    {"Sublime Text", "subl", COLON},
    {"Kate", "kate", SHORT},
    {"gedit", "gedit", PLUS},
    {"Geany", "geany", SHORT},
    {"gVim", "gvim", PLUS},
    {"IntelliJ IDEA", "idea", LONG},
    {"PyCharm", "pycharm", LONG},
    {"WebStorm", "webstorm", LONG},
    {"GoLand", "goland", LONG},
    {"CLion", "clion", LONG},
    {"RustRover", "rustrover", LONG},
};
enum { EDITOR_COUNT = sizeof EDITORS / sizeof *EDITORS };

static bool installed(const char *command) {
    const char *path = getenv("PATH");
    while (path != NULL && path[0] != 0) {
        size_t n = strcspn(path, ":");
        char file[4096];
        if (n > 0 && snprintf(file, sizeof file, "%.*s/%s", (int)n, path, command) < (int)sizeof file && access(file, X_OK) == 0) return true;
        path += n + (path[n] == ':');
    }
    return false;
}

void hemodiff_shell_editors(const uint8_t *name, uint64_t len) {
    (void)name;
    (void)len;
    Names names = {0};
    const char *last = "";
    for (int i = 0; i < EDITOR_COUNT; i++) {
        if (strcmp(EDITORS[i].name, last) == 0 || !installed(EDITORS[i].command)) continue;
        add_name(&names, last = EDITORS[i].name);
    }
    hemodiff_linux_post(HEMO_CHOICES, 1, names.data, names.len);
    free(names.data);
}

extern char **environ;

// Start a command that this process does not wait for. The shell gives it to
// the system, so it does not stay as a zombie.
static bool start(const char *command, const char *a, const char *b, const char *c) {
    if (strchr(command, '/') == NULL ? !installed(command) : access(command, X_OK) != 0) return false;
    const char *script =
        "[ -z \"$HEMODIFF_WAYLAND\" ] || export WAYLAND_DISPLAY=\"$HEMODIFF_WAYLAND\"\n"
        "unset HEMODIFF_WAYLAND\n"
        "\"$@\" < /dev/null > /dev/null 2>&1 &";
    const char *args[] = {"sh", "-c", script, "hemodiff", command, a, b, c, NULL};
    posix_spawnattr_t attributes;
    if (posix_spawnattr_init(&attributes) != 0) return false;
    posix_spawnattr_setflags(&attributes, POSIX_SPAWN_SETSID);
    pid_t child;
    bool good = posix_spawn(&child, "/bin/sh", NULL, &attributes, (char *const *)args, environ) == 0;
    posix_spawnattr_destroy(&attributes);
    if (!good) return false;
    int status = 0;
    return waitpid(child, &status, 0) == child && status == 0;
}

static bool open_line(const Editor *editor, const char *path, uint64_t line) {
    char number[32], plus[33], joined[4400];
    snprintf(number, sizeof number, "%llu", (unsigned long long)line);
    snprintf(plus, sizeof plus, "+%s", number);
    if (snprintf(joined, sizeof joined, "%s:%s", path, number) >= (int)sizeof joined) return false;
    switch (editor->style) {
        case GOTO: return start(editor->command, "--goto", joined, NULL);
        case COLON: return start(editor->command, joined, NULL, NULL);
        case PLUS: return start(editor->command, plus, path, NULL);
        case SHORT: return start(editor->command, "-l", number, path);
        default: return start(editor->command, "--line", number, path);
    }
}

bool hemodiff_shell_edit(const uint8_t *name, uint64_t name_len, const uint8_t *path, uint64_t path_len, uint64_t line) {
    char editor[4096], file[4096], number[32];
    if (name_len >= sizeof editor || path_len >= sizeof file) return false;
    memcpy(editor, name, name_len);
    editor[name_len] = 0;
    memcpy(file, path, path_len);
    file[path_len] = 0;
    // A path that starts with a hyphen is not an option.
    char full[4096];
    if (file[0] != '/' && realpath(file, full) != NULL) memcpy(file, full, sizeof file);
    if (editor[0] == '/') {
        snprintf(number, sizeof number, "%llu", (unsigned long long)line);
        return start(editor, file, number, NULL);
    }
    for (int i = 0; i < EDITOR_COUNT; i++) {
        if (strcmp(EDITORS[i].name, editor) == 0 && open_line(&EDITORS[i], file, line)) return true;
    }
    for (int i = 0; i < EDITOR_COUNT; i++) {
        if (open_line(&EDITORS[i], file, line)) return true;
    }
    return start("xdg-open", file, NULL, NULL);
}

#else  // no desktop libraries

uint32_t hemodiff_shell_window(void) { return 0; }
int32_t hemodiff_shell_prepare(void) { return -1; }
void hemodiff_shell_install(void) {}
uint32_t hemodiff_shell_next(float *x, uint64_t *len) {
    *x = 0;
    *len = 0;
    return 0;
}
uint64_t hemodiff_shell_paths(uint8_t *out, uint64_t cap) { return (void)out, (void)cap, 0; }
bool hemodiff_shell_dark(void) { return true; }
void hemodiff_shell_fonts(const uint8_t *name, uint64_t len) { (void)name, (void)len; }
void hemodiff_shell_languages(const uint8_t *names, uint64_t len, uint32_t used) { (void)names, (void)len, (void)used; }
void hemodiff_shell_editors(const uint8_t *name, uint64_t len) { (void)name, (void)len; }
bool hemodiff_shell_edit(const uint8_t *name, uint64_t name_len, const uint8_t *path, uint64_t path_len, uint64_t line) {
    return (void)name, (void)name_len, (void)path, (void)path_len, (void)line, false;
}
bool hemodiff_shell_pick(uint32_t kind, const uint8_t *title, uint64_t title_len, const uint8_t *folder, uint64_t folder_len,
                         const uint8_t *name, uint64_t name_len) {
    return (void)kind, (void)title, (void)title_len, (void)folder, (void)folder_len, (void)name, (void)name_len, false;
}
#endif

// These belong to the menu bar of macOS.
void hemodiff_shell_state(bool wrap, bool space, bool collapse, bool invisibles) { (void)wrap, (void)space, (void)collapse, (void)invisibles; }
void hemodiff_shell_about(const uint8_t *version, uint64_t len) { (void)version, (void)len; }
void hemodiff_shell_check(void) {}
void hemodiff_shell_notice(const uint8_t *title, uint64_t title_len, const uint8_t *text, uint64_t text_len,
                           const uint8_t *button, uint64_t button_len, const uint8_t *value, uint64_t value_len) {
    (void)title, (void)title_len, (void)text, (void)text_len, (void)button, (void)button_len, (void)value, (void)value_len;
}
