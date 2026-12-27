// Only macOS draws the pages of PDF files.
#include "pdf.h"

uint64_t hemodiff_pdf_open(uint32_t place, const uint8_t *bytes, uint64_t len) {
    (void)place;
    (void)bytes;
    (void)len;
    return 0;
}

bool hemodiff_pdf_size(uint32_t place, uint64_t page, uint32_t *w, uint32_t *h) {
    (void)place;
    (void)page;
    *w = 0;
    *h = 0;
    return false;
}

bool hemodiff_pdf_draw(uint32_t place, uint64_t page, uint32_t w, uint32_t h, uint8_t *out, uint64_t cap) {
    (void)place;
    (void)page;
    (void)w;
    (void)h;
    (void)out;
    (void)cap;
    return false;
}
