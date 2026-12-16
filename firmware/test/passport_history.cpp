#include "../src/passport_history.h"
#include <cassert>
#include <vector>

struct Card {
  unsigned receivedAt, sequence;
  bool unread;
};

int main() {
  std::vector<Card> notes;
  assert(firstUnread(notes) == 0);
  assert(unreadCount(notes) == 0);
  for (unsigned i = 1; i <= 12; ++i)
    assert(insertRecent(notes, Card{i, 1, true}) == 0);
  assert(notes.size() == 10 && notes.front().receivedAt == 12 && notes.back().receivedAt == 3);
  assert(unreadCount(notes) == 10);
  assert(firstUnread(notes) == 0);
  notes[0].unread = false;
  assert(unreadCount(notes) == 9 && firstUnread(notes) == 1);
  // A delayed replay and a newer delivery in the same millisecond.
  assert(insertRecent(notes, Card{1, 2, false}) == 10);
  assert(notes.back().receivedAt == 3);
  assert(insertRecent(notes, Card{10, 2, false}) == 2);
  assert(notes[2].sequence == 2 && notes[3].sequence == 1 && notes.back().receivedAt == 4);
  assert(unreadCount(notes) == 8);
  notes[1].unread = false;
  assert(unreadCount(notes) == 7);
  assert(firstUnread(notes) == 3);
  for (auto &n : notes) n.unread = false;
  assert(firstUnread(notes) == 0);
  assert(notes.size() == 10 && unreadCount(notes) == 0);

  CardExposure<unsigned> visible;
  assert(!visible.due(1, 10));
  assert(!visible.due(1, 2009));
  assert(visible.due(1, 2010));
  assert(!visible.due(2, 2011));
  assert(!visible.due(1, 3900));  // A quick flip starts a fresh interval.
  visible.reset();               // Approval, Home or screen off.
  assert(!visible.due(1, 8000));
  assert(!visible.due(1, 9999));
  assert(visible.due(1, 10000));
  assert(!visible.due(3, UINT32_MAX - 99));
  assert(!visible.due(3, 1899));
  assert(visible.due(3, 1900));
}
