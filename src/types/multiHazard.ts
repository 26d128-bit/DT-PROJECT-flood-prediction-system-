export type EnvironmentType = 'hilly' | 'coastal' | 'remote';
export type HazardRiskCategory = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL' | 'INSUFFICIENT_DATA';
export type ReadingStatus = 'OK' | 'MISSING' | 'STALE' | 'DISCONNECTED';

export interface MultiHazardStation {
  id: string;
  name: string;
  nameTa: string;
  region: string;
  regionTa: string;
  country: string;
  environment: EnvironmentType;
  lat: number;
  lon: number;
  elevationM: number;
  hasHardwareNode: boolean;
  dataSources: string[];
  slopeDegrees?: number;
  catchmentAreaKm2?: number;
  catchmentIndex?: number;
  streamAlertLevelM?: number;
  lowLyingExposurePct?: number;
  meanHighTideM?: number;
  surgeThresholdM?: number;
  distanceToCoastKm?: number;
  nodeId?: string;
  gatewayId?: string;
  loraFreqMhz?: number;
  solarPowered?: boolean;
  sdCardBufferMax?: number;
  descriptionEn: string;
  descriptionTa: string;
}

export interface SensorReadingItem {
  id: string;
  labelEn: string;
  labelTa: string;
  value: number | null;
  unit: string;
  status: ReadingStatus;
  source: string;
  timestamp: string | null;
}

export interface RiskContribution {
  id: string;
  labelEn: string;
  labelTa: string;
  score: number | null;
  weightPct: number;
  valueText: string;
  status: ReadingStatus;
}

export interface SubHazardEstimate {
  id: string;
  labelEn: string;
  labelTa: string;
  score: number | null;
  category: HazardRiskCategory;
}

export interface MultiHazardEvaluation {
  environment: EnvironmentType;
  modelVersion: string;
  score: number | null;
  category: HazardRiskCategory;
  confidencePct: number;
  isExperimental: true;
  dataSource: string;
  dataFreshness: 'fresh' | 'stale' | 'simulated' | 'offline' | 'disconnected';
  timestamp: string;
  sensorReadings: SensorReadingItem[];
  contributingFactors: RiskContribution[];
  subHazards: SubHazardEstimate[];
  missingIndicatorsEn: string[];
  missingIndicatorsTa: string[];
  sirenRecommended: boolean;
  escalationLevel: 0 | 1 | 2 | 3;
  summaryEn: string;
  summaryTa: string;
  disclaimerEn: string;
  disclaimerTa: string;
}

export interface CoastalMarinePayload {
  source: 'open-meteo-marine' | 'demo';
  isSimulated: boolean;
  sourceNotice: string;
  lat: number;
  lon: number;
  fetchedAt: string;
  waveHeightM: number | null;
  peakWaveHeight24hM: number | null;
  seaLevelMslM: number | null;
  peakSeaLevel24hM: number | null;
  tideRangeEstimateM: number | null;
  stormSurgeProxyM: number | null;
  hourly: Array<{
    time: string;
    waveHeightM: number | null;
    seaLevelMslM: number | null;
  }>;
}

export interface RemoteTelemetryPacket {
  packetId: string;
  stationId: string;
  nodeId: string;
  timestamp: string;
  rainfallMmH: number | null;
  waterLevelM: number | null;
  soilMoisturePct: number | null;
  batteryPct: number | null;
  solarCharging: boolean | null;
  rssiDbm: number | null;
  snrDb: number | null;
  sdBufferedCount: number;
  isSimulated: boolean;
  sirenActive: boolean;
  source: 'esp32-lora' | 'simulated-hardware' | 'offline-sync';
  synced?: boolean;
}

export interface FreeHydrologyPayload {
  source: 'open-meteo-glofas' | 'demo';
  isSimulated: boolean;
  sourceNotice: string;
  lat: number;
  lon: number;
  elevationM: number | null;
  fetchedAt: string;
  rainfallMmH: number | null;
  precipitationMmH: number | null;
  soilMoisture0to7M3: number | null;
  soilMoisture7to28M3: number | null;
  soilMoisturePct: number | null;
  riverDischargeM3s: number | null;
  riverDischargePrevM3s: number | null;
  riverDischargeMax4dM3s: number | null;
  riverLevelProxyM: number | null;
  riverRiseRateMPerH: number | null;
  temperatureC: number | null;
  humidityPct: number | null;
  windSpeedKmh: number | null;
  dailyDischarge: Array<{
    date: string;
    riverDischargeM3s: number | null;
    riverDischargeMeanM3s: number | null;
    riverDischargeMaxM3s: number | null;
  }>;
}

export interface RemoteStationSnapshot {
  stationId: string;
  name: string;
  nameTa: string;
  region: string;
  nodeId: string;
  gatewayId: string;
  loraFreqMhz: number;
  solarPowered: boolean;
  lat: number;
  lon: number;
  connected: boolean;
  lastCommunicationIso: string | null;
  minutesSinceContact: number | null;
  sdBufferedCount: number;
  sirenArmed: boolean;
  sirenActive: boolean;
  latestPacket: RemoteTelemetryPacket | null;
  recentPackets: RemoteTelemetryPacket[];
  evaluation: MultiHazardEvaluation;
  liveHydrology?: FreeHydrologyPayload | null;
  feedMode?: 'free-api' | 'packet' | 'demo';
}

export interface OfflineAlertEntry {
  id: string;
  dedupeKey: string;
  stationName: string;
  environment: EnvironmentType;
  category: HazardRiskCategory;
  escalationLevel: 0 | 1 | 2 | 3;
  score: number | null;
  titleEn: string;
  titleTa: string;
  messageEn: string;
  messageTa: string;
  createdAt: string;
  synced: boolean;
}

export interface TileCacheMeta {
  regionId: string;
  regionName: string;
  tileCount: number;
  cachedAt: string;
}
