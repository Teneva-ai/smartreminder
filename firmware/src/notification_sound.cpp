#include "notification_sound.h"
#include "notification_cooldown.h"
#include "notification_cue.h"

#include <Arduino.h>
#include <Wire.h>
#include <atomic>
#include <driver/i2s.h>
#include <nvs.h>

namespace {
constexpr auto audioPort = I2S_NUM_0;
constexpr size_t blockFrames = 128;
#ifdef AGENTREMINDER_PASSPORT
constexpr i2s_pin_config_t audioPins{6, 5, 3, 2, I2S_PIN_NO_CHANGE};
constexpr uint8_t volume = 0xB2;
#else
// Waveshare Touch AMOLED 2.16 audio pins: MCLK, BCLK, LRCK, DAC data.
constexpr i2s_pin_config_t audioPins{42, 9, 45, 8, I2S_PIN_NO_CHANGE};
constexpr int ampEnablePin = 46;  // Active-high PA_CTRL
constexpr uint8_t volume = 0xD0;
#endif
constexpr uint8_t codecAddress = 0x18;
constexpr uint8_t dacMute = 0x31;
constexpr uint8_t dacVolume = 0x32;
constexpr char preference[] = "sound";
std::atomic<SoundLevel> level{SoundLevel::muted};
TaskHandle_t worker = nullptr;
NotificationCooldown cooldown;
NotificationCue cue;

struct Register {
  uint8_t address;
  uint8_t value;
};

bool writeCodec(uint8_t address, uint8_t value) {
  Wire.beginTransmission(codecAddress);
  Wire.write(address);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}

bool startCodec() {
  // Both boards use the ES8311 as an I2S slave with a 4.096 MHz external
  // master clock, 16 kHz sample rate, two 16-bit slots and DAC output.
  // https://github.com/espressif/esp-bsp/blob/master/components/es8311/es8311.c
  writeCodec(0x44, 0x08); // The first transaction can fail as the codec wakes.
  if (!writeCodec(0x44, 0x08) || !writeCodec(0x00, 0x1F)) return false;
  vTaskDelay(pdMS_TO_TICKS(20));
  constexpr Register settings[] = {
    {0x00, 0x00}, {0x00, 0x80}, {dacMute, 0x60},
    {0x01, 0x3F}, {0x02, 0x00}, {0x03, 0x10}, {0x04, 0x10},
    {0x05, 0x00}, {0x06, 0x03}, {0x07, 0x00}, {0x08, 0xFF},
    {0x09, 0x0C}, {0x0A, 0x4C},
    {0x0D, 0x01}, {0x0E, 0x02}, {0x12, 0x00}, {0x13, 0x10},
    {0x37, 0x08}, {dacVolume, volume},
  };
  for (const auto &reg : settings) {
    if (!writeCodec(reg.address, reg.value)) return false;
  }
  vTaskDelay(pdMS_TO_TICKS(50));
  return true;
}

void stopCodec() {
  // The codec's full power-down sequence runs before stopping I2S clocks.
  // https://github.com/espressif/esp-audio-dev/blob/main/esp_codec_dev/device/es8311/es8311.c
  writeCodec(dacMute, 0x60);
#ifndef AGENTREMINDER_PASSPORT
  digitalWrite(ampEnablePin, LOW);
#endif
  constexpr Register shutdown[] = {
    {dacVolume, 0x00}, {0x17, 0x00}, {0x0E, 0xFF},
    {0x12, 0x02}, {0x14, 0x00}, {0x0D, 0xFA}, {0x15, 0x00}, {0x02, 0x10},
    {0x00, 0x00}, {0x00, 0x1F}, {0x01, 0x30}, {0x01, 0x00}, {0x45, 0x00},
    {0x0D, 0xFC}, {0x02, 0x00},
  };
  for (const auto &reg : shutdown) writeCodec(reg.address, reg.value);
}

bool playCue(SoundLevel selected, unsigned &bursts) {
  int16_t stereo[2 * blockFrames]{};
  bool previousSignal = false;
  if (level.load() != selected) return true;
#ifndef AGENTREMINDER_PASSPORT
  digitalWrite(ampEnablePin, HIGH);
  // Allow the NS4150B to leave shutdown before sending the first samples.
  // Its typical wake time is 35 ms.
  vTaskDelay(pdMS_TO_TICKS(80));
#endif
  if (!writeCodec(dacMute, 0x00)) return false;
  for (size_t start = 0; start < cue.frames && level.load() == selected; start += blockFrames) {
    const size_t frames = min(blockFrames, cue.frames - start);
    const bool signal = cue.renderStereo(stereo, start, frames, selected);
    const size_t bytes = frames * 2 * sizeof(stereo[0]);
    size_t written = 0;
    if (i2s_write(audioPort, stereo, bytes, &written, pdMS_TO_TICKS(40)) != ESP_OK ||
        written != bytes) return false;
    if (signal && !previousSignal) ++bursts;
    previousSignal = signal;
  }
  // Allow the final DMA buffers to drain before muting and stopping their clock.
  if (level.load() == selected) vTaskDelay(pdMS_TO_TICKS(40));
  return true;
}

void runAudio(void *) {
  // Synthesis can outlast a DMA buffer on the C3. Prepare the cue once before starting I2S.
  cue.prepare();
#ifdef AGENTREMINDER_PASSPORT
  bool wireReady = false;
#endif
  for (;;) {
    ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
    const auto selected = level.load();
    if (selected == SoundLevel::muted) continue;
#ifdef AGENTREMINDER_PASSPORT
    if (!wireReady) wireReady = Wire.begin(10, 7, 100000);
    if (!wireReady) {
      Serial.println("{\"t\":\"log\",\"msg\":\"Notification sound I2C unavailable\"}");
      continue;
    }
#endif
    // Waveshare already uses Wire for touch and the PMIC.
    i2s_config_t config{};
    config.mode = i2s_mode_t(I2S_MODE_MASTER | I2S_MODE_TX);
    config.sample_rate = cue.sampleRate;
    config.bits_per_sample = I2S_BITS_PER_SAMPLE_16BIT;
    config.channel_format = I2S_CHANNEL_FMT_RIGHT_LEFT;
    config.communication_format = I2S_COMM_FORMAT_STAND_I2S;
    config.dma_buf_count = 4;
    config.dma_buf_len = blockFrames;
    config.tx_desc_auto_clear = true;
    config.mclk_multiple = I2S_MCLK_MULTIPLE_256;
    if (i2s_driver_install(audioPort, &config, 0, nullptr) != ESP_OK) {
      Serial.println("{\"t\":\"log\",\"msg\":\"Notification sound I2S unavailable\"}");
      continue;
    }
    const bool i2sReady = i2s_set_pin(audioPort, &audioPins) == ESP_OK &&
      i2s_zero_dma_buffer(audioPort) == ESP_OK;
    const bool codecReady = i2sReady && startCodec();
    const uint32_t pcmStarted = millis();
    unsigned bursts = 0;
    const bool played = codecReady && playCue(selected, bursts);
    const uint32_t pcmMs = millis() - pcmStarted;
    if (i2sReady) stopCodec();
    i2s_driver_uninstall(audioPort);
    if (played && level.load() == selected) {
      Serial.printf("{\"t\":\"log\",\"msg\":\"Notification sound %s: %u PCM bursts written in %lu ms\"}\n",
                    soundLevelName(selected), bursts, static_cast<unsigned long>(pcmMs));
    }
    if (!played) Serial.println("{\"t\":\"log\",\"msg\":\"Notification sound failed\"}");
  }
}

bool queueCue() {
  if (!worker && xTaskCreate(runAudio, "ar-sound", 4096, nullptr, 1, &worker) != pdPASS) return false;
  xTaskNotifyGive(worker);
  return true;
}
}

void notification_sound_init() {
#ifndef AGENTREMINDER_PASSPORT
  pinMode(ampEnablePin, OUTPUT);
  digitalWrite(ampEnablePin, LOW);
#endif
  nvs_handle_t prefs;
  const esp_err_t opened = nvs_open("ar", NVS_READONLY, &prefs);
  if (opened == ESP_ERR_NVS_NOT_FOUND) {
    level.store(SoundLevel::loud);
  } else if (opened == ESP_OK) {
    uint8_t stored = 0;
    const esp_err_t read = nvs_get_u8(prefs, preference, &stored);
    if (read == ESP_ERR_NVS_NOT_FOUND) level.store(SoundLevel::loud);
    else if (read == ESP_OK) level.store(savedSoundLevel(stored));
    nvs_close(prefs);
  }
}

SoundLevel notification_sound_level() { return level.load(); }
bool notification_sound_enabled() { return level.load() != SoundLevel::muted; }

bool notification_sound_toggle() {
  const auto next = nextSoundLevel(level.load());
  level.store(next);
#ifdef AGENTREMINDER_PASSPORT
  // An explicit preview must not suppress or be suppressed by incoming cards.
  if (next != SoundLevel::muted) queueCue();
#endif
  nvs_handle_t prefs;
  if (nvs_open("ar", NVS_READWRITE, &prefs) != ESP_OK) return false;
  const bool saved = nvs_set_u8(prefs, preference, static_cast<uint8_t>(next)) == ESP_OK && nvs_commit(prefs) == ESP_OK;
  nvs_close(prefs);
  if (saved) Serial.printf("{\"t\":\"log\",\"msg\":\"Notification sound %s\"}\n", soundLevelName(next));
  return saved;
}

void notification_sound_notify() {
  if (!notification_sound_enabled()) return;
  const uint32_t now = millis();
  // A burst of cards still produces one brief cue.
  if (!cooldown.ready(now)) return;
  if (queueCue()) cooldown.record(now);
}
