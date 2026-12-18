#pragma once
#include <stdint.h>
#include <string.h>

// A single NVS blob commits membership, selection and labels together. Names
// are display-only. Even two Macs with identical names have independent keys.
struct PairedMacs {
  static constexpr uint8_t limit = 4;
  struct Mac {
    uint8_t key[32];
    char name[33];
  };
  uint8_t count = 0;
  uint8_t active = 0;
  uint8_t manual = 0;
  Mac entries[limit]{};

  bool valid() const {
    if (count > limit || active >= (count ? count : 1) || manual > count || (manual && count < 2)) return false;
    for (unsigned i = 0; i < count; ++i) {
      if (entries[i].name[32]) return false;
      for (unsigned j = 0; j < i; ++j)
        if (!memcmp(entries[i].key, entries[j].key, 32)) return false;
    }
    return true;
  }

  template<class Store>
  bool load(Store &store) {
    PairedMacs saved;
    if (store.isKey("macs-v1")) {
      if (store.getBytesLength("macs-v1") != sizeof(saved) ||
          store.getBytes("macs-v1", &saved, sizeof(saved)) != sizeof(saved) || !saved.valid()) return false;
    } else if (store.isKey("ble-key")) {
      if (store.getBytesLength("ble-key") != 32 || store.getBytes("ble-key", saved.entries[0].key, 32) != 32)
        return false;
      saved.count = 1;
    }
    *this = saved;
    return true;
  }

  template<class Store>
  bool commit(Store &store, const PairedMacs &next) {
    if (!next.valid() || store.putBytes("macs-v1", &next, sizeof(next)) != sizeof(next)) return false;
    *this = next;
    return true;
  }

  bool add(const uint8_t *key, const char *name) {
    if (count >= limit) return false;
    for (unsigned i = 0; i < count; ++i) if (!memcmp(key, entries[i].key, 32)) return false;
    active = count++;
    manual = 0;
    memcpy(entries[active].key, key, 32);
    label(active, name);
    return true;
  }

  void label(unsigned slot, const char *name) {
    // Leave room for NUL and avoid partial UTF-8 characters on small screens.
    size_t n = strnlen(name, 32);
    while (n && (uint8_t(name[n]) & 0xc0) == 0x80) --n;
    char *out = entries[slot].name;
    for (size_t i = 0; i < n; ++i) out[i] = uint8_t(name[i]) < 32 ? ' ' : name[i];
    out[n] = 0;
  }

  // Auto -> next Mac -> ... -> Auto. Manual selection holds even if a
  // previously connected Mac keeps trying over Bluetooth, Wi-Fi or USB.
  void cycle() {
    if (count < 2) return;
    if (manual == count) { manual = 0; return; }
    active = (active + 1) % count;
    ++manual;
  }

  void forget() {
    if (!count) return;
    for (unsigned i = active + 1; i < count; ++i) entries[i - 1] = entries[i];
    entries[--count] = Mac{};
    if (active >= count) active = 0;
    manual = 0;
  }

  bool accepts(unsigned slot, bool idle) const {
    return slot < count && (slot == active || (!manual && idle));
  }
};
static_assert(sizeof(PairedMacs) == 263, "Keep the v1 NVS layout stable");
