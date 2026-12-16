#include "notification_sound.h"
#include "notification_cooldown.h"
#include "notification_cue.h"
#include "voice_pcm.h"

#include <Arduino.h>
#include <Wire.h>
#include <atomic>
#include <driver/i2s.h>
#include <nvs.h>
#ifdef AGENTREMINDER_PASSPORT
#include "passport_wire.h"
#endif
#include "voice_stream.h"

namespace {
constexpr auto audioPort = I2S_NUM_0;
constexpr size_t blockFrames = 128;
#ifdef AGENTREMINDER_PASSPORT
constexpr i2s_pin_config_t audioPins{6, 5, 3, 2, I2S_PIN_NO_CHANGE};
#else
// Waveshare Touch AMOLED 2.16 audio pins: MCLK, BCLK, LRCK, DAC data.
constexpr i2s_pin_config_t audioPins{42, 9, 45, 8, I2S_PIN_NO_CHANGE};
constexpr int ampEnablePin = 46;  // Active-high PA_CTRL
#endif
constexpr uint8_t volume = 0xB2;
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

// The same worker owns both I2S directions. Do not play cues into the microphone.
enum class Capture { idle, requested, recording, ready };
std::atomic<Capture> capture{Capture::idle};
std::atomic<bool> stopRequested{false};
uint8_t *recording;
unsigned recorded, capacity;
std::atomic<unsigned> livePeak{0};
unsigned clipPeak;
SpeechBuffer speech;
bool streamVoice = false;

#ifndef AGENTREMINDER_PASSPORT
bool adcWrite(uint8_t reg, uint8_t value) {
  Wire.beginTransmission(0x40); // ES7210, AD0/AD1 low
  Wire.write(reg);
  Wire.write(value);
  return Wire.endTransmission() == 0;
}
#endif

bool startMicrophone() {
#ifdef AGENTREMINDER_PASSPORT
  if (!startCodec()) return false;
  // startCodec leaves SDPOUT muted (0x4C) for playback. Enable the 16-bit
  // ADC stream only for a recording, as in Espressif's ES8311 start sequence.
  return writeCodec(0x1B, 0x0A) && writeCodec(0x1C, 0x6A) &&
         writeCodec(0x14, 0x1A) && writeCodec(0x15, 0x40) &&
         writeCodec(0x16, 0x04) && writeCodec(0x17, 0xBF) && writeCodec(0x0A, 0x0C);
#else
  // ES7210 slave, 4.096 MHz MCLK, MIC1/2, 16-bit normal I2S.
  constexpr Register setup[] = {
    {0x00,0xff},{0x00,0x41},{0x01,0x3f},{0x09,0x30},{0x0a,0x30},
    {0x23,0x2a},{0x22,0x0a},{0x20,0x0a},{0x21,0x2a},{0x08,0x00},
    {0x40,0x43},{0x41,0x70},{0x42,0x70},{0x07,0x20},{0x02,0xc1},
    {0x04,0x01},{0x05,0x00},{0x11,0x60},{0x12,0x00},{0x06,0x00},
    {0x47,0x08},{0x48,0x08},{0x4b,0x00},{0x4c,0xff},{0x01,0x34},
    {0x43,0x1a},{0x44,0x1a},{0x00,0x71},{0x00,0x41}
  };
  for (const auto &reg : setup) if (!adcWrite(reg.address, reg.value)) return false;
  return true;
#endif
}

void recordVoice(i2s_config_t config) {
  config.mode = i2s_mode_t(I2S_MODE_MASTER | I2S_MODE_RX);
  config.tx_desc_auto_clear = false;
  if (i2s_driver_install(audioPort, &config, 0, nullptr) != ESP_OK) return;
  auto pins = audioPins;
  pins.data_out_num = I2S_PIN_NO_CHANGE;
#ifdef AGENTREMINDER_PASSPORT
  pins.data_in_num = 4;
#else
  pins.data_in_num = 10;
#endif
  if (i2s_set_pin(audioPort, &pins) == ESP_OK && startMicrophone()) {
    int16_t stereo[blockFrames * 2];
    const auto start = millis();
    unsigned limit = capacity, duration = 6500;
    SpeechEncoder encoder;
    if (streamVoice) { limit = speechLimit; duration = speechSeconds * 1000 + 1500; }
    while (!stopRequested && recorded < limit && millis() - start < duration) {
      size_t bytes = 0;
      if (i2s_read(audioPort, stereo, sizeof(stereo), &bytes, pdMS_TO_TICKS(80)) != ESP_OK ||
          bytes != sizeof(stereo)) { recorded = 0; break; }
      if (millis() - start < 80) continue;
      const unsigned slot = voiceSlot(stereo, blockFrames);
      unsigned peak = 0;
      if (streamVoice && !speech.room(recorded + blockFrames / 4, capacity)) break;
      uint8_t low = 0;
      for (size_t i = slot; i < blockFrames * 2 && recorded < limit; i += 4) {
        const int sample = (int(stereo[i]) + stereo[i + 2]) / 2;
        peak = max(peak, unsigned(abs(sample)));
        if (streamVoice) {
          const uint8_t code = encoder.encode(sample);
          if (i & 4) { recording[recorded % capacity] = low | (code << 4); ++recorded; }
          else low = code;
          continue;
        }
        recording[recorded++] = voiceMuLaw(sample);
      }
      if (streamVoice) speech.produced = recorded;
      livePeak = max(peak, livePeak.load() * 15 / 16);
      clipPeak = max(peak, clipPeak);
    }
  }
#ifdef AGENTREMINDER_PASSPORT
  writeCodec(0x0A, 0x4C);
  stopCodec();
#else
  adcWrite(0x47,0xff); adcWrite(0x48,0xff); adcWrite(0x4b,0xff);
  adcWrite(0x40,0xc0); adcWrite(0x01,0x7f); adcWrite(0x06,0x07);
#endif
  i2s_driver_uninstall(audioPort);
}

void runAudio(void *) {
  // Synthesis can outlast a DMA buffer on the C3. Prepare the cue once before starting I2S.
  cue.prepare();
  for (;;) {
    ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
    const auto selected = level.load();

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
    if (capture == Capture::requested) {
      capture = Capture::recording;
      if (!stopRequested) recordVoice(config);
      if (streamVoice && (!recorded || (!stopRequested && recorded < speechLimit))) speech.failed = true;
      capture = Capture::ready;
      continue;
    }
    if (capture != Capture::idle || selected == SoundLevel::muted) continue;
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
#ifdef AGENTREMINDER_PASSPORT
  if (!passportWireReady()) {
    Serial.println("{\"t\":\"log\",\"msg\":\"Notification sound I2C unavailable\"}");
    return false;
  }
#endif
  if (!worker && xTaskCreate(runAudio, "ar-sound", 4096, nullptr, 1, &worker) != pdPASS) return false;
  if (capture == Capture::recording || capture == Capture::ready) return false;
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
  // An explicit preview must not suppress or be suppressed by incoming cards.
  if (next != SoundLevel::muted) queueCue();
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

unsigned voiceProduced() { return speech.produced.load(); }
bool voiceOverflow() { return speech.failed.load(); }
const uint8_t *voiceBlock(unsigned offset) { return recording + offset % capacity; }
void voiceConsumed(unsigned end) { speech.consumed = end; }
bool voiceStart(bool stream) {
  const unsigned available = ESP.getFreeHeap();
  if (capture != Capture::idle || available < 32000) return false;
  capacity = min(48000U, available - 22000U);
  streamVoice = stream;
  speech.reset();
  if (stream) capacity = capacity >= 32768 ? 32768 : capacity >= 16384 ? 16384 : 8192;
  // BLE can fragment the C3 heap. Shorten the clip rather than starving DMA.
  while (capacity >= 8000) {
    recording = static_cast<uint8_t *>(malloc(capacity));
    if (recording) break;
    capacity /= 2;
  }
  if (!recording) return false;
  recorded = 0;
  livePeak = 0;
  clipPeak = 0;
  stopRequested = false;
  capture = Capture::requested;
  if (queueCue()) return true;
  capture = Capture::idle;
  free(recording);
  recording = nullptr;
  return false;
}

void voiceStop() { stopRequested = true; }
bool voiceReady() { return capture == Capture::ready; }
unsigned voiceLevel() { return voiceMeter(livePeak.load()); }
bool voiceHasSignal() { return voiceReady() && voiceMeter(clipPeak) > 0; }
unsigned voiceLength() { return voiceReady() ? recorded : 0; }
const uint8_t *voiceData() { return recording; }
void voiceDiscard() {
  voiceStop();
  if (!voiceReady()) return;
  memset(recording, 0, capacity);
  free(recording);
  recording = nullptr;
  capture = Capture::idle;
}
