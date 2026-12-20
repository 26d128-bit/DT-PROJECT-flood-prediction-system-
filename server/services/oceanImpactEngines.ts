import { categorizeScore, type HazardRiskCategory } from './multiHazardEngines.ts';

export type DataClassification =
  | 'OBSERVED'
  | 'FORECAST'
  | 'EXPERIMENTAL_ESTIMATE'
  | 'OFFICIAL_WARNING';

export interface OceanModelResult {
  modelId: 'ocean-coastal-flood' | 'ocean-inland-flash-flood' | 'mountain-river-flood';
  titleEn: string;
  titleTa: string;
  classification: DataClassification;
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
  classification: DataClassification;
  detailEn: string;
  detailTa: string;
}

export interface OceanToLandAnalysis {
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
}

function clamp(v: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, v));
}

function scoreItems(
  items: Array<{ score: number | null; weight: number }>,
): { score: number | null; coverage: number } {
  let wTotal = 0;
  let wAvail = 0;
  let sum = 0;
  for (const it of items) {
    wTotal += it.weight;
    if (it.score !== null && Number.isFinite(it.score)) {
      wAvail += it.weight;
      sum += it.score * it.weight;
    }
  }
  if (wTotal === 0 || wAvail / wTotal < 0.3) {
    return { score: null, coverage: 0 };
  }
  return { score: Math.round(clamp(sum / wAvail)), coverage: wAvail / wTotal };
}

/**
 * MODEL A — Ocean-related Coastal Flooding (SEPARATE model)
 * Missing readings remain strictly null and are NEVER coerced to zero.
 */
export function evaluateOceanCoastalFlood(input: {
  waveHeightM: number | null;
  seaLevelAnomalyM: number | null;
  coastalRainMm: number | null;
  oceanWindKmh: number | null;
  pressureHpa: number | null;
  lowLyingExposurePct: number | null;
}): OceanModelResult {
  const missing: string[] = [];
  const waveScore = input.waveHeightM !== null ? clamp((input.waveHeightM / 4.5) * 100) : null;
  if (waveScore === null) missing.push('Wave height');
  const slaScore = input.seaLevelAnomalyM !== null ? clamp(((Math.max(0, input.seaLevelAnomalyM) / 1.4) * 100)) : null;
  if (slaScore === null) missing.push('Sea-level anomaly');
  const rainScore = input.coastalRainMm !== null ? clamp((input.coastalRainMm / 35) * 100) : null;
  if (rainScore === null) missing.push('Coastal rainfall');
  const windScore = input.oceanWindKmh !== null ? clamp((input.oceanWindKmh / 90) * 100) : null;
  if (windScore === null) missing.push('Ocean surface wind');
  const pressScore = input.pressureHpa !== null ? clamp(((1016 - input.pressureHpa) / 36) * 100) : null;
  if (pressScore === null) missing.push('Atmospheric pressure');
  const expScore = input.lowLyingExposurePct !== null ? clamp(input.lowLyingExposurePct) : null;

  const res = scoreItems([
    { score: waveScore, weight: 0.25 },
    { score: slaScore, weight: 0.22 },
    { score: pressScore, weight: 0.18 },
    { score: windScore, weight: 0.15 },
    { score: rainScore, weight: 0.12 },
    { score: expScore, weight: 0.08 },
  ]);
  const category = categorizeScore(res.score);
  return {
    modelId: 'ocean-coastal-flood',
    titleEn: 'Model A — Ocean Coastal Flooding',
    titleTa: 'மாதிரி A — கடற்கரை வெள்ள அபாயம்',
    classification: 'EXPERIMENTAL_ESTIMATE',
    score: res.score,
    category,
    confidencePct: Math.round(res.coverage * 90),
    missingInputs: missing,
    factors: [
      { labelEn: 'Wave Height', labelTa: 'அலை உயரம்', valueText: input.waveHeightM !== null ? `${input.waveHeightM} m` : 'Missing', score: waveScore !== null ? Math.round(waveScore) : null, weightPct: 25 },
      { labelEn: 'Sea-Level Anomaly (MSL)', labelTa: 'கடல் மட்ட உயர்வு', valueText: input.seaLevelAnomalyM !== null ? `${input.seaLevelAnomalyM} m` : 'Missing', score: slaScore !== null ? Math.round(slaScore) : null, weightPct: 22 },
      { labelEn: 'Surface Pressure Drop', labelTa: 'காற்றழுத்தத் தாழ்வு', valueText: input.pressureHpa !== null ? `${input.pressureHpa} hPa` : 'Missing', score: pressScore !== null ? Math.round(pressScore) : null, weightPct: 18 },
      { labelEn: 'Ocean Surface Wind', labelTa: 'கடல் மேற்பரப்பு காற்று', valueText: input.oceanWindKmh !== null ? `${input.oceanWindKmh} km/h` : 'Missing', score: windScore !== null ? Math.round(windScore) : null, weightPct: 15 },
      { labelEn: 'Coastal Rainfall', labelTa: 'கடற்கரை மழை', valueText: input.coastalRainMm !== null ? `${input.coastalRainMm} mm` : 'Missing', score: rainScore !== null ? Math.round(rainScore) : null, weightPct: 12 },
    ],
    summaryEn:
      res.score === null
        ? 'Insufficient marine/weather inputs for coastal flood estimate.'
        : `Experimental coastal surge & tide exposure estimate: ${res.score}/100 (${category}). Check INCOIS/IMD for official warnings.`,
    summaryTa:
      res.score === null
        ? 'கடற்கரை வெள்ள மதிப்பீட்டிற்குப் போதுமான தரவு இல்லை.'
        : `கடற்கரை வெள்ள சோதனை மதிப்பு: ${res.score}/100 (${category}). அதிகாரப்பூர்வ INCOIS / IMD எச்சரிக்கையைப் பார்க்கவும்.`,
  };
}

/**
 * MODEL B — Ocean-Storm-Related Inland Flash Flooding (SEPARATE model)
 */
export function evaluateOceanInlandFlashFlood(input: {
  moistureTransportProxy: number | null;
  forecastRain24hMm: number | null;
  currentRainMm: number | null;
  stormDistanceKm: number | null;
  windSpeedKmh: number | null;
}): OceanModelResult {
  const missing: string[] = [];
  const moistScore = input.moistureTransportProxy !== null ? clamp(input.moistureTransportProxy) : null;
  if (moistScore === null) missing.push('Atmospheric moisture transport');
  const rain24Score = input.forecastRain24hMm !== null ? clamp((input.forecastRain24hMm / 120) * 100) : null;
  if (rain24Score === null) missing.push('24h rainfall forecast');
  const rainCurScore = input.currentRainMm !== null ? clamp((input.currentRainMm / 30) * 100) : null;
  const distScore =
    input.stormDistanceKm !== null
      ? clamp((1 - Math.min(input.stormDistanceKm, 1800) / 1800) * 100)
      : null;
  const windScore = input.windSpeedKmh !== null ? clamp((input.windSpeedKmh / 75) * 100) : null;

  const res = scoreItems([
    { score: rain24Score, weight: 0.34 },
    { score: moistScore, weight: 0.24 },
    { score: distScore, weight: 0.20 },
    { score: rainCurScore, weight: 0.12 },
    { score: windScore, weight: 0.10 },
  ]);
  const category = categorizeScore(res.score);
  return {
    modelId: 'ocean-inland-flash-flood',
    titleEn: 'Model B — Ocean-Storm Inland Flash Flood',
    titleTa: 'மாதிரி B — உள்நாட்டு திடீர் வெள்ள அபாயம்',
    classification: 'EXPERIMENTAL_ESTIMATE',
    score: res.score,
    category,
    confidencePct: Math.round(res.coverage * 85),
    missingInputs: missing,
    factors: [
      { labelEn: '24h Expected Rainfall', labelTa: '24 மணி மழை முன்னறிவிப்பு', valueText: input.forecastRain24hMm !== null ? `${input.forecastRain24hMm} mm` : 'Missing', score: rain24Score !== null ? Math.round(rain24Score) : null, weightPct: 34 },
      { labelEn: 'Moisture Transport Index', labelTa: 'ஈரப்பதப் போக்குவரத்து', valueText: input.moistureTransportProxy !== null ? `${input.moistureTransportProxy}/100` : 'Missing', score: moistScore !== null ? Math.round(moistScore) : null, weightPct: 24 },
      { labelEn: 'Storm / Disturbance Proximity', labelTa: 'புயல் அருகமைவு', valueText: input.stormDistanceKm !== null ? `${Math.round(input.stormDistanceKm)} km` : 'No active nearby storm', score: distScore !== null ? Math.round(distScore) : null, weightPct: 20 },
      { labelEn: 'Wind Energy', labelTa: 'காற்று வேகம்', valueText: input.windSpeedKmh !== null ? `${input.windSpeedKmh} km/h` : 'Missing', score: windScore !== null ? Math.round(windScore) : null, weightPct: 10 },
    ],
    summaryEn:
      res.score === null
        ? 'Insufficient rainfall/moisture data for inland flash-flood model.'
        : `Experimental moisture-band inland flash-flood indicator: ${res.score}/100 (${category}).`,
    summaryTa:
      res.score === null
        ? 'உள்நாட்டு திடீர் வெள்ள மதிப்பீட்டிற்குத் தரவு போதாது.'
        : `உள்நாட்டு திடீர் வெள்ள சோதனை மதிப்பு: ${res.score}/100 (${category}).`,
  };
}

/**
 * MODEL C — Heavy-Rainfall & River Flooding in Mountainous Regions (SEPARATE model)
 */
export function evaluateMountainRiverFlood(input: {
  riverDischargeM3s: number | null;
  riverDischargeMax4dM3s: number | null;
  soilMoisturePct: number | null;
  cumulativeRain24hMm: number | null;
  elevationM: number | null;
  slopeDegrees: number | null;
}): OceanModelResult {
  const missing: string[] = [];
  const qRatio =
    input.riverDischargeM3s !== null && input.riverDischargeMax4dM3s !== null && input.riverDischargeM3s > 0
      ? Math.min(100, (input.riverDischargeMax4dM3s / Math.max(input.riverDischargeM3s, 0.25)) * 32)
      : input.riverDischargeM3s !== null
        ? clamp(Math.log10(1 + input.riverDischargeM3s) * 42)
        : null;
  if (qRatio === null) missing.push('River discharge (GloFAS)');
  const soilScore = input.soilMoisturePct !== null ? clamp(input.soilMoisturePct) : null;
  if (soilScore === null) missing.push('Soil moisture');
  const rainScore = input.cumulativeRain24hMm !== null ? clamp((input.cumulativeRain24hMm / 100) * 100) : null;
  if (rainScore === null) missing.push('Cumulative catchment rain');
  const slopeScore = input.slopeDegrees !== null ? clamp((input.slopeDegrees / 45) * 100) : null;

  const res = scoreItems([
    { score: rainScore, weight: 0.34 },
    { score: qRatio, weight: 0.28 },
    { score: soilScore, weight: 0.24 },
    { score: slopeScore, weight: 0.14 },
  ]);
  const category = categorizeScore(res.score);
  return {
    modelId: 'mountain-river-flood',
    titleEn: 'Model C — Mountain & River Basin Flood',
    titleTa: 'மாதிரி C — மலை & ஆற்றுப்படுகை வெள்ளம்',
    classification: 'EXPERIMENTAL_ESTIMATE',
    score: res.score,
    category,
    confidencePct: Math.round(res.coverage * 90),
    missingInputs: missing,
    factors: [
      { labelEn: 'River Discharge (GloFAS)', labelTa: 'ஆற்று நீர் வெளியேற்றம்', valueText: input.riverDischargeM3s !== null ? `${input.riverDischargeM3s} m³/s` : 'Missing', score: qRatio !== null ? Math.round(qRatio) : null, weightPct: 28 },
      { labelEn: 'Soil Saturation', labelTa: 'மண் ஈரப்பதம்', valueText: input.soilMoisturePct !== null ? `${input.soilMoisturePct}%` : 'Missing', score: soilScore !== null ? Math.round(soilScore) : null, weightPct: 24 },
      { labelEn: 'Catchment Rainfall (24h)', labelTa: 'படுகை மழை (24மணி)', valueText: input.cumulativeRain24hMm !== null ? `${input.cumulativeRain24hMm} mm` : 'Missing', score: rainScore !== null ? Math.round(rainScore) : null, weightPct: 34 },
      { labelEn: 'Terrain Slope', labelTa: 'நிலச்சரிவு சாய்வு', valueText: input.slopeDegrees !== null ? `${input.slopeDegrees}°` : 'Not set', score: slopeScore !== null ? Math.round(slopeScore) : null, weightPct: 14 },
    ],
    summaryEn:
      res.score === null
        ? 'Insufficient catchment/hydrology data for mountain river model.'
        : `Experimental mountain catchment & river discharge risk: ${res.score}/100 (${category}).`,
    summaryTa:
      res.score === null
        ? 'மலை ஆற்றுப்படுகை மதிப்பீட்டிற்குப் போதுமான தரவு இல்லை.'
        : `மலை ஆற்றுப்படுகை சோதனை மதிப்பு: ${res.score}/100 (${category}).`,
  };
}

export function buildOceanToLandAnalysis(params: {
  targetName: string;
  lat: number;
  lon: number;
  coastalModel: OceanModelResult;
  inlandModel: OceanModelResult;
  mountainModel: OceanModelResult;
  hasActiveStorm: boolean;
  stormUncertaintyNote?: string;
}): OceanToLandAnalysis {
  const { coastalModel, inlandModel, mountainModel } = params;
  return {
    targetName: params.targetName,
    lat: params.lat,
    lon: params.lon,
    analyzedAt: new Date().toISOString(),
    overallClassification: 'EXPERIMENTAL_ESTIMATE',
    coastalFloodModel: coastalModel,
    inlandFlashFloodModel: inlandModel,
    mountainRiverFloodModel: mountainModel,
    impactedZones: [
      {
        zoneType: 'COASTAL_VILLAGE',
        labelEn: 'Coastal Villages & Ports',
        labelTa: 'கடற்கரை கிராமங்கள்',
        riskCategory: coastalModel.category,
        noteEn: 'Wave run-up, tide and surge proxy monitored via Open-Meteo Marine.',
      },
      {
        zoneType: 'LOW_LYING_COMMUNITY',
        labelEn: 'Low-Lying Communities',
        labelTa: 'தாழ்வான பகுதிகள்',
        riskCategory:
          coastalModel.score !== null && inlandModel.score !== null
            ? categorizeScore(Math.round(coastalModel.score * 0.6 + inlandModel.score * 0.4))
            : coastalModel.category,
        noteEn: 'Drainage backup risk increases when high sea level coincides with rainfall.',
      },
      {
        zoneType: 'RIVER_VALLEY',
        labelEn: 'Downstream River Valleys',
        labelTa: 'ஆற்றுப் பள்ளத்தாக்குகள்',
        riskCategory: mountainModel.category,
        noteEn: 'Monitored via free GloFAS river discharge forecast.',
      },
      {
        zoneType: 'HILLY_REGION',
        labelEn: 'Mountainous & Steep Slopes',
        labelTa: 'மலைப் பகுதிகள்',
        riskCategory: mountainModel.category,
        noteEn: 'Orographic rainfall intensifies stream overflow & slope hazards.',
      },
      {
        zoneType: 'REMOTE_SETTLEMENT',
        labelEn: 'Remote Inland Settlements',
        labelTa: 'தொலைதூர கிராமங்கள்',
        riskCategory: inlandModel.category,
        noteEn: 'Protected via offline IndexedDB cache & synthesized local siren.',
      },
    ],
    timeline: [
      {
        phase: 'NOW',
        windowLabelEn: 'Current Observations (0h)',
        windowLabelTa: 'தற்போதைய கண்காணிப்பு (0மணி)',
        classification: 'OBSERVED',
        detailEn: 'Live marine wave height, SST, surface pressure, wind and rainfall snapshots.',
        detailTa: 'நேரலை அலை உயரம், கடல் வெப்பம், காற்றழுத்தம் மற்றும் மழை.',
      },
      {
        phase: 'SHORT_TERM',
        windowLabelEn: 'Short-Term Window (0–24h)',
        windowLabelTa: 'குறுகிய கால முன்னறிவிப்பு (0–24மணி)',
        classification: 'FORECAST',
        detailEn: 'Moisture bands & rainfall progression from Open-Meteo Forecast (no exact flood minute invented).',
        detailTa: 'அடுத்த 24 மணி நேர மழை & ஈரப்பத நகர்வு முன்னறிவிப்பு.',
      },
      {
        phase: 'MEDIUM_RANGE',
        windowLabelEn: 'Medium-Range Window (24–96h)',
        windowLabelTa: 'நடுத்தர கால முன்னறிவிப்பு (24–96மணி)',
        classification: 'FORECAST',
        detailEn: '4-day GloFAS river discharge trend & coastal sea-level forecast.',
        detailTa: '4 நாள் GloFAS ஆற்று நீர் வெளியேற்றம் & கடல் மட்ட போக்கு.',
      },
      {
        phase: 'UNCERTAINTY',
        windowLabelEn: params.hasActiveStorm ? 'Official Forecast Cone & Uncertainty' : 'Model Uncertainty',
        windowLabelTa: 'முன்னறிவிப்பு நிச்சயமற்ற நிலை',
        classification: params.hasActiveStorm ? 'OFFICIAL_WARNING' : 'EXPERIMENTAL_ESTIMATE',
        detailEn:
          params.stormUncertaintyNote ||
          'Track and rainfall timing always carry forecast spread. Verify official landfall windows with IMD, INCOIS, or NOAA NHC.',
        detailTa:
          'புயல் பாதை மற்றும் மழை நேரத்தில் நிச்சயமற்ற நிலை இருக்கும். அதிகாரப்பூர்வ IMD / INCOIS / NOAA அறிவிப்பைப் பின்பற்றவும்.',
      },
    ],
    disclaimerEn:
      'Experimental multi-model estimate only. Does not replace official meteorological warnings or evacuation orders (IMD / INCOIS / NOAA NHC / 1077).',
    disclaimerTa:
      'சோதனை மதிப்பீடு மட்டுமே. அதிகாரப்பூர்வ வானிலை எச்சரிக்கைகள் மற்றும் வெளியேற்ற உத்தரவுகளுக்கு (IMD / INCOIS / 1077) மாற்றாகாது.',
  };
}
