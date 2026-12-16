#include "../src/note_view.h"
#include <cassert>

int main() {
  using A = NoteAction;
  assert(noteTap(false, -1) == A::previous);
  assert(noteTap(false, 1) == A::next);
  assert(noteTap(false, 0) == A::open);
  assert(noteTap(true, -1) == A::up);
  assert(noteTap(true, 1) == A::down);
  assert(noteTap(true, 0) == A::back);
}
