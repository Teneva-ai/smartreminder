#pragma once
#include <Arduino.h>
#include <ArduinoJson.h>
#include "passport_radio.h"
WifiPolicy wifi_policy();
bool wifi_set_policy(WifiPolicy value);
bool wifi_configured();
bool wifi_can_retry();
void wifi_connect_now();
const char *wifi_state_text();

using WifiMessage = void (*)(const String &);
void wifi_init(const String &id, WifiMessage receive, void (*disconnected)());
void wifi_poll();
void wifi_pairing_changed();
void wifi_send(const String &line);
bool wifi_configure(JsonObjectConst config);
void wifi_set_time(uint64_t seconds);
void wifi_status(JsonObject result);
String wifi_ip();
