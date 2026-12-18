#include "radio_session.h"
#include "mac_pairing.h"
#include "ui.h"
#include <ArduinoJson.h>
#include <mbedtls/gcm.h>
#include <mbedtls/md.h>

static void counterNonce(uint64_t counter, uint8_t (&nonce)[12]) {
  memset(nonce, 0, sizeof(nonce));
  for (int i = 11; i >= 4; --i) { nonce[i] = counter & 255; counter >>= 8; }
}

const uint8_t *RadioSession::begin(uint8_t transport, const uint8_t *nonce) {
  *this = RadioSession{};
  channel = transport;
  memcpy(host, nonce, sizeof(host));
  esp_fill_random(device, sizeof(device));
  return device;
}

bool RadioSession::derive(const uint8_t *key, const char *direction, uint8_t *out) {
  uint8_t message[80];
  const size_t n = snprintf(reinterpret_cast<char *>(message), sizeof(message), "agentreminder-%s-v1:%s:",
                            channel == CH_BLE ? "ble" : "wifi", direction);
  memcpy(message + n, host, sizeof(host));
  memcpy(message + n + sizeof(host), device, sizeof(device));
  return !mbedtls_md_hmac(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), key, 32, message, n + 32, out);
}

bool RadioSession::decrypt(const uint8_t *bytes, size_t length, uint8_t *plain) {
  uint8_t nonce[12];
  counterNonce(received, nonce);
  mbedtls_gcm_context ctx;
  mbedtls_gcm_init(&ctx);
  int err = mbedtls_gcm_setkey(&ctx, MBEDTLS_CIPHER_ID_AES, rx, 256);
  if (!err) err = mbedtls_gcm_auth_decrypt(&ctx, length, nonce, sizeof(nonce), nullptr, 0,
                                           bytes + length, 16, bytes, plain);
  mbedtls_gcm_free(&ctx);
  return !err;
}

bool RadioSession::open(const uint8_t *bytes, size_t size, uint8_t *plain) {
  if (size <= 16 || !channel) return false;
  if (received) {
    if (!decrypt(bytes, size - 16, plain)) return false;
    ++received;
    return true;
  }
  const auto &macs = Macs::list();
  for (unsigned i = 0; i < macs.count; ++i) {
    const uint8_t slot = (macs.active + i) % macs.count;
    if (!macs.accepts(slot, true)) continue;
    const auto *key = macs.entries[slot].key;
    if (!derive(key, "c2d", rx) || !decrypt(bytes, size - 16, plain)) continue;
    if (slot != macs.active) {
      JsonDocument hello;
      if (size > 2064 || deserializeJson(hello, static_cast<const uint8_t *>(plain), size - 16) ||
          hello["t"] != "hello") return false;
    }
    if (!derive(key, "d2c", tx) || !selectWirelessMac(slot, channel)) return false;
    ++received;
    return true;
  }
  return false;
}

bool RadioSession::seal(const char *line, size_t length, uint8_t *bytes) {
  if (!received) return false;
  uint8_t nonce[12];
  counterNonce(sent, nonce);
  mbedtls_gcm_context ctx;
  mbedtls_gcm_init(&ctx);
  int err = mbedtls_gcm_setkey(&ctx, MBEDTLS_CIPHER_ID_AES, tx, 256);
  if (!err) err = mbedtls_gcm_crypt_and_tag(&ctx, MBEDTLS_GCM_ENCRYPT, length, nonce, sizeof(nonce), nullptr, 0,
                reinterpret_cast<const uint8_t *>(line), bytes, 16, bytes + length);
  mbedtls_gcm_free(&ctx);
  if (err) return false;
  ++sent;
  return true;
}
