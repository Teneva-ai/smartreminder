#include "ble_transport.h"
#include "passport_ble.h"
#include <BLEDevice.h>
#include <BLE2902.h>
#include <esp_bt.h>
#include <esp_bt_main.h>
#include <Preferences.h>
#include <atomic>
#include <vector>
#include "mac_pairing.h"
#include "radio_session.h"
#include "ui.h"

namespace {
constexpr size_t nonceSize = 16, tagSize = 16, maxMessage = 16384;
#ifdef AGENTREMINDER_PASSPORT
constexpr unsigned queueDepth = 16;
#else
constexpr unsigned queueDepth = 32;
#endif
bool voiceMode;
bool enabled = true;
bool modemSleep;
PassportBleTiming timing;
esp_bd_addr_t peerAddress;
std::atomic<bool> advertisingStopped{false};
constexpr uint16_t noConnection = UINT16_MAX;
const char *rxUuid = "B623A0C1-5E48-46D3-BA39-000000000000";
const char *txUuid = "B623A0C2-5E48-46D3-BA39-000000000000";
enum EventType { connected, disconnected, data };
struct Event { EventType type; uint16_t connection, size; uint8_t bytes[512]; };
QueueHandle_t events;
std::atomic<bool> queueOverflow{false};
BLEServer *server;
BLECharacteristic *tx;
std::atomic<esp_gatt_if_t> gattInterface{ESP_GATT_IF_NONE};
BleMessage receiveMessage;
void (*linkClosed)();
String deviceId;
RadioSession session;
bool encrypted, authenticated, closing;
uint16_t connection = noConnection;
uint32_t lastPacket;
std::vector<uint8_t> input, output;
size_t outputOffset;

void enqueue(Event &event) {
  if (xQueueSend(events, &event, 0) != pdTRUE) queueOverflow = true;
}

class ServerEvents : public BLEServerCallbacks {
  void onConnect(BLEServer *, esp_ble_gatts_cb_param_t *p) override {
    Event event{connected, p->connect.conn_id, 0, {}};
    memcpy(event.bytes, p->connect.remote_bda, sizeof(peerAddress));
    enqueue(event);
  }
  void onDisconnect(BLEServer *, esp_ble_gatts_cb_param_t *p) override {
    Event event{disconnected, p->disconnect.conn_id, 0, {}};
    enqueue(event);
  }
};

class RxEvents : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *, esp_ble_gatts_cb_param_t *p) override {
    if (p->write.is_prep || p->write.len > 512) { queueOverflow = true; return; }
    Event event{data, p->write.conn_id, p->write.len, {}};
    memcpy(event.bytes, p->write.value, event.size);
    enqueue(event);
  }
};

ServerEvents serverEvents;
RxEvents rxEvents;

void reset() {
  encrypted = authenticated = closing = false;
  session = RadioSession{};
  input.clear(); output.clear(); outputOffset = 0;
}

void disconnectLink() {
  if (connection == noConnection || closing) return;
  closing = true;
  server->disconnect(connection);
}

void startAdvertising() {
  auto *advertising = BLEDevice::getAdvertising();
  advertising->setMinInterval(timing.interval());
  advertising->setMaxInterval(timing.interval());
  BLEDevice::startAdvertising();
}

void advertise() {
  if (!enabled || !server || !Macs::paired() || connection != noConnection) return;
  advertisingStopped = false;
  timing.advertise(millis());
  startAdvertising();
}

void start() {
  if (server || !enabled) return;
  // Arduino's default controller config disables modem sleep. Initialize
  // before BLEDevice::init so btStart uses the configured controller.
  if (esp_bt_controller_get_status() == ESP_BT_CONTROLLER_STATUS_IDLE) {
    esp_bt_controller_config_t cfg = BT_CONTROLLER_INIT_CONFIG_DEFAULT();
    cfg.sleep_mode = ESP_BT_SLEEP_MODE_1;
    cfg.sleep_clock = ESP_BT_SLEEP_CLOCK_MAIN_XTAL;
    if (esp_bt_controller_init(&cfg) != ESP_OK) return;
  }
  events = xQueueCreate(queueDepth, sizeof(Event));
  if (!events) return;
  BLEDevice::init("AgentReminder");
  if (esp_bluedroid_get_status() != ESP_BLUEDROID_STATUS_ENABLED) {
    vQueueDelete(events);
    events = nullptr;
    return;
  }
  modemSleep = esp_bt_sleep_enable() == ESP_OK;
  BLEDevice::setCustomGattsHandler([](esp_gatts_cb_event_t event, esp_gatt_if_t iface, esp_ble_gatts_cb_param_t *) {
    if (event == ESP_GATTS_REG_EVT) gattInterface = iface;
  });
  BLEDevice::setMTU(185);
  server = BLEDevice::createServer();
  server->setCallbacks(&serverEvents);
  const String uuid = "B623A0C0-5E48-46D3-BA39-" + deviceId;
  BLEService *service = server->createService(uuid.c_str());
  auto *rx = service->createCharacteristic(rxUuid, BLECharacteristic::PROPERTY_WRITE);
  rx->setCallbacks(&rxEvents);
  tx = service->createCharacteristic(txUuid, BLECharacteristic::PROPERTY_NOTIFY);
  tx->addDescriptor(new BLE2902());
  service->start();
  BLEAdvertisementData advertisement;
  advertisement.setFlags(ESP_BLE_ADV_FLAG_GEN_DISC | ESP_BLE_ADV_FLAG_BREDR_NOT_SPT);
  advertisement.setCompleteServices(BLEUUID(uuid.c_str()));
  BLEDevice::getAdvertising()->setAdvertisementData(advertisement);
  BLEDevice::getAdvertising()->setScanResponse(false);
  BLEDevice::setPower(ESP_PWR_LVL_N0);
  BLEDevice::setPower(ESP_PWR_LVL_N0, ESP_BLE_PWR_TYPE_ADV);
  BLEDevice::setCustomGapHandler([](esp_gap_ble_cb_event_t event, esp_ble_gap_cb_param_t *) {
    if (event == ESP_GAP_BLE_ADV_STOP_COMPLETE_EVT) advertisingStopped = true;
  });
  advertise();
}

void queueFrame(const uint8_t *bytes, size_t size) {
  if (output.size() + size + 2 > 2 * maxMessage) { disconnectLink(); return; }
  output.push_back(size >> 8);
  output.push_back(size & 255);
  output.insert(output.end(), bytes, bytes + size);
}

void readFrame(const uint8_t *bytes, size_t size) {
  if (!encrypted) {
    if (size != nonceSize) { disconnectLink(); return; }
    encrypted = true;
    lastPacket = millis();
    queueFrame(session.begin(CH_BLE, bytes), nonceSize);
    return;
  }
  if (size <= tagSize) { disconnectLink(); return; }
  std::vector<uint8_t> plain(size - tagSize + 1, 0);
  if (!session.open(bytes, size, plain.data())) { disconnectLink(); return; }
  if (!authenticated) timing.authenticated(millis());
  authenticated = true;
  lastPacket = millis();
  receiveMessage(String(reinterpret_cast<const char *>(plain.data())));
}
}

void ble_init(const String &id, BleMessage receive, void (*onDisconnect)()) {
  deviceId = id;
  receiveMessage = receive;
  linkClosed = onDisconnect;
  Preferences prefs;
  if (prefs.begin("ar", true)) {
    enabled = prefs.getBool("bt-enabled", true);
    prefs.end();
  }
  if (Macs::paired()) start();
}

void ble_pairing_changed() {
  if (server && !Macs::paired()) BLEDevice::stopAdvertising();
  if (connection != noConnection) disconnectLink();
  else if (!server && Macs::paired()) start();
  else if (server && Macs::paired() && enabled && !server->getConnectedCount()) advertise();
}

void ble_poll() {
  if (!server) return;
  Event event;
  unsigned budget = queueDepth;
  while (budget-- && xQueueReceive(events, &event, 0) == pdTRUE) {
    if (event.type == connected) {
      if (!enabled || !Macs::paired() || connection != noConnection) { server->disconnect(event.connection); continue; }
      reset();
      connection = event.connection;
      memcpy(peerAddress, event.bytes, sizeof(peerAddress));
      lastPacket = millis();
    } else if (event.type == disconnected && event.connection == connection) {
      connection = noConnection;
      reset();
      linkClosed();
      advertise();
    } else if (event.type == data && event.connection == connection && !closing) {
      input.insert(input.end(), event.bytes, event.bytes + event.size);
      while (input.size() >= 2 && !closing) {
        const size_t length = (size_t(input[0]) << 8) | input[1];
        if (!length || length > maxMessage + tagSize) { disconnectLink(); break; }
        if (input.size() < length + 2) break;
        readFrame(input.data() + 2, length);
        input.erase(input.begin(), input.begin() + 2 + length);
      }
    }
  }
  if (queueOverflow.exchange(false)) disconnectLink();
  if (!enabled || !Macs::paired()) return;
  if (connection == noConnection) {
    // GAP stops asynchronously. A concurrent connection takes precedence.
    if (timing.slowDown(millis())) BLEDevice::stopAdvertising();
    else if (advertisingStopped.exchange(false) && !server->getConnectedCount()) startAdvertising();
    return;
  }
  if (closing) return;
  if (millis() - lastPacket > timing.timeout(encrypted, authenticated)) { disconnectLink(); return; }
  // Keep the central's initial interval for discovery, subscription and hello.
  if (authenticated && timing.enterIdle(millis()) && !voiceMode) {
    server->updateConnParams(peerAddress, 48, 72, 3, 500);
  }
  if (outputOffset < output.size()) {
    const size_t mtu = server->getPeerMTU(connection);
    const size_t length = std::min(output.size() - outputOffset, mtu > 23 ? mtu - 3 : 20);
    if (esp_ble_gatts_send_indicate(gattInterface, connection, tx->getHandle(), length,
                                  output.data() + outputOffset, false) == ESP_OK) {
      outputOffset += length;
      if (outputOffset == output.size()) { output.clear(); outputOffset = 0; }
    }
  }
}

void ble_send(const String &line) {
  const size_t length = line.length();
  if (!authenticated || closing || length > maxMessage) return;
  std::vector<uint8_t> encryptedLine(length + tagSize);
  if (!session.seal(line.c_str(), length, encryptedLine.data())) { disconnectLink(); return; }
  queueFrame(encryptedLine.data(), encryptedLine.size());
}

bool ble_active() { return authenticated && !closing; }
bool ble_modem_sleep() { return modemSleep; }
bool ble_enabled() { return enabled; }

bool ble_set_enabled(bool value) {
  if (enabled == value) return true;
  Preferences prefs;
  if (!prefs.begin("ar", false)) return false;
  const bool saved = prefs.putBool("bt-enabled", value) == sizeof(bool);
  prefs.end();
  if (!saved) return false;
  enabled = value;
  // Keep the USB proof and LAN encryption key usable with Bluetooth off.
  if (!enabled && server) {
    BLEDevice::stopAdvertising();
    disconnectLink();
  } else if (enabled && Macs::paired()) {
    if (server) advertise();
    else start();
  }
  return true;
}

void ble_voice_mode(bool active) {
  if (active == voiceMode) return;
  voiceMode = active;
  if (!authenticated || closing) return;
  if (active) server->updateConnParams(peerAddress, 12, 24, 0, 500);
  else server->updateConnParams(peerAddress, 48, 72, 3, 500);
}
