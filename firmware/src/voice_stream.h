#pragma once
#include <stdint.h>
#include <atomic>

constexpr unsigned speechBytesPerSecond = 4000;
constexpr unsigned speechSeconds = 30;
constexpr unsigned speechLimit = speechBytesPerSecond * speechSeconds;
constexpr unsigned speechChunk = 1024;

// IMA ADPCM, low nibble first. Each recording starts at predictor/index zero.
struct SpeechEncoder {
  int predictor = 0, index = 0;
  uint8_t encode(int sample) {
    static constexpr int steps[] = {
      7,8,9,10,11,12,13,14,16,17,19,21,23,25,28,31,34,37,41,45,50,55,60,66,73,80,88,97,
      107,118,130,143,157,173,190,209,230,253,279,307,337,371,408,449,494,544,598,658,
      724,796,876,963,1060,1166,1282,1411,1552,1707,1878,2066,2272,2499,2749,3024,3327,
      3660,4026,4428,4871,5358,5894,6484,7132,7845,8630,9493,10442,11487,12635,13899,
      15289,16818,18500,20350,22385,24623,27086,29794,32767
    };
    static constexpr int changes[] = {-1,-1,-1,-1,2,4,6,8};
    int step = steps[index], delta = sample - predictor;
    uint8_t code = 0;
    if (delta < 0) { code = 8; delta = -delta; }
    int diff = step >> 3;
    for (int bit = 4; bit; bit >>= 1, step >>= 1) {
      if (delta >= step) { code |= bit; delta -= step; diff += step; }
    }
    predictor += code & 8 ? -diff : diff;
    if (predictor < -32768) predictor = -32768;
    if (predictor > 32767) predictor = 32767;
    index += changes[code & 7];
    if (index < 0) index = 0;
    if (index > 88) index = 88;
    return code;
  }
};

// One I2S writer, one UI reader. Release complete 1 KiB blocks only after the
// transport copied them. Never overwrite unsent audio on a slow connection.
struct SpeechBuffer {
  std::atomic<unsigned> produced{0}, consumed{0};
  std::atomic<bool> failed{false};
  void reset() { produced = 0; consumed = 0; failed = false; }
  bool room(unsigned end, unsigned capacity) {
    if (end - consumed.load() <= capacity) return true;
    failed = true;
    return false;
  }
};
