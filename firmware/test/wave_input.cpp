#include "../src/wave_input.h"
#include <cassert>

int main() {
  using K = PassportKey;
  using T = TalkGesture;
  WaveInput keys;
  auto poll = [&](unsigned ms, bool talk = false, bool plus = false) {
    return keys.poll(false, false, plus, ms, talk);
  };
  poll(0);
  for (auto key : {K::top, K::middle, K::bottom}) {
    assert(keys.touch(WaveInput::center(key), 50, 200));
    keys.releaseTouch(220);
    assert(poll(220).key == key);
    assert(poll(230).key == K::released);
  }
  assert(!keys.touch(240, 180, 240));
  keys.touch(240, 45, 250);  // swipe from body must never approve
  keys.releaseTouch(260);
  assert(poll(260).key == K::released);
  keys.touch(240, 50, 270);
  keys.reset();              // approval arrived while touching the old screen
  poll(280);
  keys.releaseTouch(420);
  assert(poll(420).key == K::released);
  assert(keys.poll(false, WavePower::tap, false, 500, false).key == K::middle);
  poll(550, false, true);
  poll(600, false, true);
  poll(650);
  assert(poll(700).key == K::bottom);

  keys.touch(390, 60, 750);
  assert(poll(790, true).talk == T::none);
  assert(poll(860, true).talk == T::down);
  keys.releaseTouch(900);
  assert(poll(900, true).talk == T::none);
  assert(poll(1010, true).talk == T::up);
  assert(poll(1020, true).talk == T::none);
  for (bool lost : {false, true}) {
    keys.reset();
    poll(1020);
    keys.touch(390, 60, 1200);
    assert(poll(1310, true).talk == T::down);
    if (lost) keys.cancelTouch(); // I2C failure or multiple contacts
    else keys.touch(390, 160, 1350);
    keys.releaseTouch(1400);
    assert(poll(1400, true).talk == T::cancel);
    assert(poll(1500, true).talk == T::none);
  }
  poll(1800, true, true);
  assert(poll(1850, true, true).talk == T::down);
  poll(1900, true);
  poll(1950, true, true); // bounce
  assert(poll(2000, true).talk == T::none);
  assert(poll(2110, true).talk == T::up);
  poll(2150, true, true); // already held during screen change
  assert(poll(2900, true, true).talk == T::none);
  poll(2910, true);
  assert(poll(3000, true).key == K::released);

  auto card = [&](unsigned now, int power = 0, bool plus = false) {
    return keys.poll(false, power, plus, now, false, true).key;
  };
  keys.reset();
  assert(card(3100) == K::released);
  keys.touch(240, 50, 3170); // Starts before arming, ends afterwards.
  assert(card(3230) == K::released);
  keys.releaseTouch(3250);
  assert(card(3250) == K::released);
  assert(card(3300, WavePower::tap) == K::released);
  assert(card(3400, WavePower::down) == K::released && keys.middlePressed());
  assert(card(3490, WavePower::tap) == K::middle && !keys.middlePressed());
  assert(card(3495, WavePower::tap) == K::released);
  assert(card(3600, WavePower::down) == K::released);
  keys.reset();
  assert(card(3610) == K::released);
  assert(card(3740) == K::released);
  assert(card(3750, WavePower::tap) == K::released);
  assert(card(3800, WavePower::down) == K::released);
  assert(card(3830, WavePower::fault) == K::released);
  assert(card(3910, WavePower::tap) == K::released);
  assert(card(4000) == K::released);
  assert(card(4010, WavePower::down) == K::released);
  assert(card(4510, WavePower::tap) == K::released);
  assert(card(4600, WavePower::down | WavePower::tap) == K::released);
  keys.touch(240, 50, 4700);
  assert(keys.middlePressed());
  keys.releaseTouch(4780);
  assert(card(4780) == K::middle);
  keys.touch(240, 50, 4800);
  keys.releaseTouch(5400);
  assert(card(5400) == K::released);
  keys.touch(240, 50, 5500);
  keys.touch(390, 50, 5510);
  keys.releaseTouch(5550);
  assert(card(5550) == K::released);
  keys.touch(240, 50, 5600);
  keys.releaseTouch(5690);
  assert(card(5690, 0, true) == K::released);
  assert(card(5700) == K::released);
  assert(card(5830) == K::released);
  assert(card(5850, WavePower::down) == K::released);
  keys.touch(240, 50, 5870);
  keys.releaseTouch(5910);
  assert(card(5910, WavePower::tap) == K::released);

  keys.reset();
  assert(card(6000) == K::released);
  assert(card(6130, WavePower::notPolled) == K::released);
  assert(card(6150, WavePower::down) == K::released);
  assert(card(6250, WavePower::tap) == K::released);
  assert(card(6300) == K::released);
  assert(card(6350, WavePower::down) == K::released);
  assert(card(6380, WavePower::notPolled) == K::released && keys.middlePressed());
  assert(card(6400, WavePower::longPress) == K::released);
  assert(card(6410) == K::released);
  assert(card(6600, WavePower::tap) == K::released);
}
