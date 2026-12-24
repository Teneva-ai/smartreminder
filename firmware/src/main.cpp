#include "board_tailnet.h"
// AgentReminder firmware: USB CDC, BLE, and optional Wi-Fi transport for the same cards.
#include "ui_language.h"
#include <Arduino.h>
#include <ArduinoJson.h>
#include <mbedtls/base64.h>
#include <algorithm>
#include <vector>
#include "ui.h"
#include "usb_presence.h"
#include "ble_transport.h"
#include "mac_pairing.h"
#include "portable_key.h"
#include "wifi_transport.h"
#include "notification_sound.h"

#include <nvs_flash.h>

// Preserve pairing and other NVS data if Arduino cannot open the partition.
extern "C" esp_err_t __real_nvs_flash_init(void);
extern "C" esp_err_t __wrap_nvs_flash_init(void) {
  const esp_err_t error = __real_nvs_flash_init();
  if (error == ESP_ERR_NVS_NO_FREE_PAGES || error == ESP_ERR_NVS_NEW_VERSION_FOUND) return ESP_ERR_INVALID_STATE;
  return error;
}

#include "passport_history.h"
#ifdef AGENTREMINDER_PASSPORT
static constexpr size_t usbRxBuffer = 4096;
static constexpr char fwVersion[] = "0.3.59";
#else
static constexpr size_t usbRxBuffer = 16384;
#ifdef SR_MICROLINK
static constexpr char fwVersion[] = "0.3.39";
#else
static constexpr char fwVersion[] = "0.3.45";
#endif
#endif

static uint8_t historyLinks, sessionLinks;
static char voiceAttempt[33];
static bool streamingAudio;

static String usbBuf;
static String pairingId, pairingKey, pairingName, macChallenge, legacyRequest;
static UsbDiscovery usbDiscovery;
static uint32_t pairingAt, lastUsbPacket;
static bool usbActive, usbTrusted, usbModern, legacyPrompted;
static void disconnected(uint8_t channel);
static uint8_t wifiSyncLinks, syncChannel, verifyChannel;
static String verifyId;
static uint32_t syncId, syncStarted;
enum class SyncState { idle, pair, pending, saved, rejected, retry, checkMac, offline, upgrade };
static SyncState syncState;
static uint8_t dismissalLinks;
static std::vector<String> pendingDismissals;

const char *wifiSyncText() {
  if (wifi_verifying()) return wifi_policy() == WifiPolicy::off ? uiText("Turn on", "等开启") : uiText("Testing", "验证中");
  if (syncState == SyncState::pending && millis() - syncStarted >= 60000) syncState = SyncState::retry;
  switch (syncState) {
    case SyncState::pair: return uiText("Pair first", "先配对");
    case SyncState::pending: return uiText("Syncing", "同步中");
    case SyncState::rejected: return uiText("Not saved", "未保存");
    case SyncState::saved: return uiText("Saved", "已保存");
    case SyncState::retry: return uiText("Try again", "请重试");
    case SyncState::checkMac: return uiText("Check Mac", "查看电脑");
    case SyncState::offline: return uiText("USB / BT", "USB/蓝牙");
    case SyncState::upgrade: return uiText("Update Mac", "升级服务");
    default: return wifi_configured() ? uiText("Saved", "已保存") : uiText("From Mac", "从电脑");
  }
}

static String deviceId() {
  uint64_t mac = ESP.getEfuseMac();
  char b[13]; snprintf(b, sizeof b, "%04X%08X", (uint16_t)(mac >> 32), (uint32_t)mac);
  return String(b);
}

static void sendOn(uint8_t ch, JsonDocument &doc) {
  String s; serializeJson(doc, s); s += '\n';
  if ((ch & CH_USB)) Serial.print(s);
  if (ch & CH_BLE) ble_send(s);
  if (ch & CH_WIFI) wifi_send(s);
}

static void replyWifi(uint8_t channel, const String &id, WifiResult result) {
  if (result != WifiResult::busy)
    syncState = result == WifiResult::saved ? SyncState::saved : SyncState::rejected;
  if (!channel) return;
  JsonDocument r;
  r["t"] = "wifi-result"; r["id"] = id; r["ok"] = result == WifiResult::saved;
  if (result == WifiResult::storage) r["error"] = "wifi-save-failed";
  if (result == WifiResult::failed) r["error"] = "wifi-verify-failed";
  if (result == WifiResult::deferred) r["error"] = "wifi-deferred";
  if (result == WifiResult::busy) r["error"] = "wifi-sync-in-progress";
  sendOn(channel, r);
}

void wifi_verified(WifiResult result) {
  replyWifi(verifyChannel, verifyId, result);
  verifyChannel = 0;
  verifyId = "";
}

void requestWifiSync() {
  if (wifi_verifying() && wifi_policy() == WifiPolicy::on) return;
  if (syncState == SyncState::pending && millis() - syncStarted < 60000) return;
  if (!Macs::paired()) { syncState = SyncState::pair; return; }
  if (!ble_active() && !usbTrusted) { syncState = SyncState::offline; return; }
  if (ble_active() && (wifiSyncLinks & CH_BLE)) syncChannel = CH_BLE;
  else if (usbTrusted && (wifiSyncLinks & CH_USB)) syncChannel = CH_USB;
  else { syncState = SyncState::upgrade; return; }
  syncState = SyncState::pending;
  syncStarted = millis();
  syncId = esp_random() | 1u;
  JsonDocument msg;
  msg["t"] = "wifi-sync";
  msg["id"] = syncId;
  sendOn(syncChannel, msg);
}

void voiceTransport(uint8_t channel, bool active, bool abort) {
  streamingAudio = active;
  if (channel == CH_BLE) ble_voice_mode(active);
  if (abort && voiceAttempt[0]) {
    JsonDocument msg;
    msg["t"] = "voice-abort";
    msg["attempt"] = voiceAttempt;
    sendOn(channel, msg);
  }
  if (active || abort) voiceAttempt[0] = 0;
}

void sendVoice(uint8_t ch, const String &id, unsigned seq, const uint8_t *bytes, unsigned length, bool final) {
  unsigned char encoded[1370];
  size_t written;
  if (mbedtls_base64_encode(encoded, sizeof(encoded), &written, bytes, length)) return;
  JsonDocument doc;
  doc["t"] = "voice"; doc["id"] = id; doc["seq"] = seq;
  if (seq == 0) {
    voiceAttempt[0] = 0;
    if (sessionLinks & ch) {
      for (int i = 0; i < 4; ++i) snprintf(voiceAttempt + 8*i, 9, "%08x", unsigned(esp_random()));
    }
  }
  if (voiceAttempt[0]) doc["attempt"] = voiceAttempt;
  if (streamingAudio) doc["codec"] = "ima4";
  doc["data"] = reinterpret_cast<const char *>(encoded);
  doc["final"] = final;
  sendOn(ch, doc);
}

static void clearPairing() { pairingId = pairingKey = pairingName = ""; }

static void releaseUsb() {
  usbDiscovery = {};
  PortableKey::cancel();
  legacyRequest = "";
  legacyPrompted = false;
  usbTrusted = false;
  disconnected(CH_USB);
}

static bool macBusy() {
  return ui_busy() || pairingId.length() || PortableKey::pending() ||
         (syncState == SyncState::pending && millis() - syncStarted < 60000) ||
         (wifi_verifying() && wifi_policy() == WifiPolicy::on);
}

static void changeMac(uint8_t previous, uint8_t origin, bool forget = false) {
#ifdef SR_MICROLINK
  BoardTailnet::unpair();
#endif
  releaseUsb();
  if (origin != CH_BLE) {
    ble_pairing_changed();
    disconnected(CH_BLE);
  }
  if (origin != CH_WIFI) wifi_pairing_changed();
  pendingDismissals.clear();
  verifyChannel = 0;
  verifyId = "";
  syncState = SyncState::idle;
  ui_change_mac(previous, forget);
}

static void refreshUsb() {
  if (usbActive && usbModern) Serial.println("{\"t\":\"mac-changed\"}");
}

bool cycleMac() {
  const uint8_t previous = Macs::list().active;
  if (macBusy() || !Macs::cycle()) return false;
  if (previous != Macs::list().active) changeMac(previous, CH_LOCAL);
  refreshUsb();
  return true;
}

void requestForgetMac() {
  if (!Macs::paired() || macBusy()) return;
  Item it;
  it.setup = SetupAction::forget;
  it.channels = CH_LOCAL;
  it.id = Macs::challenge();
  it.at = millis();
  it.timeoutMs = 60000;
  it.title = uiText("Forget this Mac?", "移除此电脑？");
  const auto &macs = Macs::list();
  it.conversation = String(macs.active + 1) + "/" + String(unsigned(macs.count)) + " " + macs.entries[macs.active].name;
  ui_add_approval(it, false);
}

bool selectWirelessMac(uint8_t slot, uint8_t channel) {
  const uint8_t previous = Macs::list().active;
  if (slot == previous) return true;
  const bool idle = !usbTrusted && !ble_active() && !wifi_active() && !macBusy();
  if (!Macs::list().accepts(slot, idle)) return false;
  Macs::use(slot);
  changeMac(previous, channel);
  return true;
}

static void sendDismissals(uint8_t channels) {
  if (!channels || pendingDismissals.empty()) return;
  JsonDocument message;
  message["t"] = "dismiss";
  auto ids = message["ids"].to<JsonArray>();
  for (const auto &id : pendingDismissals) ids.add(id);
  sendOn(channels, message);
}

void sendNotificationRead(uint8_t channel, const String &id) {
#ifdef SR_MICROLINK
  if (channel & CH_TAILNET) BoardTailnet::read(id);
#endif
  if (!(historyLinks & channel) || id.length() != 36) return;
  JsonDocument doc;
  doc["t"] = "read";
  doc["ids"].to<JsonArray>().add(id);
  sendOn(historyLinks & channel, doc);
}

void sendNotificationDismissal(const String &id) {
  if (id.length() != 36) return;
  if (pendingDismissals.size() == NOTIFICATION_DISMISSAL_LIMIT) pendingDismissals.erase(pendingDismissals.begin());
  pendingDismissals.push_back(id);
  sendDismissals(dismissalLinks);
}

void sendDecision(const Item &it, const char *decision) {
  const bool allow = !strcmp(decision, "allow");
  if (it.setup == SetupAction::legacyUsb) {
    if (usbActive && !usbModern && allow && it.id == legacyRequest && millis() - it.at < it.timeoutMs) {
      usbTrusted = true;
      ui_set_connected_host(CH_USB, it.conversation);
    }
    legacyRequest = "";
    return;
  }
  if (it.setup == SetupAction::hubKey) {
    PortableKey::decide(it, allow && usbTrusted && usbModern);
    return;
  }
  if (it.setup == SetupAction::forget) {
    if (allow && !macBusy()) {
      const uint8_t previous = Macs::list().active;
      if (Macs::forget()) { changeMac(previous, CH_LOCAL, true); refreshUsb(); }
    }
    return;
  }
  JsonDocument d;
  d["t"] = "decision"; d["id"] = it.id; d["decision"] = decision;
  if (!strcmp(decision, "choice")) {
    if (!it.selection.inDetails || it.selection.index >= it.options.size()) return;
    d["index"] = it.selection.index;
  }
  if (it.setup == SetupAction::pair) {
    if (!pairingId.length() || it.id != pairingId || it.channels != CH_USB) return;
    if (allow) {
      const uint8_t previous = Macs::list().active;
      const bool saved = usbActive && millis() - pairingAt < 60000 && !ui_busy() &&
                         Macs::add(pairingKey.c_str(), pairingName.c_str());
      d["ble_paired"] = saved;
      if (saved) {
        changeMac(previous, CH_USB);
        usbTrusted = true;
        ui_set_connected_host(CH_USB, pairingName);
        String challenge = pairingId;
        challenge.replace("-", "");
        d["pairProof"] = Macs::proof(challenge.c_str(), Macs::list().active);
      } else d["decision"] = "skip";
    }
    clearPairing();
  }
  sendOn(it.channels, d);
}

// The first hello discovers the board. The next proves that the attached
// service knows one stored key. A name alone never selects an enrollment.
static void usbHello(JsonDocument &m, JsonDocument &reply) {
  const char *nonce = m["pairNonce"] | "";
  const bool modern = m["multiMac"] == 1;
  if (usbModern != modern) { clearPairing(); releaseUsb(); }
  reply["usbPairVersion"] = 1;
  reply["multiMac"] = 1;
  reply["macCount"] = Macs::list().count;
  const bool validNonce = Macs::validHex(nonce, 32);
  if (validNonce) reply["pairNonce"] = nonce;
  bool trusted = false;
  if (modern) {
    const bool answering = macChallenge.length() == 32 && m["macChallenge"] == macChallenge;
    const int found = answering ? Macs::identify(macChallenge, nonce, m["macAuth"] | "") : -1;
    const bool probe = !usbTrusted && validNonce && m["macChallenge"].isNull() && m["macAuth"].isNull();
    if (!usbDiscovery.repeated(probe ? nonce : nullptr, millis()) || macChallenge.isEmpty())
      macChallenge = Macs::challenge();
    reply["macChallenge"] = macChallenge;
    if (found < 0) {
      reply["macState"] = answering ? "unknown" : "probe";
    } else {
      const uint8_t previous = Macs::list().active;
      trusted = Macs::list().accepts(found, !macBusy());
      if (trusted) {
        Macs::use(found, m["host"] | "");
        if (previous != found) changeMac(previous, CH_USB);
      }
      reply["macState"] = trusted ? "active" : "standby";
      reply["pairProof"] = Macs::proof(nonce, found);
    }
  } else {
    // Older services cannot prove which Mac is attached. Preserve one-Mac
    // behavior. Once several are enrolled, require local consent to use the
    // currently selected slot over a legacy cable. No portable-key access.
    macChallenge = "";
    trusted = Macs::paired() && (usbTrusted || Macs::list().count == 1);
    if (Macs::paired()) reply["pairProof"] = Macs::proof(nonce, Macs::list().active);
    if (Macs::list().count > 1 && !trusted && !legacyPrompted && !macBusy()) {
      Item item;
      item.setup = SetupAction::legacyUsb;
      item.channels = CH_USB;
      item.at = millis();
      item.timeoutMs = 60000;
      legacyPrompted = true;
      legacyRequest = item.id = Macs::challenge();
      item.title = uiText("Allow old USB app?", "允许旧版 USB 服务？");
      item.conversation = Macs::list().entries[Macs::list().active].name;
      ui_add_approval(item, false);
    }
  }
  if (usbTrusted && !trusted) releaseUsb();
  usbModern = modern;
  usbTrusted = trusted;
  if (modern && trusted) PortableKey::hello(reply);
  if (trusted && ui_voice_offline(CH_USB)) reply["voiceRefresh"] = true;
#ifdef SR_MICROLINK
  if (trusted) BoardTailnet::hello(reply);
#endif
}

static void handle(const String &line, uint8_t ch) {
  JsonDocument m;
  if (deserializeJson(m, line)) return;
  const char *t = m["t"] | "";
  if (ch == CH_USB) {
    lastUsbPacket = millis();
    usbActive = true;
    if (!strcmp(t, "hub-key")) {
      if (usbTrusted && usbModern) PortableKey::request(m, deviceId(), macBusy());
      return;
    }
    if (!strcmp(t, "hub-key-cancel")) { PortableKey::cancel(m["id"] | ""); return; }
    if (!usbTrusted && strcmp(t, "hello") && strcmp(t, "ping") && strcmp(t, "ble-pair") &&
        !((!strcmp(t, "cancel") || !strcmp(t, "resolved")) && pairingId.length() && m["id"] == pairingId)) return;
  }

#ifdef SR_MICROLINK
  if ((ch == CH_USB || (ch == CH_BLE && ble_active()) || ch == CH_WIFI) && !strcmp(t, "tailnet-config")) {
    BoardTailnet::configure(m.as<JsonObjectConst>());
    return;
  }
#endif
  if (ch == CH_USB && !strcmp(t, "voice-ready")) {
    ui_restore_voice(ch, m["id"] | "");
    return;
  }
  if (!strcmp(t, "voice-result")) {
    if (voiceAttempt[0] && strcmp(voiceAttempt, m["attempt"] | "")) return;
    ui_voice_result(ch, m["id"] | "", m["seq"] | 999U, m["status"] | "");
    return;
  }
  if (!strcmp(t, "hello")) {
    JsonDocument r;
    if (ch == CH_USB) usbHello(m, r);
    const bool trusted = ch != CH_USB || usbTrusted;
    if (trusted) {
      if (ch == CH_WIFI) wifi_service_hello();
      wifiSyncLinks &= ~ch;
      if (ch != CH_WIFI && (m["wifiSync"] | 0) == 1) wifiSyncLinks |= ch;
      ui_set_connected_host(ch, m["host"] | "");
      if (m["notificationDismissals"] | false) dismissalLinks |= ch;
      else dismissalLinks &= ~ch;
    }
    r["t"] = "hello"; r["app"] = "agentreminder"; r["fw"] = fwVersion; r["id"] = deviceId();
    r["link"] = ch == CH_USB ? "usb" : ch == CH_BLE ? "ble" : "wifi";
    r["ble"] = 1; r["ble_paired"] = Macs::paired();
    r["interaction"] = true;
    r["questionPicker"] = 1;
    r["notificationDismissals"] = true;
    r["font_ok"] = ui_font_ok();
    r["sound"] = notification_sound_enabled();
    r["orientation"] = ui_landscape() ? "landscape" : "portrait";
#ifdef AGENTREMINDER_PASSPORT
    r["board"] = "folotoy-passport";
#else
    r["board"] = "waveshare-amoled-2.16";
#endif
    r["notificationHistory"] = passportHistoryLimit;
    r["notificationHistoryById"] = true;
    r["voiceSessions"] = 1;
    r["voiceStream"] = 1;
    if (trusted && (m["voiceSessions"] | 0U) == 1) sessionLinks |= ch;
    else sessionLinks &= ~ch;
    if (trusted && (m["notificationHistory"] | 0U) == passportHistoryLimit) historyLinks |= ch;
    else historyLinks &= ~ch;
    r["soundLevel"] = soundLevelName(notification_sound_level());
    r["bleModemSleep"] = ble_modem_sleep();
    r["wifi"] = 1; r["wifiEnterprise"] = true; r["bluetooth_enabled"] = ble_enabled();
    r["wifiVerify"] = 1;
    if (ch != CH_WIFI) r["wifiSync"] = 1;
    if (ui_battery_percent() >= 0) r["batteryPercent"] = ui_battery_percent();
    if (const char *power = ui_battery_power()) r["batteryPower"] = power;
    wifi_status(r["wifiStatus"].to<JsonObject>());
    const String ip = wifi_ip();
    if (ip.length()) r["ip"] = ip;
    sendOn(ch, r);
    sendDismissals(dismissalLinks & ch);
  } else if (!strcmp(t, "ping")) {
    JsonDocument r; r["t"] = "pong"; r["ts"] = m["ts"];
    r["bluetooth_enabled"] = ble_enabled();
    if (ch != CH_USB || usbTrusted) wifi_set_time((m["ts"] | uint64_t(0)) / 1000ULL);
    if (ui_battery_percent() >= 0) r["batteryPercent"] = ui_battery_percent();
    if (const char *power = ui_battery_power()) r["batteryPower"] = power;
    wifi_status(r["wifiStatus"].to<JsonObject>());
    sendOn(ch, r);
  } else if (!strcmp(t, "read")) {
    const auto ids = m["ids"].as<JsonArrayConst>();
    if (!(historyLinks & ch) || ids.size() > NOTIFICATION_DISMISSAL_LIMIT) return;
    for (JsonVariantConst value : ids) {
      const char *id = value | "";
      if (strlen(id) == 36) ui_read_notify(id);
    }
  } else if (!strcmp(t, "dismiss")) {
    const auto ids = m["ids"].as<JsonArrayConst>();
    if (!(dismissalLinks & ch) || ids.size() > NOTIFICATION_DISMISSAL_LIMIT) return;
    for (JsonVariantConst value : ids) {
      const char *id = value | "";
      if (strlen(id) != 36) continue;
      ui_dismiss_notify(id);
      pendingDismissals.erase(std::remove(pendingDismissals.begin(), pendingDismissals.end(), id), pendingDismissals.end());
    }
  } else if (!strcmp(t, "approval") || !strcmp(t, "notify") || (!strcmp(t, "ble-pair") && ch == CH_USB)) {
    const bool pairing = !strcmp(t, "ble-pair");
    Item it;
    it.id = m["id"] | ""; it.agent = m["agent"] | "agent";
    it.sessionId = m["sessionId"] | "";
    it.conversation = m["conversation"] | uiText("Untitled chat", "未命名对话"); it.reason = m["reason"] | "";
    it.voiceReply = (m["voiceReply"] | false) && it.agent == "codex" && it.id.length() == 36;
    if (!strcmp(t, "notify")) it.detail = m["detail"] | "";
    it.title = m["title"] | ""; it.channels = ch; it.at = millis();
    if (!pairing) {
      const char *receivedTime = m["receivedTime"] | "";
      if (strlen(receivedTime) == 11 && strspn(receivedTime, "0123456789- :") == 11) it.receivedTime = receivedTime;
      it.receivedAt = m["ts"] | uint64_t{0};
      it.sequence = m["sequence"] | uint64_t{0};
    }
    it.interaction = (m["interaction"] | false) || !strcmp(m["kind"] | "", "input");
    if (it.interaction) {
      it.leftChoice = m["choices"][0] | "";
      it.rightChoice = m["choices"][1] | "";
      const auto options = m["questionOptions"].as<JsonArrayConst>();
      if (!strcmp(t, "approval") && it.agent == "codex" && it.id.length() == 36 &&
          (historyLinks & ch) && options.size() >= 2 && options.size() <= 16) {
        for (JsonVariantConst option : options) {
          const char *value = option | "";
          if (!*value) { it.options.clear(); break; }
          it.options.emplace_back(value);
        }
        if (!it.options.empty()) it.leftChoice = it.rightChoice = "";
        it.voiceSessions = sessionLinks & ch;
        it.voiceStream = it.voiceSessions && (m["voiceStream"] | 0U) == 1;
        it.voiceReply = it.voiceStream && it.voiceReply;
      }
    }
    it.timeoutMs = constrain(m["timeout"] | static_cast<int>(DEFAULT_APPROVAL_SECONDS), 1, 3600) * 1000UL;
    if (pairing) {
      const char *candidate = m["key"] | "";
      String nonce = it.id;
      nonce.replace("-", "");
      if (it.id.length() != 36 || !Macs::validHex(nonce.c_str(), 32) || !Macs::validHex(candidate, 64)) return;
      if (legacyRequest.length()) {
        ui_remove(legacyRequest, SetupAction::legacyUsb);
        legacyRequest = "";
      }
      if (macBusy() || Macs::list().count == PairedMacs::limit) {
        JsonDocument denied;
        denied["t"] = "decision"; denied["id"] = it.id; denied["decision"] = "skip";
        denied["error"] = macBusy() ? "device-busy" : "mac-limit";
        sendOn(ch, denied);
        return;
      }
      it.setup = SetupAction::pair;
      it.interaction = false;
      it.reason = "";
      it.title = Macs::paired() ? uiText("Add this Mac?", "添加电脑？") : uiText("Pair this Mac?", "配对这台电脑");
      if (usbModern && m["multiMac"] == 1) it.title += "\n" + Macs::pairCode(candidate, it.id);
      PairedMacs display;
      display.label(0, it.conversation.c_str());
      pairingName = it.conversation = display.entries[0].name;
      pairingId = it.id; pairingKey = candidate; pairingAt = millis();
      it.timeoutMs = 60000;
    } else if (it.agent != "setup") {
      it.host = m["host"] | "";
      if (it.host.isEmpty()) it.host = ui_connected_host(ch);
      if (it.host.isEmpty()) it.host = uiText("Unknown Mac", "未知主机");
      it.project = m["project"] | "";
      if (it.project.isEmpty()) it.project = uiText("Untitled project", "未命名项目");
    }
    if (pairing || !strcmp(t, "approval")) ui_add_approval(it, !pairing);
    else {
      it.completed = !strcmp(m["kind"] | "", "done");
      it.voiceSessions = sessionLinks & ch;
      it.voiceStream = it.voiceSessions && (m["voiceStream"] | 0U) == 1;
      it.voiceReason = m["voiceReason"] | "";
      it.voiceRemote = m["voiceRemote"] | false;
      it.history = (historyLinks & ch) && (m["history"] | false);
      if (it.history) it.unread = m["unread"] | true;
      ui_add_notify(it);
    }
  } else if (!strcmp(t, "resolved") || !strcmp(t, "cancel")) {
    const char *id = m["id"] | "";
    if (pairingId == id) {
      if (ch != CH_USB) return;
      ui_remove(id, SetupAction::pair);
      clearPairing();
      return;
    }
    ui_remove(id);
  } else if (!strcmp(t, "wifi-sync-result") && syncState == SyncState::pending &&
             ch == syncChannel && (m["id"] | 0u) == syncId) {
    const char *status = m["status"] | "";
    syncState = !strcmp(status, "saved") ? SyncState::saved :
                !strcmp(status, "check-mac") ? SyncState::checkMac : SyncState::retry;
  } else if (!strcmp(t, "wifi") && (ch == CH_USB || (ch == CH_BLE && ble_active()))) {
    const String requestId = m["id"] | "";
    if (requestId.length() > 64) return;
    const auto result = wifi_configure(m.as<JsonObjectConst>());
    if (result == WifiResult::pending) {
      verifyId = requestId;
      verifyChannel = ch;
    } else replyWifi(ch, requestId, result);
  }
}

static void pump(Stream &s, String &buf, uint8_t ch) {
  while (s.available()) {
    char c = s.read();
    if (c == '\n') { buf.trim(); if (buf.length() && buf[0] == '{') handle(buf, ch); buf = ""; }
    else if (buf.length() < 16384) buf += c;
  }
}

static void disconnected(uint8_t channel) {
  if (verifyChannel == channel) verifyChannel = 0;
  wifiSyncLinks &= ~channel;
  if (syncState == SyncState::pending && syncChannel == channel) syncState = SyncState::retry;
  dismissalLinks &= ~channel;
  historyLinks &= ~channel;
  sessionLinks &= ~channel;
  ui_remove_channel(channel);
}

void setup() {
#ifdef AGENTREMINDER_PASSPORT
  setCpuFrequencyMhz(80);
#endif
  Serial.setRxBufferSize(usbRxBuffer);
  Serial.begin(115200);
  ui_init();
  Macs::init(deviceId());
  ble_init(deviceId(), [](const String &line) { handle(line, CH_BLE); }, [] {
    disconnected(CH_BLE);
  });
#ifdef SR_MICROLINK
  BoardTailnet::init(deviceId());
#endif
  wifi_init(deviceId(), [](const String &line) { handle(line, CH_WIFI); }, [] {
    disconnected(CH_WIFI);
  });
}

void loop() {
  pump(Serial, usbBuf, CH_USB);
  static UsbPresence presence;
  const bool unplugged = presence.disconnected(Serial.isPlugged(), millis());
  if (usbActive && (unplugged || millis() - lastUsbPacket > 40000UL)) {
    Serial.printf("{\"t\":\"log\",\"msg\":\"USB lost %s\"}\n", unplugged ? "plug" : "timeout");
    usbActive = false;
    usbBuf = "";
    clearPairing();
    macChallenge = "";
    releaseUsb();
  }
  if (pairingId.length() && millis() - pairingAt >= 60000UL) clearPairing();
  PortableKey::poll();
  ble_poll();
  wifi_poll();
#ifdef SR_MICROLINK
  BoardTailnet::poll([](const String &line) { handle(line, CH_TAILNET); });
#endif

  ui_loop();
  delay(5);
}
