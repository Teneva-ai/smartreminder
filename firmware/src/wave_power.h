#pragma once
#include <stdint.h>

// AXP2101 IRQ group 1. A short-press IRQ alone has no start time and
// may belong to the previous screen. Only clear the bits we consume.
namespace WavePower {
constexpr uint8_t down = 1 << 1, longPress = 1 << 2, tap = 1 << 3;
constexpr uint8_t mask = down | longPress | tap;
constexpr int fault = -1, notPolled = -2;
}
