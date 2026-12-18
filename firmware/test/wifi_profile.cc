#include <cassert>
#include <string>
#include "../src/wifi_profile.h"

#include "../src/wifi_records.h"
#include <map>

struct MemoryStore {
  std::map<std::string, std::string> legacy;
  std::map<std::string, std::vector<uint8_t>> blobs;
  bool full = false;
  bool isKey(const char *key) { return legacy.count(key) || blobs.count(key); }
  std::string getString(const char *key, const char *fallback) {
    return legacy.count(key) ? legacy.at(key) : fallback;
  }
  size_t getBytesLength(const char *key) { return blobs.count(key) ? blobs.at(key).size() : 0; }
  size_t getBytes(const char *key, void *buffer, size_t size) {
    if (!size || getBytesLength(key) != size) return 0;
    memcpy(buffer, blobs.at(key).data(), size);
    return size;
  }
  size_t putBytes(const char *key, const uint8_t *bytes, size_t size) {
    if (full) return 0;
    blobs[key].assign(bytes, bytes + size);
    return size;
  }
};

int main() {
  JsonDocument next;
  auto match = [&](const std::string &saved) {
    JsonDocument previous;
    return !deserializeJson(previous, saved) && wifiSameProfile(previous, next.as<JsonObjectConst>());
  };
  const std::string personal = R"({"ssid":"Home","pass":"test-personal"})";
  assert(!deserializeJson(next, personal));
  assert(match(personal));
  next["pass"] = "another-test";
  assert(!match(personal));

  const std::string enterprise = R"({"ssid":"Office","auth":"wpa2-enterprise","unixTime":1750000000,"eap":{"method":"peap-mschapv2","identity":"id","username":"account","password":"test","caPem":"ca","serverSha256":"pin"}})";
  assert(!deserializeJson(next, enterprise));
  next["unixTime"] = 1850000000ULL;
  assert(match(enterprise));
  assert(!match(personal) && !match("") && !match(enterprise.substr(0, 80)));
  next["ssid"] = "Other";
  assert(!match(enterprise));
  for (const char *field : {"method", "identity", "username", "password", "caPem", "serverSha256"}) {
    assert(!deserializeJson(next, enterprise));
    next["unixTime"] = 1850000000ULL;
    next["eap"][field] = "changed";
    assert(!match(enterprise));
  }

  MemoryStore prefs;
  JsonDocument loaded;
  assert(!WifiRecords::read(prefs, 0, loaded));
  prefs.legacy = {{"ssid", "Home"}, {"pass", "test-personal"}};
#ifdef AGENTREMINDER_PASSPORT
  assert(!WifiRecords::read(prefs, 0, loaded));
#else
  assert(WifiRecords::read(prefs, 0, loaded) == 1 && loaded["ssid"] == "Home");
#endif
  prefs.legacy["wifi-config"] = enterprise;
  auto reboot = [&]() {
    WifiProfiles result;
    for (int i = 0; i < WifiProfiles::limit; ++i)
      result.order[i] = WifiRecords::read(prefs, i, loaded);
    return result;
  };
  WifiProfiles slots = reboot();
  assert(slots.count() == 1 && slots.newest() == 0);
  assert(!deserializeJson(next, personal));
  for (const char *name : {"Home", "咖啡馆", "Guest"}) {
    next["ssid"] = std::string(name);
    const int slot = slots.destination(-1);
    assert(WifiRecords::save(prefs, slots, slot, next.as<JsonObjectConst>()));
    slots = reboot();
    assert(slots.newest() == slot && WifiRecords::read(prefs, slot, loaded));
    assert(loaded["ssid"] == name && loaded["pass"] == "test-personal");
  }
  assert(slots.count() == 4 && slots.destination(-1) == 0);
  prefs.full = true;
  const auto original = prefs.blobs;
  next["pass"] = "replacement";
  assert(!WifiRecords::save(prefs, slots, 1, next.as<JsonObjectConst>()));
  assert(slots.newest() == 3 && prefs.blobs == original);
  assert(WifiRecords::read(prefs, 1, loaded) && loaded["pass"] == "test-personal");
  prefs.full = false;
  assert(!deserializeJson(next, enterprise));
  next["eap"]["password"] = "new-test";
  assert(WifiRecords::save(prefs, slots, 0, next.as<JsonObjectConst>()));
  slots = reboot();
  assert(slots.count() == 4 && slots.newest() == 0 && slots.destination(-1) == 1);
  assert(WifiRecords::read(prefs, 0, loaded) && wifiSameProfile(loaded, next.as<JsonObjectConst>()));
  assert(prefs.legacy.at("wifi-config") == enterprise);
  prefs.blobs["wifi-0"].resize(5);
  assert(!WifiRecords::read(prefs, 0, loaded));
  assert(reboot().count() == 3);
}
