import type { HazardRiskCategory, MultiHazardStation, FreeHydrologyPayload, CoastalMarinePayload } from './multiHazard';

export type OceanDataClassification =
  | 'OBSERVED'
  | 'FORECAST'
  | 'EXPERIMENTAL_ESTIMATE'
  | 'OFFICIAL_WARNING';

export interface OceanGridObservation {
  id: string;
  name: string;
  basin: string;
  lat: number;
  lon: number;
  linkedStationIds: string[];
  dataType: 'OBSERVED' | 'FORECAST';
  timestamp: string | null;
  source: 'open-meteo-marine+weather' | 'unavailable';
  seaSurfaceTempC: number | null;
  waveHeightM: number | null;
  oceanCurrentKmh: number | null;
  oceanCurrentDirDeg: number | null;
  seaLevelAnomalyM: number | null;
  pressureHpa: number | null;
  windSpeedKmh: number | null;
  windDirDeg: number | null;
  precipitationMm: number | null;
  humidityPct: number | null;
  moistureTransportProxy: number | null;
  disturbanceFlag: 'NONE' | 'WATCH' | 'LOW_PRESSURE' | 'HIGH_ENERGY';
}

export interface CyclonePolygonFeature {
  label: string;
  alertClass: string;
  color: 'green' | 'orange' | 'red' | 'blue';
  coordinates: Array<[number, number]>;
}

export interface GlobalCycloneRecord {
  id: string;
  name: string;
  source: 'GDACS' | 'NOAA_NHC';
  isOfficialFeed: true;
  dataType: 'OFFICIAL_WARNING' | 'OBSERVED';
  basin: string;
  alertLevel: 'Green' | 'Orange' | 'Red' | 'Unknown';
  status: 'ACTIVE' | 'RECENT';
  lat: number;
  lon: number;
  countryOrRegion: string;
  fromDate: string;
  toDate: string;
  description: string;
  officialUrl: string;
  geometryUrl: string | null;
  maxWindKmh: number | null;
  pressureHpa: number | null;
  movementText: string | null;
  uncertaintyNote: string;
  polygons?: CyclonePolygonFeature[];
}

export interface DatasetAttribution {
  id: string;
  name: string;
  role: string;
  accessType: 'live-keyless' | 'free-registration' | 'official-portal';
  licence: string;
  url: string;
  statusNote: string;
}

export interface OceanOverviewPayload {
  fetchedAt: string;
  isStale: boolean;
  isOfflineDemo: boolean;
  cacheTtlMinutes: number;
  oceanPoints: OceanGridObservation[];
  cyclones: GlobalCycloneRecord[];
  activeCycloneCount: number;
  recentCycloneCount: number;
  disturbanceCount: number;
  sourceHealth: {
    openMeteoMarine: 'ok' | 'error';
    openMeteoAtmos: 'ok' | 'error';
    noaaNhc: 'ok' | 'error';
    gdacs: 'ok' | 'error';
  };
  dataSources: DatasetAttribution[];
  disclaimerEn: string;
  disclaimerTa: string;
}

export interface OceanModelResult {
  modelId: 'ocean-coastal-flood' | 'ocean-inland-flash-flood' | 'mountain-river-flood';
  titleEn: string;
  titleTa: string;
  classification: OceanDataClassification;
  score: number | null;
  category: HazardRiskCategory;
  confidencePct: number;
  missingInputs: string[];
  factors: Array<{
    labelEn: string;
    labelTa: string;
    valueText: string;
    score: number | null;
    weightPct: number;
  }>;
  summaryEn: string;
  summaryTa: string;
}

export interface OceanTimelineStep {
  phase: 'NOW' | 'SHORT_TERM' | 'MEDIUM_RANGE' | 'UNCERTAINTY';
  windowLabelEn: string;
  windowLabelTa: string;
  classification: OceanDataClassification;
  detailEn: string;
  detailTa: string;
}

export interface OceanToLandAnalysisResponse {
  analysis: {
    targetName: string;
    lat: number;
    lon: number;
    analyzedAt: string;
    overallClassification: 'EXPERIMENTAL_ESTIMATE';
    coastalFloodModel: OceanModelResult;
    inlandFlashFloodModel: OceanModelResult;
    mountainRiverFloodModel: OceanModelResult;
    impactedZones: Array<{
      zoneType: 'COASTAL_VILLAGE' | 'LOW_LYING_COMMUNITY' | 'RIVER_VALLEY' | 'HILLY_REGION' | 'REMOTE_SETTLEMENT';
      labelEn: string;
      labelTa: string;
      riskCategory: HazardRiskCategory;
      noteEn: string;
    }>;
    timeline: OceanTimelineStep[];
    disclaimerEn: string;
    disclaimerTa: string;
  };
  nearestOceanPoint: OceanGridObservation | null;
  marine: CoastalMarinePayload;
  hydrology: FreeHydrologyPayload;
  nearbyStations: Array<MultiHazardStation & { distanceKm: number }>;
  dataSources: {
    weather: string;
    marine: string;
    hydrology: string;
    cyclones: string;
  };
}
