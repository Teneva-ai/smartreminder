#pragma once
#include "ui_language.h"
#include "passport_keys.h"
#include <stddef.h>

enum class PassportMenu { home, cards, settings, approval, choices, questionPreview, picker, question };
enum class MenuAction {
  none, settings, notifications, adjust, nextSetting, cycle, detail, back,
  deny, allow, openOptions, closeOptions, page, confirmChoice, nextChoice, handoff, up, down
};

enum class PassportSetting { volume, font, orientation, details, scrollSpeed, screenTimeout, language, wifiMode, wifiSync, wifiJoin, bluetooth, mac, forget, count };
constexpr unsigned settingCount = static_cast<unsigned>(PassportSetting::count);

inline unsigned settingStart(PassportSetting item) {
  const unsigned i = static_cast<unsigned>(item);
  return i < 5 ? 0 : i - 4;
}

inline PassportSetting nextSetting(PassportSetting item) {
  return static_cast<PassportSetting>((static_cast<unsigned>(item) + 1) % settingCount);
}

inline uint8_t screenSeconds(uint8_t stored) {
  return stored == 15 || stored == 60 ? stored : 30;
}

inline uint8_t nextScreenSeconds(uint8_t current) {
  return current == 15 ? 30 : current == 30 ? 60 : 15;
}

struct MenuControl {
  MenuAction action;
  const char *caption;
};

inline const char *settingActionText(PassportSetting item, bool retryAvailable) {
  if (item == PassportSetting::mac) return uiText("Switch", "切换");
  if (item == PassportSetting::forget) return uiText("Review", "查看");
  if (item == PassportSetting::wifiSync) return uiText("Sync", "同步");
  if (item == PassportSetting::wifiJoin) return retryAvailable ? uiText("Retry", "重试") : "";
  return uiText("Adjust", "调整");
}

struct HoldControl {
  PassportKey key;
  const char *caption;
};

inline HoldControl scrollHold(bool landscape) {
  return {PassportKey::bottom, landscape ? uiText("Hold right to scroll", "长按右键滚动") : uiText("Hold bottom: scroll", "长按下键滚动")};
}

inline MenuControl menuControl(PassportMenu screen, PassportKey key, size_t count, bool showDetails) {
  using A = MenuAction;
  using M = PassportMenu;
  // Top/middle/bottom in portrait become left/middle/right in landscape.
  if (key == PassportKey::top) {
    switch (screen) {
      case M::home: return {A::none, ""};
      case M::cards:
      case M::settings: return {A::back, uiText("Back", "返回")};
      case M::approval: return {A::deny, uiText("Deny", "拒绝")};
      case M::questionPreview: return {A::handoff, uiText("To Mac", "回电脑")};
      case M::picker: return {A::closeOptions, uiText("Back", "返回")};
      case M::choices: return {A::deny, uiText("First", "第一项")};
      case M::question: return {A::up, uiText("Up", "向上")};
    }
  } else if (key == PassportKey::middle) {
    switch (screen) {
      case M::home: return {A::settings, uiText("Settings", "设置")};
      case M::cards:
        if (showDetails) return {A::detail, uiText("Details", "详情")};
        return {A::none, ""};
      case M::settings: return {A::adjust, uiText("Adjust", "调整")};
      case M::approval: return {A::allow, uiText("Allow", "同意")};
      case M::questionPreview: return {A::openOptions, uiText("Details", "详情")};
      case M::picker: return {A::confirmChoice, uiText("Confirm", "确认")};
      case M::choices: return {A::allow, uiText("Second", "第二项")};
      case M::question: return {A::down, uiText("Down", "向下")};
    }
  } else if (key == PassportKey::bottom) {
    switch (screen) {
      case M::home: return {count ? A::notifications : A::none, uiText("Alerts", "通知")};
      case M::cards: return {count > 1 ? A::cycle : A::none, uiText("Next", "下一条")};
      case M::settings: return {A::nextSetting, uiText("Next", "下一条")};
      case M::questionPreview: return {A::page, uiText("Page", "翻页")};
      case M::picker: return {A::nextChoice, uiText("Next", "下一条")};
      case M::approval:
      case M::choices:
      case M::question: return {A::handoff, uiText("To Mac", "回电脑")};
    }
  }
  return {A::none, ""};
}

inline size_t nextCard(size_t index, size_t count) {
  return index + 1 < count ? index + 1 : 0;
}

inline const char *customAnswerText() {
  return uiText("Write your own reply", "自行撰写回复");
}

// A live question is still actionable when this board hides notification
// details, but its microphone follows the same local opt-out as other replies.
inline bool questionVoiceAllowed(bool showDetails, bool offered, bool streaming) {
  return showDetails && offered && streaming;
}

struct QuestionCursor {
  uint8_t index = 0;
  bool inDetails = false;
  PassportMenu screen() const { return inDetails ? PassportMenu::picker : PassportMenu::questionPreview; }
  bool custom(size_t count, bool voice) const { return inDetails && voice && index == count; }
  void next(size_t count, bool voice) {
    if (inDetails) index = nextCard(index, count + (voice ? 1 : 0));
  }
};

inline const char *questionHint(bool landscape, bool custom) {
  if (custom) return uiText("Middle for voice", "中键进入语音");
  return landscape ? uiText("Right to change", "右键切换 中键确认")
                   : uiText("Bottom to change", "下键切换 中键确认");
}
