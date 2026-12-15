#include <lvgl.h>
#ifdef AGENTREMINDER_PASSPORT
#include <esp32c3/rom/miniz.h>
#else
#include <esp32s3/rom/miniz.h>
#include <esp_heap_caps.h>
#include <string.h>
#endif

typedef struct {
    uint16_t code, offset, advance;
    uint8_t width, height;
    int8_t x, y;
} Glyph;

typedef struct {
    const Glyph *glyphs;
    const uint32_t *offsets;
    const uint8_t *compressed;
    size_t count, per_block;
    lv_font_glyph_format_t format;
} PackedFont;

#ifdef AGENTREMINDER_PASSPORT
#include "passport_font.inc"
#define PACKED_FONT agentreminder_passport_24
#define CACHE_BYTES MAX_BLOCK_BYTES
#else
#include "meta_font.inc"
#include "body_font.inc"
#define PACKED_FONT agentreminder_meta_24
#define CACHE_BYTES (MAX_BLOCK_BYTES > BODY_MAX_BLOCK_BYTES ? MAX_BLOCK_BYTES : BODY_MAX_BLOCK_BYTES)
static const PackedFont body = {
    body_glyphs, body_offsets, body_compressed, sizeof(body_glyphs) / sizeof(*body_glyphs),
    BODY_GLYPHS_PER_BLOCK, LV_FONT_GLYPH_FORMAT_A2
};

// A strip redraw may ask for the same CJK glyphs hundreds of times.
// Keep the expanded A8 pixels in external RAM only. LVGL owns the draw
// buffer, so cache rows without the destination's alignment padding.
enum { SLOT_COUNT = 128, SLOT_BYTES = 1632 };
static const Glyph *keys[SLOT_COUNT];
static uint8_t *pixels;
static unsigned nextSlot;
static bool triedCache;

static bool readGlyph(const Glyph *glyph, lv_draw_buf_t *buf) {
    if (!triedCache) {
        triedCache = true;
        pixels = heap_caps_malloc(SLOT_COUNT * SLOT_BYTES, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
    }
    if (!pixels) return false;
    for (unsigned i = 0; i < SLOT_COUNT; ++i) {
        if (keys[i] != glyph) continue;
        for (unsigned y = 0; y < glyph->height; ++y)
            memcpy(buf->data + y * buf->header.stride, pixels + i * SLOT_BYTES + y * glyph->width, glyph->width);
        return true;
    }
    return false;
}

static void rememberGlyph(const Glyph *glyph, const lv_draw_buf_t *buf) {
    if (!pixels || glyph->width * glyph->height > SLOT_BYTES) return;
    for (unsigned y = 0; y < glyph->height; ++y)
        memcpy(pixels + nextSlot * SLOT_BYTES + y * glyph->width, buf->data + y * buf->header.stride, glyph->width);
    keys[nextSlot] = glyph;
    nextSlot = (nextSlot + 1) % SLOT_COUNT;
}
#endif

static const PackedFont small = {
    glyphs, offsets, compressed, sizeof(glyphs) / sizeof(*glyphs),
    GLYPHS_PER_BLOCK, LV_FONT_GLYPH_FORMAT_A1
};

static bool describe(const lv_font_t *font, lv_font_glyph_dsc_t *out, uint32_t code, uint32_t next) {
    const PackedFont *data = font->dsc;
    const bool tab = code == '\t';
    if (tab) code = ' ';
    size_t low = 0, high = data->count;
    while (low < high) {
        size_t i = (low + high) / 2;
        const Glyph *glyph = &data->glyphs[i];
        if (glyph->code < code) low = i + 1;
        else if (glyph->code > code) high = i;
        else {
            out->adv_w = (glyph->advance * (tab ? 2 : 1) + 8) / 16;
            out->box_w = glyph->width * (tab ? 2 : 1);
            out->box_h = glyph->height;
            out->ofs_x = glyph->x;
            out->ofs_y = glyph->y;
            out->format = data->format;
            out->is_placeholder = false;
            out->gid.index = i + 1;
            return true;
        }
    }
    return false;
}

// LVGL draws on the main task only. Both fonts share one ROM inflater and
// row buffer. Key the cache by the compressed address, not the block number.
static const void *bitmap(lv_font_glyph_dsc_t *dsc, lv_draw_buf_t *buf) {
    static tinfl_decompressor decoder;
    static uint8_t rows[CACHE_BYTES];
    static const uint8_t *cached;
    const PackedFont *data = dsc->resolved_font->dsc;
    size_t index = dsc->gid.index - 1;
    if (!buf || index >= data->count) return NULL;
    const Glyph *glyph = &data->glyphs[index];
    if (!glyph->width || !glyph->height) return NULL;
#ifndef AGENTREMINDER_PASSPORT
    if (readGlyph(glyph, buf)) return buf;
#endif
    size_t block = index / data->per_block;
    const uint8_t *start = data->compressed + data->offsets[block];
    if (cached != start) {
        cached = NULL;
        size_t src = data->offsets[block + 1] - data->offsets[block], dst = sizeof(rows);
        tinfl_init(&decoder);
        if (tinfl_decompress(&decoder, start, &src, rows, rows, &dst,
                TINFL_FLAG_PARSE_ZLIB_HEADER | TINFL_FLAG_USING_NON_WRAPPING_OUTPUT_BUF) != TINFL_STATUS_DONE) return NULL;
        cached = start;
    }
    const uint8_t *in = rows + glyph->offset;
    uint8_t *out = buf->data;
    for (unsigned y = 0; y < glyph->height; ++y) {
        if (data->format == LV_FONT_GLYPH_FORMAT_A2) {
            for (unsigned x = 0; x < glyph->width; ++x)
                out[x] = ((in[x / 4] >> (6 - 2 * (x % 4))) & 3) * 85;
            in += (glyph->width + 3) / 4;
        } else {
            for (unsigned x = 0; x < glyph->width; ++x)
                out[x] = (in[x / 8] & (0x80 >> (x % 8))) ? 255 : 0;
            in += (glyph->width + 7) / 8;
        }
        out += buf->header.stride;
    }
#ifndef AGENTREMINDER_PASSPORT
    rememberGlyph(glyph, buf);
#endif
    return buf;
}

const lv_font_t PACKED_FONT = {
    .get_glyph_dsc = describe, .get_glyph_bitmap = bitmap, .dsc = &small,
    .line_height = 45, .base_line = 13, .underline_position = -3, .underline_thickness = 1
};

#ifndef AGENTREMINDER_PASSPORT
const lv_font_t agentreminder_cjk_35 = {
    .get_glyph_dsc = describe, .get_glyph_bitmap = bitmap, .dsc = &body,
    .line_height = 67, .base_line = 20, .underline_position = -4, .underline_thickness = 2
};
#endif
