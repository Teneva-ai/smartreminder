#pragma once
#ifndef SR_LAB_STREAM
#error "This header belongs exclusively to the isolated USB test build"
#endif

#include <Arduino.h>
#include <ArduinoJson.h>

namespace LabStream {
void begin();
void poll();
bool accept(JsonDocument &message);
void power(bool on);
void draw(int x, int y, int w, int h, uint16_t *pixels, int width, int height);
bool sample(int &key, uint16_t &x, uint16_t &y);
}
