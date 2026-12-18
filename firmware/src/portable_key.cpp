#include "portable_key.h"
#include "mac_pairing.h"
#include "ui_language.h"
#include <Preferences.h>

namespace PortableKey {
namespace {
constexpr char storage[] = "hub-sealed";
constexpr size_t envelopeLength = 154; // hex: version, salt, GCM nonce, 32-byte ciphertext, tag
String challenge, requestId, operation, envelope, binding;
uint32_t started;

bool valid(const String &value) {
  return value.length() == envelopeLength && value.startsWith("01") && Macs::validHex(value.c_str(), envelopeLength);
}

void finish(const char *status, const String &result = "") {
  JsonDocument reply;
  reply["t"] = "hub-key-result";
  reply["id"] = requestId;
  reply["status"] = status;
  if (result.length()) reply["sealed"] = result;
  reply["proof"] = Macs::sign("sr-key-result-v1:" + binding + status + ":" + result);
  String line;
  if (!reply.overflowed() && serializeJson(reply, line)) Serial.println(line);
  challenge = requestId = operation = envelope = binding = "";
}
}

void hello(JsonDocument &reply) {
  Preferences prefs;
  if (!prefs.begin("ar", true)) return;
  if (challenge.isEmpty()) challenge = Macs::challenge();
  reply["keyChallenge"] = challenge;
  reply["hubKeySaved"] = prefs.isKey(storage);
}

bool pending() { return requestId.length(); }

void cancel(const char *id) {
  if (id && requestId != id) return;
  if (pending()) ui_remove(requestId, SetupAction::hubKey);
  challenge = requestId = operation = envelope = binding = "";
}

void request(JsonDocument &message, const String &device, bool busy) {
  if (pending() || challenge.length() != 32 || message["challenge"] != challenge) return;
  const String id = message["id"] | "";
  const String op = message["op"] | "";
  const String data = message["sealed"] | "";
  const bool write = op == "save" || op == "replace";
  if (!Macs::validHex(id.c_str(), 32) || (!write && op != "read" && op != "erase") ||
      (write ? !valid(data) : data.length() != 0)) return;
  const String prefix = device + ":" + challenge + ":" + id + ":" + op + ":";
  if (!Macs::matches(Macs::sign("sr-key-v1:" + prefix + data), message["auth"] | "")) return;
  binding = prefix;
  requestId = id;
  operation = op;
  envelope = data;
  if (busy) { finish("busy"); return; }
  started = millis();
  Item item;
  item.id = id;
  item.setup = SetupAction::hubKey;
  item.channels = CH_USB;
  item.at = started;
  item.timeoutMs = 60000;
  item.title = op == "read" ? uiText("Sign in on this Mac?", "允许此电脑登录联机账户？") :
               op == "erase" ? uiText("Erase Hub key?", "删除设备上的联机密钥？") :
               op == "replace" ? uiText("Replace Hub key?", "替换设备上的联机密钥？") :
                                uiText("Save Hub key?", "保存加密的联机密钥？");
  item.conversation = Macs::list().entries[Macs::list().active].name;
  ui_add_approval(item, false);
}

void decide(const Item &item, bool allow) {
  if (!pending() || item.id != requestId || item.setup != SetupAction::hubKey) return;
  if (!allow || millis() - started >= 60000) { finish("denied"); return; }
  Preferences prefs;
  if (!prefs.begin("ar", false)) { finish("storage"); return; }
  const bool exists = prefs.isKey(storage);
  if (exists != (operation != "save")) { finish("changed"); return; }
  if (operation == "read") {
    const String stored = prefs.getString(storage, "");
    if (valid(stored)) finish("ok", stored);
    else finish("storage");
  } else if (operation == "erase") {
    finish(prefs.remove(storage) ? "ok" : "storage");
  } else {
    finish(prefs.putString(storage, envelope) == envelopeLength ? "ok" : "storage");
  }
}

void poll() {
  if (!pending() || millis() - started < 60000) return;
  ui_remove(requestId, SetupAction::hubKey);
  finish("timeout");
}
}
