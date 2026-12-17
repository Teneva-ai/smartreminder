#include <cassert>
#include <string>
#include "../src/wifi_profile.h"

int main() {
  JsonDocument next;
  auto match = [&](const std::string &saved) {
    std::string wire;
    serializeJson(next, wire);
    return wifiSameProfile(saved, wire, next.as<JsonObjectConst>());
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
}
