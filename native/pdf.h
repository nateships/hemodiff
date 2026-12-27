// The pages of PDF files as pictures. macOS or Poppler draws them.
#pragma once
#include <stdbool.h>
#include <stdint.h>

// Open a file at the place 0 or 1. The result is its number of pages, or 0 if
// the system cannot show it. An empty file closes the place.
uint64_t hemodiff_pdf_open(uint32_t place, const uint8_t *bytes, uint64_t len);

// The size of the picture of a page. The first page is 0.
bool hemodiff_pdf_size(uint32_t place, uint64_t page, uint32_t *w, uint32_t *h);

// Draw a page on white, as RGBA. `cap` is `w * h * 4`.
bool hemodiff_pdf_draw(uint32_t place, uint64_t page, uint32_t w, uint32_t h, uint8_t *out, uint64_t cap);
