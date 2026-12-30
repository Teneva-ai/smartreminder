// Standalone Arduino-ESP32 control. No SmartReminder source or probe hooks.
#include <Arduino.h>
#include <BLEDevice.h>
#include <esp_bt_main.h>

void setup() {
  Serial.begin(115200);
  delay(350);
#ifdef CONFIG_FREERTOS_WATCHPOINT_END_OF_STACK
  constexpr int watch = CONFIG_FREERTOS_WATCHPOINT_END_OF_STACK;
#else
  constexpr int watch = 0;
#endif
  Serial.printf("SDK idle=%d watch=%d before BLE\n", CONFIG_FREERTOS_IDLE_TASK_STACKSIZE, watch);
  BLEDevice::init("Minimal");
  if (esp_bluedroid_get_status() != ESP_BLUEDROID_STATUS_ENABLED) {
    Serial.println("BLE FAILED");
    return;
  }
  BLEDevice::startAdvertising();
  Serial.println("BLE ADVERTISING");
}

void loop() {
  delay(1000);
  Serial.println("Loop alive");
}
