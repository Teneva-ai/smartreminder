#include <initializer_list>
#include "../src/passport_keys.h"
#include <cassert>

static void quiet(PassportKeys &keys, int millivolts, uint32_t now) {
  assert(keys.poll(millivolts, now).key == PassportKey::released);
}

static void arm(PassportKeys &keys, uint32_t now) {
  quiet(keys, 2500, now);
  quiet(keys, 2500, now + 120);
}

int main() {
  // Two consecutive short taps, including one entirely during a long scroll frame.
  PassportKeys picker;
  PickerInput input;
  arm(picker, 0);
  for (uint32_t t = 160; t < 510; t += 10) {
    const bool down = (t < 240) || (t >= 330 && t < 410);
    input.sample(picker, down ? 595 : 2500, t);
    if (t == 310 || t == 490) {
      const auto result = input.take(picker, 2500, t);
      assert(result.key == PassportKey::bottom && !result.held);
    }
  }
  assert(input.take(picker, 2500, 520).key == PassportKey::released);
  for (uint32_t t = 550; t <= 750; t += 10) input.sample(picker, t < 660 ? 300 : 2500, t);
  input.reset();
  picker.reset();
  assert(input.take(picker, 2500, 760).key == PassportKey::released);
  arm(picker, 800);
  for (uint32_t t = 950; t <= 1550; t += 10) input.sample(picker, 595, t);
  assert(input.take(picker, 595, 1560).held);
  assert(input.take(picker, 2500, 1570).key == PassportKey::released);
  assert(input.take(picker, 2500, 1660).key == PassportKey::released);

  PassportKeys keys;
  quiet(keys, 300, 0);
  quiet(keys, 300, 1000);
  arm(keys, 1010);

  quiet(keys, 300, 1200);
  quiet(keys, 300, 1240);
  quiet(keys, 595, 1300); // Briefly passes through the OK window on release.
  quiet(keys, 2500, 1310);
  quiet(keys, 2500, 1429);
  auto event = keys.poll(2500, 1430);
  assert(event.key == PassportKey::middle && !event.held);
  quiet(keys, 2500, 1435);

  quiet(keys, 0, 1500);
  quiet(keys, 0, 1540);
  event = keys.poll(0, 2040);
  assert(event.key == PassportKey::top && event.held && !event.repeat);
  quiet(keys, 0, 2359);
  assert(keys.poll(0, 2360).repeat);
  arm(keys, 2420); // Release after a scroll must not deny.

  quiet(keys, 300, 2600);
  quiet(keys, 300, 2640);
  keys.reset(); // The current request was removed while the key was down.
  quiet(keys, 300, 2700);
  quiet(keys, 300, 3200);
  arm(keys, 3300);

  quiet(keys, 595, 3500);
  quiet(keys, 595, 3540);
  quiet(keys, -1, 3600); // ADC failure cannot acknowledge or select.
  arm(keys, 3610);
  quiet(keys, 595, 3800);
  quiet(keys, 595, 3840);
  quiet(keys, 2500, 3900);
  event = keys.poll(2500, 4020);
  assert(event.key == PassportKey::bottom && !event.held);

  quiet(keys, 595, 4100);
  quiet(keys, 595, 4140);
  event = keys.poll(595, 4640);
  assert(event.key == PassportKey::bottom && event.held);
  keys.reset(); // Toggling sound rebuilds the current screen.
  quiet(keys, 595, 4650);
  quiet(keys, 595, 5850); // A continued hold cannot toggle again.
  arm(keys, 5900);       // Release also cannot clear the current card.
  quiet(keys, 595, 6100);
  quiet(keys, 595, 6140);
  quiet(keys, 2500, 6200);
  event = keys.poll(2500, 6320);
  assert(event.key == PassportKey::bottom && !event.held);

  quiet(keys, 300, 6400);
  quiet(keys, 300, 6440);
  quiet(keys, 300, 6939);
  event = keys.poll(300, 6940);
  assert(event.key == PassportKey::middle && event.held && !event.repeat);
  keys.reset(); // Rotating an active card rebuilds it and requires release.
  quiet(keys, 300, 6950);
  quiet(keys, 300, 8000);
  arm(keys, 8100); // A long press and its release cannot approve the card.
  quiet(keys, 300, 8300);
  quiet(keys, 300, 8340);
  quiet(keys, 2500, 8400);
  event = keys.poll(2500, 8520);
  assert(event.key == PassportKey::middle && !event.held);

  arm(keys, 8800);
  auto talk = [&](int value, uint32_t at) { return keys.poll(value, at, true).talk; };
  assert(talk(1000, 9000) == TalkGesture::none);
  assert(talk(1000, 9039) == TalkGesture::none);
  assert(talk(1000, 9040) == TalkGesture::down);
  assert(talk(1000, 39040) == TalkGesture::none);
  assert(talk(2600, 39041) == TalkGesture::none);
  assert(talk(2600, 39160) == TalkGesture::none);
  assert(talk(2600, 39161) == TalkGesture::up);
  assert(talk(2600, 39200) == TalkGesture::none);
  talk(1000, 39300);
  assert(talk(1000, 39340) == TalkGesture::down);
  assert(talk(-1, 39400) == TalkGesture::cancel);
  arm(keys, 39500);
  talk(1000, 39700);
  assert(talk(1000, 39740) == TalkGesture::down);
  talk(100, 39800);
  assert(talk(100, 39840) == TalkGesture::cancel);
  arm(keys, 39900);
  talk(1000, 40200);
  assert(talk(1000, 40240) == TalkGesture::down);
  keys.reset();
  arm(keys, 41000);

  using K = PassportKey;
  auto card = [&](int mv, uint32_t at) {
    auto e = keys.poll(mv, at, false, true);
    return e.held ? K::released : e.key;
  };
  keys.reset();
  arm(keys, 0);
  assert(card(300, 150) == K::released && !keys.middlePressed());
  assert(card(300, 190) == K::released && keys.middlePressed());
  assert(card(2500, 235) == K::released);
  assert(card(300, 245) == K::released); // Release bounce starts the timer again.
  assert(card(2500, 250) == K::released);
  assert(card(2500, 304) == K::released);
  assert(card(2500, 305) == K::middle);
  assert(card(300, 330) == K::released);
  assert(card(300, 390) == K::released);
  assert(card(2500, 420) == K::released);
  assert(card(2500, 550) == K::released);
  assert(card(300, 600) == K::released);
  assert(card(300, 650) == K::released);
  assert(card(2500, 1200) == K::released); // No polls during a long press.
  assert(card(2500, 1260) == K::released);
  for (int invalid : {-1, 0, 600}) {
    keys.reset();
    arm(keys, 0);
    assert(card(300, 150) == K::released);
    assert(card(300, 190) == K::released);
    assert(card(invalid, 200) == K::released);
    assert(card(invalid, 250) == K::released);
    assert(card(2500, 260) == K::released);
    assert(card(2500, 400) == K::released);
  }
  for (int start : {60, 150}) {
    keys.reset();
    assert(card(2500, 0) == K::released);
    assert(card(2500, start - 5) == K::released);
    assert(card(300, start) == K::released);
    assert(card(300, start + 60) == K::released);
    if (start == 150) keys.reset(); // The visible card was replaced.
    assert(card(2500, start + 85) == K::released);
    assert(card(2500, start + 210) == K::released);
  }

  for (int duration : {30, 40, 45, 80, 200, 495, 500, 540, 545, 750}) {
    keys.reset();
    unsigned decisions = 0;
    for (int t = 0; t <= 1200; t += 5) {
      const bool pressed = t >= 200 && t < 200 + duration;
      if (card(pressed ? 300 : 2500, t) == K::middle) {
        assert(t == 200 + duration + 55);
        decisions++;
      }
    }
    assert(decisions == (duration >= 45 && duration < 500 ? 1u : 0u));
  }
  keys.reset();
  arm(keys, 0);
  assert(card(0, 150) == K::released);
  assert(card(300, 160) == K::released);
  assert(card(300, 220) == K::released);
  assert(card(2500, 230) == K::released);
  assert(card(2500, 400) == K::released);

  // Poll intervals vary during display updates. Cross millis() wrap and
  // remove the visible card either during the press or before release.
  for (unsigned period = 1; period <= 25; ++period) {
    for (unsigned duration = 1; duration <= 800; ++duration) {
      for (unsigned scenario = 0; scenario < 4; ++scenario) {
        keys.reset();
        unsigned decisions = 0;
        const unsigned start = scenario == 3 ? 50 : 200;
        for (unsigned t = 0; t < 1300; t += period) {
          if ((scenario == 1 && t >= 220 && t < 220 + period) ||
              (scenario == 2 && t >= 200 + duration && t < 200 + duration + period)) keys.reset();
          const bool down = t >= start && t < 200 + duration;
          if (card(down ? 300 : 2500, UINT32_MAX - 350 + t) == K::middle) {
            assert(scenario == 0 && duration >= 40 && duration < 500 + period);
            assert(t >= 200 + duration + 55);
            ++decisions;
          }
        }
        assert(decisions <= 1);
        if (scenario == 0 && duration >= 100 && duration <= 460) assert(decisions == 1);
      }
    }
  }
}
