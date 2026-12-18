#ifdef SR_MICROLINK
extern "C" {
#include "esp_mem.h"
}
#include <Arduino.h>
#include "board_tailnet.h"
#include "mac_pairing.h"
#include "wifi_transport.h"
#include <WiFi.h>
#include <Preferences.h>
#include <esp_http_client.h>
// WiFiClientSecure shadows the IDF bundle header with an Arduino-specific ABI.
extern "C" esp_err_t esp_crt_bundle_attach(void *conf);
#include <mbedtls/md.h>
#include <mbedtls/platform_util.h>
#include <mbedtls/platform.h>
#include "ui_language.h"
#include <mbedtls/gcm.h>
#include <atomic>
extern "C" {
#include <microlink.h>
char sr_device_token[65];
}
namespace BoardTailnet {
static microlink_t *join(const char *grant, const char *name, const uint8_t *noise) {
  microlink_config_t cfg{};
  cfg.auth_key = grant;
  cfg.device_name = name;
  cfg.max_peers = 8;
  cfg.ctrl_host = "hub.teneva.ai";
  cfg.ctrl_noise_pubkey = noise;
  cfg.streaming_map_fetch = true;
  auto ml = microlink_init(&cfg);
  if (ml && microlink_start(ml) != ESP_OK) {
    microlink_destroy(ml);
    return nullptr;
  }
  return ml;
}

struct Profile {
  uint8_t iv[12], encrypted[64], tag[16];
};
struct Identity {
  uint8_t token[32], noise[32], key[32];
};
struct Receipt { char id[37]; };
enum class State { idle, joining, waiting, online, retry, denied };
static std::atomic<State> state{State::idle};
static std::atomic<bool> requested{false}, busy{false};
static QueueHandle_t messages, reads;
static Identity identity;
static String device;
static uint8_t challenge[12], activeIv[12];
static bool configured;
static const char storage[] = "sr-mesh";
static const char digits[] = "0123456789abcdef";

static String hexString(const uint8_t *bytes, size_t n) {
  String out;
  if (!out.reserve(2*n)) return "";
  for (size_t i = 0; i < n; i++) {
    out += digits[bytes[i] >> 4];
    out += digits[bytes[i] & 15];
  }
  return out;
}

static bool decode(const char *text, uint8_t *bytes, size_t n) {
  if (!text || strlen(text) != n*2 || strspn(text, digits) != n*2) return false;
  for (size_t i = 0; i < n; i++) {
    bytes[i] = (strchr(digits, text[i*2]) - digits) * 16 + (strchr(digits, text[i*2+1]) - digits);
  }
  return true;
}

static bool sign(const uint8_t *key, const String &data, uint8_t *tag) {
  return mbedtls_md_hmac(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), key, 32,
    reinterpret_cast<const uint8_t *>(data.c_str()), data.length(), tag) == 0;
}

// Persist the sealed USB envelope only. Re-pairing invalidates it even
// when a power loss interrupts removal of the previous NVS entry.
static bool openProfile(const Profile &profile, Identity &out) {
  uint8_t secret[32], clear[64];
  if (!Macs::paired()) return false;
  memcpy(out.key, Macs::key(), sizeof(out.key));
  if (!sign(out.key, "sr-enroll-v1:" + device, secret)) return false;
  mbedtls_gcm_context ctx;
  mbedtls_gcm_init(&ctx);
  const bool ok = mbedtls_gcm_setkey(&ctx, MBEDTLS_CIPHER_ID_AES, secret, 256) == 0 &&
    mbedtls_gcm_auth_decrypt(&ctx, sizeof(clear), profile.iv, sizeof(profile.iv),
      nullptr, 0, profile.tag, sizeof(profile.tag), profile.encrypted, clear) == 0;
  if (ok) {
    memcpy(out.token, clear, 32);
    memcpy(out.noise, clear + 32, 32);
  }
  mbedtls_gcm_free(&ctx);
  mbedtls_platform_zeroize(secret, sizeof(secret));
  mbedtls_platform_zeroize(clear, sizeof(clear));
  return ok;
}

// IDF 4 allocates both 16 KiB TLS record buffers from internal RAM.
// Reserve that RAM for the controller and task stacks. Keep the stock
// allocator on every other task (including enterprise Wi-Fi and BLE).
static void *tlsAlloc(size_t n, size_t size) {
  if (size && n > SIZE_MAX / size) return nullptr;
  if (n * size >= 256) {
    const char *name = pcTaskGetName(nullptr);
    if (!strcmp(name, "sr-mesh") || !strcmp(name, "ml_coord") || !strcmp(name, "ml_derp_tx"))
      return heap_caps_calloc(n, size, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
  }
  return esp_mbedtls_mem_calloc(n, size);
}

void init(const String &id) {
  mbedtls_platform_set_calloc_free(tlsAlloc, esp_mbedtls_mem_free);
  device = id;
  esp_fill_random(challenge, sizeof(challenge));
  Preferences prefs;
  if (prefs.begin("ar", true)) {
    Profile profile;
    configured = prefs.getBytes(storage, &profile, sizeof(profile)) == sizeof(profile) &&
                 openProfile(profile, identity);
    if (configured) memcpy(activeIv, profile.iv, sizeof(activeIv));
    prefs.end();
  }
}

void hello(JsonDocument &reply) {
  if (Macs::paired()) {
    reply["tailnetChallenge"] = hexString(challenge, sizeof(challenge));
    reply["tailnetEnabled"] = configured;
    if (configured) reply["tailnetProfile"] = hexString(activeIv, sizeof(activeIv));
  }
}

void unpair() {
  requested = false;
  configured = false;
  esp_fill_random(challenge, sizeof(challenge));
  Preferences prefs;
  if (prefs.begin("ar", false)) {
    if (prefs.isKey(storage)) prefs.remove(storage);
    prefs.end();
  }
}

void configure(JsonObjectConst data) {
  Profile profile;
  if (configured) {
    uint8_t proof[32], expected[32], diff = 0;
    if (!decode(data["remove"] | "", proof, sizeof(proof)) ||
        !sign(identity.key, "sr-remove-v1:" + device + ":" + hexString(activeIv, 12), expected)) return;
    for (size_t i=0; i<32; ++i) diff |= proof[i] ^ expected[i];
    if (!diff) unpair();
    return;
  }
  Identity candidate{};
  if (!decode(data["sealed"] | "", reinterpret_cast<uint8_t *>(&profile), sizeof(profile)) ||
      memcmp(challenge, profile.iv, sizeof(challenge)) || !openProfile(profile, candidate)) return;
  const uint8_t empty[32]{};
  if (memcmp(candidate.token, empty, 32) && !busy) {
    Preferences prefs;
    if (prefs.begin("ar", false)) {
      if (prefs.putBytes(storage, &profile, sizeof(profile)) == sizeof(profile)) {
        identity = candidate;
        memcpy(activeIv, profile.iv, sizeof(activeIv));
        configured = true;
        esp_fill_random(challenge, sizeof(challenge));
      }
      prefs.end();
    }
  }
  mbedtls_platform_zeroize(&candidate, sizeof(candidate));
}

static std::atomic<int> phase{0};
static bool grant(String &key, String &name) {
  phase = 1;
  esp_http_client_config_t cfg{};
  cfg.url = "https://hub.teneva.ai/v1/network";
  cfg.method = HTTP_METHOD_POST;
  cfg.disable_auto_redirect = true;
  cfg.crt_bundle_attach = esp_crt_bundle_attach;
  cfg.timeout_ms = 9000;
  auto client = esp_http_client_init(&cfg);
  if (!client) return false;
  String bearer = String("Bearer ") + sr_device_token;
  char response[1025]{};
  int n = -1;
  if (esp_http_client_set_header(client, "Authorization", bearer.c_str()) == ESP_OK &&
      esp_http_client_open(client, 0) == ESP_OK && esp_http_client_fetch_headers(client) >= 0) {
    const int code = esp_http_client_get_status_code(client);
    phase = code;
    if (code == 200) n = esp_http_client_read_response(client, response, sizeof(response)-1);
    if (code == 401 || code == 403) state = State::denied;
  }
  esp_http_client_close(client);
  esp_http_client_cleanup(client);
  JsonDocument data;
  if (n <= 0 || deserializeJson(data, response, n)) return false;
  key = data["authKey"] | "";
  name = data["hostname"] | "";
  return key.length() && key.length() < 256 && name.length() && name.length() < 64;
}

// Only one outstanding request. Both VPN addresses and a fresh random nonce
// are authenticated. An unrelated Tailnet peer never sees a board identifier.
static bool exchange(microlink_t *ml, uint32_t ip, const String &ack, const String &readId, String &body) {
  char peer[16], local[16];
  microlink_ip_to_str(ip, peer);
  microlink_ip_to_str(microlink_get_vpn_ip(ml), local);
  uint8_t random[32], tag[32];
  esp_fill_random(random, sizeof(random));
  String nonce = hexString(random, sizeof(random));
  String prefix = String(local) + ":" + peer + ":";
  String data = nonce + ":" + ack + ":" + readId;
  if (nonce.length() != 64 || !sign(identity.key, "sr-poll-v1:" + prefix + data, tag)) return false;
  data += ":" + hexString(tag, 32);
  String request = String("POST /v1/peer HTTP/1.1\r\nHost: ") + peer +
    "\r\nX-SR-Board: 1\r\nConnection: close\r\nContent-Length: " + String(data.length()) + "\r\n\r\n" + data;
  auto socket = microlink_tcp_connect(ml, ip, 47323, 6500);
  if (!socket) return false;
  String reply;
  size_t total = 0;
  int start = -1;
  if (microlink_tcp_send(socket, request.c_str(), request.length()) == ESP_OK) {
    const uint32_t began = millis();
    while (millis() - began < 8500 && reply.length() < 8192) {
      char bytes[512];
      int n = microlink_tcp_recv(socket, bytes, sizeof(bytes), 4000);
      if (n <= 0 || !reply.concat(bytes, n)) break;
      if (!total && (start = reply.indexOf("\r\n\r\n")) >= 0) {
        String headers = reply.substring(0, start);
        headers.toLowerCase();
        int field = headers.indexOf("\r\ncontent-length:");
        if (!headers.startsWith("http/1.1 200 ") || field < 0) break;
        long size = headers.substring(field + 17).toInt();
        if (size < 67 || size > 6209) break;
        start += 4;
        total = start + size;
      }
      if (total && reply.length() >= total) break;
    }
  }
  microlink_tcp_close(socket);
  if (!total || total != reply.length() || reply[start+64] != ':') return false;
  body = reply.substring(start+65);
  uint8_t actual[32], diff = 0;
  if (!decode(reply.substring(start, start+64).c_str(), actual, sizeof(actual)) ||
      !sign(identity.key, "sr-reply-v1:" + prefix + nonce + ":" + body, tag)) return false;
  for (size_t i=0; i<32; ++i) diff |= actual[i] ^ tag[i];
  return diff == 0;
}

struct Delivery { String body; };
static QueueHandle_t completed;
static void run(void *) {
  busy = true;
  state = State::joining;
  String key, name;
  hexString(identity.token, 32).toCharArray(sr_device_token, sizeof(sr_device_token));
  auto ml = grant(key, name) && requested ? join(key.c_str(), name.c_str(), identity.noise) : nullptr;
  if (ml) phase = 10;
  uint32_t waiting = millis();
  String ack;
  unsigned index = 0;
  while (ml && requested) {
    const auto current = microlink_get_state(ml);
    phase = 10 + int(current);
    if (current != ML_STATE_CONNECTED) {
      if (millis() - waiting > 90000) break;
      state = State::joining;
      delay(500);
      continue;
    }
    waiting = millis();
    int count = microlink_get_peer_count(ml);
    microlink_peer_info_t peer{};
    if (count <= 0 || microlink_get_peer_info(ml, index % count, &peer) != ESP_OK ||
        (peer.vpn_ip >> 22) != 0x191) {
      ++index;
      state = State::waiting;
      delay(1500);
      continue;
    }
    Receipt read{};
    xQueuePeek(reads, &read, 0);
    Delivery item;
    if (!exchange(ml, peer.vpn_ip, ack, read.id, item.body)) {
      ++index;
      state = State::waiting;
      delay(1200);
      continue;
    }
    if (!requested) break;
    state = State::online;
    if (read.id[0]) xQueueReceive(reads, &read, 0);
    ack = "";
    if (item.body != "{}") {
      JsonDocument msg;
      if (!deserializeJson(msg, item.body) && !strcmp(msg["t"] | "", "notify") &&
          strlen(msg["id"] | "") == 36 && !msg["voiceReply"].is<bool>()) {
        Delivery *slot = &item;
        xQueueSend(messages, &slot, portMAX_DELAY);
        bool accepted = false;
        xQueueReceive(completed, &accepted, portMAX_DELAY);
        if (accepted) ack = msg["id"].as<String>();
      }
    }
    delay(ack.length() ? 200 : 2200);
  }
  if (ml) {
    while (microlink_stop(ml) == ESP_ERR_TIMEOUT) delay(250);
    microlink_destroy(ml);
  }
  mbedtls_platform_zeroize(sr_device_token, sizeof(sr_device_token));
  if (state != State::denied) state = requested ? State::retry : State::idle;
  busy = false;
  vTaskDelete(nullptr);
}

void poll(void (*receive)(const String &)) {
  static uint32_t attempt = 0;
  static State reported = State::idle;
  static int previous = 0;
  static bool enabled = false;
  if (reported != state.load() || enabled != configured || previous != phase.load()) {
    previous = phase.load();
    reported = state.load();
    enabled = configured;
    Serial.printf("{\"t\":\"log\",\"msg\":\"Tailnet enabled=%d state=%d internal=%u largest=%u phase=%d\"}\n",
                  enabled, int(reported), heap_caps_get_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT),
                  heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT), previous);
  }
  const bool wanted = configured && wifi_policy() != WifiPolicy::off &&
                      WiFi.status() == WL_CONNECTED && Macs::paired();
  if (!wanted) requested = false;
  Delivery *item = nullptr;
  if (messages && xQueueReceive(messages, &item, 0) == pdTRUE) {
    bool accepted = requested && wanted;
    if (accepted) receive(item->body);
    xQueueSend(completed, &accepted, 0);
  }
  if (busy) return;
  if (!configured) {
    if (reads) xQueueReset(reads);
    mbedtls_platform_zeroize(&identity, sizeof(identity));
    state = State::idle;
    return;
  }
  if (!wanted || state == State::denied || (attempt && millis() - attempt < 20000)) return;
  attempt = millis();
  if (!messages) messages = xQueueCreate(1, sizeof(Delivery *));
  if (!reads) reads = xQueueCreate(10, sizeof(Receipt));
  if (!completed) completed = xQueueCreate(1, sizeof(bool));
  if (!messages || !reads || !completed) { state = State::retry; return; }
  requested = true;
  busy = true;
  if (xTaskCreate(run, "sr-mesh", 10240, nullptr, 2, nullptr) != pdPASS) {
    busy = false;
    state = State::retry;
  }
}

void read(const String &id) {
  if (!configured || !reads || id.length() != 36) return;
  Receipt item;
  id.toCharArray(item.id, sizeof(item.id));
  xQueueSend(reads, &item, 0);
}

const char *status() {
  switch (state.load()) {
    case State::joining: return uiText("Joining private link", "正在加入私网");
    case State::waiting: return uiText("Waiting for Mac", "等待配对电脑");
    case State::online: return uiText("Private link active", "私网已连接");
    case State::retry: return uiText("Reconnecting", "私网重连中");
    case State::denied: return uiText("Authorize on Mac", "请在电脑授权");
    default: return nullptr;
  }
}
}
#endif
