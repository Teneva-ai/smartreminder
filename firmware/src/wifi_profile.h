#pragma once
#include <ArduinoJson.h>

// A new enterprise clock anchor is not a new credential. Compare the complete
// profile, including the CA, pin and identity, without rewriting the NVS copy.
template<class Text>
inline bool wifiSameProfile(const Text &stored, const Text &serialized, JsonObjectConst incoming) {
  if (stored == serialized) return true;
  if (incoming["auth"] != "wpa2-enterprise") return false;
  JsonDocument saved;
  if (deserializeJson(saved, stored) || !saved["unixTime"].is<uint64_t>()) return false;
  saved["unixTime"] = incoming["unixTime"];
  return !saved.overflowed() && saved.as<JsonObjectConst>() == incoming;
}
