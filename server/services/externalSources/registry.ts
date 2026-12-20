import { fetchCopernicusMarine } from './copernicusMarineConnector.ts';
import { fetchEcmwfForecast } from './ecmwfConnector.ts';
import { fetchNasaGpmImerg } from './nasaGpmImergConnector.ts';
import { fetchNoaaIbtracs } from './noaaIbtracsConnector.ts';
import { fetchNominatimGeocode } from './nominatimConnector.ts';
import { fetchOpenMeteoForecast } from './openMeteoWeatherConnector.ts';
import type {
  ExternalSourceId,
  ExternalSourcesSummary,
  SourceFetchResult,
} from './types.ts';

export const VALID_EXTERNAL_SOURCE_IDS: ReadonlySet<ExternalSourceId> = new Set([
  'open-meteo',
  'nominatim',
  'nasa-gpm-imerg',
  'noaa-ibtracs',
  'ecmwf',
  'copernicus-marine',
]);

export async function runSingleExternalSource(
  sourceId: ExternalSourceId,
  params: { lat: number; lon: number; q: string; forceRefresh?: boolean },
): Promise<SourceFetchResult> {
  const force = Boolean(params.forceRefresh);
  switch (sourceId) {
    case 'open-meteo':
      return fetchOpenMeteoForecast(params.lat, params.lon, force);
    case 'nominatim':
      return fetchNominatimGeocode(params.q, force);
    case 'nasa-gpm-imerg':
      return fetchNasaGpmImerg(params.lat, params.lon, force);
    case 'noaa-ibtracs':
      return fetchNoaaIbtracs(force);
    case 'ecmwf':
      return fetchEcmwfForecast(params.lat, params.lon, force);
    case 'copernicus-marine':
      return fetchCopernicusMarine(params.lat, params.lon, force);
  }
}

export async function getAllExternalSourcesStatus(params: {
  lat: number;
  lon: number;
  q: string;
  forceRefresh?: boolean;
}): Promise<ExternalSourcesSummary> {
  const force = Boolean(params.forceRefresh);
  const sources = await Promise.all([
    fetchOpenMeteoForecast(params.lat, params.lon, force),
    fetchNominatimGeocode(params.q, force),
    fetchNasaGpmImerg(params.lat, params.lon, force),
    fetchNoaaIbtracs(force),
    fetchEcmwfForecast(params.lat, params.lon, force),
    fetchCopernicusMarine(params.lat, params.lon, force),
  ]);

  return {
    checkedAt: new Date().toISOString(),
    query: { lat: params.lat, lon: params.lon, q: params.q },
    counts: {
      total: sources.length,
      connected: sources.filter((s) => s.status === 'Connected').length,
      cached: sources.filter((s) => s.status === 'Cached').length,
      unavailable: sources.filter((s) => s.status === 'Unavailable').length,
      notConfigured: sources.filter((s) => s.status === 'Not Configured').length,
    },
    paidApiUsed: false,
    sources,
  };
}
