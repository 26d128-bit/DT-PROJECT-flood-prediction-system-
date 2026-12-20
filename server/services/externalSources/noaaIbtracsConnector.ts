import {
  buildUnavailableResult,
  fetchExternal,
  getCachedEntry,
  markCachedResult,
  setCachedEntry,
} from './httpCache.ts';
import type { SourceFetchResult } from './types.ts';

export interface IbtracsTrackPoint {
  isoTime: string;
  lat: number;
  lon: number;
  windKmh: number | null;
  pressureHpa: number | null;
  nature: string | null;
  distToLandKm: number | null;
}

export interface IbtracsStormSummary {
  sid: string;
  season: number | null;
  name: string;
  basin: string;
  subbasin: string | null;
  trackType: string | null;
  latestTime: string;
  lat: number;
  lon: number;
  maxWindKmh: number | null;
  minPressureHpa: number | null;
  distToLandKm: number | null;
  pointCount: number;
  track: IbtracsTrackPoint[];
}

export interface NoaaIbtracsData {
  totalRowsParsed: number;
  activeStormCount: number;
  latestObservationUtc: string | null;
  windUnit: 'km/h (converted from knots)';
  pressureUnit: 'hPa (mb)';
  storms: IbtracsStormSummary[];
}

const CACHE_TTL_MS = 20 * 60_000;
const STALE_TTL_MS = 6 * 60 * 60_000;
const IBTRACS_ACTIVE_CSV_URL =
  'https://www.ncei.noaa.gov/data/international-best-track-archive-for-climate-stewardship-ibtracs/v04r01/access/csv/ibtracs.ACTIVE.list.v04r01.csv';

const BASE_META = {
  id: 'noaa-ibtracs' as const,
  name: 'NOAA IBTrACS v04r01 (Active Best-Track)',
  category: 'Tropical Cyclone Best-Track' as const,
  requiresKey: false,
  cacheTtlSeconds: CACHE_TTL_MS / 1000,
  attribution: 'NOAA National Centers for Environmental Information (NCEI) — IBTrACS v04r01',
  licence: 'Public Domain (U.S. Government / NOAA NCEI)',
  documentationUrl: 'https://www.ncei.noaa.gov/products/international-best-track-archive',
};

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function toNum(v: string | undefined): number | null {
  if (!v) return null;
  const trimmed = v.trim();
  if (!trimmed || trimmed === 'NaN') return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

function ktToKmh(kt: number | null): number | null {
  return kt !== null ? Math.round(kt * 1.852) : null;
}

export async function fetchNoaaIbtracs(
  forceRefresh = false,
): Promise<SourceFetchResult<NoaaIbtracsData>> {
  const key = 'noaa-ibtracs:active';
  const cached = getCachedEntry<NoaaIbtracsData>(key);
  if (!forceRefresh && cached?.isFresh) {
    return markCachedResult(cached.entry.payload);
  }

  try {
    const { response, latencyMs } = await fetchExternal(IBTRACS_ACTIVE_CSV_URL, {
      timeoutMs: 12_000,
      accept: 'text/csv,text/plain',
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} from NOAA IBTrACS CSV endpoint`);
    }

    const csvText = await response.text();
    const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) {
      throw new Error('NOAA IBTrACS CSV response is missing header rows');
    }

    const headers = parseCsvLine(lines[0]);
    const col = (name: string) => headers.indexOf(name);
    const iSid = col('SID');
    const iSeason = col('SEASON');
    const iBasin = col('BASIN');
    const iSubbasin = col('SUBBASIN');
    const iName = col('NAME');
    const iTime = col('ISO_TIME');
    const iNature = col('NATURE');
    const iLat = col('LAT');
    const iLon = col('LON');
    const iWmoWind = col('WMO_WIND');
    const iWmoPres = col('WMO_PRES');
    const iUsaWind = col('USA_WIND');
    const iUsaPres = col('USA_PRES');
    const iTrackType = col('TRACK_TYPE');
    const iDistLand = col('DIST2LAND');

    if (iSid < 0 || iLat < 0 || iLon < 0 || iTime < 0) {
      throw new Error('NOAA IBTrACS CSV header schema changed unexpectedly');
    }

    // Row 1 is the units metadata row in IBTrACS CSV; data begins at row 2
    const stormMap = new Map<string, IbtracsStormSummary>();
    let totalRowsParsed = 0;
    let latestObservationUtc: string | null = null;

    for (let r = 2; r < lines.length; r++) {
      const cells = parseCsvLine(lines[r]);
      const sid = cells[iSid] || '';
      const lat = toNum(cells[iLat]);
      const lon = toNum(cells[iLon]);
      const isoTime = cells[iTime] || '';
      if (!sid || lat === null || lon === null || !isoTime) continue;

      totalRowsParsed++;
      const wmoWindKt = iWmoWind >= 0 ? toNum(cells[iWmoWind]) : null;
      const usaWindKt = iUsaWind >= 0 ? toNum(cells[iUsaWind]) : null;
      const windKmh = ktToKmh(wmoWindKt ?? usaWindKt);

      const wmoPres = iWmoPres >= 0 ? toNum(cells[iWmoPres]) : null;
      const usaPres = iUsaPres >= 0 ? toNum(cells[iUsaPres]) : null;
      const pressureHpa = wmoPres ?? usaPres;

      const distToLandKm = iDistLand >= 0 ? toNum(cells[iDistLand]) : null;
      const nature = iNature >= 0 ? cells[iNature] || null : null;

      if (!latestObservationUtc || isoTime > latestObservationUtc) {
        latestObservationUtc = isoTime;
      }

      const point: IbtracsTrackPoint = {
        isoTime,
        lat,
        lon,
        windKmh,
        pressureHpa,
        nature,
        distToLandKm,
      };

      const existing = stormMap.get(sid);
      if (!existing) {
        stormMap.set(sid, {
          sid,
          season: iSeason >= 0 ? toNum(cells[iSeason]) : null,
          name: (iName >= 0 ? cells[iName] : '') || 'UNNAMED',
          basin: (iBasin >= 0 ? cells[iBasin] : '') || 'Unknown',
          subbasin: iSubbasin >= 0 ? cells[iSubbasin] || null : null,
          trackType: iTrackType >= 0 ? cells[iTrackType] || null : null,
          latestTime: isoTime,
          lat,
          lon,
          maxWindKmh: windKmh,
          minPressureHpa: pressureHpa,
          distToLandKm,
          pointCount: 1,
          track: [point],
        });
      } else {
        existing.pointCount++;
        existing.track.push(point);
        if (isoTime >= existing.latestTime) {
          existing.latestTime = isoTime;
          existing.lat = lat;
          existing.lon = lon;
          existing.distToLandKm = distToLandKm;
        }
        if (windKmh !== null && (existing.maxWindKmh === null || windKmh > existing.maxWindKmh)) {
          existing.maxWindKmh = windKmh;
        }
        if (pressureHpa !== null && (existing.minPressureHpa === null || pressureHpa < existing.minPressureHpa)) {
          existing.minPressureHpa = pressureHpa;
        }
      }
    }

    const storms = [...stormMap.values()]
      .sort((a, b) => b.latestTime.localeCompare(a.latestTime))
      .map((s) => ({ ...s, track: s.track.slice(-40) }));

    const fetchedAt = new Date().toISOString();
    const data: NoaaIbtracsData = {
      totalRowsParsed,
      activeStormCount: storms.length,
      latestObservationUtc,
      windUnit: 'km/h (converted from knots)',
      pressureUnit: 'hPa (mb)',
      storms,
    };

    const result: SourceFetchResult<NoaaIbtracsData> = {
      ...BASE_META,
      status: 'Connected',
      endpointUrl: IBTRACS_ACTIVE_CSV_URL,
      paidApiUsed: false,
      fetchedAt,
      cachedAt: null,
      dataTimestamp: latestObservationUtc ? `${latestObservationUtc.replace(' ', 'T')}Z` : fetchedAt,
      latencyMs,
      error: null,
      unavailableReason:
        storms.length === 0
          ? 'Feed is live, with 0 active tropical cyclones reported in the current NOAA IBTrACS file.'
          : null,
      metrics: [
        {
          label: 'Active Systems',
          value: storms.length,
          unit: 'storms',
          timestamp: latestObservationUtc,
        },
        {
          label: 'CSV Track Fixes',
          value: totalRowsParsed,
          unit: 'rows',
          timestamp: latestObservationUtc,
        },
        {
          label: 'Latest Storm',
          value: storms[0]?.name ?? 'None active',
          unit: storms[0]?.basin ?? 'global',
          timestamp: storms[0]?.latestTime ?? null,
        },
        {
          label: 'Peak Wind (Latest)',
          value: storms[0]?.maxWindKmh ?? null,
          unit: 'km/h',
          timestamp: storms[0]?.latestTime ?? null,
        },
      ],
      data,
    };

    setCachedEntry(key, result, CACHE_TTL_MS, STALE_TTL_MS);
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach NOAA IBTrACS feed.';
    if (cached) {
      return markCachedResult(cached.entry.payload, `Live refresh failed (${message}). Serving cached IBTrACS track file.`);
    }
    return buildUnavailableResult<NoaaIbtracsData>({
      ...BASE_META,
      endpointUrl: IBTRACS_ACTIVE_CSV_URL,
      error: message,
      unavailableReason: 'NOAA IBTrACS CSV unavailable and no cached file exists.',
    });
  }
}
