#pragma once
#include <stdint.h>

enum class BatteryPower : uint8_t { unknown, usbHost, charging };

inline BatteryPower waveBatteryPower(int status2) {
  return status2 >= 0 && (status2 >> 5) == 1 ? BatteryPower::charging : BatteryPower::unknown;
}

// A negative reading is unavailable, never a substitute for a real 0%.
inline int waveBatteryPercent(int status, int percent) {
  return status >= 0 && (status & 0x08) && percent >= 0 && percent <= 100 ? percent : -1;
}

inline int passportBatteryPercent(uint16_t rawCell, int percent) {
  // CW2017 VCELL units are 312.5 uV. During startup both registers can
  // read zero. Require a plausible cell voltage before accepting SOC.
  return rawCell >= 8000 && rawCell <= 14400 && percent >= 0 && percent <= 100 ? percent : -1;
}
