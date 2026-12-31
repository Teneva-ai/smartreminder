#include "board_tailnet.h"
// LVGL UI: approval card with 拒绝 / 同意 / 回电脑, otherwise a list of recent notifications.
#include "ui_language.h"
#include "ui.h"
#include "wifi_transport.h"
#include "ble_transport.h"
#include "mac_pairing.h"
#include "notification_sound.h"
#include "note_view.h"
#include "voice_controls.h"
#include "passport_menu.h"
#include "passport_history.h"
#include "voice_stream.h"
#ifdef AGENTREMINDER_PASSPORT
#include "board_passport.h"
#else
#include "board_config.h"
#include "wave_input.h"
#endif
#include <Preferences.h>
#include <lvgl.h>
#include <algorithm>
#include <vector>
#include <esp_heap_caps.h>

static BoardDisplay lcd;
static lv_display_t *disp;
#ifdef AGENTREMINDER_PASSPORT
static constexpr bool compactScreen = true;
static constexpr int stripRows = 12;
static constexpr int passportScreenPadding = 8;
static constexpr int passportCueDepth = 38;
static constexpr int passportPortraitCueSpan = 90;
static constexpr int passportLandscapeCueSpan = 80;
#else
static constexpr bool compactScreen = false;
// Leave internal DMA-capable memory available for Wi-Fi plus BLE.
static constexpr int stripRows = 16;
static constexpr int passportScreenPadding = WaveInput::padding;
static constexpr int passportCueDepth = WaveInput::depth;
static constexpr int passportPortraitCueSpan = WaveInput::span;
static constexpr int passportLandscapeCueSpan = WaveInput::span;
static uint8_t *rotatedPixels;
static WaveInput controls;
#endif
static constexpr int passportCueGap = 8;
#ifdef AGENTREMINDER_PASSPORT
static PassportKeys controls;
static PickerInput pickerInput;
#endif
static PassportMenu passportScreen = PassportMenu::home;
static String pendingNoteId;
static PassportSetting selectedSetting = PassportSetting::volume;
static bool settingSaved = true;
static bool showDetails = true;
static uint8_t screenTimeout = 30;
static lv_obj_t *detailHint;
static lv_obj_t *noteBadge;
static CardExposure<String> cardExposure;
static lv_obj_t *inputMeter;
static uint32_t detailHintUntil;
static lv_obj_t *readingArea;
static ReadingScroll readingScroll;
static size_t selectedNote;
static String detailId, displayedDetailId;
static bool inDetail() { return showDetails && !detailId.isEmpty(); }
static std::vector<Item> approvals;   // oldest first
static std::vector<Item> notes;       // newest first
static MacHistory<std::vector<Item>, PairedMacs::limit> macHistory;
static bool atHome() {
  return passportScreen == PassportMenu::home;
}
static std::vector<String> dismissedNotes;
static lv_obj_t *content;
static lv_obj_t *approvalCountLabel;
static lv_obj_t *approvalMiddleCue;
static lv_obj_t *pickerNumber, *pickerLabel, *pickerHint;
static bool middleHighlighted;
static String displayedApprovalId;
static bool dirty = true;
static uint32_t dimAt = 0;

struct Connection {
  uint8_t channel;
  const char *name;
  bool active;
  String host;
};
static Connection connections[] = {{CH_BLE, "BT", false, {}}, {CH_USB, "USB", false, {}}, {CH_WIFI, "Wi-Fi", false, {}}};

#ifdef AGENTREMINDER_PASSPORT
LV_FONT_DECLARE(smartreminder_passport_24);
extern "C" void passport_fonts(lv_font_t *text, lv_font_t *hint, bool large);
static lv_font_t passportHostFont, passportHintFont;
static bool largeFont = true;
#else
extern "C" void wave_name_font(lv_font_t *font);
extern "C" void wave_font(lv_font_t *text, bool large);
static bool largeFont = false;
static lv_font_t passportHintFont;
LV_FONT_DECLARE(smartreminder_meta_24);
#endif
static lv_font_t fontCn, fontMeta, nameFont;
static bool fontReady = false;
bool ui_font_ok() { return fontReady; }
#define FONT (&fontCn)

/* ---------------- display / touch glue ---------------- */

static void flush_cb(lv_display_t *d, const lv_area_t *a, uint8_t *px) {
  lv_area_t area = *a;
#ifndef AGENTREMINDER_PASSPORT
  const auto rotation = lv_display_get_rotation(d);
  if (rotation != LV_DISPLAY_ROTATION_0) {
    const int w = lv_area_get_width(a), h = lv_area_get_height(a);
    lv_draw_sw_rotate(px, rotatedPixels, w, h, w * 2, h * 2, rotation, LV_COLOR_FORMAT_RGB565);
    lv_display_rotate_area(d, &area);
    px = rotatedPixels;
  }
#endif
  lcd.draw(area.x1, area.y1, lv_area_get_width(&area), lv_area_get_height(&area),
           reinterpret_cast<uint16_t *>(px));
#ifdef AGENTREMINDER_PASSPORT
  // A scrolling frame has many strips. A tap can fit between two ui_loop calls.
  const uint32_t now = millis();
  if (pickerHint && pickerInput.due(now)) pickerInput.sample(controls, lcd.readKeyMillivolts(), now);
#endif
  lv_display_flush_ready(d);
}

#ifndef AGENTREMINDER_PASSPORT
static void wake();
static void touch_cb(lv_indev_t *, lv_indev_data_t *data) {
  static bool wakeOnly;
  uint16_t x, y;
  const bool down = lcd.getTouch(&x, &y);
  if (!lcd.touchValid()) controls.cancelTouch();
  if (down) {
    if (!dimAt) wakeOnly = true;
    wake();
    // Consume the entire first contact, including release, after display sleep.
    if (wakeOnly) { data->state = LV_INDEV_STATE_RELEASED; return; }
    if (controls.touch(x, y, millis())) { data->state = LV_INDEV_STATE_RELEASED; return; }
    data->point.x = x; data->point.y = y; data->state = LV_INDEV_STATE_PRESSED;
    readingScroll.manual(millis());
  } else { controls.releaseTouch(millis()); wakeOnly = false; data->state = LV_INDEV_STATE_RELEASED; }
}
#endif

static constexpr uint8_t awakeBrightness = 220;

static void wake() {
  if (!dimAt) lcd.setBrightness(awakeBrightness);
  dimAt = millis() + screenTimeout * 1000UL;
}

static void updateReadingScroll(uint32_t now) {
  if (!readingArea || !readingScroll.due(now)) return;
  const auto step = readingScroll.step(now, lv_obj_get_scroll_y(readingArea),
                                      lv_obj_get_scroll_bottom(readingArea));
  if (step) lv_obj_scroll_by_bounded(readingArea, 0, -step, LV_ANIM_OFF);
}

/* ---------------- helpers ---------------- */

static lv_color_t agentColor(const String &a) {
  if (a == "claude") return lv_color_hex(0xD97757);
  if (a == "codex")  return lv_color_hex(0x10A37F);
  if (a == "dsh")    return lv_color_hex(0x4D6BFE);
  return lv_color_hex(0x888888);
}

static lv_obj_t *label(lv_obj_t *parent, const String &txt, lv_color_t col, bool wrap = true) {
  lv_obj_t *l = lv_label_create(parent);
  lv_obj_set_style_text_font(l, FONT, 0);
  lv_obj_set_style_text_color(l, col, 0);
  lv_label_set_text(l, txt.c_str());
  if (wrap) { lv_obj_set_width(l, lv_pct(100)); lv_label_set_long_mode(l, LV_LABEL_LONG_WRAP); }
  return l;
}

static lv_obj_t *metaLabel(lv_obj_t *parent, const String &text, lv_color_t color) {
  auto *l = label(parent, text, color);
  lv_obj_set_style_text_font(l, &fontMeta, 0);
  return l;
}

static lv_obj_t *horizontalRow(lv_obj_t *parent) {
  lv_obj_t *row = lv_obj_create(parent);
  lv_obj_remove_style_all(row);
  lv_obj_set_size(row, lv_pct(100), LV_SIZE_CONTENT);
  lv_obj_set_flex_flow(row, LV_FLEX_FLOW_ROW);
  lv_obj_set_style_pad_column(row, 8, 0);
  return row;
}

static lv_obj_t *batteryLabel;
static int batteryPercent = -1;
static BatteryPower power = BatteryPower::unknown;
static uint32_t nextBatteryPoll, nextPowerPoll;

int ui_battery_percent() { return batteryPercent; }
const char *ui_battery_power() {
  if (power == BatteryPower::charging) return "charging";
  if (power == BatteryPower::usbHost) return "usb-host";
  return nullptr;
}

static void updateBatteryLabel() {
  if (!batteryLabel) return;
  if (batteryPercent < 0 && power == BatteryPower::unknown && !compactScreen) {
    lv_obj_add_flag(batteryLabel, LV_OBJ_FLAG_HIDDEN);
    return;
  }
  const char *icon = batteryPercent >= 90 ? LV_SYMBOL_BATTERY_FULL :
                     batteryPercent >= 65 ? LV_SYMBOL_BATTERY_3 :
                     batteryPercent >= 40 ? LV_SYMBOL_BATTERY_2 :
                     batteryPercent >= 15 ? LV_SYMBOL_BATTERY_1 : LV_SYMBOL_BATTERY_EMPTY;
  const char *hint = power == BatteryPower::charging ? LV_SYMBOL_CHARGE " " :
                     power == BatteryPower::usbHost ? LV_SYMBOL_USB " " : "";
  if (batteryPercent < 0) lv_label_set_text_fmt(batteryLabel, "%s--%%", hint);
  else lv_label_set_text_fmt(batteryLabel, "%s%s %d%%", hint, icon, batteryPercent);
  const uint32_t color = power == BatteryPower::charging ? 0x64DEAD :
                         batteryPercent >= 0 && batteryPercent <= 15 ? 0xFF936E : 0xD5D5D5;
  lv_obj_set_style_text_color(batteryLabel, lv_color_hex(color), 0);
  lv_obj_remove_flag(batteryLabel, LV_OBJ_FLAG_HIDDEN);
}

static void addBatteryLabel(lv_obj_t *parent) {
  batteryLabel = lv_label_create(parent);
  lv_obj_set_style_text_font(batteryLabel, &lv_font_montserrat_16, 0);
  updateBatteryLabel();
}

static void pollBattery(uint32_t now) {
  if (!dimAt || int32_t(now - nextPowerPoll) < 0) return;
  const int previous = batteryPercent;
  const auto previousPower = power;
  if (int32_t(now - nextBatteryPoll) >= 0) {
    batteryPercent = lcd.batteryPercent();
    // First SOC calculation can take several seconds after a cold boot.
    nextBatteryPoll = now + (batteryPercent >= 0 ? 30000 : now < 6000 ? 1000 : 10000);
  }
  power = compactScreen || batteryPercent >= 0 ? lcd.batteryPower() : BatteryPower::unknown;
  nextPowerPoll = now + 1000;
  if (previous != batteryPercent || previousPower != power) updateBatteryLabel();
}

static lv_obj_t *timedMetadata(lv_obj_t *parent, const String &text, const String &time,
                               lv_color_t color, const char *status = nullptr) {
  if (compactScreen && time.isEmpty() && !status) return metaLabel(parent, text, color);
  auto *row = horizontalRow(parent);
  auto *leading = metaLabel(row, text, color);
  lv_obj_set_width(leading, 0);
  lv_obj_set_flex_grow(leading, 1);
  if (!time.isEmpty()) {
    auto *timestamp = metaLabel(row, time, color);
    lv_obj_set_width(timestamp, LV_SIZE_CONTENT);
    if (compactScreen) lv_obj_set_style_text_font(timestamp, &lv_font_montserrat_16, 0);
  }
  if (status) lv_obj_set_width(metaLabel(row, status, color), LV_SIZE_CONTENT);
  lv_obj_set_flex_align(row, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
  return leading;
}

static void scrollLabel(lv_obj_t *text) {
  // Scale LVGL 9.2's default duration limits too, including the cap for long names.
  const auto rate = readingScroll.multiplier();
  lv_obj_set_style_anim_duration(text, lv_anim_speed_clamped(40 * rate, 300 / rate, 10000 / rate), 0);
  lv_label_set_long_mode(text, LV_LABEL_LONG_SCROLL_CIRCULAR);
}

// Reserve the power indicator's natural width. Only the host text scrolls.
static lv_obj_t *hostWithBattery(lv_obj_t *parent, const String &text, lv_color_t color,
                                 const lv_font_t *font) {
  auto *row = horizontalRow(parent);
  lv_obj_set_flex_align(row, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
  auto *host = label(row, text, color);
  lv_obj_set_style_text_font(host, font, 0);
  lv_obj_set_width(host, 0);
  lv_obj_set_flex_grow(host, 1);
  scrollLabel(host);
  addBatteryLabel(row);
  return row;
}

static void cardMetadata(lv_obj_t *parent, const Item &item) {
  if (item.host.isEmpty()) return;
  auto color = lv_color_hex(0xC5C5C5);
  // Explicit newlines would still add rows in LVGL's circular scroll mode.
  auto singleLine = [](String text) {
    text.replace('\r', ' ');
    text.replace('\n', ' ');
    return text;
  };
  const bool omitPrefix = compactScreen && !ui_landscape();
  hostWithBattery(parent, singleLine(omitPrefix ? item.host : uiText("Mac ", "主机 ") + item.host),
                  color, &nameFont);
  auto *project = label(parent, singleLine(uiText("Project ", "项目 ") + item.project), color);
  lv_obj_set_style_text_font(project, &nameFont, 0);
  scrollLabel(project);
}

static const char *soundText() {
  const auto level = notification_sound_level();
  if (level == SoundLevel::loud) return uiText("Vol: High", "音量：大声");
  if (level == SoundLevel::soft) return uiText("Vol: Low", "音量：小声");
  if (level == SoundLevel::quiet) return uiText("Vol: Quiet", "音量：轻声");
  return uiText("Vol: Off", "音量：静音");
}

static void toggleDetail() {
  if (!showDetails || !approvals.empty() || selectedNote >= notes.size()) return;
  detailId = inDetail() ? String() : notes[selectedNote].id;
  dirty = true;
}

static void toggleSound(uint32_t now);

static void decide(const char *decision, int gpio = -1) {
  if (approvals.empty()) return;
  Item it = approvals.front();
  approvals.erase(approvals.begin());
  if (gpio >= 0) {
    Serial.printf("{\"t\":\"log\",\"msg\":\"approval %s physical GPIO %d -> %s\"}\n",
                  it.id.c_str(), gpio, decision);
  }
  sendDecision(it, decision);
  dirty = true;
}

static lv_obj_t *cardBody() {
  auto *body = lv_obj_create(content);
  lv_obj_remove_style_all(body);
  if (ui_landscape()) {
    const int cueOffset = passportCueDepth + passportCueGap;
    lv_obj_set_width(body, lv_pct(100));
    // The cue strip is positioned outside flex layout, so reserve its height here.
    lv_obj_set_height(body, lcd.height() - 2 * passportScreenPadding - cueOffset);
    lv_obj_set_style_margin_top(body, cueOffset, 0);
  } else {
    lv_obj_set_width(body, lcd.width() - 2 * passportScreenPadding - passportCueDepth - passportCueGap);
    lv_obj_set_flex_grow(body, 1);
  }
  lv_obj_set_flex_flow(body, LV_FLEX_FLOW_COLUMN);
  lv_obj_set_style_pad_row(body, 4, 0);
  lv_obj_remove_flag(body, LV_OBJ_FLAG_SCROLLABLE);
  return body;
}

static void keyCue(PassportKey key, const char *text, uint32_t color, bool enabled = true,
                           unsigned badgeCount = 0) {
  // Offsets along the button edge, measured from the top of the portrait panel.
  int center;
  switch (key) {
    case PassportKey::top: center = 56; break;
    case PassportKey::middle: center = 160; break;
    case PassportKey::bottom: center = 272; break;
    default: return;
  }
#ifndef AGENTREMINDER_PASSPORT
  center = WaveInput::center(key);
#endif
  auto *cue = lv_obj_create(content);
  if (approvalCountLabel && key == PassportKey::middle) approvalMiddleCue = cue;
  lv_obj_remove_style_all(cue);
  lv_obj_add_flag(cue, LV_OBJ_FLAG_IGNORE_LAYOUT);
  lv_obj_remove_flag(cue, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_remove_flag(cue, LV_OBJ_FLAG_SCROLLABLE);
  const bool landscape = ui_landscape();
  const int span = landscape ? passportLandscapeCueSpan : passportPortraitCueSpan;
  const int w = landscape ? span : passportCueDepth;
  const int h = landscape ? passportCueDepth : span;
  const int start = center - passportScreenPadding - span / 2;
  lv_obj_set_size(cue, w, h);
  if (landscape) lv_obj_align(cue, LV_ALIGN_TOP_LEFT, start, 0);
  else lv_obj_align(cue, LV_ALIGN_TOP_RIGHT, 0, start);
  lv_obj_set_style_bg_opa(cue, LV_OPA_COVER, 0);
  lv_obj_set_style_bg_color(cue, lv_color_hex(enabled ? color : 0x212121), 0);
  lv_obj_set_style_radius(cue, 5, 0);
  lv_obj_set_style_border_side(cue, landscape ? LV_BORDER_SIDE_TOP : LV_BORDER_SIDE_RIGHT, 0);
  lv_obj_set_style_border_width(cue, 3, 0);
  lv_obj_set_style_border_color(cue, lv_color_hex(enabled ? 0xD5D5D5 : 0x383838), 0);

  String captionText;
  if (landscape || uiEnglish()) captionText = text;
  else {
    for (const char *glyph = text; *glyph;) {
      const char *next = glyph + 1;
      while ((static_cast<uint8_t>(*next) & 0xC0) == 0x80) ++next;
      if (glyph != text) captionText += '\n';
      captionText.concat(glyph, next - glyph);
      glyph = next;
    }
  }
  auto *caption = metaLabel(cue, captionText, lv_color_hex(enabled ? 0xFFFFFF : 0x919191));
  lv_obj_set_width(caption, landscape && badgeCount ? 48 : w - (landscape ? 4 : 8));
  lv_obj_set_style_text_line_space(caption, 0, 0);
  lv_obj_set_style_text_align(caption, LV_TEXT_ALIGN_CENTER, 0);
  if (uiEnglish()) {
    lv_obj_set_style_text_font(caption, compactScreen ? &lv_font_montserrat_14 : &lv_font_montserrat_16, 0);
    // Rotate the word as a unit on the narrow portrait key strip.
    const int length = span - (badgeCount ? 30 : 6);
    lv_obj_set_width(caption, length);
    if (!landscape) {
      lv_obj_set_style_transform_pivot_x(caption, lv_pct(50), 0);
      lv_obj_set_style_transform_pivot_y(caption, lv_pct(50), 0);
      lv_obj_set_style_transform_rotation(caption, 900, 0);
    }
    const int offset = badgeCount ? -12 : 0;
    lv_obj_align(caption, LV_ALIGN_CENTER, landscape ? offset : 0, landscape ? 0 : offset);
    if (!badgeCount) return;
  } else if (!badgeCount) {
    lv_obj_center(caption);
    return;
  }
  else if (landscape) lv_obj_align(caption, LV_ALIGN_LEFT_MID, compactScreen ? 3 : 30, 0);
  else lv_obj_align(caption, LV_ALIGN_TOP_MID, 0, 4);
  auto *badge = lv_label_create(cue);
  lv_label_set_text_fmt(badge, "%u", badgeCount);
  lv_obj_set_width(badge, 24);
  lv_obj_set_style_text_font(badge, &lv_font_montserrat_16, 0);
  lv_obj_set_style_text_color(badge, lv_color_hex(0xD2E8FF), 0);
  lv_obj_set_style_text_align(badge, LV_TEXT_ALIGN_CENTER, 0);
  if (landscape) lv_obj_align(badge, LV_ALIGN_RIGHT_MID, compactScreen ? -3 : -24, 0);
  else lv_obj_align(badge, LV_ALIGN_BOTTOM_MID, 0, -7);
}

static constexpr uint32_t holdHintColor = 0xA8DAFF;

static void configureFonts() {
#ifdef AGENTREMINDER_PASSPORT
  passport_fonts(&fontCn, &passportHintFont, largeFont);
  fontCn.fallback = &lv_font_montserrat_16;
  passportHintFont.fallback = &lv_font_montserrat_14;
  nameFont = passportHintFont;
#else
  wave_font(&fontCn, largeFont);
  wave_name_font(&nameFont);
  nameFont.fallback = &lv_font_montserrat_16;
  fontCn.fallback = &lv_font_montserrat_28;
  passportHintFont = smartreminder_meta_24;
  passportHintFont.fallback = FONT;
  passportHintFont.line_height = 32;
#endif
}

static lv_obj_t *hintLabel(lv_obj_t *pane, const char *caption) {
  // Keep the shortcut outside the scrolling body in both orientations.
  auto *hint = metaLabel(pane, caption, lv_color_hex(holdHintColor));
  lv_obj_set_style_text_font(hint, &passportHintFont, 0);
  lv_obj_set_style_text_align(hint, LV_TEXT_ALIGN_CENTER, 0);
  lv_obj_set_style_bg_color(hint, lv_color_hex(0x162A3A), 0);
  lv_obj_set_style_bg_opa(hint, LV_OPA_COVER, 0);
  lv_obj_set_style_radius(hint, 5, 0);
  lv_obj_set_style_pad_ver(hint, 2, 0);
  return hint;
}

static bool currentUnread() {
  return selectedNote < notes.size() && notes[selectedNote].unread;
}

static void menuCues(PassportMenu menu, bool canPage = true) {
  for (const auto key : {PassportKey::top, PassportKey::middle, PassportKey::bottom}) {
    const auto control = menuControl(menu, key, notes.size(), showDetails);
    if (!*control.caption || (control.action == MenuAction::page && !canPage)) continue;
    using A = MenuAction;
    const uint32_t color = menu == PassportMenu::choices && control.action != A::handoff ? 0x365578 :
      control.action == A::deny ? 0x873329 :
      control.action == A::allow || control.action == A::confirmChoice ? 0x216343 :
      control.action == A::detail || control.action == A::openOptions ||
      control.action == A::nextChoice || control.action == A::notifications ? 0x365578 : 0x363636;
    if (control.action == A::adjust &&
        ((selectedSetting == PassportSetting::mac && Macs::list().count < 2) ||
         (selectedSetting == PassportSetting::forget && !Macs::paired()))) continue;
    const char *caption = control.action == A::adjust
      ? settingActionText(selectedSetting, selectedSetting == PassportSetting::wifiJoin && wifi_can_retry())
      : control.caption;
    if (!*caption) continue;
    keyCue(key, caption, color, control.action != A::none,
                   control.action == A::notifications ? unreadCount(notes) : 0);
  }
}

static void openScreen(PassportMenu screen) {
  passportScreen = screen;
  detailId = "";
  selectedNote = 0;
  if (screen == PassportMenu::settings) {
    selectedSetting = PassportSetting::volume;
    settingSaved = true;
  }
  displayedDetailId = "";
  dirty = true;
}

static String settingValue(PassportSetting item) {
  switch (item) {
    case PassportSetting::volume: {
      const auto sound = notification_sound_level();
      if (sound == SoundLevel::quiet) return uiText("Quiet", "轻声");
      return sound == SoundLevel::loud ? uiText("High", "大声") : sound == SoundLevel::soft ? uiText("Low", "小声") : uiText("Mute", "静音");
    }
    case PassportSetting::font: return compactScreen ? (largeFont ? "24" : "21") : (largeFont ? "40" : "35");
    case PassportSetting::orientation: return ui_landscape() ? uiText("Wide", "横屏") : uiText("Tall", "竖屏");
    case PassportSetting::details: return showDetails ? uiText("On", "开启") : uiText("Off", "关闭");
    case PassportSetting::scrollSpeed: return readingScroll.fast ? uiText("Fast", "快") : uiText("Slow", "慢");
    case PassportSetting::screenTimeout: return String(unsigned(screenTimeout)) + uiText(" s", " 秒");
    case PassportSetting::language: return uiText("English", "中文");
    case PassportSetting::wifiMode: return wifi_policy() == WifiPolicy::off ? uiText("Off", "关闭") :
      uiText("On", "开启");
    case PassportSetting::wifiSync: return wifiSyncText();
    case PassportSetting::wifiJoin: return wifi_state_text();
    case PassportSetting::bluetooth: return ble_enabled() ? uiText("On", "开启") : uiText("Off", "关闭");
    case PassportSetting::mac:
    case PassportSetting::forget: {
      const auto &macs = Macs::list();
      if (!macs.count) return uiText("Pair first", "先配对");
      return String(item == PassportSetting::mac && !macs.manual ? uiText("Auto ", "自动 ") : "") +
             String(macs.active + 1) + "/" + String(unsigned(macs.count));
    }
    case PassportSetting::count: break;
  }
  return "";
}

// Keep the Wi-Fi association separate from the optional private link.
// The other radio rows retain the local IP address.
static String networkTitle() {
#ifdef SR_MICROLINK
  const char *status = BoardTailnet::status();
  if (status && wifi_ip().length()) return status;
#endif
  return wifi_ip();
}

static void buildSettings() {
  const char *const names[] = {uiText("Volume", "音量"), uiText("Font", "字体"), uiText("Layout", "方向"), uiText("Details", "显示详情"),
    uiText("Scroll speed", "滚动速度"), uiText("Sleep", "自动熄屏"), uiText("Language", "语言"),
    "Wi-Fi", uiText("Wi-Fi sync", "同步网络"), uiText("Status", "网络状态"), uiText("Bluetooth", "蓝牙"),
    uiText("Mac", "电脑"), uiText("Forget Mac", "移除电脑")};
  static_assert(sizeof(names) / sizeof(names[0]) == settingCount, "Missing setting label");
  lv_obj_set_flex_flow(content, LV_FLEX_FLOW_COLUMN);
  auto *pane = cardBody();
  menuCues(PassportMenu::settings);
  const bool wide = ui_landscape();
  lv_obj_set_flex_align(pane, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
  lv_obj_set_style_pad_row(pane, wide ? 2 : 6, 0);
  String title = settingSaved ? uiText("Settings", "设备设置") : uiText("Not saved", "未保存");
  if (settingSaved && selectedSetting >= PassportSetting::mac) {
    const auto &macs = Macs::list();
    if (macs.count) {
      const char *name = macs.entries[macs.active].name;
      title = *name ? String(name) : "Mac " + String(macs.active + 1);
    }
  } else if (settingSaved && selectedSetting >= PassportSetting::wifiMode) {
    const String summary = selectedSetting == PassportSetting::wifiJoin ? networkTitle() : wifi_ip();
    if (summary.length()) title = summary;
    else if (selectedSetting == PassportSetting::wifiMode) title = wifi_state_text();
  }
  auto *header = metaLabel(pane, title, lv_color_hex(settingSaved ? 0xA8DAFF : 0xFFD369));
  lv_obj_set_style_text_font(header, &passportHintFont, 0);
  if (selectedSetting >= PassportSetting::mac) scrollLabel(header);
  lv_obj_set_style_text_align(header, LV_TEXT_ALIGN_CENTER, 0);

  // Keep the original five-row footprint on the smaller panel.
  const unsigned start = settingStart(selectedSetting);
  for (unsigned i = start; i < start + 5; ++i) {
    const auto item = static_cast<PassportSetting>(i);
    const bool selected = item == selectedSetting;
    auto *row = horizontalRow(pane);
    lv_obj_set_height(row, compactScreen ? (wide ? 29 : 40) : 56);
    lv_obj_set_style_pad_hor(row, wide ? 12 : 5, 0);
    lv_obj_set_style_pad_column(row, 4, 0);
    lv_obj_set_style_bg_opa(row, LV_OPA_COVER, 0);
    lv_obj_set_style_bg_color(row, lv_color_hex(selected ? 0x215B8E : 0x191F25), 0);
    lv_obj_set_style_radius(row, 5, 0);
    lv_obj_set_flex_align(row, LV_FLEX_ALIGN_SPACE_BETWEEN, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    auto *name = metaLabel(row, names[i], lv_color_hex(selected ? 0xFFFFFF : 0xC0CAD2));
    auto *value = metaLabel(row, settingValue(item), lv_color_hex(selected ? 0xFFFFFF : 0x79D6AE));
    const bool networkRow = item == PassportSetting::wifiJoin || item == PassportSetting::wifiSync || item >= PassportSetting::mac;
    const lv_font_t *rowFont = uiEnglish() && compactScreen && !wide && networkRow ? &lv_font_montserrat_14 :
      uiEnglish() && compactScreen ? &lv_font_montserrat_16 :
      compactScreen && !wide && networkRow ? &passportHintFont :
      selected || !wide ? &fontMeta : &passportHintFont;
    for (auto *part : {name, value}) {
      lv_obj_set_width(part, LV_SIZE_CONTENT);
      lv_obj_set_style_text_font(part, rowFont, 0);
    }
    if (item == PassportSetting::font && selected)
      lv_obj_set_style_text_font(value, FONT, 0);
  }
}

/* ---------------- screens ---------------- */

static void linkRow(lv_obj_t *body, const String &host) {
  auto *row = horizontalRow(body);
  lv_obj_remove_flag(row, LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_set_flex_align(row, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
  // Keep all three labels in place, even when backup Wi-Fi goes to sleep.
  for (const auto &link : connections) {
    auto *state = metaLabel(row, (link.channel == CH_BLE ? uiText("BT", "蓝牙") : link.name), lv_color_hex(link.active ? 0x64DEAD : 0x919191));
    lv_obj_set_style_text_align(state, LV_TEXT_ALIGN_CENTER, 0);
    if (!compactScreen || ui_landscape()) {
      lv_obj_set_width(state, 0);
      lv_obj_set_flex_grow(state, 1);
      lv_obj_set_style_pad_ver(state, 10, 0);
      lv_obj_set_style_radius(state, 8, 0);
      lv_obj_set_style_bg_opa(state, LV_OPA_COVER, 0);
      lv_obj_set_style_bg_color(state, lv_color_hex(0x242424), 0);
    } else {
      lv_obj_set_width(state, LV_SIZE_CONTENT);
    }
  }
  for (const auto &link : connections) {
    if (!link.active || link.host == host) continue;
    auto *other = metaLabel(body, String((link.channel == CH_BLE ? uiText("BT", "蓝牙") : link.name)) + " · " + link.host, lv_color_hex(0xD5D5D5));
    scrollLabel(other);
  }
}

static void buildWideIdle(lv_obj_t *body, const String &host) {
  lv_obj_set_flex_align(body, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
  lv_obj_set_style_pad_top(body, 8, 0);
  lv_obj_set_style_pad_row(body, 9, 0);
#ifdef AGENTREMINDER_PASSPORT
  auto *title = hostWithBattery(body, host.isEmpty() ? String("AI Passport") : host,
                                lv_color_white(), &passportHostFont);
#else
  auto *title = hostWithBattery(body, host.isEmpty() ? String("Waveshare ESP32-S3") : host,
                                lv_color_white(), FONT);
#endif
  lv_obj_set_style_pad_hor(title, 8, 0);
  linkRow(body, host);
  auto *sound = metaLabel(body, soundText(), lv_color_hex(0xD5D5D5));
  lv_obj_set_style_pad_left(sound, 8, 0);
  lv_obj_set_style_text_align(sound, LV_TEXT_ALIGN_LEFT, 0);
}

static void buildIdle() {
  String host;
  for (const auto &connection : connections) {
    if (connection.active) { host = connection.host; break; }
  }
  lv_obj_set_flex_flow(content, LV_FLEX_FLOW_COLUMN);
  auto *body = cardBody();
  menuCues(PassportMenu::home);
  if (!compactScreen || ui_landscape()) {
    buildWideIdle(body, host);
    if (!compactScreen) lv_obj_set_flex_align(body, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    lv_obj_set_style_pad_row(body, compactScreen ? 6 : 16, 0);
  } else {
    lv_obj_set_flex_align(body, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
    auto *title = hostWithBattery(body, host.isEmpty() ? String("AI Passport") : host, lv_color_white(), &passportHintFont);
    lv_obj_set_style_margin_bottom(title, 12, 0);
    linkRow(body, host);
    auto *sound = metaLabel(body, soundText(), lv_color_hex(0xD5D5D5));
    lv_obj_set_style_margin_top(sound, 8, 0);
    lv_obj_set_style_text_align(sound, LV_TEXT_ALIGN_CENTER, 0);
  }
  const unsigned unread = unreadCount(notes);
  String status = notes.empty() ? String(uiText("No alerts", "暂无通知")) :
    String(uiText("Recent: ", "最近 ")) + String(unsigned(notes.size())) + uiText("  New: ", " 条  未读 ") + String(unread);
  auto *count = metaLabel(body, status, lv_color_hex(unread ? 0xA8DAFF : 0xB5B5B5));
  lv_obj_set_style_text_font(count, &passportHintFont, 0);
  lv_obj_set_style_text_align(count, LV_TEXT_ALIGN_CENTER, 0);
}

static void updateApprovalCount() {
  const bool hasInput = std::any_of(approvals.begin(), approvals.end(), [](const Item &item) { return item.interaction; });
  const unsigned count = static_cast<unsigned>(approvals.size());
#ifdef AGENTREMINDER_PASSPORT
  if (uiEnglish()) lv_obj_set_style_text_font(approvalCountLabel, &lv_font_montserrat_14, 0);
  lv_label_set_text_fmt(approvalCountLabel, hasInput ? uiText("Tasks %u", "待办 %u") : uiText("Req %u", "审批 %u"), count);
#else
  lv_label_set_text_fmt(approvalCountLabel, hasInput ? uiText("Pending: %u", "待处理 %u 项") : uiText("Approvals: %u", "待审批 %u 项"), count);
#endif
}

static bool hasChoices(const Item &item) { return item.leftChoice.length() && item.rightChoice.length(); }

static lv_obj_t *cardScrollArea(lv_obj_t *parent, int rowGap) {
  auto *area = lv_obj_create(parent);
  lv_obj_remove_style_all(area);
  lv_obj_set_width(area, lv_pct(100));
  lv_obj_set_flex_grow(area, 1);
  lv_obj_set_flex_flow(area, LV_FLEX_FLOW_COLUMN);
  lv_obj_set_style_pad_row(area, rowGap, 0);
  lv_obj_add_flag(area, LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_set_scroll_dir(area, LV_DIR_VER);
  readingScroll.start(millis());
  return area;
}

static PassportMenu approvalMenu(const Item &it) {
  if (!it.interaction) return PassportMenu::approval;
  if (!it.options.empty()) return it.selection.screen();
  return hasChoices(it) ? PassportMenu::choices : PassportMenu::question;
}

static void showSelection(const Item &it) {
  const unsigned count = it.options.size(), index = it.selection.index;
  const bool custom = it.selection.custom(count, it.voiceReply);
  lv_label_set_text_fmt(pickerNumber, uiText("Pick %u/%u", "选项 %u/%u"), index + 1, count + unsigned(it.voiceReply));
  lv_label_set_text(pickerLabel, custom ? customAnswerText() : it.options[index].c_str());
  lv_label_set_text(pickerHint, questionHint(ui_landscape(), custom));
  // Every option starts at its first line, even after scrolling a longer one.
  lv_obj_scroll_to_y(readingArea, 0, LV_ANIM_OFF);
  readingScroll.start(millis());
}

static void buildQuestionDetails(lv_obj_t *body, const Item &it) {
  auto *row = horizontalRow(body);
  pickerNumber = metaLabel(row, "", lv_color_hex(0x79D6AE));
  lv_obj_set_style_text_font(pickerNumber, &passportHintFont, 0);
  lv_obj_set_width(pickerNumber, LV_SIZE_CONTENT);
  approvalCountLabel = metaLabel(row, "", lv_color_hex(0xC5C5C5));
  lv_obj_set_style_text_font(approvalCountLabel, &passportHintFont, 0);
  lv_obj_set_width(approvalCountLabel, 0);
  lv_obj_set_flex_grow(approvalCountLabel, 1);
  lv_obj_set_style_text_align(approvalCountLabel, LV_TEXT_ALIGN_RIGHT, 0);
  updateApprovalCount();

  // Keep a one-line reminder of the question above the full, wrapping answer.
  auto *prompt = metaLabel(body, it.reason.length() ? it.reason : it.title, lv_color_hex(0xFFD369));
  lv_obj_set_style_text_font(prompt, &passportHintFont, 0);
  lv_obj_set_height(prompt, passportHintFont.line_height);
  lv_label_set_long_mode(prompt, LV_LABEL_LONG_DOT);
  readingArea = cardScrollArea(body, 0);
  lv_obj_set_style_bg_color(readingArea, lv_color_hex(0x102D26), 0);
  lv_obj_set_style_bg_opa(readingArea, LV_OPA_COVER, 0);
  lv_obj_set_style_radius(readingArea, 6, 0);
  lv_obj_set_style_pad_all(readingArea, compactScreen ? 6 : 10, 0);
  pickerLabel = label(readingArea, "", lv_color_white());
  pickerHint = hintLabel(body, "");
  showSelection(it);
  menuCues(PassportMenu::picker);
}

static void buildApproval() {
  const Item &it = approvals.front();
  Serial.printf("{\"t\":\"log\",\"msg\":\"render approval %s\"}\n", it.id.c_str());
  lv_obj_set_flex_flow(content, LV_FLEX_FLOW_COLUMN);
  auto *body = cardBody();
  const auto menu = approvalMenu(it);
  if (menu == PassportMenu::picker) {
    buildQuestionDetails(body, it);
    return;
  }
  approvalCountLabel = timedMetadata(body, "", it.receivedTime, lv_color_hex(0xC5C5C5));
  updateApprovalCount();
  auto *summary = cardScrollArea(body, compactScreen ? 6 : 16);
  readingArea = summary;
  label(summary, it.reason.length() ? it.reason : it.title, lv_color_hex(0xFFD369));
  if (menu == PassportMenu::questionPreview) {
    if (it.conversation.length()) metaLabel(summary, it.conversation, lv_color_hex(0xD2D2D2));
    cardMetadata(summary, it);
    pickerHint = hintLabel(body, uiText("Middle for options", "中键进详情作答"));
    lv_obj_update_layout(summary);
    menuCues(menu, lv_obj_get_scroll_bottom(summary) > 0);
    return;
  }
  if (it.interaction && hasChoices(it)) {
    const String first = "1. " + it.leftChoice;
    const String second = "2. " + it.rightChoice;
    for (const auto &choice : {first, second}) {
      if (it.reason.indexOf("\n" + choice) < 0) label(summary, choice, lv_color_hex(0xFFD369));
    }
  }
  if (it.conversation.length()) label(summary, it.conversation, lv_color_white());
  cardMetadata(body, it);

  menuCues(menu);
  lv_obj_update_layout(summary);
  if (lv_obj_get_scroll_bottom(summary) > 0)
    hintLabel(body, scrollHold(ui_landscape()).caption);
}

static ReplyMode replyMode = ReplyMode::idle;
static String replyId, replyText;
static uint8_t replyLink;
static unsigned replySeq;
static uint32_t replyUntil, reviewSince;
static bool streamActive, talkReleased, partPending, finalSent;
static uint32_t partDeadline;
static lv_obj_t *voiceClock, *voiceHeading;
static unsigned shownSeconds;

// Never look up a question by the underlying notification selection.
static const Item *replyTarget() {
  if (!approvals.empty()) {
    const auto &item = approvals.front();
    return !item.options.empty() && item.selection.custom(item.options.size(), item.voiceReply) &&
      item.id == replyId ? &item : nullptr;
  }
  return inDetail() && selectedNote < notes.size() && notes[selectedNote].id == detailId
    ? &notes[selectedNote] : nullptr;
}

static bool talkControl() {
  const Item *target = replyTarget();
  return streamActive || (replyMode == ReplyMode::prepare && target && target->voiceStream);
}

static bool canReply() {
  const Item *target = replyTarget();
  return target && target->voiceReply;
}

static void setReply(ReplyMode mode, String text = "", uint32_t duration = 20000) {
  if (streamActive && mode != ReplyMode::recording && mode != ReplyMode::uploading) {
    voiceTransport(replyLink, false, !finalSent);
    streamActive = false;
    controls.reset();
  }
  if (!approvals.empty()) displayedApprovalId = "";
  replyMode = mode;
  if (mode == ReplyMode::result || mode == ReplyMode::review) wake();
  if (mode == ReplyMode::review) reviewSince = millis();
  // Diagnostics contain no audio, card contents or identifiers.
  Serial.printf("{\"t\":\"log\",\"msg\":\"reply state %u, bytes %u\"}\n", unsigned(mode), voiceLength());
  replyText = text;
  replyUntil = millis() + duration;
  if (mode == ReplyMode::idle || mode == ReplyMode::result || mode == ReplyMode::prepare) voiceDiscard();
  displayedDetailId = "";
  dirty = true;
}

static void beginReply() {
  if (!canReply() || !dimAt) return;
  if (replyMode != ReplyMode::prepare && replyMode != ReplyMode::review) return;
  if (replyMode == ReplyMode::review) voiceDiscard();
  const auto &target = *replyTarget();
  replyId = target.id;
  replyLink = target.channels;
  const bool stream = target.voiceStream;
  if (!voiceStart(stream)) { setReply(ReplyMode::result, uiText("Mic unavailable", "录音不可用"), 3000); return; }
  if (stream) {
    streamActive = true;
    talkReleased = partPending = finalSent = false;
    replySeq = 0;
    voiceTransport(replyLink, true);
  }
  setReply(ReplyMode::recording, uiText("Recording", "录音中"), stream ? 40000 : 7000);
}

static void uploadPart() {
  const unsigned offset = replySeq * speechChunk;
  if (offset >= voiceLength()) { setReply(ReplyMode::result, uiText("Send failed", "发送失败"), 3000); return; }
  const unsigned size = std::min(speechChunk, voiceLength() - offset);
  const bool final = offset + size == voiceLength();
  replyUntil = millis() + (final ? 80000 : 10000);
  finalSent = final;
  sendVoice(replyLink, replyId, replySeq, voiceBlock(offset), size, final);
}

static const char *voiceMessage(const String &status) {
  if (status == "slow") return uiText("Too slow. Canceled", "传输慢，已取消");
  if (status == "busy") return uiText("Chat busy. Retry later", "会话忙，请稍后");
  if (status == "changed") return uiText("Chat changed", "会话有更新");
  if (status == "missing") return uiText("Chat not found", "找不到原会话");
  if (status == "expired") return uiText("Reply expired", "回复授权已失效");
  if (status == "disabled") return uiText("Voice replies off", "语音回复未开启");
  if (status == "peer-disabled") return uiText("Remote replies off", "跨电脑回复未开启");
  if (status == "peer-unavailable") return uiText("Remote Mac disabled", "原电脑未启用");
  if (status == "offline") return uiText("Remote Mac offline", "原电脑未连接");
  if (status == "denied") return uiText("Access denied", "原电脑未授权");
  if (status == "unavailable") return uiText("Check Mac", "请检查电脑");
  if (status == "unsupported") return uiText("No audio support", "模型不支持语音");
  if (status == "unknown") return uiText("Check on Mac", "请在电脑核对");
  if (status == "silent") return uiText("No voice heard", "未听到声音");
  if (status == "sent") return uiText("Sent to original chat", "已发到原会话");
  return uiText("Send failed", "发送失败");
}

void ui_voice_result(uint8_t ch, const String &id, unsigned seq, const String &status) {
  if (replyId != id || replyLink != ch || seq != replySeq) return;
  if (streamActive) {
    if (!partPending) return;
    partPending = false;
    if (status == "next" && !finalSent) { ++replySeq; return; }
  } else {
    if (replyMode != ReplyMode::uploading) return;
    if (status == "next" && !finalSent) { ++replySeq; uploadPart(); return; }
  }
  const auto mode = voiceReceiptMode(finalSent, status == "sent");
  if (mode == ReplyMode::idle) {
    if (approvals.empty() && canReply() && !notes[selectedNote].voiceSessions) notes[selectedNote].voiceReply = false;
    wake();
    // Release the audio transport now. Render the receipt on the original detail
    // page without a second screen transition or a second key reset on expiry.
    setReply(mode, voiceMessage(status), 3000);
  } else {
    const bool unexpected = status == "next" || status == "sent";
    setReply(mode, voiceMessage(unexpected ? String("unknown") : status), 5000);
  }
}

static void confirmReply(bool send) {
  if (replyMode == ReplyMode::result) { setReply(ReplyMode::idle); return; }
  if (replyMode != ReplyMode::review || !canReply() || detailId != replyId) return;
  if (!send) { setReply(ReplyMode::idle); return; }
  setReply(ReplyMode::uploading, uiText("Sending", "发送中"));
  replySeq = 0;
  uploadPart();
}

static void pollSpeech(uint32_t now) {
  const bool ready = voiceReady();
  const unsigned produced = voiceProduced();
  if (inputMeter) lv_bar_set_value(inputMeter, voiceLevel(), LV_ANIM_OFF);
  if (voiceClock && shownSeconds != produced / speechBytesPerSecond) {
    shownSeconds = produced / speechBytesPerSecond;
    if (voiceHeading && shownSeconds == speechSeconds) lv_label_set_text(voiceHeading, uiText("Limit reached", "已录满"));
    const String text = String(shownSeconds) + uiText(" / 30 s", " / 30 秒");
    lv_label_set_text(voiceClock, text.c_str());
  }
  if (voiceOverflow()) { setReply(ReplyMode::result, uiText("Audio interrupted", "录音中断，已取消"), 4000); return; }
  if (partPending && int32_t(now - partDeadline) >= 0) {
    setReply(ReplyMode::result, finalSent ? voiceMessage("unknown") : voiceMessage("slow"), 4000);
    return;
  }
  if (!talkReleased && int32_t(now - replyUntil) >= 0) {
    setReply(ReplyMode::result, uiText("Timed out", "超时已取消"), 3500);
    return;
  }
  if (talkReleased && !ready && int32_t(now - replyUntil) >= 0) {
    setReply(ReplyMode::result, uiText("Audio interrupted", "录音中断，已取消"), 4000);
    return;
  }
  if (ready && talkReleased && replyMode == ReplyMode::recording) {
    if (produced < 1600 || !voiceHasSignal()) {
      setReply(ReplyMode::prepare, produced < 1600 ? uiText("Hold longer", "按住时间太短") : uiText("No voice heard", "未听到声音"));
      return;
    }
    setReply(ReplyMode::uploading, uiText("Sending", "发送中"));
  }
  if (partPending || finalSent) return;
  const unsigned offset = replySeq * speechChunk;
  if (produced <= offset) return;
  const unsigned available = produced - offset;
  // Keep the last block private to the board until the matching debounced release.
  if (available <= speechChunk && replyMode != ReplyMode::uploading) return;
  const unsigned size = std::min(speechChunk, available);
  finalSent = size == available;
  partPending = true;
  partDeadline = now + (finalSent ? 80000 : 8000);
  sendVoice(replyLink, replyId, replySeq, voiceBlock(offset), size, finalSent);
  voiceConsumed(offset + size);
}

static void pollReply(uint32_t now) {
  if (replyMode == ReplyMode::idle) {
    if (voiceReady()) voiceDiscard();
    return;
  }
  const Item *target = replyTarget();
  if (!target || target->id != replyId || (!target->voiceReply && replyMode != ReplyMode::result)) {
    setReply(ReplyMode::idle);
    return;
  }
  if (streamActive) { pollSpeech(now); return; }
  if (replyMode == ReplyMode::recording) {
    if (inputMeter) lv_bar_set_value(inputMeter, voiceLevel(), LV_ANIM_OFF);
    if (int32_t(now - replyUntil) >= 0) voiceStop();
    if (voiceReady()) {
      if (voiceLength() < 2400) setReply(ReplyMode::result, uiText("Retry recording", "录音失败或太短"), 3000);
      else if (!voiceHasSignal()) setReply(ReplyMode::prepare, uiText("No voice heard", "未听到声音"));
      else setReply(ReplyMode::review, String(uiText("Audio ", "录音 ")) + String(voiceLength() / 8000.0, 1) + uiText(" s", " 秒"));
    }
  } else if (int32_t(now - replyUntil) >= 0) {
    if (replyMode == ReplyMode::uploading) setReply(ReplyMode::result, uiText("Check on Mac", "请在电脑核对"), 3500);
    else setReply(ReplyMode::idle);
  }
}


static void voiceCues() {
  for (const auto key : {PassportKey::top, PassportKey::middle, PassportKey::bottom}) {
    auto cue = voiceControl(replyMode, key, canReply());
    if (talkControl() && replyMode == ReplyMode::recording) {
      if (key != PassportKey::bottom) continue;
      cue.caption = uiText("Release", "松手");
    }
    if (talkControl() && cue.action == VoiceAction::record) cue.caption = uiText("Hold", "按住");
    if (cue.action == VoiceAction::none) continue;
    const uint32_t color = cue.action == VoiceAction::send ? 0x216343 :
      cue.action == VoiceAction::stop ? 0x993C36 :
      cue.action == VoiceAction::record || cue.action == VoiceAction::enter ? 0x225781 : 0x454545;
    keyCue(key, cue.caption, color, cue.action != VoiceAction::explain);
  }
}

static void voiceTarget(lv_obj_t *pane, const Item &note) {
  const String host = (note.voiceRemote ? String(uiText("Remote ", "远程 ")) : String(uiText("Mac ", "电脑 "))) + note.host;
  hostWithBattery(pane, host, lv_color_white(), &passportHintFont);
  auto *line = metaLabel(pane, note.conversation, lv_color_white());
  lv_obj_set_style_text_font(line, &passportHintFont, 0);
  scrollLabel(line);
}

static void buildReply(const Item &note) {
  const bool review = replyMode == ReplyMode::review;
  auto *pane = cardBody();
  voiceCues();
  if (replyMode == ReplyMode::prepare) {
    auto instructionLabel = [pane](const char *text) {
      auto *line = metaLabel(pane, text, lv_color_white());
      if (compactScreen && uiEnglish() && !ui_landscape()) lv_obj_set_style_text_font(line, &passportHintFont, 0);
    };
    label(pane, replyText.length() ? replyText : String(uiText("Voice reply", "语音回复")), lv_color_hex(0xFFD369));
    if (note.voiceStream) {
      instructionLabel(ui_landscape() ? uiText("Hold right to talk", "按住右键说话") : uiText("Hold bottom to talk", "按住下键说话"));
      auto *hint = metaLabel(pane, uiText("Release sends · 30 s", "松开发送 · 30 秒"), lv_color_hex(0xA8DAFF));
      lv_obj_set_style_text_font(hint, &passportHintFont, 0);
      voiceTarget(pane, note);
      return;
    }
    const char *instruction = ui_landscape()
      ? (replyText.length() ? uiText("Right to retry", "按右键重录") : uiText("Right to record", "按右键开始录音"))
      : (replyText.length() ? uiText("Bottom to retry", "按下键重录") : uiText("Bottom to record", "按下键开始录音"));
    instructionLabel(instruction);
    metaLabel(pane, uiText("Up to 6 s", "最长 6 秒"), lv_color_hex(0xB5B5B5));
    voiceTarget(pane, note);
    return;
  }
  if (replyMode == ReplyMode::recording) {
    voiceHeading = label(pane, uiText("Recording", "录音中"), lv_color_hex(0xFF8274));
    if (streamActive) {
      voiceClock = metaLabel(pane, "", lv_color_white());
      shownSeconds = 31;
    } else metaLabel(pane, uiText("Speak now", "请说话"), lv_color_white());
    inputMeter = lv_bar_create(pane);
    lv_obj_set_size(inputMeter, lv_pct(100), 14);
    lv_bar_set_range(inputMeter, 0, 9);
    lv_obj_set_style_bg_color(inputMeter, lv_color_hex(0x383838), LV_PART_MAIN);
    lv_obj_set_style_bg_opa(inputMeter, LV_OPA_COVER, LV_PART_MAIN);
    lv_obj_set_style_bg_color(inputMeter, lv_color_hex(0x79D6AE), LV_PART_INDICATOR);
    if (streamActive) metaLabel(pane, uiText("Release to send", "松开发送"), lv_color_hex(0xA8DAFF));
    else metaLabel(pane, ui_landscape() ? uiText("Right to stop", "按右键停止") : uiText("Bottom to stop", "按下键停止"), lv_color_white());
    return;
  }
  auto *message = label(pane, replyText, lv_color_hex(0xFFD369));
  if (replyMode == ReplyMode::result && !ui_landscape()) lv_obj_set_style_text_font(message, &passportHintFont, 0);
  if (review) metaLabel(pane, uiText("Send to this chat?", "追加到原会话？"), lv_color_white());
  voiceTarget(pane, note);
}

static void buildDetail(const Item &note) {
  if (replyMode != ReplyMode::idle) return buildReply(note);
  auto *pane = cardBody();
  voiceCues();
  Serial.printf("{\"t\":\"log\",\"msg\":\"detail reply %u\"}\n", unsigned(canReply()));
  timedMetadata(pane, !note.voiceReply ? uiText("Read only", "只读") : uiText("Details", "详情"), note.receivedTime, lv_color_hex(0xB5B5B5));
  readingArea = cardScrollArea(pane, compactScreen ? 6 : 12);
  // A read-only input preview and its detail must not start with the same handoff banner.
  if (!note.interaction || !note.reason.length()) label(readingArea, note.title, lv_color_hex(0xFFD369));
  if (note.detail.length() && note.detail != note.title) label(readingArea, note.detail, lv_color_white());
  if (note.reason.length() && note.reason != note.detail && note.reason != note.title)
    label(readingArea, note.reason, lv_color_hex(note.interaction ? 0xFFD369 : 0xFFFFFF));
  if (note.conversation.length()) label(readingArea, note.conversation, lv_color_hex(0xD2D2D2));
  metaLabel(readingArea, note.agent, lv_color_hex(0xB5B5B5));
  cardMetadata(readingArea, note);
  detailHint = hintLabel(pane, "");
  lv_obj_add_flag(detailHint, LV_OBJ_FLAG_HIDDEN);
}

// Updating only the status keeps key presses and the scroll position intact.
static void updateNoteBadge(const Item &note) {
  String state = note.unread ? uiText("New", "未读") : uiText("Read", "已读");
  if (showDetails) {
    if (note.voiceReply && !note.voiceOffline) {
      state += compactScreen && !ui_landscape() ? "\n" : " · ";
      state += note.voiceRemote ? uiText("Remote reply", "远程回复") : uiText("Reply in details", "进入详情可回复");
    } else if (note.voiceOffline || note.voiceReason == "offline") state += uiText(" · Offline", " · 电脑离线");
    else state += uiText(" · Read only", " · 只读");
  }
  lv_label_set_text(noteBadge, state.c_str());
  lv_obj_set_style_text_color(noteBadge, lv_color_hex(showDetails && note.voiceReply ? 0x79D6AE :
                              note.unread ? 0xA8DAFF : 0xB5B5B5), 0);
}

static void buildNotes() {
  lv_obj_set_flex_flow(content, LV_FLEX_FLOW_COLUMN);
  selectedNote = std::min(selectedNote, notes.size() - 1);
  const Item &note = notes[selectedNote];
  if (inDetail()) return buildDetail(note);
  Serial.printf("{\"t\":\"log\",\"msg\":\"summary reply %u\"}\n", unsigned(showDetails && note.voiceReply));
  char page[24];
  snprintf(page, sizeof(page), compactScreen ? "%u/%u" : "%u / %u",
           unsigned(selectedNote + 1), unsigned(notes.size()));
  auto *pane = cardBody();
  const char *status = compactScreen && ui_landscape() ? soundText() : nullptr;
  menuCues(PassportMenu::cards);
  timedMetadata(pane, page, note.receivedTime, lv_color_hex(0xB5B5B5), status);
  readingArea = cardScrollArea(pane, 4);
  auto *card = lv_obj_create(readingArea);
  lv_obj_set_size(card, lv_pct(100), LV_SIZE_CONTENT);
  lv_obj_set_style_bg_color(card, lv_color_hex(0x1E1E1E), 0);
  lv_obj_set_style_border_side(card, LV_BORDER_SIDE_LEFT, 0);
  lv_obj_set_style_border_color(card, agentColor(note.agent), 0);
  lv_obj_set_style_border_width(card, 4, 0);
  lv_obj_set_style_pad_all(card, 6, 0);
  lv_obj_set_flex_flow(card, LV_FLEX_FLOW_COLUMN);
  lv_obj_set_style_pad_row(card, 4, 0);
  noteBadge = metaLabel(card, "", lv_color_white());
  lv_obj_set_style_text_font(noteBadge, &passportHintFont, 0);
  lv_label_set_long_mode(noteBadge, LV_LABEL_LONG_WRAP);
  updateNoteBadge(note);
  label(card, note.title, lv_color_white());
  if (note.interaction && note.reason.length()) label(card, note.reason, lv_color_white());
  if (note.conversation.length()) label(card, note.conversation, lv_color_hex(0xD2D2D2));
  if (note.interaction && !showDetails) metaLabel(card, uiText("Continue on Mac", "请在电脑上继续"), lv_color_hex(0xC5C5C5));
  // Reserve both name rows outside the variable-height notification text.
  cardMetadata(pane, note);
}

static void rebuild(bool force = false) {
  // Keep the reader and its scroll position when another card arrives.
  if (!force && approvals.empty() && inDetail() && displayedDetailId == detailId) {
    dirty = false;
    return;
  }
  displayedDetailId = approvals.empty() ? detailId : String();
  if (!force && approvalCountLabel && !approvals.empty() && displayedApprovalId == approvals.front().id) {
    // A change behind the visible card should not reset its scroll position.
    updateApprovalCount();
    dirty = false;
    return;
  }
  approvalCountLabel = approvalMiddleCue = nullptr;
  pickerNumber = pickerLabel = pickerHint = nullptr;
#ifdef AGENTREMINDER_PASSPORT
  pickerInput.reset();
#endif
  middleHighlighted = false;
  readingArea = nullptr;
  if (!streamActive || replyMode != ReplyMode::recording) controls.reset();
  voiceClock = voiceHeading = nullptr;
  detailHint = nullptr;
  noteBadge = nullptr;
  inputMeter = nullptr;
  detailHintUntil = 0;
  displayedApprovalId = approvals.empty() ? String() : approvals.front().id;
  batteryLabel = nullptr;
  lv_obj_clean(content);
  lv_obj_set_flex_align(content, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START, LV_FLEX_ALIGN_START);
  if (passportScreen == PassportMenu::cards && notes.empty()) passportScreen = PassportMenu::home;
  if (passportScreen == PassportMenu::settings && approvals.empty()) {
    displayedDetailId = "";
    buildSettings();
    dirty = false;
    return;
  }
  if (approvals.empty() && atHome()) {
    lv_obj_remove_flag(content, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_scroll_to_y(content, 0, LV_ANIM_OFF);
    buildIdle();
  } else if (approvals.empty()) {
    lv_obj_remove_flag(content, LV_OBJ_FLAG_SCROLLABLE);
    buildNotes();
  } else {
    lv_obj_remove_flag(content, LV_OBJ_FLAG_SCROLLABLE);
    lv_obj_scroll_to_y(content, 0, LV_ANIM_OFF);
    if (replyMode != ReplyMode::idle && replyTarget()) buildReply(approvals.front());
    else buildApproval();
  }
  dirty = false;
}

/* ---------------- public ---------------- */

void ui_init() {
#ifndef AGENTREMINDER_PASSPORT
  pinMode(BUTTON_DENY_PIN, INPUT_PULLUP);
  pinMode(BUTTON_ALLOW_PIN, INPUT_PULLUP);
#endif
  notification_sound_init();
  lcd.init();
  Preferences prefs;
  if (prefs.begin("ar", false)) {
    // Remember the first boot before pairing. Older paired units used Chinese.
    if (prefs.isKey("english")) uiEnglish() = prefs.getBool("english", true);
    else {
      uiEnglish() = !prefs.isKey("ble-key") && !prefs.isKey("largeFont") &&
                    !prefs.isKey("showDetails") && !prefs.isKey("screenTimeout") &&
                    !prefs.isKey("sideKeys") && !prefs.isKey("landscape");
      prefs.putBool("english", uiEnglish());
    }
#ifdef AGENTREMINDER_PASSPORT
    lcd.setLandscape(prefs.getBool("landscape", false));
#endif
    largeFont = prefs.getBool("largeFont", compactScreen);
    showDetails = prefs.getBool("showDetails", true);
    readingScroll.fast = prefs.getBool("fastScroll", false);
    screenTimeout = screenSeconds(prefs.getUChar("screenTimeout", 30));
    prefs.end();
  }
  wake();
  lv_init();
  lv_tick_set_cb([]() -> uint32_t { return millis(); });
#ifdef AGENTREMINDER_PASSPORT
  configureFonts();
  fontMeta = smartreminder_passport_24;
  fontMeta.fallback = &lv_font_montserrat_16;
  fontMeta.base_line = 7;
  fontMeta.line_height = 27;
  passportHostFont = lv_font_montserrat_28;
  passportHostFont.fallback = FONT;
  passportHostFont.line_height = 36;
#else
  configureFonts();
  fontMeta = smartreminder_meta_24;
  fontMeta.fallback = FONT;
  fontMeta.line_height = 36;
#endif
  fontReady = true;
  // Exercise the actual LVGL bitmap decoder, not just font character coverage.
  for (uint32_t cp : {0x41U, 0x5BA1U, 0x6279U, 0x62D2U, 0x7EDDU, 0x00B7U, 0x2192U, 0x84DDU, 0x9879U}) {
    const lv_font_t *font = cp == 0x84DDU || cp == 0x9879U ? &fontMeta : FONT;
#ifdef AGENTREMINDER_PASSPORT
    if (cp == 0x00B7U || cp == 0x6279U) font = &passportHintFont;
#endif
    lv_font_glyph_dsc_t glyph{};
    if (!lv_font_get_glyph_dsc(font, &glyph, cp, 0) || glyph.is_placeholder) { fontReady = false; break; }
    lv_draw_buf_t *buf = lv_draw_buf_create(glyph.box_w, glyph.box_h, LV_COLOR_FORMAT_A8, LV_STRIDE_AUTO);
    bool ok = buf && lv_font_get_glyph_bitmap(&glyph, buf);
    if (ok) {
      ok = false;
      for (uint32_t i = 0; i < buf->data_size; ++i) if (buf->data[i]) { ok = true; break; }
    }
    if (buf) lv_draw_buf_destroy(buf);
    if (!ok) { fontReady = false; break; }
  }
  const int w = lcd.width(), h = lcd.height();
  disp = lv_display_create(w, h);
  const size_t bufSz = std::max(w, h) * stripRows * sizeof(uint16_t);
  void *drawPixels = heap_caps_malloc(bufSz, MALLOC_CAP_DMA | MALLOC_CAP_INTERNAL);
  if (!drawPixels) { Serial.println("LVGL buffer allocation failed"); abort(); }
  lv_display_set_color_format(disp, LV_COLOR_FORMAT_RGB565);
#ifndef AGENTREMINDER_PASSPORT
  // CO5300 requires even start coordinates and even pixel dimensions.
  lv_display_add_event_cb(disp, [](lv_event_t *event) {
    auto *area = (lv_area_t *)lv_event_get_param(event);
    area->x1 &= ~1; area->y1 &= ~1; area->x2 |= 1; area->y2 |= 1;
  }, LV_EVENT_INVALIDATE_AREA, nullptr);
#endif
  lv_display_set_buffers(disp, drawPixels, nullptr, bufSz, LV_DISPLAY_RENDER_MODE_PARTIAL);
  lv_display_set_flush_cb(disp, flush_cb);
#ifndef AGENTREMINDER_PASSPORT
  // The panel is square. LVGL also maps touch coordinates for this rotation.
  rotatedPixels = static_cast<uint8_t *>(heap_caps_malloc(bufSz, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT));
  if (rotatedPixels && prefs.begin("ar", true)) {
    if (prefs.getBool("sideKeys", false)) lv_display_set_rotation(disp, LV_DISPLAY_ROTATION_90);
    prefs.end();
  }
  lv_indev_t *in = lv_indev_create();
  lv_indev_set_type(in, LV_INDEV_TYPE_POINTER);
  lv_indev_set_read_cb(in, touch_cb);
#endif

  lv_obj_t *scr = lv_screen_active();
  lv_obj_set_style_bg_color(scr, lv_color_hex(0x111111), 0);
  lv_obj_set_flex_flow(scr, LV_FLEX_FLOW_COLUMN);
  lv_obj_set_style_pad_all(scr, passportScreenPadding, 0);
  lv_obj_set_style_pad_row(scr, 6, 0);

  content = lv_obj_create(scr);
  lv_obj_remove_style_all(content);
  lv_obj_set_width(content, lv_pct(100));
  lv_obj_set_flex_grow(content, 1);
  lv_obj_set_style_pad_row(content, compactScreen ? 4 : 8, 0);
  lv_obj_set_style_pad_column(content, 8, 0);
  lv_obj_add_flag(content, LV_OBJ_FLAG_SCROLLABLE);
  pollBattery(millis());
  rebuild();
}

bool ui_landscape() {
#ifdef AGENTREMINDER_PASSPORT
  return lcd.landscape();
#else
  return lv_display_get_rotation(disp) != LV_DISPLAY_ROTATION_90;
#endif
}

static void toggleFont() {
  largeFont = !largeFont;
  configureFonts();
  Preferences prefs;
  settingSaved = prefs.begin("ar", false) && prefs.putBool("largeFont", largeFont) == sizeof(bool);
  prefs.end();
  rebuild(true);
}

static void toggleOrientation() {
#ifdef AGENTREMINDER_PASSPORT
  lcd.setLandscape(!ui_landscape());
  lv_display_set_resolution(disp, lcd.width(), lcd.height());
  Preferences prefs;
  bool saved = false;
  if (prefs.begin("ar", false)) {
    saved = prefs.putBool("landscape", ui_landscape()) == sizeof(bool);
    prefs.end();
  }
  settingSaved = saved;
  rebuild(true);
  Serial.printf("{\"t\":\"log\",\"msg\":\"Passport display %s%s\"}\n",
                ui_landscape() ? "landscape" : "portrait", saved ? "" : " (not saved)");
#else
  if (!rotatedPixels) { settingSaved = false; dirty = true; return; }
  const bool side = ui_landscape();
  lv_display_set_rotation(disp, side ? LV_DISPLAY_ROTATION_90 : LV_DISPLAY_ROTATION_0);
  Preferences prefs;
  bool saved = false;
  if (prefs.begin("ar", false)) {
    saved = prefs.putBool("sideKeys", side) == sizeof(bool);
    prefs.end();
  }
  Serial.printf("{\"t\":\"log\",\"msg\":\"Waveshare keys %s%s\"}\n",
                side ? "right" : "top", saved ? "" : " (not saved)");
  settingSaved = saved;
  rebuild(true);
#endif
}

static void scrollReading(int distance, uint32_t now, bool wrap = false) {
  if (!readingArea) return;
  if (wrap && lv_obj_get_scroll_bottom(readingArea) <= 0)
    lv_obj_scroll_to_y(readingArea, 0, LV_ANIM_OFF);
  else
    lv_obj_scroll_by_bounded(readingArea, 0, distance, LV_ANIM_OFF);
  readingScroll.manual(now);
}

static void toggleSound(uint32_t now) {
  const bool saved = notification_sound_toggle();
  dirty = true;
  settingSaved = saved;
}

static void adjustSetting(uint32_t now) {
  switch (selectedSetting) {
    case PassportSetting::volume: return toggleSound(now);
    case PassportSetting::font: return toggleFont();
    case PassportSetting::orientation: return toggleOrientation();
    case PassportSetting::details: showDetails = !showDetails; break;
    case PassportSetting::scrollSpeed: readingScroll.fast = !readingScroll.fast; break;
    case PassportSetting::screenTimeout:
      screenTimeout = nextScreenSeconds(screenTimeout);
      wake();
      break;
    case PassportSetting::language: uiEnglish() = !uiEnglish(); break;
    case PassportSetting::wifiMode:
      settingSaved = wifi_set_policy(wifi_policy() == WifiPolicy::off ? WifiPolicy::on : WifiPolicy::off);
      dirty = true;
      return;
    case PassportSetting::wifiSync: requestWifiSync(); dirty = true; return;
    case PassportSetting::wifiJoin:
      if (wifi_can_retry()) { wifi_connect_now(); dirty = true; }
      return;
    case PassportSetting::bluetooth: settingSaved = ble_set_enabled(!ble_enabled()); dirty = true; return;
    case PassportSetting::mac:
      if (Macs::list().count >= 2) { settingSaved = cycleMac(); dirty = true; }
      return;
    case PassportSetting::forget: requestForgetMac(); return;
    case PassportSetting::count: return;
  }
  Preferences prefs;
  settingSaved = false;
  if (prefs.begin("ar", false)) {
    if (selectedSetting == PassportSetting::language)
      settingSaved = prefs.putBool("english", uiEnglish()) == sizeof(bool);
    else if (selectedSetting == PassportSetting::details)
      settingSaved = prefs.putBool("showDetails", showDetails) == sizeof(bool);
    else if (selectedSetting == PassportSetting::scrollSpeed)
      settingSaved = prefs.putBool("fastScroll", readingScroll.fast) == sizeof(bool);
    else if (selectedSetting == PassportSetting::screenTimeout)
      settingSaved = prefs.putUChar("screenTimeout", screenTimeout) == sizeof(uint8_t);
    prefs.end();
  }
  dirty = true;
}

static void showDetailHint(const char *text, uint32_t now, uint32_t duration = 3500) {
  if (!detailHint) return;
  lv_obj_remove_flag(detailHint, LV_OBJ_FLAG_HIDDEN);
  lv_label_set_text(detailHint, text);
  lv_obj_set_style_text_color(detailHint, lv_color_hex(0xFFD369), 0);
  detailHintUntil = now + duration;
}

static void markRead() {
  if (!currentUnread()) return;
  Item &note = notes[selectedNote];
  ui_read_notify(note.id);
  sendNotificationRead(note.channels, note.id);
}

static void pollCardExposure(uint32_t now) {
  if (!dimAt || !noteBadge || !currentUnread()) {
    cardExposure.reset();
    return;
  }
  if (cardExposure.due(notes[selectedNote].id, now)) markRead();
}

static void browseCard(size_t index) {
  if (index >= notes.size()) return;
  selectedNote = index;
  dirty = true;
}

static void presentIncomingCard() {
  if (pendingNoteId.isEmpty() || !approvals.empty() || replyMode != ReplyMode::idle) return;
  // Restores, replacements and dismissals can shift the list during a reply.
  auto card = std::find_if(notes.begin(), notes.end(), [](const Item &n) { return n.id == pendingNoteId; });
  pendingNoteId = "";
  if (card == notes.end()) return;
  openScreen(PassportMenu::cards);
  selectedNote = card - notes.begin();
  wake();
}

void ui_read_notify(const String &id) {
  for (auto &note : notes) {
    if (note.id != id || !note.unread) continue;
    note.unread = false;
    if (atHome()) dirty = true;
    else if (noteBadge && !dirty && &note == &notes[selectedNote]) updateNoteBadge(note);
    return;
  }
}

static void handleDetailKey(const PassportKeyEvent &event, uint32_t now) {
  if (event.talk == TalkGesture::down) { beginReply(); return; }
  if (streamActive && replyMode == ReplyMode::recording) {
    if (event.talk == TalkGesture::up && !talkReleased) {
      talkReleased = true;
      replyUntil = now + 2000;
      voiceStop();
    } else if (event.talk == TalkGesture::cancel) setReply(ReplyMode::result, uiText("Canceled", "录音已取消"), 3000);
    return;
  }
  if (event.held || event.talk != TalkGesture::none) return;
  const Item &note = *replyTarget();
  switch (voiceControl(replyMode, event.key, canReply()).action) {
    case VoiceAction::explain:
      showDetailHint(note.voiceOffline ? uiText("Disconnected", "连接已断开") :
                     note.agent != "codex" ? uiText("Codex only", "仅限 Codex") :
                     !note.completed ? uiText("Completed tasks only", "仅限完成通知") :
                     note.voiceReason.length() ? voiceMessage(note.voiceReason) : uiText("Read only", "此条为只读"), now);
      break;
    case VoiceAction::enter:
      replyId = detailId;
      replyLink = note.channels;
      setReply(ReplyMode::prepare);
      break;
    case VoiceAction::page:
      if (!readingArea) break;
      if (lv_obj_get_scroll_bottom(readingArea) <= 0 && lv_obj_get_scroll_y(readingArea) <= 0)
        showDetailHint(uiText("One page", "仅一页"), now);
      else scrollReading(-std::max<int>(54, lv_obj_get_height(readingArea) - 32), now, true);
      break;
    case VoiceAction::back:
      if (replyMode == ReplyMode::idle) toggleDetail();
      else setReply(ReplyMode::idle);
      break;
    case VoiceAction::cancel: setReply(ReplyMode::idle); break;
    case VoiceAction::redo:
      // A late stop tap at the recording limit must not discard the clip.
      if (now - reviewSince >= 500 && displayedDetailId == detailId) beginReply();
      break;
    case VoiceAction::record: beginReply(); break;
    case VoiceAction::stop: voiceStop(); break;
    case VoiceAction::send:
      if (now - reviewSince >= 500 && displayedDetailId == detailId) confirmReply(true);
      break;
    case VoiceAction::none: break;
  }
}

static void pollKeys(uint32_t now) {
  if (detailHint && detailHintUntil && int32_t(now - detailHintUntil) >= 0) {
    lv_obj_add_flag(detailHint, LV_OBJ_FLAG_HIDDEN);
    detailHintUntil = 0;
  }
  // Never apply a release to a screen the user has not seen yet.
  if (dirty && dimAt) return;
  const bool approval = !approvals.empty();
  if (approval && displayedApprovalId != approvals.front().id) { controls.reset(); return; }
  const bool talk = talkControl() && (!streamActive || !talkReleased);
#ifdef AGENTREMINDER_PASSPORT
  const int mv = lcd.readKeyMillivolts();
  const auto event = pickerHint ? pickerInput.take(controls, mv, now) : controls.poll(mv, now, talk, approval);
#else
  const auto event = controls.poll(digitalRead(BUTTON_DENY_PIN) == LOW, lcd.pollPowerKey(),
                                    digitalRead(BUTTON_ALLOW_PIN) == LOW, now, talk, approval);
#endif
  // Highlight a debounced press without rebuilding or committing a decision.
  if (approvalMiddleCue && middleHighlighted != controls.middlePressed()) {
    middleHighlighted = controls.middlePressed();
    lv_obj_set_style_border_color(approvalMiddleCue, lv_color_hex(middleHighlighted ? 0x64D9FF : 0xD5D5D5), 0);
    lv_obj_set_style_border_side(approvalMiddleCue, middleHighlighted ? LV_BORDER_SIDE_FULL :
                                 (ui_landscape() ? LV_BORDER_SIDE_TOP : LV_BORDER_SIDE_RIGHT), 0);
  }
  if (event.key == PassportKey::released) return;
  const bool wasDark = !dimAt;
  wake();
  if (wasDark) { controls.reset(); return; }

  if (approval && replyMode != ReplyMode::idle && replyTarget()) {
    handleDetailKey(event, now);
    return;
  }
  if (approvals.empty() && inDetail()) {
    if (selectedNote < notes.size() && notes[selectedNote].id == detailId)
      handleDetailKey(event, now);
    return;
  }
  const auto menu = approvals.empty() ? passportScreen : approvalMenu(approvals.front());
  if (event.held) {
    if (!approvals.empty() && event.key == scrollHold(ui_landscape()).key)
      scrollReading(-54, now, !event.repeat);
    return;
  }

  switch (menuControl(menu, event.key, notes.size(), showDetails).action) {
    case MenuAction::settings: openScreen(PassportMenu::settings); break;
    case MenuAction::notifications:
      openScreen(PassportMenu::cards);
      browseCard(firstUnread(notes));
      break;
    case MenuAction::adjust: adjustSetting(now); break;
    case MenuAction::nextSetting:
      selectedSetting = nextSetting(selectedSetting);
      settingSaved = true;
      dirty = true;
      break;
    case MenuAction::back: openScreen(PassportMenu::home); break;
    case MenuAction::cycle: browseCard(nextCard(selectedNote, notes.size())); break;
    case MenuAction::detail: markRead(); toggleDetail(); break;
    case MenuAction::page:
      scrollReading(-std::max<int>(54, lv_obj_get_height(readingArea) - 32), now, true);
      break;
    case MenuAction::openOptions:
    case MenuAction::closeOptions:
      approvals.front().selection.inDetails = menu == PassportMenu::questionPreview;
      displayedApprovalId = "";
      dirty = true;
      break;
    case MenuAction::nextChoice: {
      Item &question = approvals.front();
      // Keep the controls armed during redraws, including long, scrolling answers.
      question.selection.next(question.options.size(), question.voiceReply);
      showSelection(question);
      break;
    }
    case MenuAction::confirmChoice: {
      const Item &question = approvals.front();
      if (question.selection.custom(question.options.size(), question.voiceReply)) {
        replyId = question.id;
        replyLink = question.channels;
        setReply(ReplyMode::prepare);
      } else decide("choice");
      break;
    }
    case MenuAction::deny: decide("deny"); break;
    case MenuAction::allow: decide("allow"); break;
    case MenuAction::handoff: decide("skip"); break;
    case MenuAction::up: scrollReading(54, now); break;
    case MenuAction::down: scrollReading(-54, now); break;
    case MenuAction::none: break;
  }
}


void ui_loop() {
  const uint32_t now = millis();
  for (size_t i = 0; i < approvals.size();) {
    if ((uint32_t)(now - approvals[i].at) >= approvals[i].timeoutMs) {
      approvals.erase(approvals.begin() + i); dirty = true;
    } else ++i;
  }
  pollReply(now);
  pollKeys(now);
  presentIncomingCard();
  if (!dimAt && approvals.empty()) {
#ifndef AGENTREMINDER_PASSPORT
    lv_timer_handler(); // Keep touch wake available with the panel dark.
#endif
    return;
  }
  pollBattery(now);
  if (passportScreen == PassportMenu::settings && selectedSetting >= PassportSetting::wifiMode && approvals.empty()) {
    static uint32_t checked;
    static String status;
    if (now - checked >= 500) {
      checked = now;
      const String state = networkTitle() + "|" + wifi_ip() + "|" + wifi_state_text() + "|" + wifiSyncText();
      if (state != status) { status = state; dirty = true; }
    }
  }
  if (dirty) rebuild();
  if (replyMode == ReplyMode::idle && replyText.length()) {
    if (approvals.empty() && inDetail() && detailId == replyId && int32_t(replyUntil - now) > 0)
      showDetailHint(replyText.c_str(), now, replyUntil - now);
    replyText = "";
  }
  if (dimAt && int32_t(now - dimAt) >= 0 && approvals.empty() &&
      replyMode != ReplyMode::uploading && replyMode != ReplyMode::recording) {
    if (replyMode == ReplyMode::idle && !atHome()) openScreen(PassportMenu::home);
    lcd.setBrightness(0);
    dimAt = 0;
  }
  lv_timer_handler();
  pollCardExposure(millis());
  updateReadingScroll(now);
}

void ui_add_approval(const Item &it, bool audible) {
  for (auto &a : approvals) if (a.id == it.id) {
    if (a.setup == SetupAction::none && it.setup == SetupAction::none) {
      if (!a.options.empty()) a.channels = it.channels; // uploads use exactly one preferred link
      else a.channels |= it.channels;
    }
    return;
  }
  if (passportScreen == PassportMenu::settings) openScreen(PassportMenu::home);
  approvals.push_back(it);
  if (!it.options.empty())
    approvals.back().voiceReply = questionVoiceAllowed(showDetails, it.voiceReply, it.voiceStream);
  wake(); dirty = true;
  if (audible) notification_sound_notify();
}

static bool sameCompletion(const Item &a, const Item &b) {
  if (!a.completed || !b.completed || a.host != b.host || a.project != b.project) return false;
  if (a.sessionId.length() || b.sessionId.length()) return a.sessionId == b.sessionId;
  return a.conversation.length() && a.conversation != "Untitled chat" && a.conversation != "未命名对话" && a.conversation == b.conversation;
}

void ui_add_notify(const Item &it) {
  if (std::find(dismissedNotes.begin(), dismissedNotes.end(), it.id) != dismissedNotes.end()) return;
  auto existing = std::find_if(notes.begin(), notes.end(), [&](const Item &note) {
    return note.id == it.id;
  });
  if (existing != notes.end()) {
    if (existing->id == it.id) {
      // Reconcile a read made while the board was offline, without re-alerting.
      if (!it.unread) ui_read_notify(it.id);
      else if (it.history && !existing->unread) sendNotificationRead(it.channels, it.id);
      // A read-only copy arriving via another transport cannot take over a voice session.
      if (existing->channels != it.channels && existing->voiceReply &&
          (!it.voiceReply || (replyMode != ReplyMode::idle && replyId == it.id))) return;
      if ((existing->voiceReply != it.voiceReply || existing->voiceOffline) && (!inDetail() || detailId == it.id)) {
        displayedDetailId = "";
        dirty = true;
      }
      if (existing->voiceReason != it.voiceReason || existing->voiceRemote != it.voiceRemote) dirty = true;
      existing->voiceReason = it.voiceReason;
      existing->voiceRemote = it.voiceRemote;
      existing->voiceSessions = it.voiceSessions;
      existing->voiceStream = it.voiceStream;
      existing->channels = it.channels;
      existing->voiceReply = it.voiceReply;
      existing->voiceOffline = false;
      return;
    }
    if (it.receivedAt && existing->receivedAt && (it.receivedAt < existing->receivedAt ||
        (it.receivedAt == existing->receivedAt && it.sequence < existing->sequence))) return;
    notes.erase(existing);
  }
  const size_t index = insertRecent(notes, it);
  if (index == passportHistoryLimit) return;
  macHistory.trim(notes.size());
  // Legacy hosts authorize only the latest completion. Session-aware hosts bind each ID.
  for (size_t i = 0; i < notes.size(); ++i) {
    if (i == index || !sameCompletion(notes[i], notes[index])) continue;
    auto &older = notes[std::max(i, index)];
    if (older.voiceSessions) continue;
    older.voiceReply = older.voiceOffline = false;
    if (older.id == detailId) displayedDetailId = "";
  }
  if (it.history) {
    // A paced replay must not move the card under the user's finger.
    if (index <= selectedNote && selectedNote + 1 < notes.size()) ++selectedNote;
  } else {
    pendingNoteId = it.id;
  }
  if (inDetail()) {
    auto current = std::find_if(notes.begin(), notes.end(), [](const Item &n) { return n.id == detailId; });
    if (current == notes.end()) detailId = "";
    else selectedNote = current - notes.begin();
  }
  dirty = true;
  if (it.history) return;
  notification_sound_notify();
  wake();
}

void ui_dismiss_notify(const String &id) {
  if (std::find(dismissedNotes.begin(), dismissedNotes.end(), id) == dismissedNotes.end()) {
    if (dismissedNotes.size() == NOTIFICATION_DISMISSAL_LIMIT) dismissedNotes.erase(dismissedNotes.begin());
    dismissedNotes.push_back(id);
  }
  auto note = std::find_if(notes.begin(), notes.end(), [&](const Item &item) { return item.id == id; });
  if (note == notes.end()) return;
  const size_t index = note - notes.begin();
  if (detailId == id) detailId = "";
  notes.erase(note);
  if (index < selectedNote) --selectedNote;
  if (selectedNote >= notes.size()) selectedNote = notes.empty() ? 0 : notes.size() - 1;
  dirty = true;
}

void ui_remove(const String &id, SetupAction setup) {
  for (size_t i = 0; i < approvals.size(); i++)
    if (approvals[i].id == id && approvals[i].setup == setup) {
      approvals.erase(approvals.begin() + i);
      dirty = true;
      return;
    }
}

void ui_set_connected_host(uint8_t channel, const String &host) {
  for (auto &connection : connections) {
    if (connection.channel != channel) continue;
    const String name = host.isEmpty() ? String(uiText("Unknown Mac", "未知主机")) : host;
    if (!connection.active || connection.host != name) {
      connection.active = true;
      connection.host = name;
      if (approvals.empty() && atHome()) {
        dirty = true;
      }
    }
    break;
  }
}

const String &ui_connected_host(uint8_t channel) {
  static const String empty;
  for (const auto &connection : connections)
    if (connection.channel == channel && connection.active) return connection.host;
  return empty;
}

bool ui_voice_offline(uint8_t channel) {
  if (!showDetails) return false;
  return std::any_of(notes.begin(), notes.end(), [channel](const Item &note) {
    return note.voiceOffline && note.channels == channel;
  });
}

void ui_restore_voice(uint8_t channel, const String &id) {
  if (!showDetails) return;
  for (auto &note : notes) {
    if (!note.voiceOffline || note.channels != channel || note.id != id) continue;
    note.voiceReply = true;
    note.voiceOffline = false;
    if (note.id == detailId) displayedDetailId = "";
    dirty = true;
    Serial.println("{\"t\":\"log\",\"msg\":\"voice restored\"}");
    return;
  }
}

void ui_remove_channel(uint8_t channel) {
  if (replyMode != ReplyMode::idle && replyMode != ReplyMode::result && replyLink == channel)
    setReply(ReplyMode::result, replyMode == ReplyMode::uploading ? uiText("Check on Mac", "请在电脑核对") : uiText("Disconnected", "连接中断"), 3000);
  for (auto &note : notes) {
    if (note.voiceReply && note.channels == channel) {
      Serial.printf("{\"t\":\"log\",\"msg\":\"voice offline %u\"}\n", unsigned(channel));
      note.voiceReply = false;
      note.voiceOffline = true;
      if (!inDetail() || note.id == detailId) { displayedDetailId = ""; dirty = true; }
    }
  }
  for (auto &connection : connections) {
    if (connection.channel == channel && connection.active) {
      connection.active = false;
      connection.host = "";
      if (approvals.empty() && atHome()) {
        dirty = true;
      }
    }
  }
  for (auto &approval : approvals) approval.channels &= ~channel;
  const auto end = std::remove_if(approvals.begin(), approvals.end(), [](const Item &item) { return !item.channels; });
  if (end != approvals.end()) {
    approvals.erase(end, approvals.end());
    dirty = true;
  }
}

bool ui_busy() { return !approvals.empty() || replyMode != ReplyMode::idle; }

void ui_change_mac(uint8_t previous, bool forgotten) {
  pendingNoteId = "";
  cardExposure.reset();
  dismissedNotes.clear();
  // A replay from the original service may re-enable its own voice offers.
  for (auto &note : notes) {
    note.channels = 0;
    note.voiceReply = note.voiceOffline = false;
  }
  macHistory.change(notes, previous, Macs::list().active, forgotten);
  if (passportScreen != PassportMenu::settings) openScreen(PassportMenu::home);
  dirty = true;
}
