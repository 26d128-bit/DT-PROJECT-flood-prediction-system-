import type { ExternalSourceId, SourceFetchResult } from './types.ts';

const DEFAULT_USER_AGENT =
  'FloodGuardAI-EarlyWarning/1.0 (https://floodguard.local; public-open-data-client)';

const ALLOWED_EXTERNAL_HOSTS = new Set([
  'api.open-meteo.com',
  'marine-api.open-meteo.com',
  'nominatim.openstreetmap.org',
  'power.larc.nasa.gov',
  'gibs.earthdata.nasa.gov',
  'www.ncei.noaa.gov',
  'data.ecmwf.int',
  'stac.marine.copernicus.eu',
  'wmts.marine.copernicus.eu',
]);

interface CacheEntry<T> {
  payload: SourceFetchResult<T>;
  freshUntilMs: number;
  staleUntilMs: number;
}

const sourceCache = new Map<string, CacheEntry<unknown>>();
const hostLastCallMs = new Map<string, number>();

export function assertAllowedExternalUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS external endpoints are permitted.');
  }
  if (!ALLOWED_EXTERNAL_HOSTS.has(parsed.hostname)) {
    throw new Error(`Host "${parsed.hostname}" is not in the public data allowlist.`);
  }
  return parsed;
}

export function getCachedEntry<T>(
  cacheKey: string,
): { entry: CacheEntry<T>; isFresh: boolean } | null {
  const hit = sourceCache.get(cacheKey) as CacheEntry<T> | undefined;
  if (!hit) return null;
  const now = Date.now();
  if (now > hit.staleUntilMs) {
    sourceCache.delete(cacheKey);
    return null;
  }
  return { entry: hit, isFresh: now <= hit.freshUntilMs };
}

export function setCachedEntry<T>(
  cacheKey: string,
  payload: SourceFetchResult<T>,
  freshTtlMs: number,
  maxStaleMs: number,
): void {
  const now = Date.now();
  sourceCache.set(cacheKey, {
    payload,
    freshUntilMs: now + freshTtlMs,
    staleUntilMs: now + maxStaleMs,
  });
}

export function markCachedResult<T>(
  entry: SourceFetchResult<T>,
  reason?: string,
): SourceFetchResult<T> {
  return {
    ...entry,
    status: 'Cached',
    cachedAt: entry.fetchedAt ?? entry.cachedAt,
    unavailableReason: reason ?? entry.unavailableReason,
  };
}

export async function throttleHost(hostname: string, minIntervalMs: number): Promise<void> {
  const last = hostLastCallMs.get(hostname) ?? 0;
  const elapsed = Date.now() - last;
  if (elapsed < minIntervalMs) {
    await new Promise((resolve) => setTimeout(resolve, minIntervalMs - elapsed));
  }
  hostLastCallMs.set(hostname, Date.now());
}

export async function fetchExternal(
  rawUrl: string,
  options: {
    method?: 'GET' | 'HEAD';
    timeoutMs?: number;
    accept?: string;
    minIntervalMs?: number;
  } = {},
): Promise<{ response: Response; latencyMs: number }> {
  const parsed = assertAllowedExternalUrl(rawUrl);
  if (options.minIntervalMs && options.minIntervalMs > 0) {
    await throttleHost(parsed.hostname, options.minIntervalMs);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 10_000);
  const start = Date.now();

  try {
    const response = await fetch(parsed.toString(), {
      method: options.method ?? 'GET',
      signal: controller.signal,
      headers: {
        'User-Agent': DEFAULT_USER_AGENT,
        Accept: options.accept ?? '*/*',
      },
    });
    return { response, latencyMs: Date.now() - start };
  } finally {
    clearTimeout(timeout);
  }
}

export function buildUnavailableResult<T>(params: {
  id: ExternalSourceId;
  name: string;
  category: SourceFetchResult<T>['category'];
  endpointUrl: string;
  requiresKey: boolean;
  cacheTtlSeconds: number;
  attribution: string;
  licence: string;
  documentationUrl: string;
  error: string;
  unavailableReason: string;
  optionalCredentialsNote?: string;
  latencyMs?: number | null;
}): SourceFetchResult<T> {
  return {
    id: params.id,
    name: params.name,
    category: params.category,
    status: 'Unavailable',
    endpointUrl: params.endpointUrl,
    requiresKey: params.requiresKey,
    optionalCredentialsNote: params.optionalCredentialsNote,
    paidApiUsed: false,
    cacheTtlSeconds: params.cacheTtlSeconds,
    fetchedAt: null,
    cachedAt: null,
    dataTimestamp: null,
    latencyMs: params.latencyMs ?? null,
    attribution: params.attribution,
    licence: params.licence,
    documentationUrl: params.documentationUrl,
    error: params.error,
    unavailableReason: params.unavailableReason,
    metrics: [],
    data: null,
  };
}
