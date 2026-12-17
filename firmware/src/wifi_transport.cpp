#include "wifi_transport.h"
#include <WiFi.h>
#include <ESPmDNS.h>
#include <Preferences.h>
#include <mbedtls/gcm.h>
#include <mbedtls/md.h>
#include <vector>
#include "ble_transport.h"
#include "enterprise_wifi.h"
#include "wifi_profile.h"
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
bool configured, running, enterpriseNetwork;
volatile uint16_t disconnectReason;
uint64_t savedClock;
uint32_t lastPacket, retryAt;
uint64_t sent, received;
uint8_t txKey[32], rxKey[32];
std::vector<uint8_t> input, output;
size_t outputOffset;

void closeLink() {
  client.stop();
  encrypted = authenticated = false;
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
  retryAt = 0;
}

void connectWifi() {
  retryAt = millis();
  Preferences prefs;
  if (!prefs.begin("ar", true)) return;
  const String saved = prefs.getString("wifi-config", "");
  JsonDocument config;
#ifndef AGENTREMINDER_PASSPORT
  // Older Waveshare builds stored the personal network in two NVS entries.
  // Keep these intact for rollback. A new atomic profile takes precedence.
  if (!prefs.isKey("wifi-config")) {
    config["ssid"] = prefs.getString("ssid", "");
    config["pass"] = prefs.getString("pass", "");
  }
#endif
  savedClock = prefs.getULong64("wifi-clock", 0);
  prefs.end();
  if (config.isNull() && deserializeJson(config, saved)) return;
  const String ssid = config["ssid"] | "", pass = config["pass"] | "";
  if (ssid.isEmpty()) return;
  WiFi.persistent(false); // Keep credentials in the app namespace only.
  if (!WiFi.mode(WIFI_STA)) return;
  running = true;
  WiFi.setHostname(hostname.c_str());
  WiFi.setSleep(true);
  WiFi.setAutoReconnect(true);
  enterpriseNetwork = !strcmp(config["auth"] | "", "wpa2-enterprise");
  enterprise_clear();
  wifi_set_time(std::max(savedClock, config["unixTime"] | uint64_t(0)));
  if (enterpriseNetwork) {
    enterprise_begin(config.as<JsonObjectConst>());
  } else WiFi.begin(ssid.c_str(), pass.c_str());
}
}

void wifi_init(const String &id, WifiMessage receive, void (*disconnected)()) {
  hostname = "agentreminder-" + id; hostname.toLowerCase();
  receiveMessage = receive; linkClosed = disconnected;
  WiFi.onEvent([](WiFiEvent_t, WiFiEventInfo_t info) { disconnectReason = info.wifi_sta_disconnected.reason; }, ARDUINO_EVENT_WIFI_STA_DISCONNECTED);
  Preferences prefs;
  if (prefs.begin("ar", true)) {
    mode = wifiPolicyFrom(prefs.getUChar("wifi-mode", 0));
    configured = prefs.isKey("wifi-config");
#ifndef AGENTREMINDER_PASSPORT
    if (!configured) configured = !prefs.getString("ssid", "").isEmpty();
#endif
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
  result["configured"] = configured;
  result["enabled"] = mode != WifiPolicy::off;
  result["standby"] = false;
  result["connected"] = running && WiFi.status() == WL_CONNECTED;
  result["auth"] = enterpriseNetwork ? "wpa2-enterprise" : "personal";
  result["reason"] = uint16_t(disconnectReason);
  if (enterpriseNetwork) enterprise_status(result);
  const String ip = wifi_ip();
  if (ip.length()) result["ip"] = ip;
}

bool wifi_configure(JsonObjectConst message) {
  const auto ssidValue = message["ssid"].as<JsonString>();
  const char *ssid = ssidValue.c_str();
  if (!ble_paired() || !ssid || !ssidValue.size() || ssidValue.size() > 32 || strlen(ssid) != ssidValue.size()) return false;
  JsonDocument config;
  config["ssid"] = ssid;
  const char *auth = message["auth"] | "personal";
  if (!strcmp(auth, "wpa2-enterprise")) {
    if (!enterprise_valid(message)) return false;
    config["auth"] = auth; config["unixTime"] = message["unixTime"];
    auto eap = config["eap"].to<JsonObject>();
    for (const char *field : {"method", "identity", "username", "password", "caPem", "serverSha256"}) eap[field] = message["eap"][field];
  } else {
    if (strcmp(auth, "personal") || !message["pass"].is<const char *>()) return false;
    const auto pass = message["pass"].as<JsonString>(); const size_t length = pass.size();
    if (strlen(pass.c_str()) != length || (length && (length < 8 || length > 64)) ||
        (length == 64 && strspn(pass.c_str(), "0123456789abcdefABCDEF") != 64)) return false;
    config["pass"] = pass;
  }
  if (config.overflowed()) return false;
  const size_t size = measureJson(config);
  String serialized;
  if (size > 8192 || !serialized.reserve(size) || serializeJson(config, serialized) != size) return false;
  Preferences prefs;
  if (!prefs.begin("ar", false)) return false;
  if (wifiKeepAssociation(configured, running && WiFi.status() == WL_CONNECTED, [&]() {
        return wifiSameProfile(prefs.getString("wifi-config", ""), serialized, config.as<JsonObjectConst>());
      })) {
    prefs.end();
    if (config["unixTime"].is<uint64_t>()) wifi_set_time(config["unixTime"].as<uint64_t>());
    return true;
  }
  const bool saved = prefs.putString("wifi-config", serialized) == serialized.length();
  prefs.end();
  if (!saved) return false;
  configured = true;
  stopWifi();
  disconnectReason = 0;
  // Keep BLE available for the acknowledgement and preserve the selected Wi-Fi mode.
  return true;
}

String wifi_ip() { return running && WiFi.status() == WL_CONNECTED ? WiFi.localIP().toString() : String(); }

void wifi_pairing_changed() {
  // Retire the previous computer's session keys, even if no new Wi-Fi
  // credentials are available. Keep the saved access point for fallback.
  stopWifi();
}

WifiPolicy wifi_policy() { return mode; }
bool wifi_configured() { return configured; }

bool wifi_set_policy(WifiPolicy value) {
  Preferences prefs;
  if (!prefs.begin("ar", false)) return false;
  const bool saved = prefs.putUChar("wifi-mode", uint8_t(value)) == sizeof(uint8_t);
  prefs.end();
  if (!saved) return false;
  mode = value;
  if (value == WifiPolicy::off) stopWifi();
  return true;
}

bool wifi_can_retry() {
  return wifiCanRetry(mode, configured, ble_paired(), running && WiFi.status() == WL_CONNECTED);
}

void wifi_connect_now() {
  if (!wifi_can_retry()) return;
  stopWifi();
  disconnectReason = 0;
  retryAt = 0;
}

const char *wifi_state_text() {
  if (mode == WifiPolicy::off) return uiText("Off", "关闭");
  if (!configured) return uiText("Sync first", "先同步");
  if (!ble_paired()) return uiText("Pair first", "先配对");
  if (running && WiFi.status() == WL_CONNECTED) return uiText("Connected", "已连接");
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
  if (!wifiNeeded(mode, configured, ble_paired())) {
    stopWifi();
    return;
  }
  if (!running) {
    if (!retryAt || now - retryAt >= 30000UL) connectWifi();
    return;
  }
  if (WiFi.status() != WL_CONNECTED) {
    if (client || encrypted) closeLink();
    if (mdnsUp) MDNS.end();
    mdnsUp = false;
    if (listening) server.end();
    listening = false;
    if (millis() - retryAt >= 30000UL) { retryAt = millis(); connectWifi(); }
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
