#include "../src/voice_capture.h"
#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstdint>
#include <initializer_list>

constexpr unsigned rate = 16000;
constexpr double tau = 6.283185307179586;

// A tone above 4 kHz folds into the speech band unless filtering happens
// before the 2:1 reduction. Sweep across DMA boundaries, including the seam.
double gain(unsigned hz) {
  VoiceCapture input;
  double in = 0, out = 0;
  for (unsigned block = 0; block < 64; ++block) {
    int32_t stereo[256];
    for (unsigned i = 0; i < 128; ++i) {
      int v = int(std::lround(12000 * std::sin(tau * hz * (block * 128 + i) / rate)));
      stereo[2*i] = (i & 1) ? 0xffff : 0;  // Low bits only, no voice
      stereo[2*i+1] = v * 65536;
      if (block) in += v * v;
    }
    int16_t samples[64];
    input.convert(stereo, samples);
    if (block) for (int v : samples) out += v * v;
  }
  return std::sqrt(2 * out / in);
}

int main() {
  static_assert(VoiceCapture::sampleRate == rate, "capture clock");
  static_assert(sizeof(VoiceCapture) < 384, "keep both boards' audio stack bounded");
  for (unsigned hz = 100; hz <= 3400; hz += 100) {
    const double ratio = gain(hz);
    assert(ratio > 0.99 && ratio < 1.01);
  }
  for (unsigned hz = 4600; hz < 8000; hz += 100) assert(gain(hz) < 0.004);
  std::printf("Voice conversion gains at 3400, 4600, 6000 Hz: %.2f, %.2f, %.2f dB\n",
              20*std::log10(gain(3400)), 20*std::log10(gain(4600)), 20*std::log10(gain(6000)));

  // Both codec layouts, both active slots. Other lane stuck at full DC,
  // and all bottom 16 bits of the 32-bit words deliberately nonzero.
  for (unsigned active : {0u, 1u}) {
    VoiceCapture compact, wide;
    for (int block = 0; block < 20; ++block) {
      int16_t frame[256], a[64], b[64];
      int32_t words[256];
      for (int i = 0; i < 256; ++i) {
        frame[i] = (unsigned(i) % 2 == active) ? int16_t((i * 827 + block * 173) % 55000 - 27500) : -32768;
        words[i] = int32_t(frame[i]) * 65536 + 0xffff;
      }
      compact.convert(frame, a);
      // One C3 read spans two S3 reads. The FIR state must cross that seam.
      for (int half = 0; half < 2; ++half) {
        int32_t part[128];
        int16_t chunk[32];
        for (int i = 0; i < 128; ++i) part[i] = words[half * 128 + i];
        wide.convert(part, chunk);
        for (int i = 0; i < 32; ++i) b[half * 32 + i] = chunk[i];
      }
      for (int i = 0; i < 64; ++i) assert(a[i] == b[i]);
      assert(compact.slot() == active && wide.slot() == active);
    }
  }

  // An empty start must not lock an unconnected lane. Two microphones with
  // alternating peaks should not switch on every block.
  VoiceCapture capture;
  int16_t raw[256]{}, dst[64];
  capture.convert(raw, dst);
  for (int v : dst) assert(v == 0);
  for (int k = 0; k < 12; ++k) {
    for (int i = 0; i < 128; ++i) {
      raw[2*i] = (k == 0) ? 0 : int16_t((k & 1 ? 90 : 75) * (i%16-8));
      raw[2*i+1] = int16_t(80 * (i%16-8));
    }
    capture.convert(raw, dst);
    assert(capture.slot() == 1);
  }

  // The old recording's 1-in-16 and 2-in-16 pattern must be observable
  // before interpolation by the low-pass filter. Don't retain audio.
  for (unsigned live : {1u, 2u, 16u}) {
    VoiceCapture probe;
    for (int k = 0; k < 30; ++k) {
      for (int i = 0; i < 128; ++i) {
        raw[2*i] = (unsigned(i) % 16 < live) ? ((i & 16) ? -32768 : 32767) : 0;
        raw[2*i+1] = 0;
      }
      probe.convert(raw, dst);
    }
    assert(probe.strongestPairPercent() == (live == 16 ? 12 : 100));
  }
  // Each recording starts without the previous clip's FIR state.
  VoiceCapture clean;
  int16_t empty[256]{};
  clean.convert(empty, dst);
  for (int v : dst) assert(v == 0);
  assert(clean.strongestPairPercent() == 0);
}
