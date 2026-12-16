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
    keys.releaseTouch();
    assert(poll(220).key == key);
    assert(poll(230).key == K::released);
  }
  assert(!keys.touch(240, 180, 240));
  keys.touch(240, 45, 250);  // swipe from body must never approve
  keys.releaseTouch();
  assert(poll(260).key == K::released);
  keys.touch(240, 50, 270);
  keys.reset();              // approval arrived while touching the old screen
  poll(280);
  keys.releaseTouch();
  assert(poll(420).key == K::released);
  assert(keys.poll(false, true, false, 500, false).key == K::middle);
  poll(550, false, true);
  poll(600, false, true);
  poll(650);
  assert(poll(700).key == K::bottom);

  keys.touch(390, 60, 750);
  assert(poll(790, true).talk == T::none);
  assert(poll(860, true).talk == T::down);
  keys.releaseTouch();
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
    keys.releaseTouch();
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
}
