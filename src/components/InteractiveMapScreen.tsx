import React, { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CloudRain,
  Compass,
  Globe,
  Layers,
  Loader2,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Navigation,
  PhoneCall,
  Radio,
  Route,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  FloodRiskAssessment,
  GeocodeResult,
  HillLocation,
  Language,
  RouteAlternative,
  WeatherPayload,
} from '../types/flood';
import {
  HILL_LOCATIONS,
  RISK_ZONES,
  VERIFIED_SHELTERS,
  type EmergencyShelter,
} from '../data/locations';
import {
  fetchLiveWeather,
  fetchMultiHazardStations,
  fetchRemoteStations,
  findSafeRoutes,
  searchLocations,
} from '../lib/api';
import { getCachedStations } from '../lib/offlineDb';
import { formatRiskLevel, getTranslations } from '../lib/i18n';
import {
  createDestinationIcon,
  createEnvironmentStationIcon,
  createRiskMarkerIcon,
  createShelterIcon,
  createUserLocationIcon,
  createWeatherBadgeIcon,
  escapeHtml,
  FOUR_TIER_COLORS,
  getCompassBearing,
  getFourTierLabel,
  haversineKm,
  mapZoneBaseToFourTier,
} from './map/mapHelpers';
import { CurrentLocationDetails, MapLegendPanel } from './map/MapLegendPanel';
import type { RouteEndpoint } from './SafeRouteScreen';
import type { EnvironmentType, MultiHazardStation } from '../types/multiHazard';

interface InteractiveMapScreenProps {
  language: Language;
  selectedLocation: HillLocation;
  weather: WeatherPayload | null;
  assessment: FloodRiskAssessment | null;
  onSelectLocation: (loc: HillLocation) => void;
  onOpenRouteFinder: (from?: RouteEndpoint | null, to?: RouteEndpoint | null) => void;
  onOpenStation?: (env: EnvironmentType, stationId: string) => void;
  focusTarget?: { lat: number; lon: number; label: string } | null;
}

const TILE_URLS = {
  osm: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
  topo: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
};

const TAMIL_NADU_BOUNDS: L.LatLngBoundsExpression = [
  [8.02, 76.15],
  [13.62, 80.42],
];

const INDIA_BOUNDS: L.LatLngBoundsExpression = [
  [6.4, 67.8],
  [35.8, 97.6],
];

const TN_QUICK_SPOTS = [
  { labelEn: 'Chennai Coast', labelTa: 'சென்னை', lat: 13.0827, lon: 80.2707, zoom: 11 },
  { labelEn: 'Ooty / Nilgiris', labelTa: 'நீலகிரி', lat: 11.4102, lon: 76.695, zoom: 11 },
  { labelEn: 'Nagapattinam', labelTa: 'நாகப்பட்டினம்', lat: 10.7672, lon: 79.8449, zoom: 11 },
  { labelEn: 'Kanyakumari', labelTa: 'கன்னியாகுமரி', lat: 8.0883, lon: 77.5385, zoom: 11 },
  { labelEn: 'Kolli Hills', labelTa: 'கொல்லிமலை', lat: 11.2485, lon: 78.3387, zoom: 11 },
  { labelEn: 'Masinagudi', labelTa: 'மசினகுடி', lat: 11.5733, lon: 76.6425, zoom: 11 },
];

export const InteractiveMapScreen: React.FC<InteractiveMapScreenProps> = ({
  language,
  selectedLocation,
  weather,
  assessment,
  onSelectLocation,
  onOpenRouteFinder,
  onOpenStation,
  focusTarget,
}) => {
  const t = getTranslations(language);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const riskLayerRef = useRef<L.LayerGroup | null>(null);
  const weatherLayerRef = useRef<L.LayerGroup | null>(null);
  const stationLayerRef = useRef<L.LayerGroup | null>(null);
  const shelterLayerRef = useRef<L.LayerGroup | null>(null);
  const shelterRouteLayerRef = useRef<L.LayerGroup | null>(null);
  const userMarkerRef = useRef<L.Marker | null>(null);
  const userAccuracyRef = useRef<L.Circle | null>(null);
  const destMarkerRef = useRef<L.Marker | null>(null);
  const watchIdRef = useRef<number | null>(null);

  // Layer toggles & UI state
  const [tileMode, setTileMode] = useState<'osm' | 'topo'>('osm');
  const [showFloodLayer, setShowFloodLayer] = useState(true);
  const [showWeatherLayer, setShowWeatherLayer] = useState(false);
  const [showStationsLayer, setShowStationsLayer] = useState(true);
  const [showSheltersLayer, setShowSheltersLayer] = useState(true);
  const [showLegend, setShowLegend] = useState(true);
  const [regionFocus, setRegionFocus] = useState<'tn' | 'india' | 'world'>('tn');
  const [stations, setStations] = useState<MultiHazardStation[]>([]);
  const [disconnectedIds, setDisconnectedIds] = useState<Set<string>>(new Set());

  // Live Browser Geolocation state
  const [locating, setLocating] = useState(false);
  const [livePos, setLivePos] = useState<{ lat: number; lon: number; accuracyM: number } | null>(null);
  const [liveWeather, setLiveWeather] = useState<WeatherPayload | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);

  // Search Destination state
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<GeocodeResult[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [destination, setDestination] = useState<{
    name: string;
    lat: number;
    lon: number;
    weather: WeatherPayload | null;
    loading: boolean;
  } | null>(null);

  // Cached live weather badges for Weather Layer
  const [weatherBadges, setWeatherBadges] = useState<
    Array<{ id: string; nameEn: string; nameTa: string; lat: number; lon: number; tempC: number; rainMm: number }>
  >([]);
  const [loadingWeatherLayer, setLoadingWeatherLayer] = useState(false);

  // Safest Route to Shelter state
  const [shelterRouteLoading, setShelterRouteLoading] = useState(false);
  const [shelterRouteError, setShelterRouteError] = useState<string | null>(null);
  const [targetShelter, setTargetShelter] = useState<EmergencyShelter | null>(null);
  const [shelterOrigin, setShelterOrigin] = useState<RouteEndpoint | null>(null);
  const [shelterRoutes, setShelterRoutes] = useState<RouteAlternative[]>([]);
  const [selectedShelterRouteId, setSelectedShelterRouteId] = useState<string | null>(null);
  const [shelterRouteDisclaimer, setShelterRouteDisclaimer] = useState<{ en: string; ta: string } | null>(null);
  const [shelterRouteSource, setShelterRouteSource] = useState<'osrm' | 'demo-corridor' | null>(null);

  // Initialize Leaflet + OpenStreetMap map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [10.85, 78.69],
      zoom: 7,
      zoomControl: true,
    });

    tileLayerRef.current = L.tileLayer(TILE_URLS.osm, {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
    }).addTo(map);

    riskLayerRef.current = L.layerGroup().addTo(map);
    weatherLayerRef.current = L.layerGroup().addTo(map);
    stationLayerRef.current = L.layerGroup().addTo(map);
    shelterLayerRef.current = L.layerGroup().addTo(map);
    shelterRouteLayerRef.current = L.layerGroup().addTo(map);
    map.fitBounds(TAMIL_NADU_BOUNDS, { padding: [16, 16] });
    mapRef.current = map;

    // Ensure proper sizing on mobile viewport changes
    const handleResize = () => map.invalidateSize();
    window.addEventListener('resize', handleResize);
    window.setTimeout(() => map.invalidateSize(), 150);

    return () => {
      window.removeEventListener('resize', handleResize);
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      riskLayerRef.current = null;
      weatherLayerRef.current = null;
      stationLayerRef.current = null;
      shelterLayerRef.current = null;
      shelterRouteLayerRef.current = null;
      userMarkerRef.current = null;
      userAccuracyRef.current = null;
      destMarkerRef.current = null;
    };
  }, []);

  // Load global multi-hazard stations (hilly, coastal, remote) with offline IndexedDB fallback
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [stRes, remRes] = await Promise.all([
          fetchMultiHazardStations(),
          fetchRemoteStations().catch(() => null),
        ]);
        if (!active) return;
        setStations(stRes.stations);
        if (remRes) {
          setDisconnectedIds(
            new Set(remRes.stations.filter((s) => !s.connected).map((s) => s.stationId)),
          );
        }
      } catch {
        const cached = await getCachedStations();
        if (active && cached.length) {
          setStations(cached.map((c) => c.station));
        }
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  // Render global Hilly / Coastal / Remote station markers
  useEffect(() => {
    const group = stationLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (!showStationsLayer) return;

    stations.forEach((st) => {
      const disconnected = disconnectedIds.has(st.id);
      const envLabel =
        st.environment === 'hilly'
          ? 'Hilly Station'
          : st.environment === 'coastal'
            ? 'Coastal Station'
            : disconnected
              ? 'Remote Node (Disconnected)'
              : 'Remote ESP32/LoRa Node';
      const title = escapeHtml(language === 'ta' ? st.nameTa : st.name);
      const region = escapeHtml(language === 'ta' ? st.regionTa : st.region);
      const desc = escapeHtml(language === 'ta' ? st.descriptionTa : st.descriptionEn);
      const color = disconnected
        ? '#ef4444'
        : st.environment === 'hilly'
          ? '#14b8a6'
          : st.environment === 'coastal'
            ? '#38bdf8'
            : '#f59e0b';

      const marker = L.marker([st.lat, st.lon], {
        icon: createEnvironmentStationIcon(st.environment, disconnected),
      });
      marker.bindPopup(
        `<div style="min-width:210px">
          <div style="font-size:10px;font-weight:700;color:${color};text-transform:uppercase;letter-spacing:0.04em;">${envLabel}</div>
          <div style="font-weight:700;font-size:14px;color:#fff;margin-top:2px;">${title}</div>
          <div style="font-size:11px;color:#94a3b8;">${region} · ${st.elevationM} m</div>
          <div style="font-size:12px;color:#cbd5e1;margin-top:4px;line-height:1.35;">${desc}</div>
          <div style="font-size:10px;color:#64748b;margin-top:6px;">Click marker again or use hub button to inspect readings.</div>
        </div>`,
      );
      marker.on('dblclick', () => onOpenStation?.(st.environment, st.id));
      marker.on('click', () => {
        if (onOpenStation) {
          marker.once('popupopen', () => {
            const el = marker.getPopup()?.getElement();
            if (!el || el.querySelector('.fg-open-station-btn')) return;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'fg-open-station-btn';
            btn.textContent = language === 'ta' ? 'நிலையத்தைத் திற' : 'Open Station Module';
            btn.style.cssText =
              'margin-top:8px;width:100%;padding:6px 10px;border-radius:8px;border:none;background:#14b8a6;color:#060e1a;font-weight:700;font-size:11px;cursor:pointer;';
            btn.onclick = () => onOpenStation(st.environment, st.id);
            el.querySelector('.leaflet-popup-content')?.appendChild(btn);
          });
        }
      });
      marker.addTo(group);
    });
  }, [showStationsLayer, stations, disconnectedIds, language, onOpenStation]);

  // Compute safest road route from current origin to nearest or chosen shelter (free OSRM)
  const getCurrentOrigin = useCallback((): RouteEndpoint => {
    if (livePos) {
      return {
        name: language === 'ta' ? 'என் நேரடி இடம்' : 'My Live Location',
        lat: livePos.lat,
        lon: livePos.lon,
      };
    }
    if (destination) {
      return {
        name: destination.name,
        lat: destination.lat,
        lon: destination.lon,
      };
    }
    return {
      name: language === 'ta' ? selectedLocation.nameTa : selectedLocation.name,
      lat: selectedLocation.lat,
      lon: selectedLocation.lon,
    };
  }, [livePos, destination, selectedLocation, language]);

  const computeShelterRoute = useCallback(
    async (preferredShelter?: EmergencyShelter) => {
      const origin = getCurrentOrigin();
      const sorted = [...VERIFIED_SHELTERS].sort(
        (a, b) =>
          haversineKm(origin.lat, origin.lon, a.lat, a.lon) -
          haversineKm(origin.lat, origin.lon, b.lat, b.lon),
      );
      const chosen = preferredShelter ?? sorted[0];
      if (!chosen) return;

      setShowSheltersLayer(true);
      setShelterOrigin(origin);
      setTargetShelter(chosen);
      setShelterRouteLoading(true);
      setShelterRouteError(null);
      setShelterRoutes([]);
      setSelectedShelterRouteId(null);
      setShelterRouteSource(null);

      try {
        const result = await findSafeRoutes({
          fromLat: origin.lat,
          fromLon: origin.lon,
          toLat: chosen.lat,
          toLon: chosen.lon,
          weatherRiskScore: assessment?.score,
        });
        setShelterRoutes(result.routes);
        setShelterRouteSource(result.source);
        setShelterRouteDisclaimer({ en: result.disclaimerEn, ta: result.disclaimerTa });
        const recommended = result.routes.find((r) => r.isRecommended) ?? result.routes[0];
        setSelectedShelterRouteId(recommended?.id ?? null);
      } catch (err) {
        const straightKm = haversineKm(origin.lat, origin.lon, chosen.lat, chosen.lon);
        const bearing = getCompassBearing(origin.lat, origin.lon, chosen.lat, chosen.lon);
        const baseMsg =
          err instanceof Error
            ? err.message
            : language === 'ta'
              ? 'சாலை வழித்தடச் சேவை தற்போது கிடைக்கவில்லை.'
              : 'Road routing service is currently unavailable.';
        setShelterRouteError(
          language === 'ta'
            ? `${baseMsg} நேர்கோட்டுத் தூரம்: ${straightKm.toFixed(1)} கி.மீ (${bearing}). பாதுகாப்பான தகவலுக்கு 112 / 1070 / 1077 அழைக்கவும்.`
            : `${baseMsg} Straight-line reference to shelter: ${straightKm.toFixed(1)} km (${bearing}). No simulated road path is shown; call 112 / 1070 / 1077 for live guidance.`,
        );
        if (mapRef.current) {
          mapRef.current.fitBounds(
            [
              [origin.lat, origin.lon],
              [chosen.lat, chosen.lon],
            ],
            { padding: [56, 56], animate: true },
          );
        }
      } finally {
        setShelterRouteLoading(false);
      }
    },
    [getCurrentOrigin, assessment?.score, language],
  );

  const handleClearShelterRoute = useCallback(() => {
    setTargetShelter(null);
    setShelterOrigin(null);
    setShelterRoutes([]);
    setSelectedShelterRouteId(null);
    setShelterRouteError(null);
    setShelterRouteDisclaimer(null);
    setShelterRouteSource(null);
  }, []);

  // Render Emergency Relief Shelters layer (with popup button to compute safest route)
  useEffect(() => {
    const group = shelterLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (!showSheltersLayer) return;

    VERIFIED_SHELTERS.forEach((shelter) => {
      const isSelected = targetShelter?.id === shelter.id;
      const title = escapeHtml(language === 'ta' ? shelter.nameTa : shelter.nameEn);
      const loc = escapeHtml(language === 'ta' ? shelter.locationTa : shelter.locationEn);
      const typeLabel = escapeHtml(language === 'ta' ? shelter.typeTa : shelter.typeEn);
      const note = escapeHtml(language === 'ta' ? shelter.noteTa : shelter.noteEn);

      const marker = L.marker([shelter.lat, shelter.lon], {
        icon: createShelterIcon(isSelected),
        zIndexOffset: isSelected ? 950 : 400,
      });

      marker.bindPopup(
        `<div style="min-width:220px">
          <div style="font-size:10px;font-weight:700;color:#34d399;text-transform:uppercase;letter-spacing:0.04em;">${typeLabel}</div>
          <div style="font-weight:700;font-size:14px;color:#fff;margin-top:2px;">${title}</div>
          <div style="font-size:11px;color:#cbd5e1;margin-top:2px;">${loc} · ${shelter.elevationM} m</div>
          <div style="font-size:11px;color:#fbbf24;margin-top:5px;line-height:1.35;">${note}</div>
        </div>`,
      );

      marker.on('popupopen', () => {
        const el = marker.getPopup()?.getElement();
        if (!el || el.querySelector('.fg-shelter-route-btn')) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fg-shelter-route-btn';
        btn.textContent =
          language === 'ta' ? 'இந்த முகாமிற்கு பாதுகாப்பான வழி' : 'Safest Route to This Shelter';
        btn.style.cssText =
          'margin-top:8px;width:100%;padding:7px 10px;border-radius:8px;border:none;background:#10b981;color:#052e16;font-weight:800;font-size:11px;cursor:pointer;';
        btn.onclick = () => {
          marker.closePopup();
          void computeShelterRoute(shelter);
        };
        el.querySelector('.leaflet-popup-content')?.appendChild(btn);
      });

      marker.addTo(group);
    });
  }, [showSheltersLayer, targetShelter, language, computeShelterRoute]);

  // Draw computed safest shelter route & alternatives directly on the Live Map
  useEffect(() => {
    const map = mapRef.current;
    const layer = shelterRouteLayerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    if (shelterRoutes.length === 0) return;

    const bounds = L.latLngBounds([]);

    // Draw non-selected routes first so the selected route sits cleanly on top
    const ordered = [...shelterRoutes].sort((a, b) =>
      a.id === selectedShelterRouteId ? 1 : b.id === selectedShelterRouteId ? -1 : 0,
    );

    ordered.forEach((route) => {
      const isSelected = route.id === selectedShelterRouteId;
      const color = route.isRecommended
        ? '#10b981'
        : route.riskLevel === 'HIGH'
          ? '#ef4444'
          : '#f59e0b';

      if (isSelected) {
        // Outer glow outline for high contrast during emergency navigation
        L.polyline(route.coordinates, {
          color: '#022c22',
          weight: 9,
          opacity: 0.55,
        }).addTo(layer);
      }

      const line = L.polyline(route.coordinates, {
        color,
        weight: isSelected ? 6 : 3.5,
        opacity: isSelected ? 0.96 : 0.6,
        dashArray: route.isRecommended ? undefined : '7 7',
      }).addTo(layer);

      line.bindTooltip(
        `${escapeHtml(language === 'ta' ? route.labelTa : route.labelEn)} · ${route.distanceKm} km · ${route.durationMin} min`,
        { sticky: true },
      );
      line.on('click', () => setSelectedShelterRouteId(route.id));
      bounds.extend(line.getBounds());
    });

    if (shelterOrigin) {
      L.marker([shelterOrigin.lat, shelterOrigin.lon], {
        icon: createUserLocationIcon(),
        zIndexOffset: 980,
      })
        .bindPopup(
          `<div style="font-size:12px;color:#fff;"><b>${language === 'ta' ? 'புறப்படும் இடம்' : 'Start'}:</b> ${escapeHtml(shelterOrigin.name)}</div>`,
        )
        .addTo(layer);
      bounds.extend([shelterOrigin.lat, shelterOrigin.lon]);
    }

    if (targetShelter) {
      bounds.extend([targetShelter.lat, targetShelter.lon]);
    }

    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [48, 48], animate: true });
    }
  }, [shelterRoutes, selectedShelterRouteId, shelterOrigin, targetShelter, language]);

  // Switch between OpenStreetMap standard (roads/rivers/lakes/places) & OpenTopoMap terrain contours
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    tileLayerRef.current = L.tileLayer(TILE_URLS[tileMode], {
      maxZoom: tileMode === 'topo' ? 17 : 19,
      attribution:
        tileMode === 'topo'
          ? 'Map data: &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors, SRTM | Style: &copy; OpenTopoMap'
          : '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
    }).addTo(map);
    tileLayerRef.current.bringToBack();
  }, [tileMode]);

  // Render Flood Risk Layer (4-tier colored markers & circles: Green / Yellow / Orange / Red)
  useEffect(() => {
    const group = riskLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (!showFloodLayer) return;

    RISK_ZONES.forEach((zone) => {
      const tier = mapZoneBaseToFourTier(zone.baseRisk);
      const color = FOUR_TIER_COLORS[tier];
      const title = escapeHtml(language === 'ta' ? zone.nameTa : zone.name);
      const desc = escapeHtml(language === 'ta' ? zone.descriptionTa : zone.descriptionEn);
      const tierLabel = escapeHtml(getFourTierLabel(tier, language));
      const popupHtml = `<div style="min-width:210px">
        <div style="font-size:11px;font-weight:700;color:${color};margin-bottom:2px;">${tierLabel}</div>
        <div style="font-weight:700;font-size:14px;color:#fff;margin-bottom:4px;">${title}</div>
        <div style="font-size:12px;color:#cbd5e1;line-height:1.4;">${desc}</div>
        <div style="font-size:10px;color:#94a3b8;margin-top:6px;">Reference corridor estimate — not a live sensor reading.</div>
      </div>`;

      L.circle([zone.lat, zone.lon], {
        radius: zone.radiusM,
        color,
        weight: 2,
        opacity: 0.85,
        fillColor: color,
        fillOpacity: 0.18,
      })
        .bindPopup(popupHtml)
        .addTo(group);

      L.marker([zone.lat, zone.lon], { icon: createRiskMarkerIcon(tier) })
        .bindPopup(popupHtml)
        .addTo(group);
    });
  }, [showFloodLayer, language]);

  // Load Open-Meteo Weather Layer badges when toggled on
  useEffect(() => {
    if (!showWeatherLayer || weatherBadges.length > 0) return;
    let cancelled = false;
    const loadBadges = async () => {
      setLoadingWeatherLayer(true);
      try {
        const subset = HILL_LOCATIONS.slice(0, 6);
        const results = await Promise.all(
          subset.map(async (loc) => {
            try {
              const wx = await fetchLiveWeather(loc.lat, loc.lon);
              return {
                id: loc.id,
                nameEn: loc.name,
                nameTa: loc.nameTa,
                lat: loc.lat,
                lon: loc.lon,
                tempC: wx.current.temperatureC,
                rainMm: Math.max(wx.current.rainMm, wx.current.precipitationMm),
              };
            } catch {
              return null;
            }
          }),
        );
        if (!cancelled) {
          setWeatherBadges(results.filter((x): x is NonNullable<typeof x> => x !== null));
        }
      } finally {
        if (!cancelled) setLoadingWeatherLayer(false);
      }
    };
    void loadBadges();
    return () => {
      cancelled = true;
    };
  }, [showWeatherLayer, weatherBadges.length]);

  // Render Weather Layer markers
  useEffect(() => {
    const group = weatherLayerRef.current;
    if (!group) return;
    group.clearLayers();
    if (!showWeatherLayer) return;

    weatherBadges.forEach((b) => {
      const displayName = language === 'ta' ? b.nameTa : b.nameEn;
      L.marker([b.lat, b.lon], {
        icon: createWeatherBadgeIcon(b.tempC, b.rainMm),
      })
        .bindPopup(
          `<div style="min-width:170px">
            <div style="font-weight:700;font-size:13px;color:#fff;">${escapeHtml(displayName)}</div>
            <div style="font-size:12px;color:#cbd5e1;margin-top:3px;">Temp: <b>${b.tempC.toFixed(1)}°C</b> · Rain: <b>${b.rainMm.toFixed(1)} mm/h</b></div>
            <div style="font-size:10px;color:#94a3b8;margin-top:4px;">Source: Open-Meteo</div>
          </div>`,
        )
        .addTo(group);
    });
  }, [showWeatherLayer, weatherBadges, language]);

  // Render User Live Location Blue Marker + Accuracy Circle
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !livePos) return;

    const popupHtml = `<div style="min-width:190px">
      <div style="font-size:11px;font-weight:700;color:#60a5fa;">${language === 'ta' ? 'உங்கள் நேரடி இடம்' : 'Your Live Location'}</div>
      <div style="font-family:monospace;font-size:12px;color:#e2e8f0;margin-top:4px;">${livePos.lat.toFixed(5)}°, ${livePos.lon.toFixed(5)}°</div>
      <div style="font-size:11px;color:#94a3b8;margin-top:2px;">Accuracy: ±${Math.round(livePos.accuracyM)} m</div>
    </div>`;

    if (userMarkerRef.current) {
      userMarkerRef.current.setLatLng([livePos.lat, livePos.lon]).bindPopup(popupHtml);
    } else {
      userMarkerRef.current = L.marker([livePos.lat, livePos.lon], {
        icon: createUserLocationIcon(),
        zIndexOffset: 1000,
      })
        .bindPopup(popupHtml)
        .addTo(map);
    }

    if (userAccuracyRef.current) {
      userAccuracyRef.current.setLatLng([livePos.lat, livePos.lon]).setRadius(livePos.accuracyM);
    } else {
      userAccuracyRef.current = L.circle([livePos.lat, livePos.lon], {
        radius: livePos.accuracyM,
        color: '#3b82f6',
        weight: 1.5,
        fillColor: '#3b82f6',
        fillOpacity: 0.12,
      }).addTo(map);
    }
  }, [livePos, language]);

  // Update Destination / Focus Target marker & center map
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const activeDest = destination
      ? { lat: destination.lat, lon: destination.lon, label: destination.name }
      : focusTarget
        ? { lat: focusTarget.lat, lon: focusTarget.lon, label: focusTarget.label }
        : {
            lat: selectedLocation.lat,
            lon: selectedLocation.lon,
            label: language === 'ta' ? selectedLocation.nameTa : selectedLocation.name,
          };

    if (destMarkerRef.current) {
      destMarkerRef.current.setLatLng([activeDest.lat, activeDest.lon]);
    } else {
      destMarkerRef.current = L.marker([activeDest.lat, activeDest.lon], {
        icon: createDestinationIcon(),
      }).addTo(map);
    }

    const wx = destination?.weather || weather;
    const rainTxt = wx
      ? `${Math.max(wx.current.rainMm, wx.current.precipitationMm).toFixed(1)} mm/h`
      : '—';
    const tempTxt = wx ? `${wx.current.temperatureC.toFixed(1)}°C` : '—';

    destMarkerRef.current.bindPopup(
      `<div style="min-width:190px">
        <div style="font-weight:700;font-size:14px;color:#fff;">${escapeHtml(activeDest.label)}</div>
        <div style="font-family:monospace;font-size:11px;color:#94a3b8;margin-top:2px;">${activeDest.lat.toFixed(4)}°, ${activeDest.lon.toFixed(4)}°</div>
        <div style="font-size:12px;color:#cbd5e1;margin-top:4px;">Temp: <b>${tempTxt}</b> · Rain: <b>${rainTxt}</b></div>
      </div>`,
    );

    if (!destination && focusTarget) {
      map.setView([focusTarget.lat, focusTarget.lon], 13, { animate: true });
    }
  }, [selectedLocation, focusTarget, destination, weather, language, livePos]);

  // Ask permission and watch user's live GPS location
  const handleMyLocation = useCallback(() => {
    setGeoError(null);
    if (!navigator.geolocation) {
      setGeoError(
        language === 'ta'
          ? 'உங்கள் உலாவி இருப்பிடச் சேவையை ஆதரிக்கவில்லை.'
          : 'Geolocation is not supported by your browser.',
      );
      return;
    }

    // If we already have a live fix, smoothly return to it
    if (livePos && mapRef.current) {
      mapRef.current.setView([livePos.lat, livePos.lon], 14, { animate: true });
      userMarkerRef.current?.openPopup();
    }

    setLocating(true);
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
    }

    let firstFix = true;
    watchIdRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        const next = {
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          accuracyM: Math.max(10, pos.coords.accuracy || 50),
        };
        setLivePos(next);
        setLocating(false);

        if (firstFix && mapRef.current) {
          firstFix = false;
          mapRef.current.setView([next.lat, next.lon], 14, { animate: true });
          try {
            const wx = await fetchLiveWeather(next.lat, next.lon);
            setLiveWeather(wx);
          } catch {
            // Keep marker visible even if weather request fails
          }
        }
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGeoError(
            language === 'ta'
              ? 'இருப்பிட அனுமதி மறுக்கப்பட்டது. உலாவி அமைப்புகளில் அனுமதியை இயக்கவும்.'
              : 'Location permission denied. Please allow location access in your browser settings.',
          );
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setGeoError(
            language === 'ta'
              ? 'தற்போதைய இருப்பிடம் கிடைக்கவில்லை.'
              : 'Current location information is unavailable.',
          );
        } else if (err.code === err.TIMEOUT) {
          setGeoError(
            language === 'ta'
              ? 'இருப்பிடக் கோரிக்கை நேரம் முடிந்தது. மீண்டும் முயற்சிக்கவும்.'
              : 'Location request timed out. Please try again.',
          );
        } else {
          setGeoError('Unable to retrieve your live location.');
        }
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 5_000 },
    );
  }, [language, livePos]);

  const handleSearchDestination = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (trimmed.length < 2) return;
    setSearching(true);
    setSearchError(null);
    try {
      const results = await searchLocations(trimmed);
      setSearchResults(results);
      if (!results.length) {
        setSearchError(
          language === 'ta' ? 'பொருந்தும் இடங்கள் கிடைக்கவில்லை.' : 'No matching destinations found.',
        );
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      setSearching(false);
    }
  };

  const handlePickDestination = async (item: GeocodeResult) => {
    setSearchResults([]);
    setQuery(item.name);
    mapRef.current?.setView([item.lat, item.lon], 13, { animate: true });
    setDestination({
      name: item.name,
      lat: item.lat,
      lon: item.lon,
      weather: null,
      loading: true,
    });
    try {
      const wx = await fetchLiveWeather(item.lat, item.lon);
      setDestination({ name: item.name, lat: item.lat, lon: item.lon, weather: wx, loading: false });
    } catch {
      setDestination({ name: item.name, lat: item.lat, lon: item.lon, weather: null, loading: false });
    }
  };

  const handleRouteFromCurrent = () => {
    const from: RouteEndpoint | null = livePos
      ? {
          name: language === 'ta' ? 'என் நேரடி இடம்' : 'My Live Location',
          lat: livePos.lat,
          lon: livePos.lon,
        }
      : {
          name: selectedLocation.name,
          lat: selectedLocation.lat,
          lon: selectedLocation.lon,
        };
    const to: RouteEndpoint | null = destination
      ? { name: destination.name, lat: destination.lat, lon: destination.lon }
      : null;
    onOpenRouteFinder(from, to);
  };

  const activeDetails = destination
    ? {
        label: destination.name,
        lat: destination.lat,
        lon: destination.lon,
        accuracyM: null,
        isLiveGps: false,
        weather: destination.weather,
        loading: destination.loading,
      }
    : livePos
      ? {
          label: language === 'ta' ? 'என் நேரடி இடம்' : 'My Live Location',
          lat: livePos.lat,
          lon: livePos.lon,
          accuracyM: livePos.accuracyM,
          isLiveGps: true,
          weather: liveWeather || weather,
          loading: false,
        }
      : {
          label: language === 'ta' ? selectedLocation.nameTa : selectedLocation.name,
          lat: selectedLocation.lat,
          lon: selectedLocation.lon,
          accuracyM: null,
          isLiveGps: false,
          weather,
          loading: false,
        };

  return (
    <div className="space-y-4 animate-fg-enter">
      {/* Header & Map Style Controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-medium text-teal-400">
            {language === 'ta'
              ? 'தமிழ்நாடு (முதன்மை) · இந்தியா · உலகம்'
              : 'Tamil Nadu (Primary) · India · World · OpenStreetMap'}
          </p>
          <h1 className="mt-0.5 font-display text-2xl font-bold text-white">
            {language === 'ta' ? 'தமிழ்நாடு & இந்தியா நேரடி வரைபடம்' : 'Tamil Nadu & India Flood Map'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-slate-700/80 bg-[#0b1628] p-1">
            <button
              type="button"
              onClick={() => setTileMode('osm')}
              className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold whitespace-nowrap ${
                tileMode === 'osm' ? 'bg-teal-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              Roads
            </button>
            <button
              type="button"
              onClick={() => setTileMode('topo')}
              className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold whitespace-nowrap ${
                tileMode === 'topo' ? 'bg-teal-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              Terrain
            </button>
          </div>
          <button
            type="button"
            onClick={handleMyLocation}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-500 whitespace-nowrap"
          >
            {locating ? <Loader2 className="h-4 w-4 animate-spin" /> : <LocateFixed className="h-4 w-4" />}
            {language === 'ta' ? 'என் இடம்' : 'My Location'}
          </button>
        </div>
      </div>

      {/* Layer Controls Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setShowFloodLayer((v) => !v)}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
            showFloodLayer
              ? 'border-orange-400/70 bg-orange-500/20 text-orange-200'
              : 'border-slate-700 bg-[#0b1628] text-slate-300 hover:border-slate-500'
          }`}
        >
          <ShieldAlert className="h-3.5 w-3.5" />
          {language === 'ta' ? 'வெள்ள அபாய அடுக்கு' : 'Flood Risk Layer'}
        </button>

        <button
          type="button"
          onClick={() => setShowWeatherLayer((v) => !v)}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
            showWeatherLayer
              ? 'border-sky-400/70 bg-sky-500/20 text-sky-200'
              : 'border-slate-700 bg-[#0b1628] text-slate-300 hover:border-slate-500'
          }`}
        >
          {loadingWeatherLayer ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <CloudRain className="h-3.5 w-3.5" />
          )}
          {language === 'ta' ? 'வானிலை அடுக்கு' : 'Weather Layer'}
        </button>

        <button
          type="button"
          onClick={() => setShowStationsLayer((v) => !v)}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
            showStationsLayer
              ? 'border-emerald-400/70 bg-emerald-500/15 text-emerald-200'
              : 'border-slate-700 bg-[#0b1628] text-slate-300 hover:border-slate-500'
          }`}
        >
          <Radio className="h-3.5 w-3.5" />
          {language === 'ta' ? 'நிலையங்கள் (M/C/R)' : 'Stations (Hilly/Coast/Remote)'}
        </button>

        <div className="flex items-center gap-1 rounded-xl border border-slate-700/80 bg-[#0b1628] p-1">
          <button
            type="button"
            onClick={() => {
              setRegionFocus('tn');
              mapRef.current?.fitBounds(TAMIL_NADU_BOUNDS, { padding: [16, 16], animate: true });
            }}
            className={`min-h-[32px] rounded-lg px-3 text-xs font-bold whitespace-nowrap transition-colors ${
              regionFocus === 'tn'
                ? 'bg-teal-500 text-slate-950'
                : 'text-teal-300 hover:bg-slate-800'
            }`}
          >
            {language === 'ta' ? 'தமிழ்நாடு' : 'Tamil Nadu'}
          </button>
          <button
            type="button"
            onClick={() => {
              setRegionFocus('india');
              mapRef.current?.fitBounds(INDIA_BOUNDS, { padding: [18, 18], animate: true });
            }}
            className={`min-h-[32px] rounded-lg px-3 text-xs font-semibold whitespace-nowrap transition-colors ${
              regionFocus === 'india'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-200 hover:bg-slate-800'
            }`}
          >
            {language === 'ta' ? 'இந்தியா' : 'India'}
          </button>
          <button
            type="button"
            onClick={() => {
              setRegionFocus('world');
              mapRef.current?.setView([18, 62], 2, { animate: true });
            }}
            className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
              regionFocus === 'world'
                ? 'bg-slate-200 text-slate-950'
                : 'text-slate-400 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            {language === 'ta' ? 'உலகம்' : 'World'}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowSheltersLayer((v) => !v)}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
            showSheltersLayer
              ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
              : 'border-slate-700 bg-[#0b1628] text-slate-300 hover:border-slate-500'
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          {language === 'ta' ? 'நிவாரண முகாம்கள்' : 'Shelters'}
        </button>

        <button
          type="button"
          onClick={() => setShowLegend((v) => !v)}
          className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
            showLegend
              ? 'border-teal-400/70 bg-teal-500/15 text-teal-200'
              : 'border-slate-700 bg-[#0b1628] text-slate-300 hover:border-slate-500'
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          {language === 'ta' ? 'குறியீடுகள்' : 'Map Legend'}
        </button>

        <button
          type="button"
          onClick={() => void computeShelterRoute()}
          disabled={shelterRouteLoading}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-slate-950 shadow-sm hover:bg-emerald-400 disabled:opacity-60 whitespace-nowrap"
        >
          {shelterRouteLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Navigation className="h-3.5 w-3.5" />
          )}
          {language === 'ta' ? 'முகாமிற்கு பாதுகாப்பான வழி' : 'Safest Route to Shelter'}
        </button>

        <button
          type="button"
          onClick={handleRouteFromCurrent}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-teal-500/50 bg-[#0b1628] px-3.5 text-xs font-semibold text-teal-200 hover:bg-teal-500/15 whitespace-nowrap"
        >
          <Compass className="h-3.5 w-3.5" />
          {language === 'ta' ? 'வழித்தடம் திட்டமிடு' : 'Route Planner'}
        </button>
      </div>

      {/* Tamil Nadu Priority District / Region Quick-Jump */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-teal-400">
          {language === 'ta' ? 'தமிழ்நாடு முக்கிய பகுதிகள்:' : 'Tamil Nadu Focus:'}
        </span>
        {TN_QUICK_SPOTS.map((spot) => (
          <button
            key={spot.labelEn}
            type="button"
            onClick={() => {
              setRegionFocus('tn');
              mapRef.current?.setView([spot.lat, spot.lon], spot.zoom, { animate: true });
            }}
            className="rounded-lg border border-slate-800 bg-[#0b1628] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-teal-400/70 hover:text-teal-200"
          >
            {language === 'ta' ? spot.labelTa : spot.labelEn}
          </button>
        ))}
      </div>

      {/* Search Destination */}
      <div className="relative">
        <form onSubmit={handleSearchDestination} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                language === 'ta'
                  ? 'சேருமிடம் அல்லது இடத்தைத் தேடுக...'
                  : 'Search destination (town, road, river, landmark)...'
              }
              className="min-h-[44px] w-full rounded-xl border border-slate-700/80 bg-[#0b1628] pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:border-teal-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-700 bg-[#101f36] px-4 text-xs font-semibold text-white hover:border-teal-500/60 disabled:opacity-50 whitespace-nowrap"
          >
            {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : t.searchBtn}
          </button>
        </form>

        {geoError && (
          <p role="alert" className="mt-2 rounded-lg border border-amber-500/35 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
            {geoError}
          </p>
        )}
        {searchError && (
          <p role="alert" className="mt-2 text-xs text-red-300">
            {searchError}
          </p>
        )}

        {searchResults.length > 0 && (
          <div className="absolute left-0 right-0 top-[52px] z-[1000] max-h-64 overflow-y-auto rounded-xl border border-slate-700 bg-[#0b1628] shadow-2xl">
            {searchResults.map((res) => (
              <button
                key={res.id}
                type="button"
                onClick={() => handlePickDestination(res)}
                className="flex w-full items-start gap-3 border-b border-slate-800/80 px-4 py-3 text-left text-sm hover:bg-slate-800/60 last:border-b-0"
              >
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-teal-400" />
                <div>
                  <p className="font-semibold text-white">{res.name}</p>
                  <p className="text-xs text-slate-400 line-clamp-1">{res.displayName}</p>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Hill Region Quick Jump Strip */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {HILL_LOCATIONS.map((loc) => {
          const active = !destination && loc.id === selectedLocation.id;
          return (
            <button
              key={loc.id}
              type="button"
              onClick={() => {
                setDestination(null);
                onSelectLocation(loc);
                mapRef.current?.setView([loc.lat, loc.lon], 12, { animate: true });
              }}
              className={`min-h-[34px] rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'border-teal-400 bg-teal-500/20 text-teal-200'
                  : 'border-slate-800 bg-[#0b1628] text-slate-300 hover:border-slate-600'
              }`}
            >
              {language === 'ta' ? loc.nameTa : loc.name}
            </button>
          );
        })}
      </div>

      {/* Interactive Map + Details & Legend */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          <div className="overflow-hidden rounded-2xl border border-slate-800 bg-[#0b1628]">
            <div ref={mapContainerRef} className="h-[420px] w-full sm:h-[500px]" />
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-[#0b1628] px-4 py-2.5 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <MapIcon className="h-3.5 w-3.5 text-teal-400" />
                {assessment
                  ? `Active risk estimate: ${assessment.score}/100`
                  : 'Drag or pinch to explore roads, rivers, lakes, and hills.'}
              </span>
              {livePos && (
                <span className="font-mono text-blue-300 tabular-nums">
                  GPS: {livePos.lat.toFixed(4)}°, {livePos.lon.toFixed(4)}°
                </span>
              )}
            </div>
          </div>

          {/* Inline Safest Route to Shelter Results Card */}
          {(shelterRouteLoading || targetShelter || shelterRouteError) && (
            <section
              aria-live="polite"
              className="rounded-2xl border border-emerald-500/40 bg-[#0b1628] p-4 shadow-lg sm:p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400">
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-400">
                      {language === 'ta'
                        ? 'அவசர நிவாரண முகாம் வழித்தடம் · OSRM'
                        : 'Safest Route to Emergency Shelter · OSRM'}
                      {shelterRouteSource === 'demo-corridor' && (
                        <span className="ml-1.5 text-amber-300">
                          {language === 'ta' ? '(மாதிரிப் பாதை)' : '(Fallback corridor)'}
                        </span>
                      )}
                    </p>
                    <h2 className="font-display text-base font-bold text-white sm:text-lg">
                      {targetShelter
                        ? language === 'ta'
                          ? targetShelter.nameTa
                          : targetShelter.nameEn
                        : language === 'ta'
                          ? 'அருகிலுள்ள முகாம் தேடப்படுகிறது...'
                          : 'Finding nearest relief shelter...'}
                    </h2>
                    {shelterOrigin && targetShelter && (
                      <p className="mt-0.5 text-xs text-slate-400">
                        {language === 'ta' ? 'புறப்படும் இடம்' : 'From'}:{' '}
                        <span className="text-slate-200">{shelterOrigin.name}</span>
                        {' · '}
                        {language === 'ta' ? 'உயரம்' : 'Elevation'}:{' '}
                        <span className="font-mono text-slate-200">{targetShelter.elevationM} m</span>
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {targetShelter && shelterOrigin && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenRouteFinder(shelterOrigin, {
                          name: language === 'ta' ? targetShelter.nameTa : targetShelter.nameEn,
                          lat: targetShelter.lat,
                          lon: targetShelter.lon,
                        })
                      }
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#101f36] px-2.5 text-[11px] font-semibold text-slate-200 hover:border-teal-500/60"
                    >
                      <Compass className="h-3.5 w-3.5 text-teal-400" />
                      {language === 'ta' ? 'முழுத் திட்டம்' : 'Full Planner'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleClearShelterRoute}
                    aria-label="Clear shelter route"
                    className="flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-slate-700 bg-[#101f36] text-slate-300 hover:border-red-500/60 hover:text-red-300"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Switch target shelter sorted by distance from origin */}
              {shelterOrigin && (
                <div className="mt-3 flex flex-col gap-1.5 sm:flex-row sm:items-center">
                  <label
                    htmlFor="shelter-select"
                    className="shrink-0 text-[11px] font-medium text-slate-400"
                  >
                    {language === 'ta' ? 'வேறு முகாம் தேர்வு:' : 'Switch shelter:'}
                  </label>
                  <select
                    id="shelter-select"
                    value={targetShelter?.id ?? ''}
                    onChange={(e) => {
                      const next = VERIFIED_SHELTERS.find((s) => s.id === e.target.value);
                      if (next) void computeShelterRoute(next);
                    }}
                    disabled={shelterRouteLoading}
                    className="min-h-[36px] flex-1 rounded-xl border border-slate-700 bg-[#101f36] px-3 text-xs text-white focus:border-emerald-400 focus:outline-none disabled:opacity-60"
                  >
                    {[...VERIFIED_SHELTERS]
                      .sort(
                        (a, b) =>
                          haversineKm(shelterOrigin.lat, shelterOrigin.lon, a.lat, a.lon) -
                          haversineKm(shelterOrigin.lat, shelterOrigin.lon, b.lat, b.lon),
                      )
                      .map((sh) => {
                        const km = haversineKm(shelterOrigin.lat, shelterOrigin.lon, sh.lat, sh.lon);
                        return (
                          <option key={sh.id} value={sh.id}>
                            {language === 'ta' ? sh.nameTa : sh.nameEn} ({km.toFixed(1)} km · {sh.elevationM} m)
                          </option>
                        );
                      })}
                  </select>
                </div>
              )}

              {shelterRouteLoading && (
                <div className="mt-4 flex items-center gap-2 text-xs text-emerald-300">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {language === 'ta'
                    ? 'சாலை வழித்தடங்கள் வெள்ள அபாய பகுதிகளுடன் ஒப்பிடப்படுகின்றன...'
                    : 'Calculating road alternatives and checking exposure against known flood-risk corridors...'}
                </div>
              )}

              {shelterRouteError && (
                <div
                  role="alert"
                  className="mt-3 flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 text-xs leading-relaxed text-amber-100"
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                  <div>
                    <p>{shelterRouteError}</p>
                    <p className="mt-1.5 inline-flex flex-wrap items-center gap-2 font-semibold text-white">
                      <PhoneCall className="h-3.5 w-3.5 text-emerald-400" />
                      <span>112 (Emergency) · 1070 (TNSDMA) · 1077 (District)</span>
                    </p>
                  </div>
                </div>
              )}

              {shelterRoutes.length > 0 && (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {shelterRoutes.map((route) => {
                    const isSelected = route.id === selectedShelterRouteId;
                    const riskColor =
                      route.riskLevel === 'HIGH'
                        ? 'text-red-400'
                        : route.riskLevel === 'MEDIUM'
                          ? 'text-amber-400'
                          : 'text-emerald-400';

                    return (
                      <button
                        key={route.id}
                        type="button"
                        onClick={() => setSelectedShelterRouteId(route.id)}
                        className={`rounded-xl border p-3.5 text-left transition-colors ${
                          isSelected
                            ? 'border-emerald-400 bg-emerald-950/25'
                            : 'border-slate-800 bg-[#101f36]/60 hover:border-slate-600'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-[11px] font-semibold text-emerald-400">
                              {route.isRecommended
                                ? language === 'ta'
                                  ? 'பரிந்துரைக்கப்பட்ட பாதுகாப்பான வழி'
                                  : 'Recommended Safest Route'
                                : language === 'ta'
                                  ? 'மாற்று வழி'
                                  : 'Alternate Route'}
                            </p>
                            <p className="mt-0.5 text-sm font-bold text-white">
                              {language === 'ta' ? route.labelTa : route.labelEn}
                            </p>
                          </div>
                          <span className={`text-[11px] font-bold ${riskColor}`}>
                            {formatRiskLevel(route.riskLevel, language)}
                          </span>
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-slate-200">
                          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                            <Route className="h-3.5 w-3.5 text-emerald-400" />
                            {route.distanceKm} km
                          </span>
                          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                            <Clock className="h-3.5 w-3.5 text-sky-400" />
                            {route.durationMin} min
                          </span>
                        </div>

                        <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-300">
                          {route.intersectedZones.length > 0 ? (
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                          ) : (
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                          )}
                          <span>{language === 'ta' ? route.advisoryTa : route.advisoryEn}</span>
                        </p>

                        {route.hasInsufficientData && (
                          <p className="mt-2 rounded-lg border border-amber-500/30 bg-amber-950/25 px-2 py-1 text-[10px] text-amber-200">
                            {language === 'ta'
                              ? route.insufficientDataNoteTa
                              : route.insufficientDataNoteEn}
                          </p>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {targetShelter && (
                <div className="mt-3 space-y-1.5 border-t border-slate-800 pt-3 text-[11px] leading-relaxed text-slate-400">
                  <p className="text-amber-200/90">
                    {language === 'ta' ? targetShelter.noteTa : targetShelter.noteEn}
                  </p>
                  {shelterRouteDisclaimer && (
                    <p>
                      {language === 'ta' ? shelterRouteDisclaimer.ta : shelterRouteDisclaimer.en}
                    </p>
                  )}
                  <p className="inline-flex items-center gap-1.5 font-medium text-slate-300">
                    <PhoneCall className="h-3 w-3 text-emerald-400" />
                    {language === 'ta'
                      ? 'அவசர உதவி: 112 (தேசிய) · 1070 (மாநில) · 1077 (மாவட்ட) · 108 (ஆம்புலன்ஸ்)'
                      : 'Helplines: 112 (Emergency) · 1070 (TNSDMA) · 1077 (District) · 108 (Ambulance)'}
                  </p>
                </div>
              )}
            </section>
          )}
        </div>

        <aside className="flex flex-col gap-4 lg:col-span-4">
          <CurrentLocationDetails
            language={language}
            label={activeDetails.label}
            lat={activeDetails.lat}
            lon={activeDetails.lon}
            accuracyM={activeDetails.accuracyM}
            isLiveGps={activeDetails.isLiveGps}
            weather={activeDetails.weather}
            loading={activeDetails.loading}
            onCenterLive={
              livePos
                ? () => {
                    mapRef.current?.setView([livePos.lat, livePos.lon], 14, { animate: true });
                    userMarkerRef.current?.openPopup();
                  }
                : undefined
            }
            onUseAsActive={
              destination
                ? () => {
                    onSelectLocation({
                      id: `custom-${destination.lat.toFixed(3)}-${destination.lon.toFixed(3)}`,
                      name: destination.name,
                      nameTa: destination.name,
                      region: `${destination.lat.toFixed(3)}°N, ${destination.lon.toFixed(3)}°E`,
                      regionTa: `${destination.lat.toFixed(3)}°N, ${destination.lon.toFixed(3)}°E`,
                      lat: destination.lat,
                      lon: destination.lon,
                      baselineElevationM: destination.weather?.elevationM ?? 900,
                      slopeRiskFactor: 0.72,
                      drainageIndex: 0.72,
                      historicalWetThresholdMm: 45,
                    });
                    setDestination(null);
                  }
                : undefined
            }
            onRouteHere={handleRouteFromCurrent}
            onRouteToShelter={() => void computeShelterRoute()}
          />

          {showLegend && <MapLegendPanel language={language} />}
        </aside>
      </div>
    </div>
  );
};
