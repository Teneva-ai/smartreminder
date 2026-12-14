#include "../src/battery.h"
#include "../src/passport_gauge.h"
#include <cassert>
#include <cstring>

namespace {
uint8_t registers[128];
bool corrupt, missing;
unsigned writes, parameters;

struct Bus {
  int read(uint8_t reg) {
    if (missing) return -1;
    return registers[reg];
  }
  int readPair(uint8_t reg) {
    return missing ? -1 : registers[reg] * 256 + registers[reg + 1];
  }
  bool write(uint8_t reg, uint8_t value) {
    ++writes;
    if (reg >= 0x10) {
      assert(reg < 0x60 && registers[8] == 0xf0);
      ++parameters;
    }
    registers[reg] = corrupt && reg == 0x21 ? value ^ 1 : value;
    return true;
  }
  void wait(unsigned) {}
};

void reset() {
  std::memset(registers, 0, sizeof(registers));
  registers[8] = 0xf0;
  registers[11] = 20;
  registers[2] = 0x34;
  registers[4] = 76;
  writes = parameters = 0;
  corrupt = missing = false;
}
}

int main() {
  assert(waveBatteryPower(0x20) == BatteryPower::charging);
  assert(waveBatteryPower(0x3f) == BatteryPower::charging);
  assert(waveBatteryPower(-1) == BatteryPower::unknown);
  assert(waveBatteryPower(0x40) == BatteryPower::unknown);
  assert(waveBatteryPower(0) == BatteryPower::unknown);
  for (int percent = 0; percent <= 100; ++percent) {
    assert(waveBatteryPercent(0x08, percent) == percent);
    assert(waveBatteryPercent(0x28, percent) == percent);
    assert(passportBatteryPercent(12000, percent) == percent);
  }
  assert(waveBatteryPercent(0x20, 100) == -1);  // USB only
  assert(waveBatteryPercent(-1, 100) == -1);
  assert(waveBatteryPercent(0x08, -1) == -1);
  assert(waveBatteryPercent(0x08, 101) == -1);
  assert(passportBatteryPercent(0, 0) == -1);
  assert(passportBatteryPercent(7999, 55) == -1);
  assert(passportBatteryPercent(0xffff, 55) == -1);
  assert(passportBatteryPercent(12000, -1) == -1);
  assert(passportBatteryPercent(12000, 101) == -1);
  using Gauge = PassportGauge<Bus>;
  uint8_t cell[80];
  for (unsigned i = 0; i < sizeof(cell); ++i) cell[i] = i + 1;
  reset();
  missing = true;
  assert(Gauge().sample(cell) == -1 && writes == 0);
  reset();
  assert(Gauge().sample() == 76 && parameters == 0 && registers[8] == 0);
  reset();
  registers[0x30] = 0xaa;
  assert(Gauge().sample(cell) == -1 && writes == 0);
  reset();
  corrupt = true;
  assert(Gauge().sample(cell) == -1 && registers[11] == 20);
  reset();
  Gauge first;
  registers[4] = 255;
  assert(first.sample(cell) == -1 && parameters == 80);
  assert(std::memcmp(registers + 0x10, cell, sizeof(cell)) == 0);
  assert(registers[8] == 0 && registers[11] == 0x94);
  registers[4] = 88;
  writes = 0;
  assert(first.sample(cell) == 88 && writes == 0);
  assert(Gauge().sample(cell) == 88 && writes == 0);
  registers[8] = 0xf0;
  registers[0x11] = 0x42;
  assert(Gauge().sample(cell) == 88 && parameters == 80 && registers[0x11] == 0x42);
}
