import { getUnifiedWeather } from './weatherService.ts';
import { getCoastalMarineData } from './coastalService.ts';
import { getFreeHydrologyData } from './freeHydrologyService.ts';
import { getOceanOverview } from './oceanIntelligenceService.ts';

export type ThreatCategory3 = 'LOW' | 'MEDIUM' | 'HIGH' | 'NOT_RELEVANT' | 'INSUFFICIENT_DATA';

export interface ThreatModuleResult {
  id: 'coastal' | 'ocean-inland' | 'hilly-flash' | 'river' | 'heavy-rain';
  code: 'A' | 'B' | 'C' | 'D' | 'E';
  titleEn: string;
  titleTa: string;
  relevant: boolean;
  relevanceReasonEn: string;
  score: number | null;
  category: ThreatCategory3;
  classification: 'EXPERIMENTAL_ESTIMATE';
  confidencePct: number;
  missingInputs: string[];
  factors: Array<{ labelEn: string; valueText: string; status: 'OK' | 'MISSING' }>;
  safetyTipsEn: string[];
  safetyTipsTa: string[];
}

export interface NearbyWaterFeature {
  name: string;
  kind: 'river' | 'stream' | 'lake' | 'coastline' | 'water';
  distanceKm: number;
}

export interface GeocodedPlace {
  displayName: string;
  name: string;
  village: string | null;
  district: string | null;
  state: string | null;
  country: string | null;
  postalCode: string | null;
  lat: number;
  lon: number;
  source: 'nominatim-osm';
}

export interface ThreatCheckResult {
  location: {
    label: string;
    village: string | null;
    district: string | null;
    state: string | null;
    country: string | null;
    postalCode: string | null;
    lat: number;
    lon: number;
    elevationM: number | null;
    environmentType: 'COASTAL' | 'HILLY' | 'COASTAL_HILLY' | 'INLAND';
    nearestCoastlineKm: number | null;
    nearbyWaterBodies: NearbyWaterFeature[];
    catchmentSummaryEn: string;
  };
  overallScore: number | null;
  overallCategory: 'LOW' | 'MEDIUM' | 'HIGH' | 'INSUFFICIENT_DATA';
  overallConfidencePct: number;
  analyzedAt: string;
  freshness: 'live' | 'cached' | 'partial';
  weatherSummary: {
    temperatureC: number | null;
    humidityPct: number | null;
    windSpeedKmh: number | null;
    currentRainMm: number | null;
    recent24hRainMm: number | null;
    recent48hRainMm: number | null;
    forecast24hRainMm: number | null;
    forecast72hRainMm: number | null;
    peakHourlyRainMm: number | null;
    source: string;
    timestamp: string;
  };
  oceanSummary: {
    waveHeightM: number | null;
    seaLevelMslM: number | null;
    stormSurgeProxyM: number | null;
    nearestOceanTempC: number | null;
    nearestOceanWindKmh: number | null;
    nearestOceanPressureHpa: number | null;
    source: string;
    timestamp: string;
  };
  hydrologySummary: {
    riverDischargeM3s: number | null;
    riverDischargeMax4dM3s: number | null;
    soilMoisturePct: number | null;
    source: string;
    timestamp: string;
  };
  relevantStorms: Array<{
    id: string;
    name: string;
    source: 'GDACS' | 'NOAA_NHC';
    status: 'ACTIVE' | 'RECENT';
    alertLevel: string;
    basin: string;
    distanceKm: number;
    lat: number;
    lon: number;
    officialUrl: string;
    impactWindowNote: string | null;
    uncertaintyNote: string;
  }>;
  hazards: ThreatModuleResult[];
  dataSources: string[];
  officialGuidanceEn: string;
  officialGuidanceTa: string;
  disclaimerEn: string;
  disclaimerTa: string;
}

const NOMINATIM_HEADERS = {
  'User-Agent': 'FloodGuardAI-ThreatChecker/1.0 (educational multi-hazard early warning)',
  Accept: 'application/json',
};

const geocodeCache = new Map<string, { expiresAt: number; data: GeocodedPlace[] }>();
const overpassCache = new Map<string, { expiresAt: number; data: { coastKm: number | null; water: NearbyWaterFeature[] } }>();

function clamp(v: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, v));
}

function cat3(score: number | null): 'LOW' | 'MEDIUM' | 'HIGH' | 'INSUFFICIENT_DATA' {
  if (score === null || !Number.isFinite(score)) return 'INSUFFICIENT_DATA';
  if (score >= 65) return 'HIGH';
  if (score >= 35) return 'MEDIUM';
  return 'LOW';
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function weightedScore(items: Array<{ score: number | null; weight: number }>): {
  score: number | null;
  coverage: number;
} {
  let totalW = 0;
  let availW = 0;
  let sum = 0;
  for (const it of items) {
    totalW += it.weight;
    if (it.score !== null && Number.isFinite(it.score)) {
      availW += it.weight;
      sum += it.score * it.weight;
    }
  }
  if (totalW === 0 || availW / totalW < 0.3) return { score: null, coverage: 0 };
  return { score: Math.round(clamp(sum / availW)), coverage: availW / totalW };
}

function parseAddress(raw: Record<string, unknown>): GeocodedPlace | null {
  const lat = Number(raw.lat);
  const lon = Number(raw.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const addr = (raw.address && typeof raw.address === 'object' ? raw.address : {}) as Record<string, unknown>;
  const village =
    String(addr.village || addr.town || addr.suburb || addr.hamlet || addr.city || '').trim() || null;
  const district =
    String(addr.state_district || addr.county || addr.district || '').trim() || null;
  const state = String(addr.state || addr.region || '').trim() || null;
  const country = String(addr.country || '').trim() || null;
  const postalCode = String(addr.postcode || '').trim() || null;
  const name =
    String(raw.name || village || district || String(raw.display_name || '').split(',')[0] || 'Selected Location').trim();
  return {
    displayName: String(raw.display_name || name),
    name,
    village,
    district,
    state,
    country,
    postalCode,
    lat,
    lon,
    source: 'nominatim-osm',
  };
}

export async function geocodeStructuredLocation(params: {
  q?: string;
  village?: string;
  district?: string;
  state?: string;
  country?: string;
  postalCode?: string;
}): Promise<GeocodedPlace[]> {
  const parts = [
    params.q,
    params.village,
    params.district,
    params.state,
    params.postalCode,
    params.country,
  ]
    .map((p) => (p || '').trim())
    .filter(Boolean);
  const queryText = parts.join(', ');
  if (queryText.length < 2) return [];

  const cacheKey = queryText.toLowerCase();
  const hit = geocodeCache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) return hit.data;

  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&q=${encodeURIComponent(queryText)}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(url, { signal: controller.signal, headers: NOMINATIM_HEADERS });
    clearTimeout(timer);
    if (!res.ok) return [];
    const arr = (await res.json()) as Array<Record<string, unknown>>;
    const results = arr.map(parseAddress).filter((x): x is GeocodedPlace => x !== null);
    geocodeCache.set(cacheKey, { expiresAt: Date.now() + 30 * 60_000, data: results });
    return results;
  } catch {
    return [];
  }
}

async function reverseGeocode(lat: number, lon: number): Promise<GeocodedPlace | null> {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    const res = await fetch(url, { signal: controller.signal, headers: NOMINATIM_HEADERS });
    clearTimeout(timer);
    if (!res.ok) return null;
    const raw = (await res.json()) as Record<string, unknown>;
    return parseAddress(raw);
  } catch {
    return null;
  }
}

async function lookupNearbyWaterAndCoast(
  lat: number,
  lon: number,
): Promise<{ coastKm: number | null; water: NearbyWaterFeature[] }> {
  const key = `${lat.toFixed(2)}:${lon.toFixed(2)}`;
  const hit = overpassCache.get(key);
  if (hit && hit.expiresAt > Date.now()) return hit.data;

  const query = `[out:json][timeout:4];(way(around:12000,${lat.toFixed(4)},${lon.toFixed(4)})["waterway"~"river|stream"];way(around:18000,${lat.toFixed(4)},${lon.toFixed(4)})["natural"="coastline"];node(around:10000,${lat.toFixed(4)},${lon.toFixed(4)})["natural"="water"];);out center tags 20;`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'FloodGuardAI-ThreatChecker/1.0',
      },
      body: `data=${encodeURIComponent(query)}`,
    });
    clearTimeout(timer);
    if (!res.ok) return { coastKm: null, water: [] };
    const json = (await res.json()) as {
      elements?: Array<{
        lat?: number;
        lon?: number;
        center?: { lat: number; lon: number };
        tags?: Record<string, string>;
      }>;
    };
    const water: NearbyWaterFeature[] = [];
    let coastKm: number | null = null;
    const seenNames = new Set<string>();
    for (const el of json.elements || []) {
      const eLat = el.lat ?? el.center?.lat;
      const eLon = el.lon ?? el.center?.lon;
      if (typeof eLat !== 'number' || typeof eLon !== 'number') continue;
      const dKm = Number(haversineKm(lat, lon, eLat, eLon).toFixed(1));
      const tags = el.tags || {};
      if (tags.natural === 'coastline') {
        coastKm = coastKm === null ? dKm : Math.min(coastKm, dKm);
        continue;
      }
      const kind: NearbyWaterFeature['kind'] =
        tags.waterway === 'river'
          ? 'river'
          : tags.waterway === 'stream'
            ? 'stream'
            : tags.natural === 'water'
              ? 'lake'
              : 'water';
      const name = (tags.name || `${kind[0].toUpperCase()}${kind.slice(1)}`).trim();
      const dedupe = `${kind}:${name.toLowerCase()}`;
      if (seenNames.has(dedupe)) continue;
      seenNames.add(dedupe);
      water.push({ name, kind, distanceKm: dKm });
    }
    water.sort((a, b) => a.distanceKm - b.distanceKm);
    const result = { coastKm, water: water.slice(0, 6) };
    overpassCache.set(key, { expiresAt: Date.now() + 20 * 60_000, data: result });
    return result;
  } catch {
    return { coastKm: null, water: [] };
  }
}

export async function runManualThreatCheck(input: {
  lat: number;
  lon: number;
  label?: string;
  village?: string | null;
  district?: string | null;
  state?: string | null;
  country?: string | null;
  postalCode?: string | null;
}): Promise<ThreatCheckResult> {
  const { lat, lon } = input;
  const [rev, wx, marine, hydro, ocean, osmWater] = await Promise.all([
    !input.label || !input.district ? reverseGeocode(lat, lon) : Promise.resolve(null),
    getUnifiedWeather(lat, lon),
    getCoastalMarineData(lat, lon),
    getFreeHydrologyData(lat, lon),
    getOceanOverview(false),
    lookupNearbyWaterAndCoast(lat, lon),
  ]);

  const elevationM = wx.elevationM ?? hydro.elevationM ?? null;
  const nearMarine =
    marine.source === 'open-meteo-marine' && (marine.waveHeightM !== null || marine.seaLevelMslM !== null);
  const effectiveCoastKm =
    osmWater.coastKm !== null
      ? osmWater.coastKm
      : nearMarine && elevationM !== null && elevationM <= 35
        ? 8 // Approximate low-elevation marine grid proximity (labelled honestly)
        : null;

  const isCoastal = (effectiveCoastKm !== null && effectiveCoastKm <= 25) || (nearMarine && elevationM !== null && elevationM <= 20);
  const isHilly = elevationM !== null && elevationM >= 450;
  const environmentType: ThreatCheckResult['location']['environmentType'] =
    isCoastal && isHilly
      ? 'COASTAL_HILLY'
      : isCoastal
        ? 'COASTAL'
        : isHilly
          ? 'HILLY'
          : 'INLAND';

  const currentRainMm = Math.max(wx.current.rainMm, wx.current.precipitationMm);
  const forecast72hRainMm = Number(
    wx.daily
      .slice(0, 3)
      .reduce((acc, d) => acc + (Number.isFinite(d.precipitationSumMm) ? d.precipitationSumMm : 0), 0)
      .toFixed(1),
  );

  // Nearest ocean observation point
  const nearestOcean = ocean.oceanPoints.reduce<typeof ocean.oceanPoints[number] | null>(
    (best, pt) => {
      if (!best) return pt;
      return haversineKm(lat, lon, pt.lat, pt.lon) < haversineKm(lat, lon, best.lat, best.lon)
        ? pt
        : best;
    },
    null,
  );

  // Real active & recent storms within 2500 km (NO fabricated storms!)
  const relevantStorms = ocean.cyclones
    .map((c) => {
      const distanceKm = Math.round(haversineKm(lat, lon, c.lat, c.lon));
      return {
        id: c.id,
        name: c.name,
        source: c.source,
        status: c.status,
        alertLevel: c.alertLevel,
        basin: c.basin,
        distanceKm,
        lat: c.lat,
        lon: c.lon,
        officialUrl: c.officialUrl,
        impactWindowNote:
          c.status === 'ACTIVE' && distanceKm <= 1500
            ? 'Within active tropical cyclone monitoring radius — check official advisory for landfall window.'
            : null,
        uncertaintyNote: c.uncertaintyNote,
      };
    })
    .filter((s) => s.distanceKm <= 2500)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 5);

  const activeNearestDist =
    relevantStorms.find((s) => s.status === 'ACTIVE')?.distanceKm ?? null;

  // --- Module A: Coastal Flooding Threat ---
  const coastalMissing: string[] = [];
  const waveS = marine.waveHeightM !== null ? clamp((marine.waveHeightM / 4.2) * 100) : null;
  if (waveS === null && isCoastal) coastalMissing.push('Wave height');
  const slaS = marine.seaLevelMslM !== null ? clamp((Math.max(0, marine.seaLevelMslM) / 1.4) * 100) : null;
  if (slaS === null && isCoastal) coastalMissing.push('Sea-level anomaly');
  const surgeS = marine.stormSurgeProxyM !== null ? clamp((marine.stormSurgeProxyM / 2.2) * 100) : null;
  const coastalRainS = clamp((currentRainMm / 30) * 100);
  const coastalCalc = isCoastal
    ? weightedScore([
        { score: waveS, weight: 0.30 },
        { score: slaS, weight: 0.25 },
        { score: surgeS, weight: 0.25 },
        { score: coastalRainS, weight: 0.20 },
      ])
    : { score: null, coverage: 0 };

  const moduleA: ThreatModuleResult = {
    id: 'coastal',
    code: 'A',
    titleEn: 'Coastal Flooding Threat',
    titleTa: 'கடற்கரை வெள்ள அபாயம்',
    relevant: isCoastal,
    relevanceReasonEn: isCoastal
      ? 'Low-elevation/near-coast location exposed to sea level, waves, and surge.'
      : 'Inland location — coastal surge is not directly relevant.',
    score: isCoastal ? coastalCalc.score : null,
    category: isCoastal ? cat3(coastalCalc.score) : 'NOT_RELEVANT',
    classification: 'EXPERIMENTAL_ESTIMATE',
    confidencePct: isCoastal ? Math.round(coastalCalc.coverage * 90) : 0,
    missingInputs: coastalMissing,
    factors: [
      { labelEn: 'Wave Height', valueText: marine.waveHeightM !== null ? `${marine.waveHeightM} m` : 'Missing', status: marine.waveHeightM !== null ? 'OK' : 'MISSING' },
      { labelEn: 'Sea-Level (MSL)', valueText: marine.seaLevelMslM !== null ? `${marine.seaLevelMslM} m` : 'Missing', status: marine.seaLevelMslM !== null ? 'OK' : 'MISSING' },
      { labelEn: 'Storm Surge Proxy', valueText: marine.stormSurgeProxyM !== null ? `${marine.stormSurgeProxyM} m` : 'Missing', status: marine.stormSurgeProxyM !== null ? 'OK' : 'MISSING' },
    ],
    safetyTipsEn: ['Avoid beaches, estuaries and low-lying coastal roads during high tide/surge alerts.', 'Follow INCOIS & IMD official coastal bulletins.'],
    safetyTipsTa: ['உயர் அலை நேரத்தில் கடற்கரை மற்றும் தாழ்வான சாலைகளைத் தவிர்க்கவும்.', 'INCOIS / IMD அதிகாரப்பூர்வ எச்சரிக்கைகளைப் பின்பற்றவும்.'],
  };

  // --- Module B: Ocean-Storm-Related Inland Rainfall Threat ---
  const stormProxS =
    activeNearestDist !== null ? clamp((1 - Math.min(activeNearestDist, 1800) / 1800) * 100) : null;
  const moistS = nearestOcean?.moistureTransportProxy ?? (wx.current.humidityPct !== null ? Math.round(wx.current.humidityPct) : null);
  const f24S = clamp((wx.next24hRainMm / 90) * 100);
  const bCalc = weightedScore([
    { score: f24S, weight: 0.42 },
    { score: moistS, weight: 0.28 },
    { score: stormProxS, weight: 0.30 },
  ]);
  const moduleB: ThreatModuleResult = {
    id: 'ocean-inland',
    code: 'B',
    titleEn: 'Ocean-Storm Inland Rainfall Threat',
    titleTa: 'கடல் புயல் உள்நாட்டு மழை அபாயம்',
    relevant: true,
    relevanceReasonEn: activeNearestDist !== null
      ? `Active official cyclone ${Math.round(activeNearestDist)} km away may feed moisture inland.`
      : 'Monitors oceanic moisture bands feeding rainfall inland even without an active cyclone.',
    score: bCalc.score,
    category: cat3(bCalc.score),
    classification: 'EXPERIMENTAL_ESTIMATE',
    confidencePct: Math.round(bCalc.coverage * 85),
    missingInputs: activeNearestDist === null ? ['No active cyclone within 1800 km'] : [],
    factors: [
      { labelEn: '24h Rain Forecast', valueText: `${wx.next24hRainMm.toFixed(1)} mm`, status: 'OK' },
      { labelEn: 'Moisture Index', valueText: moistS !== null ? `${moistS}/100` : 'Missing', status: moistS !== null ? 'OK' : 'MISSING' },
      { labelEn: 'Active Storm Distance', valueText: activeNearestDist !== null ? `${activeNearestDist} km` : 'None nearby', status: activeNearestDist !== null ? 'OK' : 'MISSING' },
    ],
    safetyTipsEn: ['Expect sudden squalls & rain bands if depressions develop offshore.', 'Monitor drainage around low-lying neighborhoods.'],
    safetyTipsTa: ['காற்றழுத்தத் தாழ்வு உருவானால் திடீர் கனமழைக்குத் தயாராக இருங்கள்.'],
  };

  // --- Module C: Hilly-Region Flash Flood Threat ---
  const hillyMissing: string[] = [];
  const soilS = hydro.soilMoisturePct !== null ? clamp(hydro.soilMoisturePct) : null;
  if (soilS === null && isHilly) hillyMissing.push('Soil moisture');
  const rain48S = clamp((wx.historical48hRainMm / 120) * 100);
  const peakS = clamp((wx.peakHourlyIntensityMm / 25) * 100);
  const elevFactor = elevationM !== null ? clamp((elevationM / 1800) * 100) : null;
  const cCalc = isHilly
    ? weightedScore([
        { score: peakS, weight: 0.35 },
        { score: rain48S, weight: 0.25 },
        { score: soilS, weight: 0.25 },
        { score: elevFactor, weight: 0.15 },
      ])
    : { score: null, coverage: 0 };

  const moduleC: ThreatModuleResult = {
    id: 'hilly-flash',
    code: 'C',
    titleEn: 'Hilly-Region Flash Flood Threat',
    titleTa: 'மலைப்பகுதி திடீர் வெள்ள அபாயம்',
    relevant: isHilly,
    relevanceReasonEn: isHilly
      ? `Elevated terrain (~${Math.round(elevationM ?? 0)} m) increases runoff speed and slope saturation hazard.`
      : 'Low-elevation terrain — mountain flash-flood module is not directly applicable.',
    score: isHilly ? cCalc.score : null,
    category: isHilly ? cat3(cCalc.score) : 'NOT_RELEVANT',
    classification: 'EXPERIMENTAL_ESTIMATE',
    confidencePct: isHilly ? Math.round(cCalc.coverage * 88) : 0,
    missingInputs: hillyMissing,
    factors: [
      { labelEn: 'Elevation', valueText: elevationM !== null ? `${Math.round(elevationM)} m` : 'Missing', status: elevationM !== null ? 'OK' : 'MISSING' },
      { labelEn: 'Peak Hourly Rain', valueText: `${wx.peakHourlyIntensityMm.toFixed(1)} mm/h`, status: 'OK' },
      { labelEn: 'Soil Moisture', valueText: hydro.soilMoisturePct !== null ? `${hydro.soilMoisturePct}%` : 'Missing', status: hydro.soilMoisturePct !== null ? 'OK' : 'MISSING' },
    ],
    safetyTipsEn: ['Stay away from mountain streams, culverts and steep cut slopes during intense rain.', 'Watch for muddy runoff or hillside cracks.'],
    safetyTipsTa: ['கனமழையின் போது மலை ஓடைகள் மற்றும் செங்குத்தான சரிவுகளைத் தவிர்க்கவும்.'],
  };

  // --- Module D: River Flooding Threat ---
  const riverMissing: string[] = [];
  const qNow = hydro.riverDischargeM3s;
  const qMax = hydro.riverDischargeMax4dM3s;
  const qScore =
    qNow !== null
      ? qMax !== null && qMax > qNow * 1.4
        ? clamp(Math.log10(1 + qMax) * 48)
        : clamp(Math.log10(1 + qNow) * 38)
      : null;
  if (qScore === null) riverMissing.push('GloFAS river discharge');
  const riverRelevant = qNow !== null || osmWater.water.length > 0;
  const dCalc = riverRelevant
    ? weightedScore([
        { score: qScore, weight: 0.45 },
        { score: rain48S, weight: 0.30 },
        { score: soilS, weight: 0.25 },
      ])
    : { score: null, coverage: 0 };
  const moduleD: ThreatModuleResult = {
    id: 'river',
    code: 'D',
    titleEn: 'River Flooding Threat',
    titleTa: 'ஆற்று வெள்ள அபாயம்',
    relevant: riverRelevant,
    relevanceReasonEn:
      osmWater.water.length > 0
        ? `Nearby water feature: ${osmWater.water[0].name} (${osmWater.water[0].distanceKm} km away).`
        : riverRelevant
          ? 'Evaluated from global GloFAS river discharge forecast.'
          : 'No river/stream found nearby and no GloFAS discharge returned for this grid cell.',
    score: riverRelevant ? dCalc.score : null,
    category: riverRelevant ? cat3(dCalc.score) : 'NOT_RELEVANT',
    classification: 'EXPERIMENTAL_ESTIMATE',
    confidencePct: riverRelevant ? Math.round(dCalc.coverage * 88) : 0,
    missingInputs: riverMissing,
    factors: [
      { labelEn: 'River Discharge (GloFAS)', valueText: qNow !== null ? `${qNow} m³/s` : 'Missing', status: qNow !== null ? 'OK' : 'MISSING' },
      { labelEn: '4d Peak Forecast', valueText: qMax !== null ? `${qMax} m³/s` : 'Missing', status: qMax !== null ? 'OK' : 'MISSING' },
      { labelEn: 'Past 48h Rain', valueText: `${wx.historical48hRainMm.toFixed(1)} mm`, status: 'OK' },
    ],
    safetyTipsEn: ['Do not drive or walk across flooded causeways or overflowing river bridges.'],
    safetyTipsTa: ['நீர் நிரம்பிய பாலங்கள் மற்றும் ஆற்று வழிகளைக் கடக்க வேண்டாம்.'],
  };

  // --- Module E: Heavy Rainfall Threat ---
  const eCalc = weightedScore([
    { score: clamp((currentRainMm / 22) * 100), weight: 0.25 },
    { score: clamp((wx.peakHourlyIntensityMm / 25) * 100), weight: 0.30 },
    { score: clamp((wx.next24hRainMm / 85) * 100), weight: 0.30 },
    { score: clamp((forecast72hRainMm / 180) * 100), weight: 0.15 },
  ]);
  const moduleE: ThreatModuleResult = {
    id: 'heavy-rain',
    code: 'E',
    titleEn: 'Heavy Rainfall Threat',
    titleTa: 'கனமழை அபாயம்',
    relevant: true,
    relevanceReasonEn: 'Applies to every location regardless of coastline or elevation.',
    score: eCalc.score,
    category: cat3(eCalc.score),
    classification: 'EXPERIMENTAL_ESTIMATE',
    confidencePct: Math.round(eCalc.coverage * 92),
    missingInputs: [],
    factors: [
      { labelEn: 'Current Rain', valueText: `${currentRainMm.toFixed(1)} mm/h`, status: 'OK' },
      { labelEn: 'Next 24h Forecast', valueText: `${wx.next24hRainMm.toFixed(1)} mm`, status: 'OK' },
      { labelEn: 'Next 72h Forecast', valueText: `${forecast72hRainMm.toFixed(1)} mm`, status: 'OK' },
    ],
    safetyTipsEn: ['Keep phones charged, check drains, and avoid waterlogged underpasses.'],
    safetyTipsTa: ['தொலைபேசியை சார்ஜ் செய்து, நீர் தேங்கும் சுரங்கப்பாதைகளைத் தவிர்க்கவும்.'],
  };

  const hazards = [moduleA, moduleB, moduleC, moduleD, moduleE];
  const relevantScores = hazards
    .filter((h) => h.relevant && h.score !== null)
    .map((h) => h.score as number);
  const overallScore = relevantScores.length
    ? Math.round(
        Math.max(...relevantScores) * 0.55 +
          (relevantScores.reduce((a, b) => a + b, 0) / relevantScores.length) * 0.45,
      )
    : null;
  const overallConfidencePct = relevantScores.length
    ? Math.round(
        hazards
          .filter((h) => h.relevant && h.confidencePct > 0)
          .reduce((a, h) => a + h.confidencePct, 0) /
          Math.max(1, hazards.filter((h) => h.relevant && h.confidencePct > 0).length),
      )
    : 0;

  return {
    location: {
      label: input.label || rev?.name || rev?.displayName || `Location (${lat.toFixed(3)}°, ${lon.toFixed(3)}°)`,
      village: input.village ?? rev?.village ?? null,
      district: input.district ?? rev?.district ?? null,
      state: input.state ?? rev?.state ?? null,
      country: input.country ?? rev?.country ?? null,
      postalCode: input.postalCode ?? rev?.postalCode ?? null,
      lat,
      lon,
      elevationM,
      environmentType,
      nearestCoastlineKm: effectiveCoastKm,
      nearbyWaterBodies: osmWater.water,
      catchmentSummaryEn:
        qNow !== null
          ? `GloFAS modelled catchment discharge: ${qNow} m³/s (4-day peak: ${qMax ?? '—'} m³/s).`
          : 'No active GloFAS river discharge value returned for this exact grid cell.',
    },
    overallScore,
    overallCategory: cat3(overallScore),
    overallConfidencePct,
    analyzedAt: new Date().toISOString(),
    freshness: wx.isSimulated ? 'partial' : 'live',
    weatherSummary: {
      temperatureC: wx.current.temperatureC,
      humidityPct: wx.current.humidityPct,
      windSpeedKmh: wx.current.windSpeedKmh,
      currentRainMm,
      recent24hRainMm: wx.historical24hRainMm,
      recent48hRainMm: wx.historical48hRainMm,
      forecast24hRainMm: wx.next24hRainMm,
      forecast72hRainMm,
      peakHourlyRainMm: wx.peakHourlyIntensityMm,
      source: wx.isSimulated ? 'Open-Meteo Demo Fallback' : 'Open-Meteo Weather API (Free)',
      timestamp: wx.fetchedAt,
    },
    oceanSummary: {
      waveHeightM: marine.waveHeightM,
      seaLevelMslM: marine.seaLevelMslM,
      stormSurgeProxyM: marine.stormSurgeProxyM,
      nearestOceanTempC: nearestOcean?.seaSurfaceTempC ?? null,
      nearestOceanWindKmh: nearestOcean?.windSpeedKmh ?? null,
      nearestOceanPressureHpa: nearestOcean?.pressureHpa ?? null,
      source: marine.source === 'open-meteo-marine' ? 'Open-Meteo Marine API (Free)' : 'Ocean grid fallback',
      timestamp: marine.fetchedAt,
    },
    hydrologySummary: {
      riverDischargeM3s: hydro.riverDischargeM3s,
      riverDischargeMax4dM3s: hydro.riverDischargeMax4dM3s,
      soilMoisturePct: hydro.soilMoisturePct,
      source: hydro.source === 'open-meteo-glofas' ? 'Open-Meteo Flood (GloFAS, Free)' : 'Unavailable',
      timestamp: hydro.fetchedAt,
    },
    relevantStorms,
    hazards,
    dataSources: [
      'OpenStreetMap Nominatim & Overpass (ODbL)',
      'Open-Meteo Weather & Elevation API (Free)',
      'Open-Meteo Marine API (Free)',
      'Open-Meteo Flood / GloFAS API (Free)',
      'GDACS & NOAA NHC Official Cyclone Feeds (Free)',
    ],
    officialGuidanceEn:
      'Always verify cyclone, heavy-rain, and flood warnings with official agencies (IMD, INCOIS, NDMA, Tamil Nadu SDMA / 1070 / 1077 / 112).',
    officialGuidanceTa:
      'புயல், கனமழை மற்றும் வெள்ள எச்சரிக்கைகளை எப்போதும் IMD, INCOIS, NDMA, தமிழ்நாடு SDMA (1070 / 1077 / 112) மூலம் உறுதிப்படுத்தவும்.',
    disclaimerEn:
      'All A–E threat scores are experimental software estimates based on free public feeds — never official flood warnings or evacuation orders.',
    disclaimerTa:
      'A–E அபாய மதிப்பீடுகள் இலவச பொதுத் தரவுகளைக் கொண்ட சோதனை மதிப்புகளே — அதிகாரப்பூர்வ வெள்ள எச்சரிக்கைகள் அல்ல.',
  };
}
