import { RISK_ZONES, type ServerRiskZone } from '../data/hillData.ts';
import { classifyRisk, type RiskLevel } from './floodModelService.ts';

export interface EvaluatedRoute {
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
  hasInsufficientData: boolean;
  insufficientDataNoteEn: string;
  insufficientDataNoteTa: string;
  advisoryEn: string;
  advisoryTa: string;
  elevationGainNoteEn: string;
  elevationGainNoteTa: string;
}

export interface RouteFindResult {
  source: 'osrm' | 'demo-corridor';
  disclaimerEn: string;
  disclaimerTa: string;
  routes: EvaluatedRoute[];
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

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function evaluateSingleRoute(
  raw: { index: number; distanceKm: number; durationMin: number; coordinates: [number, number][] },
  weatherRiskScore: number,
  zones: ServerRiskZone[],
  isFallbackCorridor: boolean,
): EvaluatedRoute {
  const weatherWeight = clamp(weatherRiskScore / 100, 0.25, 1.0);
  const matchedZoneNames = new Set<string>();
  let hazardPenalty = 0;

  // Check if any sample point lies within 25km of our reference hazard zone catalog
  let nearCatalogCount = 0;
  let sampleCount = 0;
  const step = Math.max(1, Math.floor(raw.coordinates.length / 120));

  for (let i = 0; i < raw.coordinates.length; i += step) {
    const [lat, lon] = raw.coordinates[i];
    sampleCount += 1;
    let closeToAny = false;
    for (const zone of zones) {
      const dist = haversineMeters(lat, lon, zone.lat, zone.lon);
      if (dist <= 25_000) closeToAny = true;
      if (dist <= zone.radiusM * 1.15 && !matchedZoneNames.has(zone.name)) {
        matchedZoneNames.add(zone.name);
        hazardPenalty += zone.baseRisk === 'HIGH' ? 32 : zone.baseRisk === 'MEDIUM' ? 18 : 6;
      }
    }
    if (closeToAny) nearCatalogCount += 1;
  }

  const coverageRatio = sampleCount > 0 ? nearCatalogCount / sampleCount : 0;
  const hasInsufficientData = isFallbackCorridor || coverageRatio < 0.35;

  const riskScore = Math.round(
    clamp(weatherRiskScore * 0.45 + hazardPenalty * (0.55 + weatherWeight * 0.55), 8, 96),
  );
  const riskLevel = classifyRisk(riskScore);
  const intersectedZones = Array.from(matchedZoneNames);

  return {
    id: `route-${raw.index}`,
    index: raw.index,
    labelEn: raw.index === 0 ? 'Primary highway route' : `Alternative corridor ${raw.index}`,
    labelTa: raw.index === 0 ? 'முதன்மை சாலை வழி' : `மாற்றுப் பாதை ${raw.index}`,
    distanceKm: raw.distanceKm,
    durationMin: raw.durationMin,
    coordinates: raw.coordinates,
    riskLevel,
    riskScore,
    isRecommended: false,
    intersectedZones,
    hasInsufficientData,
    insufficientDataNoteEn: hasInsufficientData
      ? 'Insufficient local flood-zone coverage along portions of this route. Verify road conditions with District Control (1077).'
      : 'Route falls within the reference monitoring region.',
    insufficientDataNoteTa: hasInsufficientData
      ? 'இந்தப் பாதையின் சில பகுதிகளுக்கு போதுமான வெள்ள அபாயத் தரவு இல்லை. மாவட்ட கட்டுப்பாட்டு அறை (1077) மூலம் சாலை நிலையை உறுதிப்படுத்தவும்.'
      : 'இந்தப் பாதை குறிப்பு கண்காணிப்புப் பகுதிக்குள் உள்ளது.',
    advisoryEn:
      intersectedZones.length > 0
        ? `Passes near ${intersectedZones.join(', ')}. Exercise caution during active rainfall.`
        : 'No flagged reference hazard zones intersected along this corridor.',
    advisoryTa:
      intersectedZones.length > 0
        ? `${intersectedZones.join(', ')} அருகே செல்கிறது. மழையின்போது கவனமாகச் செல்லவும்.`
        : 'குறிக்கப்பட்ட அபாய மண்டலங்கள் எதுவும் இந்த வழியில் இல்லை.',
    elevationGainNoteEn:
      riskLevel === 'HIGH'
        ? 'Includes lower ravine/stream-crossing sections.'
        : riskLevel === 'MEDIUM'
          ? 'Moderate slope corridor with drainage points.'
          : 'Lower estimated exposure alignment — never guaranteed flood-safe.',
    elevationGainNoteTa:
      riskLevel === 'HIGH'
        ? 'தாழ்வான பள்ளத்தாக்கு மற்றும் ஓடைப் பகுதிகள் உள்ளன.'
        : riskLevel === 'MEDIUM'
          ? 'மிதமான சரிவு மற்றும் வடிகால் பகுதிகள் உள்ளன.'
          : 'குறைந்த மதிப்பிடப்பட்ட அபாயம் — முற்றிலும் வெள்ளம் இல்லாத வழி என உறுதியளிக்க இயலாது.',
  };
}

export async function findAndEvaluateRoutes(params: {
  fromLat: number;
  fromLon: number;
  toLat: number;
  toLon: number;
  weatherRiskScore: number;
}): Promise<RouteFindResult> {
  const disclaimerEn =
    'Route recommendations are software estimates using available weather and reference zones. No route can be guaranteed flood-safe; follow official road closures.';
  const disclaimerTa =
    'வழிப் பரிந்துரைகள் வானிலை மற்றும் குறிப்பு மண்டலங்களின் அடிப்படையிலான மென்பொருள் மதிப்பீடுகள் மட்டுமே. எந்த வழியும் முற்றிலும் பாதுகாப்பானது என உறுதியளிக்க இயலாது.';

  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${params.fromLon},${params.fromLat};${params.toLon},${params.toLat}?overview=full&geometries=geojson&alternatives=true&steps=false`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timer);

    if (!response.ok) {
      throw new Error(`OSRM returned HTTP ${response.status}`);
    }

    const data = (await response.json()) as {
      code: string;
      routes?: Array<{
        distance: number;
        duration: number;
        geometry: { coordinates: [number, number][] };
      }>;
    };

    if (data.code !== 'Ok' || !data.routes?.length) {
      throw new Error('No drivable road routes found.');
    }

    const evaluated = data.routes
      .slice(0, 3)
      .map((r, idx) =>
        evaluateSingleRoute(
          {
            index: idx,
            distanceKm: Number((r.distance / 1000).toFixed(1)),
            durationMin: Math.max(1, Math.round(r.duration / 60)),
            coordinates: r.geometry.coordinates.map(([lon, lat]) => [lat, lon] as [number, number]),
          },
          params.weatherRiskScore,
          RISK_ZONES,
          false,
        ),
      )
      .sort((a, b) => a.riskScore - b.riskScore || a.durationMin - b.durationMin);

    if (evaluated.length > 0) evaluated[0].isRecommended = true;

    return { source: 'osrm', disclaimerEn, disclaimerTa, routes: evaluated };
  } catch {
    // Fallback demonstration corridor clearly marked with hasInsufficientData: true
    const distKm = Number(
      (haversineMeters(params.fromLat, params.fromLon, params.toLat, params.toLon) / 1000).toFixed(1),
    );
    const fallbackRoute = evaluateSingleRoute(
      {
        index: 0,
        distanceKm: Math.max(0.5, Number((distKm * 1.35).toFixed(1))),
        durationMin: Math.max(5, Math.round(distKm * 2.4)),
        coordinates: [
          [params.fromLat, params.fromLon],
          [(params.fromLat + params.toLat) / 2, (params.fromLon + params.toLon) / 2],
          [params.toLat, params.toLon],
        ],
      },
      params.weatherRiskScore,
      RISK_ZONES,
      true,
    );
    fallbackRoute.isRecommended = true;
    return {
      source: 'demo-corridor',
      disclaimerEn,
      disclaimerTa,
      routes: [fallbackRoute],
    };
  }
}
