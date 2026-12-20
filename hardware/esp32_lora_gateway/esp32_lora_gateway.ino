/*
 * FloodGuard AI — ESP32 LoRa-to-HTTP Gateway (Reference Firmware)
 * -----------------------------------------------------------------------------
 * Receives JSON telemetry packets over LoRa from remote village nodes, buffers
 * them in memory (or SD card) while cellular/WiFi internet is down, and uploads
 * them to your FloodGuard AI backend:
 *
 *   POST {BACKEND_URL}/api/remote/telemetry
 *   Header: X-Gateway-Token: {GATEWAY_TOKEN}   (matches server GATEWAY_API_TOKEN)
 *
 * Required Arduino Libraries:
 *   - LoRa by Sandeep Mistry
 *   - ArduinoJson (v7)
 *   - WiFi / HTTPClient (built into ESP32 Arduino core)
 *
 * SECURITY:
 *   - Never commit real WiFi passwords or gateway tokens to version control.
 *   - Always use HTTPS in production deployments.
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <SPI.h>
#include <LoRa.h>
#include <ArduinoJson.h>

// ---------------- Configuration (Replace before flashing) ----------------
const char* WIFI_SSID     = "YOUR_WIFI_SSID";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";
const char* BACKEND_URL   = "https://your-floodguard-host.example.com";
const char* GATEWAY_TOKEN = "YOUR_GATEWAY_API_TOKEN"; // Must match server env var GATEWAY_API_TOKEN
const long  LORA_FREQ_HZ  = 865062500L;               // Match node ISM band

#define PIN_LORA_SS    5
#define PIN_LORA_RST   14
#define PIN_LORA_DIO0  2

// Simple ring buffer for offline packets (swap with SD card for multi-day outages)
const int MAX_QUEUE = 24;
String g_queue[MAX_QUEUE];
int g_qHead = 0;
int g_qTail = 0;
int g_qCount = 0;

void enqueuePacket(const String& json) {
  if (g_qCount >= MAX_QUEUE) {
    // Drop oldest if buffer completely full
    g_qHead = (g_qHead + 1) % MAX_QUEUE;
    g_qCount--;
  }
  g_queue[g_qTail] = json;
  g_qTail = (g_qTail + 1) % MAX_QUEUE;
  g_qCount++;
}

bool uploadPacket(const String& rawJson) {
  if (WiFi.status() != WL_CONNECTED) return false;

  // Validate JSON and attach gateway metadata
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, rawJson);
  if (err) {
    Serial.println("[Gateway] Dropping malformed LoRa packet");
    return true; // discard corrupt frame
  }
  doc["loraRssi"] = LoRa.packetRssi();
  doc["source"] = "hardware_lora";
  doc["sdBufferedCount"] = g_qCount;

  String body;
  serializeJson(doc, body);

  HTTPClient http;
  String endpoint = String(BACKEND_URL) + "/api/remote/telemetry";
  http.begin(endpoint);
  http.addHeader("Content-Type", "application/json");
  if (strlen(GATEWAY_TOKEN) > 0) {
    http.addHeader("X-Gateway-Token", GATEWAY_TOKEN);
  }
  http.setTimeout(8000);

  int code = http.POST(body);
  http.end();

  if (code >= 200 && code < 300) {
    Serial.printf("[Gateway] Uploaded (%d) queue=%d\n", code, g_qCount);
    return true;
  }
  Serial.printf("[Gateway] Upload failed (%d) — keeping in queue\n", code);
  return false;
}

void ensureWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;
  static uint32_t lastAttempt = 0;
  if (millis() - lastAttempt < 15000UL) return;
  lastAttempt = millis();
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

void setup() {
  Serial.begin(115200);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  LoRa.setPins(PIN_LORA_SS, PIN_LORA_RST, PIN_LORA_DIO0);
  if (!LoRa.begin(LORA_FREQ_HZ)) {
    Serial.println("[LoRa] Gateway init failed!");
    while (true) delay(1000);
  }
  LoRa.setSpreadingFactor(10);
  Serial.println("[LoRa] Gateway listening...");
}

void loop() {
  // 1. Poll incoming LoRa frames
  int packetSize = LoRa.parsePacket();
  if (packetSize > 0) {
    String incoming;
    while (LoRa.available()) {
      incoming += (char)LoRa.read();
    }
    Serial.println("[LoRa RX] " + incoming);
    enqueuePacket(incoming);
  }

  // 2. Maintain WiFi & drain queued packets (server deduplicates via packetId)
  ensureWiFi();
  if (WiFi.status() == WL_CONNECTED && g_qCount > 0) {
    if (uploadPacket(g_queue[g_qHead])) {
      g_qHead = (g_qHead + 1) % MAX_QUEUE;
      g_qCount--;
    } else {
      delay(2000);
    }
  }
}
