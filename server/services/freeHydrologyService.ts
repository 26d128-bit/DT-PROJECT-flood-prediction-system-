import { ENV } from '../config.ts';

export interface HydrologyDailyPoint {
  date: string;
  riverDischargeM3s: number | null;
  riverDischargeMeanM3s: number | null;
  riverDischargeMaxM3s: number | null;
}

export interface FreeHydrologyPayload {
  source: 'open-meteo-glofas' | 'demo';
  isSimulated: boolean;
  sourceNotice: string;
  lat: number;
  lon: number;
  elevationM: number | null;
  fetchedAt: string;
  rainfallMmH: number | null;
  precipitationMmH: number | null;
  soilMoisture0to7M3: number | null;
  soilMoisture7to28M3: number | null;
  soilMoisturePct: number | null; // Approximate saturation % from volumetric water content
  riverDischargeM3s: number | null;
  riverDischargePrevM3s: number | null;
  riverDischargeMax4dM3s: number | null;
  riverLevelProxyM: number | null; // Normalized proxy (null when discharge missing)
  riverRiseRateMPerH: number | null; // Proxy rate based on 24h discharge delta
  temperatureC: number | null;
  humidityPct: number | null;
  windSpeedKmh: number | null;
  dailyDischarge: HydrologyDailyPoint[];
}

interface CacheEntry {
  expiresAt: number;
  data: FreeHydrologyPayload;
}

const CACHE_TTL_MS = 10 * 60 * 1000;
const hydrologyCache = new Map<string, CacheEntry>();

function toNum(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  return v;
}

function volumetricToPct(m3m3: number | null): number | null {
  if (m3m3 === null) return null;
  // Open-Meteo volumetric soil water content typically ranges 0.0 - 0.50 m³/m³
  return Math.max(0, Math.min(100, Math.round((m3m3 / 0.45) * 100)));
}

function dischargeToLevelProxyM(discharge: number | null): number | null {
  if (discharge === null) return null;
  if (discharge <= 0) return 0.1;
  // Log-scaled relative depth proxy (0.2m for tiny streams up to ~5m for large rivers)
  const proxy = 0.35 + Math.log10(1 + discharge) * 1.15;
  return Number(Math.max(0.1, Math.min(10, proxy)).toFixed(2));
}

function buildDemoHydrology(lat: number, lon: number, reason: string): FreeHydrologyPayload {
  const today = new Date();
  const daily: HydrologyDailyPoint[] = [];
  for (let i = -3; i <= 3; i++) {
    const d = new Date(today.getTime() + i * 86_400_000);
    daily.push({
      date: d.toISOString().slice(0, 10),
      riverDischargeM3s: null,
      riverDischargeMeanM3s: null,
      riverDischargeMaxM3s: null,
    });
  }
  return {
    source: 'demo',
    isSimulated: true,
    sourceNotice: `Free Open-Meteo Flood/Soil API unreachable (${reason}). Missing values are kept null — never treated as zero.`,
    lat,
    lon,
    elevationM: null,
    fetchedAt: new Date().toISOString(),
    rainfallMmH: null,
    precipitationMmH: null,
    soilMoisture0to7M3: null,
    soilMoisture7to28M3: null,
    soilMoisturePct: null,
    riverDischargeM3s: null,
    riverDischargePrevM3s: null,
    riverDischargeMax4dM3s: null,
    riverLevelProxyM: null,
    riverRiseRateMPerH: null,
    temperatureC: null,
    humidityPct: null,
    windSpeedKmh: null,
    dailyDischarge: daily,
  };
}

export async function getFreeHydrologyData(
  lat: number,
  lon: number,
): Promise<FreeHydrologyPayload> {
  const key = `${lat.toFixed(2)}:${lon.toFixed(2)}`;
  const cached = hydrologyCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  if (ENV.DEMO_MODE) {
    return buildDemoHydrology(lat, lon, 'DEMO_MODE enabled');
  }

  const floodUrl =
    `https://flood-api.open-meteo.com/v1/flood` +
    `?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    `&daily=river_discharge,river_discharge_mean,river_discharge_max` +
    `&past_days=3&forecast_days=4`;

  const soilUrl =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    `&current=rain,precipitation,temperature_2m,relative_humidity_2m,wind_speed_10m` +
    `&hourly=soil_moisture_0_to_7cm,soil_moisture_7_to_28cm,rain` +
    `&past_days=1&forecast_days=1&timezone=auto`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7500);
    const [floodRes, soilRes] = await Promise.allSettled([
      fetch(floodUrl, { signal: controller.signal }),
      fetch(soilUrl, { signal: controller.signal }),
    ]);
    clearTimeout(timer);

    const floodJson =
      floodRes.status === 'fulfilled' && floodRes.value.ok
        ? ((await floodRes.value.json()) as {
            elevation?: number;
            daily?: {
              time?: string[];
              river_discharge?: Array<number | null>;
              river_discharge_mean?: Array<number | null>;
              river_discharge_max?: Array<number | null>;
            };
          })
        : null;

    const soilJson =
      soilRes.status === 'fulfilled' && soilRes.value.ok
        ? ((await soilRes.value.json()) as {
            elevation?: number;
            current?: {
              rain?: number;
              precipitation?: number;
              temperature_2m?: number;
              relative_humidity_2m?: number;
              wind_speed_10m?: number;
            };
            hourly?: {
              time?: string[];
              soil_moisture_0_to_7cm?: Array<number | null>;
              soil_moisture_7_to_28cm?: Array<number | null>;
            };
          })
        : null;

    if (!floodJson && !soilJson) {
      return buildDemoHydrology(lat, lon, 'upstream timeout');
    }

    const times = floodJson?.daily?.time ?? [];
    const disArr = floodJson?.daily?.river_discharge ?? [];
    const meanArr = floodJson?.daily?.river_discharge_mean ?? [];
    const maxArr = floodJson?.daily?.river_discharge_max ?? [];
    const dailyDischarge: HydrologyDailyPoint[] = times.map((date, idx) => ({
      date,
      riverDischargeM3s: toNum(disArr[idx]),
      riverDischargeMeanM3s: toNum(meanArr[idx]),
      riverDischargeMaxM3s: toNum(maxArr[idx]),
    }));

    const todayStr = new Date().toISOString().slice(0, 10);
    let todayIdx = times.findIndex((t) => t === todayStr);
    if (todayIdx < 0) todayIdx = Math.min(3, Math.max(0, times.length - 1));

    const riverDischargeM3s = toNum(disArr[todayIdx]);
    const riverDischargePrevM3s = todayIdx > 0 ? toNum(disArr[todayIdx - 1]) : null;
    const forecastSlice = disArr.slice(todayIdx).map(toNum).filter((v): v is number => v !== null);
    const maxSlice = maxArr.slice(todayIdx).map(toNum).filter((v): v is number => v !== null);
    const riverDischargeMax4dM3s = maxSlice.length
      ? Math.max(...maxSlice)
      : forecastSlice.length
        ? Math.max(...forecastSlice)
        : null;

    const riverLevelProxyM = dischargeToLevelProxyM(riverDischargeM3s);
    const prevProxyM = dischargeToLevelProxyM(riverDischargePrevM3s);
    const riverRiseRateMPerH =
      riverLevelProxyM !== null && prevProxyM !== null
        ? Number(((riverLevelProxyM - prevProxyM) / 24).toFixed(3))
        : null;

    const s0Arr = soilJson?.hourly?.soil_moisture_0_to_7cm ?? [];
    const s7Arr = soilJson?.hourly?.soil_moisture_7_to_28cm ?? [];
    const validS0 = s0Arr.map(toNum).filter((v): v is number => v !== null);
    const validS7 = s7Arr.map(toNum).filter((v): v is number => v !== null);
    const soilMoisture0to7M3 = validS0.length ? validS0[validS0.length - 1] : null;
    const soilMoisture7to28M3 = validS7.length ? validS7[validS7.length - 1] : null;

    const combinedSoilM3 =
      soilMoisture0to7M3 !== null && soilMoisture7to28M3 !== null
        ? soilMoisture0to7M3 * 0.6 + soilMoisture7to28M3 * 0.4
        : soilMoisture0to7M3 ?? soilMoisture7to28M3;

    const payload: FreeHydrologyPayload = {
      source: 'open-meteo-glofas',
      isSimulated: false,
      sourceNotice:
        'Live free data from Open-Meteo Flood API (GloFAS river discharge) & Open-Meteo Weather API (soil moisture & rainfall). No API key or paid gateway required.',
      lat,
      lon,
      elevationM: toNum(soilJson?.elevation ?? floodJson?.elevation),
      fetchedAt: new Date().toISOString(),
      rainfallMmH: toNum(soilJson?.current?.rain),
      precipitationMmH: toNum(soilJson?.current?.precipitation),
      soilMoisture0to7M3: soilMoisture0to7M3 !== null ? Number(soilMoisture0to7M3.toFixed(3)) : null,
      soilMoisture7to28M3:
        soilMoisture7to28M3 !== null ? Number(soilMoisture7to28M3.toFixed(3)) : null,
      soilMoisturePct: volumetricToPct(combinedSoilM3),
      riverDischargeM3s: riverDischargeM3s !== null ? Number(riverDischargeM3s.toFixed(2)) : null,
      riverDischargePrevM3s:
        riverDischargePrevM3s !== null ? Number(riverDischargePrevM3s.toFixed(2)) : null,
      riverDischargeMax4dM3s:
        riverDischargeMax4dM3s !== null ? Number(riverDischargeMax4dM3s.toFixed(2)) : null,
      riverLevelProxyM,
      riverRiseRateMPerH,
      temperatureC: toNum(soilJson?.current?.temperature_2m),
      humidityPct: toNum(soilJson?.current?.relative_humidity_2m),
      windSpeedKmh: toNum(soilJson?.current?.wind_speed_10m),
      dailyDischarge,
    };

    hydrologyCache.set(key, { expiresAt: Date.now() + CACHE_TTL_MS, data: payload });
    if (hydrologyCache.size > 200) {
      const oldest = hydrologyCache.keys().next().value;
      if (oldest) hydrologyCache.delete(oldest);
    }
    return payload;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'network error';
    return buildDemoHydrology(lat, lon, msg);
  }
}
