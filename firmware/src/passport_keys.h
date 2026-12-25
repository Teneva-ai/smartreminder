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

  bool middlePressed() const {
    return armed && active == PassportKey::middle && sample == active && !held;
  }

  PassportKeyEvent poll(int millivolts, uint32_t now, bool pushToTalk = false,
                        bool approval = false, bool picker = false) {
    const PassportKey key = decode(millivolts);
    if (key == PassportKey::invalid || (talking && !pushToTalk)) {
      const bool cancel = talking;
      reset();
      return cancel ? PassportKeyEvent(TalkGesture::cancel) : PassportKeyEvent();
    }
    // A move between Deny and Allow is ambiguous even if shorter than
    // debounce. The bottom ADC window is crossed normally on release.
    if (approval && ((sample == PassportKey::top && key == PassportKey::middle) ||
                     (active == PassportKey::middle && key == PassportKey::top))) {
      reset();
      return {};
    }
    if (sample != key) { sample = key; changedAt = now; }
    const uint32_t stableFor = now - changedAt;

    // Require a real release before arming, including after a new card appears.
    if (!armed) {
      armed = key == PassportKey::released && stableFor >= 120;
    } else if (active == PassportKey::released) {
      if (key != PassportKey::released && stableFor >= 40) {
        active = key;
        // Include debounce in the approval hold limit. A busy UI may
        // observe the second stable sample much later than the first.
        pressedAt = approval && key == PassportKey::middle ? changedAt : now;
        held = false;
        if (pushToTalk && key == PassportKey::bottom) {
          talking = true;
          return TalkGesture::down;
        }
      }
    } else if (key == PassportKey::released) {
      // A slow redraw can hide the hold threshold between two samples.
      // Bound a tap by the first release sample, excluding release debounce.
      const bool confirm = approval && active == PassportKey::middle;
      if (confirm && changedAt - pressedAt >= 500) held = true;
      const bool next = picker && active == PassportKey::bottom && !pushToTalk;
      if (stableFor >= (confirm || next ? 55u : 120u)) {
        const PassportKey released = active;
        active = PassportKey::released;
        if (confirm) armed = false; // Keep the full 120 ms quiet period before another press.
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

// Keep sampling through a long LVGL redraw. Only the main loop may dispatch a key.
// Drop the saved release on a card change, never apply it to another question.
class PickerInput {
  PassportKeyEvent pending;
  uint32_t last = 0;
public:
  void reset() { pending = {}; }
  bool due(uint32_t now) const { return pending.key == PassportKey::released && now - last >= 8; }
  void sample(PassportKeys &keys, int mv, uint32_t now) {
    if (!due(now)) return;
    last = now;
    pending = keys.poll(mv, now, false, true, true);
  }
  PassportKeyEvent take(PassportKeys &keys, int mv, uint32_t now) {
    if (pending.key == PassportKey::released) return keys.poll(mv, now, false, true, true);
    const auto event = pending;
    reset();
    return event;
  }
};
