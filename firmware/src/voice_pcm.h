#pragma once
#include <stdint.h>
#include <stddef.h>

// The Passport codec supplies mono audio. With stereo I2S DMA the other slot
// can be empty. A stuck slot has no range even if its DC value is nonzero.
inline unsigned voiceSlot(const int16_t *stereo, size_t frames) {
  int low[2] = {32767,32767}, high[2] = {-32768,-32768};
  for (size_t i = 0; i < frames * 2; ++i) {
    const unsigned slot = i & 1;
    if (stereo[i] < low[slot]) low[slot] = stereo[i];
    if (stereo[i] > high[slot]) high[slot] = stereo[i];
  }
  return high[1] - low[1] > high[0] - low[0] ? 1 : 0;
}

inline unsigned voiceMeter(unsigned peak) {
  if (peak < 96) return 0;
  unsigned level = 1;
  while (peak >= 192 && level < 9) { ++level; peak /= 2; }
  return level;
}

// G.711 mu-law, one byte per 8 kHz sample.
inline uint8_t voiceMuLaw(int sample) {
  const int mask = sample < 0 ? 0x7f : 0xff;
  if (sample < 0) sample = -sample;
  if (sample > 32635) sample = 32635;
  sample += 132;
  int exponent = 0;
  while (exponent < 7 && sample >= (256 << exponent)) ++exponent;
  return mask ^ ((exponent << 4) | ((sample >> (exponent + 3)) & 15));
}
