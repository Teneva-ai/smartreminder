#include "lab_stream.h"
#include <esp_ota_ops.h>
#include <esp_rom_crc.h>
#include <nvs.h>
#include <lvgl.h>
#include <mbedtls/base64.h>
#ifdef SR_LAB_BLE
#include "ble_transport.h"
#include <esp_system.h>
#endif

namespace LabStream {
namespace {
#ifdef AGENTREMINDER_PASSPORT
constexpr char board[] = "passport";
#else
constexpr char board[] = "wave";
#endif
bool active, lit;
#ifdef SR_LAB_BLE
bool locked, visible;
bool awaitingRestart, clearedLab;
uint32_t preparedAt;
#endif
char cookie[17];
char elf[65];
uint32_t lastBeacon, sequence;
struct {
  uint32_t started, ms;
  int key, x, y, dx, dy;
  uint16_t samples;
  bool endpoint;
} contact;

// A single write keeps other tasks' JSON log lines out of the encoded payload.
char line[576];
#ifdef AGENTREMINDER_PASSPORT
// HWCDC starts with a 256-byte TX ring. Fit the entire line in that ring
// (144 binary bytes become 192 Base64 characters, plus framing).
uint16_t runs[72];
#else
uint16_t runs[192];
#endif

void writeLine(int size) {
  if (size <= 0 || size >= int(sizeof(line))) { active = false; return; }
#ifdef AGENTREMINDER_PASSPORT
  const uint32_t started = millis();
  while (!Serial || Serial.availableForWrite() < size) {
    // Polling free space alone cannot restart a stalled HWCDC transfer.
    // flush() re-arms the TX interrupt and waits with the configured timeout.
    if (millis() - started >= 40) { active = false; return; }
    if (Serial) Serial.flush();
    else delay(1);
  }
#endif
  if (Serial.write(reinterpret_cast<uint8_t *>(line), size) != size) active = false;
}

template <typename... Args>
void emit(const char *format, Args... args) {
  if (!active) return;
  int n = snprintf(line, sizeof(line), "@SR1 %lu ", (unsigned long)++sequence);
  n += snprintf(line + n, sizeof(line) - n, format, args...);
  writeLine(n);
}

void flushRuns(size_t words) {
  const int prefix = snprintf(line, sizeof(line), "@SR1 %lu data ", (unsigned long)++sequence);
  size_t length = 0;
  uint8_t *out = reinterpret_cast<uint8_t *>(line) + prefix;
  if (mbedtls_base64_encode(out, sizeof(line) - prefix - 1, &length,
                            reinterpret_cast<const uint8_t *>(runs), words * 2)) {
    active = false;
    return;
  }
  out[length] = '\n';
  writeLine(prefix + length + 1);
}

void beacon() {
  lastBeacon = millis();
  // Match the attached USB serial number and the exact locally built ELF
  // before the first command. Neither the ID nor the nonce goes in a report.
  Serial.printf("@SR1 id %s %s %lu %012llx %s\n", board, cookie, (unsigned long)sequence,
                (unsigned long long)ESP.getEfuseMac(), elf);
}

bool gesture(JsonDocument &m) {
  if (contact.ms || !m["ms"].is<unsigned>()) return false;
  unsigned duration = m["ms"];
  if (duration < 100 || duration > 3000) return false;
#ifdef AGENTREMINDER_PASSPORT
  if (!m["key"].is<unsigned>() || m["key"].as<unsigned>() > 2) return false;
  contact = {millis(), duration, m["key"].as<int>(), 0, 0, 0, 0, 0, 0};
#else
  for (const char *field : {"x", "y", "x2", "y2"}) {
    if (!m[field].is<unsigned>() || m[field].as<unsigned>() >= 480) return false;
  }
  const int x = m["x"], y = m["y"];
  contact = {millis(), duration, 0, x, y, m["x2"].as<int>() - x, m["y2"].as<int>() - y, 0, 0};
#endif
  return true;
}
}

#ifdef SR_LAB_BLE
// Keep the eFuse identity in the private USB beacon only. Use a locally
// administered base address and a different service UUID from the product.
uint64_t radioId() { return (ESP.getEfuseMac() | 2ULL) ^ 0x8000ULL; }
bool advertising() { return visible; }

void radioOnly() {
  locked = true;
  emit("ble-only\n");
  visible = true;
  ble_pairing_changed();
}

void negotiated(unsigned mtu) { emit("ble-mtu %u\n", mtu); }
void disconnected() { emit("ble-down\n"); }

bool receive(JsonDocument &message) {
  if (!active || !locked) return false;
  // No USB control, enrollment, credentials or test commands over the air.
  const char *type = message["t"] | "";
  for (const char *allowed : {"hello", "ping", "approval", "notify", "resolved", "cancel", "read", "dismiss"}) {
    if (!strcmp(type, allowed)) {
      // Correlate delivery with a synthetic request, never with a device
      // identifier, host name, secret, nonce or arbitrary fixture content.
      const char *id = !strcmp(type, "read") ? (message["ids"][0] | "") : (message["id"] | "");
      const bool uuid = strlen(id) == 36 && strspn(id, "0123456789abcdef-") == 36;
      emit("ble-rx %s %s\n", type, uuid ? id : "-");
      return true;
    }
  }
  return false;
}
#endif

void begin() {
#ifdef SR_LAB_BLE
  const uint64_t base = radioId();
  ESP_ERROR_CHECK(esp_base_mac_addr_set(reinterpret_cast<const uint8_t *>(&base)));
#endif
  Serial.setTxTimeoutMs(40);
  // The SDK's printable helper truncates to the boot log prefix.
  const auto &hash = esp_ota_get_app_description()->app_elf_sha256;
  for (size_t i = 0; i < sizeof(hash); ++i) snprintf(elf + i * 2, 3, "%02x", hash[i]);
  snprintf(cookie, sizeof(cookie), "%08lx%08lx", (unsigned long)esp_random(), (unsigned long)esp_random());
  beacon();
}

void poll() {
#ifdef SR_LAB_BLE
  // If the host disappears after an NVS reset, do not run indefinitely
  // with the old pairing in RAM. A timeout is never an accepted handshake.
  if (awaitingRestart && millis() - preparedAt >= 5000) ESP.restart();
#endif
  if (millis() - lastBeacon >= 1000) beacon();
}

bool accept(JsonDocument &m) {
  // The nonce binds commands to this test boot. USB possession is required.
  // Discovery from an installed SmartReminder service must get no response.
  if (strcmp(m["_sr"] | "", cookie)) return false;
  const char *type = m["t"] | "";
#ifdef SR_LAB_BLE
  if (awaitingRestart) {
    if (!strcmp(type, "lab-commit") && m["fresh"].is<bool>() && m["fresh"].as<bool>() == clearedLab)
      ESP.restart();
    return false;
  }
#endif
  if (!strcmp(type, "lab-sync")) {
    active = true;
    sequence = 0;
    emit("sync %u\n", unsigned(lit));
    lv_obj_invalidate(lv_screen_active());
    // A sleeping Passport skips lv_timer_handler. A resync must still
    // finish without waking the panel or injecting a key.
    lv_refr_now(lv_display_get_default());
    return false;
  }
  if (!active) return false;
  if (!strcmp(type, "lab-contact")) {
    if (!gesture(m)) emit("rejected\n");
    return false;
  }
  const bool fresh = !strcmp(type, "lab-fresh");
  if (fresh || !strcmp(type, "lab-reboot")) {
    if (fresh) {
      // Only this test namespace. Never erase a partition or the product's keys.
      nvs_handle_t handle;
      bool ok = false;
      if (nvs_open("sr-device-lab", NVS_READWRITE, &handle) == ESP_OK) {
        ok = nvs_erase_all(handle) == ESP_OK && nvs_commit(handle) == ESP_OK;
        nvs_close(handle);
      }
      if (!ok) { emit("reset-failed\n"); return false; }
    }
#ifdef SR_LAB_BLE
    // A queued HWCDC write can be lost across ESP.restart(), even after
    // a delay. Keep pumping until the host sees our acknowledgement.
    // The assisted virtual S3 instead power-cycles after the same receipt.
    awaitingRestart = true;
    preparedAt = millis();
    clearedLab = fresh;
    emit("restarting %u\n", unsigned(fresh));
    Serial.flush();
#else
    ESP.restart();
#endif
    return false;
  }
#ifdef SR_LAB_BLE
  if (!strcmp(type, "lab-radio")) return true;
  if (!strcmp(type, "lab-drop")) {
    // Exercise the real GATT server disconnect path without forgetting the key.
    if (locked && ble_active()) {
      visible = false;  // Keep the real central scanning until the offline request is queued.
      ble_pairing_changed();
    }
    return false;
  }
  if (locked) return false;  // No USB application messages until the next boot.
#endif
  for (const char *allowed : {"hello", "ping", "ble-pair", "approval", "notify", "resolved",
                              "cancel", "read", "dismiss"}) {
    if (!strcmp(type, allowed)) return true;
  }
  return false;
}

bool sample(int &key, uint16_t &x, uint16_t &y) {
  if (!contact.ms) return false;
  const uint32_t now = millis();
  uint32_t elapsed = now - contact.started;
  if (!contact.samples && elapsed < contact.ms) {
    // A late first poll must not turn a hold into an approval tap.
    contact.started = now;
    elapsed = 0;
  }
  if (elapsed >= contact.ms && contact.samples && !contact.endpoint && (contact.dx || contact.dy)) {
    // Sample the release position before reporting up, including a swipe
    // that leaves a button by a single pixel.
    key = contact.key;
    x = contact.x + contact.dx;
    y = contact.y + contact.dy;
    contact.endpoint = true;
    ++contact.samples;
    return true;
  }
  if (elapsed >= contact.ms) {
    contact.ms = 0;
    key = -1;
    if (!contact.samples) emit("missed\n");
    else emit("up %u %lu\n", unsigned(contact.samples), (unsigned long)elapsed);
  } else {
    // A queued command is not proof that the UI sampled a press.
    if (!contact.samples++) emit("down\n");
    key = contact.key;
    x = contact.x + contact.dx * int(elapsed) / int(contact.ms);
    y = contact.y + contact.dy * int(elapsed) / int(contact.ms);
  }
  return true;
}

void power(bool on) {
  lit = on;
  emit("lit %u\n", unsigned(lit));
}

void draw(int x, int y, int w, int h, uint16_t *pixels, int width, int height) {
  if (!active) return;
  const uint32_t started = micros();
  const int size = w * h;
  const uint32_t crc = esp_rom_crc32_le(0, reinterpret_cast<uint8_t *>(pixels), size * 2);
  emit("rect %d %d %d %d %d %d %lu\n", x, y, w, h, width, height, (unsigned long)crc);
  size_t used = 0;
  for (int pos = 0; active && pos < size;) {
    const uint16_t color = pixels[pos];
    int end = pos + 1;
    while (end < size && pixels[end] == color && end - pos < 65535) ++end;
    runs[used++] = end - pos;
    runs[used++] = color;
    if (used == sizeof(runs) / sizeof(runs[0]) || end == size) {
      flushRuns(used);
      used = 0;
    }
    pos = end;
  }
  emit("end %u %lu %lu\n", unsigned(lv_display_flush_is_last(lv_display_get_default())),
       (unsigned long)(micros() - started), (unsigned long)ESP.getMinFreeHeap());
}
}
