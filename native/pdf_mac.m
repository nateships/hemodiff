// See pdf.h. Each function runs on the main thread.
#import <CoreGraphics/CoreGraphics.h>
#import <Foundation/Foundation.h>
#include "pdf.h"

// Two pixels for one point, but not more than this for one side.
static const CGFloat kScale = 2, kMost = 4000;

static CGPDFDocumentRef g_files[2];

uint64_t hemodiff_pdf_open(uint32_t place, const uint8_t *bytes, uint64_t len) {
    if (place > 1) return 0;
    CGPDFDocumentRelease(g_files[place]);
    g_files[place] = NULL;
    if (len == 0) return 0;
    CFDataRef data = CFDataCreate(NULL, bytes, (CFIndex)len);
    CGDataProviderRef provider = CGDataProviderCreateWithCFData(data);
    CFRelease(data);
    CGPDFDocumentRef file = CGPDFDocumentCreateWithProvider(provider);
    CGDataProviderRelease(provider);
    if (!file) return 0;
    // A file that only refuses changes opens with an empty password.
    if (!CGPDFDocumentIsUnlocked(file) && !CGPDFDocumentUnlockWithPassword(file, "")) {
        CGPDFDocumentRelease(file);
        return 0;
    }
    g_files[place] = file;
    return CGPDFDocumentGetNumberOfPages(file);
}

static CGPDFPageRef page_at(uint32_t place, uint64_t page) {
    return place < 2 && g_files[place] ? CGPDFDocumentGetPage(g_files[place], page + 1) : NULL;
}

bool hemodiff_pdf_size(uint32_t place, uint64_t page, uint32_t *w, uint32_t *h) {
    CGPDFPageRef p = page_at(place, page);
    if (!p) return false;
    CGRect box = CGPDFPageGetBoxRect(p, kCGPDFCropBox);
    bool side = CGPDFPageGetRotationAngle(p) % 180 != 0;
    CGFloat width = side ? box.size.height : box.size.width;
    CGFloat height = side ? box.size.width : box.size.height;
    if (!(width >= 1 && height >= 1)) return false;
    CGFloat k = MIN(kScale, kMost / MAX(width, height));
    *w = (uint32_t)MAX(round(width * k), 1);
    *h = (uint32_t)MAX(round(height * k), 1);
    return true;
}

bool hemodiff_pdf_draw(uint32_t place, uint64_t page, uint32_t w, uint32_t h, uint8_t *out, uint64_t cap) {
    CGPDFPageRef p = page_at(place, page);
    if (!p || w == 0 || h == 0 || cap != (uint64_t)w * h * 4) return false;
    CGColorSpaceRef colors = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    CGContextRef c = CGBitmapContextCreate(out, w, h, 8, (size_t)w * 4, colors, (CGBitmapInfo)kCGImageAlphaNoneSkipLast);
    CGColorSpaceRelease(colors);
    if (!c) return false;
    CGContextSetRGBFillColor(c, 1, 1, 1, 1);
    CGContextFillRect(c, CGRectMake(0, 0, w, h));
    CGRect box = CGPDFPageGetBoxRect(p, kCGPDFCropBox);
    bool side = CGPDFPageGetRotationAngle(p) % 180 != 0;
    CGFloat width = side ? box.size.height : box.size.width;
    CGFloat height = side ? box.size.width : box.size.height;
    CGContextScaleCTM(c, w / width, h / height);
    CGContextConcatCTM(c, CGPDFPageGetDrawingTransform(p, kCGPDFCropBox, CGRectMake(0, 0, width, height), 0, true));
    CGContextClipToRect(c, box);
    CGContextDrawPDFPage(c, p);
    CGContextRelease(c);
    // The fourth byte of each pixel has no meaning in this format.
    for (uint64_t i = 3; i < cap; i += 4) out[i] = 255;
    return true;
}
