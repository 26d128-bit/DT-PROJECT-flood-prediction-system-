export interface ServerHillLocation {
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
  historicalFloodNoteEn: string;
  historicalFloodNoteTa: string;
}

export interface ServerRiskZone {
  id: string;
  name: string;
  nameTa: string;
  lat: number;
  lon: number;
  radiusM: number;
  baseRisk: 'LOW' | 'MEDIUM' | 'HIGH';
  descriptionEn: string;
  descriptionTa: string;
}

export const HILL_LOCATIONS: ServerHillLocation[] = [
  {
    id: 'ooty',
    name: 'Udhagamandalam (Ooty)',
    nameTa: 'உதகமண்டலம் (ஊட்டி)',
    region: 'Nilgiris District, Tamil Nadu',
    regionTa: 'நீலகிரி மாவட்டம், தமிழ்நாடு',
    lat: 11.4102,
    lon: 76.6950,
    baselineElevationM: 2240,
    slopeRiskFactor: 0.78,
    drainageIndex: 0.74,
    historicalWetThresholdMm: 45,
    historicalFloodNoteEn: 'Periodic monsoon waterlogging around lowland lake outflow drains during prolonged rain.',
    historicalFloodNoteTa: 'நீண்ட மழையின்போது ஏரி நீர்ப்போக்குக் கால்வாயை ஒட்டிய தாழ்வான பகுதிகளில் நீர் தேக்கம் ஏற்படுவதுண்டு.',
  },
  {
    id: 'coonoor',
    name: 'Coonoor',
    nameTa: 'குன்னூர்',
    region: 'Nilgiris District, Tamil Nadu',
    regionTa: 'நீலகிரி மாவட்டம், தமிழ்நாடு',
    lat: 11.3530,
    lon: 76.7959,
    baselineElevationM: 1850,
    slopeRiskFactor: 0.86,
    drainageIndex: 0.82,
    historicalWetThresholdMm: 40,
    historicalFloodNoteEn: 'Steep slopes along the ghat corridor have experienced rapid runoff and landslides in heavy NE monsoon spells.',
    historicalFloodNoteTa: 'கனமழையின்போது மலைச்சரிவு சாலைகளில் விரைவான நீரோட்டம் மற்றும் நிலச்சரிவு வரலாறு உள்ளது.',
  },
  {
    id: 'kodaikanal',
    name: 'Kodaikanal',
    nameTa: 'கொடைக்கானல்',
    region: 'Dindigul District, Tamil Nadu',
    regionTa: 'திண்டுக்கல் மாவட்டம், தமிழ்நாடு',
    lat: 10.2381,
    lon: 77.4892,
    baselineElevationM: 2133,
    slopeRiskFactor: 0.76,
    drainageIndex: 0.71,
    historicalWetThresholdMm: 50,
    historicalFloodNoteEn: 'Ghat road culverts carry intense surface flow during peak October–December rainfall.',
    historicalFloodNoteTa: 'அக்டோபர்–டிசம்பர் கனமழையில் மலைப்பாதை பாலங்களில் அதிக நீரோட்டம் காணப்படும்.',
  },
  {
    id: 'valparai',
    name: 'Valparai',
    nameTa: 'வால்பாறை',
    region: 'Coimbatore District, Tamil Nadu',
    regionTa: 'கோயம்புத்தூர் மாவட்டம், தமிழ்நாடு',
    lat: 10.3270,
    lon: 76.9554,
    baselineElevationM: 1193,
    slopeRiskFactor: 0.88,
    drainageIndex: 0.84,
    historicalWetThresholdMm: 55,
    historicalFloodNoteEn: 'High annual monsoon rainfall creates elevated stream-surge sensitivity in valley pockets.',
    historicalFloodNoteTa: 'அதிக வருடாந்திர மழைப்பொழிவு பள்ளத்தாக்கு ஓடைகளில் நீர் பெருக்கத்திற்கு வழிவகுக்கும்.',
  },
  {
    id: 'yercaud',
    name: 'Yercaud',
    nameTa: 'ஏற்காடு',
    region: 'Salem District, Tamil Nadu',
    regionTa: 'சேலம் மாவட்டம், தமிழ்நாடு',
    lat: 11.7753,
    lon: 78.2093,
    baselineElevationM: 1515,
    slopeRiskFactor: 0.72,
    drainageIndex: 0.69,
    historicalWetThresholdMm: 45,
    historicalFloodNoteEn: 'Moderate hill-road runoff spikes occur primarily during cyclonic depressions.',
    historicalFloodNoteTa: 'புயல் காற்றழுத்தத் தாழ்வு நிலைகளின்போது மலைச்சாலையில் மிதமான நீரோட்டம் அதிகரிக்கும்.',
  },
  {
    id: 'munnar',
    name: 'Munnar',
    nameTa: 'மூணாறு',
    region: 'Idukki District, Kerala',
    regionTa: 'இடுக்கி மாவட்டம், கேரளா',
    lat: 10.0889,
    lon: 77.0595,
    baselineElevationM: 1532,
    slopeRiskFactor: 0.90,
    drainageIndex: 0.86,
    historicalWetThresholdMm: 50,
    historicalFloodNoteEn: 'Steep escarpment valleys respond rapidly to consecutive wet days.',
    historicalFloodNoteTa: 'தொடர் மழை நாட்களில் செங்குத்தான பள்ளத்தாக்குகள் விரைவாக நீரால் நிரம்பும்.',
  },
  {
    id: 'mettupalayam',
    name: 'Mettupalayam Foothills',
    nameTa: 'மேட்டுப்பாளையம் அடிவாரம்',
    region: 'Coimbatore District, Tamil Nadu',
    regionTa: 'கோயம்புத்தூர் மாவட்டம், தமிழ்நாடு',
    lat: 11.2990,
    lon: 76.9350,
    baselineElevationM: 314,
    slopeRiskFactor: 0.82,
    drainageIndex: 0.88,
    historicalWetThresholdMm: 38,
    historicalFloodNoteEn: 'Foothill drainage corridors receive combined runoff from upstream Nilgiri ghat catchments.',
    historicalFloodNoteTa: 'மேல்நிலை நீலகிரி மலைப்பகுதி மழைநீர் அடிவார வடிகால்களில் விரைவாக வந்தடையும்.',
  },
  {
    id: 'wayanad',
    name: 'Kalpetta (Wayanad)',
    nameTa: 'கல்பற்றா (வயநாடு)',
    region: 'Wayanad District, Kerala',
    regionTa: 'வயநாடு மாவட்டம், கேரளா',
    lat: 11.6103,
    lon: 76.0828,
    baselineElevationM: 780,
    slopeRiskFactor: 0.89,
    drainageIndex: 0.85,
    historicalWetThresholdMm: 45,
    historicalFloodNoteEn: 'Intense monsoon rain bands increase flash-runoff and slope-slip susceptibility.',
    historicalFloodNoteTa: 'தீவிர பருவமழையின்போது திடீர் நீரோட்டம் மற்றும் மலைச்சரிவு அபாயம் அதிகரிக்கும்.',
  },
];

export const RISK_ZONES: ServerRiskZone[] = [
  {
    id: 'zone-burliar',
    name: 'Burliar Gorge Bend',
    nameTa: 'பர்லியார் பள்ளத்தாக்கு வளைவு',
    lat: 11.3412,
    lon: 76.8428,
    radiusM: 2200,
    baseRisk: 'HIGH',
    descriptionEn: 'Steep ravine runoff corridor on Mettupalayam–Coonoor ghat road.',
    descriptionTa: 'மேட்டுப்பாளையம்–குன்னூர் மலைப்பாதையில் செங்குத்தான நீர்வரத்து பகுதி.',
  },
  {
    id: 'zone-kallar',
    name: 'Kallar Stream Crossing',
    nameTa: 'கல்லாறு ஓடை பகுதி',
    lat: 11.3358,
    lon: 76.8715,
    radiusM: 1900,
    baseRisk: 'HIGH',
    descriptionEn: 'Foothill drainage bottleneck susceptible to rapid flash-flow surges.',
    descriptionTa: 'அடிவார வடிகால் குறுகிய பகுதி; திடீர் வெள்ளப் பெருக்கு வாய்ப்பு அதிகம்.',
  },
  {
    id: 'zone-coonoor-stream',
    name: 'Coonoor River Basin',
    nameTa: 'குன்னூர் ஆற்றுப் பள்ளத்தாக்கு',
    lat: 11.3510,
    lon: 76.7945,
    radiusM: 1600,
    baseRisk: 'MEDIUM',
    descriptionEn: 'Urban valley channel collecting hillside stormwater runoff.',
    descriptionTa: 'மலைச்சரிவு மழைநீர் சேரும் பள்ளத்தாக்கு கால்வாய் பகுதி.',
  },
  {
    id: 'zone-ooty-lake',
    name: 'Ooty Lake Lowland Drain',
    nameTa: 'ஊட்டி ஏரி தாழ்வான பகுதி',
    lat: 11.4063,
    lon: 76.6889,
    radiusM: 1400,
    baseRisk: 'MEDIUM',
    descriptionEn: 'Low-lying basin surrounding the outflow channel during prolonged rain.',
    descriptionTa: 'தொடர் மழையின்போது நீர்ப்போக்குக் கால்வாயை ஒட்டிய தாழ்வான பகுதி.',
  },
  {
    id: 'zone-lovedale',
    name: 'Lovedale Ridge Corridor',
    nameTa: 'லவ்டேல் மேட்டுப் பகுதி',
    lat: 11.3845,
    lon: 76.7062,
    radiusM: 1200,
    baseRisk: 'LOW',
    descriptionEn: 'Higher ridge terrain with relatively better natural runoff dispersal.',
    descriptionTa: 'உயரமான மேட்டு நிலப்பகுதி; இயற்கையான நீர் வடிப்பு வசதி உள்ளது.',
  },
  {
    id: 'zone-kotagiri-pass',
    name: 'Kotagiri Slope Stretch',
    nameTa: 'கோத்தகிரி சரிவுப் பாதை',
    lat: 11.4180,
    lon: 76.8660,
    radiusM: 1800,
    baseRisk: 'MEDIUM',
    descriptionEn: 'Moderate hill slope road subject to heavy mist and surface runoff.',
    descriptionTa: 'கனமழை மற்றும் மூடுபனியின்போது மேற்பரப்பு நீர் ஓடும் மலைச்சரிவுப் பாதை.',
  },
  {
    id: 'zone-kodai-ghat',
    name: 'Kodaikanal Ghat Hairpins',
    nameTa: 'கொடைக்கானல் மலைப்பாதை வளைவுகள்',
    lat: 10.2140,
    lon: 77.5230,
    radiusM: 2500,
    baseRisk: 'HIGH',
    descriptionEn: 'Steep runoff channels across hillside culvert bends.',
    descriptionTa: 'மலைச்சரிவு பாலங்கள் மற்றும் வளைவுகளில் விரைவான நீர் ஓட்டப் பகுதி.',
  },
  {
    id: 'zone-valparai-aliyar',
    name: 'Aliyar–Valparai Waterfall Bend',
    nameTa: 'ஆழியார்–வால்பாறை அருவி வளைவு',
    lat: 10.4310,
    lon: 76.9680,
    radiusM: 2400,
    baseRisk: 'HIGH',
    descriptionEn: 'High-rainfall western slope susceptible to sudden stream overflow.',
    descriptionTa: 'அதிக மழைப்பொழிவு உள்ள மேற்குச் சரிவு; ஓடைகள் நிரம்ப வாய்ப்புள்ளது.',
  },
  {
    id: 'zone-munnar-gap',
    name: 'Munnar Gap Road Valley',
    nameTa: 'மூணாறு கேப் ரோடு பள்ளத்தாக்கு',
    lat: 10.0620,
    lon: 77.1250,
    radiusM: 2300,
    baseRisk: 'HIGH',
    descriptionEn: 'Deep valley escarpment prone to intense monsoon runoff.',
    descriptionTa: 'பருவமழைக் காலத்தில் தீவிர நீர்வரத்து காணப்படும் ஆழமான பள்ளத்தாக்கு.',
  },
  {
    id: 'zone-wayanad-ghat',
    name: 'Thamarassery Churam Corridor',
    nameTa: 'தாமரச்சேரி சுரம் மலைப்பாதை',
    lat: 11.4980,
    lon: 76.0260,
    radiusM: 2600,
    baseRisk: 'HIGH',
    descriptionEn: 'Narrow mountain pass with steep drainage channels and landslide history.',
    descriptionTa: 'செங்குத்தான வடிகால் கால்வாய்கள் கொண்ட குறுகிய மலைப்பாதை.',
  },
];

export function findHillLocation(idOrCoords: { locationId?: string; lat?: number; lon?: number }): ServerHillLocation {
  if (idOrCoords.locationId) {
    const byId = HILL_LOCATIONS.find((l) => l.id === idOrCoords.locationId);
    if (byId) return byId;
  }
  if (typeof idOrCoords.lat === 'number' && typeof idOrCoords.lon === 'number') {
    // Pick nearest known reference profile for slope/drainage defaults
    let best = HILL_LOCATIONS[0];
    let bestDist = Infinity;
    for (const loc of HILL_LOCATIONS) {
      const dLat = loc.lat - idOrCoords.lat;
      const dLon = loc.lon - idOrCoords.lon;
      const dist = dLat * dLat + dLon * dLon;
      if (dist < bestDist) {
        bestDist = dist;
        best = loc;
      }
    }
    if (bestDist < 0.01) return best;
    return {
      id: `custom-${idOrCoords.lat.toFixed(3)}-${idOrCoords.lon.toFixed(3)}`,
      name: `Selected Point (${idOrCoords.lat.toFixed(2)}°N, ${idOrCoords.lon.toFixed(2)}°E)`,
      nameTa: `தேர்ந்தெடுக்கப்பட்ட இடம் (${idOrCoords.lat.toFixed(2)}°N, ${idOrCoords.lon.toFixed(2)}°E)`,
      region: 'Hill Region Reference Estimate',
      regionTa: 'மலைப்பகுதி குறிப்பு மதிப்பீடு',
      lat: idOrCoords.lat,
      lon: idOrCoords.lon,
      baselineElevationM: best.baselineElevationM,
      slopeRiskFactor: 0.72,
      drainageIndex: 0.72,
      historicalWetThresholdMm: 45,
      historicalFloodNoteEn: 'No specific historical flood record loaded for this exact coordinate; regional hillside defaults applied.',
      historicalFloodNoteTa: 'இந்த துல்லியமான இடத்திற்கு குறிப்பிட்ட வரலாற்றுத் தரவு இல்லை; பிராந்திய இயல்புநிலை பயன்படுத்தப்படுகிறது.',
    };
  }
  return HILL_LOCATIONS[0];
}
