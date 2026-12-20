import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertTriangle,
  ArrowLeft,
  Bookmark,
  CheckCircle2,
  Clock,
  Loader2,
  Navigation,
  Route,
  Trash2,
} from 'lucide-react';
import type {
  FloodRiskAssessment,
  Language,
  RouteAlternative,
  SavedRoute,
} from '../types/flood';
import { HILL_LOCATIONS, RISK_ZONES } from '../data/locations';
import { findSafeRoutes } from '../lib/api';
import { formatRiskLevel, getTranslations } from '../lib/i18n';
import {
  createDestinationIcon,
  createRiskMarkerIcon,
  createUserLocationIcon,
  escapeHtml,
  FOUR_TIER_COLORS,
  getFourTierLabel,
  mapZoneBaseToFourTier,
} from './map/mapHelpers';

export interface RouteEndpoint {
  name: string;
  lat: number;
  lon: number;
}

interface SafeRouteScreenProps {
  language: Language;
  assessment: FloodRiskAssessment | null;
  savedRoutes: SavedRoute[];
  initialFrom?: RouteEndpoint | null;
  initialTo?: RouteEndpoint | null;
  onSaveRoute: (route: Omit<SavedRoute, 'id' | 'userId' | 'createdAtIso'>) => Promise<void>;
  onDeleteRoute: (routeId: string) => Promise<void>;
  onBack: () => void;
}

const CUSTOM_FROM_ID = 'custom-from';
const CUSTOM_TO_ID = 'custom-to';

function matchHillId(endpoint?: RouteEndpoint | null): string | null {
  if (!endpoint) return null;
  const hit = HILL_LOCATIONS.find(
    (loc) =>
      Math.abs(loc.lat - endpoint.lat) < 0.002 &&
      Math.abs(loc.lon - endpoint.lon) < 0.002,
  );
  return hit ? hit.id : null;
}

export const SafeRouteScreen: React.FC<SafeRouteScreenProps> = ({
  language,
  assessment,
  savedRoutes,
  initialFrom,
  initialTo,
  onSaveRoute,
  onDeleteRoute,
  onBack,
}) => {
  const t = getTranslations(language);
  const [fromId, setFromId] = useState(() =>
    initialFrom ? matchHillId(initialFrom) ?? CUSTOM_FROM_ID : 'mettupalayam',
  );
  const [toId, setToId] = useState(() =>
    initialTo ? matchHillId(initialTo) ?? CUSTOM_TO_ID : 'ooty',
  );
  const [routes, setRoutes] = useState<RouteAlternative[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedFlagId, setSavedFlagId] = useState<string | null>(null);
  const [routeDisclaimer, setRouteDisclaimer] = useState<{ en: string; ta: string } | null>(null);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const riskLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (initialFrom) {
      setFromId(matchHillId(initialFrom) ?? CUSTOM_FROM_ID);
    }
    if (initialTo) {
      setToId(matchHillId(initialTo) ?? CUSTOM_TO_ID);
    }
  }, [initialFrom, initialTo]);

  const resolveEndpoint = (id: string): RouteEndpoint | null => {
    if (id === CUSTOM_FROM_ID && initialFrom) return initialFrom;
    if (id === CUSTOM_TO_ID && initialTo) return initialTo;
    const loc = HILL_LOCATIONS.find((l) => l.id === id);
    if (!loc) return null;
    return {
      name: language === 'ta' ? loc.nameTa : loc.name,
      lat: loc.lat,
      lon: loc.lon,
    };
  };

  const resolveRawEndpointName = (id: string): string => {
    if (id === CUSTOM_FROM_ID && initialFrom) return initialFrom.name;
    if (id === CUSTOM_TO_ID && initialTo) return initialTo.name;
    const loc = HILL_LOCATIONS.find((l) => l.id === id);
    return loc ? loc.name : '';
  };

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;
    const map = L.map(mapContainerRef.current, {
      center: [11.35, 76.82],
      zoom: 11,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
    }).addTo(map);

    riskLayerRef.current = L.layerGroup().addTo(map);
    routeLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const handleResize = () => map.invalidateSize();
    window.addEventListener('resize', handleResize);
    window.setTimeout(() => map.invalidateSize(), 150);

    return () => {
      window.removeEventListener('resize', handleResize);
      map.remove();
      mapRef.current = null;
      riskLayerRef.current = null;
      routeLayerRef.current = null;
    };
  }, []);

  // Render 4-tier estimated flood risk zones on route map without rebuilding map
  useEffect(() => {
    const group = riskLayerRef.current;
    if (!group) return;
    group.clearLayers();

    RISK_ZONES.forEach((zone) => {
      const tier = mapZoneBaseToFourTier(zone.baseRisk);
      const color = FOUR_TIER_COLORS[tier];
      const title = escapeHtml(language === 'ta' ? zone.nameTa : zone.name);
      const tierLabel = escapeHtml(getFourTierLabel(tier, language));
      const popupHtml = `<div style="min-width:190px">
        <div style="font-size:11px;font-weight:700;color:${color}">${tierLabel}</div>
        <div style="font-weight:700;font-size:13px;color:#fff;margin-top:2px;">${title}</div>
        <div style="font-size:10px;color:#94a3b8;margin-top:4px;">Reference corridor estimate — not a live sensor reading.</div>
      </div>`;

      L.circle([zone.lat, zone.lon], {
        radius: zone.radiusM,
        color,
        weight: 1.5,
        fillColor: color,
        fillOpacity: 0.16,
      })
        .bindPopup(popupHtml)
        .addTo(group);

      L.marker([zone.lat, zone.lon], { icon: createRiskMarkerIcon(tier) })
        .bindPopup(popupHtml)
        .addTo(group);
    });
  }, [language]);

  // Draw route polylines and start/destination markers
  useEffect(() => {
    const map = mapRef.current;
    const layer = routeLayerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();

    const bounds = L.latLngBounds([]);
    routes.forEach((route) => {
      const isSelected = route.id === selectedRouteId;
      const color = route.isRecommended
        ? '#14b8a6'
        : route.riskLevel === 'HIGH'
          ? '#ef4444'
          : '#f59e0b';

      const line = L.polyline(route.coordinates, {
        color,
        weight: isSelected ? 6 : 3.5,
        opacity: isSelected ? 0.95 : 0.45,
        dashArray: route.isRecommended ? undefined : '6 6',
      }).addTo(layer);

      line.on('click', () => setSelectedRouteId(route.id));
      bounds.extend(line.getBounds());
    });

    const fromLoc = resolveEndpoint(fromId);
    const toLoc = resolveEndpoint(toId);
    if (fromLoc) {
      L.marker([fromLoc.lat, fromLoc.lon], {
        icon: fromId === CUSTOM_FROM_ID ? createUserLocationIcon() : createDestinationIcon(),
        zIndexOffset: 900,
      })
        .bindPopup(
          `<div style="font-size:12px;color:#fff;"><b>${language === 'ta' ? 'புறப்படும் இடம்' : 'Start'}:</b> ${escapeHtml(fromLoc.name)}</div>`,
        )
        .addTo(layer);
      bounds.extend([fromLoc.lat, fromLoc.lon]);
    }
    if (toLoc) {
      L.marker([toLoc.lat, toLoc.lon], {
        icon: createDestinationIcon(),
        zIndexOffset: 850,
      })
        .bindPopup(
          `<div style="font-size:12px;color:#fff;"><b>${language === 'ta' ? 'சேருமிடம்' : 'Destination'}:</b> ${escapeHtml(toLoc.name)}</div>`,
        )
        .addTo(layer);
      bounds.extend([toLoc.lat, toLoc.lon]);
    }

    if (routes.length > 0 && bounds.isValid()) {
      map.fitBounds(bounds, { padding: [36, 36] });
    } else if (fromLoc && toLoc && (Math.abs(fromLoc.lat - toLoc.lat) > 0.005 || Math.abs(fromLoc.lon - toLoc.lon) > 0.005)) {
      map.fitBounds(bounds, { padding: [48, 48] });
    } else if (fromLoc) {
      map.setView([fromLoc.lat, fromLoc.lon], 12);
    }
  }, [routes, selectedRouteId, fromId, toId, language, initialFrom, initialTo]);

  const handleFindRoutes = async () => {
    const fromLoc = resolveEndpoint(fromId);
    const toLoc = resolveEndpoint(toId);
    if (!fromLoc || !toLoc) return;
    if (
      Math.abs(fromLoc.lat - toLoc.lat) < 0.001 &&
      Math.abs(fromLoc.lon - toLoc.lon) < 0.001
    ) {
      setError(
        language === 'ta'
          ? 'வெவ்வேறு புறப்படும் மற்றும் செல்லும் இடங்களைத் தேர்ந்தெடுக்கவும்.'
          : 'Please choose two different locations.',
      );
      return;
    }

    setLoading(true);
    setError(null);
    setSavedFlagId(null);
    try {
      const result = await findSafeRoutes({
        fromLat: fromLoc.lat,
        fromLon: fromLoc.lon,
        toLat: toLoc.lat,
        toLon: toLoc.lon,
        weatherRiskScore: assessment?.score,
      });
      setRoutes(result.routes);
      setRouteDisclaimer({ en: result.disclaimerEn, ta: result.disclaimerTa });
      setSelectedRouteId(result.routes[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to calculate road routes.');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (route: RouteAlternative) => {
    const fromLoc = resolveEndpoint(fromId);
    const toLoc = resolveEndpoint(toId);
    if (!fromLoc || !toLoc) return;
    const fromRaw = resolveRawEndpointName(fromId) || fromLoc.name;
    const toRaw = resolveRawEndpointName(toId) || toLoc.name;
    setSavingId(route.id);
    try {
      await onSaveRoute({
        name: `${fromRaw} → ${toRaw}`.slice(0, 140),
        fromName: fromRaw,
        toName: toRaw,
        fromLat: fromLoc.lat,
        fromLon: fromLoc.lon,
        toLat: toLoc.lat,
        toLon: toLoc.lon,
        distanceKm: route.distanceKm,
        durationMin: route.durationMin,
        safetyRating: route.riskLevel,
        hasInsufficientData: Boolean(route.hasInsufficientData),
      });
      setSavedFlagId(route.id);
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-6 animate-fg-enter">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700/80 bg-[#0b1628] text-slate-200 hover:border-teal-500/50 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div>
          <p className="text-xs font-medium text-teal-400">OSRM Routing · {t.estimatedModelLabel}</p>
          <h1 className="font-display text-2xl font-bold text-white">{t.routeTitle}</h1>
        </div>
      </div>

      {/* Controls */}
      <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5">
        <div className="grid gap-4 md:grid-cols-12 md:items-end">
          <div className="md:col-span-4">
            <label htmlFor="route-from" className="mb-1.5 block text-xs font-medium text-slate-300">
              {t.startLocation}
            </label>
            <select
              id="route-from"
              value={fromId}
              onChange={(e) => setFromId(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-[#101f36] px-3 text-sm text-white focus:border-teal-500 focus:outline-none"
            >
              {initialFrom && matchHillId(initialFrom) === null && (
                <option value={CUSTOM_FROM_ID}>
                  {initialFrom.name} ({initialFrom.lat.toFixed(3)}°, {initialFrom.lon.toFixed(3)}°)
                </option>
              )}
              {HILL_LOCATIONS.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {language === 'ta' ? loc.nameTa : loc.name}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-4">
            <label htmlFor="route-to" className="mb-1.5 block text-xs font-medium text-slate-300">
              {t.destinationLocation}
            </label>
            <select
              id="route-to"
              value={toId}
              onChange={(e) => setToId(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-[#101f36] px-3 text-sm text-white focus:border-teal-500 focus:outline-none"
            >
              {initialTo && matchHillId(initialTo) === null && (
                <option value={CUSTOM_TO_ID}>
                  {initialTo.name} ({initialTo.lat.toFixed(3)}°, {initialTo.lon.toFixed(3)}°)
                </option>
              )}
              {HILL_LOCATIONS.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {language === 'ta' ? loc.nameTa : loc.name}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-4">
            <button
              type="button"
              onClick={handleFindRoutes}
              disabled={loading}
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-teal-500 px-5 text-sm font-semibold text-slate-950 transition-colors hover:bg-teal-400 disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Navigation className="h-4 w-4" />}
              {loading ? t.findingRoutes : t.findRoutesBtn}
            </button>
          </div>
        </div>
        {error && (
          <p role="alert" className="mt-3 text-sm text-red-300">
            {error}
          </p>
        )}
        {!assessment && (
          <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-950/25 px-3 py-2 text-xs text-amber-200">
            {language === 'ta'
              ? 'தற்போதைய வெள்ள அபாய மதிப்பீடு கிடைக்கவில்லை. வழிகள் குறிப்பு மலைப்பகுதி தரவுகளை மட்டுமே அடிப்படையாகக் கொண்டு ஒப்பிடப்படும்.'
              : 'Live flood-risk data is currently unavailable. Routes are compared against reference hill corridors only and may not reflect active flooding.'}
          </p>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Route Map */}
        <div className="overflow-hidden rounded-2xl border border-slate-800 bg-[#0b1628] lg:col-span-7">
          <div ref={mapContainerRef} className="h-[380px] w-full sm:h-[440px]" />
        </div>

        {/* Route Comparison Cards */}
        <div className="space-y-3 lg:col-span-5">
          {routes.length === 0 ? (
            <div className="flex h-full min-h-[220px] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-700 bg-[#0b1628]/60 p-6 text-center">
              <Route className="h-8 w-8 text-teal-400" />
              <p className="mt-3 text-sm font-medium text-slate-200">
                {language === 'ta'
                  ? 'வழிகளைக் கணக்கிட மேலே உள்ள பொத்தானை அழுத்தவும்.'
                  : 'Select start and destination points to compare routes against flood-risk zones.'}
              </p>
            </div>
          ) : (
            routes.map((route) => {
              const isSelected = route.id === selectedRouteId;
              const badgeColor =
                route.riskLevel === 'HIGH'
                  ? 'text-red-400'
                  : route.riskLevel === 'MEDIUM'
                    ? 'text-amber-400'
                    : 'text-teal-400';

              return (
                <div
                  key={route.id}
                  onClick={() => setSelectedRouteId(route.id)}
                  className={`cursor-pointer rounded-2xl border p-4 transition-colors ${
                    isSelected
                      ? 'border-teal-400 bg-[#0f2238]'
                      : 'border-slate-800 bg-[#0b1628] hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-medium text-teal-400">
                        {route.isRecommended ? t.recommendedRoute : t.alternateRoute}
                      </p>
                      <h3 className="mt-0.5 font-display text-base font-bold text-white">
                        {language === 'ta' ? route.labelTa : route.labelEn}
                      </h3>
                    </div>
                    <span className={`text-xs font-bold ${badgeColor}`}>
                      {formatRiskLevel(route.riskLevel, language)} ({route.riskScore})
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-300">
                    <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                      <Route className="h-3.5 w-3.5 text-teal-400" />
                      {route.distanceKm} km
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                      <Clock className="h-3.5 w-3.5 text-sky-400" />
                      {route.durationMin} min
                    </span>
                  </div>

                  <p className="mt-2.5 flex items-start gap-2 text-xs leading-relaxed text-slate-300">
                    {route.intersectedZones.length > 0 ? (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    ) : (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-400" />
                    )}
                    <span>{language === 'ta' ? route.advisoryTa : route.advisoryEn}</span>
                  </p>

                  <p className="mt-1.5 text-[11px] text-slate-400">
                    {language === 'ta' ? route.elevationGainNoteTa : route.elevationGainNoteEn}
                  </p>

                  {route.hasInsufficientData && (
                    <p className="mt-2 rounded-lg border border-amber-500/30 bg-amber-950/25 px-2.5 py-1.5 text-[11px] text-amber-200">
                      {language === 'ta' ? route.insufficientDataNoteTa : route.insufficientDataNoteEn}
                    </p>
                  )}

                  <div className="mt-3 flex justify-end">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSave(route);
                      }}
                      disabled={savingId === route.id || savedFlagId === route.id}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-3 text-xs font-medium text-slate-100 hover:border-teal-500/60 disabled:opacity-60"
                    >
                      <Bookmark className="h-3.5 w-3.5 text-teal-400" />
                      {savedFlagId === route.id ? t.routeSaved : t.saveRoute}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {routeDisclaimer && (
        <p className="rounded-xl border border-slate-800 bg-[#0b1628]/70 px-4 py-3 text-xs leading-relaxed text-slate-400">
          {language === 'ta' ? routeDisclaimer.ta : routeDisclaimer.en}
        </p>
      )}

      {/* Saved Routes List from Firestore */}
      {savedRoutes.length > 0 && (
        <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5">
          <h2 className="mb-3 font-display text-base font-semibold text-white">
            {t.savedRoutesTitle}
          </h2>
          <div className="divide-y divide-slate-800">
            {savedRoutes.map((sr) => (
              <div key={sr.id} className="flex items-center justify-between gap-4 py-3">
                <div>
                  <p className="text-sm font-semibold text-white">{sr.name}</p>
                  <p className="text-xs text-slate-400 tabular-nums">
                    {sr.distanceKm} km · {formatRiskLevel(sr.safetyRating, language)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteRoute(sr.id)}
                  aria-label="Delete saved route"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-red-950/40 hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
