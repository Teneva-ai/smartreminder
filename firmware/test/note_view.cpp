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

  ReadingScroll scroll;
  scroll.start(100);
  assert(!scroll.due(2699) && scroll.due(2700));
  assert(scroll.step(2700, 0, 0) == 0);
  assert(scroll.step(5300, 0, 5) == 2);
  assert(!scroll.due(5364) && scroll.due(5365));
  scroll.manual(5365);
  scroll.manual(5500);
  assert(!scroll.due(10999) && scroll.due(11000));
  assert(scroll.step(11000, 4, 1) == 1);
  assert(!scroll.due(13999) && scroll.due(14000));
  assert(scroll.step(14000, 5, 0) == -5);
  assert(!scroll.due(16599) && scroll.due(16600));
  scroll.start(UINT32_MAX - 99);
  assert(!scroll.due(2499) && scroll.due(2500));
}
