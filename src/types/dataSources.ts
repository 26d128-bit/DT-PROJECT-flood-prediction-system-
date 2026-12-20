export type SourceConnectionStatus =
  | 'Connected'
  | 'Cached'
  | 'Unavailable'
  | 'Not Configured';

export type ExternalSourceId =
  | 'open-meteo'
  | 'nominatim'
  | 'nasa-gpm-imerg'
  | 'noaa-ibtracs'
  | 'ecmwf'
  | 'copernicus-marine';

export interface ExternalMetricReading {
  label: string;
  value: number | string | null;
  unit: string;
  timestamp: string | null;
  note?: string;
}

export interface SourceFetchResult<T = unknown> {
  id: ExternalSourceId;
  name: string;
  category:
    | 'Weather Forecast'
    | 'Geocoding'
    | 'Satellite Precipitation'
    | 'Tropical Cyclone Best-Track'
    | 'Global NWP Forecast'
    | 'Ocean & Marine';
  status: SourceConnectionStatus;
  endpointUrl: string;
  requiresKey: boolean;
  optionalCredentialsNote?: string;
  paidApiUsed: false;
  cacheTtlSeconds: number;
  fetchedAt: string | null;
  cachedAt: string | null;
  dataTimestamp: string | null;
  latencyMs: number | null;
  attribution: string;
  licence: string;
  documentationUrl: string;
  error: string | null;
  unavailableReason: string | null;
  metrics: ExternalMetricReading[];
  data: T | null;
}

export interface ExternalSourcesSummary {
  checkedAt: string;
  query: {
    lat: number;
    lon: number;
    q: string;
  };
  counts: {
    total: number;
    connected: number;
    cached: number;
    unavailable: number;
    notConfigured: number;
  };
  paidApiUsed: false;
  sources: SourceFetchResult[];
}
