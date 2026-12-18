#include <cassert>
#include "../src/passport_radio.h"

int main() {
  int reads = 0;
  auto matches = [&]() { ++reads; return true; };
  assert(!wifiKeepAssociation(false, true, matches));
  assert(!wifiKeepAssociation(true, false, matches));
  assert(reads == 0);
  assert(!wifiKeepAssociation(true, true, []() { return false; }));
  assert(wifiKeepAssociation(true, true, matches));
  assert(reads == 1);
  assert(wifiPolicyFrom(0) == WifiPolicy::on);
  assert(wifiPolicyFrom(1) == WifiPolicy::on);
  assert(wifiPolicyFrom(2) == WifiPolicy::off);
  assert(wifiPolicyFrom(255) == WifiPolicy::on);
  assert(wifiNeeded(WifiPolicy::on, true, true));
  assert(!wifiNeeded(WifiPolicy::on, true, false));
  assert(!wifiNeeded(WifiPolicy::on, false, true));
  assert(!wifiNeeded(WifiPolicy::off, true, true));
  assert(wifiCanRetry(WifiPolicy::on, true, true, false));
  assert(!wifiCanRetry(WifiPolicy::on, true, true, true));
  assert(!wifiCanRetry(WifiPolicy::off, true, true, false));
  assert(!wifiCanRetry(WifiPolicy::on, false, true, false));
  assert(!wifiCanRetry(WifiPolicy::on, true, false, false));
}
