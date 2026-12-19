#include "../src/note_view.h"
#include <cassert>
#include <initializer_list>

int main() {
  using A = NoteAction;
  assert(noteTap(false, -1) == A::previous);
  assert(noteTap(false, 1) == A::next);
  assert(noteTap(false, 0) == A::open);
  assert(noteTap(true, -1) == A::up);
  assert(noteTap(true, 1) == A::down);
  assert(noteTap(true, 0) == A::back);

  ReadingScroll scroll;
  assert(!scroll.fast && scroll.multiplier() == 2);
  scroll.start(100);
  assert(!scroll.due(2699) && scroll.due(2700));
  assert(scroll.step(2700, 0, 0) == 0);
  assert(scroll.step(5300, 0, 5) == 4);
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

  for (int scale : {2, 4}) {
    scroll.fast = scale == 4;
    assert(scroll.multiplier() == unsigned(scale));
    const int pixels = 2 * scale;
    scroll.start(0);
    assert(!scroll.due(2599) && scroll.due(2600));
    int offset = 0;
    for (int n = 0; n < 10; ++n) {
      const uint32_t now = 2600 + n * 65;
      assert(!scroll.due(now - 1) && scroll.due(now));
      offset += scroll.step(now, offset, 10 * pixels - offset);
    }
    assert(offset == 20 * scale);
    const uint32_t end = 2600 + 9 * 65;
    assert(!scroll.due(end + 2999) && scroll.due(end + 3000));
    assert(scroll.step(end + 3000, offset, 0) == -offset);
    assert(!scroll.due(end + 5599) && scroll.due(end + 5600));
    scroll.manual(10000);
    assert(!scroll.due(15499) && scroll.due(15500));
    assert(scroll.step(15500, 100, pixels - 1) == pixels - 1);
    assert(!scroll.due(18499) && scroll.due(18500));
  }
}
