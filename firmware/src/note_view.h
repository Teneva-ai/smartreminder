#pragma once
#include <stdint.h>

enum class NoteAction { previous, next, open, up, down, back };

// Positions follow the on-screen cues, independent of panel rotation.
inline NoteAction noteTap(bool detail, int position) {
  if (position == 0) return detail ? NoteAction::back : NoteAction::open;
  if (position < 0) return detail ? NoteAction::up : NoteAction::previous;
  return detail ? NoteAction::down : NoteAction::next;
}

// Shared by approvals, notification previews and details. Positive steps move
// down the text. At the end, return to the top after a reading pause.
class ReadingScroll {
  uint32_t nextAt = 0;
public:
  void start(uint32_t now) { nextAt = now + 2600; }
  void manual(uint32_t now) { nextAt = now + 5500; }
  bool due(uint32_t now) const { return int32_t(now - nextAt) >= 0; }

  int32_t step(uint32_t now, int32_t offset, int32_t remaining) {
    if (remaining <= 0) {
      start(now);
      return offset > 0 ? -offset : 0;
    }
    nextAt = now + (remaining <= 2 ? 3000 : 65);
    return remaining < 2 ? remaining : 2;
  }
};
