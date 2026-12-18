#pragma once
#include <Arduino.h>
#include "paired_macs.h"

namespace Macs {
void init(const String &id);
const PairedMacs &list();
bool paired();
bool add(const char *hex, const char *name);
bool cycle();
bool forget();
void use(uint8_t slot, const char *name = nullptr);
const uint8_t *key();
String proof(const char *nonce, uint8_t slot);
String sign(const String &message);
int identify(const String &challenge, const char *nonce, const char *auth);
String pairCode(const char *hex, const String &request);
String challenge();
bool matches(const String &expected, const char *actual);
bool validHex(const char *text, size_t length);
}

// Called only after authenticating the first encrypted frame, before dispatch.
bool selectWirelessMac(uint8_t slot, uint8_t channel);
