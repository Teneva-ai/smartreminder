#pragma once
#ifdef AGENTREMINDER_PASSPORT
#include <Arduino.h>
#include <ArduinoJson.h>
using WifiMessage = void (*)(const String &);
void wifi_init(const String &id, WifiMessage receive, void (*disconnected)());
void wifi_poll();
void wifi_pairing_changed();
void wifi_send(const String &line);
bool wifi_configure(JsonObjectConst config);
void wifi_set_time(uint64_t seconds);
void wifi_status(JsonObject result);
String wifi_ip();
#endif
