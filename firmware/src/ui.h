#pragma once
#include <Arduino.h>
#include <vector>
#include "passport_menu.h"

// Channel bitmask: which link(s) an item came from, so the decision goes back the same way.
enum : uint8_t { CH_USB = 1, CH_WIFI = 2, CH_BLE = 4, CH_TAILNET = 8, CH_LOCAL = 16 };
constexpr uint32_t DEFAULT_APPROVAL_SECONDS = 300;
constexpr size_t NOTIFICATION_DISMISSAL_LIMIT = 100;

enum class SetupAction : uint8_t { none, pair, hubKey, forget, legacyUsb };
struct Item {
  SetupAction setup = SetupAction::none;
  String id, agent, sessionId, conversation, reason, detail, title, host, project, receivedTime, leftChoice, rightChoice;
  std::vector<String> options;
  QuestionCursor selection;
  bool voiceReply = false, voiceOffline = false, completed = false, interaction = false;
  bool unread = true, history = false, voiceSessions = false, voiceRemote = false;
  String voiceReason;
  bool voiceStream = false;
  uint8_t channels = 0;
  uint32_t at = 0, timeoutMs = DEFAULT_APPROVAL_SECONDS * 1000UL;
  uint64_t receivedAt = 0, sequence = 0;
};

// Implemented in main.cpp: send a decision ("allow" | "deny" | "skip") back to the host.
bool cycleMac();
void requestForgetMac();
bool ui_busy();
void ui_change_mac(uint8_t previous, bool forgotten);
void requestWifiSync();
const char *wifiSyncText();
void sendDecision(const Item &it, const char *decision);
void sendNotificationDismissal(const String &id);
void voiceTransport(uint8_t channel, bool active, bool abort = false);
void sendNotificationRead(uint8_t channel, const String &id);
void ui_read_notify(const String &id);

void ui_init();
void ui_loop();
void ui_add_approval(const Item &it, bool audible = true);
void ui_add_notify(const Item &it);
void ui_dismiss_notify(const String &id);
void ui_remove(const String &id, SetupAction setup = SetupAction::none);
void ui_set_connected_host(uint8_t channel, const String &host);
const String &ui_connected_host(uint8_t channel);
void ui_remove_channel(uint8_t channel);
bool ui_voice_offline(uint8_t channel);
void ui_restore_voice(uint8_t channel, const String &id);

int ui_battery_percent();
const char *ui_battery_power();
bool ui_font_ok();
bool ui_landscape();

void sendVoice(uint8_t ch, const String &id, unsigned seq, const uint8_t *bytes, unsigned length, bool final);
void ui_voice_result(uint8_t ch, const String &id, unsigned seq, const String &status);
