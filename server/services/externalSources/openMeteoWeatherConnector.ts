import {
  buildUnavailableResult,
  fetchExternal,
  getCachedEntry,
  markCachedResult,
  setCachedEntry,
} from './httpCache.ts';
import type { SourceFetchResult } from './types.ts';

export interface OpenMeteoForecastData {
  latitude: number;
  longitude: number;
  elevationM: number | null;
  timezone: string;
  current: {
    time: string | null;
    temperatureC: number | null;
    humidityPct: number | null;
    precipitationMm: number | null;
    rainMm: number | null;
    windSpeedKmh: number | null;
    pressureHpa: number | null;
    weatherCode: number | null;
  };
  units: {
    temperature: string;
    humidity: string;
    precipitation: string;
    rain: string;
    windSpeed: string;
    pressure: string;
  };
  next24hRainMm: number | null;
  hourlyPreview: Array<{
    time: string;
    precipitationMm: number | null;
    temperatureC: number | null;
    windSpeedKmh: number | null;
  }>;
}

const CACHE_TTL_MS = 5 * 60_000;
const STALE_TTL_MS = 60 * 60_000;
const DOC_URL = 'https://open-meteo.com/en/docs';
const BASE_META = {
  id: 'open-meteo' as const,
  name: 'Open-Meteo Weather Forecast API',
  category: 'Weather Forecast' as const,
  requiresKey: false,
  cacheTtlSeconds: CACHE_TTL_MS / 1000,
  attribution: 'Weather data by Open-Meteo.com (DWD / NOAA / ECMWF blended open models)',
  licence: 'CC BY 4.0 (free non-commercial API, no key required)',
  documentationUrl: DOC_URL,
};

function toFinite(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export async function fetchOpenMeteoForecast(
  lat: number,
  lon: number,
  forceRefresh = false,
): Promise<SourceFetchResult<OpenMeteoForecastData>> {
  const key = `open-meteo:${lat.toFixed(2)}:${lon.toFixed(2)}`;
  const cached = getCachedEntry<OpenMeteoForecastData>(key);
  if (!forceRefresh && cached?.isFresh) {
    return markCachedResult(cached.entry.payload);
  }

  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    current:
      'temperature_2m,relative_humidity_2m,precipitation,rain,weather_code,wind_speed_10m,pressure_msl',
    hourly: 'temperature_2m,precipitation,wind_speed_10m',
    forecast_days: '2',
    timezone: 'GMT',
  });
  const endpointUrl = `https://api.open-meteo.com/v1/forecast?${params.toString()}`;

  try {
    const { response, latencyMs } = await fetchExternal(endpointUrl, {
      timeoutMs: 10_000,
      accept: 'application/json',
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} from Open-Meteo forecast endpoint`);
    }
    const raw = (await response.json()) as {
      latitude?: number;
      longitude?: number;
      elevation?: number;
      timezone?: string;
      current?: Record<string, unknown>;
      current_units?: Record<string, string>;
      hourly?: {
        time?: string[];
        precipitation?: Array<number | null>;
        temperature_2m?: Array<number | null>;
        wind_speed_10m?: Array<number | null>;
      };
    };

    if (!raw.current || typeof raw.current !== 'object') {
      throw new Error('Malformed Open-Meteo response: missing current block');
    }

    const cu = raw.current_units ?? {};
    const cur = raw.current;
    const currentTime = typeof cur.time === 'string' ? cur.time : null;
    const hourlyTimes = raw.hourly?.time ?? [];
    const hourlyPrecip = raw.hourly?.precipitation ?? [];
    const hourlyTemp = raw.hourly?.temperature_2m ?? [];
    const hourlyWind = raw.hourly?.wind_speed_10m ?? [];

    const nowIdx = currentTime
      ? Math.max(0, hourlyTimes.findIndex((t) => t.startsWith(currentTime.slice(0, 13))))
      : 0;

    let rainSum = 0;
    let rainCount = 0;
    for (let i = nowIdx; i < Math.min(hourlyPrecip.length, nowIdx + 24); i++) {
      const p = toFinite(hourlyPrecip[i]);
      if (p !== null) {
        rainSum += p;
        rainCount++;
      }
    }

    const data: OpenMeteoForecastData = {
      latitude: toFinite(raw.latitude) ?? lat,
      longitude: toFinite(raw.longitude) ?? lon,
      elevationM: toFinite(raw.elevation),
      timezone: raw.timezone || 'GMT',
      current: {
        time: currentTime,
        temperatureC: toFinite(cur.temperature_2m),
        humidityPct: toFinite(cur.relative_humidity_2m),
        precipitationMm: toFinite(cur.precipitation),
        rainMm: toFinite(cur.rain),
        windSpeedKmh: toFinite(cur.wind_speed_10m),
        pressureHpa: toFinite(cur.pressure_msl),
        weatherCode: toFinite(cur.weather_code),
      },
      units: {
        temperature: cu.temperature_2m || '°C',
        humidity: cu.relative_humidity_2m || '%',
        precipitation: cu.precipitation || 'mm',
        rain: cu.rain || 'mm',
        windSpeed: cu.wind_speed_10m || 'km/h',
        pressure: cu.pressure_msl || 'hPa',
      },
      next24hRainMm: rainCount > 0 ? Number(rainSum.toFixed(2)) : null,
      hourlyPreview: hourlyTimes.slice(nowIdx, nowIdx + 12).map((time, idx) => ({
        time,
        precipitationMm: toFinite(hourlyPrecip[nowIdx + idx]),
        temperatureC: toFinite(hourlyTemp[nowIdx + idx]),
        windSpeedKmh: toFinite(hourlyWind[nowIdx + idx]),
      })),
    };

    const fetchedAt = new Date().toISOString();
    const result: SourceFetchResult<OpenMeteoForecastData> = {
      ...BASE_META,
      status: 'Connected',
      endpointUrl,
      paidApiUsed: false,
      fetchedAt,
      cachedAt: null,
      dataTimestamp: currentTime ? `${currentTime}Z` : fetchedAt,
      latencyMs,
      error: null,
      unavailableReason: null,
      metrics: [
        {
          label: 'Temperature',
          value: data.current.temperatureC,
          unit: data.units.temperature,
          timestamp: data.current.time,
        },
        {
          label: 'Precipitation',
          value: data.current.precipitationMm,
          unit: data.units.precipitation,
          timestamp: data.current.time,
        },
        {
          label: 'Next 24h Rain',
          value: data.next24hRainMm,
          unit: 'mm',
          timestamp: data.current.time,
        },
        {
          label: 'Wind Speed',
          value: data.current.windSpeedKmh,
          unit: data.units.windSpeed,
          timestamp: data.current.time,
        },
        {
          label: 'Pressure MSL',
          value: data.current.pressureHpa,
          unit: data.units.pressure,
          timestamp: data.current.time,
        },
        {
          label: 'Elevation',
          value: data.elevationM,
          unit: 'm',
          timestamp: data.current.time,
        },
      ],
      data,
    };

    setCachedEntry(key, result, CACHE_TTL_MS, STALE_TTL_MS);
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach Open-Meteo API.';
    if (cached) {
      return markCachedResult(cached.entry.payload, `Live refresh failed (${message}). Serving cached real response.`);
    }
    return buildUnavailableResult<OpenMeteoForecastData>({
      ...BASE_META,
      endpointUrl,
      error: message,
      unavailableReason: 'No live response and no cached data available. No synthetic values substituted.',
    });
  }
}
