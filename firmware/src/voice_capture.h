#pragma once
#include "voice_pcm.h"

// One instance per push-to-talk or legacy recording. The ADC runs at 16 kHz.
// Keep the same live microphone and filter history across DMA boundaries.
class VoiceCapture {
  int16_t history[64]{};
  uint64_t energy[16]{};
  unsigned next = 0;
  unsigned lane = 0;
  bool selected = false;

  int16_t decimate(int16_t a, int16_t b) {
    history[next] = a;
    history[next + 1] = b;
    const unsigned last = next + 1;
    next = (next + 2) & 63;
    // 47-tap Hamming-windowed half-band FIR, cutoff 4 kHz. Symmetric
    // Q15 coefficients, every other tap zero except the centre. The sum
    // of absolute weights is 54516, so even full-scale PCM fits int32_t.
    static constexpr int16_t weights[] = {
      -36, 48, -81, 139, -229, 359, -542, 805, -1201, 1873, -3348, 10397
    };
    int32_t sum = 16400 * history[(last - 23) & 63];
    for (unsigned i = 0; i < 12; ++i) {
      const int pair = history[(last - 2 * i) & 63] + history[(last - 46 + 2 * i) & 63];
      sum += weights[i] * pair;
    }
    const int sample = (sum + (sum < 0 ? -16384 : 16384)) / 32768;
    return sample < -32768 ? -32768 : sample > 32767 ? 32767 : int16_t(sample);
  }

public:
  static constexpr unsigned sampleRate = 16000;
  unsigned slot() const { return lane; }

  template<class Word, size_t N>
  void convert(const Word (&stereo)[N], int16_t (&out)[N / 4]) {
    static_assert(N % 32 == 0, "whole stereo and 16-frame analysis groups");
    const auto levels = voiceRanges(stereo, N / 2);
    // Ignore a stuck slot, including a nonzero DC value. Wait for activity
    // before committing. With two working mics, do not chase peak levels.
    if (!selected || !levels.span(lane)) {
      const unsigned candidate = levels.stronger();
      if (candidate != lane) {
        for (auto &value : history) value = 0;
        lane = candidate;
      }
      selected = levels.span(lane) != 0;
    }
    for (size_t i = 0; i < N / 4; ++i) {
      const int a = selected ? voiceSample(stereo[i * 4 + lane]) : 0;
      const int b = selected ? voiceSample(stereo[i * 4 + lane + 2]) : 0;
      energy[(i * 2) & 15] += a * a;
      energy[(i * 2 + 1) & 15] += b * b;
      out[i] = decimate(a, b);
    }
  }

  // Diagnose periodic gaps before the filter can smear an isolated sample
  // over its neighbours. Report only an aggregate, never sample values.
  unsigned strongestPairPercent() const {
    uint64_t total = 0, first = 0, second = 0;
    for (auto power : energy) {
      total += power;
      if (power > first) { second = first; first = power; }
      else if (power > second) second = power;
    }
    return total ? unsigned(100 * (first + second) / total) : 0;
  }
};
