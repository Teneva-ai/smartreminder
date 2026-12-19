#include "../src/notification_cue.h"

#include <cassert>
#include <cstdlib>
#include <cstring>

int main() {
  NotificationCue cue;
  cue.prepare();
  assert(cue.sampleRate == 16000);
  assert(savedSoundLevel(0) == SoundLevel::muted);
  assert(savedSoundLevel(1) == SoundLevel::loud);
  assert(savedSoundLevel(255) == SoundLevel::muted);
  assert(nextSoundLevel(SoundLevel::muted) == SoundLevel::loud);
  assert(savedSoundLevel(2) == SoundLevel::soft);
  assert(nextSoundLevel(SoundLevel::loud) == SoundLevel::soft);
  assert(nextSoundLevel(SoundLevel::soft) == SoundLevel::quiet);
  assert(savedSoundLevel(3) == SoundLevel::quiet);
  assert(std::strcmp(soundLevelName(SoundLevel::quiet), "quiet") == 0);
  assert(nextSoundLevel(SoundLevel::quiet) == SoundLevel::muted);
  assert(savedSoundLevel(4) == SoundLevel::muted);
  constexpr size_t lead = 3200, tone = 1920, gap = 3328, trail = 1024;
  constexpr int low = 29490, high = 29500;
  assert(cue.frames == lead + tone * 2 + gap + trail);
  assert(cue.frames < cue.sampleRate);
  for (size_t i = 0; i < lead; ++i) assert(cue.sample(i) == 0);
  for (size_t i = 0; i < gap; ++i) assert(cue.sample(lead + tone + i) == 0);
  int peak = 0;
  int64_t energy = 0;
  int rising = 0;
  for (size_t i = 0; i < tone; ++i) {
    const int value = cue.sample(lead + i);
    energy += int64_t(value) * value;
    if (i && cue.sample(lead + i - 1) <= 0 && value > 0) ++rising;
    assert(cue.sample(lead + tone + gap + i) == value);
    if (std::abs(value) > peak) peak = std::abs(value);
  }
  assert(peak >= low && peak <= high);
  assert(rising == 141);
  assert(energy / tone > 17000 * 17000);
  for (size_t i = cue.frames - trail; i <= cue.frames; ++i) assert(cue.sample(i) == 0);
  bool previous = false;
  int bursts = 0;
  int16_t stereo[256], muted[256];
  int16_t soft[256], quiet[256];
  for (size_t start = 0; start < cue.frames; start += 128) {
    const size_t count = cue.frames - start < 128 ? cue.frames - start : 128;
    const bool signal = cue.renderStereo(stereo, start, count, SoundLevel::loud);
    assert(!cue.renderStereo(muted, start, count, SoundLevel::muted));
    assert(cue.renderStereo(soft, start, count, SoundLevel::soft) == signal);
    assert(cue.renderStereo(quiet, start, count, SoundLevel::quiet) == signal);
    for (size_t i = 0; i < count; ++i) {
      assert(stereo[2*i] == stereo[2*i+1]);
      assert(stereo[2*i] == cue.sample(start + i));
      assert(muted[2*i] == 0 && muted[2*i+1] == 0);
      assert(soft[2*i] == soft[2*i+1]);
      assert(soft[2*i] == stereo[2*i] / 2);
      assert(quiet[2*i] == quiet[2*i+1]);
      assert(quiet[2*i] == soft[2*i] / 2);
    }
    if (signal && !previous) {
      assert(start / 128 == (bursts ? lead + tone + gap : lead) / 128);
      ++bursts;
    }
    previous = signal;
  }
  assert(bursts == 2);
}
