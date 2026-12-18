#pragma once
#include <ArduinoJson.h>

// A new enterprise clock anchor is not a new credential. Compare the complete
// profile, including the CA, pin and identity, without rewriting the NVS copy.
inline bool wifiSameProfile(JsonDocument &saved, JsonObjectConst incoming) {
  if (incoming["auth"] == "wpa2-enterprise" && saved["unixTime"].is<uint64_t>())
    saved["unixTime"] = incoming["unixTime"];
  return !saved.overflowed() && saved.as<JsonObjectConst>() == incoming;
}
