#pragma once
#include <stdint.h>
#include "battery.h"

// FoloToy BSP, components/bsp/src/bsp_battery.c. The CW2017 estimates
// charge, it does not control the charger. Never replace a populated
// profile with one for a different cell.
template <class Bus> class PassportGauge {
  static constexpr uint8_t config = 0x08, alert = 0x0B, profile = 0x10;
  static constexpr uint8_t sleepMode = 0xF0, restart = 0x30, active = 0x00;
  static constexpr uint8_t updated = 0x80;
  Bus bus;
  bool ready = false;

  bool setMode(uint8_t mode) {
    if (!bus.write(config, restart)) return false;
    bus.wait(20);
    if (!bus.write(config, mode)) return false;
    bus.wait(10);
    return bus.read(config) == mode;
  }

  bool initialize(const uint8_t *cell) {
    const int mode = bus.read(config);
    if (mode != sleepMode && mode != restart && mode != active) return false;
    const int flags = bus.read(alert);
    if (flags < 0) return false;
    if (cell && !(flags & updated)) {
      // Resume an interrupted write only if all nonzero bytes match.
      for (unsigned i = 0; i < 80; ++i) {
        const int value = bus.read(profile + i);
        if (value < 0 || (value != 0 && value != cell[i])) return false;
      }
      if (mode != sleepMode && !setMode(sleepMode)) return false;
      for (unsigned i = 0; i < 80; ++i)
        if (!bus.write(profile + i, cell[i])) return false;
      for (unsigned i = 0; i < 80; ++i)
        if (bus.read(profile + i) != cell[i]) return false;
      if (!bus.write(alert, flags | updated) || bus.read(alert) != (flags | updated)) return false;
      return setMode(active);
    }
    return mode == active || setMode(active);
  }

public:
  int sample(const uint8_t *cell = nullptr) {
    if (!ready) ready = initialize(cell);
    if (!ready) return -1;
    const int voltage = bus.readPair(0x02);
    const int soc = bus.readPair(0x04);
    if (voltage < 0 || soc < 0) {
      ready = false;
      return -1;
    }
    const int percent = passportBatteryPercent(voltage & 0x3FFF, soc >> 8);
    if (percent < 0 && bus.read(config) != active) ready = false;
    return percent;
  }
};
