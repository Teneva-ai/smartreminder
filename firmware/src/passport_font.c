#include <lvgl.h>
#ifdef AGENTREMINDER_PASSPORT
#include <esp32c3/rom/miniz.h>
#else
#include <esp32s3/rom/miniz.h>
#endif

typedef struct {
    uint16_t code, offset, advance;
    uint8_t width, height;
    int8_t x, y;
} Glyph;
#ifdef AGENTREMINDER_PASSPORT
#include "passport_font.inc"
#define PACKED_FONT agentreminder_passport_24
#else
#include "meta_font.inc"
#define PACKED_FONT agentreminder_meta_24
#endif

static bool describe(const lv_font_t *font, lv_font_glyph_dsc_t *out, uint32_t code, uint32_t next) {
    const bool tab = code == '\t';
    if (tab) code = ' ';
    size_t low = 0, high = sizeof(glyphs) / sizeof(*glyphs);
    while (low < high) {
        size_t i = (low + high) / 2;
        const Glyph *glyph = &glyphs[i];
        if (glyph->code < code) low = i + 1;
        else if (glyph->code > code) high = i;
        else {
            out->adv_w = (glyph->advance * (tab ? 2 : 1) + 8) / 16;
            out->box_w = glyph->width;
            out->box_h = glyph->height;
            out->ofs_x = glyph->x;
            out->ofs_y = glyph->y;
            out->format = LV_FONT_GLYPH_FORMAT_A1;
            out->is_placeholder = false;
            out->gid.index = i + 1;
            return true;
        }
    }
    return false;
}

// LVGL draws on the main task only. Keep the ROM inflater off its small stack.
static const void *bitmap(lv_font_glyph_dsc_t *dsc, lv_draw_buf_t *buf) {
    static tinfl_decompressor decoder;
    static uint8_t rows[MAX_BLOCK_BYTES];
    static size_t cached = SIZE_MAX;
    size_t index = dsc->gid.index - 1;
    if (!buf || index >= sizeof(glyphs) / sizeof(*glyphs)) return NULL;
    size_t block = index / GLYPHS_PER_BLOCK;
    if (cached != block) {
        cached = SIZE_MAX;
        size_t src = offsets[block + 1] - offsets[block], dst = sizeof(rows);
        tinfl_init(&decoder);
        if (tinfl_decompress(&decoder, compressed + offsets[block], &src, rows, rows, &dst,
                TINFL_FLAG_PARSE_ZLIB_HEADER | TINFL_FLAG_USING_NON_WRAPPING_OUTPUT_BUF) != TINFL_STATUS_DONE) return NULL;
        cached = block;
    }
    const Glyph *glyph = &glyphs[index];
    const uint8_t *in = rows + glyph->offset;
    uint8_t *out = buf->data;
    for (unsigned y = 0; y < glyph->height; ++y) {
        for (unsigned x = 0; x < glyph->width; ++x)
            out[x] = (in[x / 8] & (0x80 >> (x % 8))) ? 255 : 0;
        in += (glyph->width + 7) / 8;
        out += buf->header.stride;
    }
    return buf;
}

const lv_font_t PACKED_FONT = {
    .get_glyph_dsc = describe, .get_glyph_bitmap = bitmap,
    .line_height = 45, .base_line = 13, .underline_position = -3, .underline_thickness = 1
};
