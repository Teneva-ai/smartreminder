#include "../src/paired_macs.h"
#include "../src/notification_sound.h"
#include "../src/passport_history.h"
#include "../src/wifi_roaming.h"
#include <cassert>
#include <vector>
#include <string>
#include <map>

struct Storage {
  std::map<std::string, std::vector<uint8_t>> blobs;
  bool full = false;
  bool isKey(const char *key) { return blobs.count(key); }
  size_t getBytesLength(const char *key) { return blobs.at(key).size(); }
  size_t getBytes(const char *key, void *data, size_t n) {
    if (getBytesLength(key) != n) return 0;
    memcpy(data, blobs.at(key).data(), n);
    return n;
  }
  size_t putBytes(const char *key, const void *data, size_t n) {
    if (full) return 0;
    const auto *bytes = static_cast<const uint8_t *>(data);
    blobs[key].assign(bytes, bytes + n);
    return n;
  }
};

int main() {
  Storage prefs;
  PairedMacs saved;
  assert(saved.load(prefs) && saved.count == 0 && !saved.accepts(0, true));
  prefs.blobs["ble-key"].assign(32, 1);
  prefs.blobs["wifi-0"].assign(12, 0xaa);
  prefs.blobs["sound"] = {2}; // Existing low volume shares the pairing namespace.
  const auto legacy = prefs.blobs;
  assert(saved.load(prefs) && saved.active == 0 && saved.count == 1);
  auto next = saved;
  next.label(0, "Mac\nHome");
  assert(!strcmp(next.entries[0].name, "Mac Home"));
  next.label(0, "123456789012345678901234567890家");
  assert(strlen(next.entries[0].name) == 30);
  next.label(0, "Mac");
  uint8_t second[32]{2}, third[32]{3}, fourth[32]{4}, extra[32]{5};
  assert(!next.add(saved.entries[0].key, "Other"));
  assert(next.add(second, "Mac") && next.count == 2 && next.active == 1);
  assert(next.accepts(0, true) && !next.accepts(0, false) && next.accepts(1, false));
  prefs.full = true;
  assert(!saved.commit(prefs, next) && saved.count == 1 && prefs.blobs == legacy);
  prefs.full = false;
  assert(saved.commit(prefs, next));
  PairedMacs reboot;
  assert(reboot.load(prefs) && reboot.active == 1 && reboot.count == 2);
  assert(savedSoundLevel(prefs.blobs.at("sound").at(0)) == SoundLevel::soft);
  assert(!memcmp(reboot.entries[0].key, legacy.at("ble-key").data(), 32));
  assert(!memcmp(reboot.entries[1].key, second, 32));
  // One board can leave the office, join home Wi-Fi and authenticate the
  // first Mac. A live link or a manual selection prevents takeover.
  WifiProfiles profiles;
  profiles.order[0] = 1;
  profiles.order[1] = 2;
  WifiRoaming roam;
  assert(roam.start(profiles, 0) == 1);
  assert(roam.advance(profiles, 10000, false, false, false));
  assert(roam.start(profiles, 10000) == 0 && reboot.accepts(0, true));
  reboot.active = 0;
  assert(!roam.advance(profiles, 10001, true, true, false));
  assert(!reboot.accepts(1, false));
  reboot.cycle();
  assert(reboot.manual && reboot.active == 1 && !reboot.accepts(0, true));
  assert(saved.commit(prefs, reboot) && reboot.load(prefs) && reboot.manual);
  reboot.cycle();
  assert(reboot.manual && reboot.active == 0 && !reboot.accepts(1, true));
  reboot.cycle();
  assert(!reboot.manual && reboot.accepts(1, true));
  assert(reboot.add(third, "Office") && reboot.add(fourth, "Travel"));
  assert(!reboot.add(extra, "Extra") && reboot.count == 4);
  for (unsigned i = 0; i < 4; ++i) {
    reboot.cycle();
    assert(reboot.active == i && reboot.manual && reboot.accepts(i, false));
  }
  reboot.active = 1;
  reboot.forget();
  assert(reboot.count == 3 && !reboot.manual && !memcmp(reboot.entries[1].key, third, 32));
  const PairedMacs::Mac empty{};
  assert(!memcmp(&reboot.entries[3], &empty, sizeof(empty)));
  assert(reboot.add(extra, "Extra"));
  while (reboot.count) reboot.forget();
  assert(saved.commit(prefs, reboot));
  assert(reboot.load(prefs) && !reboot.count); // no resurrection from legacy
  assert(prefs.blobs["wifi-0"] == legacy.at("wifi-0"));
  assert(prefs.blobs.at("sound") == legacy.at("sound"));
  prefs.blobs["macs-v1"][0] = 8;
  assert(!reboot.load(prefs) && !reboot.count);
  prefs.blobs["macs-v1"].resize(9);
  assert(!reboot.load(prefs));

  struct Card { unsigned receivedAt; };
  using Notes = std::vector<Card>;
  MacHistory<Notes, 4> history;
  Notes current{{5}, {4}, {3}, {2}, {1}};
  history.change(current, 0, 1, false);
  assert(current.empty());
  for (unsigned i = 0; i < 7; ++i) current.push_back({20 - i});
  history.trim(current.size());
  history.change(current, 1, 0, false);
  assert(current.size() == 3 && current.back().receivedAt == 3);
  history.change(current, 0, 0, true);
  assert(current.size() == 7 && current.front().receivedAt == 20);
  history.change(current, 0, 0, true);
  assert(current.empty());
}
