#include "enterprise_wifi.h"
#ifdef AGENTREMINDER_PASSPORT
#include <WiFi.h>
#include <esp_wpa2.h>
#include <mbedtls/ssl.h>
#include <mbedtls/sha256.h>
#include <mbedtls/x509_crt.h>

namespace {
portMUX_TYPE pinMutex = portMUX_INITIALIZER_UNLOCKED;
bool pinEnabled;
bool pinMatched, pinRejected;
uint32_t verificationFlags;
uint8_t serverPin[32];
// The SDK may retain these pointers for the duration of authentication.
String identity, username, password, caPem;
bool text(JsonVariantConst value, size_t minimum, size_t maximum) {
  if (!value.is<const char *>()) return false;
  const auto string = value.as<JsonString>();
  return string.size() >= minimum && string.size() <= maximum && strlen(string.c_str()) == string.size();
}
int verifyServer(void *, mbedtls_x509_crt *cert, int depth, uint32_t *flags) {
  if (depth != 0) return 0;
  uint8_t expected[32], actual[32];
  bool enabled;
  portENTER_CRITICAL(&pinMutex);
  enabled = pinEnabled; memcpy(expected, serverPin, sizeof(expected));
  portEXIT_CRITICAL(&pinMutex);
  const bool matches = enabled && mbedtls_sha256_ret(cert->raw.p, cert->raw.len, actual, 0) == 0 && !memcmp(actual, expected, sizeof(actual));
  if (!matches) *flags |= MBEDTLS_X509_BADCERT_OTHER;
  portENTER_CRITICAL(&pinMutex);
  pinMatched = matches; pinRejected = !matches; verificationFlags = *flags;
  portEXIT_CRITICAL(&pinMutex);
  // Keep all original chain, validity, EKU and signature errors.
  return 0;
}
}

// IDF 4.4 has no public EAP server-name/pin API. Its TLS adapter calls
// ssl_conf_ca_chain when a CA is configured. Add a leaf pin here while
// retaining VERIFY_REQUIRED and the SDK's normal chain verification.
extern "C" void __real_mbedtls_ssl_conf_ca_chain(mbedtls_ssl_config *, mbedtls_x509_crt *, mbedtls_x509_crl *);
extern "C" void __wrap_mbedtls_ssl_conf_ca_chain(mbedtls_ssl_config *config, mbedtls_x509_crt *ca, mbedtls_x509_crl *crl) {
  __real_mbedtls_ssl_conf_ca_chain(config, ca, crl);
  portENTER_CRITICAL(&pinMutex);
  const bool enabled = pinEnabled;
  portEXIT_CRITICAL(&pinMutex);
  if (enabled) mbedtls_ssl_conf_verify(config, verifyServer, nullptr);
}

bool enterprise_valid(JsonObjectConst config) {
  const auto eap = config["eap"].as<JsonObjectConst>();
  if (strcmp(eap["method"] | "", "peap-mschapv2") || !text(eap["identity"], 1, 127) ||
      !text(eap["username"], 1, 127) || !text(eap["password"], 1, 512) || !text(eap["caPem"], 1, 4096)) return false;
  const char *pin = eap["serverSha256"] | "";
  if (strlen(pin) != 64 || strspn(pin, "0123456789abcdef") != 64) return false;
  const uint64_t clock = config["unixTime"] | uint64_t(0);
  if (clock < 1704067200ULL || clock > 4102444800ULL) return false;
  mbedtls_x509_crt ca; mbedtls_x509_crt_init(&ca);
  const char *pem = eap["caPem"];
  const int result = mbedtls_x509_crt_parse(&ca, reinterpret_cast<const uint8_t *>(pem), strlen(pem) + 1);
  const bool valid = result == 0 && ca.ca_istrue;
  mbedtls_x509_crt_free(&ca);
  return valid;
}

void enterprise_clear() {
  esp_wifi_sta_wpa2_ent_disable();
  esp_wifi_sta_wpa2_ent_clear_identity(); esp_wifi_sta_wpa2_ent_clear_username();
  esp_wifi_sta_wpa2_ent_clear_password(); esp_wifi_sta_wpa2_ent_clear_ca_cert();
  portENTER_CRITICAL(&pinMutex);
  pinEnabled = false; pinMatched = pinRejected = false; verificationFlags = 0;
  memset(serverPin, 0, sizeof(serverPin));
  portEXIT_CRITICAL(&pinMutex);
  identity = username = password = caPem = "";
}

void enterprise_status(JsonObject result) {
  portENTER_CRITICAL(&pinMutex);
  const bool matched = pinMatched, rejected = pinRejected;
  const uint32_t flags = verificationFlags;
  portEXIT_CRITICAL(&pinMutex);
  result["pinMatched"] = matched; result["pinRejected"] = rejected; result["tlsFlags"] = flags;
}

bool enterprise_begin(JsonObjectConst config) {
  if (!enterprise_valid(config)) return false;
  const auto eap = config["eap"];
  identity = eap["identity"].as<String>(); username = eap["username"].as<String>();
  password = eap["password"].as<String>(); caPem = eap["caPem"].as<String>();
  const char *hex = eap["serverSha256"];
  portENTER_CRITICAL(&pinMutex);
  for (size_t i = 0; i < sizeof(serverPin); ++i) {
    const char byte[]{hex[2 * i], hex[2 * i + 1], 0}; serverPin[i] = strtoul(byte, nullptr, 16);
  }
  pinEnabled = true;
  portEXIT_CRITICAL(&pinMutex);
  esp_err_t result = esp_wifi_sta_wpa2_ent_set_identity(reinterpret_cast<const uint8_t *>(identity.c_str()), identity.length());
  if (!result) result = esp_wifi_sta_wpa2_ent_set_username(reinterpret_cast<const uint8_t *>(username.c_str()), username.length());
  if (!result) result = esp_wifi_sta_wpa2_ent_set_password(reinterpret_cast<const uint8_t *>(password.c_str()), password.length());
  if (!result) result = esp_wifi_sta_wpa2_ent_set_ca_cert(reinterpret_cast<const uint8_t *>(caPem.c_str()), caPem.length() + 1);
  if (!result) result = esp_wifi_sta_wpa2_ent_set_disable_time_check(false);
  if (!result) result = esp_wifi_sta_wpa2_ent_enable();
  if (result) { enterprise_clear(); return false; }
  WiFi.begin(config["ssid"].as<const char *>());
  return true;
}
#endif
