# FloodGuard AI — Multi-Hazard Early Warning System Setup Guide

Software-first **Multi-Hazard Early Warning System** supporting:
1. **Hilly & Mountainous Regions** — rainfall intensity, cumulative rain, soil moisture, stream water level & rate of rise, slope, elevation, catchment → flash flood, stream overflow, and landslide indicators.
2. **Coastal & Seaside Regions** — rainfall, sea level / wave height proxy via free keyless Open-Meteo Marine API, tide/storm-surge exposure, low-lying settlements.
3. **Remote & Network-Unreachable Villages (Offline-First)** — IndexedDB offline storage, pre-cached regional OpenStreetMap tiles, synthesized Web Audio warning siren, automatic reconnect sync, disconnection detection, plus optional **ESP32 + LoRa** reference Arduino sketches (simulated demo telemetry runs automatically when hardware is not connected).

## Folder Structure

```text
├── server.ts                              # Express entry point (API + Vite middleware)
├── server/
│   ├── config.ts                          # Env vars (GROQ_API_KEY, DEMO_MODE)
│   ├── data/
│   │   ├── hillData.ts                    # Hilly region metadata & reference flood-risk zones
│   │   └── multiHazardData.ts             # Global stations (hilly, coastal, remote ESP32/LoRa)
│   ├── middleware/
│   │   ├── auth.ts                        # Firebase ID token verification (Bearer)
│   │   ├── rateLimit.ts                   # In-memory sliding-window rate limiter
│   │   └── validate.ts                    # Coordinate, ID & text validation helpers
│   └── services/
│       ├── weatherService.ts              # Direct Open-Meteo API (no key) + demo fallback
│       ├── coastalService.ts              # Open-Meteo Marine API (wave height & sea level MSL)
│       ├── freeHydrologyService.ts        # Open-Meteo Flood API (GloFAS) + soil moisture (free, no gateway)
│       ├── floodModelService.ts           # Core rule-based flood risk model (0-100)
│       ├── multiHazardEngines.ts          # 3 separate configurable engines (missing != 0)
│       ├── remoteHardwareStore.ts         # Deduplicated LoRa packet store & siren state
│       ├── aiExplanationService.ts        # GroqCloud API + local bilingual fallback
│       ├── routeService.ts                # OSRM routing + hazard zone exposure scoring
│       ├── alertService.ts                # Bilingual alert generator with deduplication
│       └── store.ts                       # Bounded per-user REST API state store
├── src/
│   ├── App.tsx                            # Unified Auth Gate, PWA install, offline sync, nav
│   ├── hooks/
│   │   ├── useOnlineStatus.ts             # Live online/offline detection
│   │   └── usePWAInstall.ts               # Install prompt + iOS Safari guidance
│   ├── lib/
│   │   ├── api.ts                         # Typed API client wrappers
│   │   ├── offlineDb.ts                   # IndexedDB + polite regional OSM tile pre-cacher
│   │   ├── offlineSiren.ts                # Synthesized Web Audio local warning siren
│   │   ├── firebase.ts                    # Firebase Auth & Firestore initialization
│   │   ├── firestoreRepo.ts               # Repository for all 7 Firestore collections
│   │   └── i18n.ts                        # English & Tamil translations
│   └── components/                        # Dashboard, Map, Safe Route, Multi-Hazard, Remote UI
├── hardware/
│   ├── esp32_lora_node/esp32_lora_node.ino        # ESP32 + LoRa + SD card + siren node sketch
│   ├── esp32_lora_gateway/esp32_lora_gateway.ino  # LoRa-to-HTTP gateway sketch
│   └── DATABASE_SCHEMA.md                         # IndexedDB, Firestore, SQLite & open data licenses
├── firebase-blueprint.json                # Firestore schema IR (7 collections)
├── firestore.rules                        # Hardened owner-only Firestore security rules
└── .env.example                           # Server environment variables template
```

## API Endpoints

| Method | Endpoint | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Server status (`multiHazard: true`, active providers) |
| `GET` | `/api/weather/current` | Public | Current temperature, rainfall, humidity, wind, elevation |
| `GET` | `/api/weather/forecast` | Public | Hourly and 7-day daily forecast |
| `GET` | `/api/weather/rainfall` | Public | Current, historical 24h/48h, and forecast rainfall |
| `GET` | `/api/weather` | Public | Combined weather payload for dashboard efficiency |
| `GET` | `/api/geocode?q=...` | Public | OpenStreetMap Nominatim location search |
| `GET` | `/api/flood/predict` | Optional Bearer | Rule-based 0–100 flood-risk estimation + auto alerts |
| `GET` | `/api/flood/history` | Required Bearer | Recent flood predictions for authenticated user |
| `GET` | `/api/map/risk-zones` | Public | Estimated flood-risk zones + optional weather summary |
| `POST` | `/api/routes/find` | Optional Bearer | OSRM route alternatives evaluated against hazard zones |
| `GET` | `/api/alerts` | Required Bearer | List authenticated user's alerts |
| `POST` | `/api/alerts` | Required Bearer | Create deduplicated bilingual alert |
| `GET` | `/api/user/profile` | Required Bearer | Fetch authenticated user profile |
| `PUT` | `/api/user/profile` | Required Bearer | Update user profile & alert thresholds |
| `POST` | `/api/ai-risk-assessment` | Public | Server-side GroqCloud bilingual explanation with local fallback |
| `GET` | `/api/stations` | Public | Global monitoring stations (`?environment=hilly\|coastal\|remote`) |
| `GET` | `/api/coastal/marine` | Public | Open-Meteo Marine wave height & sea level MSL proxy |
| `GET` | `/api/hydrology/live` | Public | Free Open-Meteo Flood (GloFAS) river discharge & soil moisture |
| `POST` | `/api/multi-hazard/evaluate` | Public | Run hilly, coastal, or remote engine (preserves `null` missing inputs) |
| `GET` | `/api/remote/stations` | Public | Remote stations enriched with live free Open-Meteo + GloFAS data |
| `POST` | `/api/remote/telemetry` | Public | Ingest an offline/manual packet with `packetId` deduplication |
| `POST` | `/api/remote/sync` | Optional Bearer | Batch-sync queued offline IndexedDB packets |
| `POST` | `/api/remote/siren` | Public | Arm/disarm or activate local station siren state |
| `GET` | `/api/ocean/status` | Public | Ocean Intelligence source health, licences & free access status |
| `GET` | `/api/ocean/overview` | Public | 18-basin Open-Meteo Marine/Weather grid + live NOAA NHC & GDACS cyclones |
| `GET` | `/api/ocean/storm/:id` | Public | Official storm details & GDACS wind/uncertainty cone polygons |
| `POST` | `/api/ocean/impact-analysis` | Public | Runs 3 separate Ocean-to-Land models + prediction timeline & nearby stations |
| `GET` | `/api/threat-check/geocode` | Public | Free Nominatim structured geocoding (village, district, state, postcode) |
| `POST` | `/api/threat-check/analyze` | Public | 5-module (A–E) flood threat check with Overpass water bodies, GloFAS & cyclones |

## Environment Configuration

Copy `.env.example` or set secrets in **Settings > Secrets**:

- `GROQ_API_KEY` — Optional. Enables server-side GroqCloud AI explanations in English & Tamil (`openai/gpt-oss-120b` primary, `openai/gpt-oss-20b` backup). Automatically falls back to the built-in local explanation engine when missing or unavailable.
- `DEMO_MODE` — Optional. Set to `"true"` to force clearly labelled **Demonstration Mode** simulated data.
- `APP_URL` — Application hosting URL.

> **Zero paid gateways or API keys** are required for Open-Meteo Weather, Open-Meteo Marine, Open-Meteo Flood (GloFAS river discharge & soil moisture), OpenStreetMap tiles, Nominatim geocoding, or OSRM routing.

## Offline PWA & Hardware Sketches

- Install FloodGuard AI directly from supported browsers using the header **Install** button (or Safari → Share → Add to Home Screen on iOS).
- Use **Cache Region Map Tiles** inside **Multi-Hazard** to politely pre-cache nearby OpenStreetMap tiles (zooms 10–11) into browser cache storage for offline viewing.
- Queued offline readings in IndexedDB automatically sync to `/api/remote/sync` when connectivity returns.
- See `hardware/esp32_lora_node/esp32_lora_node.ino`, `hardware/esp32_lora_gateway/esp32_lora_gateway.ino`, and `hardware/DATABASE_SCHEMA.md` for optional field deployment.

## Installation & Startup Commands

```bash
npm install
npm run dev      # Starts Express backend + Vite middleware on port 3000
npm run lint     # TypeScript verification
npm run build    # Production frontend bundle + Service Worker
npm start        # Starts Node production server
```

## Disclaimers & Data Honesty

- Flood-risk scores across all 3 engines are **experimental rule-based indicators**, not scientifically validated forecasts or official government evacuation instructions. Always verify official warnings with IMD, INCOIS, NDMA, and **1077 / 112**.
- **Missing sensor values (`null`) are never treated as zero.** When fewer than 30% of weighted inputs are available, the engine returns `INSUFFICIENT_DATA` (`score: null`).
- Remote ESP32/LoRa readings displayed in the app without physical hardware attached are clearly labelled as **Simulated Demo** telemetry.
