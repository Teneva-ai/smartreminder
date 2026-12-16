#pragma once
#include <initializer_list>
#include "passport_keys.h"
#include "waveshare_key.h"

// The controller reports unrotated coordinates. LVGL rotates the top edge to
// the right in portrait, preserving the order of the three physical keys.
class WaveInput {
  using Key = PassportKey;
  WaveshareKey left, right;
  Key contact = Key::released, tap = Key::released;
  bool touching = false, blocked = false, resetPending = true;
  bool talking = false, touchTalk = false, releasing = false;
  uint32_t since = 0, releaseAt = 0, armedAt = 0;

public:
  static constexpr int padding = 16, depth = 86, span = 140;
  static int center(Key key) { return key == Key::top ? 90 : key == Key::middle ? 240 : 390; }
  static Key hit(int x, int y) {
    if (y < padding || y >= padding + depth) return Key::invalid;
    for (auto key : {Key::top, Key::middle, Key::bottom})
      if (x >= center(key) - span / 2 && x < center(key) + span / 2) return key;
    return Key::invalid;
  }
  void reset() {
    resetPending = true;
    talking = releasing = false;
    blocked = touching;
    tap = contact = Key::released;
  }
  void cancelTouch() {
    blocked = true;
    contact = Key::invalid;
    tap = Key::released;
  }
  bool touch(int x, int y, uint32_t now) {
    const auto key = hit(x, y);
    if (!touching) {
      touching = true;
      contact = key;
      since = now;
    } else if (contact != key) cancelTouch();
    return blocked || contact != Key::invalid;
  }
  void releaseTouch() {
    if (touching && !blocked && !talking && contact != Key::invalid) tap = contact;
    touching = false;
    if (!talking) blocked = false;
    contact = Key::released;
  }

  PassportKeyEvent poll(bool minus, bool powerTap, bool plus, uint32_t now, bool pushToTalk) {
    if (resetPending) {
      resetPending = false;
      left.reset(minus, now);
      right.reset(plus, now);
      armedAt = now;
      tap = Key::released;
      return {};
    }
    const auto screen = tap;
    tap = Key::released;
    const auto l = left.poll(minus, now);
    const auto r = right.poll(plus, now);
    if (talking) {
      if (!pushToTalk || minus || powerTap || (touchTalk ? blocked || plus : touching)) {
        reset();
        return TalkGesture::cancel;
      }
      if (touchTalk ? touching : plus) releasing = false;
      else if (!releasing) { releasing = true; releaseAt = now; }
      else if (now - releaseAt >= 100) {
        reset();
        return TalkGesture::up;
      }
      return {};
    }
    if ((minus && plus) || (powerTap && (minus || plus))) { reset(); return {}; }
    if (touching && (minus || plus || powerTap)) { cancelTouch(); reset(); return {}; }
    if (now - armedAt < 120) return {};
    if (pushToTalk) {
      const bool hold = touching && !blocked && contact == Key::bottom && now - since >= 100;
      if (hold || right.pressed()) {
        talking = true;
        touchTalk = hold;
        return TalkGesture::down;
      }
    }
    if (powerTap) return {Key::middle, false};
    if (screen != Key::released && !(pushToTalk && screen == Key::bottom)) return {screen, false};
    if (l == KeyGesture::tap) return {Key::top, false};
    if (!pushToTalk && r != KeyGesture::none)
      return {Key::bottom, r != KeyGesture::tap, r == KeyGesture::repeat};
    return {};
  }
};
