export type ThreatCategory3 = 'LOW' | 'MEDIUM' | 'HIGH' | 'NOT_RELEVANT' | 'INSUFFICIENT_DATA';

export interface ThreatModuleResult {
  id: 'coastal' | 'ocean-inland' | 'hilly-flash' | 'river' | 'heavy-rain';
  code: 'A' | 'B' | 'C' | 'D' | 'E';
  titleEn: string;
  titleTa: string;
  relevant: boolean;
  relevanceReasonEn: string;
  score: number | null;
  category: ThreatCategory3;
  classification: 'EXPERIMENTAL_ESTIMATE';
  confidencePct: number;
  missingInputs: string[];
  factors: Array<{ labelEn: string; valueText: string; status: 'OK' | 'MISSING' }>;
  safetyTipsEn: string[];
  safetyTipsTa: string[];
}

export interface NearbyWaterFeature {
  name: string;
  kind: 'river' | 'stream' | 'lake' | 'coastline' | 'water';
  distanceKm: number;
}

export interface GeocodedPlace {
  displayName: string;
  name: string;
  village: string | null;
  district: string | null;
  state: string | null;
  country: string | null;
  postalCode: string | null;
  lat: number;
  lon: number;
  source: 'nominatim-osm';
}

export interface ThreatCheckResult {
  location: {
    label: string;
    village: string | null;
    district: string | null;
    state: string | null;
    country: string | null;
    postalCode: string | null;
    lat: number;
    lon: number;
    elevationM: number | null;
    environmentType: 'COASTAL' | 'HILLY' | 'COASTAL_HILLY' | 'INLAND';
    nearestCoastlineKm: number | null;
    nearbyWaterBodies: NearbyWaterFeature[];
    catchmentSummaryEn: string;
  };
  overallScore: number | null;
  overallCategory: 'LOW' | 'MEDIUM' | 'HIGH' | 'INSUFFICIENT_DATA';
  overallConfidencePct: number;
  analyzedAt: string;
  freshness: 'live' | 'cached' | 'partial';
  weatherSummary: {
    temperatureC: number | null;
    humidityPct: number | null;
    windSpeedKmh: number | null;
    currentRainMm: number | null;
    recent24hRainMm: number | null;
    recent48hRainMm: number | null;
    forecast24hRainMm: number | null;
    forecast72hRainMm: number | null;
    peakHourlyRainMm: number | null;
    source: string;
    timestamp: string;
  };
  oceanSummary: {
    waveHeightM: number | null;
    seaLevelMslM: number | null;
    stormSurgeProxyM: number | null;
    nearestOceanTempC: number | null;
    nearestOceanWindKmh: number | null;
    nearestOceanPressureHpa: number | null;
    source: string;
    timestamp: string;
  };
  hydrologySummary: {
    riverDischargeM3s: number | null;
    riverDischargeMax4dM3s: number | null;
    soilMoisturePct: number | null;
    source: string;
    timestamp: string;
  };
  relevantStorms: Array<{
    id: string;
    name: string;
    source: 'GDACS' | 'NOAA_NHC';
    status: 'ACTIVE' | 'RECENT';
    alertLevel: string;
    basin: string;
    distanceKm: number;
    lat: number;
    lon: number;
    officialUrl: string;
    impactWindowNote: string | null;
    uncertaintyNote: string;
  }>;
  hazards: ThreatModuleResult[];
  dataSources: string[];
  officialGuidanceEn: string;
  officialGuidanceTa: string;
  disclaimerEn: string;
  disclaimerTa: string;
}

export interface ThreatHistoryEntry {
  id: string;
  label: string;
  lat: number;
  lon: number;
  monitored: boolean;
  savedAt: string;
  result: ThreatCheckResult;
}
