#pragma once
#include "notification_cue.h"
#include "voice_stream.h"
#include <new>
#include <string.h>

// Only the audio worker switches between tones and recording. The UI
// reads published blocks and clears the buffer once the worker is done.
class PassportAudio {
public:
  static constexpr unsigned minimumRing = 8 * speechChunk;
  static constexpr unsigned headroom = 22000;

  // Reuse the tone cache for the first 8 KiB of either recording format.
  // Request only the extension from the heap. Leave space for DMA, the
  // display and both radios, including a contiguous block for transport.
  template<class Allocate>
  static unsigned reserve(bool stream, unsigned available, unsigned largest,
                          uint8_t *&extension, Allocate allocate) {
    extension = nullptr;
    if (available < headroom) return 0;
    unsigned room = largest > 2048 ? largest - 2048 : 0;
    if (room > available - headroom) room = available - headroom;
    if (room > 48000 - minimumRing) room = 48000 - minimumRing;
    unsigned size = stream ? 4 * minimumRing : minimumRing + room;
    while (size > minimumRing) {
      if (size - minimumRing <= room) {
        extension = static_cast<uint8_t *>(allocate(size - minimumRing));
        if (extension) return size;
      }
      if (stream) size /= 2;
      else size = minimumRing + (size - minimumRing) / 2;
    }
    return minimumRing;
  }

  const NotificationCue &playback() {
    if (!tone) {
      tone = new (storage) NotificationCue;
      tone->prepare();
    }
    return *tone;
  }

  void startCapture() {
    if (tone) {
      tone->~NotificationCue();
      tone = nullptr;
    }
  }

  // The split falls on both a DMA boundary and a transport boundary.
  uint8_t *block(uint8_t *extension, unsigned offset) {
    if (offset < minimumRing) return storage + offset;
    return extension + (offset - minimumRing);
  }

  void wipe(uint8_t *extension, unsigned capacity) {
    memset(storage, 0, sizeof(storage));
    if (extension) memset(extension, 0, capacity - minimumRing);
  }

private:
  static_assert(sizeof(NotificationCue) <= minimumRing, "cue must fit in audio storage");
  alignas(NotificationCue) uint8_t storage[minimumRing];
  NotificationCue *tone = nullptr;
};
