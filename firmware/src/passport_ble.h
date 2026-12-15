#pragma once
#include <stdint.h>

// Advertising intervals use 0.625 ms units. Keep the fast window bounded
// when the paired computer is asleep or out of range.
class PassportBleTiming {
  uint32_t started = 0;
  bool fast = false, idlePending = false;
public:
  void advertise(uint32_t now) {
    fast = true;
    started = now;
    idlePending = false;
  }
  uint16_t interval() const { return fast ? 32 : 874; } // 20 / 546.25 ms
  bool slowDown(uint32_t now) {
    if (!fast || now - started < 30000) return false;
    fast = false;
    return true;
  }
  void authenticated(uint32_t now) {
    idlePending = true;
    started = now;
  }
  bool enterIdle(uint32_t now) {
    if (!idlePending || now - started < 1500) return false;
    idlePending = false;
    return true;
  }
  // Allow the Mac's 10 s GATT setup, then one bounded nonce/hello exchange.
  static uint32_t timeout(bool encrypted, bool active) {
    return active ? 40000 : encrypted ? 6000 : 11000;
  }
};
