// See pdf.h. Poppler draws the pages. It is not on each computer, so the program
// loads it when it is necessary. Each function runs on the main thread.
#include "desktop_linux.h"
#include "pdf.h"

#if HEMO_DESKTOP
#include <dlfcn.h>
#include <string.h>

// The parts of GLib, Poppler and Cairo that this file uses.
static struct {
    void *(*bytes_new)(const void *, size_t);
    void (*bytes_unref)(void *);
    void (*object_unref)(void *);
    void *(*open)(void *, const char *, void **);
    int (*count)(void *);
    void *(*page)(void *, int);
    void (*size)(void *, double *, double *);
    void (*render)(void *, void *);
    void *(*surface)(unsigned char *, int, int, int, int);
    void *(*create)(void *);
    void (*scale)(void *, double, double);
    void (*finish)(void *);
    void (*destroy)(void *);
    void (*surface_destroy)(void *);
    int (*status)(void *);
} f;

static bool load(void) {
    static int state;  // 1 if the libraries are there, and -1 if not
    if (state != 0) return state > 0;
    state = -1;
    // Poppler brings the two others.
    void *lib = dlopen("libpoppler-glib.so.8", RTLD_LAZY | RTLD_LOCAL);
    if (lib == NULL) return false;
    const struct { const char *name; void *to; } parts[] = {
        {"g_bytes_new", &f.bytes_new}, {"g_bytes_unref", &f.bytes_unref}, {"g_object_unref", &f.object_unref},
        {"poppler_document_new_from_bytes", &f.open}, {"poppler_document_get_n_pages", &f.count}, {"poppler_document_get_page", &f.page},
        {"poppler_page_get_size", &f.size}, {"poppler_page_render", &f.render},
        {"cairo_image_surface_create_for_data", &f.surface}, {"cairo_create", &f.create}, {"cairo_scale", &f.scale},
        {"cairo_surface_flush", &f.finish}, {"cairo_destroy", &f.destroy}, {"cairo_surface_destroy", &f.surface_destroy}, {"cairo_status", &f.status},
    };
    for (size_t i = 0; i < sizeof parts / sizeof *parts; i++) {
        void *symbol = dlsym(lib, parts[i].name);
        if (symbol == NULL) return false;
        memcpy(parts[i].to, &symbol, sizeof symbol);
    }
    state = 1;
    return true;
}

static void *g_files[2];

uint64_t hemodiff_pdf_open(uint32_t place, const uint8_t *bytes, uint64_t len) {
    if (place > 1 || !load()) return 0;
    if (g_files[place] != NULL) f.object_unref(g_files[place]);
    g_files[place] = NULL;
    if (len == 0) return 0;
    void *data = f.bytes_new(bytes, len);
    g_files[place] = f.open(data, NULL, NULL);
    f.bytes_unref(data);
    int count = g_files[place] == NULL ? 0 : f.count(g_files[place]);
    return count > 0 ? (uint64_t)count : 0;
}

static void *page_at(uint32_t place, uint64_t page) {
    return place < 2 && g_files[place] != NULL && page < INT32_MAX ? f.page(g_files[place], (int)page) : NULL;
}

bool hemodiff_pdf_size(uint32_t place, uint64_t page, uint32_t *w, uint32_t *h) {
    void *p = page_at(place, page);
    if (p == NULL) return false;
    double width = 0, height = 0;
    f.size(p, &width, &height);
    f.object_unref(p);
    if (!(width >= 1 && height >= 1)) return false;
    // Two pixels for one point, but not more than 4000 for one side.
    double most = width > height ? width : height;
    double k = most * 2 > 4000 ? 4000 / most : 2;
    *w = (uint32_t)(width * k + 0.5);
    *h = (uint32_t)(height * k + 0.5);
    if (*w == 0) *w = 1;
    if (*h == 0) *h = 1;
    return true;
}

bool hemodiff_pdf_draw(uint32_t place, uint64_t page, uint32_t w, uint32_t h, uint8_t *out, uint64_t cap) {
    if (w == 0 || h == 0 || w > 4000 || h > 4000 || cap != (uint64_t)w * h * 4) return false;
    void *p = page_at(place, page);
    if (p == NULL) return false;
    double width = 1, height = 1;
    f.size(p, &width, &height);
    memset(out, 255, cap);
    void *surface = f.surface(out, 1 /* CAIRO_FORMAT_RGB24 */, (int)w, (int)h, (int)w * 4);
    void *c = f.create(surface);
    f.scale(c, w / width, h / height);
    f.render(p, c);
    bool good = f.status(c) == 0;
    f.destroy(c);
    f.finish(surface);
    f.surface_destroy(surface);
    f.object_unref(p);
    // Cairo has blue first, and its fourth byte has no meaning in this format.
    for (uint64_t i = 0; i < cap; i += 4) {
        uint8_t blue = out[i];
        out[i] = out[i + 2];
        out[i + 2] = blue;
        out[i + 3] = 255;
    }
    return good;
}

#else  // no desktop libraries

uint64_t hemodiff_pdf_open(uint32_t place, const uint8_t *bytes, uint64_t len) { return (void)place, (void)bytes, (void)len, 0; }
bool hemodiff_pdf_size(uint32_t place, uint64_t page, uint32_t *w, uint32_t *h) { return (void)place, (void)page, *w = 0, *h = 0, false; }
bool hemodiff_pdf_draw(uint32_t place, uint64_t page, uint32_t w, uint32_t h, uint8_t *out, uint64_t cap) {
    return (void)place, (void)page, (void)w, (void)h, (void)out, (void)cap, false;
}
#endif
