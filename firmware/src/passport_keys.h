#pragma once
#include <stdint.h>

// Button positions with the Passport held upright.
enum class PassportKey { invalid, released, top, middle, bottom };

enum class TalkGesture { none, down, up, cancel };

struct PassportKeyEvent {
  PassportKey key = PassportKey::released;
  bool held = false;
  bool repeat = false;
  TalkGesture talk = TalkGesture::none;
  PassportKeyEvent() = default;
  PassportKeyEvent(TalkGesture gesture) : key(PassportKey::bottom), talk(gesture) {}
  PassportKeyEvent(PassportKey key, bool held, bool repeat = false) : key(key), held(held), repeat(repeat) {}
};

class PassportKeys {
  PassportKey sample = PassportKey::invalid;
  PassportKey active = PassportKey::released;
  uint32_t changedAt = 0, pressedAt = 0, heldAt = 0;
  bool armed = false, held = false, talking = false;

  static PassportKey decode(int millivolts) {
    if (millivolts < 0) return PassportKey::invalid;
    if (millivolts < 150) return PassportKey::top;
    if (millivolts < 447) return PassportKey::middle;
    if (millivolts < 1900) return PassportKey::bottom;
    return PassportKey::released;
  }

public:
  void reset() {
    sample = PassportKey::invalid;
    active = PassportKey::released;
    armed = held = talking = false;
  }

  PassportKeyEvent poll(int millivolts, uint32_t now, bool pushToTalk = false) {
    const PassportKey key = decode(millivolts);
    if (key == PassportKey::invalid || (talking && !pushToTalk)) {
      const bool cancel = talking;
      reset();
      return cancel ? PassportKeyEvent(TalkGesture::cancel) : PassportKeyEvent();
    }
    if (sample != key) { sample = key; changedAt = now; }
    const uint32_t stableFor = now - changedAt;

    // Require a real release before arming, including after a new card appears.
    if (!armed) {
      armed = key == PassportKey::released && stableFor >= 120;
    } else if (active == PassportKey::released) {
      if (key != PassportKey::released && stableFor >= 40) {
        active = key;
        pressedAt = now;
        held = false;
        if (pushToTalk && key == PassportKey::bottom) {
          talking = true;
          return TalkGesture::down;
        }
      }
    } else if (key == PassportKey::released) {
      if (stableFor >= 120) {
        const PassportKey released = active;
        active = PassportKey::released;
        if (talking) { talking = false; return TalkGesture::up; }
        if (!held) return {released, false};
      }
    } else if (key != active) {
      // A transition to another ladder window can be a partial release.
      if (stableFor >= 40) {
        const bool cancel = talking;
        reset();
        if (cancel) return TalkGesture::cancel;
      }
    } else if (!talking && now - pressedAt >= 500 && (!held || now - heldAt >= 320)) {
      const PassportKeyEvent event{active, true, held};
      heldAt = now;
      held = true;
      return event;
    }
    return {};
  }
};
