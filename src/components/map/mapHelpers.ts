import L from 'leaflet';

export type FourTierRisk = 'LOW' | 'MODERATE' | 'HIGH' | 'VERY_HIGH';

export const FOUR_TIER_COLORS: Record<FourTierRisk, string> = {
  LOW: '#22c55e',       // Green
  MODERATE: '#eab308',  // Yellow
  HIGH: '#f97316',      // Orange
  VERY_HIGH: '#ef4444', // Red
};

export function classifyFourTierRisk(score: number): FourTierRisk {
  if (score >= 75) return 'VERY_HIGH';
  if (score >= 50) return 'HIGH';
  if (score >= 25) return 'MODERATE';
  return 'LOW';
}

export function getFourTierLabel(tier: FourTierRisk, lang: 'en' | 'ta'): string {
  if (lang === 'ta') {
    switch (tier) {
      case 'VERY_HIGH': return 'மிக அதிக அபாயம்';
      case 'HIGH': return 'அதிக அபாயம்';
      case 'MODERATE': return 'மிதமான அபாயம்';
      default: return 'குறைந்த அபாயம்';
    }
  }
  switch (tier) {
    case 'VERY_HIGH': return 'Very High Risk';
    case 'HIGH': return 'High Risk';
    case 'MODERATE': return 'Moderate Risk';
    default: return 'Low Risk';
  }
}

export function mapZoneBaseToFourTier(baseRisk: 'LOW' | 'MEDIUM' | 'HIGH'): FourTierRisk {
  if (baseRisk === 'HIGH') return 'VERY_HIGH';
  if (baseRisk === 'MEDIUM') return 'MODERATE';
  return 'LOW';
}

export function escapeHtml(input: string): string {
  return String(input)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function createUserLocationIcon(): L.DivIcon {
  return L.divIcon({
    className: 'fg-user-location-pin',
    html: `<div style="position:relative;width:22px;height:22px;display:flex;align-items:center;justify-content:center;">
      <span style="position:absolute;inset:-6px;border-radius:9999px;background:rgba(59,130,246,0.28);border:1px solid rgba(96,165,250,0.6);"></span>
      <span style="width:14px;height:14px;border-radius:9999px;background:#2563eb;border:3px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.45);"></span>
    </div>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  });
}

export function createDestinationIcon(): L.DivIcon {
  return L.divIcon({
    className: 'fg-destination-pin',
    html: `<div style="width:26px;height:26px;display:flex;align-items:center;justify-content:center;">
      <div style="width:18px;height:18px;border-radius:9999px 9999px 9999px 0;transform:rotate(-45deg);background:#14b8a6;border:2.5px solid #ffffff;box-shadow:0 3px 10px rgba(0,0,0,0.45);"></div>
    </div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 24],
    popupAnchor: [0, -22],
  });
}

export function createRiskMarkerIcon(tier: FourTierRisk): L.DivIcon {
  const color = FOUR_TIER_COLORS[tier];
  return L.divIcon({
    className: 'fg-risk-pin',
    html: `<div style="width:16px;height:16px;border-radius:9999px;background:${color};border:2px solid #0b1628;box-shadow:0 0 0 2px rgba(255,255,255,0.85),0 2px 6px rgba(0,0,0,0.4);"></div>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  });
}

export function createWeatherBadgeIcon(tempC: number, rainMm: number): L.DivIcon {
  const bg = rainMm >= 5 ? '#1d4ed8' : '#0f172a';
  const border = rainMm >= 5 ? '#60a5fa' : '#2dd4bf';
  return L.divIcon({
    className: 'fg-weather-badge',
    html: `<div style="padding:3px 7px;border-radius:8px;background:${bg};border:1px solid ${border};color:#ffffff;font-family:'IBM Plex Mono',monospace;font-size:11px;font-weight:600;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,0.45);">
      ${Math.round(tempC)}° · ${rainMm.toFixed(1)}mm
    </div>`,
    iconSize: [88, 24],
    iconAnchor: [44, 12],
  });
}

export function createEnvironmentStationIcon(
  environment: 'hilly' | 'coastal' | 'remote',
  disconnected = false,
): L.DivIcon {
  const color = disconnected
    ? '#ef4444'
    : environment === 'hilly'
      ? '#14b8a6'
      : environment === 'coastal'
        ? '#38bdf8'
        : '#f59e0b';
  const symbol = environment === 'hilly' ? 'M' : environment === 'coastal' ? 'C' : 'R';
  return L.divIcon({
    className: `fg-station-${environment}`,
    html: `<div style="width:24px;height:24px;border-radius:9999px;background:${color};border:2px solid #060e1a;box-shadow:0 0 0 2px rgba(255,255,255,0.85),0 2px 8px rgba(0,0,0,0.45);display:flex;align-items:center;justify-content:center;color:#060e1a;font-size:11px;font-weight:800;font-family:sans-serif;">${symbol}</div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

export function createShelterIcon(isSelected = false): L.DivIcon {
  const bg = isSelected ? '#10b981' : '#059669';
  const size = isSelected ? 30 : 24;
  const ring = isSelected ? '0 0 0 4px rgba(16,185,129,0.35),0 3px 10px rgba(0,0,0,0.5)' : '0 0 0 2px rgba(255,255,255,0.88),0 2px 8px rgba(0,0,0,0.45)';
  return L.divIcon({
    className: isSelected ? 'fg-shelter-pin-selected' : 'fg-shelter-pin',
    html: `<div style="width:${size}px;height:${size}px;border-radius:8px;background:${bg};border:2px solid #ecfdf5;box-shadow:${ring};display:flex;align-items:center;justify-content:center;color:#ffffff;">
      <svg width="${isSelected ? 16 : 13}" height="${isSelected ? 16 : 13}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 3l7 4v5c0 5-3.5 8.5-7 9-3.5-.5-7-4-7-9V7l7-4z"/>
        <path d="M9 12l2 2 4-4"/>
      </svg>
    </div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
  });
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function getCompassBearing(lat1: number, lon1: number, lat2: number, lon2: number): string {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const dLon = toRad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);
  const deg = (toDeg(Math.atan2(y, x)) + 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

