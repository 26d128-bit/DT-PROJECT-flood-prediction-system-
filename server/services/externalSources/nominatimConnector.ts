import {
  buildUnavailableResult,
  fetchExternal,
  getCachedEntry,
  markCachedResult,
  setCachedEntry,
} from './httpCache.ts';
import type { SourceFetchResult } from './types.ts';

export interface NominatimPlace {
  placeId: number;
  name: string;
  displayName: string;
  lat: number;
  lon: number;
  type: string;
  category: string;
  country: string | null;
  state: string | null;
  district: string | null;
}

export interface NominatimData {
  query: string;
  count: number;
  licence: string;
  places: NominatimPlace[];
}

const CACHE_TTL_MS = 60 * 60_000; // Nominatim usage policy encourages caching geocoding results
const STALE_TTL_MS = 24 * 60 * 60_000;
const BASE_META = {
  id: 'nominatim' as const,
  name: 'OpenStreetMap Nominatim Geocoding',
  category: 'Geocoding' as const,
  requiresKey: false,
  cacheTtlSeconds: CACHE_TTL_MS / 1000,
  attribution: '© OpenStreetMap contributors (Nominatim geocoding service)',
  licence: 'ODbL 1.0 (fair-use <= 1 req/sec, caching encouraged)',
  documentationUrl: 'https://nominatim.org/release-docs/latest/api/Search/',
};

export async function fetchNominatimGeocode(
  query: string,
  forceRefresh = false,
): Promise<SourceFetchResult<NominatimData>> {
  const cleanQuery = query.trim().slice(0, 120) || 'Chennai, Tamil Nadu';
  const key = `nominatim:${cleanQuery.toLowerCase()}`;
  const cached = getCachedEntry<NominatimData>(key);
  if (!forceRefresh && cached?.isFresh) {
    return markCachedResult(cached.entry.payload);
  }

  const params = new URLSearchParams({
    q: cleanQuery,
    format: 'jsonv2',
    limit: '5',
    addressdetails: '1',
  });
  const endpointUrl = `https://nominatim.openstreetmap.org/search?${params.toString()}`;

  try {
    const { response, latencyMs } = await fetchExternal(endpointUrl, {
      timeoutMs: 10_000,
      accept: 'application/json',
      minIntervalMs: 1100, // Respect Nominatim 1 request/second fair-use policy
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} from Nominatim search endpoint`);
    }
    const items = (await response.json()) as Array<{
      place_id?: number;
      name?: string;
      display_name?: string;
      lat?: string;
      lon?: string;
      type?: string;
      category?: string;
      licence?: string;
      address?: Record<string, string>;
    }>;

    if (!Array.isArray(items)) {
      throw new Error('Malformed Nominatim response: expected JSON array');
    }

    const places: NominatimPlace[] = items
      .map((item) => {
        const lat = Number(item.lat);
        const lon = Number(item.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        return {
          placeId: Number(item.place_id ?? 0),
          name: item.name || (item.display_name || '').split(',')[0] || cleanQuery,
          displayName: item.display_name || cleanQuery,
          lat,
          lon,
          type: item.type || 'place',
          category: item.category || 'boundary',
          country: item.address?.country ?? null,
          state: item.address?.state ?? null,
          district: item.address?.state_district || item.address?.county || null,
        };
      })
      .filter((x): x is NominatimPlace => x !== null);

    const fetchedAt = new Date().toISOString();
    const top = places[0] ?? null;
    const data: NominatimData = {
      query: cleanQuery,
      count: places.length,
      licence: items[0]?.licence || 'Data © OpenStreetMap contributors, ODbL 1.0',
      places,
    };

    const result: SourceFetchResult<NominatimData> = {
      ...BASE_META,
      status: 'Connected',
      endpointUrl,
      paidApiUsed: false,
      fetchedAt,
      cachedAt: null,
      dataTimestamp: fetchedAt,
      latencyMs,
      error: null,
      unavailableReason: places.length === 0 ? `No geocoding matches returned for "${cleanQuery}".` : null,
      metrics: [
        { label: 'Query', value: cleanQuery, unit: 'text', timestamp: fetchedAt },
        { label: 'Matches', value: places.length, unit: 'places', timestamp: fetchedAt },
        {
          label: 'Top Latitude',
          value: top ? Number(top.lat.toFixed(5)) : null,
          unit: '°N',
          timestamp: fetchedAt,
        },
        {
          label: 'Top Longitude',
          value: top ? Number(top.lon.toFixed(5)) : null,
          unit: '°E',
          timestamp: fetchedAt,
        },
        {
          label: 'Resolved Place',
          value: top ? top.name : null,
          unit: top?.type || 'place',
          timestamp: fetchedAt,
        },
      ],
      data,
    };

    setCachedEntry(key, result, CACHE_TTL_MS, STALE_TTL_MS);
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach Nominatim geocoding API.';
    if (cached) {
      return markCachedResult(cached.entry.payload, `Live refresh failed (${message}). Serving cached geocoding response.`);
    }
    return buildUnavailableResult<NominatimData>({
      ...BASE_META,
      endpointUrl,
      error: message,
      unavailableReason: 'Geocoding unavailable and no cached result exists.',
    });
  }
}
