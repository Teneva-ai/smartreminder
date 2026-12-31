#pragma once
#include <stdint.h>
#include <stddef.h>

// The ES8311 supplies 16-bit slots. The ES7210 places its most significant
// sample bits at the start of each 32-bit I2S slot.
inline int16_t voiceSample(int16_t sample) { return sample; }
inline int16_t voiceSample(int32_t sample) { return int16_t(uint32_t(sample) >> 16); }

struct VoiceRanges {
  int low[2] = {32767, 32767}, high[2] = {-32768, -32768};
  int span(unsigned slot) const { return high[slot] - low[slot]; }
  unsigned stronger() const { return span(1) > span(0) ? 1 : 0; }
};

template<class Word>
VoiceRanges voiceRanges(const Word *stereo, size_t frames) {
  VoiceRanges ranges;
  for (size_t i = 0; i < frames * 2; ++i) {
    const unsigned slot = i & 1;
    const int sample = voiceSample(stereo[i]);
    if (sample < ranges.low[slot]) ranges.low[slot] = sample;
    if (sample > ranges.high[slot]) ranges.high[slot] = sample;
  }
  return ranges;
}

inline unsigned voiceSlot(const int16_t *stereo, size_t frames) {
  return voiceRanges(stereo, frames).stronger();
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
