import { auth } from './firebase';
import type {
  AiRiskExplanation,
  AlertRecord,
  FloodRiskAssessment,
  GeocodeResult,
  HillLocation,
  RouteFindResponse,
  UserProfile,
  WeatherPayload,
} from '../types/flood';
import type {
  CoastalMarinePayload,
  EnvironmentType,
  MultiHazardEvaluation,
  MultiHazardStation,
  RemoteStationSnapshot,
  RemoteTelemetryPacket,
} from '../types/multiHazard';
import type {
  GlobalCycloneRecord,
  OceanOverviewPayload,
  OceanToLandAnalysisResponse,
} from '../types/ocean';
import type { GeocodedPlace, ThreatCheckResult } from '../types/threatChecker';
import type {
  ExternalSourceId,
  ExternalSourcesSummary,
  SourceFetchResult,
} from '../types/dataSources';

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const user = auth.currentUser;
  if (user) {
    try {
      const token = await user.getIdToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    } catch {
      // Proceed without bearer header if token fetch fails
    }
  }
  return headers;
}

export async function fetchLiveWeather(lat: number, lon: number): Promise<WeatherPayload> {
  const res = await fetch(`/api/weather?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to load weather data.');
  return data as WeatherPayload;
}

export async function fetchCurrentWeather(lat: number, lon: number) {
  const res = await fetch(`/api/weather/current?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to load current weather.');
  return data;
}

export async function fetchWeatherForecast(lat: number, lon: number) {
  const res = await fetch(`/api/weather/forecast?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to load weather forecast.');
  return data;
}

export async function fetchRainfallData(lat: number, lon: number) {
  const res = await fetch(`/api/weather/rainfall?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to load rainfall data.');
  return data;
}

export async function fetchFloodPrediction(
  lat: number,
  lon: number,
  locationId?: string,
): Promise<{
  prediction: FloodRiskAssessment;
  weather: WeatherPayload;
  triggeredAlerts: AlertRecord[];
}> {
  const params = new URLSearchParams({ lat: String(lat), lon: String(lon) });
  if (locationId) params.set('locationId', locationId);
  const headers = await getAuthHeaders();
  const res = await fetch(`/api/flood/predict?${params.toString()}`, { headers });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to compute flood prediction.');
  return data;
}

export async function fetchFloodHistory() {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/flood/history', { headers });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to fetch flood history.');
  return data;
}

export async function fetchRiskZones(lat?: number, lon?: number) {
  const params = new URLSearchParams();
  if (typeof lat === 'number' && typeof lon === 'number') {
    params.set('lat', String(lat));
    params.set('lon', String(lon));
  }
  const qs = params.toString();
  const res = await fetch(`/api/map/risk-zones${qs ? `?${qs}` : ''}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to load risk zones.');
  return data;
}

export async function searchLocations(query: string): Promise<GeocodeResult[]> {
  const res = await fetch(`/api/geocode?q=${encodeURIComponent(query)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to search locations.');
  return (data.results || []) as GeocodeResult[];
}

export async function findSafeRoutes(params: {
  fromLat: number;
  fromLon: number;
  toLat: number;
  toLon: number;
  weatherRiskScore?: number;
}): Promise<RouteFindResponse> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/routes/find', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to calculate routes.');
  return data as RouteFindResponse;
}

export async function fetchServerAlerts(): Promise<AlertRecord[]> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/alerts', { headers });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to load server alerts.');
  return data.alerts || [];
}

export async function createServerAlert(payload: Omit<AlertRecord, 'id' | 'userId' | 'createdAtIso' | 'read'>) {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/alerts', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to create alert.');
  return data;
}

export async function fetchServerProfile(): Promise<UserProfile> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/user/profile', { headers });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to fetch profile.');
  return data.profile as UserProfile;
}

export async function updateServerProfile(updates: Partial<UserProfile>): Promise<UserProfile> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/user/profile', {
    method: 'PUT',
    headers,
    body: JSON.stringify(updates),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to update profile.');
  return data.profile as UserProfile;
}

export async function requestAiRiskExplanation(
  locationName: string,
  weather: WeatherPayload,
  assessment: FloodRiskAssessment,
  location?: HillLocation,
): Promise<AiRiskExplanation> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/ai-risk-assessment', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      locationName,
      locationNameTa: location?.nameTa,
      region: location?.region,
      lat: location?.lat ?? weather.lat,
      lon: location?.lon ?? weather.lon,
      elevationM: weather.elevationM ?? location?.baselineElevationM ?? null,
      slopeRiskFactor: location?.slopeRiskFactor ?? null,
      drainageIndex: location?.drainageIndex ?? null,
      temperatureC: weather.current.temperatureC,
      currentRainfallMm: Math.max(weather.current.rainMm, weather.current.precipitationMm),
      historical24hRainMm: weather.historical24hRainMm,
      historical48hRainMm: weather.historical48hRainMm,
      next6hRainMm: weather.next6hRainMm,
      next24hRainMm: weather.next24hRainMm,
      peakHourlyIntensityMm: weather.peakHourlyIntensityMm,
      humidityPct: weather.current.humidityPct,
      windSpeedKmh: weather.current.windSpeedKmh,
      riskScore: assessment.score,
      riskLevel: assessment.level,
      modelVersion: assessment.modelVersion || 'rule-based-v1',
      weatherSource: weather.source,
      weatherIsSimulated: Boolean(weather.isSimulated),
      weatherFetchedAt: weather.fetchedAt,
      assessmentComputedAt: assessment.computedAt,
      factors: assessment.factors.map((f) => ({
        labelEn: f.labelEn,
        labelTa: f.labelTa,
        score: f.score,
        weightPct: f.weightPct,
        valueText: f.valueText,
        impact: f.impact,
        detailEn: f.detailEn,
        detailTa: f.detailTa,
      })),
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to prepare flood-risk explanation.');
  return data as AiRiskExplanation;
}

export async function fetchMultiHazardStations(
  environment?: EnvironmentType,
): Promise<{ stations: MultiHazardStation[]; dataLicenceNote: string }> {
  const qs = environment ? `?environment=${encodeURIComponent(environment)}` : '';
  const res = await fetch(`/api/stations${qs}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to load monitoring stations.');
  return data;
}

export async function evaluateMultiHazard(payload: Record<string, unknown>): Promise<{
  station: MultiHazardStation | null;
  evaluation: MultiHazardEvaluation;
  marine?: CoastalMarinePayload;
}> {
  const res = await fetch('/api/multi-hazard/evaluate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to evaluate multi-hazard risk.');
  return data;
}

export async function fetchRemoteStations(): Promise<{
  stations: RemoteStationSnapshot[];
  checkedAt: string;
}> {
  const res = await fetch('/api/remote/stations');
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to load remote stations.');
  return data;
}

export async function sendRemoteTelemetry(
  packet: Omit<RemoteTelemetryPacket, 'synced'>,
): Promise<{ duplicate: boolean; packet: RemoteTelemetryPacket; evaluation: MultiHazardEvaluation }> {
  const res = await fetch('/api/remote/telemetry', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(packet),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to send telemetry packet.');
  return data;
}

export async function syncRemotePackets(
  packets: RemoteTelemetryPacket[],
): Promise<{ ok: boolean; synced: number; duplicates: number; acceptedIds: string[]; stations: RemoteStationSnapshot[] }> {
  const headers = await getAuthHeaders();
  const res = await fetch('/api/remote/sync', {
    method: 'POST',
    headers,
    body: JSON.stringify({ packets }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to sync offline packets.');
  return data;
}

export async function updateRemoteSiren(
  stationId: string,
  opts: { armed?: boolean; active?: boolean },
): Promise<{ stationId: string; armed: boolean; active: boolean }> {
  const res = await fetch('/api/remote/siren', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ stationId, ...opts }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to update siren setting.');
  return data;
}

export async function fetchOceanOverview(refresh = false): Promise<OceanOverviewPayload> {
  const res = await fetch(`/api/ocean/overview${refresh ? '?refresh=1' : ''}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to load ocean intelligence data.');
  return data as OceanOverviewPayload;
}

export async function fetchOceanStormDetail(stormId: string): Promise<GlobalCycloneRecord> {
  const res = await fetch(`/api/ocean/storm/${encodeURIComponent(stormId)}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to load storm trajectory polygons.');
  return data as GlobalCycloneRecord;
}

export async function runOceanImpactAnalysis(params: {
  lat: number;
  lon: number;
  targetName: string;
  slopeDegrees?: number;
  lowLyingExposurePct?: number;
}): Promise<OceanToLandAnalysisResponse> {
  const res = await fetch('/api/ocean/impact-analysis', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to run ocean-to-land impact analysis.');
  return data as OceanToLandAnalysisResponse;
}

export async function geocodeThreatLocation(params: {
  q?: string;
  village?: string;
  district?: string;
  state?: string;
  country?: string;
  postalCode?: string;
}): Promise<GeocodedPlace[]> {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v && v.trim()) qs.set(k, v.trim());
  });
  const res = await fetch(`/api/threat-check/geocode?${qs.toString()}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to geocode location.');
  return (data.results || []) as GeocodedPlace[];
}

export async function analyzeManualThreat(params: {
  lat: number;
  lon: number;
  label?: string;
  village?: string | null;
  district?: string | null;
  state?: string | null;
  country?: string | null;
  postalCode?: string | null;
}): Promise<ThreatCheckResult> {
  const res = await fetch('/api/threat-check/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to complete flood threat check.');
  return data as ThreatCheckResult;
}

export async function fetchDataSourcesStatus(params: {
  lat: number;
  lon: number;
  q?: string;
  refresh?: boolean;
}): Promise<ExternalSourcesSummary> {
  const qs = new URLSearchParams({
    lat: String(params.lat),
    lon: String(params.lon),
  });
  if (params.q && params.q.trim()) qs.set('q', params.q.trim());
  if (params.refresh) qs.set('refresh', '1');
  const res = await fetch(`/api/data-sources/status?${qs.toString()}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Unable to check external data sources.');
  return data as ExternalSourcesSummary;
}

export async function fetchSingleDataSource(
  sourceId: ExternalSourceId,
  params: { lat: number; lon: number; q?: string; refresh?: boolean },
): Promise<SourceFetchResult> {
  const qs = new URLSearchParams({
    lat: String(params.lat),
    lon: String(params.lon),
  });
  if (params.q && params.q.trim()) qs.set('q', params.q.trim());
  if (params.refresh) qs.set('refresh', '1');
  const res = await fetch(`/api/data-sources/${encodeURIComponent(sourceId)}?${qs.toString()}`);
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || `Unable to check ${sourceId}.`);
  return data as SourceFetchResult;
}

