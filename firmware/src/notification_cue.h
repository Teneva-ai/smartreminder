#pragma once
#include "notification_sound.h"

#include <cmath>
#include <stddef.h>
#include <stdint.h>

class NotificationCue {
public:
  static constexpr uint32_t sampleRate = 16000;
#ifdef AGENTREMINDER_PASSPORT
  static constexpr int peakAmplitude = 29500;
  static constexpr int frequency = 1175;
  // Keep I2S running after unmute and through both beeps. Each phase
  // is a whole number of 128-frame DMA blocks at 16 kHz.
  static constexpr size_t leadFrames = sampleRate * 200 / 1000;
  static constexpr size_t toneFrames = sampleRate * 120 / 1000;
  static constexpr size_t gapFrames = sampleRate * 208 / 1000;
  static constexpr size_t trailFrames = sampleRate * 64 / 1000;
  static constexpr size_t attackFrames = sampleRate * 4 / 1000;
  // Sustain each beep instead of fading from the very first sample.
  static constexpr size_t releaseFrames = sampleRate * 36 / 1000;
#else
  static constexpr int peakAmplitude = 1500;
  static constexpr int frequency = 784;
  // Give the Waveshare DAC time to settle after unmuting.
  static constexpr size_t leadFrames = sampleRate * 70 / 1000;
  static constexpr size_t toneFrames = sampleRate * 30 / 1000;
  static constexpr size_t gapFrames = sampleRate * 120 / 1000;
  static constexpr size_t trailFrames = 0;
  static constexpr size_t attackFrames = sampleRate * 5 / 1000;
  static constexpr size_t releaseFrames = sampleRate * 10 / 1000;
#endif
  static constexpr size_t secondStart = leadFrames + toneFrames + gapFrames;
  static constexpr size_t frames = secondStart + toneFrames + trailFrames;

  void prepare() {
    constexpr float radiansPerFrame = 6.2831853f * frequency / sampleRate;
    for (size_t frame = 0; frame < toneFrames; ++frame) {
      const float attack = frame < attackFrames ? float(frame) / attackFrames : 1.0f;
      const size_t left = toneFrames - frame;
      const float tail = left < releaseFrames ? float(left) / releaseFrames : 1.0f;
      toneSamples[frame] = int16_t(peakAmplitude * attack * tail * tail * sinf(radiansPerFrame * frame));
    }
  }

  int16_t sample(size_t frame) const {
    if (frame < leadFrames || frame >= secondStart + toneFrames) return 0;
    if (frame >= secondStart) return toneSamples[frame - secondStart];
    if (frame >= leadFrames + toneFrames) return 0;
    return toneSamples[frame - leadFrames];
  }

  // Report whether this block carries a tone so the worker can count
  // distinct bursts that made it through i2s_write.
  bool renderStereo(int16_t *stereo, size_t start, size_t count, SoundLevel level) const {
    bool signal = false;
    for (size_t i = 0; i < count; ++i) {
      const auto pcm = sample(start + i);
      const int16_t value = level == SoundLevel::muted ? 0 : level == SoundLevel::soft ? pcm / 2 : pcm;
      stereo[2 * i] = stereo[2 * i + 1] = value;
      if (value != 0) signal = true;
    }
    return signal;
  }

private:
  // Reuse the same samples for both notes without storing the silence in RAM.
  int16_t toneSamples[toneFrames];
};
