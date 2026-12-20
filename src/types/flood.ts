export type Language = 'en' | 'ta';

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export type WeatherSource = 'open-meteo' | 'demo';

export type AppTab = 'home' | 'weather' | 'map' | 'alerts' | 'profile';

export type SecondaryView = 'none' | 'risk' | 'route' | 'emergency' | 'multihazard' | 'ocean' | 'threat' | 'sources';

export interface HillLocation {
  id: string;
  name: string;
  nameTa: string;
  region: string;
  regionTa: string;
  lat: number;
  lon: number;
  baselineElevationM: number;
  slopeRiskFactor: number;
  drainageIndex: number;
  historicalWetThresholdMm: number;
}

export interface RiskZone {
  id: string;
  name: string;
  nameTa: string;
  lat: number;
  lon: number;
  radiusM: number;
  baseRisk: RiskLevel;
  descriptionEn: string;
  descriptionTa: string;
}

export interface WeatherCurrent {
  time: string;
  temperatureC: number;
  humidityPct: number;
  precipitationMm: number;
  rainMm: number;
  weatherCode: number;
  conditionLabel?: string;
  windSpeedKmh: number;
  windDirectionDeg: number;
  pressureHpa: number;
  cloudCoverPct: number;
}

export interface WeatherHourlyPoint {
  time: string;
  temperatureC: number;
  humidityPct: number;
  precipitationMm: number;
  rainMm: number;
  precipitationProbPct: number;
  weatherCode: number;
  windSpeedKmh: number;
  isPast: boolean;
}

export interface WeatherDailyPoint {
  date: string;
  weatherCode: number;
  tempMaxC: number;
  tempMinC: number;
  precipitationSumMm: number;
  rainSumMm: number;
  precipitationProbMaxPct: number;
  windSpeedMaxKmh: number;
}

export interface WeatherPayload {
  source: WeatherSource;
  isSimulated?: boolean;
  sourceNotice?: string;
  lat: number;
  lon: number;
  elevationM: number;
  timezone: string;
  fetchedAt: string;
  current: WeatherCurrent;
  hourly: WeatherHourlyPoint[];
  daily: WeatherDailyPoint[];
  historical24hRainMm: number;
  historical48hRainMm: number;
  next6hRainMm: number;
  next24hRainMm: number;
  peakHourlyIntensityMm: number;
}

export interface RiskFactor {
  id: string;
  labelEn: string;
  labelTa: string;
  score: number;
  weightPct: number;
  valueText: string;
  impact: RiskLevel;
  detailEn: string;
  detailTa: string;
}

export interface FloodRiskAssessment {
  id?: string;
  score: number;
  level: RiskLevel;
  modelVersion?: string;
  isSimulatedModel: true;
  disclaimerEn?: string;
  disclaimerTa?: string;
  weatherSource?: WeatherSource;
  weatherIsSimulated?: boolean;
  computedAt: string;
  factors: RiskFactor[];
  forecastTimeline: {
    label: string;
    score: number;
    level: RiskLevel;
    rainfallMm: number;
  }[];
  summaryEn: string;
  summaryTa: string;
  recommendedActionsEn: string[];
  recommendedActionsTa: string[];
  historicalContextEn?: string;
  historicalContextTa?: string;
}

export interface AiRiskExplanation {
  headlineEn: string;
  headlineTa: string;
  explanationEn: string;
  explanationTa: string;
  rainfallSummaryEn: string;
  rainfallSummaryTa: string;
  keyTriggersEn: string[];
  keyTriggersTa: string[];
  potentialConcernsEn: string[];
  potentialConcernsTa: string[];
  precautionsEn: string[];
  precautionsTa: string[];
  nextCheckEn: string;
  nextCheckTa: string;
  confidenceNoteEn: string;
  confidenceNoteTa: string;
  generationSource: 'groq' | 'local';
  providerLabel: string;
  modelUsed?: string;
  fallbackReason?: string;
  fallbackNoticeEn?: string;
  fallbackNoticeTa?: string;
  riskScore: number;
  riskLevel: RiskLevel;
  dataSource: WeatherSource;
  weatherFetchedAt: string | null;
  dataFreshness: 'fresh' | 'stale' | 'simulated' | 'unknown';
  missingDataEn?: string[];
  missingDataTa?: string[];
  generatedAt: string;
}

export interface GeocodeResult {
  id: string;
  name: string;
  displayName: string;
  lat: number;
  lon: number;
  type: string;
}

export interface RouteAlternative {
  id: string;
  index: number;
  labelEn: string;
  labelTa: string;
  distanceKm: number;
  durationMin: number;
  coordinates: [number, number][];
  riskLevel: RiskLevel;
  riskScore: number;
  isRecommended: boolean;
  intersectedZones: string[];
  hasInsufficientData?: boolean;
  insufficientDataNoteEn?: string;
  insufficientDataNoteTa?: string;
  advisoryEn: string;
  advisoryTa: string;
  elevationGainNoteEn: string;
  elevationGainNoteTa: string;
}

export interface RouteFindResponse {
  source: 'osrm' | 'demo-corridor';
  disclaimerEn: string;
  disclaimerTa: string;
  routes: RouteAlternative[];
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  language: Language;
  preferredLocationId: string;
  preferredLocationName: string;
  preferredLat: number;
  preferredLon: number;
  notificationsEnabled: boolean;
  heavyRainThresholdMm: number;
  riskAlertThreshold: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AlertRecord {
  id: string;
  userId: string;
  dedupeKey?: string;
  locationName: string;
  severity: RiskLevel;
  sourceType: 'ESTIMATED_MODEL' | 'OFFICIAL_REFERENCE';
  category: 'FLOOD_WARNING' | 'HEAVY_RAIN' | 'WEATHER_ALERT' | 'SEVERE_WEATHER' | 'ROUTE_ADVISORY';
  titleEn: string;
  titleTa: string;
  messageEn: string;
  messageTa: string;
  riskScore: number;
  rainfallMm: number;
  read: boolean;
  createdAtIso: string;
}

export interface SavedRoute {
  id: string;
  userId: string;
  name: string;
  fromName: string;
  toName: string;
  fromLat: number;
  fromLon: number;
  toLat: number;
  toLon: number;
  distanceKm: number;
  durationMin?: number;
  safetyRating: RiskLevel;
  hasInsufficientData?: boolean;
  createdAtIso: string;
}
