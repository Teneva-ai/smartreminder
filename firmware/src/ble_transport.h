#pragma once
#include <Arduino.h>

using BleMessage = void (*)(const String &);
void ble_init(const String &deviceId, BleMessage receive, void (*disconnected)());
void ble_poll();
void ble_send(const String &line);
bool ble_save_key(const char *hex);
bool ble_paired();

bool ble_copy_key(uint8_t (&out)[32]);
String ble_usb_proof(const char *challenge);
bool ble_active();
bool ble_modem_sleep();
bool ble_enabled();
bool ble_set_enabled(bool enabled);

void ble_voice_mode(bool active);
