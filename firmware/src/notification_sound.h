#pragma once
#include <stdint.h>

// Values 0 and 1 retain the existing NVS off/on preference.
enum class SoundLevel : uint8_t { muted = 0, loud = 1, soft = 2, quiet = 3 };

inline SoundLevel savedSoundLevel(uint8_t value) {
  if (value == 3) return SoundLevel::quiet;
  if (value == 2) return SoundLevel::soft;
  return value == 1 ? SoundLevel::loud : SoundLevel::muted;
}

inline SoundLevel nextSoundLevel(SoundLevel level) {
  if (level == SoundLevel::loud) return SoundLevel::soft;
  if (level == SoundLevel::soft) return SoundLevel::quiet;
  return level == SoundLevel::muted ? SoundLevel::loud : SoundLevel::muted;
}

inline const char *soundLevelName(SoundLevel level) {
  if (level == SoundLevel::quiet) return "quiet";
  return level == SoundLevel::loud ? "loud" : level == SoundLevel::soft ? "soft" : "muted";
}

void notification_sound_init();
SoundLevel notification_sound_level();
bool notification_sound_enabled();
bool notification_sound_toggle();
void notification_sound_notify();

bool voiceStart(bool stream = false);
unsigned voiceProduced();
bool voiceOverflow();
// Both formats use aligned 1 KiB blocks. The last one can be shorter.
const uint8_t *voiceBlock(unsigned offset);
void voiceConsumed(unsigned end);
void voiceStop();
bool voiceReady();
unsigned voiceLevel();
bool voiceHasSignal();
unsigned voiceLength();
void voiceDiscard();
