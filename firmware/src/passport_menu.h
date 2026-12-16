#pragma once
#include "passport_keys.h"
#include <stddef.h>

enum class PassportMenu { home, cards, settings, approval, choices, question };
enum class MenuAction {
  none, settings, notifications, adjust, nextSetting, cycle, detail, back,
  deny, allow, handoff, up, down
};

enum class PassportSetting { volume, font, orientation, details, screenTimeout, count };
constexpr unsigned settingCount = static_cast<unsigned>(PassportSetting::count);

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

struct HoldControl {
  PassportKey key;
  const char *caption;
};

inline HoldControl scrollHold(bool landscape) {
  return {PassportKey::bottom, landscape ? "长按右键滚动" : "长按下键滚动"};
}

inline MenuControl menuControl(PassportMenu screen, PassportKey key, size_t count, bool showDetails) {
  using A = MenuAction;
  using M = PassportMenu;
  // Top/middle/bottom in portrait become left/middle/right in landscape.
  if (key == PassportKey::top) {
    switch (screen) {
      case M::home: return {A::none, ""};
      case M::cards:
      case M::settings: return {A::back, "返回"};
      case M::approval: return {A::deny, "拒绝"};
      case M::choices: return {A::deny, "第一项"};
      case M::question: return {A::up, "向上"};
    }
  } else if (key == PassportKey::middle) {
    switch (screen) {
      case M::home: return {A::settings, "设置"};
      case M::cards:
        if (showDetails) return {A::detail, "详情"};
        return {A::none, ""};
      case M::settings: return {A::adjust, "调整"};
      case M::approval: return {A::allow, "同意"};
      case M::choices: return {A::allow, "第二项"};
      case M::question: return {A::down, "向下"};
    }
  } else if (key == PassportKey::bottom) {
    switch (screen) {
      case M::home: return {count ? A::notifications : A::none, "通知"};
      case M::cards: return {count > 1 ? A::cycle : A::none, "下一条"};
      case M::settings: return {A::nextSetting, "下一条"};
      case M::approval:
      case M::choices:
      case M::question: return {A::handoff, "回电脑"};
    }
  }
  return {A::none, ""};
}

inline size_t nextCard(size_t index, size_t count) {
  return index + 1 < count ? index + 1 : 0;
}
