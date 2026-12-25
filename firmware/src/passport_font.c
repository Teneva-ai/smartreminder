#include <lvgl.h>
#ifdef AGENTREMINDER_PASSPORT
#include <esp32c3/rom/miniz.h>
#else
#include <esp32s3/rom/miniz.h>
#include <esp_heap_caps.h>
#include <string.h>
#endif

typedef struct {
    uint16_t code, offset;
#ifdef AGENTREMINDER_PASSPORT
    // Keep the complete font inside the C3 factory partition. pack_font.py
    // checks every initializer before compilation. No bitmap changes.
    uint32_t advance : 9, width : 5, height : 6;
    int32_t x : 6, y : 6;
#else
    uint16_t advance;
    uint8_t width, height;
    int8_t x, y;
#endif
} Glyph;
#ifdef AGENTREMINDER_PASSPORT
_Static_assert(sizeof(Glyph) == 8, "Passport glyph layout must fit in 8 bytes");
#endif

typedef struct {
    const Glyph *glyphs;
    const uint32_t *offsets;
    const uint8_t *compressed;
    size_t count, per_block;
    lv_font_glyph_format_t format;
    int native_px, px;
} PackedFont;

#ifdef AGENTREMINDER_PASSPORT
#include "passport_font.inc"
#define PACKED_FONT smartreminder_passport_24
#define CACHE_BYTES MAX_BLOCK_BYTES
#else
#include "meta_font.inc"
#include "body_font.inc"
#define PACKED_FONT smartreminder_meta_24
#define CACHE_BYTES (MAX_BLOCK_BYTES > BODY_MAX_BLOCK_BYTES ? MAX_BLOCK_BYTES : BODY_MAX_BLOCK_BYTES)
static const PackedFont body = {
    body_glyphs, body_offsets, body_compressed, sizeof(body_glyphs) / sizeof(*body_glyphs),
    BODY_GLYPHS_PER_BLOCK, LV_FONT_GLYPH_FORMAT_A2, 35, 35
};

// A strip redraw may ask for the same CJK glyphs hundreds of times.
// Keep the expanded A8 pixels in external RAM only. LVGL owns the draw
// buffer, so cache rows without the destination's alignment padding.
enum { SLOT_COUNT = 128, SLOT_BYTES = 1632 };
static const Glyph *keys[SLOT_COUNT];
static uint8_t sizes[SLOT_COUNT];
static uint8_t *pixels;
static unsigned nextSlot;
static bool triedCache;

static bool readGlyph(const Glyph *glyph, const lv_font_glyph_dsc_t *dsc, lv_draw_buf_t *buf) {
    if (!triedCache) {
        triedCache = true;
        pixels = heap_caps_malloc(SLOT_COUNT * SLOT_BYTES, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
    }
    if (!pixels) return false;
    const PackedFont *font = dsc->resolved_font->dsc;
    for (unsigned i = 0; i < SLOT_COUNT; ++i) {
        if (keys[i] != glyph || sizes[i] != font->px) continue;
        for (unsigned y = 0; y < dsc->box_h; ++y)
            memcpy(buf->data + y * buf->header.stride, pixels + i * SLOT_BYTES + y * dsc->box_w, dsc->box_w);
        return true;
    }
    return false;
}

static void rememberGlyph(const Glyph *glyph, const lv_font_glyph_dsc_t *dsc, const lv_draw_buf_t *buf) {
    if (!pixels || dsc->box_w * dsc->box_h > SLOT_BYTES) return;
    for (unsigned y = 0; y < dsc->box_h; ++y)
        memcpy(pixels + nextSlot * SLOT_BYTES + y * dsc->box_w, buf->data + y * buf->header.stride, dsc->box_w);
    const PackedFont *font = dsc->resolved_font->dsc;
    keys[nextSlot] = glyph;
    sizes[nextSlot] = font->px;
    nextSlot = (nextSlot + 1) % SLOT_COUNT;
}
#endif

static const PackedFont small = {
    glyphs, offsets, compressed, sizeof(glyphs) / sizeof(*glyphs),
    GLYPHS_PER_BLOCK, LV_FONT_GLYPH_FORMAT_A1, 24, 24
};

// Each LVGL font instance owns its size. Original and resized glyphs can
// appear together (e.g. a timestamp next to the heading).
static int scaled(const PackedFont *data, int value) {
    int half = data->native_px / 2;
    return (value * data->px + (value < 0 ? -half : half)) / data->native_px;
}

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
            if (data->px != data->native_px) {
                out->adv_w = (scaled(data, glyph->advance * (tab ? 2 : 1)) + 8) / 16;
                out->box_w = scaled(data, out->box_w);
                out->box_h = scaled(data, out->box_h);
                out->ofs_x = scaled(data, glyph->x);
                out->ofs_y = scaled(data, glyph->y);
            }
            out->format = data->format;
            out->is_placeholder = false;
            out->gid.index = i + 1;
            return true;
        }
    }
    return false;
}

static inline int alpha(const uint8_t *row, int x, int bits) {
    int shift = 8 - bits - ((x * bits) & 7);
    int mask = (1 << bits) - 1;
    return ((row[x * bits / 8] >> shift) & mask) * (bits == 1 ? 255 : 85);
}

// Bilinear filtering directly from packed rows avoids dropping thin strokes
// on Passport and requires no extra full-glyph buffer. Coordinates are Q8.
static void resizeGlyph(const uint8_t *src, const Glyph *g, int bits,
                        const lv_font_glyph_dsc_t *dsc, lv_draw_buf_t *buf) {
    int stride = (g->width * bits + 7) / 8;
    int dx = (g->width * 256 + dsc->box_w / 2) / dsc->box_w;
    int dy = (g->height * 256 + dsc->box_h / 2) / dsc->box_h;
    for (int y = 0; y < dsc->box_h; ++y) {
        int v = y * dy + dy / 2 - 128;
        if (v < 0) v = 0;
        int j = v >> 8, fy = v & 255;
        const uint8_t *a = src + j * stride;
        const uint8_t *b = j + 1 < g->height ? a + stride : a;
        uint8_t *out = buf->data + y * buf->header.stride;
        for (int x = 0; x < dsc->box_w; ++x) {
            int u = x * dx + dx / 2 - 128;
            if (u < 0) u = 0;
            int i = u >> 8, fx = u & 255;
            int k = i + 1 < g->width ? i + 1 : i;
            int top = alpha(a, i, bits) * (256 - fx) + alpha(a, k, bits) * fx;
            int bottom = alpha(b, i, bits) * (256 - fx) + alpha(b, k, bits) * fx;
            out[x] = (top * (256 - fy) + bottom * fy + 32768) >> 16;
        }
    }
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
    if (!glyph->width || !glyph->height || !dsc->box_w || !dsc->box_h) return NULL;
#ifndef AGENTREMINDER_PASSPORT
    if (readGlyph(glyph, dsc, buf)) return buf;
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
    if (data->px != data->native_px) {
        resizeGlyph(in, glyph, data->format == LV_FONT_GLYPH_FORMAT_A2 ? 2 : 1, dsc, buf);
#ifndef AGENTREMINDER_PASSPORT
        rememberGlyph(glyph, dsc, buf);
#endif
        return buf;
    }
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
    rememberGlyph(glyph, dsc, buf);
#endif
    return buf;
}

const lv_font_t PACKED_FONT = {
    .get_glyph_dsc = describe, .get_glyph_bitmap = bitmap, .dsc = &small,
    .line_height = 45, .base_line = 13, .underline_position = -3, .underline_thickness = 1
};

#ifndef AGENTREMINDER_PASSPORT
const lv_font_t smartreminder_cjk_35 = {
    .get_glyph_dsc = describe, .get_glyph_bitmap = bitmap, .dsc = &body,
    .line_height = 67, .base_line = 20, .underline_position = -4, .underline_thickness = 2
};
#endif

// Descriptors have static lifetime, like the LVGL fonts that reference them.
#ifdef AGENTREMINDER_PASSPORT
// Reuse the full CJK font and the same decompressed row buffer for both sizes.
void passport_fonts(lv_font_t *text, lv_font_t *hint, bool large) {
    static PackedFont compact, secondary;
    compact = secondary = small;
    compact.px = 21;
    secondary.px = 18;
    *text = *hint = PACKED_FONT;
    if (!large) text->dsc = &compact;
    text->line_height = large ? 29 : 26;
    text->base_line = large ? 7 : 6;
    hint->dsc = &secondary;
    hint->line_height = 21;
    hint->base_line = 5;
}
#else
// Keep all CJK names at one size, including characters outside the UI font.
void wave_name_font(lv_font_t *font) {
    static PackedFont names;
    names = body;
    names.px = 22;
    *font = smartreminder_cjk_35;
    font->dsc = &names;
    font->line_height = 28;
    font->base_line = 6;
}

void wave_font(lv_font_t *text, bool large) {
    static PackedFont resized;
    resized = body;
    resized.px = large ? 40 : 35;
    *text = smartreminder_cjk_35;
    text->dsc = &resized;
    text->line_height = large ? 51 : 45;
    text->base_line = large ? 11 : 10;
}
#endif
