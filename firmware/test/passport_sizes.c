// Exercise the Passport font callbacks on the host, using zlib for the C3 ROM inflater.
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include <stdint.h>
#include "../src/passport_font.c"

static unsigned measure(const lv_font_t *font, const uint32_t *text) {
    unsigned width = 0;
    for (; *text; ++text) {
        lv_font_glyph_dsc_t d = {.resolved_font = font};
        assert(font->get_glyph_dsc(font, &d, *text, 0));
        width += d.adv_w;
        if (*text == ' ') continue;
        assert(d.box_w && d.box_h && d.box_w <= 32 && d.box_h <= font->line_height);
        uint8_t data[32 * 32];
        memset(data, 0, sizeof(data));
        lv_draw_buf_t buf = {.data = data, .header.stride = 32};
        assert(font->get_glyph_bitmap(&d, &buf) == &buf);
        unsigned ink = 0;
        for (unsigned i = 0; i < sizeof(data); ++i) {
            if (i / 32 >= d.box_h || i % 32 >= d.box_w) assert(data[i] == 0);
            ink += data[i];
        }
        assert(ink);
    }
    return width;
}

int main(void) {
    assert(sizeof(Glyph) == 8);
    lv_font_t text, hint;
    for (int i = 0; i < 3; ++i) {
        const bool large = i != 1;
        passport_fonts(&text, &hint, large);
        assert(measure(&text, U"通知详情") == 4 * (large ? 24 : 21));
        assert(measure(&hint, U"主机项目轻声") == 6 * 18);
        assert(measure(&PACKED_FONT, U"滚动速度慢") + 14 <= 178);
        assert(measure(&PACKED_FONT, U"滚动速度快") + 14 <= 178);
        assert(measure(&PACKED_FONT, U"Vol: Quiet") <= 130);
        assert(measure(&hint, U"网络状态服务在线") + 14 <= 178);
        assert(measure(&hint, U"网络状态仅连网络") + 14 <= 178);
        assert(measure(&hint, U"同步网络验证中") + 14 <= 178);
        assert(measure(&hint, U"同步网络未保存") + 14 <= 178);
        assert(measure(&hint, U"网络状态认证失败") + 14 <= 178);
        assert(measure(&hint, U"同步网络查看电脑") + 14 <= 178);
        assert(measure(&PACKED_FONT, U"重试") == 48);
        assert(measure(&PACKED_FONT, U"下一条") == 72);
        assert(measure(&PACKED_FONT, U"确认") == 48);
        assert(measure(&text, U"自行撰写回复") <= 166);
        assert(measure(&PACKED_FONT, U"翻页返回详情") == 144);
        assert(measure(&hint, U"选项 17/17") + 8 + measure(&hint, U"待办 10") <= 178);
        assert(measure(&hint, U"Pick 17/17") + 8 + 62 <= 178);
        assert(measure(&hint, U"中键进详情作答") <= 178);
        assert(measure(&hint, U"右键切换 中键确认") <= 178);
        assert(measure(&hint, U"下键切换 中键确认") <= 178);
        assert(measure(&hint, U"中键进入语音") <= 178);
        assert(measure(&hint, U"Middle for options") <= 178);
        assert(measure(&hint, U"Middle for voice") <= 178);
        assert(measure(&hint, U"Right to change") <= 178);
        assert(measure(&hint, U"Bottom to change") <= 178);
        assert(measure(&PACKED_FONT, U"下一页") == 72);
        // Portrait leaves 178 px, including two 5 px insets and a 4 px gap.
        assert(measure(&PACKED_FONT, U"语言中文") <= 164);
        assert(measure(&hint, U"Reply in details") <= 162);
        assert(measure(&hint, U"Hold right to scroll") <= 178);
        assert(measure(&hint, U"Hold bottom: scroll") <= 178);
        assert(measure(&hint, U"Release sends · 30 s") <= 178);
        assert(measure(&hint, U"Hold bottom to talk") <= 178);
        assert(measure(&hint, U"Bottom to record") <= 178);
        assert(measure(&hint, U"Recent: 10  New: 10") <= 178);
        assert(measure(&PACKED_FONT, U"自动熄屏60 秒") <= 164);
        assert(measure(&PACKED_FONT, U"显示详情关闭") <= 164);
        assert(measure(&hint, U"设备设置") <= 178);
        assert(measure(&PACKED_FONT, U"按下键开始录音") <= 178);
        assert(measure(&PACKED_FONT, U"按右键开始录音") <= 304);
        assert(hint.line_height + 5 * (29 + 2) <= 178);
        assert(measure(&hint, U"未读 · 电脑离线") <= 162);
        assert(measure(&hint, U"最近 10 条  未读 10") <= 178);
        assert(measure(&hint, U"进入详情可回复") <= 162);
        assert(measure(&hint, U"已读 · 远程回复") <= 162);
        assert(measure(&hint, U"松开发送 · 30 秒") <= 162);
        assert(measure(&PACKED_FONT, U"按住下键说话") <= 178);
        assert(measure(&hint, U"录音中断，已取消") <= 162);
        assert(measure(&hint, U"跨电脑回复未开启") <= 162);
        assert(measure(&hint, U"已发到原会话") <= 178);
        assert(measure(&hint, U"Sent to original chat") <= 178);
        assert(measure(&hint, U"会话忙，请稍后") <= 162);
        assert(measure(&hint, U"长按右键滚动") == 108);
    }
    puts("Passport 24/21/24 body text, fixed key labels and 18 px hints passed");
}
