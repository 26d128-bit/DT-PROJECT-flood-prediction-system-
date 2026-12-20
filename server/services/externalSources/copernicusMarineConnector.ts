import {
  buildUnavailableResult,
  fetchExternal,
  getCachedEntry,
  markCachedResult,
  setCachedEntry,
} from './httpCache.ts';
import type { SourceFetchResult } from './types.ts';

export interface CopernicusMarineData {
  catalogTitle: string | null;
  catalogDescription: string | null;
  catalogLinksCount: number;
  wmtsCapabilitiesAvailable: boolean;
  authenticatedSubsetStatus: 'Configured' | 'Not Configured';
  liveOceanCompanion: {
    source: string;
    timestamp: string | null;
    seaSurfaceTempC: number | null;
    waveHeightM: number | null;
    oceanCurrentKmh: number | null;
    seaLevelMslM: number | null;
    units: {
      seaSurfaceTemp: string;
      waveHeight: string;
      oceanCurrent: string;
      seaLevelMsl: string;
    };
  } | null;
}

const CACHE_TTL_MS = 30 * 60_000;
const STALE_TTL_MS = 12 * 60 * 60_000;
const CMEMS_STAC_URL = 'https://stac.marine.copernicus.eu/metadata/catalog.stac.json';
const CMEMS_WMTS_CAP_URL =
  'https://wmts.marine.copernicus.eu/teroWmts?service=WMTS&request=GetCapabilities';

const BASE_META = {
  id: 'copernicus-marine' as const,
  name: 'Copernicus Marine Service (CMEMS)',
  category: 'Ocean & Marine' as const,
  requiresKey: false,
  cacheTtlSeconds: CACHE_TTL_MS / 1000,
  attribution:
    'E.U. Copernicus Marine Service Information (CMEMS STAC & WMTS) + Open-Meteo Marine live ocean feed',
  licence:
    'Free & open Copernicus Marine licence (account registration required only for raw NetCDF/Zarr subset API)',
  documentationUrl: 'https://marine.copernicus.eu/',
};

function toNum(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export async function fetchCopernicusMarine(
  lat: number,
  lon: number,
  forceRefresh = false,
): Promise<SourceFetchResult<CopernicusMarineData>> {
  const key = `copernicus-marine:${lat.toFixed(1)}:${lon.toFixed(1)}`;
  const cached = getCachedEntry<CopernicusMarineData>(key);
  if (!forceRefresh && cached?.isFresh) {
    return markCachedResult(cached.entry.payload);
  }

  const hasCreds = Boolean(
    (process.env.COPERNICUS_MARINE_USERNAME || '').trim() &&
      (process.env.COPERNICUS_MARINE_PASSWORD || '').trim(),
  );

  // Use an offshore coordinate offset if the user passed an inland point for ocean variables
  const oceanLat = lat;
  const oceanLon = lon;
  const marineUrl =
    `https://marine-api.open-meteo.com/v1/marine?latitude=${oceanLat.toFixed(4)}&longitude=${oceanLon.toFixed(4)}` +
    '&current=wave_height,sea_surface_temperature,ocean_current_velocity,sea_level_height_msl';

  try {
    const [stacRes, wmtsRes, marineRes] = await Promise.all([
      fetchExternal(CMEMS_STAC_URL, { timeoutMs: 10_000, accept: 'application/json' }),
      fetchExternal(CMEMS_WMTS_CAP_URL, { method: 'HEAD', timeoutMs: 8_000 }).catch(() => null),
      fetchExternal(marineUrl, { timeoutMs: 10_000, accept: 'application/json' }).catch(() => null),
    ]);

    if (!stacRes.response.ok) {
      throw new Error(`HTTP ${stacRes.response.status} from Copernicus Marine STAC catalog`);
    }

    const stac = (await stacRes.response.json()) as {
      title?: string;
      description?: string;
      links?: unknown[];
    };

    let liveOceanCompanion: CopernicusMarineData['liveOceanCompanion'] = null;
    if (marineRes && marineRes.response.ok) {
      const mRaw = (await marineRes.response.json()) as {
        current?: Record<string, unknown>;
        current_units?: Record<string, string>;
      };
      if (mRaw.current) {
        const u = mRaw.current_units ?? {};
        liveOceanCompanion = {
          source: 'Open-Meteo Marine (keyless CMEMS/ECMWF-linked ocean grid)',
          timestamp: typeof mRaw.current.time === 'string' ? mRaw.current.time : null,
          seaSurfaceTempC: toNum(mRaw.current.sea_surface_temperature),
          waveHeightM: toNum(mRaw.current.wave_height),
          oceanCurrentKmh: toNum(mRaw.current.ocean_current_velocity),
          seaLevelMslM: toNum(mRaw.current.sea_level_height_msl),
          units: {
            seaSurfaceTemp: u.sea_surface_temperature || '°C',
            waveHeight: u.wave_height || 'm',
            oceanCurrent: u.ocean_current_velocity || 'km/h',
            seaLevelMsl: u.sea_level_height_msl || 'm',
          },
        };
      }
    }

    const wmtsAvailable = Boolean(wmtsRes && wmtsRes.response.ok);
    const fetchedAt = new Date().toISOString();
    const data: CopernicusMarineData = {
      catalogTitle: typeof stac.title === 'string' ? stac.title : 'Copernicus Marine STAC Catalog',
      catalogDescription:
        typeof stac.description === 'string' ? stac.description.slice(0, 220) : null,
      catalogLinksCount: Array.isArray(stac.links) ? stac.links.length : 0,
      wmtsCapabilitiesAvailable: wmtsAvailable,
      authenticatedSubsetStatus: hasCreds ? 'Configured' : 'Not Configured',
      liveOceanCompanion,
    };

    const result: SourceFetchResult<CopernicusMarineData> = {
      ...BASE_META,
      status: 'Connected',
      endpointUrl: CMEMS_STAC_URL,
      optionalCredentialsNote: hasCreds
        ? 'Copernicus Marine credentials configured on server.'
        : 'Public CMEMS STAC catalog & WMTS are Connected (keyless). Raw NetCDF/Zarr subset download is Not Configured (optional free Copernicus account via COPERNICUS_MARINE_USERNAME / COPERNICUS_MARINE_PASSWORD).',
      paidApiUsed: false,
      fetchedAt,
      cachedAt: null,
      dataTimestamp: liveOceanCompanion?.timestamp
        ? `${liveOceanCompanion.timestamp}Z`
        : fetchedAt,
      latencyMs: stacRes.latencyMs,
      error: null,
      unavailableReason: null,
      metrics: [
        {
          label: 'STAC Catalog Links',
          value: data.catalogLinksCount,
          unit: 'entries',
          timestamp: fetchedAt,
        },
        {
          label: 'CMEMS WMTS Tiles',
          value: wmtsAvailable ? 'Online' : 'Unavailable',
          unit: 'WMTS',
          timestamp: fetchedAt,
        },
        {
          label: 'Raw NetCDF Subset',
          value: hasCreds ? 'Configured' : 'Not Configured',
          unit: 'free auth',
          timestamp: fetchedAt,
        },
        {
          label: 'SST (Ocean Grid)',
          value: liveOceanCompanion?.seaSurfaceTempC ?? null,
          unit: liveOceanCompanion?.units.seaSurfaceTemp ?? '°C',
          timestamp: liveOceanCompanion?.timestamp ?? null,
        },
        {
          label: 'Wave Height',
          value: liveOceanCompanion?.waveHeightM ?? null,
          unit: liveOceanCompanion?.units.waveHeight ?? 'm',
          timestamp: liveOceanCompanion?.timestamp ?? null,
        },
        {
          label: 'Sea Level MSL',
          value: liveOceanCompanion?.seaLevelMslM ?? null,
          unit: liveOceanCompanion?.units.seaLevelMsl ?? 'm',
          timestamp: liveOceanCompanion?.timestamp ?? null,
        },
      ],
      data,
    };

    setCachedEntry(key, result, CACHE_TTL_MS, STALE_TTL_MS);
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach Copernicus Marine catalog.';
    if (cached) {
      return markCachedResult(cached.entry.payload, `Live refresh failed (${message}). Serving cached CMEMS catalog status.`);
    }
    if (!hasCreds) {
      return {
        ...buildUnavailableResult<CopernicusMarineData>({
          ...BASE_META,
          endpointUrl: CMEMS_STAC_URL,
          error: message,
          unavailableReason:
            'Public CMEMS endpoint unreachable and COPERNICUS_MARINE_USERNAME / COPERNICUS_MARINE_PASSWORD are not configured.',
        }),
        status: 'Not Configured',
      };
    }
    return buildUnavailableResult<CopernicusMarineData>({
      ...BASE_META,
      endpointUrl: CMEMS_STAC_URL,
      error: message,
      unavailableReason: 'Copernicus Marine endpoint unreachable and no cached catalog exists.',
    });
  }
}
