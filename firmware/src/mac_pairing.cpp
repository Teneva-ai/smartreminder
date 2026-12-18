#include "mac_pairing.h"
#include <Preferences.h>
#include <mbedtls/md.h>

namespace Macs {
namespace {
PairedMacs saved;
String device;
bool readable;

String encode(const uint8_t *bytes, size_t length) {
  static const char digits[] = "0123456789abcdef";
  char text[65]{};
  for (size_t i = 0; i < length; ++i) {
    text[2*i] = digits[bytes[i] >> 4];
    text[2*i+1] = digits[bytes[i] & 15];
  }
  return String(text);
}

bool decode(const char *hex, uint8_t (&key)[32]) {
  if (!validHex(hex, 64)) return false;
  for (size_t i = 0; i < sizeof(key); ++i) {
    const char pair[]{hex[2*i], hex[2*i+1], 0};
    key[i] = strtoul(pair, nullptr, 16);
  }
  return true;
}

bool digest(const uint8_t *root, const String &message, uint8_t (&out)[32]) {
  return root && !mbedtls_md_hmac(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), root, 32,
                                reinterpret_cast<const uint8_t *>(message.c_str()), message.length(), out);
}

String mac(const uint8_t *root, const String &message) {
  uint8_t result[32];
  return digest(root, message, result) ? encode(result, sizeof(result)) : String();
}

bool persist(const PairedMacs &next) {
  Preferences prefs;
  return readable && prefs.begin("ar", false) && saved.commit(prefs, next);
}
}

bool validHex(const char *text, size_t length) {
  return text && strlen(text) == length && strspn(text, "0123456789abcdef") == length;
}

bool matches(const String &expected, const char *actual) {
  if (expected.length() != 64 || !validHex(actual, 64)) return false;
  volatile uint8_t diff = 0;
  for (unsigned i = 0; i < 64; ++i) diff |= expected[i] ^ actual[i];
  return diff == 0;
}

void init(const String &id) {
  device = id;
  Preferences prefs;
  readable = prefs.begin("ar", false) && saved.load(prefs);
}

const PairedMacs &list() { return saved; }
bool paired() { return saved.count; }
const uint8_t *key() { return paired() ? saved.entries[saved.active].key : nullptr; }

bool add(const char *hex, const char *name) {
  uint8_t candidate[32];
  PairedMacs next = saved;
  return decode(hex, candidate) && next.add(candidate, name) && persist(next);
}

bool cycle() {
  if (saved.count < 2) return false;
  PairedMacs next = saved;
  next.cycle();
  return persist(next);
}

bool forget() {
  if (!saved.count) return false;
  PairedMacs next = saved;
  next.forget();
  // A downgrade must not reactivate the forgotten legacy Mac. First make
  // migration durable, so even a failed second write leaves a usable table.
  Preferences prefs;
  if (!prefs.begin("ar", false)) return false;
  if (!saved.active && prefs.isKey("ble-key")) {
    if (!prefs.isKey("macs-v1") && !persist(saved)) return false;
    if (!prefs.remove("ble-key")) return false;
  }
  return persist(next);
}

void use(uint8_t slot, const char *name) {
  if (slot >= saved.count) return;
  saved.active = slot;  // Automatic roaming must not rewrite NVS on every reconnect.
  if (name && *name && !saved.entries[slot].name[0]) {
    PairedMacs next = saved;
    next.label(slot, name);
    persist(next);
  }
}

String challenge() {
  uint8_t bytes[16];
  esp_fill_random(bytes, sizeof(bytes));
  return encode(bytes, sizeof(bytes));
}

String proof(const char *nonce, uint8_t slot) {
  if (slot >= saved.count || !validHex(nonce, 32)) return "";
  return mac(saved.entries[slot].key, "agentreminder-usb-v1:" + device + ":" + nonce);
}

String sign(const String &message) { return mac(key(), message); }

int identify(const String &challenge, const char *nonce, const char *auth) {
  if (challenge.length() != 32 || !validHex(nonce, 32) || !validHex(auth, 64)) return -1;
  const String message = "sr-host-v1:" + device + ":" + challenge + ":" + nonce;
  for (unsigned i = 0; i < saved.count; ++i)
    if (matches(mac(saved.entries[i].key, message), auth)) return i;
  return -1;
}

String pairCode(const char *hex, const String &request) {
  uint8_t candidate[32], result[32];
  if (!decode(hex, candidate) || !digest(candidate, "sr-pair-v1:" + device + ":" + request, result)) return "";
  const unsigned number = (unsigned(result[0]) << 16) | (unsigned(result[1]) << 8) | result[2];
  char code[7];
  snprintf(code, sizeof(code), "%06u", number % 1000000);
  return String(code);
}
}
