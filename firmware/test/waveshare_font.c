// Exercise the actual packed callbacks against LVGL's original 1 and 2 bpp fonts.
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <lvgl.h>
#include <src/core/lv_global.h>

LV_FONT_DECLARE(reference_body);
LV_FONT_DECLARE(reference_meta);
LV_FONT_DECLARE(agentreminder_cjk_35);
LV_FONT_DECLARE(agentreminder_meta_24);

// Minimal services needed by LVGL's standalone lv_font_fmt_txt.c decoder.
lv_global_t lv_global;
void *lv_malloc(size_t n) { return malloc(n); }
void lv_free(void *p) { free(p); }
void *lv_utils_bsearch(const void *key, const void *base, size_t n, size_t size,
                       int (*cmp)(const void *, const void *)) {
    return bsearch(key, base, n, size, cmp);
}
uint32_t lv_draw_buf_width_to_stride(uint32_t width, lv_color_format_t format) {
    assert(format == LV_COLOR_FORMAT_A8);
    return (width + 3) & ~3u;
}

static bool compare(const lv_font_t *ref, const lv_font_t *font, uint32_t code) {
    lv_font_glyph_dsc_t a = {.resolved_font = ref}, b = {.resolved_font = font};
    bool found = ref->get_glyph_dsc(ref, &a, code, 0);
    if (found != font->get_glyph_dsc(font, &b, code, 0)) {
        fprintf(stderr, "Coverage mismatch U+%04X, height %d, original %d, new %d\n",
                (unsigned)code, ref->line_height, found, !found);
        abort();
    }
    if (!found) return false;
    assert(a.adv_w == b.adv_w && a.box_w == b.box_w && a.box_h == b.box_h);
    assert(a.ofs_x == b.ofs_x && a.ofs_y == b.ofs_y && a.format == b.format);
    uint8_t expected[40 * 70] = {0}, actual[40 * 70] = {0};
    uint32_t stride = lv_draw_buf_width_to_stride(a.box_w, LV_COLOR_FORMAT_A8);
    assert(stride * a.box_h <= sizeof(actual));
    lv_draw_buf_t x = {.data = expected}, y = {.data = actual};
    x.header.stride = y.header.stride = stride;
    bool visible = ref->get_glyph_bitmap(&a, &x) != NULL;
    assert(visible == (font->get_glyph_bitmap(&b, &y) != NULL));
    if (memcmp(expected, actual, sizeof(actual))) {
        fprintf(stderr, "Pixel mismatch at U+%04X\n", (unsigned)code);
        abort();
    }
    return code != '\t';
}

void wave_name_font(lv_font_t *font);
void wave_font(lv_font_t *text, bool large);

static void check_sizes(void) {
    lv_font_t text, names;
    wave_name_font(&names);
    for (unsigned pass = 0; pass < 3; ++pass) {
        bool large = pass == 1;
        wave_font(&text, large);
        for (const uint32_t *c = U"主机项目轻声龟"; *c; ++c) {
            lv_font_glyph_dsc_t glyph = {.resolved_font = &names};
            assert(names.get_glyph_dsc(&names, &glyph, *c, 0));
            assert(glyph.adv_w == 22 && glyph.box_h <= names.line_height);
            uint8_t data[32 * 28] = {0};
            lv_draw_buf_t buf = {.data = data, .header.stride = 32};
            assert(names.get_glyph_bitmap(&glyph, &buf) == &buf);
        }
        for (const uint32_t *c = U"进入详情可回复中键作答翻页上下右切换确认语音选项自行撰写"; *c; ++c) {
            lv_font_glyph_dsc_t glyph = {.resolved_font = &text};
            assert(text.get_glyph_dsc(&text, &glyph, *c, 0));
            assert(glyph.adv_w == (large ? 40 : 35));
            assert(glyph.box_w <= 40 && glyph.box_h <= text.line_height);
            uint8_t data[40 * 52] = {0};
            lv_draw_buf_t buf = {.data = data, .header.stride = 40};
            assert(text.get_glyph_bitmap(&glyph, &buf) == &buf);
            unsigned ink = 0;
            for (unsigned i = 0; i < sizeof(data); ++i) {
                if (i / 40 >= glyph.box_h || i % 40 >= glyph.box_w) assert(!data[i]);
                ink += data[i];
            }
            assert(ink);
            compare(&reference_meta, &agentreminder_meta_24, *c);
            compare(&reference_body, &agentreminder_cjk_35, *c);
        }
    }
}

int main(void) {
    check_sizes();
    unsigned body = 0, meta = 0;
    // Alternate fonts to exercise the shared cache, including block zero.
    for (uint32_t code = 0; code <= 0xffff; ++code) {
        body += compare(&reference_body, &agentreminder_cjk_35, code);
        meta += compare(&reference_meta, &agentreminder_meta_24, code);
        // Repeat recent glyphs with the two fonts interleaved.
        if (code >= 4) {
            compare(&reference_body, &agentreminder_cjk_35, code - 4);
            compare(&reference_meta, &agentreminder_meta_24, code - 4);
        }
    }
    printf("%u body and %u metadata code points matched LVGL metrics and pixels\n", body, meta);
    assert(body == 21703 + 10 && meta == 4233);
}
