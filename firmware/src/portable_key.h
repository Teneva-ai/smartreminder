#pragma once
#include <ArduinoJson.h>
#include "ui.h"

// Only the Mac menu can open the encrypted account key. The board never
// handles a Hub credential, Wi-Fi password or passphrase in this protocol.
namespace PortableKey {
void hello(JsonDocument &reply);
bool pending();
void cancel(const char *id = nullptr);
void request(JsonDocument &message, const String &device, bool busy);
void decide(const Item &item, bool allow);
void poll();
}
