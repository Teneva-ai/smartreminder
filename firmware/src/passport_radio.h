#pragma once
#include <stdint.h>

// Only authenticated BLE traffic can put the backup radio to sleep.
// Debounce both directions to avoid restarting Wi-Fi on short dropouts.
class PassportRadio {
  bool connected = false;
  uint32_t changedAt = 0;
public:
  void reset(uint32_t now) {
    connected = false;
    changedAt = now;
  }
  bool wifiNeeded(uint32_t now, bool bleActive, bool wifiRunning) {
    if (connected != bleActive) {
      connected = bleActive;
      changedAt = now;
    }
    const uint32_t elapsed = now - changedAt;
    if (connected) return wifiRunning && elapsed < 2000;
    return wifiRunning || elapsed >= 8000;
  }
};
