import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Bell,
  CloudRain,
  Home,
  Map as MapIcon,
  ShieldAlert,
  User as UserIcon,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType, testConnection } from './lib/firebase';
import { DEFAULT_LOCATION, HILL_LOCATIONS } from './data/locations';
import { fetchFloodPrediction, updateServerProfile } from './lib/api';
import {
  deleteAlertDoc,
  deleteRouteHistoryDoc,
  markAlertReadDoc,
  persistAlertDeduped,
  persistFloodPrediction,
  persistWeatherSnapshot,
  saveLocationBookmark,
  saveRouteHistoryDoc,
} from './lib/firestoreRepo';
import { formatRiskLevel, getTranslations } from './lib/i18n';
import type {
  AlertRecord,
  AppTab,
  FloodRiskAssessment,
  HillLocation,
  Language,
  SavedRoute,
  SecondaryView,
  UserProfile,
  WeatherPayload,
} from './types/flood';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SplashScreen } from './components/SplashScreen';
import { AuthScreen } from './components/AuthScreen';
import { HomeDashboard } from './components/HomeDashboard';
import { WeatherScreen } from './components/WeatherScreen';
import { RiskAnalysisScreen } from './components/RiskAnalysisScreen';
import { InteractiveMapScreen } from './components/InteractiveMapScreen';
import { SafeRouteScreen, type RouteEndpoint } from './components/SafeRouteScreen';
import { AlertsScreen } from './components/AlertsScreen';
import { EmergencySupportScreen } from './components/EmergencySupportScreen';
import { ProfileScreen } from './components/ProfileScreen';
import { MultiHazardScreen } from './components/MultiHazardScreen';
import { OceanIntelligenceScreen } from './components/OceanIntelligenceScreen';
import { ThreatCheckerScreen } from './components/ThreatCheckerScreen';
import { DataSourcesDashboard } from './components/DataSourcesDashboard';
import { OfflineBanner } from './components/OfflineBanner';
import { PWAInstallButton } from './components/PWAInstallButton';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { getUnsyncedPackets, markPacketsSynced } from './lib/offlineDb';
import { syncRemotePackets } from './lib/api';
import type { EnvironmentType } from './types/multiHazard';

const EMBLEM_URL = '/src/assets/images/floodguard_emblem_mark_1797783273435.jpg';

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function FloodGuardShell() {
  const [language, setLanguage] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem('fg_lang');
      return saved === 'ta' ? 'ta' : 'en';
    } catch {
      return 'en';
    }
  });

  const [splashDone, setSplashDone] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [secondaryView, setSecondaryView] = useState<SecondaryView>('none');
  const [mapFocus, setMapFocus] = useState<{ lat: number; lon: number; label: string } | null>(null);
  const [routeEndpoints, setRouteEndpoints] = useState<{
    from?: RouteEndpoint | null;
    to?: RouteEndpoint | null;
  } | null>(null);

  const [selectedLocation, setSelectedLocation] = useState<HillLocation>(DEFAULT_LOCATION);
  const [weather, setWeather] = useState<WeatherPayload | null>(null);
  const [assessment, setAssessment] = useState<FloodRiskAssessment | null>(null);
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);

  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [savedRoutes, setSavedRoutes] = useState<SavedRoute[]>([]);
  const [multiHazardTarget, setMultiHazardTarget] = useState<{
    env: EnvironmentType;
    stationId?: string | null;
  }>({ env: 'hilly', stationId: null });
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const lastLoggedLocationRef = useRef<string>('');
  const isOnline = useOnlineStatus();
  const prevOnlineRef = useRef<boolean>(isOnline);

  const t = getTranslations(language);

  const refreshPendingSyncCount = useCallback(async () => {
    const unsynced = await getUnsyncedPackets();
    setPendingSyncCount(unsynced.length);
  }, []);

  const handleSyncNow = useCallback(async () => {
    if (!navigator.onLine) return;
    const unsynced = await getUnsyncedPackets();
    setPendingSyncCount(unsynced.length);
    if (unsynced.length === 0) return;
    setSyncing(true);
    try {
      const res = await syncRemotePackets(unsynced);
      if (res.acceptedIds?.length) {
        await markPacketsSynced(res.acceptedIds);
      }
      await refreshPendingSyncCount();
    } catch {
      // Keep packets queued in IndexedDB for next reconnect attempt
    } finally {
      setSyncing(false);
    }
  }, [refreshPendingSyncCount]);

  useEffect(() => {
    void refreshPendingSyncCount();
    if (isOnline) {
      void handleSyncNow();
    }
  }, [refreshPendingSyncCount, handleSyncNow, isOnline]);

  useEffect(() => {
    if (!prevOnlineRef.current && isOnline) {
      void handleSyncNow();
    }
    prevOnlineRef.current = isOnline;
  }, [isOnline, handleSyncNow]);

  const handleLanguageChange = useCallback((nextLang: Language) => {
    setLanguage(nextLang);
    try {
      localStorage.setItem('fg_lang', nextLang);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    testConnection();
    const timer = window.setTimeout(() => setSplashDone(true), 1200);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      setAuthReady(true);

      if (!fbUser) {
        setProfile(null);
        setAlerts([]);
        setSavedRoutes([]);
        lastLoggedLocationRef.current = '';
        return;
      }

      const profileRef = doc(db, 'users', fbUser.uid);
      try {
        const snap = await getDoc(profileRef);
        if (snap.exists()) {
          const data = snap.data() as UserProfile;
          setProfile(data);
          if (data.language === 'ta' || data.language === 'en') {
            handleLanguageChange(data.language);
          }
          const matchedLoc = HILL_LOCATIONS.find((l) => l.id === data.preferredLocationId);
          if (matchedLoc) {
            setSelectedLocation(matchedLoc);
          } else if (
            typeof data.preferredLat === 'number' &&
            typeof data.preferredLon === 'number'
          ) {
            setSelectedLocation({
              id: data.preferredLocationId || 'preferred',
              name: data.preferredLocationName || DEFAULT_LOCATION.name,
              nameTa: data.preferredLocationName || DEFAULT_LOCATION.nameTa,
              region: `${data.preferredLat.toFixed(3)}°N, ${data.preferredLon.toFixed(3)}°E`,
              regionTa: `${data.preferredLat.toFixed(3)}°N, ${data.preferredLon.toFixed(3)}°E`,
              lat: data.preferredLat,
              lon: data.preferredLon,
              baselineElevationM: 900,
              slopeRiskFactor: 0.72,
              drainageIndex: 0.72,
              historicalWetThresholdMm: 45,
            });
          }
        } else {
          const fallbackName = (
            fbUser.displayName ||
            fbUser.email?.split('@')[0] ||
            'FloodGuard User'
          ).slice(0, 80);
          const fallbackEmail = (fbUser.email || 'user@example.com').slice(0, 120);
          const newProfile = {
            uid: fbUser.uid,
            displayName: fallbackName,
            email: fallbackEmail,
            language,
            preferredLocationId: DEFAULT_LOCATION.id,
            preferredLocationName: DEFAULT_LOCATION.name,
            preferredLat: DEFAULT_LOCATION.lat,
            preferredLon: DEFAULT_LOCATION.lon,
            notificationsEnabled: true,
            heavyRainThresholdMm: 15,
            riskAlertThreshold: 60,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(profileRef, newProfile);
          setProfile({ ...newProfile, createdAt: undefined, updatedAt: undefined } as UserProfile);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `users/${fbUser.uid}`);
      }
    });
    return unsub;
  }, [handleLanguageChange]);

  // Real-time listeners for top-level `alerts` and `route_search_history` collections
  const uid = user?.uid;
  useEffect(() => {
    if (!authReady || !uid) return;

    const alertsQuery = query(
      collection(db, 'alerts'),
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(40),
    );
    const unsubAlerts = onSnapshot(
      alertsQuery,
      (snapshot) => {
        setAlerts(
          snapshot.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              userId: String(data.userId || uid),
              dedupeKey: String(data.dedupeKey || ''),
              locationName: String(data.locationName || ''),
              severity: (data.severity as AlertRecord['severity']) || 'LOW',
              sourceType: (data.sourceType as AlertRecord['sourceType']) || 'ESTIMATED_MODEL',
              category: (data.category as AlertRecord['category']) || 'WEATHER_ALERT',
              titleEn: String(data.titleEn || ''),
              titleTa: String(data.titleTa || ''),
              messageEn: String(data.messageEn || ''),
              messageTa: String(data.messageTa || ''),
              riskScore: Number(data.riskScore ?? 0),
              rainfallMm: Number(data.rainfallMm ?? 0),
              read: Boolean(data.read),
              createdAtIso: toIsoString(data.createdAt),
            };
          }),
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'alerts'),
    );

    const routesQuery = query(
      collection(db, 'route_search_history'),
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(20),
    );
    const unsubRoutes = onSnapshot(
      routesQuery,
      (snapshot) => {
        setSavedRoutes(
          snapshot.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              userId: String(data.userId || uid),
              name: String(data.name || ''),
              fromName: String(data.fromName || ''),
              toName: String(data.toName || ''),
              fromLat: Number(data.fromLat ?? 0),
              fromLon: Number(data.fromLon ?? 0),
              toLat: Number(data.toLat ?? 0),
              toLon: Number(data.toLon ?? 0),
              distanceKm: Number(data.distanceKm ?? 0),
              durationMin: Number(data.durationMin ?? 0),
              safetyRating: (data.safetyRating as SavedRoute['safetyRating']) || 'LOW',
              hasInsufficientData: Boolean(data.hasInsufficientData),
              createdAtIso: toIsoString(data.createdAt),
            };
          }),
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'route_search_history'),
    );

    return () => {
      unsubAlerts();
      unsubRoutes();
    };
  }, [authReady, uid]);

  // Fetch backend weather + server rule-based flood prediction + automatic alerts
  const loadWeatherAndRisk = useCallback(
    async (loc: HillLocation, forcePersist = false) => {
      setWeatherLoading(true);
      setWeatherError(null);
      try {
        const result = await fetchFloodPrediction(loc.lat, loc.lon, loc.id);
        setWeather(result.weather);
        setAssessment(result.prediction);

        // Persist snapshots to Firestore once per location selection (or manual refresh) to stay quota-friendly
        const activeUser = auth.currentUser;
        const persistKey = `${loc.id}:${new Date().toISOString().slice(0, 13)}`;
        if (activeUser && (forcePersist || lastLoggedLocationRef.current !== persistKey)) {
          lastLoggedLocationRef.current = persistKey;
          void persistWeatherSnapshot(activeUser.uid, loc, result.weather).catch(() => {});
          void persistFloodPrediction(activeUser.uid, loc, result.weather, result.prediction).catch(() => {});

          if (result.triggeredAlerts?.length) {
            for (const al of result.triggeredAlerts) {
              void persistAlertDeduped(activeUser.uid, {
                dedupeKey: al.dedupeKey,
                locationName: al.locationName,
                severity: al.severity,
                sourceType: al.sourceType,
                category: al.category,
                titleEn: al.titleEn,
                titleTa: al.titleTa,
                messageEn: al.messageEn,
                messageTa: al.messageTa,
                riskScore: al.riskScore,
                rainfallMm: al.rainfallMm,
                read: false,
              }).catch(() => {});
            }
          }
        }
      } catch (err) {
        setWeatherError(err instanceof Error ? err.message : 'Unable to load weather and risk analysis.');
      } finally {
        setWeatherLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!user) return;
    loadWeatherAndRisk(selectedLocation, false);
  }, [user, selectedLocation.id, selectedLocation.lat, selectedLocation.lon, loadWeatherAndRisk]);

  const unreadAlertsCount = useMemo(
    () => alerts.filter((a) => !a.read).length,
    [alerts],
  );

  const handleSavePreferences = async (updates: {
    displayName: string;
    language: Language;
    preferredLocationId: string;
    preferredLocationName: string;
    preferredLat: number;
    preferredLon: number;
    notificationsEnabled: boolean;
    heavyRainThresholdMm: number;
    riskAlertThreshold: number;
  }) => {
    if (!user) return;
    const path = `users/${user.uid}`;
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        displayName: updates.displayName.slice(0, 80),
        email: (user.email || profile?.email || 'user@example.com').slice(0, 120),
        language: updates.language,
        preferredLocationId: updates.preferredLocationId.slice(0, 64),
        preferredLocationName: updates.preferredLocationName.slice(0, 120),
        preferredLat: updates.preferredLat,
        preferredLon: updates.preferredLon,
        notificationsEnabled: updates.notificationsEnabled,
        heavyRainThresholdMm: updates.heavyRainThresholdMm,
        riskAlertThreshold: updates.riskAlertThreshold,
        updatedAt: serverTimestamp(),
      });
      // Sync preferences with Express backend as well
      void updateServerProfile(updates).catch(() => {});

      setProfile((prev) => (prev ? { ...prev, ...updates } : prev));
      const matched = HILL_LOCATIONS.find((l) => l.id === updates.preferredLocationId);
      if (matched) {
        setSelectedLocation(matched);
        void saveLocationBookmark(user.uid, matched, weather?.elevationM ?? matched.baselineElevationM).catch(() => {});
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  };

  const handleLogCurrentAdvisory = async () => {
    if (!user || !weather || !assessment) return;
    const rain = Number(Math.max(weather.current.rainMm, weather.current.precipitationMm).toFixed(1));
    await persistAlertDeduped(user.uid, {
      locationName: selectedLocation.name,
      severity: assessment.level,
      sourceType: 'ESTIMATED_MODEL',
      category:
        rain >= (profile?.heavyRainThresholdMm ?? 15)
          ? 'HEAVY_RAIN'
          : assessment.level === 'HIGH'
            ? 'FLOOD_WARNING'
            : 'WEATHER_ALERT',
      titleEn: `${formatRiskLevel(assessment.level, 'en')} (${assessment.score}/100) — ${selectedLocation.name}`,
      titleTa: `${formatRiskLevel(assessment.level, 'ta')} (${assessment.score}/100) — ${selectedLocation.nameTa}`,
      messageEn: assessment.summaryEn,
      messageTa: assessment.summaryTa,
      riskScore: assessment.score,
      rainfallMm: rain,
      read: false,
    });
  };

  const handleSaveRoute = async (route: Omit<SavedRoute, 'id' | 'userId' | 'createdAtIso'>) => {
    if (!user) return;
    await saveRouteHistoryDoc(user.uid, route);
  };

  const handleLogout = async () => {
    await signOut(auth);
    setActiveTab('home');
    setSecondaryView('none');
  };

  const navigateTab = (tab: AppTab) => {
    setSecondaryView('none');
    setMapFocus(null);
    setRouteEndpoints(null);
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openSecondary = (view: SecondaryView, preserveRouteEndpoints = false) => {
    if (view !== 'route' || !preserveRouteEndpoints) {
      setRouteEndpoints(null);
    }
    setSecondaryView(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (!splashDone || !authReady) {
    return <SplashScreen language={language} />;
  }

  if (!user) {
    return <AuthScreen language={language} onLanguageChange={handleLanguageChange} />;
  }

  const navItems: Array<{ id: AppTab; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: t.navHome, icon: <Home className="h-5 w-5" /> },
    { id: 'weather', label: t.navWeather, icon: <CloudRain className="h-5 w-5" /> },
    { id: 'map', label: t.navMap, icon: <MapIcon className="h-5 w-5" /> },
    { id: 'alerts', label: t.navAlerts, icon: <Bell className="h-5 w-5" /> },
    { id: 'profile', label: t.navProfile, icon: <UserIcon className="h-5 w-5" /> },
  ];

  return (
    <div className="min-h-screen bg-[#060e1a] text-slate-100">
      <header className="sticky top-0 z-40 border-b border-slate-800/90 bg-[#060e1a]/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => navigateTab('home')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0"
          >
            <img
              src={EMBLEM_URL}
              alt="FloodGuard AI logo"
              referrerPolicy="no-referrer"
              className="h-8 w-8 rounded-lg border border-white/15 object-cover"
            />
            <span className="font-display text-base font-bold tracking-tight text-white">
              {t.appName}
            </span>
          </button>

          <nav className="hidden md:flex items-center gap-6" aria-label="Primary navigation">
            {navItems.map((item) => {
              const active = secondaryView === 'none' && activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigateTab(item.id)}
                  className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'text-teal-400' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {item.label}
                  {item.id === 'alerts' && unreadAlertsCount > 0 && (
                    <span className="ml-1.5 font-mono text-[11px] text-amber-400 tabular-nums">
                      ({unreadAlertsCount})
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => openSecondary('emergency')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-red-600 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-red-500 whitespace-nowrap shrink-0"
            >
              <ShieldAlert className="h-4 w-4" />
              <span className="hidden sm:inline">{t.emergencySupport}</span>
              <span className="sm:hidden">112</span>
            </button>
          </div>
        </div>
      </header>

      <OfflineBanner
        isOnline={isOnline}
        pendingSyncCount={pendingSyncCount}
        syncing={syncing}
        language={language}
        onSyncNow={() => {
          void handleSyncNow();
        }}
      />

      <main className="mx-auto max-w-7xl px-4 pb-24 pt-6 sm:px-6 md:pb-12 lg:px-8">
        {secondaryView === 'risk' && (
          <RiskAnalysisScreen
            language={language}
            location={selectedLocation}
            weather={weather}
            assessment={assessment}
            onBack={() => setSecondaryView('none')}
          />
        )}

        {secondaryView === 'route' && (
          <SafeRouteScreen
            language={language}
            assessment={assessment}
            savedRoutes={savedRoutes}
            initialFrom={routeEndpoints?.from ?? null}
            initialTo={routeEndpoints?.to ?? null}
            onSaveRoute={handleSaveRoute}
            onDeleteRoute={deleteRouteHistoryDoc}
            onBack={() => {
              setRouteEndpoints(null);
              setSecondaryView('none');
            }}
          />
        )}

        {secondaryView === 'emergency' && (
          <EmergencySupportScreen
            language={language}
            onBack={() => setSecondaryView('none')}
            onLocateShelter={(lat, lon, label) => {
              setMapFocus({ lat, lon, label });
              setSecondaryView('none');
              setActiveTab('map');
            }}
          />
        )}

        {secondaryView === 'multihazard' && (
          <MultiHazardScreen
            language={language}
            isOnline={isOnline}
            initialEnvironment={multiHazardTarget.env}
            initialStationId={multiHazardTarget.stationId ?? null}
            onSyncNow={handleSyncNow}
            onPendingChange={refreshPendingSyncCount}
            onBack={() => setSecondaryView('none')}
          />
        )}

        {secondaryView === 'ocean' && (
          <OceanIntelligenceScreen
            language={language}
            isOnline={isOnline}
            onBack={() => setSecondaryView('none')}
            onOpenStation={(env, stationId) => {
              setMultiHazardTarget({ env, stationId });
              openSecondary('multihazard');
            }}
          />
        )}

        {secondaryView === 'threat' && (
          <ThreatCheckerScreen
            language={language}
            isOnline={isOnline}
            onBack={() => setSecondaryView('none')}
          />
        )}

        {secondaryView === 'sources' && (
          <DataSourcesDashboard
            language={language}
            defaultLat={selectedLocation.lat}
            defaultLon={selectedLocation.lon}
            defaultQuery={selectedLocation.name}
            onBack={() => setSecondaryView('none')}
          />
        )}

        {secondaryView === 'none' && activeTab === 'home' && (
          <HomeDashboard
            language={language}
            selectedLocation={selectedLocation}
            onSelectLocation={setSelectedLocation}
            weather={weather}
            assessment={assessment}
            loading={weatherLoading}
            error={weatherError}
            onRefresh={() => loadWeatherAndRisk(selectedLocation, true)}
            onOpenWeather={() => navigateTab('weather')}
            onOpenSecondary={openSecondary}
            onOpenMap={() => navigateTab('map')}
            onOpenMultiHazard={(env) => {
              setMultiHazardTarget({ env, stationId: null });
              openSecondary('multihazard');
            }}
          />
        )}

        {secondaryView === 'none' && activeTab === 'weather' && (
          <WeatherScreen
            language={language}
            location={selectedLocation}
            weather={weather}
            loading={weatherLoading}
            error={weatherError}
            onRefresh={() => loadWeatherAndRisk(selectedLocation, true)}
          />
        )}

        {secondaryView === 'none' && activeTab === 'map' && (
          <InteractiveMapScreen
            language={language}
            selectedLocation={selectedLocation}
            weather={weather}
            assessment={assessment}
            onSelectLocation={(loc) => {
              setSelectedLocation(loc);
              if (user) {
                void saveLocationBookmark(user.uid, loc, weather?.elevationM ?? loc.baselineElevationM).catch(() => {});
              }
            }}
            onOpenRouteFinder={(from, to) => {
              setRouteEndpoints(from || to ? { from: from ?? null, to: to ?? null } : null);
              openSecondary('route', true);
            }}
            onOpenStation={(env, stationId) => {
              setMultiHazardTarget({ env, stationId });
              openSecondary('multihazard');
            }}
            focusTarget={mapFocus}
          />
        )}

        {secondaryView === 'none' && activeTab === 'alerts' && (
          <AlertsScreen
            language={language}
            location={selectedLocation}
            weather={weather}
            assessment={assessment}
            alerts={alerts}
            onLogCurrentAdvisory={handleLogCurrentAdvisory}
            onMarkRead={markAlertReadDoc}
            onDeleteAlert={deleteAlertDoc}
            onOpenEmergency={() => openSecondary('emergency')}
          />
        )}

        {secondaryView === 'none' && activeTab === 'profile' && (
          <ProfileScreen
            user={user}
            profile={profile}
            language={language}
            selectedLocation={selectedLocation}
            onLanguageChange={handleLanguageChange}
            onSavePreferences={handleSavePreferences}
            onOpenEmergency={() => openSecondary('emergency')}
            onLogout={handleLogout}
          />
        )}
      </main>

      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-800/90 bg-[#060e1a]/95 backdrop-blur-md md:hidden pb-safe"
      >
        <div className="grid h-16 grid-cols-5 items-center">
          {navItems.map((item) => {
            const active = secondaryView === 'none' && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTab(item.id)}
                className={`relative flex min-h-[48px] flex-col items-center justify-center gap-1 transition-colors ${
                  active ? 'text-teal-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <span className="relative">
                  {item.icon}
                  {item.id === 'alerts' && unreadAlertsCount > 0 && (
                    <span className="absolute -right-1.5 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 font-mono text-[9px] font-bold text-slate-950">
                      {unreadAlertsCount > 9 ? '9+' : unreadAlertsCount}
                    </span>
                  )}
                </span>
                <span className="text-[10px] font-medium tracking-tight truncate max-w-full px-1">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <FloodGuardShell />
    </ErrorBoundary>
  );
}
