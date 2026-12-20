import type {
  FloodRiskAssessment,
  HillLocation,
  RiskFactor,
  RiskLevel,
  RiskZone,
  RouteAlternative,
  WeatherPayload,
} from '../types/flood';
import { RISK_ZONES } from '../data/locations';

export function classifyRisk(score: number): RiskLevel {
  if (score >= 65) return 'HIGH';
  if (score >= 35) return 'MEDIUM';
  return 'LOW';
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Software-based flash flood risk estimation model combining:
 * - Current rainfall rate
 * - Peak hourly forecast rainfall intensity
 * - Historical antecedent rainfall (past 24h & 48h)
 * - Short-term forecast rainfall (next 6h & 24h)
 * - Terrain slope/drainage susceptibility and elevation from Open-Meteo
 */
export function computeFloodRisk(
  weather: WeatherPayload,
  location: HillLocation,
): FloodRiskAssessment {
  const currentRain = Math.max(weather.current.rainMm, weather.current.precipitationMm);
  const intensityPeak = weather.peakHourlyIntensityMm;
  const past24 = weather.historical24hRainMm;
  const past48 = weather.historical48hRainMm;
  const next6 = weather.next6hRainMm;
  const next24 = weather.next24hRainMm;
  const humidity = weather.current.humidityPct;
  const elevation = weather.elevationM || location.baselineElevationM;

  // Component scores (0..100)
  const currentRainScore = clamp((currentRain / 20) * 100, 0, 100);
  const intensityScore = clamp((intensityPeak / 25) * 100, 0, 100);
  const antecedentScore = clamp(
    ((past24 * 0.7 + past48 * 0.3) / Math.max(location.historicalWetThresholdMm, 30)) * 100,
    0,
    100,
  );
  const forecastScore = clamp(((next6 * 1.4 + next24 * 0.5) / 55) * 100, 0, 100);

  // Terrain & elevation susceptibility (steeper/foothill runoff funnels faster)
  const elevationBonus = elevation < 900 ? 18 : elevation < 1600 ? 10 : 4;
  const terrainScore = clamp(
    location.slopeRiskFactor * 55 + location.drainageIndex * 30 + elevationBonus,
    15,
    100,
  );

  // Humidity saturation indicator
  const saturationScore = clamp(((humidity - 45) / 55) * 100, 0, 100);

  const rawWeighted =
    currentRainScore * 0.18 +
    intensityScore * 0.22 +
    antecedentScore * 0.22 +
    forecastScore * 0.20 +
    terrainScore * 0.13 +
    saturationScore * 0.05;

  // Apply gentle floor when terrain is wet/dry so clear dry days accurately show LOW
  const wetMultiplier =
    currentRain + past24 + next6 < 1.5
      ? 0.45
      : currentRain + past24 + next6 < 8
        ? 0.72
        : 1.0;

  const totalScore = Math.round(clamp(rawWeighted * wetMultiplier, 4, 98));
  const level = classifyRisk(totalScore);

  const factors: RiskFactor[] = [
    {
      id: 'current-rain',
      labelEn: 'Current rainfall',
      labelTa: 'தற்போதைய மழைப்பொழிவு',
      score: Math.round(currentRainScore),
      weightPct: 18,
      valueText: `${currentRain.toFixed(1)} mm/h`,
      impact: classifyRisk(currentRainScore),
      detailEn: 'Observed live precipitation rate reported by Open-Meteo for this coordinate.',
      detailTa: 'இந்த இடத்திற்கு Open-Meteo வழங்கும் தற்போதைய மழை அளவு.',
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
      detailEn: `Past 48h total: ${past48.toFixed(1)} mm. Saturated hill soils accelerate runoff.`,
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
      detailTa: `அடுத்த 24 மணி நேரத்தில் எதிர்பார்க்கப்படும் மொத்த மழை: ${next24.toFixed(1)} மி.மீ.`,
    },
    {
      id: 'terrain',
      labelEn: 'Terrain & elevation profile',
      labelTa: 'நிலப்பரப்பு மற்றும் உயரம்',
      score: Math.round(terrainScore),
      weightPct: 13,
      valueText: `${elevation} m elev.`,
      impact: classifyRisk(terrainScore),
      detailEn: `Slope runoff index ${Math.round(location.slopeRiskFactor * 100)}%, drainage index ${Math.round(location.drainageIndex * 100)}%.`,
      detailTa: `மலைச்சரிவுக் குறியீடு ${Math.round(location.slopeRiskFactor * 100)}%, வடிகால் குறியீடு ${Math.round(location.drainageIndex * 100)}%.`,
    },
    {
      id: 'humidity',
      labelEn: 'Atmospheric moisture',
      labelTa: 'வளிமண்டல ஈரப்பதம்',
      score: Math.round(saturationScore),
      weightPct: 5,
      valueText: `${Math.round(humidity)}%`,
      impact: classifyRisk(saturationScore),
      detailEn: 'High humidity reduces evaporation and supports sustained rainfall bands.',
      detailTa: 'அதிக ஈரப்பதம் ஆவியாதலைக் குறைத்து தொடர் மழைக்கு வழிவகுக்கும்.',
    },
  ];

  // Build 6-step forecast-based risk timeline using upcoming hourly blocks
  const futureHours = weather.hourly.filter((h) => !h.isPast).slice(0, 24);
  const blockSize = 4;
  const forecastTimeline = [];
  for (let i = 0; i < 6; i++) {
    const slice = futureHours.slice(i * blockSize, (i + 1) * blockSize);
    if (!slice.length) break;
    const blockRain = slice.reduce((acc, h) => acc + Math.max(h.rainMm, h.precipitationMm), 0);
    const maxHr = Math.max(...slice.map((h) => Math.max(h.rainMm, h.precipitationMm)));
    const projectedScore = Math.round(
      clamp(
        antecedentScore * 0.25 +
          terrainScore * 0.16 +
          clamp((maxHr / 20) * 100, 0, 100) * 0.30 +
          clamp((blockRain / 25) * 100, 0, 100) * 0.29,
        5,
        98,
      ) * (blockRain + past24 < 1.5 ? 0.5 : blockRain + past24 < 8 ? 0.78 : 1),
    );
    const dt = new Date(slice[0].time);
    const label = Number.isNaN(dt.getTime())
      ? `+${i * 4}h`
      : dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    forecastTimeline.push({
      label,
      score: projectedScore,
      level: classifyRisk(projectedScore),
      rainfallMm: Number(blockRain.toFixed(1)),
    });
  }

  let summaryEn = '';
  let summaryTa = '';
  let recommendedActionsEn: string[] = [];
  let recommendedActionsTa: string[] = [];

  if (level === 'HIGH') {
    summaryEn = `High estimated flash-flood potential for ${location.name} based on elevated rainfall intensity, antecedent wet conditions, and steep hill runoff characteristics.`;
    summaryTa = `${location.nameTa} பகுதியில் அதிக மழைத் தீவிரம், கடந்தகால மழைத் தேக்கம் மற்றும் மலைச்சரிவு காரணமாக திடீர் வெள்ள அபாயம் அதிகமாக மதிப்பிடப்பட்டுள்ளது.`;
    recommendedActionsEn = [
      'Avoid steep ghat roads, culverts, and low-lying stream crossings immediately.',
      'Move to verified higher ground if local water levels rise or official warnings are issued.',
      'Verify active IMD advisories and District Disaster Control Room (1077) updates.',
      'Keep emergency contacts, charged phone, drinking water, and basic medicines ready.',
    ];
    recommendedActionsTa = [
      'செங்குத்தான மலைப்பாதைகள், பாலங்கள் மற்றும் தாழ்வான ஓடைகளைத் தவிர்க்கவும்.',
      'நீர்மட்டம் உயர்ந்தாலோ அல்லது அதிகாரப்பூர்வ எச்சரிக்கை வந்தாலோ உயரமான பாதுகாப்பான இடத்திற்குச் செல்லவும்.',
      'IMD அறிவிப்புகள் மற்றும் மாவட்ட கட்டுப்பாட்டு அறை (1077) தகவல்களை உறுதிப்படுத்தவும்.',
      'அவசர எண்கள், மின்னேற்றப்பட்ட கைபேசி, குடிநீர் மற்றும் அத்தியாவசிய மருந்துகளைத் தயாராக வைக்கவும்.',
    ];
  } else if (level === 'MEDIUM') {
    summaryEn = `Moderate estimated flood-risk conditions for ${location.name}. Intermittent runoff and slippery hill corridors are possible if forecast showers intensify.`;
    summaryTa = `${location.nameTa} பகுதியில் மிதமான வெள்ள அபாயம் மதிப்பிடப்பட்டுள்ளது. மழை அதிகரித்தால் நீரோட்டம் மற்றும் வழுக்கும் சாலைகள் ஏற்படக்கூடும்.`;
    recommendedActionsEn = [
      'Monitor hourly rainfall trends before planning hillside travel.',
      'Avoid parking or camping near stream banks and drainage outlets.',
      'Check alternate ridge routes using the Safest Route Finder.',
      'Enable threshold alerts in Profile to stay informed of rising rainfall.',
    ];
    recommendedActionsTa = [
      'மலைப்பகுதி பயணத்திற்கு முன் மணிநேர மழைப் போக்கைக் கண்காணிக்கவும்.',
      'ஓடைக் கரைகள் மற்றும் வடிகால் அருகே வாகனங்களை நிறுத்துவதைத் தவிர்க்கவும்.',
      'பாதுகாப்பான வழி கண்டுபிடிப்பான் மூலம் மாற்றுப் பாதைகளைப் பரிசீலிக்கவும்.',
      'அதிகரிக்கும் மழையை அறிய சுயவிவரத்தில் அறிவிப்புகளை இயக்கவும்.',
    ];
  } else {
    summaryEn = `Low estimated flash-flood risk for ${location.name}. Current rainfall and recent 24-hour accumulation remain below typical hillside runoff thresholds.`;
    summaryTa = `${location.nameTa} பகுதியில் குறைந்த வெள்ள அபாயம் மதிப்பிடப்பட்டுள்ளது. தற்போதைய மற்றும் கடந்த 24 மணி நேர மழை சாதாரண அளவுக்குள் உள்ளது.`;
    recommendedActionsEn = [
      'Continue normal awareness during seasonal monsoon months.',
      'Review nearby reference relief shelters and helpline 1077 in advance.',
      'Re-check live weather forecasts prior to overnight ghat road trips.',
    ];
    recommendedActionsTa = [
      'பருவமழைக் காலங்களில் வழக்கமான விழிப்புணர்வுடன் இருங்கள்.',
      'அருகிலுள்ள நிவாரண முகாம்கள் மற்றும் 1077 உதவி எண்ணை முன்கூட்டியே அறிந்து கொள்ளுங்கள்.',
      'இரவு நேர மலைப்பாதை பயணத்திற்கு முன் வானிலை முன்னறிவிப்பைச் சரிபார்க்கவும்.',
    ];
  }

  return {
    score: totalScore,
    level,
    isSimulatedModel: true,
    computedAt: new Date().toISOString(),
    factors,
    forecastTimeline,
    summaryEn,
    summaryTa,
    recommendedActionsEn,
    recommendedActionsTa,
  };
}

/**
 * Scores OSRM road route alternatives against known flood-risk zones and current weather risk score.
 */
export function evaluateRoutesAgainstZones(
  rawRoutes: Array<{ index: number; distanceKm: number; durationMin: number; coordinates: [number, number][] }>,
  currentWeatherRiskScore: number,
  zones: RiskZone[] = RISK_ZONES,
): RouteAlternative[] {
  const weatherWeight = clamp(currentWeatherRiskScore / 100, 0.25, 1.0);

  const scored = rawRoutes.map((route) => {
    const matchedZoneNames = new Set<string>();
    let hazardPenalty = 0;

    // Sample up to ~120 evenly spaced coordinate points for fast geometric intersection
    const step = Math.max(1, Math.floor(route.coordinates.length / 120));
    for (let i = 0; i < route.coordinates.length; i += step) {
      const [lat, lon] = route.coordinates[i];
      for (const zone of zones) {
        const dist = haversineMeters(lat, lon, zone.lat, zone.lon);
        if (dist <= zone.radiusM * 1.15) {
          if (!matchedZoneNames.has(zone.name)) {
            matchedZoneNames.add(zone.name);
            hazardPenalty += zone.baseRisk === 'HIGH' ? 32 : zone.baseRisk === 'MEDIUM' ? 18 : 6;
          }
        }
      }
    }

    const baseRouteScore = Math.round(
      clamp(currentWeatherRiskScore * 0.45 + hazardPenalty * (0.55 + weatherWeight * 0.55), 8, 96),
    );
    const level = classifyRisk(baseRouteScore);
    const intersectedZones = Array.from(matchedZoneNames);

    return {
      id: `route-${route.index}`,
      index: route.index,
      labelEn: route.index === 0 ? 'Primary highway route' : `Alternative corridor ${route.index}`,
      labelTa: route.index === 0 ? 'முதன்மை சாலை வழி' : `மாற்றுப் பாதை ${route.index}`,
      distanceKm: route.distanceKm,
      durationMin: route.durationMin,
      coordinates: route.coordinates,
      riskLevel: level,
      riskScore: baseRouteScore,
      isRecommended: false,
      intersectedZones,
      advisoryEn:
        intersectedZones.length > 0
          ? `Passes near ${intersectedZones.join(', ')}. Exercise caution during active rainfall.`
          : 'No flagged hazard zones intersected along this corridor.',
      advisoryTa:
        intersectedZones.length > 0
          ? `${intersectedZones.join(', ')} அருகே செல்கிறது. மழையின்போது கவனமாகச் செல்லவும்.`
          : 'இந்த வழியில் குறிக்கப்பட்ட அபாய மண்டலங்கள் இல்லை.',
      elevationGainNoteEn:
        level === 'HIGH'
          ? 'Includes lower ravine/stream-crossing sections.'
          : level === 'MEDIUM'
            ? 'Moderate slope corridor with intermittent drainage points.'
            : 'Preferred ridge/bypass alignment with lower flood exposure.',
      elevationGainNoteTa:
        level === 'HIGH'
          ? 'தாழ்வான பள்ளத்தாக்கு மற்றும் ஓடைப் பகுதிகள் உள்ளன.'
          : level === 'MEDIUM'
            ? 'மிதமான சரிவு மற்றும் வடிகால் பகுதிகள் உள்ளன.'
            : 'குறைந்த வெள்ள அபாயம் கொண்ட மேட்டுப் பாதை.',
    };
  });

  // Sort by lowest riskScore first, then shortest duration
  const sorted = [...scored].sort((a, b) => a.riskScore - b.riskScore || a.durationMin - b.durationMin);
  if (sorted.length > 0) {
    sorted[0].isRecommended = true;
  }
  return sorted;
}
