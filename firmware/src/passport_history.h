#pragma once
#include <stddef.h>
#include <stdint.h>

constexpr size_t passportHistoryLimit = 10;

template <typename Notes>
unsigned unreadCount(const Notes &notes) {
  unsigned count = 0;
  for (const auto &note : notes)
    if (note.unread) ++count;
  return count;
}

// Reconnect traffic can arrive behind a newer live card. Limit only local
// storage, never send a dismissal for an item that falls out of this window.
template <typename Notes, typename Note>
size_t insertRecent(Notes &notes, const Note &item) {
  auto pos = notes.begin();
  if (item.receivedAt) {
    while (pos != notes.end() && (pos->receivedAt > item.receivedAt ||
           (pos->receivedAt == item.receivedAt && pos->sequence > item.sequence))) ++pos;
  }
  const size_t index = pos - notes.begin();
  if (index < passportHistoryLimit) {
    if (notes.size() == passportHistoryLimit) notes.pop_back();
    notes.insert(notes.begin() + index, item);
  }
  return index;
}

template <typename Notes>
size_t firstUnread(const Notes &notes) {
  for (size_t i = 0; i < notes.size(); ++i)
    if (notes[i].unread) return i;
  return 0;
}

// A replay may shift the visible card's index without interrupting its display.
template <typename Id>
class CardExposure {
  Id id{};
  uint32_t since = 0;
public:
  void reset() { id = Id{}; }
  bool due(const Id &visible, uint32_t now) {
    if (id != visible) {
      id = visible;
      since = now;
      return false;
    }
    return uint32_t(now - since) >= 2000;
  }
};

// Keep inactive cards out of the active Mac's voice, read and dismissal
// paths. Share the existing ten-card RAM budget on the non-PSRAM board.
template<class Notes, unsigned Slots>
struct MacHistory {
  Notes inactive[Slots];
  void change(Notes &current, unsigned from, unsigned to, bool forget) {
    if (forget) {
      for (unsigned i = from; i + 1 < Slots; ++i) inactive[i].swap(inactive[i + 1]);
      Notes{}.swap(inactive[Slots - 1]);
      Notes{}.swap(current);
    } else current.swap(inactive[from]);
    current.swap(inactive[to]);
  }

  void trim(size_t used) {
    size_t total = used;
    for (const auto &list : inactive) total += list.size();
    while (total > passportHistoryLimit) {
      Notes *oldest = nullptr;
      for (auto &list : inactive)
        if (!list.empty() && (!oldest || list.back().receivedAt < oldest->back().receivedAt)) oldest = &list;
      if (!oldest) break;
      oldest->pop_back();
      if (oldest->empty()) Notes{}.swap(*oldest);
      --total;
    }
  }
};
