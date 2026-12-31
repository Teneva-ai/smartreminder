#include "../src/passport_audio.h"
#include <cassert>
#include <cstring>
#include <initializer_list>

int main() {
  // Muted startup may have enough free heap without a single 8 KiB block.
  // Both formats keep 22 kB for DMA, the screen and active links.
  using Audio = PassportAudio;
  Audio audio;
  NotificationCue reference;
  reference.prepare();
  uint8_t extra[48000 - Audio::minimumRing];
  uint8_t *extension = nullptr;
  auto good = [&](unsigned size) {
    assert(size && size <= sizeof(extra));
    return extra;
  };
  for (bool stream : {true, false}) {
    assert(Audio::reserve(stream, 21999, 16000, extension, good) == 0);
    assert(Audio::reserve(stream, 22000, 4096, extension, good) == 8192 && !extension);
    assert(Audio::reserve(stream, 31000, 2048, extension, good) == 8192 && !extension);
    assert(Audio::reserve(stream, 64000, 6000, extension, good) >= 8192);
  }
  assert(Audio::reserve(true, 30191, 40000, extension, good) == 8192);
  assert(Audio::reserve(true, 30192, 10240, extension, good) == 16384);
  assert(Audio::reserve(true, 46575, 40000, extension, good) == 16384);
  assert(Audio::reserve(true, 46576, 26624, extension, good) == 32768);
  assert(Audio::reserve(false, 25040, 25000, extension, good) == 11232);

  // Include a muted first boot without a prepared tone. Exercise allocation
  // failures after the heap check, cancellation, wraparound and legacy clips.
  for (bool stream : {true, false}) {
    for (unsigned limit : {0U, 8192U, 24576U, 39808U}) {
      const unsigned size = Audio::reserve(stream, 80000, 52000, extension,
        [&](unsigned n) -> uint8_t * { return n <= limit ? good(n) : nullptr; });
      assert((size > Audio::minimumRing) == bool(extension));
      if (stream) assert(size == (limit < 8192 ? 8192U : limit < 24576 ? 16384U : 32768U));
      else if (limit == 39808) assert(size == 48000);
      audio.startCapture();
      SpeechBuffer queue;
      unsigned read = 0;
      const unsigned total = stream ? speechLimit : size;
      const unsigned stride = stream ? 32 : 64;
      for (unsigned i = 0; i < total; i += stride) {
        const unsigned end = i + stride > total ? total : i + stride;
        assert(queue.room(end, size));
        auto *out = audio.block(extension, i % size);
        for (unsigned j = i; j < end; ++j) out[j - i] = uint8_t(17 * j + j / size);
        queue.produced = end;
        while (end - read >= size || (end == total && read < end)) {
          const unsigned stop = end - read < speechChunk ? end : read + speechChunk;
          const auto *block = audio.block(extension, read % size);
          for (unsigned j = read; j < stop; ++j)
            assert(block[j - read] == uint8_t(17 * j + j / size));
          read = stop;
          queue.consumed = read;
        }
      }
      assert(read == total && !queue.failed);
      assert(!queue.room(read + size + 1, size) && queue.failed);
      audio.wipe(extension, size);
      for (unsigned i = 0; i < size; ++i) assert(*audio.block(extension, i) == 0);

      // Even an overwritten cache must never play back captured samples.
      std::memset(audio.block(extension, 0), 0xA5, Audio::minimumRing);
      const auto &cue = audio.playback();
      for (unsigned i = 0; i < cue.frames; ++i)
        assert(cue.sample(i) == reference.sample(i));
      assert(&cue == &audio.playback());
    }
  }
}
