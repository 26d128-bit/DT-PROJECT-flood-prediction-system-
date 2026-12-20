# FloodGuard AI — Multi-Hazard Database Schema & Open Data Licenses

FloodGuard AI uses a dual-layer persistence strategy so **every region works both online and offline**:

1. **Client Offline Storage (IndexedDB — `FloodGuardOfflineDB`, v1)** for instant network-unreachable resilience on phones, tablets, and field laptops.
2. **Cloud Persistence (Firebase Firestore)** for authenticated history, alerts, saved locations, and route searches when online.

---

## 1. IndexedDB Schema (`src/lib/offlineDb.ts`)

| Object Store | Key Path | Fields | Purpose |
| --- | --- | --- | --- |
| `cached_locations` | `id` | `id`, `station` (`MultiHazardStation`), `lastEvaluation` (`MultiHazardEvaluation \| null`), `cachedAt` | Caches hilly, coastal, and remote station metadata plus latest risk snapshot for offline map/dashboard use. |
| `sensor_readings` | `packetId` | `packetId`, `stationId`, `timestamp`, `rainIntensityMmHr`, `waterLevelM`, `waterRiseCmHr`, `soilMoisturePct`, `batteryVoltage`, `solarCharging`, `loraRssi`, `sdBufferedCount`, `source`, `synced` | Stores ESP32/LoRa packets locally while offline. Automatically drained via `POST /api/remote/sync` on reconnect. Missing readings remain `null` (never coerced to `0`). |
| `alert_history` | `dedupeKey` | `dedupeKey`, `stationId`, `stationName`, `environment`, `escalationLevel` (`L1`/`L2`/`L3`), `titleEn`, `titleTa`, `messageEn`, `messageTa`, `score`, `source`, `createdAt`, `sirenTriggered` | Deduplicated bilingual offline alert log persisted across reloads without network. |
| `map_tile_cache_meta` | `regionId` | `regionId`, `regionName`, `lat`, `lon`, `zooms`, `tileCount`, `cachedAt` | Tracks which geographic regions have pre-cached OpenStreetMap raster tiles inside Workbox Cache Storage (`floodguard-map-tiles`). |

---

## 2. Firebase Firestore Collections (`firebase-blueprint.json`)

Every collection enforces strict owner-only access (`request.auth.uid == resource.data.userId`) in `firestore.rules`:

- `users/{uid}` — Single unified profile, language (`en`/`ta`), alert thresholds, preferred location.
- `weather_data/{id}` — Weather snapshots (`open-meteo` or `demo` fallback).
- `historical_weather/{id}` — Past 24h / 48h rainfall baselines.
- `flood_predictions/{id}` — Estimated 0–100 flood-risk assessments.
- `alerts/{id}` — Bilingual English/Tamil alerts with `dedupeKey` deduplication.
- `saved_locations/{id}` — User-bookmarked locations across hilly/coastal/remote environments.
- `route_search_history/{id}` — OSRM route searches, distance, duration, hazard rating, data coverage flag.

---

## 3. Optional SQLite Mirror Schema (For Local Raspberry Pi / Field Server)

If you deploy an offline gateway on a Raspberry Pi inside a remote village, you can mirror `sensor_readings` and `alert_history` using SQLite:

```sql
CREATE TABLE IF NOT EXISTS sensor_readings (
  packet_id           TEXT PRIMARY KEY,
  station_id          TEXT NOT NULL,
  recorded_at         TEXT NOT NULL,
  rain_intensity_mmhr REAL,          -- NULL = sensor missing/disconnected
  water_level_m       REAL,          -- NULL = sensor missing/disconnected
  water_rise_cmhr     REAL,          -- NULL = insufficient history
  soil_moisture_pct   REAL,          -- NULL = sensor missing/disconnected
  battery_voltage     REAL,
  solar_charging      INTEGER,
  lora_rssi           INTEGER,
  source              TEXT NOT NULL, -- 'hardware_lora' | 'simulated_demo'
  synced              INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_readings_station_time
  ON sensor_readings(station_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS alert_history (
  dedupe_key        TEXT PRIMARY KEY,
  station_id        TEXT NOT NULL,
  environment       TEXT NOT NULL,   -- 'hilly' | 'coastal' | 'remote'
  escalation_level  TEXT NOT NULL,   -- 'L1' | 'L2' | 'L3'
  title_en          TEXT NOT NULL,
  title_ta          TEXT NOT NULL,
  message_en        TEXT NOT NULL,
  message_ta        TEXT NOT NULL,
  score             REAL,            -- NULL = INSUFFICIENT_DATA
  siren_triggered   INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL
);
```

---

## 4. Free Technology Stack & Open Data Licensing

| Component / Dataset | Cost / Key | License / Usage Terms |
| --- | --- | --- |
| React, TypeScript, Vite, Tailwind, Express | Free / Open Source | MIT |
| Leaflet.js | Free / Open Source | BSD-2-Clause |
| OpenStreetMap Tiles & Nominatim | Free, no API key | **ODbL** (`© OpenStreetMap contributors`). Tile pre-caching stays small and sequential (zooms 10–11) to honor OSM tile usage policy. |
| OSRM Public Demo Server | Free, no API key | Best-effort demo routing — self-host OSRM for high-volume production. |
| Open-Meteo Weather & Elevation API | Free, no API key | CC BY 4.0 (free non-commercial tier). |
| Open-Meteo Marine API | Free, no API key | CC BY 4.0 (wave height & sea level MSL proxy; inland coords return `null`). |
| NASA GPM / Copernicus DEM (reference) | Free, public domain / open | Attribution required; planned ingestion hooks documented in station metadata. |
| Firebase Auth & Firestore | Free Spark tier | Subject to Google Firebase quota limits. |
| GroqCloud Chat Completions | Optional free tier (`GROQ_API_KEY`) | Server-side only. Automatic local rule-based fallback when missing/unavailable. |
