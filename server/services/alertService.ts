import type { FloodPredictionResult, RiskLevel } from './floodModelService.ts';
import type { UnifiedWeatherPayload } from './weatherService.ts';

export type AlertCategory =
  | 'FLOOD_WARNING'
  | 'HEAVY_RAIN'
  | 'WEATHER_ALERT'
  | 'SEVERE_WEATHER'
  | 'ROUTE_ADVISORY';

export interface ServerAlertRecord {
  id: string;
  userId: string;
  dedupeKey: string;
  locationName: string;
  severity: RiskLevel;
  sourceType: 'ESTIMATED_MODEL' | 'OFFICIAL_REFERENCE';
  category: AlertCategory;
  titleEn: string;
  titleTa: string;
  messageEn: string;
  messageTa: string;
  riskScore: number;
  rainfallMm: number;
  read: boolean;
  createdAt: string;
}

export function buildDedupeKey(
  locationId: string,
  category: AlertCategory,
  severity: RiskLevel,
): string {
  const hourBucket = new Date().toISOString().slice(0, 13); // 1-hour deduplication window
  return `${locationId}:${category}:${severity}:${hourBucket}`.slice(0, 160);
}

/**
 * Generates automatic bilingual software-based alerts when weather/prediction thresholds are exceeded.
 */
export function evaluateAutomaticAlerts(
  userId: string,
  locationName: string,
  locationId: string,
  weather: UnifiedWeatherPayload,
  prediction: FloodPredictionResult,
  thresholds: { heavyRainThresholdMm: number; riskAlertThreshold: number },
): ServerAlertRecord[] {
  const generated: ServerAlertRecord[] = [];
  const rain = Math.max(weather.current.rainMm, weather.current.precipitationMm);

  if (prediction.score >= thresholds.riskAlertThreshold) {
    const category: AlertCategory = prediction.level === 'HIGH' ? 'FLOOD_WARNING' : 'WEATHER_ALERT';
    generated.push({
      id: `auto-${Date.now()}-risk`,
      userId,
      dedupeKey: buildDedupeKey(locationId, category, prediction.level),
      locationName,
      severity: prediction.level,
      sourceType: 'ESTIMATED_MODEL',
      category,
      titleEn: `Estimated ${prediction.level} Flood Risk (${prediction.score}/100) — ${locationName}`.slice(0, 140),
      titleTa: `மதிப்பிடப்பட்ட ${prediction.level === 'HIGH' ? 'அதிக' : 'மிதமான'} வெள்ள அபாயம் (${prediction.score}/100)`.slice(0, 240),
      messageEn: `${prediction.summaryEn} Software estimate only — verify official IMD/1077 alerts.`.slice(0, 700),
      messageTa: `${prediction.summaryTa} மென்பொருள் மதிப்பீடு மட்டுமே — IMD/1077 அதிகாரப்பூர்வ அறிவிப்புகளை உறுதிப்படுத்தவும்.`.slice(0, 1200),
      riskScore: prediction.score,
      rainfallMm: Number(rain.toFixed(1)),
      read: false,
      createdAt: new Date().toISOString(),
    });
  }

  if (rain >= thresholds.heavyRainThresholdMm || weather.peakHourlyIntensityMm >= thresholds.heavyRainThresholdMm) {
    const severity: RiskLevel = rain >= 25 ? 'HIGH' : 'MEDIUM';
    generated.push({
      id: `auto-${Date.now()}-rain`,
      userId,
      dedupeKey: buildDedupeKey(locationId, 'HEAVY_RAIN', severity),
      locationName,
      severity,
      sourceType: 'ESTIMATED_MODEL',
      category: 'HEAVY_RAIN',
      titleEn: `Heavy Rainfall Advisory (${weather.peakHourlyIntensityMm.toFixed(1)} mm/h peak) — ${locationName}`.slice(0, 140),
      titleTa: `கனமழை எச்சரிக்கை (${weather.peakHourlyIntensityMm.toFixed(1)} மி.மீ/ம) — ${locationName}`.slice(0, 240),
      messageEn: `Current rain ${rain.toFixed(1)} mm/h; next 6h forecast ${weather.next6hRainMm.toFixed(1)} mm. Avoid valley streams.`.slice(0, 700),
      messageTa: `தற்போதைய மழை ${rain.toFixed(1)} மி.மீ/ம; அடுத்த 6 மணி நேர முன்னறிவிப்பு ${weather.next6hRainMm.toFixed(1)} மி.மீ. ஓடைப் பகுதிகளைத் தவிர்க்கவும்.`.slice(0, 1200),
      riskScore: prediction.score,
      rainfallMm: Number(rain.toFixed(1)),
      read: false,
      createdAt: new Date().toISOString(),
    });
  }

  if (weather.current.weatherCode >= 95 || weather.current.windSpeedKmh >= 45) {
    generated.push({
      id: `auto-${Date.now()}-severe`,
      userId,
      dedupeKey: buildDedupeKey(locationId, 'SEVERE_WEATHER', 'HIGH'),
      locationName,
      severity: 'HIGH',
      sourceType: 'ESTIMATED_MODEL',
      category: 'SEVERE_WEATHER',
      titleEn: `Severe Weather Notice (${weather.current.conditionLabel}) — ${locationName}`.slice(0, 140),
      titleTa: `கடுமையான வானிலை அறிவிப்பு — ${locationName}`.slice(0, 240),
      messageEn: `Wind ${weather.current.windSpeedKmh.toFixed(1)} km/h with ${weather.current.conditionLabel}. Check official government updates.`.slice(0, 700),
      messageTa: `காற்று வேகம் ${weather.current.windSpeedKmh.toFixed(1)} கி.மீ/ம. அதிகாரப்பூர்வ அரசு எச்சரிக்கைகளைப் பார்க்கவும்.`.slice(0, 1200),
      riskScore: prediction.score,
      rainfallMm: Number(rain.toFixed(1)),
      read: false,
      createdAt: new Date().toISOString(),
    });
  }

  return generated;
}
