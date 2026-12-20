import {
  buildUnavailableResult,
  fetchExternal,
  getCachedEntry,
  markCachedResult,
  setCachedEntry,
} from './httpCache.ts';
import type { SourceFetchResult } from './types.ts';

export interface EcmwfHourlyPoint {
  time: string;
  temperatureC: number | null;
  precipitationMm: number | null;
  pressureHpa: number | null;
  windSpeedKmh: number | null;
}

export interface EcmwfForecastData {
  model: string;
  latitude: number;
  longitude: number;
  elevationM: number | null;
  units: {
    temperature: string;
    precipitation: string;
    pressure: string;
    windSpeed: string;
  };
  next24hRainMm: number | null;
  next72hRainMm: number | null;
  minPressure72hHpa: number | null;
  maxWind72hKmh: number | null;
  hourlyPreview: EcmwfHourlyPoint[];
}

const CACHE_TTL_MS = 30 * 60_000;
const STALE_TTL_MS = 6 * 60 * 60_000;
const BASE_META = {
  id: 'ecmwf' as const,
  name: 'ECMWF IFS 0.25° Open Data',
  category: 'Global NWP Forecast' as const,
  requiresKey: false,
  cacheTtlSeconds: CACHE_TTL_MS / 1000,
  attribution: 'ECMWF Open Data (IFS 0.25° model) accessed via Open-Meteo open JSON API',
  licence: 'CC BY 4.0 (ECMWF WMO Core Open Data — zero API key required)',
  documentationUrl: 'https://www.ecmwf.int/en/forecasts/datasets/open-data',
};

function toNum(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export async function fetchEcmwfForecast(
  lat: number,
  lon: number,
  forceRefresh = false,
): Promise<SourceFetchResult<EcmwfForecastData>> {
  const key = `ecmwf:${lat.toFixed(2)}:${lon.toFixed(2)}`;
  const cached = getCachedEntry<EcmwfForecastData>(key);
  if (!forceRefresh && cached?.isFresh) {
    return markCachedResult(cached.entry.payload);
  }

  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    hourly: 'temperature_2m,precipitation,pressure_msl,wind_speed_10m',
    forecast_days: '3',
    timezone: 'GMT',
  });
  const endpointUrl = `https://api.open-meteo.com/v1/ecmwf?${params.toString()}`;

  try {
    const { response, latencyMs } = await fetchExternal(endpointUrl, {
      timeoutMs: 10_000,
      accept: 'application/json',
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} from ECMWF Open Data API`);
    }

    const raw = (await response.json()) as {
      latitude?: number;
      longitude?: number;
      elevation?: number;
      hourly_units?: Record<string, string>;
      hourly?: {
        time?: string[];
        temperature_2m?: Array<number | null>;
        precipitation?: Array<number | null>;
        pressure_msl?: Array<number | null>;
        wind_speed_10m?: Array<number | null>;
      };
    };

    const times = raw.hourly?.time ?? [];
    if (times.length === 0) {
      throw new Error('ECMWF response returned empty hourly series');
    }

    const precip = raw.hourly?.precipitation ?? [];
    const temp = raw.hourly?.temperature_2m ?? [];
    const pres = raw.hourly?.pressure_msl ?? [];
    const wind = raw.hourly?.wind_speed_10m ?? [];
    const hu = raw.hourly_units ?? {};

    const sumSlice = (count: number): number | null => {
      let sum = 0;
      let valid = 0;
      for (let i = 0; i < Math.min(precip.length, count); i++) {
        const v = toNum(precip[i]);
        if (v !== null) {
          sum += v;
          valid++;
        }
      }
      return valid > 0 ? Number(sum.toFixed(2)) : null;
    };

    let minPres: number | null = null;
    let maxWind: number | null = null;
    for (let i = 0; i < Math.min(times.length, 72); i++) {
      const p = toNum(pres[i]);
      if (p !== null && (minPres === null || p < minPres)) minPres = p;
      const w = toNum(wind[i]);
      if (w !== null && (maxWind === null || w > maxWind)) maxWind = w;
    }

    const data: EcmwfForecastData = {
      model: 'ECMWF IFS 0.25°',
      latitude: toNum(raw.latitude) ?? lat,
      longitude: toNum(raw.longitude) ?? lon,
      elevationM: toNum(raw.elevation),
      units: {
        temperature: hu.temperature_2m || '°C',
        precipitation: hu.precipitation || 'mm',
        pressure: hu.pressure_msl || 'hPa',
        windSpeed: hu.wind_speed_10m || 'km/h',
      },
      next24hRainMm: sumSlice(24),
      next72hRainMm: sumSlice(72),
      minPressure72hHpa: minPres,
      maxWind72hKmh: maxWind,
      hourlyPreview: times.slice(0, 12).map((time, idx) => ({
        time,
        temperatureC: toNum(temp[idx]),
        precipitationMm: toNum(precip[idx]),
        pressureHpa: toNum(pres[idx]),
        windSpeedKmh: toNum(wind[idx]),
      })),
    };

    const fetchedAt = new Date().toISOString();
    const firstTs = times[0] ? `${times[0]}Z` : fetchedAt;
    const result: SourceFetchResult<EcmwfForecastData> = {
      ...BASE_META,
      status: 'Connected',
      endpointUrl,
      paidApiUsed: false,
      fetchedAt,
      cachedAt: null,
      dataTimestamp: firstTs,
      latencyMs,
      error: null,
      unavailableReason: null,
      metrics: [
        {
          label: '24h Forecast Rain',
          value: data.next24hRainMm,
          unit: data.units.precipitation,
          timestamp: times[0] ?? null,
        },
        {
          label: '72h Forecast Rain',
          value: data.next72hRainMm,
          unit: data.units.precipitation,
          timestamp: times[0] ?? null,
        },
        {
          label: 'Min Pressure (72h)',
          value: data.minPressure72hHpa,
          unit: data.units.pressure,
          timestamp: times[0] ?? null,
        },
        {
          label: 'Max Wind (72h)',
          value: data.maxWind72hKmh,
          unit: data.units.windSpeed,
          timestamp: times[0] ?? null,
        },
      ],
      data,
    };

    setCachedEntry(key, result, CACHE_TTL_MS, STALE_TTL_MS);
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach ECMWF Open Data endpoint.';
    if (cached) {
      return markCachedResult(cached.entry.payload, `Live refresh failed (${message}). Serving cached ECMWF forecast.`);
    }
    return buildUnavailableResult<EcmwfForecastData>({
      ...BASE_META,
      endpointUrl,
      error: message,
      unavailableReason: 'ECMWF Open Data endpoint unreachable and no cached forecast exists.',
    });
  }
}
