import React, { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  ArrowLeft,
  CloudRain,
  Compass,
  ExternalLink,
  History,
  Loader2,
  MapPin,
  Mountain,
  Radio,
  Search,
  ShieldAlert,
  Star,
  Trash2,
  Waves,
  Wind,
} from 'lucide-react';
import type { Language } from '../types/flood';
import type {
  GeocodedPlace,
  ThreatCheckResult,
  ThreatHistoryEntry,
  ThreatModuleResult,
} from '../types/threatChecker';
import { analyzeManualThreat, geocodeThreatLocation } from '../lib/api';
import {
  clearThreatHistory,
  loadThreatHistory,
  removeThreatEntry,
  saveThreatResult,
  toggleMonitorEntry,
} from '../lib/threatHistory';

interface ThreatCheckerScreenProps {
  language: Language;
  isOnline: boolean;
  onBack: () => void;
}

const TN_BOUNDS: L.LatLngBoundsExpression = [
  [8.02, 76.15],
  [13.62, 80.42],
];

const PRESETS = [
  { label: 'Chennai', lat: 13.0827, lon: 80.2707, district: 'Chennai', state: 'Tamil Nadu', country: 'India' },
  { label: 'Ooty / Nilgiris', lat: 11.4102, lon: 76.695, district: 'Nilgiris', state: 'Tamil Nadu', country: 'India' },
  { label: 'Nagapattinam', lat: 10.7672, lon: 79.8449, district: 'Nagapattinam', state: 'Tamil Nadu', country: 'India' },
  { label: 'Kanyakumari', lat: 8.0883, lon: 77.5385, district: 'Kanniyakumari', state: 'Tamil Nadu', country: 'India' },
  { label: 'Coimbatore', lat: 11.0168, lon: 76.9558, district: 'Coimbatore', state: 'Tamil Nadu', country: 'India' },
  { label: 'Madurai', lat: 9.9252, lon: 78.1198, district: 'Madurai', state: 'Tamil Nadu', country: 'India' },
];

function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function catBadge(cat: string): string {
  switch (cat) {
    case 'HIGH':
      return 'border-red-500/50 bg-red-500/15 text-red-300';
    case 'MEDIUM':
      return 'border-amber-500/50 bg-amber-500/15 text-amber-200';
    case 'LOW':
      return 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300';
    case 'NOT_RELEVANT':
      return 'border-slate-700 bg-slate-800/70 text-slate-400';
    default:
      return 'border-slate-600 bg-slate-800 text-slate-300';
  }
}

export const ThreatCheckerScreen: React.FC<ThreatCheckerScreenProps> = ({
  language,
  isOnline,
  onBack,
}) => {
  const [locationName, setLocationName] = useState('');
  const [village, setVillage] = useState('');
  const [district, setDistrict] = useState('');
  const [stateName, setStateName] = useState('');
  const [country, setCountry] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [latInput, setLatInput] = useState('13.0827');
  const [lonInput, setLonInput] = useState('80.2707');
  const [showDetailedForm, setShowDetailedForm] = useState(false);

  const [searching, setSearching] = useState(false);
  const [geocodeResults, setGeocodeResults] = useState<GeocodedPlace[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ThreatCheckResult | null>(null);
  const [isCachedView, setIsCachedView] = useState(false);

  const [history, setHistory] = useState<ThreatHistoryEntry[]>(() => loadThreatHistory());
  const [compareIds, setCompareIds] = useState<string[]>([]);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  const runCheck = useCallback(
    async (params: {
      lat: number;
      lon: number;
      label?: string;
      village?: string | null;
      district?: string | null;
      state?: string | null;
      country?: string | null;
      postalCode?: string | null;
    }) => {
      setLatInput(params.lat.toFixed(4));
      setLonInput(params.lon.toFixed(4));
      setError(null);

      if (!isOnline) {
        const match = loadThreatHistory().find(
          (e) =>
            Math.abs(e.lat - params.lat) < 0.05 && Math.abs(e.lon - params.lon) < 0.05,
        );
        if (match) {
          setResult({ ...match.result, freshness: 'cached' });
          setIsCachedView(true);
        } else {
          setError(
            'You are offline. Fresh threat assessment cannot be completed without internet — open a previously cached location from History below.',
          );
        }
        return;
      }

      setAnalyzing(true);
      setIsCachedView(false);
      try {
        const data = await analyzeManualThreat(params);
        setResult(data);
        setHistory(saveThreatResult(data));
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to analyze flood threat.');
      } finally {
        setAnalyzing(false);
      }
    },
    [isOnline],
  );

  const handleGeocode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setGeocodeResults([]);
    if (!isOnline) {
      setError('Offline mode: geocoding unavailable. Select a saved location from History below.');
      return;
    }
    const hasText =
      locationName.trim() ||
      village.trim() ||
      district.trim() ||
      stateName.trim() ||
      country.trim() ||
      postalCode.trim();
    if (!hasText) {
      const lat = Number(latInput);
      const lon = Number(lonInput);
      if (Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) {
        await runCheck({ lat, lon });
        return;
      }
      setError('Enter a place name, address details, or valid latitude/longitude.');
      return;
    }
    setSearching(true);
    try {
      const list = await geocodeThreatLocation({
        q: locationName,
        village,
        district,
        state: stateName,
        country,
        postalCode,
      });
      if (list.length === 0) {
        setError('No matching place found. Try broader terms or enter coordinates directly.');
      } else if (list.length === 1) {
        const p = list[0];
        await runCheck({
          lat: p.lat,
          lon: p.lon,
          label: p.name,
          village: p.village,
          district: p.district,
          state: p.state,
          country: p.country,
          postalCode: p.postalCode,
        });
      } else {
        setGeocodeResults(list);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Geocoding failed.');
    } finally {
      setSearching(false);
    }
  };

  // Init Leaflet map focused on Tamil Nadu first (clickable anywhere in the world!)
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;
    const map = L.map(mapContainerRef.current, {
      center: [10.85, 78.69],
      zoom: 7,
      minZoom: 2,
      worldCopyJump: true,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; OpenStreetMap contributors (ODbL)',
    }).addTo(map);
    map.fitBounds(TN_BOUNDS, { padding: [14, 14] });
    const grp = L.layerGroup().addTo(map);
    map.on('click', (ev: L.LeafletMouseEvent) => {
      void runCheck({ lat: ev.latlng.lat, lon: ev.latlng.lng });
    });
    mapRef.current = map;
    layerRef.current = grp;
    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, [runCheck]);

  // Draw selected location + risk halo + nearby real cyclones
  useEffect(() => {
    const grp = layerRef.current;
    const map = mapRef.current;
    if (!grp || !map || !result) return;
    grp.clearLayers();
    const { lat, lon, label } = result.location;
    const haloColor =
      result.overallCategory === 'HIGH'
        ? '#ef4444'
        : result.overallCategory === 'MEDIUM'
          ? '#f59e0b'
          : '#14b8a6';
    L.circle([lat, lon], {
      radius: 14000,
      color: haloColor,
      fillColor: haloColor,
      fillOpacity: 0.16,
      weight: 2,
    }).addTo(grp);
    L.marker([lat, lon])
      .bindPopup(
        `<div style="font-size:12px;color:#0f172a;">
          <strong>${escapeHtml(label)}</strong><br/>
          Score: <b>${result.overallScore ?? 'N/A'}/100</b> (${escapeHtml(result.overallCategory)})<br/>
          ${lat.toFixed(4)}°, ${lon.toFixed(4)}°
        </div>`,
      )
      .addTo(grp)
      .openPopup();
    map.setView([lat, lon], result.relevantStorms.some((s) => s.status === 'ACTIVE') ? 5 : 9, {
      animate: true,
    });

    for (const s of result.relevantStorms) {
      L.circleMarker([s.lat, s.lon], {
        radius: 9,
        fillColor: s.status === 'ACTIVE' ? '#ef4444' : '#f97316',
        color: '#fff',
        weight: 1.5,
        fillOpacity: 0.85,
      })
        .bindTooltip(`${s.name} (${s.distanceKm} km away · ${s.source})`, { direction: 'top' })
        .addTo(grp);
      L.polyline(
        [
          [s.lat, s.lon],
          [lat, lon],
        ],
        { color: '#f97316', weight: 1, dashArray: '4,6', opacity: 0.7 },
      ).addTo(grp);
    }
  }, [result]);

  const toggleCompare = (id: string) => {
    setCompareIds((prev) =>
      prev.includes(id)
        ? prev.filter((x) => x !== id)
        : prev.length >= 3
          ? [...prev.slice(1), id]
          : [...prev, id],
    );
  };

  const comparedEntries = history.filter((e) => compareIds.includes(e.id));

  const renderHazardIcon = (id: ThreatModuleResult['id']) => {
    switch (id) {
      case 'coastal':
        return <Waves className="h-4 w-4 text-sky-400" />;
      case 'ocean-inland':
        return <Wind className="h-4 w-4 text-teal-400" />;
      case 'hilly-flash':
        return <Mountain className="h-4 w-4 text-emerald-400" />;
      case 'river':
        return <Radio className="h-4 w-4 text-indigo-400" />;
      default:
        return <CloudRain className="h-4 w-4 text-cyan-400" />;
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-800 bg-[#0b1628] text-slate-200 hover:border-teal-500/60"
            aria-label="Back"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <h1 className="flex items-center gap-2 font-display text-xl font-bold text-white sm:text-2xl">
              <Compass className="h-5 w-5 text-teal-400" />
              {language === 'ta'
                ? 'இட வெள்ள அபாயச் சோதனையாளர்'
                : 'Manual Location Flood Threat Checker'}
            </h1>
            <p className="text-xs text-slate-400">
              Free Public APIs (Nominatim · Overpass · Open-Meteo Weather/Marine/GloFAS · GDACS · NOAA NHC) — No Paid APIs
            </p>
          </div>
        </div>
      </div>

      {/* Location Input Card */}
      <form onSubmit={handleGeocode} className="rounded-2xl border border-slate-800 bg-[#0b1628] p-4 space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={locationName}
              onChange={(e) => setLocationName(e.target.value)}
              placeholder={
                language === 'ta'
                  ? 'இடம் / கிராமம் / நகரம் / மாவட்டம் உள்ளிடவும்...'
                  : 'Enter any location, village, town, district, or city in the world...'
              }
              className="min-h-[42px] w-full rounded-xl border border-slate-700 bg-[#060e1a] pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:border-teal-500 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => setShowDetailedForm((v) => !v)}
            className="min-h-[42px] rounded-xl border border-slate-700 bg-[#101f36] px-3.5 text-xs font-semibold text-slate-200 hover:border-teal-500/50 whitespace-nowrap"
          >
            {showDetailedForm ? 'Hide Details' : 'Address / Lat-Lon'}
          </button>
          <button
            type="submit"
            disabled={searching || analyzing}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-teal-500 px-5 text-xs font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-50 whitespace-nowrap"
          >
            {searching || analyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <MapPin className="h-4 w-4" />}
            {language === 'ta' ? 'அபாயம் சோதி' : 'Check Flood Threat'}
          </button>
        </div>

        {showDetailedForm && (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 pt-1">
            <input
              type="text"
              value={village}
              onChange={(e) => setVillage(e.target.value)}
              placeholder="Village / Town"
              className="min-h-[38px] rounded-lg border border-slate-700 bg-[#060e1a] px-3 text-xs text-white placeholder:text-slate-500"
            />
            <input
              type="text"
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
              placeholder="District"
              className="min-h-[38px] rounded-lg border border-slate-700 bg-[#060e1a] px-3 text-xs text-white placeholder:text-slate-500"
            />
            <input
              type="text"
              value={stateName}
              onChange={(e) => setStateName(e.target.value)}
              placeholder="State"
              className="min-h-[38px] rounded-lg border border-slate-700 bg-[#060e1a] px-3 text-xs text-white placeholder:text-slate-500"
            />
            <input
              type="text"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder="Country"
              className="min-h-[38px] rounded-lg border border-slate-700 bg-[#060e1a] px-3 text-xs text-white placeholder:text-slate-500"
            />
            <input
              type="text"
              value={postalCode}
              onChange={(e) => setPostalCode(e.target.value)}
              placeholder="Postal Code"
              className="min-h-[38px] rounded-lg border border-slate-700 bg-[#060e1a] px-3 text-xs text-white placeholder:text-slate-500"
            />
            <input
              type="text"
              value={latInput}
              onChange={(e) => setLatInput(e.target.value)}
              placeholder="Latitude (e.g. 13.08)"
              className="min-h-[38px] rounded-lg border border-slate-700 bg-[#060e1a] px-3 font-mono text-xs text-white placeholder:text-slate-500"
            />
            <input
              type="text"
              value={lonInput}
              onChange={(e) => setLonInput(e.target.value)}
              placeholder="Longitude (e.g. 80.27)"
              className="min-h-[38px] rounded-lg border border-slate-700 bg-[#060e1a] px-3 font-mono text-xs text-white placeholder:text-slate-500"
            />
            <button
              type="button"
              onClick={() => {
                const lat = Number(latInput);
                const lon = Number(lonInput);
                if (Number.isFinite(lat) && Number.isFinite(lon)) {
                  void runCheck({ lat, lon });
                }
              }}
              className="min-h-[38px] rounded-lg border border-teal-500/45 bg-teal-500/15 px-3 text-xs font-semibold text-teal-200 hover:bg-teal-500/25"
            >
              Check Lat/Lon
            </button>
          </div>
        )}

        {/* Quick Tamil Nadu Presets */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[11px] font-semibold text-teal-400">Tamil Nadu Quick Check:</span>
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                setLocationName(p.label);
                void runCheck({
                  lat: p.lat,
                  lon: p.lon,
                  label: p.label,
                  district: p.district,
                  state: p.state,
                  country: p.country,
                });
              }}
              className="rounded-lg border border-slate-800 bg-[#101f36] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-teal-400/70"
            >
              {p.label}
            </button>
          ))}
        </div>

        {/* Disambiguation results from Nominatim */}
        {geocodeResults.length > 0 && (
          <div className="divide-y divide-slate-800 rounded-xl border border-slate-700 bg-[#060e1a]">
            {geocodeResults.map((place, idx) => (
              <button
                key={`${place.lat}-${place.lon}-${idx}`}
                type="button"
                onClick={() => {
                  setGeocodeResults([]);
                  void runCheck({
                    lat: place.lat,
                    lon: place.lon,
                    label: place.name,
                    village: place.village,
                    district: place.district,
                    state: place.state,
                    country: place.country,
                    postalCode: place.postalCode,
                  });
                }}
                className="flex w-full items-start justify-between gap-3 px-3.5 py-2.5 text-left text-xs hover:bg-slate-800/60"
              >
                <div>
                  <p className="font-semibold text-white">{place.name}</p>
                  <p className="text-[11px] text-slate-400 line-clamp-1">{place.displayName}</p>
                </div>
                <span className="shrink-0 font-mono text-[10px] text-teal-300">
                  {place.lat.toFixed(2)}°, {place.lon.toFixed(2)}°
                </span>
              </button>
            ))}
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-lg border border-red-500/40 bg-red-950/35 px-3 py-2 text-xs text-red-200">
            {error}
          </p>
        )}
      </form>

      {/* Interactive Selection Map */}
      <div className="overflow-hidden rounded-2xl border border-slate-800 bg-[#0b1628]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-2 text-[11px] text-slate-400">
          <span>Click anywhere on the map (Tamil Nadu default, zoom out for India/World) to inspect flood threats.</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => mapRef.current?.fitBounds(TN_BOUNDS, { padding: [14, 14] })}
              className="rounded border border-teal-500/40 px-2 py-0.5 text-[10px] font-semibold text-teal-300"
            >
              Tamil Nadu
            </button>
            <button
              type="button"
              onClick={() => mapRef.current?.fitBounds([[6.4, 67.8], [35.8, 97.6]], { padding: [16, 16] })}
              className="rounded border border-slate-700 px-2 py-0.5 text-[10px] text-slate-300"
            >
              India
            </button>
            <button
              type="button"
              onClick={() => mapRef.current?.setView([15, 60], 2)}
              className="rounded border border-slate-700 px-2 py-0.5 text-[10px] text-slate-300"
            >
              World
            </button>
          </div>
        </div>
        <div ref={mapContainerRef} className="h-[340px] w-full bg-[#060e1a]" />
      </div>

      {/* Offline / Cached Indicator */}
      {(isCachedView || !isOnline) && result && (
        <div role="status" className="rounded-xl border border-amber-500/45 bg-amber-950/40 px-4 py-2.5 text-xs text-amber-100">
          <strong>Offline / Cached Snapshot:</strong> Last checked at{' '}
          <span className="font-mono">{new Date(result.analyzedAt).toLocaleString()}</span>. Fresh assessment cannot be completed while offline.
        </div>
      )}

      {/* Result Screen */}
      {result && (
        <div className="space-y-4">
          {/* Overall Summary Hero */}
          <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded border border-teal-500/40 bg-teal-500/15 px-2 py-0.5 text-[10px] font-bold text-teal-300">
                    {result.location.environmentType.replace('_', ' & ')}
                  </span>
                  <span className={`rounded border px-2 py-0.5 text-[10px] font-bold ${catBadge(result.overallCategory)}`}>
                    {result.overallCategory} (Experimental)
                  </span>
                </div>
                <h2 className="font-display text-2xl font-bold text-white">{result.location.label}</h2>
                <p className="text-xs text-slate-400">
                  {[result.location.village, result.location.district, result.location.state, result.location.country, result.location.postalCode]
                    .filter(Boolean)
                    .join(', ') || 'Coordinates selected'}
                  {' · '}
                  <span className="font-mono text-slate-300">
                    {result.location.lat.toFixed(4)}°, {result.location.lon.toFixed(4)}°
                  </span>
                </p>
                <p className="text-xs text-slate-300">
                  Elevation:{' '}
                  <strong>{result.location.elevationM !== null ? `${Math.round(result.location.elevationM)} m` : 'Unavailable'}</strong>
                  {' · '}Coastline:{' '}
                  <strong>{result.location.nearestCoastlineKm !== null ? `~${result.location.nearestCoastlineKm} km` : 'Inland / >18 km'}</strong>
                  {' · '}Confidence: <strong>{result.overallConfidencePct}%</strong>
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] uppercase tracking-wide text-slate-400">Overall Threat Score</p>
                <p className="font-mono text-4xl font-bold text-white tabular-nums">
                  {result.overallScore !== null ? result.overallScore : '—'}
                  <span className="text-base text-slate-500">/100</span>
                </p>
                <p className="text-[10px] text-slate-400">
                  {isCachedView ? 'Cached' : result.freshness.toUpperCase()} ·{' '}
                  {new Date(result.analyzedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </p>
              </div>
            </div>

            {/* Weather, Ocean & Nearby Water Bodies Strip */}
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 border-t border-slate-800 pt-4 text-xs">
              <div>
                <p className="text-slate-400">Forecast Rain (24h / 72h)</p>
                <p className="mt-0.5 font-mono font-semibold text-white">
                  {result.weatherSummary.forecast24hRainMm ?? '—'} / {result.weatherSummary.forecast72hRainMm ?? '—'} mm
                </p>
              </div>
              <div>
                <p className="text-slate-400">River Discharge (GloFAS)</p>
                <p className="mt-0.5 font-mono font-semibold text-white">
                  {result.hydrologySummary.riverDischargeM3s !== null
                    ? `${result.hydrologySummary.riverDischargeM3s} m³/s`
                    : 'Missing'}
                </p>
              </div>
              <div>
                <p className="text-slate-400">Nearest Wave / Sea Level</p>
                <p className="mt-0.5 font-mono font-semibold text-white">
                  {result.oceanSummary.waveHeightM !== null ? `${result.oceanSummary.waveHeightM} m` : '—'} /{' '}
                  {result.oceanSummary.seaLevelMslM !== null ? `${result.oceanSummary.seaLevelMslM} m` : '—'}
                </p>
              </div>
              <div>
                <p className="text-slate-400">Nearby Water Bodies</p>
                <p className="mt-0.5 font-medium text-sky-300 truncate">
                  {result.location.nearbyWaterBodies.length > 0
                    ? result.location.nearbyWaterBodies.map((w) => `${w.name} (${w.distanceKm} km)`).join(', ')
                    : 'None detected ≤12 km'}
                </p>
              </div>
            </div>
          </section>

          {/* 5 Separate Hazard Modules (A–E) */}
          <section className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {result.hazards.map((h) => (
              <article key={h.id} className="rounded-2xl border border-slate-800 bg-[#0b1628] p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {renderHazardIcon(h.id)}
                    <h3 className="text-sm font-bold text-white">
                      {h.code}. {language === 'ta' ? h.titleTa : h.titleEn}
                    </h3>
                  </div>
                  <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold ${catBadge(h.category)}`}>
                    {h.relevant ? h.category : 'N/A'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">{h.relevanceReasonEn}</p>
                {h.relevant && (
                  <>
                    <div className="flex items-baseline justify-between">
                      <span className="font-mono text-xl font-bold text-white">
                        {h.score !== null ? `${h.score}/100` : '—'}
                      </span>
                      <span className="text-[10px] text-slate-400">Confidence: {h.confidencePct}%</span>
                    </div>
                    <div className="space-y-1 border-t border-slate-800 pt-2 text-[11px]">
                      {h.factors.map((f) => (
                        <div key={f.labelEn} className="flex justify-between gap-2">
                          <span className="text-slate-400">{f.labelEn}</span>
                          <span className={f.status === 'OK' ? 'font-mono text-slate-200' : 'text-amber-300'}>
                            {f.valueText}
                          </span>
                        </div>
                      ))}
                    </div>
                    <p className="text-[11px] leading-relaxed text-teal-200/90">
                      {(language === 'ta' ? h.safetyTipsTa[0] : h.safetyTipsEn[0]) || h.safetyTipsEn[0]}
                    </p>
                  </>
                )}
              </article>
            ))}
          </section>

          {/* Relevant Storms (Real Official Feeds Only) */}
          <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-4 space-y-2.5">
            <h3 className="flex items-center gap-2 text-sm font-bold text-white">
              <Wind className="h-4 w-4 text-red-400" />
              Relevant Official Cyclones & Disturbances (≤2500 km)
            </h3>
            {result.relevantStorms.length === 0 ? (
              <p className="text-xs text-slate-400">
                No active or recent tropical cyclones currently reported within 2500 km by NOAA NHC or GDACS.
              </p>
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {result.relevantStorms.map((s) => (
                  <div key={s.id} className="rounded-xl border border-slate-800 bg-[#101f36] p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-white">{s.name}</span>
                      <span className="font-mono text-amber-300">{s.distanceKm} km</span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      {s.source} · {s.status} · Alert: {s.alertLevel} · {s.basin}
                    </p>
                    {s.impactWindowNote && <p className="text-[11px] text-red-200">{s.impactWindowNote}</p>}
                    <a
                      href={s.officialUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-300 hover:underline"
                    >
                      Official Advisory <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Disclaimer */}
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/35 bg-amber-950/25 px-4 py-3 text-xs text-amber-100">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <p className="font-semibold">
                {language === 'ta' ? result.officialGuidanceTa : result.officialGuidanceEn}
              </p>
              <p className="mt-1 text-[11px] text-amber-200/80">
                {language === 'ta' ? result.disclaimerTa : result.disclaimerEn}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Location History & Side-by-Side Comparison */}
      <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-bold text-white">
            <History className="h-4 w-4 text-teal-400" />
            Saved Location History ({history.length})
          </h3>
          {history.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setHistory(clearThreatHistory());
                setCompareIds([]);
              }}
              className="text-xs font-medium text-red-300 hover:text-red-200"
            >
              Clear All
            </button>
          )}
        </div>

        {history.length === 0 ? (
          <p className="text-xs text-slate-400">
            Previously checked locations will be stored locally here for offline viewing, monitoring, and side-by-side comparison.
          </p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {history.map((entry) => {
              const comparing = compareIds.includes(entry.id);
              return (
                <div key={entry.id} className="rounded-xl border border-slate-800 bg-[#101f36] p-3 text-xs space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setResult({ ...entry.result, freshness: isOnline ? entry.result.freshness : 'cached' });
                        setIsCachedView(!isOnline);
                        setLatInput(entry.lat.toFixed(4));
                        setLonInput(entry.lon.toFixed(4));
                      }}
                      className="text-left"
                    >
                      <p className="font-semibold text-white hover:text-teal-300">{entry.label}</p>
                      <p className="font-mono text-[10px] text-slate-400">
                        {entry.lat.toFixed(2)}°, {entry.lon.toFixed(2)}° ·{' '}
                        {new Date(entry.savedAt).toLocaleDateString()}
                      </p>
                    </button>
                    <span className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-bold ${catBadge(entry.result.overallCategory)}`}>
                      {entry.result.overallScore ?? '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setHistory(toggleMonitorEntry(entry.id))}
                        className={`inline-flex items-center gap-1 text-[11px] ${
                          entry.monitored ? 'text-amber-300 font-semibold' : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Star className={`h-3 w-3 ${entry.monitored ? 'fill-amber-300' : ''}`} />
                        {entry.monitored ? 'Monitored' : 'Monitor'}
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleCompare(entry.id)}
                        className={`text-[11px] font-medium ${comparing ? 'text-teal-300' : 'text-slate-400 hover:text-white'}`}
                      >
                        {comparing ? '✓ Comparing' : 'Compare'}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setHistory(removeThreatEntry(entry.id));
                        setCompareIds((prev) => prev.filter((x) => x !== entry.id));
                      }}
                      className="text-slate-500 hover:text-red-300"
                      aria-label="Remove location"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Side-by-Side Comparison Table */}
        {comparedEntries.length >= 2 && (
          <div className="overflow-x-auto rounded-xl border border-teal-500/35 bg-[#060e1a] p-3">
            <p className="mb-2 text-xs font-bold text-teal-300">Side-by-Side Assessment Comparison</p>
            <table className="w-full min-w-[460px] text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-1.5 pr-3">Metric</th>
                  {comparedEntries.map((e) => (
                    <th key={e.id} className="py-1.5 px-2 text-white">{e.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-slate-200">
                <tr>
                  <td className="py-1.5 pr-3 text-slate-400">Overall Score</td>
                  {comparedEntries.map((e) => (
                    <td key={e.id} className="py-1.5 px-2 font-mono font-bold">
                      {e.result.overallScore ?? '—'}/100 ({e.result.overallCategory})
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-1.5 pr-3 text-slate-400">Environment</td>
                  {comparedEntries.map((e) => (
                    <td key={e.id} className="py-1.5 px-2">{e.result.location.environmentType}</td>
                  ))}
                </tr>
                <tr>
                  <td className="py-1.5 pr-3 text-slate-400">Elevation</td>
                  {comparedEntries.map((e) => (
                    <td key={e.id} className="py-1.5 px-2 font-mono">
                      {e.result.location.elevationM !== null ? `${Math.round(e.result.location.elevationM)} m` : '—'}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-1.5 pr-3 text-slate-400">24h Forecast Rain</td>
                  {comparedEntries.map((e) => (
                    <td key={e.id} className="py-1.5 px-2 font-mono">
                      {e.result.weatherSummary.forecast24hRainMm ?? '—'} mm
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-1.5 pr-3 text-slate-400">River Discharge</td>
                  {comparedEntries.map((e) => (
                    <td key={e.id} className="py-1.5 px-2 font-mono">
                      {e.result.hydrologySummary.riverDischargeM3s ?? '—'} m³/s
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
