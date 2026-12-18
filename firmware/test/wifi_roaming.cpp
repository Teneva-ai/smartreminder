#include <cassert>
#include "../src/wifi_roaming.h"

int main() {
  WifiProfiles p;
  assert(p.count() == 0 && p.newest() == -1 && p.nextOrder() == 1);
  for (int i = 0; i < 4; ++i) {
    assert(p.destination(-1) == i);
    p.order[i] = p.nextOrder();
  }
  assert(p.count() == 4 && p.newest() == 3 && p.destination(-1) == 0);
  assert(p.destination(2) == 2);
  p.order[0] = p.nextOrder();
  assert(p.newest() == 0 && p.destination(-1) == 1);

  WifiTrial trial;
  const uint32_t start = UINT32_MAX - 500u;
  trial.start(start, true);
  assert(trial.check(start, true) == WifiResult::pending);
  assert(trial.check(start + 900, false) == WifiResult::pending);
  assert(trial.check(start + 1500, true) == WifiResult::pending);
  assert(trial.check(start + 2499, true) == WifiResult::pending);
  assert(trial.check(start + 2500, true) == WifiResult::saved);
  trial.start(100, true);
  assert(trial.check(200, 123) == WifiResult::pending);
  assert(trial.check(1200, 124) == WifiResult::pending);
  assert(trial.check(2200, 124) == WifiResult::saved);
  trial.start(100, false);
  assert(trial.check(9599, false) == WifiResult::pending);
  assert(trial.check(9600, false) == WifiResult::failed);
  trial.start(100, true);
  assert(trial.check(20000, true) == WifiResult::pending);
  assert(trial.check(20100, true) == WifiResult::failed);

  WifiRoaming r;
  assert(r.start(p, start) == 0);
  assert(!r.advance(p, start + 9999, false, false, false));
  assert(r.advance(p, start + 10000, false, false, false));
  assert(r.start(p, 11000) == 3);
  assert(!r.advance(p, 21000, false, false, true));
  assert(r.advance(p, 31000, false, false, true));
  assert(r.start(p, 31000) == 2);
  assert(!r.advance(p, 32000, true, true, false));
  assert(!r.advance(p, 400000, true, true, false));
  // Short loss and a new hello do not rotate credentials.
  assert(!r.advance(p, 401000, false, false, false));
  assert(!r.advance(p, 410000, true, true, false));
  assert(!r.advance(p, 454999, true, false, false));
  assert(r.advance(p, 455000, true, false, false));
  assert(r.start(p, 455000) == 0);
  assert(!r.advance(p, 456000, true, false, false));
  assert(!r.advance(p, 460000, true, true, false));
  assert(r.preferred == 0);

  // With two reachable APs and the Mac asleep, do one pass, then hold
  // the starting network for five minutes. An authenticated link ends it.
  p.order[0] = p.order[1] = 0;
  r.restart(-1);
  assert(r.start(p, 0) == 3);
  assert(!r.advance(p, 1, true, false, false));
  assert(r.advance(p, 45001, true, false, false));
  assert(r.start(p, 45001) == 2);
  assert(!r.advance(p, 45002, true, false, false));
  assert(r.advance(p, 90002, true, false, false));
  assert(r.start(p, 90002) == 3);
  assert(!r.advance(p, 90003, true, false, false));
  assert(!r.advance(p, 390002, true, false, false));
  assert(!r.advance(p, 390003, true, true, false));
  assert(!r.resting && r.current == 3);

  r.restart(-1);
  assert(r.start(p, 0) == 3);
  assert(r.advance(p, 10000, false, false, false));
  assert(r.start(p, 10000) == 2);
  // Only the second network exists. Keep it when the service is asleep.
  WifiRoaming nearby = r;
  assert(!nearby.advance(p, 10100, true, false, false));
  assert(!nearby.advance(p, 55100, true, false, false));
  assert(nearby.current == 2 && nearby.resting);
  assert(!nearby.advance(p, 355099, true, false, false));
  assert(nearby.advance(p, 355100, true, false, false));
  assert(nearby.start(p, 355100) == 3);
  assert(r.advance(p, 20000, false, false, false));
  assert(r.start(p, 49999) == -1);
  assert(r.start(p, 50000) == 3);
  p.order[2] = 0;
  assert(!r.advance(p, 50001, true, false, false));
  assert(!r.advance(p, 500000, true, false, false));
}
