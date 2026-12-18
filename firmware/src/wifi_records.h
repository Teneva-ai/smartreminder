#pragma once
#include <ArduinoJson.h>
#include <cstring>
#include <vector>
#include "wifi_roaming.h"

// Store generation and credentials in the same atomic NVS blob. Keep the
// old single-profile keys readable for upgrades and firmware rollback.
namespace WifiRecords {
inline const char *key(int slot) {
  static const char *keys[] = {"wifi-0", "wifi-1", "wifi-2", "wifi-3"};
  static_assert(sizeof(keys) / sizeof(*keys) == WifiProfiles::limit, "Wi-Fi slot count");
  return keys[slot];
}

template<class Storage>
uint32_t read(Storage &prefs, int slot, JsonDocument &doc) {
  doc.clear();
  uint32_t order = 1;
  if (slot == 0 && !prefs.isKey(key(0))) {
    if (prefs.isKey("wifi-config")) {
      if (deserializeJson(doc, prefs.getString("wifi-config", ""))) return 0;
    } else {
#ifndef AGENTREMINDER_PASSPORT
      doc["ssid"] = prefs.getString("ssid", "");
      doc["pass"] = prefs.getString("pass", "");
#else
      return 0;
#endif
    }
  } else {
    const size_t size = prefs.getBytesLength(key(slot));
    if (size <= sizeof(order) || size > 8192 + sizeof(order)) return 0;
    std::vector<uint8_t> bytes(size);
    if (prefs.getBytes(key(slot), bytes.data(), size) != size) return 0;
    memcpy(&order, bytes.data(), sizeof(order));
    // const input forces the document to own its strings after bytes is released.
    const uint8_t *data = bytes.data() + sizeof(order);
    if (deserializeJson(doc, data, size - sizeof(order))) return 0;
  }
  const auto name = doc["ssid"].as<JsonString>();
  if (doc.overflowed() || !name.size() || name.size() > 32 || strlen(name.c_str()) != name.size()) return 0;
  if (doc["auth"] == "wpa2-enterprise") return doc["eap"].is<JsonObject>() ? order : 0;
  return doc["pass"].is<const char *>() ? order : 0;
}

template<class Storage>
bool save(Storage &prefs, WifiProfiles &profiles, int slot, JsonObjectConst verified) {
  const auto order = profiles.nextOrder();
  const size_t size = measureJson(verified);
  if (!order || !size || size > 8192) return false;
  std::vector<uint8_t> bytes(sizeof(order) + size);
  memcpy(bytes.data(), &order, sizeof(order));
  if (serializeJson(verified, bytes.data() + sizeof(order), size) != size ||
      prefs.putBytes(key(slot), bytes.data(), bytes.size()) != bytes.size()) return false;
  profiles.order[slot] = order;
  return true;
}
}
