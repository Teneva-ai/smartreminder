#pragma once
#include <stdint.h>

// A sync must still acknowledge storage. Only a changed profile or an
// unsuccessful association needs to tear down the current Wi-Fi session.
template<class Matches>
inline bool wifiKeepAssociation(bool configured, bool connected, Matches sameProfile) {
  return configured && connected && sameProfile();
}

// NVS values 0 (legacy automatic) and 1 (always) both allow Wi-Fi.
// Bluetooth and USB affect delivery preference, never radio power.
enum class WifiPolicy : uint8_t { on = 1, off = 2 };
inline WifiPolicy wifiPolicyFrom(uint8_t n) {
  return n == 2 ? WifiPolicy::off : WifiPolicy::on;
}
inline bool wifiNeeded(WifiPolicy mode, bool configured, bool paired) {
  return mode == WifiPolicy::on && configured && paired;
}

inline bool wifiCanRetry(WifiPolicy mode, bool configured, bool paired, bool online) {
  return wifiNeeded(mode, configured, paired) && !online;
}
