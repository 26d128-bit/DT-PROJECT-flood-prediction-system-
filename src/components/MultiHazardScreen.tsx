import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Download,
  Loader2,
  Mountain,
  Radio,
  RefreshCw,
  Waves,
} from 'lucide-react';
import type { Language } from '../types/flood';
import type {
  CoastalMarinePayload,
  EnvironmentType,
  MultiHazardEvaluation,
  MultiHazardStation,
  RemoteStationSnapshot,
  TileCacheMeta,
} from '../types/multiHazard';
import {
  evaluateMultiHazard,
  fetchMultiHazardStations,
  fetchRemoteStations,
} from '../lib/api';
import {
  cacheRegionMapTiles,
  cacheStationSnapshot,
  getCachedStations,
  getCachedTileRegions,
  recordOfflineAlert,
} from '../lib/offlineDb';
import { RemoteOfflinePanel } from './RemoteOfflinePanel';

interface MultiHazardScreenProps {
  language: Language;
  isOnline: boolean;
  initialEnvironment?: EnvironmentType;
  initialStationId?: string | null;
  onSyncNow: () => Promise<void>;
  onPendingChange: () => Promise<void>;
  onBack: () => void;
}

function categoryColor(cat: MultiHazardEvaluation['category']): string {
  switch (cat) {
    case 'CRITICAL': return 'text-red-400 border-red-500/40 bg-red-500/15';
    case 'HIGH': return 'text-orange-300 border-orange-500/40 bg-orange-500/15';
    case 'MODERATE': return 'text-amber-300 border-amber-500/40 bg-amber-500/15';
    case 'LOW': return 'text-emerald-300 border-emerald-500/40 bg-emerald-500/15';
    default: return 'text-slate-300 border-slate-600 bg-slate-800';
  }
}

export const MultiHazardScreen: React.FC<MultiHazardScreenProps> = ({
  language,
  isOnline,
  initialEnvironment = 'hilly',
  initialStationId,
  onSyncNow,
  onPendingChange,
  onBack,
}) => {
  const [envTab, setEnvTab] = useState<EnvironmentType>(initialEnvironment);
  const [stations, setStations] = useState<MultiHazardStation[]>([]);
  const [selectedId, setSelectedId] = useState<string>(initialStationId || '');
  const [evaluation, setEvaluation] = useState<MultiHazardEvaluation | null>(null);
  const [marine, setMarine] = useState<CoastalMarinePayload | null>(null);
  const [remoteStations, setRemoteStations] = useState<RemoteStationSnapshot[]>([]);
  const [loading, setLoading] = useState(false);
  const [cachedRegions, setCachedRegions] = useState<TileCacheMeta[]>([]);
  const [tileCachingText, setTileCachingText] = useState<string | null>(null);

  useEffect(() => {
    setEnvTab(initialEnvironment);
    if (initialStationId) setSelectedId(initialStationId);
  }, [initialEnvironment, initialStationId]);

  const loadStations = useCallback(async () => {
    if (isOnline) {
      try {
        const res = await fetchMultiHazardStations();
        setStations(res.stations);
      } catch {
        const cached = await getCachedStations();
        setStations(cached.map((c) => c.station));
      }
    } else {
      const cached = await getCachedStations();
      setStations(cached.map((c) => c.station));
    }
    setCachedRegions(await getCachedTileRegions());
  }, [isOnline]);

  const loadRemote = useCallback(async () => {
    if (!isOnline) return;
    try {
      const res = await fetchRemoteStations();
      setRemoteStations(res.stations);
    } catch {
      // Keep last known snapshot when offline
    }
  }, [isOnline]);

  useEffect(() => {
    void loadStations();
    void loadRemote();
  }, [loadStations, loadRemote]);

  const filteredStations = stations.filter((s) => s.environment === envTab);
  const activeStation =
    filteredStations.find((s) => s.id === selectedId) ?? filteredStations[0] ?? null;

  const runEvaluation = useCallback(async (st: MultiHazardStation | null) => {
    if (!st || st.environment === 'remote') return;
    setLoading(true);
    try {
      if (isOnline) {
        const payload: Record<string, unknown> = {
          environment: st.environment,
          stationId: st.id,
          lat: st.lat,
          lon: st.lon,
        };
        const res = await evaluateMultiHazard(payload);
        setEvaluation(res.evaluation);
        setMarine(res.marine ?? null);
        await cacheStationSnapshot(st, res.evaluation);

        if (res.evaluation.score !== null && res.evaluation.score >= 55) {
          await recordOfflineAlert({
            id: `mh-${st.id}-${Date.now()}`,
            dedupeKey: `${st.id}-${res.evaluation.escalationLevel}-${new Date().toISOString().slice(0, 13)}`,
            stationName: st.name,
            environment: st.environment,
            category: res.evaluation.category,
            escalationLevel: res.evaluation.escalationLevel,
            score: res.evaluation.score,
            titleEn: `${res.evaluation.category} (${res.evaluation.score}/100): ${st.name}`,
            titleTa: `${res.evaluation.category} (${res.evaluation.score}/100): ${st.nameTa}`,
            messageEn: res.evaluation.summaryEn,
            messageTa: res.evaluation.summaryTa,
            createdAt: res.evaluation.timestamp,
            synced: true,
          });
        }
      } else {
        const cached = await getCachedStations();
        const found = cached.find((c) => c.id === st.id);
        setEvaluation(found?.lastEvaluation ?? null);
        setMarine(null);
      }
    } finally {
      setLoading(false);
    }
  }, [isOnline]);

  useEffect(() => {
    if (envTab !== 'remote' && activeStation) {
      void runEvaluation(activeStation);
    }
  }, [envTab, activeStation?.id, runEvaluation]);

  const handleCacheTiles = async () => {
    const target = activeStation ?? stations[0];
    if (!target || !isOnline) return;
    setTileCachingText('Caching region map tiles...');
    try {
      const meta = await cacheRegionMapTiles(
        target.id,
        target.name,
        target.lat,
        target.lon,
        (done, total) => setTileCachingText(`Caching tiles ${done}/${total}...`),
      );
      setCachedRegions(await getCachedTileRegions());
      setTileCachingText(`Cached ${meta.tileCount} offline tiles for ${target.name}.`);
    } catch {
      setTileCachingText('Unable to cache tiles on this browser.');
    }
  };

  return (
    <div className="space-y-6 animate-fg-enter">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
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
            <p className="text-xs font-medium text-teal-400">
              {language === 'ta'
                ? 'பல்வகை அபாய முன்னெச்சரிக்கை'
                : 'Multi-Hazard Early Warning Modules'}
            </p>
            <h1 className="font-display text-2xl font-bold text-white">
              {language === 'ta' ? 'மலை · கடற்கரை · தொலைதூர கண்காணிப்பு' : 'Hilly · Coastal · Remote Hub'}
            </h1>
          </div>
        </div>

        <button
          type="button"
          onClick={handleCacheTiles}
          disabled={!isOnline || !activeStation}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-700 bg-[#0b1628] px-3.5 text-xs font-semibold text-slate-200 hover:border-teal-500/60 disabled:opacity-45 whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5 text-teal-400" />
          {language === 'ta' ? 'பகுதி வரைபடத்தைச் சேமி' : 'Cache Region Map Tiles'}
        </button>
      </div>

      {tileCachingText && (
        <p className="rounded-xl border border-teal-500/30 bg-teal-950/30 px-4 py-2 text-xs text-teal-200">
          {tileCachingText}
        </p>
      )}

      {/* 3 Environment Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setEnvTab('hilly')}
          className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-semibold transition-colors ${
            envTab === 'hilly'
              ? 'bg-teal-500 text-slate-950'
              : 'border border-slate-800 bg-[#0b1628] text-slate-300 hover:text-white'
          }`}
        >
          <Mountain className="h-4 w-4" />
          {language === 'ta' ? 'மலைப் பகுதிகள்' : 'Hilly Regions'}
        </button>
        <button
          type="button"
          onClick={() => setEnvTab('coastal')}
          className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-semibold transition-colors ${
            envTab === 'coastal'
              ? 'bg-sky-500 text-slate-950'
              : 'border border-slate-800 bg-[#0b1628] text-slate-300 hover:text-white'
          }`}
        >
          <Waves className="h-4 w-4" />
          {language === 'ta' ? 'கடற்கரைப் பகுதிகள்' : 'Coastal Regions'}
        </button>
        <button
          type="button"
          onClick={() => setEnvTab('remote')}
          className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-semibold transition-colors ${
            envTab === 'remote'
              ? 'bg-amber-500 text-slate-950'
              : 'border border-slate-800 bg-[#0b1628] text-slate-300 hover:text-white'
          }`}
        >
          <Radio className="h-4 w-4" />
          {language === 'ta' ? 'தொலைதூர / ஆஃப்லைன் (ESP32+LoRa)' : 'Remote / Offline (ESP32+LoRa)'}
        </button>
      </div>

      {/* REMOTE ESP32 + LoRa VIEW */}
      {envTab === 'remote' ? (
        <RemoteOfflinePanel
          language={language}
          isOnline={isOnline}
          remoteStations={remoteStations}
          selectedStationId={selectedId}
          cachedRegions={cachedRegions}
          onSelectStationId={setSelectedId}
          onRefreshStations={loadRemote}
          onSyncNow={onSyncNow}
          onPendingChange={onPendingChange}
        />
      ) : (
        /* HILLY OR COASTAL VIEW */
        <div className="space-y-5">
          {/* Station Chips */}
          <div className="flex flex-wrap gap-2">
            {filteredStations.map((st) => {
              const active = activeStation?.id === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setSelectedId(st.id)}
                  className={`min-h-[36px] rounded-xl border px-3 text-xs font-medium transition-colors ${
                    active
                      ? 'border-teal-400 bg-teal-500/20 text-teal-200'
                      : 'border-slate-800 bg-[#0b1628] text-slate-300 hover:border-slate-600'
                  }`}
                >
                  {language === 'ta' ? st.nameTa : st.name}
                  <span className="ml-1.5 text-[10px] text-slate-400">{st.country}</span>
                </button>
              );
            })}
          </div>

          {activeStation && (
            <div className="grid gap-5 lg:grid-cols-12">
              <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-6 lg:col-span-7 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium text-teal-400">
                      {activeStation.dataSources.join(' · ')}
                    </p>
                    <h2 className="mt-1 font-display text-xl font-bold text-white">
                      {language === 'ta' ? activeStation.nameTa : activeStation.name}
                    </h2>
                    <p className="text-xs text-slate-400">
                      {language === 'ta' ? activeStation.regionTa : activeStation.region} · {activeStation.elevationM} m
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => runEvaluation(activeStation)}
                    disabled={loading || !isOnline}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-700 bg-[#101f36] px-3 text-xs font-semibold text-slate-100 hover:border-teal-500/50 disabled:opacity-50"
                  >
                    {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                    Refresh
                  </button>
                </div>

                {evaluation ? (
                  <>
                    <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-800 bg-[#101f36] p-4">
                      <div>
                        <p className="text-xs text-slate-400">Experimental Risk Score</p>
                        <p className="font-mono text-3xl font-bold text-white tabular-nums">
                          {evaluation.score !== null ? `${evaluation.score}/100` : 'Insufficient Data'}
                        </p>
                      </div>
                      <span className={`rounded-lg border px-3 py-1 text-xs font-bold ${categoryColor(evaluation.category)}`}>
                        {evaluation.category}
                      </span>
                      <div className="ml-auto text-right text-xs text-slate-400">
                        <p>Confidence: <strong className="text-slate-100">{evaluation.confidencePct}%</strong></p>
                        <p className="capitalize">Status: {evaluation.dataFreshness}</p>
                      </div>
                    </div>

                    {/* Sub-Hazard Estimates */}
                    <div className="grid gap-3 sm:grid-cols-2">
                      {evaluation.subHazards.map((sub) => (
                        <div key={sub.id} className="rounded-xl border border-slate-800 bg-[#101f36]/80 p-3.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-slate-200">
                              {language === 'ta' ? sub.labelTa : sub.labelEn}
                            </span>
                            <span className="font-mono font-bold text-white tabular-nums">
                              {sub.score !== null ? `${sub.score}/100` : 'Missing'}
                            </span>
                          </div>
                          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                            <div
                              className={`h-full rounded-full ${
                                (sub.score ?? 0) >= 75
                                  ? 'bg-red-500'
                                  : (sub.score ?? 0) >= 55
                                    ? 'bg-orange-400'
                                    : (sub.score ?? 0) >= 30
                                      ? 'bg-amber-400'
                                      : 'bg-emerald-400'
                              }`}
                              style={{ width: `${sub.score !== null ? Math.max(4, sub.score) : 0}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    {evaluation.missingIndicatorsEn.length > 0 && (
                      <p className="rounded-xl border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-xs text-amber-200">
                        <strong>{language === 'ta' ? 'கிடைக்காத உணரித் தரவு: ' : 'Missing inputs (excluded, not treated as zero): '}</strong>
                        {(language === 'ta' ? evaluation.missingIndicatorsTa : evaluation.missingIndicatorsEn).join(', ')}
                      </p>
                    )}

                    <p className="text-xs leading-relaxed text-slate-300">
                      {language === 'ta' ? evaluation.summaryTa : evaluation.summaryEn}
                    </p>
                    <p className="border-t border-slate-800 pt-3 text-[11px] text-slate-400">
                      {language === 'ta' ? evaluation.disclaimerTa : evaluation.disclaimerEn}
                    </p>
                  </>
                ) : (
                  <p className="text-sm text-slate-400">
                    {isOnline ? 'Evaluating station data...' : 'Offline — no cached evaluation for this station yet.'}
                  </p>
                )}
              </section>

              {/* Readings & Contributing Factors */}
              <aside className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5 lg:col-span-5 space-y-4">
                <h3 className="font-display text-base font-semibold text-white">
                  {language === 'ta' ? 'சுற்றுச்சூழல் & உணரி அளவுகள்' : 'Environmental & Sensor Readings'}
                </h3>
                <div className="space-y-2.5">
                  {evaluation?.sensorReadings.map((r) => (
                    <div key={r.id} className="flex items-center justify-between border-b border-slate-800/70 pb-2 text-xs last:border-b-0">
                      <div>
                        <p className="font-medium text-slate-200">{language === 'ta' ? r.labelTa : r.labelEn}</p>
                        <p className="text-[10px] text-slate-400">{r.source}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono font-semibold text-white tabular-nums">
                          {r.value !== null ? `${r.value} ${r.unit}` : 'Missing'}
                        </p>
                        <p className={`text-[10px] ${r.status === 'OK' ? 'text-emerald-400' : 'text-amber-300'}`}>
                          {r.status}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
                {envTab === 'coastal' && marine && (
                  <p className="rounded-lg border border-sky-500/25 bg-sky-950/25 px-3 py-2 text-[11px] text-sky-200">
                    {marine.sourceNotice}
                  </p>
                )}
              </aside>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
