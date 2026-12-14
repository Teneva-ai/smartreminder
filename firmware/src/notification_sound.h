#pragma once
#include <stdint.h>

// Values 0 and 1 retain the existing NVS off/on preference.
enum class SoundLevel : uint8_t { muted = 0, loud = 1, soft = 2 };

inline SoundLevel savedSoundLevel(uint8_t value) {
#ifdef AGENTREMINDER_PASSPORT
  if (value == 2) return SoundLevel::soft;
#endif
  return value == 1 ? SoundLevel::loud : SoundLevel::muted;
}

inline SoundLevel nextSoundLevel(SoundLevel level) {
#ifdef AGENTREMINDER_PASSPORT
  if (level == SoundLevel::loud) return SoundLevel::soft;
#endif
  return level == SoundLevel::muted ? SoundLevel::loud : SoundLevel::muted;
}

inline const char *soundLevelName(SoundLevel level) {
  return level == SoundLevel::loud ? "loud" : level == SoundLevel::soft ? "soft" : "muted";
}

void notification_sound_init();
SoundLevel notification_sound_level();
bool notification_sound_enabled();
bool notification_sound_toggle();
void notification_sound_notify();
