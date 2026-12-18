#pragma once
#include <Arduino.h>

using BleMessage = void (*)(const String &);
void ble_init(const String &deviceId, BleMessage receive, void (*disconnected)());
void ble_poll();
void ble_send(const String &line);
void ble_pairing_changed();
bool ble_active();
bool ble_modem_sleep();
bool ble_enabled();
bool ble_set_enabled(bool enabled);

void ble_voice_mode(bool active);
