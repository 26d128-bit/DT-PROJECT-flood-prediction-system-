import type { ServerHillLocation } from '../data/hillData.ts';
import type { UnifiedWeatherPayload } from './weatherService.ts';

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export interface FloodRiskFactor {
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

export interface FloodPredictionResult {
  id: string;
  locationId: string;
  locationName: string;
  lat: number;
  lon: number;
  score: number; // 0-100
  level: RiskLevel;
  modelVersion: string;
  modelType: 'rule-based-v1';
  isSimulatedModel: true;
  disclaimerEn: string;
  disclaimerTa: string;
  weatherSource: UnifiedWeatherPayload['source'];
  weatherIsSimulated: boolean;
  elevationM: number;
  rainfallMm: number;
  historical24hRainMm: number;
  computedAt: string;
  factors: FloodRiskFactor[];
  forecastTimeline: Array<{
    label: string;
    score: number;
    level: RiskLevel;
    rainfallMm: number;
  }>;
  summaryEn: string;
  summaryTa: string;
  recommendedActionsEn: string[];
  recommendedActionsTa: string[];
  historicalContextEn: string;
  historicalContextTa: string;
}

/**
 * Pluggable interface so a trained machine-learning model (e.g., ONNX/Python microservice)
 * can be swapped in later without changing API routes or frontend contracts.
 */
export interface FloodRiskModel {
  readonly version: string;
  predict(weather: UnifiedWeatherPayload, location: ServerHillLocation): FloodPredictionResult;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function classifyRisk(score: number): RiskLevel {
  if (score >= 65) return 'HIGH';
  if (score >= 35) return 'MEDIUM';
  return 'LOW';
}

export class RuleBasedHillFloodModel implements FloodRiskModel {
  readonly version = 'rule-based-v1.0-demo';

  predict(weather: UnifiedWeatherPayload, location: ServerHillLocation): FloodPredictionResult {
    const currentRain = Math.max(weather.current.rainMm, weather.current.precipitationMm);
    const intensityPeak = weather.peakHourlyIntensityMm;
    const past24 = weather.historical24hRainMm;
    const past48 = weather.historical48hRainMm;
    const next6 = weather.next6hRainMm;
    const next24 = weather.next24hRainMm;
    const humidity = weather.current.humidityPct;
    const elevation = weather.elevationM || location.baselineElevationM;

    const currentRainScore = clamp((currentRain / 20) * 100, 0, 100);
    const intensityScore = clamp((intensityPeak / 25) * 100, 0, 100);
    const antecedentScore = clamp(
      ((past24 * 0.7 + past48 * 0.3) / Math.max(location.historicalWetThresholdMm, 30)) * 100,
      0,
      100,
    );
    const forecastScore = clamp(((next6 * 1.4 + next24 * 0.5) / 55) * 100, 0, 100);

    const elevationBonus = elevation < 900 ? 18 : elevation < 1600 ? 10 : 4;
    const terrainScore = clamp(
      location.slopeRiskFactor * 55 + location.drainageIndex * 30 + elevationBonus,
      15,
      100,
    );
    const saturationScore = clamp(((humidity - 45) / 55) * 100, 0, 100);

    const weighted =
      currentRainScore * 0.18 +
      intensityScore * 0.22 +
      antecedentScore * 0.22 +
      forecastScore * 0.20 +
      terrainScore * 0.13 +
      saturationScore * 0.05;

    const wetMultiplier =
      currentRain + past24 + next6 < 1.5
        ? 0.45
        : currentRain + past24 + next6 < 8
          ? 0.72
          : 1.0;

    const score = Math.round(clamp(weighted * wetMultiplier, 4, 98));
    const level = classifyRisk(score);

    const factors: FloodRiskFactor[] = [
      {
        id: 'current-rain',
        labelEn: 'Current rainfall',
        labelTa: 'தற்போதைய மழைப்பொழிவு',
        score: Math.round(currentRainScore),
        weightPct: 18,
        valueText: `${currentRain.toFixed(1)} mm/h`,
        impact: classifyRisk(currentRainScore),
        detailEn: 'Observed live precipitation rate from the active weather provider.',
        detailTa: 'வானிலை சேவை வழங்கும் தற்போதைய மழை அளவு.',
      },
      {
        id: 'peak-intensity',
        labelEn: 'Peak forecast intensity',
        labelTa: 'உச்ச மழைத் தீவிரம்',
        score: Math.round(intensityScore),
        weightPct: 22,
        valueText: `${intensityPeak.toFixed(1)} mm/h`,
        impact: classifyRisk(intensityScore),
        detailEn: 'Highest projected hourly rainfall burst over the next 12 hours.',
        detailTa: 'அடுத்த 12 மணி நேரத்தில் எதிர்பார்க்கப்படும் அதிகபட்ச மணிநேர மழை.',
      },
      {
        id: 'historical-rain',
        labelEn: 'Historical antecedent rainfall',
        labelTa: 'கடந்தகால மழைத் தேக்கம்',
        score: Math.round(antecedentScore),
        weightPct: 22,
        valueText: `${past24.toFixed(1)} mm / 24h`,
        impact: classifyRisk(antecedentScore),
        detailEn: `Past 48h total: ${past48.toFixed(1)} mm. Saturated slopes accelerate flash runoff.`,
        detailTa: `கடந்த 48 மணி நேர மொத்தம்: ${past48.toFixed(1)} மி.மீ. ஈரமான மண் நீரோட்டத்தை அதிகரிக்கும்.`,
      },
      {
        id: 'forecast-rain',
        labelEn: 'Short-term forecast accumulation',
        labelTa: 'குறுகிய கால முன்னறிவிப்பு மழை',
        score: Math.round(forecastScore),
        weightPct: 20,
        valueText: `${next6.toFixed(1)} mm / 6h`,
        impact: classifyRisk(forecastScore),
        detailEn: `Projected next 24h accumulation: ${next24.toFixed(1)} mm.`,
        detailTa: `அடுத்த 24 மணி நேர எதிர்பார்ப்பு: ${next24.toFixed(1)} மி.மீ.`,
      },
      {
        id: 'terrain',
        labelEn: 'Terrain & elevation profile',
        labelTa: 'நிலப்பரப்பு மற்றும் உயரம்',
        score: Math.round(terrainScore),
        weightPct: 13,
        valueText: `${elevation} m elev.`,
        impact: classifyRisk(terrainScore),
        detailEn: `Slope index ${Math.round(location.slopeRiskFactor * 100)}%, drainage index ${Math.round(location.drainageIndex * 100)}%.`,
        detailTa: `சரிவுக் குறியீடு ${Math.round(location.slopeRiskFactor * 100)}%, வடிகால் குறியீடு ${Math.round(location.drainageIndex * 100)}%.`,
      },
      {
        id: 'humidity',
        labelEn: 'Atmospheric moisture',
        labelTa: 'வளிமண்டல ஈரப்பதம்',
        score: Math.round(saturationScore),
        weightPct: 5,
        valueText: `${Math.round(humidity)}%`,
        impact: classifyRisk(saturationScore),
        detailEn: 'Elevated humidity sustains prolonged cloud cover and rainfall bands.',
        detailTa: 'அதிக ஈரப்பதம் தொடர் மழை மேகங்களை ஆதரிக்கிறது.',
      },
    ];

    const futureHours = weather.hourly.filter((h) => !h.isPast).slice(0, 24);
    const forecastTimeline = [];
    for (let i = 0; i < 6; i++) {
      const slice = futureHours.slice(i * 4, (i + 1) * 4);
      if (!slice.length) break;
      const blockRain = slice.reduce((acc, h) => acc + Math.max(h.rainMm, h.precipitationMm), 0);
      const maxHr = Math.max(...slice.map((h) => Math.max(h.rainMm, h.precipitationMm)));
      const projected = Math.round(
        clamp(
          antecedentScore * 0.25 +
            terrainScore * 0.16 +
            clamp((maxHr / 20) * 100, 0, 100) * 0.30 +
            clamp((blockRain / 25) * 100, 0, 100) * 0.29,
          5,
          98,
        ) * (blockRain + past24 < 1.5 ? 0.5 : blockRain + past24 < 8 ? 0.78 : 1),
      );
      forecastTimeline.push({
        label: slice[0].time.slice(11, 16) || `+${i * 4}h`,
        score: projected,
        level: classifyRisk(projected),
        rainfallMm: Number(blockRain.toFixed(1)),
      });
    }

    const summaryEn =
      level === 'HIGH'
        ? `High estimated flash-flood potential for ${location.name} based on elevated rainfall intensity, antecedent moisture, and steep terrain runoff.`
        : level === 'MEDIUM'
          ? `Moderate estimated flood-risk conditions for ${location.name}. Monitor hourly rain trends before hillside travel.`
          : `Low estimated flash-flood risk for ${location.name}. Current rainfall remains below typical hill runoff thresholds.`;

    const summaryTa =
      level === 'HIGH'
        ? `${location.nameTa} பகுதியில் அதிக மழைத் தீவிரம் மற்றும் மலைச்சரிவு காரணமாக திடீர் வெள்ள அபாயம் அதிகமாக மதிப்பிடப்பட்டுள்ளது.`
        : level === 'MEDIUM'
          ? `${location.nameTa} பகுதியில் மிதமான வெள்ள அபாயம் மதிப்பிடப்பட்டுள்ளது. மலைப்பகுதி பயணத்திற்கு முன் மழையைக் கண்காணிக்கவும்.`
          : `${location.nameTa} பகுதியில் குறைந்த வெள்ள அபாயம் மதிப்பிடப்பட்டுள்ளது. தற்போதைய மழை அளவு சாதாரண நிலையில் உள்ளது.`;

    const recommendedActionsEn =
      level === 'HIGH'
        ? [
            'Avoid steep ghat roads, culverts, and low-lying stream crossings.',
            'Move to higher ground if local water levels rise or official orders are issued.',
            'Verify official updates with IMD and District Disaster Control (1077).',
          ]
        : level === 'MEDIUM'
          ? [
              'Track hourly rainfall forecasts before travelling through valley stretches.',
              'Avoid parking near stream banks or stormwater outlets.',
              'Check alternate ridge routes using the Safest Route Finder.',
            ]
          : [
              'Maintain normal monsoon awareness in hilly terrain.',
              'Note nearby relief shelters and helpline 1077 ahead of severe weather.',
            ];

    const recommendedActionsTa =
      level === 'HIGH'
        ? [
            'செங்குத்தான மலைப்பாதைகள், பாலங்கள் மற்றும் தாழ்வான ஓடைகளைத் தவிர்க்கவும்.',
            'நீர்மட்டம் உயர்ந்தாலோ அதிகாரப்பூர்வ எச்சரிக்கை வந்தாலோ உயரமான இடத்திற்குச் செல்லவும்.',
            'IMD மற்றும் மாவட்ட கட்டுப்பாட்டு அறை (1077) தகவல்களை உறுதிப்படுத்தவும்.',
          ]
        : level === 'MEDIUM'
          ? [
              'மலைப்பகுதி பயணத்திற்கு முன் மணிநேர மழை முன்னறிவிப்பைப் பார்க்கவும்.',
              'ஓடைக் கரைகள் மற்றும் வடிகால் அருகே வாகனங்களை நிறுத்த வேண்டாம்.',
              'பாதுகாப்பான வழி கண்டுபிடிப்பான் மூலம் மாற்றுப் பாதைகளைப் பரிசீலிக்கவும்.',
            ]
          : [
              'பருவமழைக் காலங்களில் வழக்கமான விழிப்புணர்வுடன் இருங்கள்.',
              'அருகிலுள்ள நிவாரண முகாம்கள் மற்றும் 1077 எண்ணை அறிந்து கொள்ளுங்கள்.',
            ];

    return {
      id: `pred-${Date.now()}-${Math.round(Math.random() * 10000)}`,
      locationId: location.id,
      locationName: location.name,
      lat: weather.lat,
      lon: weather.lon,
      score,
      level,
      modelVersion: this.version,
      modelType: 'rule-based-v1',
      isSimulatedModel: true,
      disclaimerEn:
        'Demonstration rule-based software estimate — NOT scientifically validated and NOT an official government flood warning.',
      disclaimerTa:
        'மாதிரி மென்பொருள் மதிப்பீடு மட்டுமே — அறிவியல் ரீதியாகச் சரிபார்க்கப்பட்ட அல்லது அதிகாரப்பூர்வ அரசு எச்சரிக்கை அல்ல.',
      weatherSource: weather.source,
      weatherIsSimulated: weather.isSimulated,
      elevationM: elevation,
      rainfallMm: Number(currentRain.toFixed(1)),
      historical24hRainMm: Number(past24.toFixed(1)),
      computedAt: new Date().toISOString(),
      factors,
      forecastTimeline,
      summaryEn,
      summaryTa,
      recommendedActionsEn,
      recommendedActionsTa,
      historicalContextEn: location.historicalFloodNoteEn,
      historicalContextTa: location.historicalFloodNoteTa,
    };
  }
}

// Active model instance (swap here when integrating a trained ML model)
export const activeFloodModel: FloodRiskModel = new RuleBasedHillFloodModel();
