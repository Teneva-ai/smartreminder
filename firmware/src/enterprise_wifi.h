#pragma once
#ifdef AGENTREMINDER_PASSPORT
#include <Arduino.h>
#include <ArduinoJson.h>
bool enterprise_valid(JsonObjectConst config);
bool enterprise_begin(JsonObjectConst config);
void enterprise_clear();
void enterprise_status(JsonObject result);
#endif
