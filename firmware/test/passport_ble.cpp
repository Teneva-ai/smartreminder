#include "../src/passport_ble.h"
#include <cassert>

int main() {
  PassportBleTiming timing;
  timing.advertise(0xfffffff0u);
  assert(timing.interval() == 32);
  assert(!timing.slowDown(29983));
  assert(timing.slowDown(29984));
  assert(timing.interval() == 874);
  assert(!timing.slowDown(60000));
  assert(!timing.enterIdle(60000));
  timing.authenticated(61000);
  assert(!timing.enterIdle(62499));
  assert(timing.enterIdle(62500));
  assert(!timing.enterIdle(64000));
  timing.authenticated(65000);
  timing.advertise(66000); // Dropped before switching to idle.
  assert(!timing.enterIdle(68000));
  assert(timing.interval() == 32);
  assert(timing.timeout(false, false) > 10000);
  assert(timing.timeout(true, false) == 6000);
  assert(timing.timeout(true, true) == 40000);
}
