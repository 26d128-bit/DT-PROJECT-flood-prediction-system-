import React, { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  Compass,
  ExternalLink,
  Globe2,
  Layers,
  Loader2,
  Mountain,
  Radio,
  RefreshCw,
  ShieldAlert,
  Waves,
  Wind,
} from 'lucide-react';
import type { Language } from '../types/flood';
import type { MultiHazardStation } from '../types/multiHazard';
import type {
  GlobalCycloneRecord,
  OceanDataClassification,
  OceanModelResult,
  OceanOverviewPayload,
  OceanToLandAnalysisResponse,
} from '../types/ocean';
import {
  fetchMultiHazardStations,
  fetchOceanOverview,
  fetchOceanStormDetail,
  runOceanImpactAnalysis,
} from '../lib/api';
import { cacheOceanOverview, getCachedOceanOverview } from '../lib/offlineDb';

interface OceanIntelligenceScreenProps {
  language: Language;
  isOnline: boolean;
  onBack: () => void;
  onOpenStation?: (env: 'hilly' | 'coastal' | 'remote', stationId: string) => void;
}

type LayerKey =
  | 'sst'
  | 'rain'
  | 'wind'
  | 'pressure'
  | 'cyclones'
  | 'waves'
  | 'seaLevel'
  | 'coastal'
  | 'inland'
  | 'esp32';

const LAYER_META: Array<{ key: LayerKey; labelEn: string; labelTa: string; color: string }> = [
  { key: 'cyclones', labelEn: 'Cyclone Tracks', labelTa: 'புயல் பாதைகள்', color: 'bg-red-500' },
  { key: 'sst', labelEn: 'Ocean Temp (SST)', labelTa: 'கடல் வெப்பம்', color: 'bg-orange-400' },
  { key: 'rain', labelEn: 'Precipitation', labelTa: 'மழைப் பொழிவு', color: 'bg-sky-400' },
  { key: 'wind', labelEn: 'Wind Speed/Dir', labelTa: 'காற்று வேகம்/திசை', color: 'bg-teal-400' },
  { key: 'pressure', labelEn: 'Pressure Systems', labelTa: 'காற்றழுத்தம்', color: 'bg-purple-400' },
  { key: 'waves', labelEn: 'Wave Height', labelTa: 'அலை உயரம்', color: 'bg-cyan-400' },
  { key: 'seaLevel', labelEn: 'Sea-Level Anomaly', labelTa: 'கடல் மட்ட உயர்வு', color: 'bg-indigo-400' },
  { key: 'coastal', labelEn: 'Coastal Exposure', labelTa: 'கடற்கரை ஆபத்து', color: 'bg-amber-400' },
  { key: 'inland', labelEn: 'Inland Rain Risk', labelTa: 'உள்நாட்டு மழை', color: 'bg-emerald-400' },
  { key: 'esp32', labelEn: 'Remote Sensors', labelTa: 'தொலை உணரிகள்', color: 'bg-lime-400' },
];

function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sstColor(temp: number | null): string {
  if (temp === null) return '#64748b';
  if (temp >= 29.5) return '#ef4444';
  if (temp >= 27.5) return '#f97316';
  if (temp >= 24) return '#eab308';
  if (temp >= 18) return '#14b8a6';
  return '#38bdf8';
}

function badgeClass(cat: OceanDataClassification): string {
  switch (cat) {
    case 'OFFICIAL_WARNING':
      return 'border-red-500/50 bg-red-500/15 text-red-200';
    case 'OBSERVED':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200';
    case 'FORECAST':
      return 'border-sky-500/40 bg-sky-500/15 text-sky-200';
    default:
      return 'border-amber-500/40 bg-amber-500/15 text-amber-200';
  }
}

function riskColor(cat: string): string {
  switch (cat) {
    case 'CRITICAL':
      return 'text-red-400';
    case 'HIGH':
      return 'text-orange-300';
    case 'MODERATE':
      return 'text-amber-300';
    case 'LOW':
      return 'text-emerald-300';
    default:
      return 'text-slate-400';
  }
}

const TN_OCEAN_BOUNDS: L.LatLngBoundsExpression = [
  [7.6, 75.8],
  [14.0, 82.0],
];

const INDIA_OCEAN_BOUNDS: L.LatLngBoundsExpression = [
  [3.5, 64.0],
  [28.5, 96.5],
];

export const OceanIntelligenceScreen: React.FC<OceanIntelligenceScreenProps> = ({
  language,
  isOnline,
  onBack,
  onOpenStation,
}) => {
  const [mapFocus, setMapFocus] = useState<'tn' | 'india' | 'world'>('tn');
  const [overview, setOverview] = useState<OceanOverviewPayload | null>(null);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [stations, setStations] = useState<MultiHazardStation[]>([]);
  const [selectedStorm, setSelectedStorm] = useState<GlobalCycloneRecord | null>(null);
  const [impact, setImpact] = useState<OceanToLandAnalysisResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [impactLoading, setImpactLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAllSources, setShowAllSources] = useState(false);

  const [layers, setLayers] = useState<Record<LayerKey, boolean>>({
    cyclones: true,
    sst: true,
    rain: false,
    wind: true,
    pressure: false,
    waves: false,
    seaLevel: false,
    coastal: true,
    inland: false,
    esp32: true,
  });

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const overlayGroupRef = useRef<L.LayerGroup | null>(null);

  const loadImpactForTarget = useCallback(
    async (lat: number, lon: number, targetName: string) => {
      if (!isOnline) return;
      setImpactLoading(true);
      try {
        const res = await runOceanImpactAnalysis({ lat, lon, targetName });
        setImpact(res);
      } catch {
        // Keep previous impact cleanly
      } finally {
        setImpactLoading(false);
      }
    },
    [isOnline],
  );

  const loadOverview = useCallback(
    async (forceRefresh = false) => {
      setLoading(true);
      setError(null);
      try {
        if (!isOnline) {
          const cached = await getCachedOceanOverview();
          if (cached) {
            setOverview({ ...cached.payload, isStale: true });
            setCachedAt(cached.cachedAt);
          } else {
            setError('Offline and no cached ocean snapshot available yet.');
          }
          setLoading(false);
          return;
        }
        const [ov, stRes] = await Promise.all([
          fetchOceanOverview(forceRefresh),
          fetchMultiHazardStations().catch(() => ({ stations: [] as MultiHazardStation[] })),
        ]);
        setOverview(ov);
        setCachedAt(null);
        setStations(stRes.stations);
        void cacheOceanOverview(ov);
        // Auto-run initial 3-model analysis for the Bay of Bengal → South India corridor
        void loadImpactForTarget(11.4, 80.2, 'Bay of Bengal → Tamil Nadu Corridor');
      } catch (err) {
        const cached = await getCachedOceanOverview();
        if (cached) {
          setOverview({ ...cached.payload, isStale: true });
          setCachedAt(cached.cachedAt);
        } else {
          setError(err instanceof Error ? err.message : 'Unable to load ocean intelligence data.');
        }
      } finally {
        setLoading(false);
      }
    },
    [isOnline, loadImpactForTarget],
  );

  useEffect(() => {
    void loadOverview(false);
  }, [loadOverview]);

  const handleSelectStorm = useCallback(
    async (storm: GlobalCycloneRecord) => {
      setSelectedStorm(storm);
      if (mapRef.current) {
        mapRef.current.setView([storm.lat, storm.lon], 5, { animate: true });
      }
      if (isOnline) {
        try {
          const detail = await fetchOceanStormDetail(storm.id);
          setSelectedStorm(detail);
        } catch {
          // keep summary point
        }
        void loadImpactForTarget(storm.lat, storm.lon, storm.name);
      }
    },
    [isOnline, loadImpactForTarget],
  );

  // Initialize Leaflet map prioritized on Tamil Nadu & Indian Seas (switchable to India / World)
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;
    const map = L.map(mapContainerRef.current, {
      center: [10.85, 79.1],
      zoom: 6,
      minZoom: 2,
      worldCopyJump: true,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 12,
      attribution: '&copy; OpenStreetMap contributors (ODbL) | Open-Meteo | GDACS | NOAA NHC',
    }).addTo(map);
    // Subtle Tamil Nadu priority zone indicator
    L.rectangle(
      [
        [8.02, 76.15],
        [13.62, 80.42],
      ],
      {
        color: '#14b8a6',
        weight: 1.5,
        dashArray: '5,5',
        fillOpacity: 0.04,
        interactive: false,
      },
    ).addTo(map);
    map.fitBounds(TN_OCEAN_BOUNDS, { padding: [14, 14] });
    const group = L.layerGroup().addTo(map);
    map.on('click', (e: L.LeafletMouseEvent) => {
      const { lat, lng } = e.latlng;
      void loadImpactForTarget(
        lat,
        lng,
        `Ocean/Land Point (${lat.toFixed(1)}°, ${lng.toFixed(1)}°)`,
      );
    });
    mapRef.current = map;
    overlayGroupRef.current = group;
    return () => {
      map.remove();
      mapRef.current = null;
      overlayGroupRef.current = null;
    };
  }, [loadImpactForTarget]);

  // Render toggleable ocean, storm, and station layers
  useEffect(() => {
    const group = overlayGroupRef.current;
    if (!group || !overview) return;
    group.clearLayers();

    for (const pt of overview.oceanPoints) {
      if (layers.sst) {
        const col = sstColor(pt.seaSurfaceTempC);
        const circle = L.circleMarker([pt.lat, pt.lon], {
          radius: 11,
          fillColor: col,
          color: pt.disturbanceFlag === 'HIGH_ENERGY' ? '#ef4444' : '#0f172a',
          weight: pt.disturbanceFlag === 'HIGH_ENERGY' ? 2.5 : 1,
          fillOpacity: 0.65,
        });
        circle.bindPopup(
          `<div style="font-size:12px;color:#0f172a;min-width:165px;">
            <strong>${escapeHtml(pt.name)}</strong><br/>
            <span style="color:#475569">${escapeHtml(pt.basin)}</span><br/>
            SST: <b>${pt.seaSurfaceTempC !== null ? `${pt.seaSurfaceTempC} °C` : 'Missing'}</b><br/>
            Waves: <b>${pt.waveHeightM !== null ? `${pt.waveHeightM} m` : 'Missing'}</b><br/>
            Pressure: <b>${pt.pressureHpa !== null ? `${pt.pressureHpa} hPa` : 'Missing'}</b><br/>
            Wind: <b>${pt.windSpeedKmh !== null ? `${pt.windSpeedKmh} km/h` : 'Missing'}</b><br/>
            Moisture Index: <b>${pt.moistureTransportProxy !== null ? `${pt.moistureTransportProxy}/100` : 'Missing'}</b>
          </div>`,
        );
        circle.addTo(group);
      }

      if (layers.rain && pt.precipitationMm !== null) {
        L.circleMarker([pt.lat, pt.lon], {
          radius: Math.max(6, Math.min(20, 6 + pt.precipitationMm * 1.4)),
          fillColor: '#38bdf8',
          color: '#0284c7',
          weight: 1,
          fillOpacity: pt.precipitationMm > 0 ? 0.55 : 0.18,
        })
          .bindTooltip(`${pt.name}: ${pt.precipitationMm} mm precip`, { direction: 'top' })
          .addTo(group);
      }

      if (layers.waves && pt.waveHeightM !== null) {
        L.circleMarker([pt.lat, pt.lon], {
          radius: Math.max(6, Math.min(18, pt.waveHeightM * 4.2)),
          fillColor: '#22d3ee',
          color: '#0891b2',
          weight: 1.5,
          fillOpacity: 0.35,
        })
          .bindTooltip(`${pt.name}: ${pt.waveHeightM} m waves`, { direction: 'bottom' })
          .addTo(group);
      }

      if (layers.seaLevel && pt.seaLevelAnomalyM !== null) {
        L.circleMarker([pt.lat, pt.lon], {
          radius: 14,
          fillColor: '#818cf8',
          color: '#6366f1',
          weight: 1.5,
          fillOpacity: 0.28,
        })
          .bindTooltip(`${pt.name}: ${pt.seaLevelAnomalyM} m MSL`, { direction: 'right' })
          .addTo(group);
      }

      if (layers.pressure && pt.pressureHpa !== null) {
        const isLow = pt.pressureHpa <= 1006;
        L.marker([pt.lat, pt.lon], {
          icon: L.divIcon({
            className: 'fg-press-lbl',
            html: `<div style="padding:1px 5px;border-radius:6px;font-size:10px;font-weight:700;white-space:nowrap;border:1px solid ${isLow ? '#ef4444' : '#475569'};background:${isLow ? 'rgba(127,29,29,0.9)' : 'rgba(15,23,42,0.85)'};color:${isLow ? '#fecaca' : '#e2e8f0'}">${Math.round(pt.pressureHpa)} hPa</div>`,
            iconSize: [52, 18],
          }),
        }).addTo(group);
      }

      if (layers.wind && pt.windSpeedKmh !== null && pt.windDirDeg !== null) {
        L.marker([pt.lat, pt.lon], {
          icon: L.divIcon({
            className: 'fg-wind-arrow',
            html: `<div style="transform:rotate(${pt.windDirDeg}deg);color:#2dd4bf;font-size:15px;font-weight:900;text-shadow:0 1px 4px #000;" title="${escapeHtml(`${pt.windSpeedKmh} km/h`)}">↑</div>`,
            iconSize: [16, 16],
          }),
        }).addTo(group);
      }
    }

    if (layers.cyclones) {
      for (const c of overview.cyclones) {
        const col =
          c.alertLevel === 'Red'
            ? '#ef4444'
            : c.alertLevel === 'Orange'
              ? '#f97316'
              : c.alertLevel === 'Green'
                ? '#22c55e'
                : '#38bdf8';
        const marker = L.marker([c.lat, c.lon], {
          icon: L.divIcon({
            className: 'fg-cyclone-marker',
            html: `<div style="width:22px;height:22px;border-radius:9999px;border:2px solid #fff;background:${col};display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;color:#fff;box-shadow:0 0 12px ${col};">🌀</div>`,
            iconSize: [22, 22],
          }),
        });
        marker.bindTooltip(`${c.name} (${c.source} · ${c.status})`, { direction: 'top' });
        marker.on('click', () => {
          void handleSelectStorm(c);
        });
        marker.addTo(group);
      }

      if (selectedStorm?.polygons?.length) {
        for (const poly of selectedStorm.polygons) {
          const stroke =
            poly.color === 'red'
              ? '#ef4444'
              : poly.color === 'orange'
                ? '#f97316'
                : poly.color === 'green'
                  ? '#22c55e'
                  : '#38bdf8';
          L.polygon(poly.coordinates, {
            color: stroke,
            fillColor: stroke,
            fillOpacity: 0.16,
            weight: 1.5,
          })
            .bindTooltip(`${selectedStorm.name}: ${poly.label}`, { sticky: true })
            .addTo(group);
        }
      }
    }

    // Coastal, Inland/Hilly, and Remote station overlays
    for (const st of stations) {
      if (st.environment === 'coastal' && !layers.coastal) continue;
      if (st.environment === 'hilly' && !layers.inland) continue;
      if (st.environment === 'remote' && !layers.esp32) continue;
      const col =
        st.environment === 'coastal'
          ? '#f59e0b'
          : st.environment === 'hilly'
            ? '#10b981'
            : '#a3e635';
      const mk = L.circleMarker([st.lat, st.lon], {
        radius: 6,
        fillColor: col,
        color: '#060e1a',
        weight: 1.5,
        fillOpacity: 0.95,
      });
      mk.bindPopup(
        `<div style="font-size:12px;color:#0f172a;">
          <strong>${escapeHtml(st.name)}</strong><br/>
          <span>${escapeHtml(st.environment.toUpperCase())} · ${escapeHtml(st.region)}</span>
        </div>`,
      );
      mk.on('click', () => {
        if (onOpenStation) {
          // Still load ocean impact on click
          void loadImpactForTarget(st.lat, st.lon, st.name);
        }
      });
      mk.addTo(group);
    }
  }, [overview, stations, layers, selectedStorm, handleSelectStorm, onOpenStation, loadImpactForTarget]);

  const toggleLayer = (key: LayerKey) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const modelCards: OceanModelResult[] = impact
    ? [
        impact.analysis.coastalFloodModel,
        impact.analysis.inlandFlashFloodModel,
        impact.analysis.mountainRiverFloodModel,
      ]
    : [];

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
              <Globe2 className="h-5 w-5 text-teal-400" />
              {language === 'ta'
                ? 'தமிழ்நாடு, இந்தியா & உலகக் கடல்சார் நுண்ணறிவு'
                : 'Tamil Nadu, India & Ocean Intelligence'}
            </h1>
            <p className="text-xs text-slate-400">
              {language === 'ta'
                ? 'முதன்மை: தமிழ்நாடு & இந்தியக் கடல் | நேரலை இலவச API: Open-Meteo, GloFAS, GDACS & NOAA'
                : 'Priority: Tamil Nadu Coast & India Seas · Live Free Feeds: Open-Meteo, GloFAS, GDACS & NOAA NHC'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview(true)}
          disabled={loading || !isOnline}
          className="inline-flex min-h-[38px] items-center gap-2 rounded-xl border border-slate-700 bg-[#0b1628] px-3.5 text-xs font-semibold text-slate-200 hover:border-teal-500/60 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          {language === 'ta' ? 'புதுப்பி' : 'Refresh Live Ocean Data'}
        </button>
      </div>

      {/* Offline / Stale Cache Notice */}
      {(!isOnline || overview?.isStale) && (
        <div role="status" className="rounded-xl border border-amber-500/45 bg-amber-950/40 px-4 py-2.5 text-xs text-amber-100">
          <strong className="font-semibold">
            {language === 'ta' ? 'சேமிக்கப்பட்ட ஆஃப்லைன் தரவு (நேரலை அல்ல): ' : 'Cached Offline Snapshot (NOT Live): '}
          </strong>
          {cachedAt
            ? `Saved ${new Date(cachedAt).toLocaleString()}. `
            : ''}
          Observation timestamp:{' '}
          <span className="font-mono">{overview?.fetchedAt ? new Date(overview.fetchedAt).toLocaleString() : 'Unavailable'}</span>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-red-500/45 bg-red-950/35 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Top KPI Strip */}
      {overview && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-slate-800 bg-[#0b1628] p-3.5">
            <p className="text-[11px] text-slate-400">Active Official Cyclones</p>
            <p className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">
              {overview.activeCycloneCount}
            </p>
            <p className="text-[10px] text-emerald-400">NOAA NHC + GDACS</p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-[#0b1628] p-3.5">
            <p className="text-[11px] text-slate-400">Recent Storm Tracks (90d)</p>
            <p className="mt-1 font-mono text-2xl font-bold text-white tabular-nums">
              {overview.recentCycloneCount}
            </p>
            <p className="text-[10px] text-sky-400">Zero fabricated tracks</p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-[#0b1628] p-3.5">
            <p className="text-[11px] text-slate-400">Ocean Disturbance Flags</p>
            <p className="mt-1 font-mono text-2xl font-bold text-amber-300 tabular-nums">
              {overview.disturbanceCount}
            </p>
            <p className="text-[10px] text-slate-400">{overview.oceanPoints.length} global basins</p>
          </div>
          <div className="rounded-2xl border border-slate-800 bg-[#0b1628] p-3.5">
            <p className="text-[11px] text-slate-400">Observation Time</p>
            <p className="mt-1 font-mono text-sm font-semibold text-teal-300">
              {new Date(overview.fetchedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </p>
            <p className="text-[10px] text-slate-400">
              {overview.isStale ? 'Stale Cache' : 'Fresh (10m TTL)'}
            </p>
          </div>
        </div>
      )}

      {/* Independent Layer Toggles */}
      <div className="rounded-2xl border border-slate-800 bg-[#0b1628] p-3.5">
        <p className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-slate-200">
          <Layers className="h-3.5 w-3.5 text-teal-400" />
          {language === 'ta' ? 'சுயாதீன வரைபட அடுக்குகள்' : 'Independent Map Layers (Toggle Any Combination)'}
        </p>
        <div className="flex flex-wrap gap-2">
          {LAYER_META.map((lm) => {
            const on = layers[lm.key];
            return (
              <button
                key={lm.key}
                type="button"
                onClick={() => toggleLayer(lm.key)}
                className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium transition-colors ${
                  on
                    ? 'border-teal-400/60 bg-teal-500/15 text-teal-100'
                    : 'border-slate-800 bg-[#060e1a] text-slate-400 hover:border-slate-600'
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${lm.color} ${on ? 'opacity-100' : 'opacity-30'}`} />
                {language === 'ta' ? lm.labelTa : lm.labelEn}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Split: Priority Tamil Nadu / India / World Map + Storm Feed */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="overflow-hidden rounded-2xl border border-slate-800 bg-[#0b1628] lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3 py-2 text-[11px] text-slate-400">
            <div className="flex items-center gap-1 rounded-lg border border-slate-700/80 bg-[#060e1a] p-0.5">
              <button
                type="button"
                onClick={() => {
                  setMapFocus('tn');
                  mapRef.current?.fitBounds(TN_OCEAN_BOUNDS, { padding: [14, 14], animate: true });
                }}
                className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition-colors ${
                  mapFocus === 'tn' ? 'bg-teal-500 text-slate-950' : 'text-teal-300 hover:bg-slate-800'
                }`}
              >
                {language === 'ta' ? 'தமிழ்நாடு' : 'Tamil Nadu'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMapFocus('india');
                  mapRef.current?.fitBounds(INDIA_OCEAN_BOUNDS, { padding: [16, 16], animate: true });
                }}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  mapFocus === 'india' ? 'bg-sky-500 text-slate-950' : 'text-slate-200 hover:bg-slate-800'
                }`}
              >
                {language === 'ta' ? 'இந்தியா & கடல்' : 'India & Seas'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMapFocus('world');
                  mapRef.current?.setView([12, 55], 2, { animate: true });
                }}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  mapFocus === 'world' ? 'bg-slate-200 text-slate-950' : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                }`}
              >
                {language === 'ta' ? 'உலகம்' : 'World Ocean'}
              </button>
            </div>
            <span className="text-[11px] text-slate-400">
              Click any storm or map point for 3-model impact analysis
            </span>
          </div>
          <div ref={mapContainerRef} className="h-[440px] w-full bg-[#060e1a]" />
        </div>

        {/* Real Official Storm List */}
        <aside className="rounded-2xl border border-slate-800 bg-[#0b1628] p-4 lg:col-span-4 flex flex-col max-h-[480px]">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <h2 className="flex items-center gap-2 font-display text-sm font-bold text-white">
              <Wind className="h-4 w-4 text-red-400" />
              {language === 'ta' ? 'உலகப் புயல்கள் (அதிகாரப்பூர்வ)' : 'Official Global Cyclones'}
            </h2>
            <span className="text-[10px] font-semibold uppercase tracking-wide text-emerald-400">
              Live Feed
            </span>
          </div>
          <div className="mt-3 space-y-2 overflow-y-auto pr-1 flex-1">
            {loading && (
              <div className="flex items-center justify-center py-8 text-xs text-slate-400">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-teal-400" />
                Loading official storm feeds...
              </div>
            )}
            {!loading && overview && overview.cyclones.length === 0 && (
              <p className="rounded-xl border border-slate-800 bg-[#101f36] p-3 text-xs text-slate-300">
                No active or recent tropical cyclones currently reported by NOAA NHC or GDACS. FloodGuard AI never generates fabricated storm tracks.
              </p>
            )}
            {overview?.cyclones.map((c) => {
              const active = selectedStorm?.id === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => void handleSelectStorm(c)}
                  className={`w-full rounded-xl border p-3 text-left transition-colors ${
                    active
                      ? 'border-teal-400 bg-teal-500/15'
                      : 'border-slate-800 bg-[#101f36] hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-xs text-white truncate">{c.name}</span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        c.alertLevel === 'Red'
                          ? 'bg-red-500/20 text-red-300'
                          : c.alertLevel === 'Orange'
                            ? 'bg-orange-500/20 text-orange-200'
                            : 'bg-emerald-500/15 text-emerald-300'
                      }`}
                    >
                      {c.status} · {c.alertLevel}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {c.basin} · {c.countryOrRegion || 'Open Ocean'}
                  </p>
                  <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                    {c.source} · {c.lat.toFixed(1)}°, {c.lon.toFixed(1)}°
                  </p>
                </button>
              );
            })}
          </div>
        </aside>
      </div>

      {/* Selected Storm Details Banner */}
      {selectedStorm && (
        <section className="rounded-2xl border border-red-500/35 bg-[#0b1628] p-5 space-y-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className={`inline-block rounded border px-2 py-0.5 text-[10px] font-semibold ${badgeClass(selectedStorm.dataType)}`}>
                {selectedStorm.dataType} · {selectedStorm.source}
              </span>
              <h2 className="mt-1 font-display text-lg font-bold text-white">{selectedStorm.name}</h2>
              <p className="text-xs text-slate-300">
                {selectedStorm.basin} · {selectedStorm.countryOrRegion} · {selectedStorm.lat.toFixed(2)}°, {selectedStorm.lon.toFixed(2)}°
              </p>
            </div>
            <a
              href={selectedStorm.officialUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-teal-500/45 bg-teal-500/15 px-3 text-xs font-semibold text-teal-200 hover:bg-teal-500/25"
            >
              Official Advisory <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
          <p className="text-xs text-slate-400">
            {selectedStorm.uncertaintyNote} Wind/forecast polygons shown on map:{' '}
            <strong className="text-white">{selectedStorm.polygons?.length ?? 0}</strong>.
          </p>
        </section>
      )}

      {/* Regional Impact Panel — 3 SEPARATE Prediction Models */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 font-display text-lg font-bold text-white">
              <Compass className="h-5 w-5 text-teal-400" />
              {language === 'ta'
                ? 'பிராந்திய தாக்கப் பகுப்பாய்வு (3 தனித்தனி மாதிரிகள்)'
                : `Regional Impact Analysis — ${impact?.analysis.targetName ?? 'Select a point or storm'}`}
            </h2>
            <p className="text-xs text-slate-400">
              Ocean Coastal Flood, Inland Flash Flood, and Mountain/River Basin Flood are evaluated independently.
            </p>
          </div>
          {impactLoading && (
            <span className="inline-flex items-center gap-1.5 text-xs text-teal-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Running 3 models...
            </span>
          )}
        </div>

        {impact && (
          <>
            <div className="grid gap-4 md:grid-cols-3">
              {modelCards.map((m, idx) => (
                <article key={m.modelId} className="rounded-2xl border border-slate-800 bg-[#0b1628] p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {idx === 0 && <Waves className="h-4 w-4 text-sky-400" />}
                      {idx === 1 && <Radio className="h-4 w-4 text-amber-400" />}
                      {idx === 2 && <Mountain className="h-4 w-4 text-emerald-400" />}
                      <h3 className="text-sm font-bold text-white">
                        {language === 'ta' ? m.titleTa : m.titleEn}
                      </h3>
                    </div>
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className={`font-mono text-2xl font-bold tabular-nums ${riskColor(m.category)}`}>
                      {m.score !== null ? `${m.score}/100` : '—'}
                    </span>
                    <span className={`text-xs font-semibold ${riskColor(m.category)}`}>{m.category}</span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${badgeClass(m.classification)}`}>
                      {m.classification}
                    </span>
                    <span>Confidence: {m.confidencePct}%</span>
                  </div>
                  <div className="space-y-1.5 border-t border-slate-800 pt-2.5 text-xs">
                    {m.factors.map((f) => (
                      <div key={f.labelEn} className="flex items-center justify-between gap-2">
                        <span className="text-slate-400 truncate">
                          {language === 'ta' ? f.labelTa : f.labelEn}
                        </span>
                        <span className="font-mono text-slate-200 shrink-0">{f.valueText}</span>
                      </div>
                    ))}
                  </div>
                  {m.missingInputs.length > 0 && (
                    <p className="rounded-lg bg-amber-950/35 px-2.5 py-1.5 text-[11px] text-amber-200">
                      Missing (not treated as 0): {m.missingInputs.join(', ')}
                    </p>
                  )}
                </article>
              ))}
            </div>

            {/* Prediction Timeline */}
            <div className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5">
              <h3 className="mb-3 flex items-center gap-2 font-display text-sm font-bold text-white">
                <Clock className="h-4 w-4 text-teal-400" />
                {language === 'ta'
                  ? 'முன்னறிவிப்பு காலவரிசை (துல்லியமான வெள்ள நேரம் கணிக்கப்படாது)'
                  : 'Prediction Timeline (Windows Only — No Invented Exact Flood Time)'}
              </h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {impact.analysis.timeline.map((step) => (
                  <div key={step.phase} className="rounded-xl border border-slate-800 bg-[#101f36] p-3">
                    <span className={`inline-block rounded border px-1.5 py-0.5 text-[9px] font-semibold ${badgeClass(step.classification)}`}>
                      {step.classification}
                    </span>
                    <p className="mt-1.5 text-xs font-bold text-white">
                      {language === 'ta' ? step.windowLabelTa : step.windowLabelEn}
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                      {language === 'ta' ? step.detailTa : step.detailEn}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Vulnerable Zones & Nearby Stations */}
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border border-slate-800 bg-[#0b1628] p-4 space-y-2.5">
                <h3 className="text-sm font-bold text-white">Potentially Affected Regions</h3>
                {impact.analysis.impactedZones.map((z) => (
                  <div key={z.zoneType} className="flex items-start justify-between gap-3 rounded-xl border border-slate-800 bg-[#101f36] p-3 text-xs">
                    <div>
                      <p className="font-semibold text-white">{language === 'ta' ? z.labelTa : z.labelEn}</p>
                      <p className="text-[11px] text-slate-400">{z.noteEn}</p>
                    </div>
                    <span className={`shrink-0 font-mono font-bold ${riskColor(z.riskCategory)}`}>
                      {z.riskCategory}
                    </span>
                  </div>
                ))}
              </div>

              <div className="rounded-2xl border border-slate-800 bg-[#0b1628] p-4 space-y-2.5">
                <h3 className="text-sm font-bold text-white">Nearby Monitoring Stations (≤1200 km)</h3>
                {impact.nearbyStations.length === 0 ? (
                  <p className="text-xs text-slate-400">No linked stations within 1200 km of this open-ocean point.</p>
                ) : (
                  impact.nearbyStations.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => onOpenStation?.(st.environment, st.id)}
                      className="flex w-full items-center justify-between rounded-xl border border-slate-800 bg-[#101f36] p-3 text-left text-xs hover:border-teal-500/60"
                    >
                      <div>
                        <p className="font-semibold text-white">{language === 'ta' ? st.nameTa : st.name}</p>
                        <p className="text-[11px] text-slate-400 capitalize">{st.environment} · {st.region}</p>
                      </div>
                      <span className="font-mono text-teal-300">{st.distanceKm} km</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </>
        )}
      </section>

      {/* Safety Notice & Free Dataset Attribution */}
      <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-4 space-y-3">
        <div className="flex items-start gap-2.5 text-xs text-amber-100">
          <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
          <p>
            {language === 'ta' ? overview?.disclaimerTa : overview?.disclaimerEn}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAllSources((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-300 hover:text-teal-200"
        >
          <AlertTriangle className="h-3.5 w-3.5" />
          {showAllSources ? 'Hide Free Data Sources & Licences' : 'View Free Data Sources, Licences & Official Warning Portals'}
        </button>
        {showAllSources && overview && (
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 pt-1">
            {overview.dataSources.map((ds) => (
              <a
                key={ds.id}
                href={ds.url}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-xl border border-slate-800 bg-[#101f36] p-3 text-xs hover:border-teal-500/50"
              >
                <p className="font-semibold text-white">{ds.name}</p>
                <p className="mt-1 text-[11px] text-slate-400">{ds.role}</p>
                <p className="mt-1.5 text-[10px] text-teal-300">
                  {ds.statusNote} · {ds.licence}
                </p>
              </a>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
