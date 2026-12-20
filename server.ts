import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'path';
import { ENV } from './server/config.ts';
import { findHillLocation, HILL_LOCATIONS, RISK_ZONES } from './server/data/hillData.ts';
import { optionalFirebaseAuth, requireFirebaseAuth } from './server/middleware/auth.ts';
import { createRateLimiter } from './server/middleware/rateLimit.ts';
import {
  clampNumber,
  isValidLocationId,
  parseFiniteCoord,
  sanitizeText,
} from './server/middleware/validate.ts';
import { getUnifiedWeather } from './server/services/weatherService.ts';
import { activeFloodModel } from './server/services/floodModelService.ts';
import { findAndEvaluateRoutes } from './server/services/routeService.ts';
import {
  buildDedupeKey,
  evaluateAutomaticAlerts,
  type AlertCategory,
} from './server/services/alertService.ts';
import {
  addUserAlertDeduped,
  getFloodHistory,
  getOrCreateProfile,
  listUserAlerts,
  recordFloodPrediction,
  saveProfile,
} from './server/services/store.ts';
import {
  generateFloodRiskExplanation,
  validateExplanationRequest,
} from './server/services/aiExplanationService.ts';
import {
  findMultiHazardStation,
  MULTI_HAZARD_STATIONS,
} from './server/data/multiHazardData.ts';
import { getCoastalMarineData } from './server/services/coastalService.ts';
import { getFreeHydrologyData } from './server/services/freeHydrologyService.ts';
import {
  getOceanOverview,
  getStormDetailWithPolygons,
} from './server/services/oceanIntelligenceService.ts';
import {
  buildOceanToLandAnalysis,
  evaluateMountainRiverFlood,
  evaluateOceanCoastalFlood,
  evaluateOceanInlandFlashFlood,
} from './server/services/oceanImpactEngines.ts';
import { OCEAN_DATA_SOURCES } from './server/data/oceanData.ts';
import {
  geocodeStructuredLocation,
  runManualThreatCheck,
} from './server/services/threatCheckerService.ts';
import {
  evaluateCoastalFlood,
  evaluateHillyFlashFlood,
  evaluateRemoteLocal,
} from './server/services/multiHazardEngines.ts';
import {
  ingestRemotePacket,
  listRemoteStationSnapshots,
  setStationSirenState,
  type RemoteTelemetryPacket,
} from './server/services/remoteHardwareStore.ts';
import {
  getAllExternalSourcesStatus,
  runSingleExternalSource,
  VALID_EXTERNAL_SOURCE_IDS,
} from './server/services/externalSources/registry.ts';
import type { ExternalSourceId } from './server/services/externalSources/types.ts';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '512kb' }));

// Baseline response security headers (avoid X-Frame-Options so preview iframe continues working)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Rate limiters by endpoint sensitivity
const publicLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 60, keyPrefix: 'pub' });
const aiLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 15, keyPrefix: 'ai' });
const writeLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 30, keyPrefix: 'mut' });

function resolveCoords(query: Request['query']): { lat: number; lon: number; locationId?: string } | null {
  const locId = typeof query.locationId === 'string' && isValidLocationId(query.locationId)
    ? query.locationId
    : undefined;
  const lat = parseFiniteCoord(query.lat, -90, 90);
  const lon = parseFiniteCoord(query.lon, -180, 180);

  if (lat !== null && lon !== null) {
    return { lat, lon, locationId: locId };
  }
  if (locId) {
    const loc = HILL_LOCATIONS.find((l) => l.id === locId);
    if (loc) return { lat: loc.lat, lon: loc.lon, locationId: loc.id };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'floodguard-api',
    modelVersion: activeFloodModel.version,
    weatherProvider: ENV.DEMO_MODE ? 'demo' : 'open-meteo',
    aiProvider: ENV.GROQ_API_KEY ? 'groq' : 'local',
    hydrologyProvider: ENV.DEMO_MODE ? 'demo' : 'open-meteo-glofas',
    gatewayRequired: false,
    oceanIntelligence: true,
    multiHazard: true,
    externalDataConnectors: true,
  });
});

// ---------------------------------------------------------------------------
// Weather Endpoints
// ---------------------------------------------------------------------------
app.get('/api/weather', publicLimiter, async (req, res) => {
  const coords = resolveCoords(req.query);
  if (!coords) {
    res.status(400).json({ error: 'Valid lat/lon or locationId is required.' });
    return;
  }
  const weather = await getUnifiedWeather(coords.lat, coords.lon);
  res.json(weather);
});

app.get('/api/weather/current', publicLimiter, async (req, res) => {
  const coords = resolveCoords(req.query);
  if (!coords) {
    res.status(400).json({ error: 'Valid lat/lon or locationId is required.' });
    return;
  }
  const weather = await getUnifiedWeather(coords.lat, coords.lon);
  res.json({
    source: weather.source,
    isSimulated: weather.isSimulated,
    sourceNotice: weather.sourceNotice,
    lat: weather.lat,
    lon: weather.lon,
    elevationM: weather.elevationM,
    timezone: weather.timezone,
    fetchedAt: weather.fetchedAt,
    current: weather.current,
  });
});

app.get('/api/weather/forecast', publicLimiter, async (req, res) => {
  const coords = resolveCoords(req.query);
  if (!coords) {
    res.status(400).json({ error: 'Valid lat/lon or locationId is required.' });
    return;
  }
  const weather = await getUnifiedWeather(coords.lat, coords.lon);
  res.json({
    source: weather.source,
    isSimulated: weather.isSimulated,
    sourceNotice: weather.sourceNotice,
    lat: weather.lat,
    lon: weather.lon,
    timezone: weather.timezone,
    fetchedAt: weather.fetchedAt,
    hourly: weather.hourly.filter((h) => !h.isPast),
    daily: weather.daily,
  });
});

app.get('/api/weather/rainfall', publicLimiter, async (req, res) => {
  const coords = resolveCoords(req.query);
  if (!coords) {
    res.status(400).json({ error: 'Valid lat/lon or locationId is required.' });
    return;
  }
  const weather = await getUnifiedWeather(coords.lat, coords.lon);
  res.json({
    source: weather.source,
    isSimulated: weather.isSimulated,
    sourceNotice: weather.sourceNotice,
    lat: weather.lat,
    lon: weather.lon,
    fetchedAt: weather.fetchedAt,
    currentRainfallMm: Math.max(weather.current.rainMm, weather.current.precipitationMm),
    historical24hRainMm: weather.historical24hRainMm,
    historical48hRainMm: weather.historical48hRainMm,
    next6hRainMm: weather.next6hRainMm,
    next24hRainMm: weather.next24hRainMm,
    peakHourlyIntensityMm: weather.peakHourlyIntensityMm,
    hourlyRainfall: weather.hourly.map((h) => ({
      time: h.time,
      rainfallMm: Math.max(h.rainMm, h.precipitationMm),
      precipitationProbPct: h.precipitationProbPct,
      isPast: h.isPast,
    })),
  });
});

// ---------------------------------------------------------------------------
// Geocoding (OpenStreetMap Nominatim)
// ---------------------------------------------------------------------------
app.get('/api/geocode', publicLimiter, async (req, res) => {
  const q = sanitizeText(req.query.q, 100);
  if (q.length < 2) {
    res.status(400).json({ error: 'Search query must be between 2 and 100 characters.' });
    return;
  }
  try {
    const params = new URLSearchParams({
      q,
      format: 'jsonv2',
      limit: '6',
      addressdetails: '1',
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    const response = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'FloodGuardAI-WebApp/1.0 (flash-flood-early-warning-software)',
        Accept: 'application/json',
      },
    });
    clearTimeout(timer);

    if (!response.ok) {
      res.status(response.status).json({ error: `Location search failed (HTTP ${response.status}).` });
      return;
    }

    const items = (await response.json()) as Array<{
      place_id: number;
      name?: string;
      display_name: string;
      lat: string;
      lon: string;
      type?: string;
    }>;

    res.json({
      results: items.map((item) => ({
        id: `osm-${item.place_id}`,
        name: item.name || item.display_name.split(',')[0],
        displayName: item.display_name,
        lat: Number(item.lat),
        lon: Number(item.lon),
        type: item.type || 'place',
      })),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Geocoding lookup failed.';
    res.status(502).json({ error: `Location search unavailable: ${message}` });
  }
});

// ---------------------------------------------------------------------------
// Flood Risk Prediction & History
// ---------------------------------------------------------------------------
app.get('/api/flood/predict', publicLimiter, optionalFirebaseAuth, async (req, res) => {
  const coords = resolveCoords(req.query);
  if (!coords) {
    res.status(400).json({ error: 'Valid lat/lon or locationId is required.' });
    return;
  }

  const location = findHillLocation({
    locationId: coords.locationId,
    lat: coords.lat,
    lon: coords.lon,
  });
  const weather = await getUnifiedWeather(coords.lat, coords.lon);
  const prediction = activeFloodModel.predict(weather, location);

  let triggeredAlerts: unknown[] = [];
  if (req.user) {
    recordFloodPrediction(req.user.uid, prediction);
    const profile = getOrCreateProfile(req.user.uid, req.user.email, req.user.name);
    if (profile.notificationsEnabled) {
      const autoAlerts = evaluateAutomaticAlerts(
        req.user.uid,
        location.name,
        location.id,
        weather,
        prediction,
        {
          heavyRainThresholdMm: profile.heavyRainThresholdMm,
          riskAlertThreshold: profile.riskAlertThreshold,
        },
      );
      triggeredAlerts = autoAlerts
        .map((a) => addUserAlertDeduped(req.user!.uid, a))
        .filter((r) => r.added)
        .map((r) => r.alert);
    }
  }

  res.json({
    prediction,
    weather,
    triggeredAlerts,
  });
});

app.get('/api/flood/history', publicLimiter, requireFirebaseAuth, (req, res) => {
  const history = getFloodHistory(req.user!.uid);
  res.json({
    userId: req.user!.uid,
    count: history.length,
    history,
  });
});

// ---------------------------------------------------------------------------
// Map Risk Zones
// ---------------------------------------------------------------------------
app.get('/api/map/risk-zones', publicLimiter, async (req, res) => {
  const coords = resolveCoords(req.query);
  let weatherSummary = null;
  if (coords) {
    const wx = await getUnifiedWeather(coords.lat, coords.lon);
    weatherSummary = {
      source: wx.source,
      isSimulated: wx.isSimulated,
      elevationM: wx.elevationM,
      temperatureC: wx.current.temperatureC,
      humidityPct: wx.current.humidityPct,
      rainfallMm: Math.max(wx.current.rainMm, wx.current.precipitationMm),
      windSpeedKmh: wx.current.windSpeedKmh,
    };
  }

  res.json({
    zones: RISK_ZONES,
    locations: HILL_LOCATIONS,
    weatherSummary,
    disclaimer:
      'Estimated reference flood-risk zones for hilly corridors. Not official government inundation maps.',
  });
});

// ---------------------------------------------------------------------------
// Safest Route Finder
// ---------------------------------------------------------------------------
app.post('/api/routes/find', publicLimiter, optionalFirebaseAuth, async (req, res) => {
  const body = req.body as {
    fromLat?: unknown;
    fromLon?: unknown;
    toLat?: unknown;
    toLon?: unknown;
    weatherRiskScore?: unknown;
  };
  const fromLat = parseFiniteCoord(body?.fromLat, -90, 90);
  const fromLon = parseFiniteCoord(body?.fromLon, -180, 180);
  const toLat = parseFiniteCoord(body?.toLat, -90, 90);
  const toLon = parseFiniteCoord(body?.toLon, -180, 180);

  if (fromLat === null || fromLon === null || toLat === null || toLon === null) {
    res.status(400).json({ error: 'Valid origin and destination coordinates are required.' });
    return;
  }

  let weatherRiskScore = clampNumber(body?.weatherRiskScore, -1, 0, 100);
  if (weatherRiskScore < 0) {
    const midLat = (fromLat + toLat) / 2;
    const midLon = (fromLon + toLon) / 2;
    const loc = findHillLocation({ lat: midLat, lon: midLon });
    const wx = await getUnifiedWeather(midLat, midLon);
    weatherRiskScore = activeFloodModel.predict(wx, loc).score;
  }

  const result = await findAndEvaluateRoutes({
    fromLat,
    fromLon,
    toLat,
    toLon,
    weatherRiskScore,
  });

  res.json(result);
});

// Backward-compatible GET /api/routes alias
app.get('/api/routes', publicLimiter, async (req, res) => {
  const fromLat = parseFiniteCoord(req.query.fromLat, -90, 90);
  const fromLon = parseFiniteCoord(req.query.fromLon, -180, 180);
  const toLat = parseFiniteCoord(req.query.toLat, -90, 90);
  const toLon = parseFiniteCoord(req.query.toLon, -180, 180);

  if (fromLat === null || fromLon === null || toLat === null || toLon === null) {
    res.status(400).json({ error: 'Valid origin and destination coordinates are required.' });
    return;
  }
  const result = await findAndEvaluateRoutes({
    fromLat,
    fromLon,
    toLat,
    toLon,
    weatherRiskScore: 35,
  });
  res.json(result);
});

// ---------------------------------------------------------------------------
// Alerts Endpoints (Authenticated + Duplicate Prevention)
// ---------------------------------------------------------------------------
app.get('/api/alerts', publicLimiter, requireFirebaseAuth, (req, res) => {
  const alerts = listUserAlerts(req.user!.uid);
  res.json({
    userId: req.user!.uid,
    count: alerts.length,
    alerts,
  });
});

app.post('/api/alerts', writeLimiter, requireFirebaseAuth, (req, res) => {
  const body = req.body as Record<string, unknown>;
  const locationName = sanitizeText(body?.locationName, 120);
  const titleEn = sanitizeText(body?.titleEn, 140);
  const titleTa = sanitizeText(body?.titleTa, 240);
  const messageEn = sanitizeText(body?.messageEn, 700);
  const messageTa = sanitizeText(body?.messageTa, 1200);

  const severity =
    body?.severity === 'HIGH' || body?.severity === 'MEDIUM' || body?.severity === 'LOW'
      ? body.severity
      : 'LOW';
  const sourceType =
    body?.sourceType === 'OFFICIAL_REFERENCE' ? 'OFFICIAL_REFERENCE' : 'ESTIMATED_MODEL';
  const allowedCategories: AlertCategory[] = [
    'FLOOD_WARNING',
    'HEAVY_RAIN',
    'WEATHER_ALERT',
    'SEVERE_WEATHER',
    'ROUTE_ADVISORY',
  ];
  const category: AlertCategory = allowedCategories.includes(body?.category as AlertCategory)
    ? (body.category as AlertCategory)
    : 'WEATHER_ALERT';

  if (!locationName || !titleEn || !messageEn) {
    res.status(400).json({ error: 'locationName, titleEn, and messageEn are required.' });
    return;
  }

  const dedupeKey =
    sanitizeText(body?.dedupeKey, 160) ||
    buildDedupeKey(locationName.toLowerCase().replace(/[^a-z0-9]+/g, '-'), category, severity);

  const result = addUserAlertDeduped(req.user!.uid, {
    id: `alert-${Date.now()}-${Math.round(Math.random() * 10000)}`,
    userId: req.user!.uid,
    dedupeKey,
    locationName,
    severity,
    sourceType,
    category,
    titleEn,
    titleTa: titleTa || titleEn,
    messageEn,
    messageTa: messageTa || messageEn,
    riskScore: clampNumber(body?.riskScore, 0, 0, 100),
    rainfallMm: clampNumber(body?.rainfallMm, 0, 0, 500),
    read: false,
    createdAt: new Date().toISOString(),
  });

  res.status(result.added ? 201 : 200).json({
    duplicate: !result.added,
    alert: result.alert,
  });
});

// ---------------------------------------------------------------------------
// User Profile Endpoints (Authenticated)
// ---------------------------------------------------------------------------
app.get('/api/user/profile', publicLimiter, requireFirebaseAuth, (req, res) => {
  const profile = getOrCreateProfile(req.user!.uid, req.user!.email, req.user!.name);
  res.json({ profile });
});

app.put('/api/user/profile', writeLimiter, requireFirebaseAuth, (req, res) => {
  const existing = getOrCreateProfile(req.user!.uid, req.user!.email, req.user!.name);
  const body = req.body as Record<string, unknown>;

  const updated = saveProfile(req.user!.uid, {
    ...existing,
    displayName: sanitizeText(body?.displayName, 80) || existing.displayName,
    language: body?.language === 'ta' ? 'ta' : body?.language === 'en' ? 'en' : existing.language,
    preferredLocationId: isValidLocationId(body?.preferredLocationId)
      ? body.preferredLocationId
      : existing.preferredLocationId,
    preferredLocationName:
      sanitizeText(body?.preferredLocationName, 120) || existing.preferredLocationName,
    preferredLat:
      parseFiniteCoord(body?.preferredLat, -90, 90) ?? existing.preferredLat,
    preferredLon:
      parseFiniteCoord(body?.preferredLon, -180, 180) ?? existing.preferredLon,
    notificationsEnabled:
      typeof body?.notificationsEnabled === 'boolean'
        ? body.notificationsEnabled
        : existing.notificationsEnabled,
    heavyRainThresholdMm: clampNumber(
      body?.heavyRainThresholdMm,
      existing.heavyRainThresholdMm,
      5,
      100,
    ),
    riskAlertThreshold: clampNumber(
      body?.riskAlertThreshold,
      existing.riskAlertThreshold,
      20,
      95,
    ),
  });

  res.json({ profile: updated });
});

// ---------------------------------------------------------------------------
// Server-Side GroqCloud AI Bilingual Flood Explanation (with Local Fallback)
// ---------------------------------------------------------------------------
app.post('/api/ai-risk-assessment', aiLimiter, async (req, res) => {
  const input = validateExplanationRequest(req.body);
  if (!input) {
    res.status(400).json({ error: 'locationName and riskScore (0-100) are required.' });
    return;
  }

  try {
    const explanation = await generateFloodRiskExplanation(input);
    res.json(explanation);
  } catch {
    // Guarantee callers always get a clean response without leaking internals
    res.status(500).json({ error: 'Unable to prepare flood-risk explanation right now.' });
  }
});

// ---------------------------------------------------------------------------
// Multi-Hazard Early Warning Endpoints (Hilly, Coastal, Remote ESP32/LoRa)
// ---------------------------------------------------------------------------
function optionalNum(val: unknown, min: number, max: number): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, n));
}

app.get('/api/stations', publicLimiter, (req, res) => {
  const envFilter = sanitizeText(req.query.environment, 20);
  const stations =
    envFilter === 'hilly' || envFilter === 'coastal' || envFilter === 'remote'
      ? MULTI_HAZARD_STATIONS.filter((s) => s.environment === envFilter)
      : MULTI_HAZARD_STATIONS;
  res.json({
    stations,
    riskZones: RISK_ZONES,
    dataLicenceNote:
      'Map tiles: © OpenStreetMap contributors (ODbL). Weather, marine & river flood discharge (GloFAS): Open-Meteo (free, no API key, no paid gateway).',
  });
});

app.get('/api/coastal/marine', publicLimiter, async (req, res) => {
  const coords = resolveCoords(req.query);
  if (!coords) {
    res.status(400).json({ error: 'Valid lat/lon is required.' });
    return;
  }
  const marine = await getCoastalMarineData(coords.lat, coords.lon);
  res.json(marine);
});

app.get('/api/hydrology/live', publicLimiter, async (req, res) => {
  const coords = resolveCoords(req.query);
  if (!coords) {
    res.status(400).json({ error: 'Valid lat/lon is required.' });
    return;
  }
  const hydrology = await getFreeHydrologyData(coords.lat, coords.lon);
  res.json(hydrology);
});

app.post('/api/multi-hazard/evaluate', publicLimiter, async (req, res) => {
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const environment = sanitizeText(body.environment, 20);
  const stationId = sanitizeText(body.stationId, 80);
  const station = stationId ? findMultiHazardStation(stationId) : undefined;

  if (environment === 'hilly') {
    const lat = parseFiniteCoord(body.lat, -90, 90) ?? station?.lat ?? 11.4102;
    const lon = parseFiniteCoord(body.lon, -180, 180) ?? station?.lon ?? 76.695;
    const [wx, hydro] = await Promise.all([
      getUnifiedWeather(lat, lon),
      getFreeHydrologyData(lat, lon),
    ]);
    const currentRain = Math.max(wx.current.rainMm, wx.current.precipitationMm);
    const hasExplicitSoil = Object.prototype.hasOwnProperty.call(body, 'soilMoisturePct');
    const hasExplicitRiver = Object.prototype.hasOwnProperty.call(body, 'riverLevelM');
    const hasExplicitRise = Object.prototype.hasOwnProperty.call(body, 'waterLevelRiseRateMPerH');

    const evaluation = evaluateHillyFlashFlood({
      rainfallIntensityMmH: optionalNum(body.rainfallIntensityMmH, 0, 500) ?? currentRain,
      cumulativeRainfall24hMm: optionalNum(body.cumulativeRainfall24hMm, 0, 1500) ?? wx.historical24hRainMm,
      // Respect explicit null from callers; otherwise enrich with free live Open-Meteo soil/GloFAS data
      soilMoisturePct: hasExplicitSoil ? optionalNum(body.soilMoisturePct, 0, 100) : hydro.soilMoisturePct,
      riverLevelM: hasExplicitRiver ? optionalNum(body.riverLevelM, 0, 30) : hydro.riverLevelProxyM,
      riverAlertLevelM: optionalNum(body.riverAlertLevelM, 0.5, 30) ?? station?.streamAlertLevelM ?? 2.8,
      waterLevelRiseRateMPerH: hasExplicitRise ? optionalNum(body.waterLevelRiseRateMPerH, -5, 10) : hydro.riverRiseRateMPerH,
      slopeDegrees: optionalNum(body.slopeDegrees, 0, 80) ?? station?.slopeDegrees ?? 24,
      elevationM: optionalNum(body.elevationM, -500, 9000) ?? wx.elevationM ?? hydro.elevationM ?? station?.elevationM ?? null,
      catchmentIndex: optionalNum(body.catchmentIndex, 0, 1) ?? station?.catchmentIndex ?? 0.78,
      dataSource: wx.isSimulated
        ? 'Open-Meteo Demo Fallback'
        : 'Open-Meteo Forecast + GloFAS Flood API (Free)',
      timestamp: wx.fetchedAt,
      isSimulated: wx.isSimulated,
    });
    res.json({ station: station ?? null, weather: wx, hydrology: hydro, evaluation });
    return;
  }

  if (environment === 'coastal') {
    const lat = parseFiniteCoord(body.lat, -90, 90) ?? station?.lat ?? 13.05;
    const lon = parseFiniteCoord(body.lon, -180, 180) ?? station?.lon ?? 80.2824;
    const [wx, marine] = await Promise.all([
      getUnifiedWeather(lat, lon),
      getCoastalMarineData(lat, lon),
    ]);
    const currentRain = Math.max(wx.current.rainMm, wx.current.precipitationMm);
    const evaluation = evaluateCoastalFlood({
      rainfallIntensityMmH: optionalNum(body.rainfallIntensityMmH, 0, 500) ?? currentRain,
      seaLevelMslM: optionalNum(body.seaLevelMslM, -5, 15) ?? marine.seaLevelMslM,
      tideLevelM: optionalNum(body.tideLevelM, 0, 12) ?? marine.tideRangeEstimateM,
      stormSurgeM: optionalNum(body.stormSurgeM, 0, 15) ?? marine.stormSurgeProxyM,
      waveHeightM: optionalNum(body.waveHeightM, 0, 25) ?? marine.waveHeightM,
      coastalWaterLevelM:
        optionalNum(body.coastalWaterLevelM, -5, 15) ??
        (marine.peakSeaLevel24hM !== null && marine.stormSurgeProxyM !== null
          ? Number((Math.max(0, marine.peakSeaLevel24hM) + marine.stormSurgeProxyM * 0.5).toFixed(2))
          : null),
      lowLyingExposurePct: optionalNum(body.lowLyingExposurePct, 0, 100) ?? station?.lowLyingExposurePct ?? 80,
      surgeThresholdM: station?.surgeThresholdM ?? 1.8,
      dataSource: marine.isSimulated ? 'Open-Meteo Marine Demo' : 'Open-Meteo Marine API',
      timestamp: marine.fetchedAt,
      isSimulated: marine.isSimulated || wx.isSimulated,
    });
    res.json({ station: station ?? null, weather: wx, marine, evaluation });
    return;
  }

  if (environment === 'remote') {
    const evaluation = evaluateRemoteLocal({
      nodeId: sanitizeText(body.nodeId, 48) || station?.nodeId || 'ESP32-LORA-01',
      rainfallMmH: optionalNum(body.rainfallMmH, 0, 500),
      waterLevelM: optionalNum(body.waterLevelM, 0, 20),
      waterAlertThresholdM: optionalNum(body.waterAlertThresholdM, 0.5, 20) ?? 2.5,
      soilMoisturePct: optionalNum(body.soilMoisturePct, 0, 100),
      batteryPct: optionalNum(body.batteryPct, 0, 100),
      solarCharging: typeof body.solarCharging === 'boolean' ? body.solarCharging : null,
      rssiDbm: optionalNum(body.rssiDbm, -160, 0),
      lastSeenIso: typeof body.lastSeenIso === 'string' ? body.lastSeenIso : new Date().toISOString(),
      isSimulated: Boolean(body.isSimulated ?? true),
    });
    res.json({ station: station ?? null, evaluation });
    return;
  }

  res.status(400).json({ error: 'environment must be hilly, coastal, or remote.' });
});

app.get('/api/remote/stations', publicLimiter, async (_req, res) => {
  const snapshots = listRemoteStationSnapshots();
  const enriched = await Promise.all(
    snapshots.map(async (st) => {
      const hydro = await getFreeHydrologyData(st.lat, st.lon);
      // If no real hardware packet was pushed recently, use live free Open-Meteo + GloFAS data!
      const isSeededOnly = !st.latestPacket || st.latestPacket.isSimulated;
      if (isSeededOnly && hydro.source === 'open-meteo-glofas') {
        const rain = hydro.rainfallMmH ?? hydro.precipitationMmH;
        const evalLive = evaluateRemoteLocal({
          nodeId: 'Free API (Open-Meteo + GloFAS)',
          rainfallMmH: rain,
          waterLevelM: hydro.riverLevelProxyM,
          waterAlertThresholdM: 2.5,
          soilMoisturePct: hydro.soilMoisturePct,
          batteryPct: null,
          solarCharging: null,
          rssiDbm: null,
          lastSeenIso: hydro.fetchedAt,
          isSimulated: false,
        });
        return {
          ...st,
          connected: true,
          lastCommunicationIso: hydro.fetchedAt,
          minutesSinceContact: 0,
          liveHydrology: hydro,
          feedMode: 'free-api' as const,
          evaluation: {
            ...evalLive,
            dataSource: 'Open-Meteo Weather + GloFAS Flood API (Free, No Gateway)',
            dataFreshness: 'fresh' as const,
          },
        };
      }
      return {
        ...st,
        liveHydrology: hydro,
        feedMode: isSeededOnly ? ('demo' as const) : ('packet' as const),
      };
    }),
  );
  res.json({
    stations: enriched,
    feedProvider: ENV.DEMO_MODE ? 'demo' : 'open-meteo-glofas',
    gatewayRequired: false,
    checkedAt: new Date().toISOString(),
  });
});

function parseTelemetryPacket(raw: Record<string, unknown>, fallbackSource: RemoteTelemetryPacket['source']): RemoteTelemetryPacket | null {
  const stationId = sanitizeText(raw.stationId, 80);
  const nodeId = sanitizeText(raw.nodeId, 60);
  if (!stationId || !nodeId) return null;
  const packetId = sanitizeText(raw.packetId, 120) || `pkt-${stationId}-${Date.now()}-${Math.round(Math.random() * 9999)}`;
  const tsRaw = typeof raw.timestamp === 'string' && !Number.isNaN(Date.parse(raw.timestamp))
    ? new Date(raw.timestamp).toISOString()
    : new Date().toISOString();
  return {
    packetId,
    stationId,
    nodeId,
    timestamp: tsRaw,
    rainfallMmH: optionalNum(raw.rainfallMmH, 0, 500),
    waterLevelM: optionalNum(raw.waterLevelM, 0, 20),
    soilMoisturePct: optionalNum(raw.soilMoisturePct, 0, 100),
    batteryPct: optionalNum(raw.batteryPct, 0, 100),
    solarCharging: typeof raw.solarCharging === 'boolean' ? raw.solarCharging : null,
    rssiDbm: optionalNum(raw.rssiDbm, -160, 0),
    snrDb: optionalNum(raw.snrDb, -30, 30),
    sdBufferedCount: Math.max(0, Math.min(100000, Math.round(Number(raw.sdBufferedCount ?? 0) || 0))),
    isSimulated: Boolean(raw.isSimulated),
    sirenActive: Boolean(raw.sirenActive),
    source:
      raw.source === 'esp32-lora' || raw.source === 'offline-sync' || raw.source === 'simulated-hardware'
        ? raw.source
        : fallbackSource,
  };
}

app.post('/api/remote/telemetry', writeLimiter, (req, res) => {
  const packet = parseTelemetryPacket(
    (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>,
    'offline-sync',
  );
  if (!packet) {
    res.status(400).json({ error: 'stationId and nodeId are required.' });
    return;
  }
  const result = ingestRemotePacket(packet);
  res.status(result.duplicate ? 200 : 201).json(result);
});

app.post('/api/remote/sync', writeLimiter, optionalFirebaseAuth, (req, res) => {
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as { packets?: unknown };
  if (!Array.isArray(body.packets)) {
    res.status(400).json({ error: 'packets array is required.' });
    return;
  }
  const slice = body.packets.slice(0, 50);
  let synced = 0;
  let duplicates = 0;
  const acceptedIds: string[] = [];
  for (const item of slice) {
    if (!item || typeof item !== 'object') continue;
    const pkt = parseTelemetryPacket(item as Record<string, unknown>, 'offline-sync');
    if (!pkt) continue;
    const outcome = ingestRemotePacket(pkt);
    acceptedIds.push(pkt.packetId);
    if (outcome.duplicate) duplicates++;
    else synced++;
  }
  res.json({ ok: true, synced, duplicates, acceptedIds, stations: listRemoteStationSnapshots() });
});

app.post('/api/remote/siren', writeLimiter, (req, res) => {
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const stationId = sanitizeText(body.stationId, 80);
  if (!stationId) {
    res.status(400).json({ error: 'stationId is required.' });
    return;
  }
  const next = setStationSirenState(stationId, {
    armed: typeof body.armed === 'boolean' ? body.armed : undefined,
    active: typeof body.active === 'boolean' ? body.active : undefined,
  });
  res.json({ stationId, ...next });
});

// ---------------------------------------------------------------------------
// Global Ocean Intelligence & Ocean-to-Land Flood Prediction Endpoints
// ---------------------------------------------------------------------------
function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

app.get('/api/ocean/status', publicLimiter, async (_req, res) => {
  const overview = await getOceanOverview(false);
  res.json({
    ok: true,
    fetchedAt: overview.fetchedAt,
    isStale: overview.isStale,
    sourceHealth: overview.sourceHealth,
    dataSources: OCEAN_DATA_SOURCES,
    paidSubscriptionRequired: false,
  });
});

app.get('/api/ocean/overview', publicLimiter, async (req, res) => {
  const force = req.query.refresh === '1' || req.query.refresh === 'true';
  const overview = await getOceanOverview(force);
  res.json(overview);
});

app.get('/api/ocean/storm/:id', publicLimiter, async (req, res) => {
  const stormId = sanitizeText(req.params.id, 80);
  if (!stormId) {
    res.status(400).json({ error: 'Valid storm id is required.' });
    return;
  }
  const storm = await getStormDetailWithPolygons(stormId);
  if (!storm) {
    res.status(404).json({ error: 'Storm not found in live official feeds.' });
    return;
  }
  res.json(storm);
});

app.post('/api/ocean/impact-analysis', publicLimiter, async (req, res) => {
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const lat = parseFiniteCoord(body.lat, -90, 90);
  const lon = parseFiniteCoord(body.lon, -180, 180);
  const targetName = sanitizeText(body.targetName, 120) || 'Selected Region';
  if (lat === null || lon === null) {
    res.status(400).json({ error: 'Valid lat and lon are required.' });
    return;
  }

  const [wx, marine, hydro, overview] = await Promise.all([
    getUnifiedWeather(lat, lon),
    getCoastalMarineData(lat, lon),
    getFreeHydrologyData(lat, lon),
    getOceanOverview(false),
  ]);

  let nearestStormKm: number | null = null;
  let activeStormNearby = false;
  let uncertaintyNote: string | undefined;
  for (const c of overview.cyclones) {
    if (c.status !== 'ACTIVE') continue;
    const d = haversineKm(lat, lon, c.lat, c.lon);
    if (nearestStormKm === null || d < nearestStormKm) {
      nearestStormKm = d;
      activeStormNearby = d <= 1800;
      uncertaintyNote = c.uncertaintyNote;
    }
  }

  const currentRain = Math.max(wx.current.rainMm, wx.current.precipitationMm);
  const moistureProxy =
    wx.current.humidityPct !== null
      ? Math.round(Math.min(100, Math.max(0, wx.current.humidityPct)))
      : null;

  const nearestOceanPt = overview.oceanPoints.reduce<typeof overview.oceanPoints[number] | null>(
    (best, pt) => {
      if (!best) return pt;
      return haversineKm(lat, lon, pt.lat, pt.lon) < haversineKm(lat, lon, best.lat, best.lon)
        ? pt
        : best;
    },
    null,
  );

  // Run the THREE SEPARATE prediction models independently
  const coastalFloodModel = evaluateOceanCoastalFlood({
    waveHeightM: marine.waveHeightM ?? nearestOceanPt?.waveHeightM ?? null,
    seaLevelAnomalyM: marine.seaLevelMslM ?? nearestOceanPt?.seaLevelAnomalyM ?? null,
    coastalRainMm: currentRain,
    oceanWindKmh: nearestOceanPt?.windSpeedKmh ?? wx.current.windSpeedKmh ?? null,
    pressureHpa: nearestOceanPt?.pressureHpa ?? null,
    lowLyingExposurePct: optionalNum(body.lowLyingExposurePct, 0, 100) ?? 75,
  });

  const inlandFlashFloodModel = evaluateOceanInlandFlashFlood({
    moistureTransportProxy: nearestOceanPt?.moistureTransportProxy ?? moistureProxy,
    forecastRain24hMm: wx.next24hRainMm,
    currentRainMm: currentRain,
    stormDistanceKm: nearestStormKm,
    windSpeedKmh: wx.current.windSpeedKmh ?? null,
  });

  const mountainRiverFloodModel = evaluateMountainRiverFlood({
    riverDischargeM3s: hydro.riverDischargeM3s,
    riverDischargeMax4dM3s: hydro.riverDischargeMax4dM3s,
    soilMoisturePct: hydro.soilMoisturePct,
    cumulativeRain24hMm: wx.historical24hRainMm ?? wx.next24hRainMm,
    elevationM: wx.elevationM ?? hydro.elevationM,
    slopeDegrees: optionalNum(body.slopeDegrees, 0, 80) ?? 22,
  });

  const analysis = buildOceanToLandAnalysis({
    targetName,
    lat,
    lon,
    coastalModel: coastalFloodModel,
    inlandModel: inlandFlashFloodModel,
    mountainModel: mountainRiverFloodModel,
    hasActiveStorm: activeStormNearby,
    stormUncertaintyNote: uncertaintyNote,
  });

  // Return linked stations within 1200 km for regional impact panel
  const nearbyStations = MULTI_HAZARD_STATIONS.map((s) => ({
    ...s,
    distanceKm: Math.round(haversineKm(lat, lon, s.lat, s.lon)),
  }))
    .filter((s) => s.distanceKm <= 1200)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 6);

  res.json({
    analysis,
    nearestOceanPoint: nearestOceanPt,
    marine,
    hydrology: hydro,
    nearbyStations,
    dataSources: {
      weather: wx.isSimulated ? 'demo' : 'open-meteo',
      marine: marine.source,
      hydrology: hydro.source,
      cyclones: 'GDACS + NOAA NHC',
    },
  });
});

// ---------------------------------------------------------------------------
// Manual Location Flood Threat Checker Endpoints (100% Free Public APIs)
// ---------------------------------------------------------------------------
app.get('/api/threat-check/geocode', publicLimiter, async (req, res) => {
  const results = await geocodeStructuredLocation({
    q: sanitizeText(req.query.q, 140),
    village: sanitizeText(req.query.village, 80),
    district: sanitizeText(req.query.district, 80),
    state: sanitizeText(req.query.state, 80),
    country: sanitizeText(req.query.country, 80),
    postalCode: sanitizeText(req.query.postalCode, 24),
  });
  res.json({ results, source: 'nominatim-osm' });
});

app.post('/api/threat-check/analyze', publicLimiter, async (req, res) => {
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const lat = parseFiniteCoord(body.lat, -90, 90);
  const lon = parseFiniteCoord(body.lon, -180, 180);
  if (lat === null || lon === null) {
    res.status(400).json({ error: 'Valid latitude and longitude are required.' });
    return;
  }
  const result = await runManualThreatCheck({
    lat,
    lon,
    label: sanitizeText(body.label, 140) || undefined,
    village: sanitizeText(body.village, 80) || null,
    district: sanitizeText(body.district, 80) || null,
    state: sanitizeText(body.state, 80) || null,
    country: sanitizeText(body.country, 80) || null,
    postalCode: sanitizeText(body.postalCode, 24) || null,
  });
  res.json(result);
});

// ---------------------------------------------------------------------------
// Real External Public Data Sources & Status Dashboard (Zero Paid APIs)
// ---------------------------------------------------------------------------
app.get('/api/data-sources/status', publicLimiter, async (req, res) => {
  const lat = parseFiniteCoord(req.query.lat, -90, 90) ?? 13.0827;
  const lon = parseFiniteCoord(req.query.lon, -180, 180) ?? 80.2707;
  const q = sanitizeText(req.query.q, 100) || 'Chennai, Tamil Nadu';
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';

  const summary = await getAllExternalSourcesStatus({ lat, lon, q, forceRefresh });
  res.json(summary);
});

app.get('/api/data-sources/:sourceId', publicLimiter, async (req, res) => {
  const sourceId = sanitizeText(req.params.sourceId, 40) as ExternalSourceId;
  if (!VALID_EXTERNAL_SOURCE_IDS.has(sourceId)) {
    res.status(404).json({
      error: 'Unknown data source id.',
      validIds: [...VALID_EXTERNAL_SOURCE_IDS],
    });
    return;
  }
  const lat = parseFiniteCoord(req.query.lat, -90, 90) ?? 13.0827;
  const lon = parseFiniteCoord(req.query.lon, -180, 180) ?? 80.2707;
  const q = sanitizeText(req.query.q, 100) || 'Chennai, Tamil Nadu';
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';

  const result = await runSingleExternalSource(sourceId, { lat, lon, q, forceRefresh });
  res.json(result);
});

// Unknown API route handler
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Centralized error handler
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Server error:', err.message);
  res.status(500).json({ error: 'Internal server error.' });
});

// Mount Vite in dev, static build in production
async function startServer() {
  if (ENV.NODE_ENV === 'production') {
    const distPath = path.resolve(ENV.ROOT_DIR, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(ENV.PORT, '0.0.0.0', () => {
    console.log(
      `FloodGuard AI server running on http://localhost:${ENV.PORT} (weather=${ENV.DEMO_MODE ? 'demo' : 'open-meteo'})`,
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
