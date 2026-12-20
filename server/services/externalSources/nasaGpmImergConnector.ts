import {
  buildUnavailableResult,
  fetchExternal,
  getCachedEntry,
  markCachedResult,
  setCachedEntry,
} from './httpCache.ts';
import type { SourceFetchResult } from './types.ts';

export interface NasaImergDailyPoint {
  date: string; // YYYY-MM-DD
  precipitationMmPerDay: number | null;
  temperatureC: number | null;
  isFillValue: boolean;
}

export interface NasaGpmImergData {
  latitude: number;
  longitude: number;
  elevationM: number | null;
  precipitationUnit: string;
  temperatureUnit: string;
  latestValidDate: string | null;
  latestPrecipitationMmDay: number | null;
  sevenDayTotalMm: number | null;
  gibsWmtsAvailable: boolean;
  gibsTileTemplate: string;
  rawArchiveStatus: 'Connected' | 'Not Configured';
  dailySeries: NasaImergDailyPoint[];
}

const CACHE_TTL_MS = 30 * 60_000;
const STALE_TTL_MS = 12 * 60 * 60_000;
const GIBS_TILE_TEMPLATE =
  'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/IMERG_Precipitation_Rate/default/{date}/GoogleMapsCompatible_Level6/{z}/{y}/{x}.png';
const GIBS_PROBE_URL =
  'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/IMERG_Precipitation_Rate/default/GoogleMapsCompatible_Level6/2/1/2.png';

const BASE_META = {
  id: 'nasa-gpm-imerg' as const,
  name: 'NASA GPM IMERG (POWER & GIBS)',
  category: 'Satellite Precipitation' as const,
  requiresKey: false,
  cacheTtlSeconds: CACHE_TTL_MS / 1000,
  attribution: 'NASA POWER (GPM IMERG satellite-merged precipitation) & NASA GIBS WMTS',
  licence: 'NASA Open Data Policy (public domain; Earthdata registration only for raw HDF5/NetCDF)',
  documentationUrl: 'https://gpm.nasa.gov/data/imerg',
};

function formatYyyymmdd(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

function toIsoDate(yyyymmdd: string): string {
  if (yyyymmdd.length !== 8) return yyyymmdd;
  return `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`;
}

function cleanPowerValue(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  // NASA POWER uses -999 (or <= -900) for missing/pending satellite days
  if (v <= -900) return null;
  return v;
}

export async function fetchNasaGpmImerg(
  lat: number,
  lon: number,
  forceRefresh = false,
): Promise<SourceFetchResult<NasaGpmImergData>> {
  const key = `nasa-gpm-imerg:${lat.toFixed(1)}:${lon.toFixed(1)}`;
  const cached = getCachedEntry<NasaGpmImergData>(key);
  if (!forceRefresh && cached?.isFresh) {
    return markCachedResult(cached.entry.payload);
  }

  const end = new Date();
  const start = new Date(end.getTime() - 10 * 86_400_000);
  const params = new URLSearchParams({
    parameters: 'PRECTOTCORR,T2M',
    community: 'RE',
    longitude: lon.toFixed(4),
    latitude: lat.toFixed(4),
    start: formatYyyymmdd(start),
    end: formatYyyymmdd(end),
    format: 'JSON',
  });
  const endpointUrl = `https://power.larc.nasa.gov/api/temporal/daily/point?${params.toString()}`;
  const hasEarthdataToken = Boolean((process.env.NASA_EARTHDATA_TOKEN || '').trim());

  try {
    const [powerRes, gibsRes] = await Promise.all([
      fetchExternal(endpointUrl, { timeoutMs: 12_000, accept: 'application/json' }),
      fetchExternal(GIBS_PROBE_URL, { method: 'HEAD', timeoutMs: 8_000 }).catch(() => null),
    ]);

    if (!powerRes.response.ok) {
      throw new Error(`HTTP ${powerRes.response.status} from NASA POWER GPM/IMERG API`);
    }

    const raw = (await powerRes.response.json()) as {
      geometry?: { coordinates?: number[] };
      parameters?: {
        PRECTOTCORR?: { units?: string };
        T2M?: { units?: string };
      };
      properties?: {
        parameter?: {
          PRECTOTCORR?: Record<string, number>;
          T2M?: Record<string, number>;
        };
      };
    };

    const precipMap = raw.properties?.parameter?.PRECTOTCORR ?? {};
    const tempMap = raw.properties?.parameter?.T2M ?? {};
    const allDates = Object.keys(precipMap).sort();

    if (allDates.length === 0) {
      throw new Error('NASA POWER returned no daily precipitation keys');
    }

    const dailySeries: NasaImergDailyPoint[] = allDates.map((d) => {
      const p = cleanPowerValue(precipMap[d]);
      const t = cleanPowerValue(tempMap[d]);
      return {
        date: toIsoDate(d),
        precipitationMmPerDay: p,
        temperatureC: t,
        isFillValue: p === null,
      };
    });

    const validSeries = dailySeries.filter((pt) => pt.precipitationMmPerDay !== null);
    const latestValid = validSeries[validSeries.length - 1] ?? null;
    const recentSeven = validSeries.slice(-7);
    const sevenDayTotalMm =
      recentSeven.length > 0
        ? Number(
            recentSeven
              .reduce((sum, pt) => sum + (pt.precipitationMmPerDay ?? 0), 0)
              .toFixed(2),
          )
        : null;

    const precipUnit = raw.parameters?.PRECTOTCORR?.units || 'mm/day';
    const tempUnit = raw.parameters?.T2M?.units || '°C';
    const coords = raw.geometry?.coordinates ?? [];
    const elev = typeof coords[2] === 'number' && Number.isFinite(coords[2]) ? Math.round(coords[2]) : null;
    const gibsWmtsAvailable = Boolean(gibsRes && gibsRes.response.ok);

    const fetchedAt = new Date().toISOString();
    const data: NasaGpmImergData = {
      latitude: typeof coords[1] === 'number' ? coords[1] : lat,
      longitude: typeof coords[0] === 'number' ? coords[0] : lon,
      elevationM: elev,
      precipitationUnit: precipUnit,
      temperatureUnit: tempUnit,
      latestValidDate: latestValid?.date ?? null,
      latestPrecipitationMmDay: latestValid?.precipitationMmPerDay ?? null,
      sevenDayTotalMm,
      gibsWmtsAvailable,
      gibsTileTemplate: GIBS_TILE_TEMPLATE,
      rawArchiveStatus: hasEarthdataToken ? 'Connected' : 'Not Configured',
      dailySeries,
    };

    const result: SourceFetchResult<NasaGpmImergData> = {
      ...BASE_META,
      status: 'Connected',
      endpointUrl,
      optionalCredentialsNote: hasEarthdataToken
        ? 'NASA_EARTHDATA_TOKEN detected for optional raw granule access.'
        : 'Keyless NASA POWER & GIBS tiles are live. Raw half-hourly HDF5 granules require optional free NASA_EARTHDATA_TOKEN.',
      paidApiUsed: false,
      fetchedAt,
      cachedAt: null,
      dataTimestamp: latestValid ? `${latestValid.date}T00:00:00Z` : fetchedAt,
      latencyMs: powerRes.latencyMs,
      error: null,
      unavailableReason:
        validSeries.length === 0
          ? 'Latest satellite days are still pending publication (fill value -999 filtered out).'
          : null,
      metrics: [
        {
          label: 'Latest Valid Daily Precip',
          value: latestValid?.precipitationMmPerDay ?? null,
          unit: precipUnit,
          timestamp: latestValid?.date ?? null,
        },
        {
          label: '7-Day Valid Total',
          value: sevenDayTotalMm,
          unit: 'mm',
          timestamp: latestValid?.date ?? null,
          note: `${recentSeven.length} valid day(s)`,
        },
        {
          label: 'GIBS IMERG Tile Layer',
          value: gibsWmtsAvailable ? 'Online' : 'Unavailable',
          unit: 'WMTS',
          timestamp: fetchedAt,
        },
        {
          label: '2m Air Temp',
          value: latestValid?.temperatureC ?? null,
          unit: tempUnit,
          timestamp: latestValid?.date ?? null,
        },
      ],
      data,
    };

    setCachedEntry(key, result, CACHE_TTL_MS, STALE_TTL_MS);
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach NASA GPM/POWER API.';
    if (cached) {
      return markCachedResult(cached.entry.payload, `Live refresh failed (${message}). Serving cached NASA response.`);
    }
    return buildUnavailableResult<NasaGpmImergData>({
      ...BASE_META,
      endpointUrl,
      error: message,
      unavailableReason: 'NASA GPM/POWER endpoint unreachable and no cache exists.',
    });
  }
}
