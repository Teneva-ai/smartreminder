#include "wifi_transport.h"
#include <WiFi.h>
#include <ESPmDNS.h>
#include <Preferences.h>
#include <mbedtls/gcm.h>
#include <mbedtls/md.h>
#include <atomic>
#include <vector>
#include "ble_transport.h"
#include "enterprise_wifi.h"
#include "wifi_profile.h"
#include "wifi_records.h"
#include "ui_language.h"
#include <sys/time.h>

namespace {
constexpr size_t nonceSize = 16, tagSize = 16, maxMessage = 16384;
WiFiServer server(47322);
WiFiClient client;
WifiMessage receiveMessage;
void (*linkClosed)();
String hostname;
bool listening, mdnsUp, encrypted, authenticated;
WifiPolicy mode = WifiPolicy::on;
bool running, enterpriseNetwork;
WifiProfiles profiles;
WifiRoaming roam;
WifiTrial trial;
JsonDocument candidate;
int trialSlot = -1;
bool rewrite;
bool serviceHello;
volatile uint16_t disconnectReason;
std::atomic<bool> gotAddress{false};
uint64_t savedClock;
uint32_t lastPacket;
uint64_t sent, received;
uint8_t txKey[32], rxKey[32];
std::vector<uint8_t> input, output;
size_t outputOffset;

void closeLink() {
  client.stop();
  encrypted = authenticated = serviceHello = false;
  sent = received = 0;
  input.clear(); output.clear(); outputOffset = 0;
  memset(txKey, 0, sizeof(txKey)); memset(rxKey, 0, sizeof(rxKey));
  if (linkClosed) linkClosed();
}

bool queueFrame(const uint8_t *bytes, size_t size) {
  if (output.size() - outputOffset + size + 2 > 2 * maxMessage) { closeLink(); return false; }
  if (outputOffset) { output.erase(output.begin(), output.begin() + outputOffset); outputOffset = 0; }
  output.push_back(size >> 8); output.push_back(size & 255);
  output.insert(output.end(), bytes, bytes + size);
  return true;
}

void counterNonce(uint64_t counter, uint8_t (&nonce)[12]) {
  memset(nonce, 0, sizeof(nonce));
  for (int i = 11; i >= 4; --i) { nonce[i] = counter & 255; counter >>= 8; }
}

bool derive(const char *direction, const uint8_t *host, const uint8_t *device, uint8_t *out) {
  uint8_t root[32], message[80];
  if (!ble_copy_key(root)) return false;
  size_t n = snprintf(reinterpret_cast<char *>(message), sizeof(message), "agentreminder-wifi-v1:%s:", direction);
  memcpy(message + n, host, nonceSize); memcpy(message + n + nonceSize, device, nonceSize);
  const bool ok = mbedtls_md_hmac(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), root, sizeof(root), message, n + 2 * nonceSize, out) == 0;
  memset(root, 0, sizeof(root));
  return ok;
}

bool readFrame(const uint8_t *bytes, size_t size) {
  if (!encrypted) {
    uint8_t nonce[nonceSize]; esp_fill_random(nonce, sizeof(nonce));
    encrypted = derive("c2d", bytes, nonce, rxKey) && derive("d2c", bytes, nonce, txKey);
    return encrypted && queueFrame(nonce, sizeof(nonce));
  }
  const size_t length = size - tagSize;
  std::vector<uint8_t> plain(length + 1, 0);
  uint8_t nonce[12]; counterNonce(received, nonce);
  mbedtls_gcm_context ctx; mbedtls_gcm_init(&ctx);
  int result = mbedtls_gcm_setkey(&ctx, MBEDTLS_CIPHER_ID_AES, rxKey, 256);
  if (!result) result = mbedtls_gcm_auth_decrypt(&ctx, length, nonce, sizeof(nonce), nullptr, 0, bytes + length, tagSize, bytes, plain.data());
  mbedtls_gcm_free(&ctx);
  if (result) return false;
  ++received; authenticated = true; lastPacket = millis();
  receiveMessage(String(reinterpret_cast<const char *>(plain.data())));
  return true;
}

void stopWifi() {
  if (!running) return;
  closeLink();
  if (mdnsUp) MDNS.end();
  if (listening) server.end();
  mdnsUp = listening = false;
  WiFi.setAutoReconnect(false);
  if (enterpriseNetwork) enterprise_clear();
  WiFi.disconnect(true);
  running = false;
}

bool hasAddress() {
  if (!running || !gotAddress || WiFi.status() != WL_CONNECTED) return false;
  const IPAddress ip = WiFi.localIP();
  return ip[0] && ip[0] != 127 && ip[0] < 224 && !(ip[0] == 169 && ip[1] == 254);
}

bool serviceOnline() {
  return serviceHello && authenticated && millis() - lastPacket < 40000UL;
}

void connectWifi(JsonObjectConst config) {
  const char *ssid = config["ssid"] | "";
  if (!ssid[0]) return;
  gotAddress = false;
  WiFi.persistent(false);
  if (!WiFi.mode(WIFI_STA)) return;
  running = true;
  WiFi.setHostname(hostname.c_str());
  WiFi.setSleep(true);
  WiFi.setAutoReconnect(true);
  enterpriseNetwork = config["auth"] == "wpa2-enterprise";
  enterprise_clear();
  wifi_set_time(std::max(savedClock, config["unixTime"] | uint64_t(0)));
  if (enterpriseNetwork) enterprise_begin(config);
  else WiFi.begin(ssid, config["pass"] | "");
}

void startSaved(uint32_t now) {
  const int slot = roam.start(profiles, now);
  if (slot < 0) return;
  Preferences prefs;
  if (!prefs.begin("ar", true)) return;
  JsonDocument doc;
  const bool valid = WifiRecords::read(prefs, slot, doc);
  prefs.end();
  if (valid) connectWifi(doc.as<JsonObjectConst>());
}

void startTrial(bool extended) {
  stopWifi();
  disconnectReason = 0;
  trial.start(millis(), extended);
  connectWifi(candidate.as<JsonObjectConst>());
}

void pollTrial(uint32_t now) {
  const bool matched = hasAddress() && WiFi.SSID() == candidate["ssid"].as<const char *>();
  WifiResult result = trial.check(now, matched ? uint32_t(WiFi.localIP()) : 0);
  if (result == WifiResult::pending) return;
  if (result == WifiResult::saved && rewrite) {
    Preferences prefs;
    if (!prefs.begin("ar", false) ||
        !WifiRecords::save(prefs, profiles, trialSlot, candidate.as<JsonObjectConst>()))
      result = WifiResult::storage;
    prefs.end();
  }
  candidate.clear();
  if (result == WifiResult::saved) {
    roam.restart(trialSlot);
    roam.start(profiles, now);
  } else {
    stopWifi();
    roam.restart(roam.current >= 0 ? roam.current : roam.preferred);
  }
  trialSlot = -1;
  wifi_verified(result);
}
}

void wifi_init(const String &id, WifiMessage receive, void (*disconnected)()) {
  hostname = "agentreminder-" + id; hostname.toLowerCase();
  receiveMessage = receive; linkClosed = disconnected;
  WiFi.onEvent([](WiFiEvent_t, WiFiEventInfo_t info) {
    gotAddress = false;
    disconnectReason = info.wifi_sta_disconnected.reason;
  }, ARDUINO_EVENT_WIFI_STA_DISCONNECTED);
  WiFi.onEvent([](WiFiEvent_t, WiFiEventInfo_t) { gotAddress = true; }, ARDUINO_EVENT_WIFI_STA_GOT_IP);
  Preferences prefs;
  if (prefs.begin("ar", true)) {
    mode = wifiPolicyFrom(prefs.getUChar("wifi-mode", 0));
    JsonDocument doc;
    for (int i = 0; i < WifiProfiles::limit; ++i)
      profiles.order[i] = WifiRecords::read(prefs, i, doc);
    savedClock = prefs.getULong64("wifi-clock", 0);
    prefs.end();
  }
}

void wifi_set_time(uint64_t seconds) {
  if (seconds < 1704067200ULL || seconds > 4102444800ULL) return;
  const time_t now = time(nullptr);
  if (seconds > uint64_t(now > 0 ? now : 0)) {
    const timeval value{static_cast<time_t>(seconds), 0}; settimeofday(&value, nullptr);
  }
  if (seconds > savedClock + 86400ULL) {
    Preferences prefs;
    if (prefs.begin("ar", false)) { prefs.putULong64("wifi-clock", seconds); prefs.end(); savedClock = seconds; }
  }
}

void wifi_status(JsonObject result) {
  result["configured"] = wifi_configured();
  result["profiles"] = profiles.count();
  result["checking"] = wifi_verifying();
  result["service"] = hasAddress() && serviceOnline();
  result["enabled"] = mode != WifiPolicy::off;
  result["standby"] = false;
  result["connected"] = hasAddress();
  result["auth"] = enterpriseNetwork ? "wpa2-enterprise" : "personal";
  result["reason"] = uint16_t(disconnectReason);
  if (enterpriseNetwork) enterprise_status(result);
  const String ip = wifi_ip();
  if (ip.length()) result["ip"] = ip;
}

void wifi_service_hello() { serviceHello = true; }
bool wifi_verifying() { return trialSlot >= 0; }

WifiResult wifi_configure(JsonObjectConst message) {
  if (wifi_verifying() && mode == WifiPolicy::on) return WifiResult::busy;
  const auto ssidValue = message["ssid"].as<JsonString>();
  const char *ssid = ssidValue.c_str();
  if (!ble_paired() || !ssid || !ssidValue.size() || ssidValue.size() > 32 || strlen(ssid) != ssidValue.size()) return WifiResult::failed;
  JsonDocument config;
  config["ssid"] = message["ssid"];
  const char *auth = message["auth"] | "personal";
  if (!strcmp(auth, "wpa2-enterprise")) {
    if (!enterprise_valid(message)) return WifiResult::failed;
    config["auth"] = "wpa2-enterprise"; config["unixTime"] = message["unixTime"];
    auto eap = config["eap"].to<JsonObject>();
    for (const char *field : {"method", "identity", "username", "password", "caPem", "serverSha256"}) eap[field] = message["eap"][field];
  } else {
    if (strcmp(auth, "personal") || !message["pass"].is<const char *>()) return WifiResult::failed;
    const auto pass = message["pass"].as<JsonString>(); const size_t length = pass.size();
    if (strlen(pass.c_str()) != length || (length && (length < 8 || length > 64)) ||
        (length == 64 && strspn(pass.c_str(), "0123456789abcdefABCDEF") != 64)) return WifiResult::failed;
    config["pass"] = message["pass"];
  }
  if (config.overflowed()) return WifiResult::failed;
  Preferences prefs;
  if (!prefs.begin("ar", true)) return WifiResult::storage;
  int matching = -1;
  bool identical = false;
  JsonDocument previous;
  for (int i = 0; i < WifiProfiles::limit; ++i) {
    if (!profiles.order[i]) continue;
    if (!WifiRecords::read(prefs, i, previous)) return WifiResult::storage;
    if (previous["ssid"] != ssid) continue;
    matching = i;
    identical = wifiSameProfile(previous, config.as<JsonObjectConst>());
    break;
  }
  prefs.end();
  if (wifiKeepAssociation(matching >= 0 && matching == roam.current, hasAddress(), [&]() {
        return identical && WiFi.SSID() == ssid;
      })) {
    if (config["unixTime"].is<uint64_t>()) wifi_set_time(config["unixTime"].as<uint64_t>());
    return WifiResult::saved;
  }
  // While off, hold just the newest request in RAM. Never enable the radio
  // or overwrite a working record just because the Mac attached.
  candidate = std::move(config);
  trialSlot = profiles.destination(matching);
  rewrite = !identical;
  if (mode == WifiPolicy::off) return WifiResult::deferred;
  startTrial(message["verify"] == 1);
  return WifiResult::pending;
}

String wifi_ip() { return hasAddress() ? WiFi.localIP().toString() : String(); }

void wifi_pairing_changed() {
  candidate.clear();
  trialSlot = -1;
  roam.restart(-1);
  // Retire the previous computer's session keys, even if no new Wi-Fi
  // credentials are available. Keep the saved access point for fallback.
  stopWifi();
}

WifiPolicy wifi_policy() { return mode; }
bool wifi_configured() { return profiles.count() > 0; }

bool wifi_set_policy(WifiPolicy value) {
  Preferences prefs;
  if (!prefs.begin("ar", false)) return false;
  const bool saved = prefs.putUChar("wifi-mode", uint8_t(value)) == sizeof(uint8_t);
  prefs.end();
  if (!saved) return false;
  mode = value;
  if (mode == WifiPolicy::off) {
    stopWifi();
    if (wifi_verifying()) wifi_verified(WifiResult::deferred);
  } else if (wifi_verifying()) startTrial(true);
  else roam.restart(roam.preferred);
  return true;
}

bool wifi_can_retry() {
  return !wifi_verifying() && wifiCanRetry(mode, wifi_configured(), ble_paired(), hasAddress());
}

void wifi_connect_now() {
  if (!wifi_can_retry()) return;
  stopWifi();
  disconnectReason = 0;
  roam.restart(roam.preferred);
}

const char *wifi_state_text() {
  if (mode == WifiPolicy::off) return uiText("Off", "关闭");
  if (wifi_verifying()) return uiText("Testing", "验证中");
  if (!wifi_configured()) return uiText("Sync first", "先同步");
  if (!ble_paired()) return uiText("Pair first", "先配对");
  if (hasAddress()) return serviceOnline() ? uiText("Linked", "服务在线") : uiText("Wi-Fi only", "仅连网络");
  switch (disconnectReason) {
    case WIFI_REASON_NO_AP_FOUND: return uiText("No AP", "无网络");
    case WIFI_REASON_AUTH_FAIL:
    case WIFI_REASON_4WAY_HANDSHAKE_TIMEOUT:
    case WIFI_REASON_HANDSHAKE_TIMEOUT: return uiText("Auth error", "认证失败");
    case 0: return uiText("Joining", "连接中");
    default: return uiText("Retrying", "重试中");
  }
}

void wifi_poll() {
  const uint32_t now = millis();
  if (!wifiNeeded(mode, wifi_configured() || wifi_verifying(), ble_paired())) {
    stopWifi();
    return;
  }
  if (wifi_verifying()) {
    pollTrial(now);
  } else if (roam.current < 0) {
    startSaved(now);
  } else if (roam.advance(profiles, now, hasAddress(), serviceOnline(), enterpriseNetwork)) {
    stopWifi();
    return;
  }
  if (!hasAddress()) {
    if (client || encrypted) closeLink();
    if (mdnsUp) MDNS.end();
    mdnsUp = false;
    if (listening) server.end();
    listening = false;
    return;
  }
  if (!listening) { server.begin(); server.setNoDelay(true); listening = true; }
  if (!mdnsUp) {
    mdnsUp = MDNS.begin(hostname.c_str());
    if (mdnsUp) MDNS.addService("agentreminder", "tcp", 47322);
  }
  WiFiClient incoming = server.available();
  if (incoming) {
    // An unauthenticated newcomer must not evict the active service.
    if (client && client.connected()) incoming.stop();
    else { closeLink(); client = incoming; client.setNoDelay(true); lastPacket = millis(); }
  }
  if (!client || !client.connected()) { if (encrypted) closeLink(); return; }
  if (millis() - lastPacket >= (authenticated ? 40000UL : 6000UL)) { closeLink(); return; }
  unsigned budget = 2048;
  while (budget-- && client.available()) {
    input.push_back(client.read());
    if (input.size() < 2) continue;
    const size_t size = (size_t(input[0]) << 8) | input[1];
    if (encrypted ? size <= tagSize || size > maxMessage + tagSize : size != nonceSize) { closeLink(); return; }
    if (input.size() < size + 2) continue;
    if (!readFrame(input.data() + 2, size)) { closeLink(); return; }
    input.clear();
  }
  if (outputOffset < output.size()) {
    const size_t count = std::min(size_t(1024), output.size() - outputOffset);
    outputOffset += client.write(output.data() + outputOffset, count);
    if (outputOffset == output.size()) { output.clear(); outputOffset = 0; }
  }
}

void wifi_send(const String &line) {
  if (!authenticated || !client.connected() || line.length() > maxMessage) return;
  std::vector<uint8_t> bytes(line.length() + tagSize);
  uint8_t nonce[12]; counterNonce(sent, nonce);
  mbedtls_gcm_context ctx; mbedtls_gcm_init(&ctx);
  int result = mbedtls_gcm_setkey(&ctx, MBEDTLS_CIPHER_ID_AES, txKey, 256);
  if (!result) result = mbedtls_gcm_crypt_and_tag(&ctx, MBEDTLS_GCM_ENCRYPT, line.length(), nonce, sizeof(nonce), nullptr, 0,
      reinterpret_cast<const uint8_t *>(line.c_str()), bytes.data(), tagSize, bytes.data() + line.length());
  mbedtls_gcm_free(&ctx);
  if (result) { closeLink(); return; }
  ++sent; queueFrame(bytes.data(), bytes.size());
}
