export type HazardRiskCategory = 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL' | 'INSUFFICIENT_DATA';
export type ReadingStatus = 'OK' | 'MISSING' | 'STALE' | 'DISCONNECTED';

export interface SensorReadingItem {
  id: string;
  labelEn: string;
  labelTa: string;
  value: number | null; // Strictly null when missing — NEVER coerce missing to 0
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
  environment: 'hilly' | 'coastal' | 'remote';
  modelVersion: string;
  score: number | null; // Null when insufficient valid readings
  category: HazardRiskCategory;
  confidencePct: number; // Drops honestly when readings are missing or stale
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
  escalationLevel: 0 | 1 | 2 | 3; // 0 none, 1 watch, 2 warning, 3 urgent siren alert
  summaryEn: string;
  summaryTa: string;
  disclaimerEn: string;
  disclaimerTa: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function categorizeScore(score: number | null): HazardRiskCategory {
  if (score === null || !Number.isFinite(score)) return 'INSUFFICIENT_DATA';
  if (score >= 75) return 'CRITICAL';
  if (score >= 55) return 'HIGH';
  if (score >= 30) return 'MODERATE';
  return 'LOW';
}

function computeWeightedScore(
  items: Array<{ score: number | null; weight: number }>,
): { score: number | null; coverageRatio: number } {
  let totalWeight = 0;
  let availableWeight = 0;
  let weightedSum = 0;
  for (const item of items) {
    totalWeight += item.weight;
    if (item.score !== null && Number.isFinite(item.score)) {
      availableWeight += item.weight;
      weightedSum += item.score * item.weight;
    }
  }
  if (totalWeight <= 0 || availableWeight < totalWeight * 0.3) {
    return { score: null, coverageRatio: totalWeight > 0 ? availableWeight / totalWeight : 0 };
  }
  return {
    score: Math.round(clamp(weightedSum / availableWeight, 0, 100)),
    coverageRatio: availableWeight / totalWeight,
  };
}

// ---------------------------------------------------------------------------
// 1. HILLY FLASH FLOOD, STREAM OVERFLOW & LANDSLIDE RISK ENGINE
// ---------------------------------------------------------------------------
export interface HillyEngineInput {
  rainfallIntensityMmH: number | null;
  cumulativeRainfall24hMm: number | null;
  soilMoisturePct: number | null;
  riverLevelM: number | null;
  riverAlertLevelM: number | null;
  waterLevelRiseRateMPerH: number | null;
  slopeDegrees: number | null;
  elevationM: number | null;
  catchmentIndex: number | null; // 0..1
  dataSource: string;
  timestamp: string | null;
  isSimulated?: boolean;
}

export interface HillyEngineConfig {
  intensityThresholdMmH: number;
  cumulativeThresholdMm: number;
  sirenScoreThreshold: number;
}

export const DEFAULT_HILLY_CONFIG: HillyEngineConfig = {
  intensityThresholdMmH: 25,
  cumulativeThresholdMm: 65,
  sirenScoreThreshold: 72,
};

export function evaluateHillyFlashFlood(
  input: HillyEngineInput,
  config: HillyEngineConfig = DEFAULT_HILLY_CONFIG,
): MultiHazardEvaluation {
  const ts = input.timestamp ?? new Date().toISOString();
  const rainIntScore =
    input.rainfallIntensityMmH !== null
      ? clamp((input.rainfallIntensityMmH / config.intensityThresholdMmH) * 100, 0, 100)
      : null;
  const cumRainScore =
    input.cumulativeRainfall24hMm !== null
      ? clamp((input.cumulativeRainfall24hMm / config.cumulativeThresholdMm) * 100, 0, 100)
      : null;
  const soilScore =
    input.soilMoisturePct !== null
      ? clamp(((input.soilMoisturePct - 20) / 75) * 100, 0, 100)
      : null;
  const riverRatioScore =
    input.riverLevelM !== null && input.riverAlertLevelM !== null && input.riverAlertLevelM > 0
      ? clamp((input.riverLevelM / input.riverAlertLevelM) * 100, 0, 100)
      : null;
  const riseRateScore =
    input.waterLevelRiseRateMPerH !== null
      ? clamp((Math.max(0, input.waterLevelRiseRateMPerH) / 0.8) * 100, 0, 100)
      : null;
  const slopeScore =
    input.slopeDegrees !== null ? clamp((input.slopeDegrees / 40) * 100, 0, 100) : null;
  const catchmentScore =
    input.catchmentIndex !== null ? clamp(input.catchmentIndex * 100, 0, 100) : null;

  const missingEn: string[] = [];
  const missingTa: string[] = [];
  const readings: SensorReadingItem[] = [
    { id: 'rain-int', labelEn: 'Rainfall intensity', labelTa: 'மழைத் தீவிரம்', value: input.rainfallIntensityMmH, unit: 'mm/h', status: input.rainfallIntensityMmH !== null ? 'OK' : 'MISSING', source: input.dataSource, timestamp: ts },
    { id: 'rain-24h', labelEn: 'Cumulative rainfall (24h)', labelTa: 'மொத்த மழை (24ம)', value: input.cumulativeRainfall24hMm, unit: 'mm', status: input.cumulativeRainfall24hMm !== null ? 'OK' : 'MISSING', source: input.dataSource, timestamp: ts },
    { id: 'soil-moist', labelEn: 'Soil moisture', labelTa: 'மண் ஈரப்பதம்', value: input.soilMoisturePct, unit: '%', status: input.soilMoisturePct !== null ? 'OK' : 'MISSING', source: input.isSimulated ? 'Simulated Soil Probe' : input.dataSource, timestamp: ts },
    { id: 'river-lvl', labelEn: 'Stream / river level', labelTa: 'ஆற்று / ஓடை நீர்மட்டம்', value: input.riverLevelM, unit: 'm', status: input.riverLevelM !== null ? 'OK' : 'MISSING', source: input.isSimulated ? 'Simulated Gauge' : 'Reference/Sensor', timestamp: ts },
    { id: 'rise-rate', labelEn: 'Rate of water-level rise', labelTa: 'நீர்மட்ட உயர்வு வேகம்', value: input.waterLevelRiseRateMPerH, unit: 'm/h', status: input.waterLevelRiseRateMPerH !== null ? 'OK' : 'MISSING', source: input.isSimulated ? 'Derived Rate' : 'Reference/Sensor', timestamp: ts },
    { id: 'slope', labelEn: 'Terrain slope', labelTa: 'நிலச் சரிவு', value: input.slopeDegrees, unit: '°', status: input.slopeDegrees !== null ? 'OK' : 'MISSING', source: 'Copernicus DEM (ref)', timestamp: ts },
    { id: 'elevation', labelEn: 'Elevation', labelTa: 'உயரம்', value: input.elevationM, unit: 'm', status: input.elevationM !== null ? 'OK' : 'MISSING', source: 'Open-Meteo / DEM', timestamp: ts },
  ];
  for (const r of readings) {
    if (r.status === 'MISSING') {
      missingEn.push(r.labelEn);
      missingTa.push(r.labelTa);
    }
  }

  const weighted = computeWeightedScore([
    { score: rainIntScore, weight: 22 },
    { score: cumRainScore, weight: 18 },
    { score: soilScore, weight: 15 },
    { score: riverRatioScore, weight: 18 },
    { score: riseRateScore, weight: 12 },
    { score: slopeScore, weight: 8 },
    { score: catchmentScore, weight: 7 },
  ]);

  const flashFloodScore = weighted.score;
  const streamOverflow = computeWeightedScore([
    { score: riverRatioScore, weight: 40 },
    { score: riseRateScore, weight: 30 },
    { score: rainIntScore, weight: 20 },
    { score: catchmentScore, weight: 10 },
  ]).score;
  const landslideScore = computeWeightedScore([
    { score: soilScore, weight: 35 },
    { score: cumRainScore, weight: 28 },
    { score: slopeScore, weight: 25 },
    { score: rainIntScore, weight: 12 },
  ]).score;

  const category = categorizeScore(flashFloodScore);
  const confidencePct = Math.round(weighted.coverageRatio * (input.isSimulated ? 68 : 90));
  const escalationLevel: 0 | 1 | 2 | 3 =
    flashFloodScore === null ? 0 : flashFloodScore >= 75 ? 3 : flashFloodScore >= 55 ? 2 : flashFloodScore >= 30 ? 1 : 0;

  return {
    environment: 'hilly',
    modelVersion: 'hilly-engine-v2.0',
    score: flashFloodScore,
    category,
    confidencePct,
    isExperimental: true,
    dataSource: input.dataSource,
    dataFreshness: input.isSimulated ? 'simulated' : 'fresh',
    timestamp: ts,
    sensorReadings: readings,
    contributingFactors: [
      { id: 'rain-int', labelEn: 'Rainfall intensity', labelTa: 'மழைத் தீவிரம்', score: rainIntScore !== null ? Math.round(rainIntScore) : null, weightPct: 22, valueText: input.rainfallIntensityMmH !== null ? `${input.rainfallIntensityMmH.toFixed(1)} mm/h` : 'Missing', status: input.rainfallIntensityMmH !== null ? 'OK' : 'MISSING' },
      { id: 'rain-24h', labelEn: 'Cumulative rainfall', labelTa: 'மொத்த மழை (24ம)', score: cumRainScore !== null ? Math.round(cumRainScore) : null, weightPct: 18, valueText: input.cumulativeRainfall24hMm !== null ? `${input.cumulativeRainfall24hMm.toFixed(1)} mm` : 'Missing', status: input.cumulativeRainfall24hMm !== null ? 'OK' : 'MISSING' },
      { id: 'soil-moist', labelEn: 'Soil moisture', labelTa: 'மண் ஈரப்பதம்', score: soilScore !== null ? Math.round(soilScore) : null, weightPct: 15, valueText: input.soilMoisturePct !== null ? `${Math.round(input.soilMoisturePct)}%` : 'Missing', status: input.soilMoisturePct !== null ? 'OK' : 'MISSING' },
      { id: 'river-lvl', labelEn: 'River/stream level', labelTa: 'ஆற்று நீர்மட்டம்', score: riverRatioScore !== null ? Math.round(riverRatioScore) : null, weightPct: 18, valueText: input.riverLevelM !== null ? `${input.riverLevelM.toFixed(2)} m` : 'Missing', status: input.riverLevelM !== null ? 'OK' : 'MISSING' },
      { id: 'rise-rate', labelEn: 'Water rise rate', labelTa: 'நீர்மட்ட உயர்வு வேகம்', score: riseRateScore !== null ? Math.round(riseRateScore) : null, weightPct: 12, valueText: input.waterLevelRiseRateMPerH !== null ? `${input.waterLevelRiseRateMPerH.toFixed(2)} m/h` : 'Missing', status: input.waterLevelRiseRateMPerH !== null ? 'OK' : 'MISSING' },
      { id: 'slope', labelEn: 'Slope & catchment', labelTa: 'சரிவு & நீர்ப்பிடிப்பு', score: slopeScore !== null ? Math.round(slopeScore) : null, weightPct: 15, valueText: input.slopeDegrees !== null ? `${input.slopeDegrees}°` : 'Missing', status: input.slopeDegrees !== null ? 'OK' : 'MISSING' },
    ],
    subHazards: [
      { id: 'flash-flood', labelEn: 'Flash flood risk', labelTa: 'திடீர் வெள்ள அபாயம்', score: flashFloodScore, category },
      { id: 'stream-overflow', labelEn: 'Sudden stream overflow', labelTa: 'ஓடை நீர் பெருக்க அபாயம்', score: streamOverflow, category: categorizeScore(streamOverflow) },
      { id: 'landslide', labelEn: 'Landslide risk indicator', labelTa: 'மண் சரிவு அபாயக் குறியீடு', score: landslideScore, category: categorizeScore(landslideScore) },
    ],
    missingIndicatorsEn: missingEn,
    missingIndicatorsTa: missingTa,
    sirenRecommended: flashFloodScore !== null && flashFloodScore >= config.sirenScoreThreshold,
    escalationLevel,
    summaryEn:
      flashFloodScore === null
        ? 'Insufficient valid sensor and weather readings to calculate a reliable hilly flash-flood score.'
        : `Experimental hilly risk score is ${flashFloodScore}/100 (${category}). Missing readings are excluded from weighting rather than treated as zero.`,
    summaryTa:
      flashFloodScore === null
        ? 'மலைப்பகுதி திடீர் வெள்ள மதிப்பீட்டிற்குப் போதுமான தரவுகள் இல்லை.'
        : `சோதனை மலைப்பகுதி அபாய மதிப்பெண் ${flashFloodScore}/100 (${category}). கிடைக்காத தரவுகள் பூஜ்ஜியமாகக் கருதப்படவில்லை.`,
    disclaimerEn: 'Experimental multi-hazard estimate — not an officially validated evacuation instruction.',
    disclaimerTa: 'சோதனைப் பல்வகை அபாய மதிப்பீடு — இது அதிகாரப்பூர்வ வெளியேற்ற ஆணை அல்ல.',
  };
}

// ---------------------------------------------------------------------------
// 2. COASTAL & SEASIDE FLOOD RISK ENGINE
// ---------------------------------------------------------------------------
export interface CoastalEngineInput {
  rainfallIntensityMmH: number | null;
  seaLevelMslM: number | null;
  tideLevelM: number | null;
  stormSurgeM: number | null;
  waveHeightM: number | null;
  coastalWaterLevelM: number | null;
  lowLyingExposurePct: number | null;
  surgeThresholdM: number | null;
  dataSource: string;
  timestamp: string | null;
  isSimulated?: boolean;
}

export interface CoastalEngineConfig {
  rainfallThresholdMmH: number;
  waveAlertM: number;
  sirenScoreThreshold: number;
}

export const DEFAULT_COASTAL_CONFIG: CoastalEngineConfig = {
  rainfallThresholdMmH: 20,
  waveAlertM: 3.0,
  sirenScoreThreshold: 72,
};

export function evaluateCoastalFlood(
  input: CoastalEngineInput,
  config: CoastalEngineConfig = DEFAULT_COASTAL_CONFIG,
): MultiHazardEvaluation {
  const ts = input.timestamp ?? new Date().toISOString();
  const rainScore =
    input.rainfallIntensityMmH !== null
      ? clamp((input.rainfallIntensityMmH / config.rainfallThresholdMmH) * 100, 0, 100)
      : null;
  const surgeThresh = input.surgeThresholdM && input.surgeThresholdM > 0 ? input.surgeThresholdM : 1.8;
  const seaLevelScore =
    input.seaLevelMslM !== null ? clamp(((input.seaLevelMslM + 0.5) / (surgeThresh + 0.5)) * 100, 0, 100) : null;
  const tideScore =
    input.tideLevelM !== null ? clamp((input.tideLevelM / 2.4) * 100, 0, 100) : null;
  const surgeScore =
    input.stormSurgeM !== null ? clamp((input.stormSurgeM / surgeThresh) * 100, 0, 100) : null;
  const waveScore =
    input.waveHeightM !== null ? clamp((input.waveHeightM / config.waveAlertM) * 100, 0, 100) : null;
  const coastalLvlScore =
    input.coastalWaterLevelM !== null
      ? clamp((input.coastalWaterLevelM / (surgeThresh * 1.1)) * 100, 0, 100)
      : null;
  const exposureScore =
    input.lowLyingExposurePct !== null ? clamp(input.lowLyingExposurePct, 0, 100) : null;

  const readings: SensorReadingItem[] = [
    { id: 'c-rain', labelEn: 'Rainfall intensity', labelTa: 'மழைத் தீவிரம்', value: input.rainfallIntensityMmH, unit: 'mm/h', status: input.rainfallIntensityMmH !== null ? 'OK' : 'MISSING', source: 'Open-Meteo Forecast', timestamp: ts },
    { id: 'c-msl', labelEn: 'Sea level (MSL)', labelTa: 'கடல் மட்டம் (MSL)', value: input.seaLevelMslM, unit: 'm', status: input.seaLevelMslM !== null ? 'OK' : 'MISSING', source: input.dataSource, timestamp: ts },
    { id: 'c-tide', labelEn: 'Tide range / level', labelTa: 'அலை உயர நிலை', value: input.tideLevelM, unit: 'm', status: input.tideLevelM !== null ? 'OK' : 'MISSING', source: input.dataSource, timestamp: ts },
    { id: 'c-surge', labelEn: 'Storm surge forecast', labelTa: 'புயல் அலை முன்னறிவிப்பு', value: input.stormSurgeM, unit: 'm', status: input.stormSurgeM !== null ? 'OK' : 'MISSING', source: input.isSimulated ? 'Simulated Surge Proxy' : 'Marine Proxy', timestamp: ts },
    { id: 'c-wave', labelEn: 'Significant wave height', labelTa: 'அலை உயரம்', value: input.waveHeightM, unit: 'm', status: input.waveHeightM !== null ? 'OK' : 'MISSING', source: input.dataSource, timestamp: ts },
    { id: 'c-lvl', labelEn: 'Coastal water level', labelTa: 'கடற்கரை நீர்மட்டம்', value: input.coastalWaterLevelM, unit: 'm', status: input.coastalWaterLevelM !== null ? 'OK' : 'MISSING', source: input.dataSource, timestamp: ts },
    { id: 'c-exp', labelEn: 'Low-lying settlement exposure', labelTa: 'தாழ்வான குடியிருப்பு பாதிப்பு', value: input.lowLyingExposurePct, unit: '%', status: input.lowLyingExposurePct !== null ? 'OK' : 'MISSING', source: 'Copernicus DEM (ref)', timestamp: ts },
  ];

  const missingEn = readings.filter((r) => r.status === 'MISSING').map((r) => r.labelEn);
  const missingTa = readings.filter((r) => r.status === 'MISSING').map((r) => r.labelTa);

  const weighted = computeWeightedScore([
    { score: rainScore, weight: 20 },
    { score: seaLevelScore, weight: 18 },
    { score: tideScore, weight: 15 },
    { score: surgeScore, weight: 20 },
    { score: waveScore, weight: 10 },
    { score: coastalLvlScore, weight: 9 },
    { score: exposureScore, weight: 8 },
  ]);

  const tidalRisk = computeWeightedScore([
    { score: tideScore, weight: 50 },
    { score: seaLevelScore, weight: 30 },
    { score: exposureScore, weight: 20 },
  ]).score;
  const heavyRainRisk = computeWeightedScore([
    { score: rainScore, weight: 70 },
    { score: exposureScore, weight: 30 },
  ]).score;
  const surgeRisk = computeWeightedScore([
    { score: surgeScore, weight: 50 },
    { score: waveScore, weight: 30 },
    { score: exposureScore, weight: 20 },
  ]).score;

  const overall = weighted.score;
  const category = categorizeScore(overall);
  const confidencePct = Math.round(weighted.coverageRatio * (input.isSimulated ? 65 : 88));
  const escalationLevel: 0 | 1 | 2 | 3 =
    overall === null ? 0 : overall >= 75 ? 3 : overall >= 55 ? 2 : overall >= 30 ? 1 : 0;

  return {
    environment: 'coastal',
    modelVersion: 'coastal-engine-v2.0',
    score: overall,
    category,
    confidencePct,
    isExperimental: true,
    dataSource: input.dataSource,
    dataFreshness: input.isSimulated ? 'simulated' : 'fresh',
    timestamp: ts,
    sensorReadings: readings,
    contributingFactors: [
      { id: 'c-rain', labelEn: 'Rainfall intensity', labelTa: 'மழைத் தீவிரம்', score: rainScore !== null ? Math.round(rainScore) : null, weightPct: 20, valueText: input.rainfallIntensityMmH !== null ? `${input.rainfallIntensityMmH.toFixed(1)} mm/h` : 'Missing', status: input.rainfallIntensityMmH !== null ? 'OK' : 'MISSING' },
      { id: 'c-msl', labelEn: 'Sea level (MSL)', labelTa: 'கடல் மட்டம்', score: seaLevelScore !== null ? Math.round(seaLevelScore) : null, weightPct: 18, valueText: input.seaLevelMslM !== null ? `${input.seaLevelMslM.toFixed(2)} m` : 'Missing', status: input.seaLevelMslM !== null ? 'OK' : 'MISSING' },
      { id: 'c-tide', labelEn: 'Tide level', labelTa: 'அலை உயரம்', score: tideScore !== null ? Math.round(tideScore) : null, weightPct: 15, valueText: input.tideLevelM !== null ? `${input.tideLevelM.toFixed(2)} m` : 'Missing', status: input.tideLevelM !== null ? 'OK' : 'MISSING' },
      { id: 'c-surge', labelEn: 'Storm surge proxy', labelTa: 'புயல் அலை', score: surgeScore !== null ? Math.round(surgeScore) : null, weightPct: 20, valueText: input.stormSurgeM !== null ? `${input.stormSurgeM.toFixed(2)} m` : 'Missing', status: input.stormSurgeM !== null ? 'OK' : 'MISSING' },
      { id: 'c-wave', labelEn: 'Wave height', labelTa: 'அலை உயரம்', score: waveScore !== null ? Math.round(waveScore) : null, weightPct: 10, valueText: input.waveHeightM !== null ? `${input.waveHeightM.toFixed(2)} m` : 'Missing', status: input.waveHeightM !== null ? 'OK' : 'MISSING' },
      { id: 'c-exp', labelEn: 'Settlement exposure', labelTa: 'குடியிருப்பு பாதிப்பு', score: exposureScore !== null ? Math.round(exposureScore) : null, weightPct: 17, valueText: input.lowLyingExposurePct !== null ? `${Math.round(input.lowLyingExposurePct)}%` : 'Missing', status: input.lowLyingExposurePct !== null ? 'OK' : 'MISSING' },
    ],
    subHazards: [
      { id: 'coastal-flood', labelEn: 'Coastal flooding risk', labelTa: 'கடற்கரை வெள்ள அபாயம்', score: overall, category },
      { id: 'tidal-flood', labelEn: 'Tidal flooding risk', labelTa: 'அலை வெள்ள அபாயம்', score: tidalRisk, category: categorizeScore(tidalRisk) },
      { id: 'heavy-rain-flood', labelEn: 'Heavy rainfall flooding', labelTa: 'கனமழை வெள்ள அபாயம்', score: heavyRainRisk, category: categorizeScore(heavyRainRisk) },
      { id: 'storm-surge', labelEn: 'Storm surge exposure', labelTa: 'புயல் அலை பாதிப்பு', score: surgeRisk, category: categorizeScore(surgeRisk) },
    ],
    missingIndicatorsEn: missingEn,
    missingIndicatorsTa: missingTa,
    sirenRecommended: overall !== null && overall >= config.sirenScoreThreshold,
    escalationLevel,
    summaryEn:
      overall === null
        ? 'Insufficient marine and rainfall readings to compute a coastal flood risk score.'
        : `Experimental coastal risk score is ${overall}/100 (${category}). Always verify cyclone/surge bulletins with official agencies.`,
    summaryTa:
      overall === null
        ? 'கடற்கரை வெள்ள மதிப்பீட்டிற்குப் போதுமான கடல்/மழை தரவுகள் இல்லை.'
        : `சோதனை கடற்கரை அபாய மதிப்பெண் ${overall}/100 (${category}). அதிகாரப்பூர்வ புயல் எச்சரிக்கைகளைச் சரிபார்க்கவும்.`,
    disclaimerEn: 'Experimental coastal estimate using Open-Meteo Marine proxy data — not an official storm surge warning.',
    disclaimerTa: 'சோதனை கடற்கரை மதிப்பீடு மட்டுமே — இது அதிகாரப்பூர்வ புயல் எச்சரிக்கை அல்ல.',
  };
}

// ---------------------------------------------------------------------------
// 3. REMOTE LOCAL MONITORING ENGINE (ESP32 + LoRa + SD Card Offline Node)
// ---------------------------------------------------------------------------
export interface RemoteEngineInput {
  nodeId: string;
  rainfallMmH: number | null;
  waterLevelM: number | null;
  waterAlertThresholdM: number;
  soilMoisturePct: number | null;
  batteryPct: number | null;
  solarCharging: boolean | null;
  rssiDbm: number | null;
  lastSeenIso: string | null;
  disconnectTimeoutMinutes?: number;
  isSimulated?: boolean;
}

export function evaluateRemoteLocal(input: RemoteEngineInput): MultiHazardEvaluation {
  const timeoutMs = (input.disconnectTimeoutMinutes ?? 15) * 60_000;
  const ageMs = input.lastSeenIso ? Date.now() - Date.parse(input.lastSeenIso) : Number.POSITIVE_INFINITY;
  const isDisconnected = !input.lastSeenIso || Number.isNaN(ageMs) || ageMs > timeoutMs;
  const isStale = !isDisconnected && ageMs > 5 * 60_000;

  const rainScore =
    input.rainfallMmH !== null ? clamp((input.rainfallMmH / 22) * 100, 0, 100) : null;
  const waterScore =
    input.waterLevelM !== null
      ? clamp((input.waterLevelM / Math.max(0.5, input.waterAlertThresholdM)) * 100, 0, 100)
      : null;
  const soilScore =
    input.soilMoisturePct !== null
      ? clamp(((input.soilMoisturePct - 25) / 70) * 100, 0, 100)
      : null;

  const sensorStatus = (val: number | null): ReadingStatus => {
    if (val === null) return 'MISSING';
    if (isDisconnected) return 'DISCONNECTED';
    if (isStale) return 'STALE';
    return 'OK';
  };

  const readings: SensorReadingItem[] = [
    { id: 'r-rain', labelEn: 'LoRa tipping-bucket rain', labelTa: 'LoRa மழை உணரி', value: input.rainfallMmH, unit: 'mm/h', status: sensorStatus(input.rainfallMmH), source: `${input.nodeId} (${input.isSimulated ? 'Simulated' : 'LoRa'})`, timestamp: input.lastSeenIso },
    { id: 'r-water', labelEn: 'Ultrasonic water level', labelTa: 'அல்ட்ராசோனிக் நீர்மட்டம்', value: input.waterLevelM, unit: 'm', status: sensorStatus(input.waterLevelM), source: `${input.nodeId} (${input.isSimulated ? 'Simulated' : 'LoRa'})`, timestamp: input.lastSeenIso },
    { id: 'r-soil', labelEn: 'Capacitive soil moisture', labelTa: 'மண் ஈரப்பத உணரி', value: input.soilMoisturePct, unit: '%', status: sensorStatus(input.soilMoisturePct), source: `${input.nodeId} (${input.isSimulated ? 'Simulated' : 'LoRa'})`, timestamp: input.lastSeenIso },
    { id: 'r-batt', labelEn: 'Solar battery charge', labelTa: 'சூரிய மின்கல நிலை', value: input.batteryPct, unit: '%', status: sensorStatus(input.batteryPct), source: input.nodeId, timestamp: input.lastSeenIso },
    { id: 'r-rssi', labelEn: 'LoRa signal (RSSI)', labelTa: 'LoRa சிக்னல் (RSSI)', value: input.rssiDbm, unit: 'dBm', status: sensorStatus(input.rssiDbm), source: 'LoRa Gateway', timestamp: input.lastSeenIso },
  ];

  const missingEn = readings
    .filter((r) => r.status === 'MISSING' || r.status === 'DISCONNECTED')
    .map((r) => `${r.labelEn} (${r.status})`);
  const missingTa = readings
    .filter((r) => r.status === 'MISSING' || r.status === 'DISCONNECTED')
    .map((r) => `${r.labelTa} (${r.status})`);

  const weighted = computeWeightedScore([
    { score: rainScore, weight: 35 },
    { score: waterScore, weight: 45 },
    { score: soilScore, weight: 20 },
  ]);

  const localScore = isDisconnected ? null : weighted.score;
  const category = categorizeScore(localScore);
  const confidencePct = isDisconnected ? 0 : Math.round(weighted.coverageRatio * (isStale ? 60 : input.isSimulated ? 75 : 92));
  const escalationLevel: 0 | 1 | 2 | 3 =
    localScore === null ? 0 : localScore >= 75 ? 3 : localScore >= 55 ? 2 : localScore >= 30 ? 1 : 0;

  return {
    environment: 'remote',
    modelVersion: 'remote-lora-v2.0',
    score: localScore,
    category,
    confidencePct,
    isExperimental: true,
    dataSource: input.isSimulated ? `ESP32/LoRa Simulator (${input.nodeId})` : `ESP32/LoRa Node (${input.nodeId})`,
    dataFreshness: isDisconnected ? 'disconnected' : isStale ? 'stale' : input.isSimulated ? 'simulated' : 'offline',
    timestamp: input.lastSeenIso ?? new Date().toISOString(),
    sensorReadings: readings,
    contributingFactors: [
      { id: 'r-rain', labelEn: 'Local rainfall gauge', labelTa: 'உள்ளூர் மழைமானி', score: rainScore !== null ? Math.round(rainScore) : null, weightPct: 35, valueText: input.rainfallMmH !== null ? `${input.rainfallMmH.toFixed(1)} mm/h` : 'Missing', status: sensorStatus(input.rainfallMmH) },
      { id: 'r-water', labelEn: 'Stream water sensor', labelTa: 'நீர்மட்ட உணரி', score: waterScore !== null ? Math.round(waterScore) : null, weightPct: 45, valueText: input.waterLevelM !== null ? `${input.waterLevelM.toFixed(2)} m` : 'Missing', status: sensorStatus(input.waterLevelM) },
      { id: 'r-soil', labelEn: 'Soil moisture probe', labelTa: 'மண் ஈரப்பத உணரி', score: soilScore !== null ? Math.round(soilScore) : null, weightPct: 20, valueText: input.soilMoisturePct !== null ? `${Math.round(input.soilMoisturePct)}%` : 'Missing', status: sensorStatus(input.soilMoisturePct) },
    ],
    subHazards: [
      { id: 'local-flood', labelEn: 'Local flash flood score', labelTa: 'உள்ளூர் திடீர் வெள்ள மதிப்பு', score: localScore, category },
      { id: 'stream-surge', labelEn: 'Stream level alert ratio', labelTa: 'ஓடை நீர்மட்ட விகிதம்', score: isDisconnected || waterScore === null ? null : Math.round(waterScore), category: categorizeScore(isDisconnected ? null : waterScore) },
    ],
    missingIndicatorsEn: missingEn,
    missingIndicatorsTa: missingTa,
    sirenRecommended: localScore !== null && localScore >= 70,
    escalationLevel,
    summaryEn: isDisconnected
      ? `Node ${input.nodeId} appears disconnected — last communication exceeded ${input.disconnectTimeoutMinutes ?? 15} min. No missing reading is treated as zero.`
      : `Offline node ${input.nodeId} local risk score: ${localScore ?? 'Insufficient data'}${localScore !== null ? '/100' : ''} (${category}). Stored on SD card for sync.`,
    summaryTa: isDisconnected
      ? `முனை ${input.nodeId} இணைப்புத் துண்டிக்கப்பட்டதாகத் தெரிகிறது. கிடைக்காத அளவு பூஜ்ஜியமாகக் கருதப்படவில்லை.`
      : `ஆஃப்லைன் முனை ${input.nodeId} உள்ளூர் அபாய மதிப்பெண்: ${localScore ?? 'போதுமான தரவு இல்லை'} (${category}).`,
    disclaimerEn: 'Experimental local node calculation — does not replace official civil defense evacuation orders.',
    disclaimerTa: 'சோதனை உள்ளூர் கணக்கீடு — அதிகாரப்பூர்வ வெளியேற்ற உத்தரவுகளுக்கு மாற்றாகாது.',
  };
}
