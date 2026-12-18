#pragma once
#ifdef SR_MICROLINK
#include <ArduinoJson.h>
namespace BoardTailnet {
void init(const String &id);
void hello(JsonDocument &reply);
void configure(JsonObjectConst data);
void unpair();
void poll(void (*receive)(const String &));
void read(const String &id);
const char *status();
}
#endif
