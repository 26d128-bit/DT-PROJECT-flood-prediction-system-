import {
  detectOceanBasin,
  OCEAN_DATA_SOURCES,
  OCEAN_MONITORING_POINTS,
  type DatasetAttribution,
} from '../data/oceanData.ts';
import { ENV } from '../config.ts';

export interface OceanGridObservation {
  id: string;
  name: string;
  basin: string;
  lat: number;
  lon: number;
  linkedStationIds: string[];
  dataType: 'OBSERVED' | 'FORECAST';
  timestamp: string | null;
  source: 'open-meteo-marine+weather' | 'unavailable';
  seaSurfaceTempC: number | null;
  waveHeightM: number | null;
  oceanCurrentKmh: number | null;
  oceanCurrentDirDeg: number | null;
  seaLevelAnomalyM: number | null; // MSL height proxy
  pressureHpa: number | null;
  windSpeedKmh: number | null;
  windDirDeg: number | null;
  precipitationMm: number | null;
  humidityPct: number | null;
  moistureTransportProxy: number | null; // Derived from RH & low VPD (0-100 index)
  disturbanceFlag: 'NONE' | 'WATCH' | 'LOW_PRESSURE' | 'HIGH_ENERGY';
}

export interface CyclonePolygonFeature {
  label: string;
  alertClass: string;
  color: 'green' | 'orange' | 'red' | 'blue';
  coordinates: Array<[number, number]>; // [lat, lon]
}

export interface GlobalCycloneRecord {
  id: string;
  name: string;
  source: 'GDACS' | 'NOAA_NHC';
  isOfficialFeed: true;
  dataType: 'OFFICIAL_WARNING' | 'OBSERVED';
  basin: string;
  alertLevel: 'Green' | 'Orange' | 'Red' | 'Unknown';
  status: 'ACTIVE' | 'RECENT';
  lat: number;
  lon: number;
  countryOrRegion: string;
  fromDate: string;
  toDate: string;
  description: string;
  officialUrl: string;
  geometryUrl: string | null;
  maxWindKmh: number | null;
  pressureHpa: number | null;
  movementText: string | null;
  uncertaintyNote: string;
  polygons?: CyclonePolygonFeature[];
}

export interface OceanOverviewPayload {
  fetchedAt: string;
  isStale: boolean;
  isOfflineDemo: boolean;
  cacheTtlMinutes: number;
  oceanPoints: OceanGridObservation[];
  cyclones: GlobalCycloneRecord[];
  activeCycloneCount: number;
  recentCycloneCount: number;
  disturbanceCount: number;
  sourceHealth: {
    openMeteoMarine: 'ok' | 'error';
    openMeteoAtmos: 'ok' | 'error';
    noaaNhc: 'ok' | 'error';
    gdacs: 'ok' | 'error';
  };
  dataSources: DatasetAttribution[];
  disclaimerEn: string;
  disclaimerTa: string;
}

const OVERVIEW_CACHE_MS = 10 * 60 * 1000;
let cachedOverview: { expiresAt: number; payload: OceanOverviewPayload } | null = null;
const stormPolygonCache = new Map<string, { expiresAt: number; polygons: CyclonePolygonFeature[] }>();

function toNum(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  return v;
}

function computeMoistureProxy(rhPct: number | null, vpdKpa: number | null): number | null {
  if (rhPct === null && vpdKpa === null) return null;
  const rhScore = rhPct !== null ? Math.max(0, Math.min(100, rhPct)) : null;
  const vpdScore = vpdKpa !== null ? Math.max(0, Math.min(100, (1 - Math.min(vpdKpa, 2.5) / 2.5) * 100)) : null;
  if (rhScore !== null && vpdScore !== null) return Math.round(rhScore * 0.65 + vpdScore * 0.35);
  return Math.round(rhScore ?? vpdScore ?? 0);
}

function classifyDisturbance(
  pressure: number | null,
  wind: number | null,
  wave: number | null,
  sst: number | null,
): OceanGridObservation['disturbanceFlag'] {
  if ((pressure !== null && pressure <= 1000) || (wind !== null && wind >= 55) || (wave !== null && wave >= 4.0)) {
    return 'HIGH_ENERGY';
  }
  if (pressure !== null && pressure <= 1006) return 'LOW_PRESSURE';
  if ((sst !== null && sst >= 28.5 && wind !== null && wind >= 25) || (wave !== null && wave >= 2.8)) {
    return 'WATCH';
  }
  return 'NONE';
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 8000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'FloodGuardAI-MultiHazard/1.0' },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function getOceanOverview(forceRefresh = false): Promise<OceanOverviewPayload> {
  if (!forceRefresh && cachedOverview && cachedOverview.expiresAt > Date.now()) {
    return cachedOverview.payload;
  }

  const lats = OCEAN_MONITORING_POINTS.map((p) => p.lat.toFixed(2)).join(',');
  const lons = OCEAN_MONITORING_POINTS.map((p) => p.lon.toFixed(2)).join(',');

  const marineUrl =
    `https://marine-api.open-meteo.com/v1/marine?latitude=${lats}&longitude=${lons}` +
    `&current=wave_height,sea_surface_temperature,ocean_current_velocity,ocean_current_direction,sea_level_height_msl`;

  const atmosUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}` +
    `&current=pressure_msl,wind_speed_10m,wind_direction_10m,precipitation,relative_humidity_2m,vapour_pressure_deficit`;

  const nowDate = new Date();
  const fromDate = new Date(nowDate.getTime() - 90 * 86_400_000).toISOString().slice(0, 10);
  const toDate = new Date(nowDate.getTime() + 86_400_000).toISOString().slice(0, 10);
  const gdacsUrl =
    `https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=TC&alertlevel=Green;Orange;Red&fromDate=${fromDate}&toDate=${toDate}`;
  const nhcUrl = 'https://www.nhc.noaa.gov/CurrentStorms.json';

  if (ENV.DEMO_MODE) {
    return {
      fetchedAt: new Date().toISOString(),
      isStale: true,
      isOfflineDemo: true,
      cacheTtlMinutes: 10,
      oceanPoints: OCEAN_MONITORING_POINTS.map((pt) => ({
        ...pt,
        dataType: 'OBSERVED',
        timestamp: null,
        source: 'unavailable',
        seaSurfaceTempC: null,
        waveHeightM: null,
        oceanCurrentKmh: null,
        oceanCurrentDirDeg: null,
        seaLevelAnomalyM: null,
        pressureHpa: null,
        windSpeedKmh: null,
        windDirDeg: null,
        precipitationMm: null,
        humidityPct: null,
        moistureTransportProxy: null,
        disturbanceFlag: 'NONE',
      })),
      cyclones: [],
      activeCycloneCount: 0,
      recentCycloneCount: 0,
      disturbanceCount: 0,
      sourceHealth: {
        openMeteoMarine: 'error',
        openMeteoAtmos: 'error',
        noaaNhc: 'error',
        gdacs: 'error',
      },
      dataSources: OCEAN_DATA_SOURCES,
      disclaimerEn: 'DEMO_MODE is enabled. No fabricated storm tracks are generated.',
      disclaimerTa: 'DEMO_MODE இயக்கப்பட்டுள்ளது. போலி புயல் பாதைகள் உருவாக்கப்படவில்லை.',
    };
  }

  const [marineRaw, atmosRaw, nhcRaw, gdacsRaw] = await Promise.all([
    fetchJsonWithTimeout<unknown>(marineUrl, 9000),
    fetchJsonWithTimeout<unknown>(atmosUrl, 9000),
    fetchJsonWithTimeout<{ activeStorms?: Array<Record<string, unknown>> }>(nhcUrl, 7000),
    fetchJsonWithTimeout<{ features?: Array<Record<string, unknown>> }>(gdacsUrl, 9000),
  ]);

  const marineArr = Array.isArray(marineRaw) ? marineRaw : marineRaw ? [marineRaw] : [];
  const atmosArr = Array.isArray(atmosRaw) ? atmosRaw : atmosRaw ? [atmosRaw] : [];

  const oceanPoints: OceanGridObservation[] = OCEAN_MONITORING_POINTS.map((pt, idx) => {
    const mCur = ((marineArr[idx] as { current?: Record<string, unknown> } | undefined)?.current) || {};
    const aCur = ((atmosArr[idx] as { current?: Record<string, unknown> } | undefined)?.current) || {};
    const sst = toNum(mCur.sea_surface_temperature);
    const wave = toNum(mCur.wave_height);
    const curVel = toNum(mCur.ocean_current_velocity);
    const curDir = toNum(mCur.ocean_current_direction);
    const sla = toNum(mCur.sea_level_height_msl);
    const pressure = toNum(aCur.pressure_msl);
    const wind = toNum(aCur.wind_speed_10m);
    const windDir = toNum(aCur.wind_direction_10m);
    const precip = toNum(aCur.precipitation);
    const rh = toNum(aCur.relative_humidity_2m);
    const vpd = toNum(aCur.vapour_pressure_deficit);
    const ts =
      typeof aCur.time === 'string'
        ? aCur.time
        : typeof mCur.time === 'string'
          ? mCur.time
          : null;

    const hasAny =
      sst !== null || wave !== null || pressure !== null || wind !== null || precip !== null;

    return {
      ...pt,
      dataType: 'OBSERVED',
      timestamp: ts,
      source: hasAny ? 'open-meteo-marine+weather' : 'unavailable',
      seaSurfaceTempC: sst !== null ? Number(sst.toFixed(1)) : null,
      waveHeightM: wave !== null ? Number(wave.toFixed(2)) : null,
      oceanCurrentKmh: curVel !== null ? Number(curVel.toFixed(1)) : null,
      oceanCurrentDirDeg: curDir !== null ? Math.round(curDir) : null,
      seaLevelAnomalyM: sla !== null ? Number(sla.toFixed(2)) : null,
      pressureHpa: pressure !== null ? Number(pressure.toFixed(1)) : null,
      windSpeedKmh: wind !== null ? Number(wind.toFixed(1)) : null,
      windDirDeg: windDir !== null ? Math.round(windDir) : null,
      precipitationMm: precip !== null ? Number(precip.toFixed(1)) : null,
      humidityPct: rh !== null ? Math.round(rh) : null,
      moistureTransportProxy: computeMoistureProxy(rh, vpd),
      disturbanceFlag: classifyDisturbance(pressure, wind, wave, sst),
    };
  });

  // Strictly real official storm feeds — ZERO fabricated storm tracks!
  const cyclones: GlobalCycloneRecord[] = [];
  const activeCutoffMs = Date.now() - 4 * 86_400_000;

  if (nhcRaw && Array.isArray(nhcRaw.activeStorms)) {
    for (const st of nhcRaw.activeStorms) {
      const lat = toNum(st.latitudeNumeric);
      const lon = toNum(st.longitudeNumeric);
      if (lat === null || lon === null) continue;
      const name = String(st.name || st.id || 'Unnamed Disturbance');
      const windKt = toNum(st.intensity);
      const pressure = toNum(st.pressure);
      cyclones.push({
        id: `nhc-${String(st.id || name).toLowerCase().replace(/[^a-z0-9-]+/g, '-')}`,
        name,
        source: 'NOAA_NHC',
        isOfficialFeed: true,
        dataType: 'OFFICIAL_WARNING',
        basin: detectOceanBasin(lat, lon),
        alertLevel: windKt !== null && windKt >= 96 ? 'Red' : windKt !== null && windKt >= 64 ? 'Orange' : 'Green',
        status: 'ACTIVE',
        lat,
        lon,
        countryOrRegion: String(st.classification || 'Active Tropical System'),
        fromDate: String(st.lastUpdate || new Date().toISOString()),
        toDate: String(st.lastUpdate || new Date().toISOString()),
        description: `Official NOAA NHC advisory (${String(st.classification || 'TC')}).`,
        officialUrl: String(st.publicAdvisory || 'https://www.nhc.noaa.gov/'),
        geometryUrl: null,
        maxWindKmh: windKt !== null ? Math.round(windKt * 1.852) : null,
        pressureHpa: pressure,
        movementText:
          st.movementDir && st.movementSpeed
            ? `${String(st.movementDir)}° at ${String(st.movementSpeed)} kt`
            : null,
        uncertaintyNote: 'Official NOAA NHC cone of uncertainty defines potential track spread.',
      });
    }
  }

  if (gdacsRaw && Array.isArray(gdacsRaw.features)) {
    for (const feat of gdacsRaw.features.slice(0, 16)) {
      const props = (feat.properties || {}) as Record<string, unknown>;
      const geom = (feat.geometry || {}) as { coordinates?: number[] };
      const coords = Array.isArray(geom.coordinates) ? geom.coordinates : [];
      const lon = toNum(coords[0]);
      const lat = toNum(coords[1]);
      if (lat === null || lon === null) continue;
      const toDateStr = String(props.todate || props.fromdate || '');
      const toMs = Date.parse(toDateStr);
      const isActive = Number.isFinite(toMs) && toMs >= activeCutoffMs;
      const alertRaw = String(props.alertlevel || 'Unknown');
      const alertLevel: GlobalCycloneRecord['alertLevel'] =
        alertRaw === 'Red' || alertRaw === 'Orange' || alertRaw === 'Green' ? alertRaw : 'Unknown';
      const urlObj = (props.url || {}) as Record<string, unknown>;
      const geomUrl = typeof urlObj.geometry === 'string' && urlObj.geometry.startsWith('https://www.gdacs.org/')
        ? urlObj.geometry
        : null;
      const reportUrl = typeof urlObj.report === 'string' && urlObj.report.startsWith('https://www.gdacs.org/')
        ? urlObj.report
        : 'https://www.gdacs.org/';

      cyclones.push({
        id: `gdacs-${String(props.eventid || Math.random())}`,
        name: String(props.name || props.eventname || 'Tropical Cyclone'),
        source: 'GDACS',
        isOfficialFeed: true,
        dataType: isActive ? 'OFFICIAL_WARNING' : 'OBSERVED',
        basin: detectOceanBasin(lat, lon),
        alertLevel,
        status: isActive ? 'ACTIVE' : 'RECENT',
        lat,
        lon,
        countryOrRegion: String(props.country || 'Open Ocean'),
        fromDate: String(props.fromdate || ''),
        toDate: toDateStr,
        description: String(props.description || 'GDACS global tropical cyclone tracking entry.'),
        officialUrl: reportUrl,
        geometryUrl: geomUrl,
        maxWindKmh: null,
        pressureHpa: null,
        movementText: null,
        uncertaintyNote:
          'Forecast track polygons (when available from GDACS) reflect wind-threshold & uncertainty zones — never guaranteed exact landfall points.',
      });
    }
  }

  const payload: OceanOverviewPayload = {
    fetchedAt: new Date().toISOString(),
    isStale: false,
    isOfflineDemo: false,
    cacheTtlMinutes: 10,
    oceanPoints,
    cyclones,
    activeCycloneCount: cyclones.filter((c) => c.status === 'ACTIVE').length,
    recentCycloneCount: cyclones.filter((c) => c.status === 'RECENT').length,
    disturbanceCount: oceanPoints.filter((p) => p.disturbanceFlag !== 'NONE').length,
    sourceHealth: {
      openMeteoMarine: marineArr.length > 0 ? 'ok' : 'error',
      openMeteoAtmos: atmosArr.length > 0 ? 'ok' : 'error',
      noaaNhc: nhcRaw !== null ? 'ok' : 'error',
      gdacs: gdacsRaw !== null ? 'ok' : 'error',
    },
    dataSources: OCEAN_DATA_SOURCES,
    disclaimerEn:
      'Ocean Intelligence combines official public advisories (GDACS, NOAA NHC) with Open-Meteo marine/weather/flood data. Impact scores are experimental estimates and do not replace official IMD, INCOIS, or national warnings.',
    disclaimerTa:
      'கடல்சார் நுண்ணறிவு அமைப்பு அதிகாரப்பூர்வ GDACS / NOAA NHC அறிவிப்புகளையும் Open-Meteo தரவுகளையும் இணைக்கிறது. தாக்க மதிப்பீடுகள் சோதனை முடிவுகளே; அதிகாரப்பூர்வ IMD / INCOIS எச்சரிக்கைகளுக்கு மாற்றாகாது.',
  };

  cachedOverview = { expiresAt: Date.now() + OVERVIEW_CACHE_MS, payload };
  return payload;
}

export async function getStormDetailWithPolygons(
  stormId: string,
): Promise<GlobalCycloneRecord | null> {
  const overview = await getOceanOverview(false);
  const found = overview.cyclones.find((c) => c.id === stormId);
  if (!found) return null;

  if (!found.geometryUrl) {
    return { ...found, polygons: [] };
  }

  const cachedPoly = stormPolygonCache.get(found.id);
  if (cachedPoly && cachedPoly.expiresAt > Date.now()) {
    return { ...found, polygons: cachedPoly.polygons };
  }

  const geo = await fetchJsonWithTimeout<{ features?: Array<Record<string, unknown>> }>(
    found.geometryUrl,
    8000,
  );
  const polygons: CyclonePolygonFeature[] = [];
  if (geo && Array.isArray(geo.features)) {
    for (const f of geo.features.slice(0, 28)) {
      const geom = (f.geometry || {}) as { type?: string; coordinates?: unknown };
      const props = (f.properties || {}) as Record<string, unknown>;
      if (geom.type !== 'Polygon' || !Array.isArray(geom.coordinates)) continue;
      const outer = geom.coordinates[0];
      if (!Array.isArray(outer) || outer.length < 3) continue;
      const latLngs: Array<[number, number]> = [];
      for (const pair of outer) {
        if (Array.isArray(pair) && pair.length >= 2) {
          const pLon = toNum(pair[0]);
          const pLat = toNum(pair[1]);
          if (pLat !== null && pLon !== null) latLngs.push([pLat, pLon]);
        }
      }
      if (latLngs.length < 3) continue;
      const cls = String(props.Class || '');
      const color: CyclonePolygonFeature['color'] = cls.includes('Red')
        ? 'red'
        : cls.includes('Orange')
          ? 'orange'
          : cls.includes('Green')
            ? 'green'
            : 'blue';
      polygons.push({
        label: String(props.polygonlabel || cls || 'Forecast Cone'),
        alertClass: cls,
        color,
        coordinates: latLngs,
      });
    }
  }

  stormPolygonCache.set(found.id, { expiresAt: Date.now() + 20 * 60_000, polygons });
  return { ...found, polygons };
}
