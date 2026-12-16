#pragma once

enum class NoteAction { previous, next, open, up, down, back };

// Positions follow the on-screen cues, independent of panel rotation.
inline NoteAction noteTap(bool detail, int position) {
  if (position == 0) return detail ? NoteAction::back : NoteAction::open;
  if (position < 0) return detail ? NoteAction::up : NoteAction::previous;
  return detail ? NoteAction::down : NoteAction::next;
}
