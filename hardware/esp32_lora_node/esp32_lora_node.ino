/*
 * FloodGuard AI — ESP32 + LoRa Remote Village Sensor Node (Reference Firmware)
 * -----------------------------------------------------------------------------
 * Hardware (optional, for remote/network-unreachable villages):
 *   - ESP32 DevKit v1 (or Heltec/TTGO LoRa32)
 *   - SX1278 (433 MHz) / SX1276 (868/915 MHz) LoRa transceiver (adjust LORA_FREQ!)
 *   - Tipping-bucket rain gauge (interrupt pin, 0.2794 mm per tip standard)
 *   - JSN-SR04T / HC-SR04 waterproof ultrasonic water-level sensor
 *   - Capacitive soil moisture sensor (analog ADC)
 *   - Optional solar panel + TP4056 / Li-ion battery divider on ADC
 *   - MicroSD card module (SPI) for offline local storage
 *   - Active siren / relay module (active HIGH)
 *
 * IMPORTANT SAFETY & ACCURACY NOTES:
 *   - Missing or faulty sensor readings are transmitted as JSON `null` — NEVER 0.
 *   - Local risk scores are EXPERIMENTAL field indicators, not validated alerts.
 *   - Configure LORA_FREQ to match your country's legal ISM band (e.g., IN 865-867 MHz,
 *     EU 868 MHz, US 915 MHz, Asia 433 MHz).
 *
 * Required Arduino Libraries:
 *   - LoRa by Sandeep Mistry
 *   - ArduinoJson (v7)
 *   - SD / SPI (built into ESP32 Arduino core)
 */

#include <SPI.h>
#include <SD.h>
#include <LoRa.h>
#include <ArduinoJson.h>

// ---------------- Station Configuration ----------------
const char* STATION_ID      = "remote-masinagudi";
const char* NODE_ID         = "esp32-msg-01";
const char* FIRMWARE_VER    = "fg-node-1.0";
const long  LORA_FREQ_HZ    = 865062500L; // India 865 MHz ISM (change for your region)
const uint32_t SAMPLE_MS    = 60000UL;    // Read & transmit every 60 seconds
const float MOUNT_HEIGHT_M  = 3.50;       // Ultrasonic height above dry stream bed (m)
const float MM_PER_TIP      = 0.2794;     // Standard tipping bucket calibration
const float SIREN_THRESHOLD = 72.0;       // Experimental local siren trigger score

// ---------------- Pin Mapping (ESP32) ----------------
#define PIN_LORA_SS    5
#define PIN_LORA_RST   14
#define PIN_LORA_DIO0  2
#define PIN_SD_CS      15
#define PIN_RAIN_IRQ   27
#define PIN_TRIG       25
#define PIN_ECHO       26
#define PIN_SOIL_ADC   34
#define PIN_BATT_ADC   35
#define PIN_SIREN_OUT  32

// Soil ADC calibration (measure in dry air vs submerged water)
const int SOIL_DRY_ADC = 3400;
const int SOIL_WET_ADC = 1400;

volatile uint32_t g_rainTips = 0;
uint32_t g_seq = 0;
bool g_sdReady = false;
bool g_loraReady = false;
float g_prevWaterM = NAN;
uint32_t g_prevSampleMs = 0;
uint32_t g_lastSampleMs = 0;

void IRAM_ATTR onRainTip() {
  static uint32_t lastTip = 0;
  uint32_t now = millis();
  if (now - lastTip > 50) { // simple 50 ms debounce
    g_rainTips++;
    lastTip = now;
  }
}

float readWaterLevelM() {
  digitalWrite(PIN_TRIG, LOW);
  delayMicroseconds(3);
  digitalWrite(PIN_TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(PIN_TRIG, LOW);
  unsigned long duration = pulseIn(PIN_ECHO, HIGH, 35000UL);
  if (duration == 0) return NAN; // Sensor disconnected or out of range
  float distanceM = (duration * 0.000343f) / 2.0f;
  float levelM = MOUNT_HEIGHT_M - distanceM;
  if (levelM < -0.2f || levelM > MOUNT_HEIGHT_M + 0.5f) return NAN;
  return max(0.0f, levelM);
}

float readSoilMoisturePct() {
  int raw = analogRead(PIN_SOIL_ADC);
  if (raw < 200 || raw > 4090) return NAN; // Open/shorted probe -> missing
  float pct = (float)(SOIL_DRY_ADC - raw) * 100.0f / (float)(SOIL_DRY_ADC - SOIL_WET_ADC);
  return constrain(pct, 0.0f, 100.0f);
}

float readBatteryVoltage() {
  int raw = analogRead(PIN_BATT_ADC);
  if (raw < 100) return NAN;
  // Assumes 2:1 resistive divider (100k / 100k)
  return (raw / 4095.0f) * 3.3f * 2.0f;
}

// Experimental local risk score (returns -1 when insufficient valid sensors)
float computeLocalRisk(float rainMmHr, float waterM, float rateCmHr, float soilPct) {
  float wSum = 0.0f;
  float scoreSum = 0.0f;

  if (!isnan(rainMmHr)) {
    scoreSum += constrain((rainMmHr / 45.0f) * 100.0f, 0.0f, 100.0f) * 0.35f;
    wSum += 0.35f;
  }
  if (!isnan(waterM)) {
    scoreSum += constrain((waterM / 2.8f) * 100.0f, 0.0f, 100.0f) * 0.35f;
    wSum += 0.35f;
  }
  if (!isnan(rateCmHr)) {
    scoreSum += constrain((rateCmHr / 45.0f) * 100.0f, 0.0f, 100.0f) * 0.15f;
    wSum += 0.15f;
  }
  if (!isnan(soilPct)) {
    scoreSum += constrain((soilPct / 95.0f) * 100.0f, 0.0f, 100.0f) * 0.15f;
    wSum += 0.15f;
  }
  if (wSum < 0.30f) return -1.0f; // Insufficient data
  return scoreSum / wSum;
}

void appendToSdCard(const String& jsonLine) {
  if (!g_sdReady) return;
  File f = SD.open("/floodguard_log.jsonl", FILE_APPEND);
  if (f) {
    f.println(jsonLine);
    f.close();
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_TRIG, OUTPUT);
  pinMode(PIN_ECHO, INPUT);
  pinMode(PIN_SIREN_OUT, OUTPUT);
  digitalWrite(PIN_SIREN_OUT, LOW);

  pinMode(PIN_RAIN_IRQ, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(PIN_RAIN_IRQ), onRainTip, FALLING);

  g_sdReady = SD.begin(PIN_SD_CS);
  Serial.println(g_sdReady ? "[SD] Ready" : "[SD] Unavailable — continuing without local log");

  LoRa.setPins(PIN_LORA_SS, PIN_LORA_RST, PIN_LORA_DIO0);
  g_loraReady = LoRa.begin(LORA_FREQ_HZ);
  if (g_loraReady) {
    LoRa.setSpreadingFactor(10); // Longer range for hilly terrain
    LoRa.setTxPower(17);
    Serial.println("[LoRa] Ready");
  } else {
    Serial.println("[LoRa] Init failed — logging locally only");
  }
}

void loop() {
  uint32_t now = millis();
  if (now - g_lastSampleMs < SAMPLE_MS && g_lastSampleMs != 0) {
    delay(200);
    return;
  }
  uint32_t elapsedMs = g_lastSampleMs == 0 ? SAMPLE_MS : (now - g_lastSampleMs);
  g_lastSampleMs = now;
  g_seq++;

  noInterrupts();
  uint32_t tips = g_rainTips;
  g_rainTips = 0;
  interrupts();

  float rainMmHr = (tips * MM_PER_TIP) * (3600000.0f / (float)elapsedMs);
  float waterM = readWaterLevelM();
  float soilPct = readSoilMoisturePct();
  float battV = readBatteryVoltage();
  float rateCmHr = NAN;
  if (!isnan(waterM) && !isnan(g_prevWaterM) && elapsedMs > 0) {
    rateCmHr = ((waterM - g_prevWaterM) * 100.0f) * (3600000.0f / (float)elapsedMs);
  }
  if (!isnan(waterM)) g_prevWaterM = waterM;
  g_prevSampleMs = now;

  float localRisk = computeLocalRisk(rainMmHr, waterM, rateCmHr, soilPct);
  bool sirenOn = (localRisk >= SIREN_THRESHOLD);
  digitalWrite(PIN_SIREN_OUT, sirenOn ? HIGH : LOW);

  // Build JSON payload (missing values explicitly encoded as null)
  JsonDocument doc;
  String packetId = String(STATION_ID) + "-" + String(g_seq) + "-" + String(now);
  doc["packetId"] = packetId;
  doc["stationId"] = STATION_ID;
  doc["nodeId"] = NODE_ID;
  doc["fw"] = FIRMWARE_VER;
  doc["rainIntensityMmHr"] = roundf(rainMmHr * 10.0f) / 10.0f;
  if (isnan(waterM))   doc["waterLevelM"] = nullptr;      else doc["waterLevelM"] = roundf(waterM * 100.0f) / 100.0f;
  if (isnan(rateCmHr)) doc["waterRiseCmHr"] = nullptr;    else doc["waterRiseCmHr"] = roundf(rateCmHr * 10.0f) / 10.0f;
  if (isnan(soilPct))  doc["soilMoisturePct"] = nullptr;  else doc["soilMoisturePct"] = roundf(soilPct * 10.0f) / 10.0f;
  if (isnan(battV))    doc["batteryVoltage"] = nullptr;   else doc["batteryVoltage"] = roundf(battV * 100.0f) / 100.0f;
  if (localRisk < 0)   doc["localRiskScore"] = nullptr;   else doc["localRiskScore"] = roundf(localRisk);
  doc["sirenActive"] = sirenOn;
  doc["source"] = "hardware_lora";

  String payload;
  serializeJson(doc, payload);
  Serial.println(payload);

  // 1. Always save locally to SD card (offline-first durability)
  appendToSdCard(payload);

  // 2. Transmit via LoRa to gateway
  if (g_loraReady) {
    LoRa.beginPacket();
    LoRa.print(payload);
    LoRa.endPacket();
  }
}
