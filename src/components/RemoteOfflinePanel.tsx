import React, { useEffect, useState } from 'react';
import {
  BatteryCharging,
  CloudOff,
  HardDrive,
  Radio,
  RefreshCw,
  ShieldAlert,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { Language } from '../types/flood';
import type {
  OfflineAlertEntry,
  RemoteStationSnapshot,
  RemoteTelemetryPacket,
  TileCacheMeta,
} from '../types/multiHazard';
import {
  calculateOfflineLocalRisk,
  getAllQueuedPackets,
  getOfflineAlerts,
  queueSensorPacket,
  recordOfflineAlert,
} from '../lib/offlineDb';
import { playOfflineSiren, stopOfflineSiren } from '../lib/offlineSiren';
import { sendRemoteTelemetry, updateRemoteSiren } from '../lib/api';

interface RemoteOfflinePanelProps {
  language: Language;
  isOnline: boolean;
  remoteStations: RemoteStationSnapshot[];
  selectedStationId: string;
  cachedRegions: TileCacheMeta[];
  onSelectStationId: (id: string) => void;
  onRefreshStations: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onPendingChange: () => Promise<void>;
}

export const RemoteOfflinePanel: React.FC<RemoteOfflinePanelProps> = ({
  language,
  isOnline,
  remoteStations,
  selectedStationId,
  cachedRegions,
  onSelectStationId,
  onRefreshStations,
  onSyncNow,
  onPendingChange,
}) => {
  const [queuedPackets, setQueuedPackets] = useState<RemoteTelemetryPacket[]>([]);
  const [offlineAlerts, setOfflineAlerts] = useState<OfflineAlertEntry[]>([]);
  const [sirenSoundOn, setSirenSoundOn] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const selected =
    remoteStations.find((s) => s.stationId === selectedStationId) ?? remoteStations[0] ?? null;

  const reloadLocal = async () => {
    const [pkts, alts] = await Promise.all([getAllQueuedPackets(), getOfflineAlerts()]);
    setQueuedPackets(pkts);
    setOfflineAlerts(alts);
  };

  useEffect(() => {
    void reloadLocal();
  }, [remoteStations]);

  useEffect(() => () => stopOfflineSiren(), []);

  const handleSimulatePacket = async (mode: 'normal' | 'surge' | 'missing') => {
    if (!selected) return;
    setBusy(true);
    setStatusMsg(null);
    const rain = mode === 'surge' ? 28.4 : mode === 'missing' ? 14.2 : 6.8;
    const water = mode === 'surge' ? 2.65 : mode === 'missing' ? null : 1.35;
    const soil = mode === 'surge' ? 92 : mode === 'missing' ? null : 64;
    const localRisk = calculateOfflineLocalRisk(rain, water, soil, 2.5);

    const pkt: RemoteTelemetryPacket = {
      packetId: `sim-${selected.stationId}-${Date.now()}`,
      stationId: selected.stationId,
      nodeId: selected.nodeId,
      timestamp: new Date().toISOString(),
      rainfallMmH: rain,
      waterLevelM: water,
      soilMoisturePct: soil,
      batteryPct: mode === 'surge' ? 71 : 84,
      solarCharging: true,
      rssiDbm: mode === 'missing' ? -112 : -79,
      snrDb: mode === 'missing' ? -3.5 : 6.8,
      sdBufferedCount: selected.sdBufferedCount + 1,
      isSimulated: true,
      sirenActive: localRisk.score !== null && localRisk.score >= 70,
      source: isOnline ? 'simulated-hardware' : 'offline-sync',
    };

    // Always write locally first (offline-first SD/IndexedDB pattern)
    await queueSensorPacket(pkt);
    await onPendingChange();

    if (localRisk.score !== null && localRisk.score >= 55) {
      const esc = localRisk.score >= 75 ? 3 : 2;
      await recordOfflineAlert({
        id: `alt-${Date.now()}`,
        dedupeKey: `${selected.stationId}-${esc}-${new Date().toISOString().slice(0, 13)}`,
        stationName: selected.name,
        environment: 'remote',
        category: localRisk.category,
        escalationLevel: esc,
        score: localRisk.score,
        titleEn: `Remote Alert (${localRisk.category}): ${selected.name}`,
        titleTa: `தொலைதூர எச்சரிக்கை (${localRisk.category}): ${selected.nameTa}`,
        messageEn: `Experimental local ESP32/LoRa risk ${localRisk.score}/100. Verify locally; not an official evacuation order.`,
        messageTa: `உள்ளூர் ESP32/LoRa சோதனை மதிப்பு ${localRisk.score}/100. அதிகாரப்பூர்வ உத்தரவு அல்ல.`,
        createdAt: pkt.timestamp,
        synced: false,
      });
      if (selected.sirenArmed && localRisk.score >= 70) {
        playOfflineSiren(3500);
        setSirenSoundOn(true);
        window.setTimeout(() => setSirenSoundOn(false), 3600);
      }
    }

    if (isOnline) {
      try {
        await sendRemoteTelemetry(pkt);
        await onSyncNow();
        setStatusMsg(
          mode === 'missing'
            ? 'Simulated packet with missing water/soil readings sent — excluded from score (never treated as zero).'
            : mode === 'surge'
              ? 'Simulated heavy surge packet recorded & siren threshold evaluated.'
              : 'Simulated ESP32/LoRa packet stored locally & synced to backend.',
        );
      } catch {
        setStatusMsg('Stored offline in IndexedDB — will auto-sync when connectivity returns.');
      }
    } else {
      setStatusMsg('Offline: packet stored in local IndexedDB queue. Local risk calculated without cloud.');
    }

    await reloadLocal();
    await onRefreshStations();
    setBusy(false);
  };

  const handleSirenTest = async () => {
    if (!selected) return;
    if (sirenSoundOn) {
      stopOfflineSiren();
      setSirenSoundOn(false);
      if (isOnline) await updateRemoteSiren(selected.stationId, { active: false }).catch(() => {});
      return;
    }
    playOfflineSiren(3000);
    setSirenSoundOn(true);
    window.setTimeout(() => setSirenSoundOn(false), 3100);
    if (isOnline) {
      await updateRemoteSiren(selected.stationId, { active: true }).catch(() => {});
      await onRefreshStations();
    }
  };

  const handleToggleArm = async () => {
    if (!selected) return;
    const nextArmed = !selected.sirenArmed;
    if (isOnline) {
      await updateRemoteSiren(selected.stationId, { armed: nextArmed }).catch(() => {});
      await onRefreshStations();
    }
  };

  const pendingCount = queuedPackets.filter((p) => !p.synced).length;

  return (
    <div className="space-y-5">
      {/* Node Selector Strip */}
      <div className="flex flex-wrap gap-2">
        {remoteStations.map((st) => {
          const active = selected?.stationId === st.stationId;
          return (
            <button
              key={st.stationId}
              type="button"
              onClick={() => onSelectStationId(st.stationId)}
              className={`inline-flex min-h-[38px] items-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                active
                  ? 'border-teal-400 bg-teal-500/20 text-teal-200'
                  : 'border-slate-800 bg-[#0b1628] text-slate-300 hover:border-slate-600'
              }`}
            >
              {st.connected ? (
                <Wifi className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <WifiOff className="h-3.5 w-3.5 text-red-400" />
              )}
              <span>{language === 'ta' ? st.nameTa : st.name}</span>
            </button>
          );
        })}
      </div>

      {selected && (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Hardware & Offline Node Telemetry */}
          <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5 lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-teal-400">
                  {selected.feedMode === 'free-api'
                    ? 'Free Live API · Open-Meteo Weather + GloFAS River Flood · No Paid Gateway'
                    : `${selected.nodeId} · LoRa ${selected.loraFreqMhz} MHz`}
                </p>
                <h2 className="mt-0.5 font-display text-xl font-bold text-white">
                  {language === 'ta' ? selected.nameTa : selected.name}
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  {language === 'ta' ? 'கடைசிப் புதுப்பிப்பு: ' : 'Last updated: '}
                  <span className="font-mono text-slate-200">
                    {selected.lastCommunicationIso
                      ? `${new Date(selected.lastCommunicationIso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${
                          selected.feedMode === 'free-api' ? ' (Live)' : ` (${selected.minutesSinceContact ?? 0} min ago)`
                        }`
                      : 'Never'}
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void onRefreshStations()}
                  disabled={!isOnline}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#101f36] px-2.5 text-xs font-medium text-slate-200 hover:border-teal-500/60 disabled:opacity-45"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {language === 'ta' ? 'புதுப்பி' : 'Refresh'}
                </button>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                    selected.connected
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-red-500/50 bg-red-500/15 text-red-300'
                  }`}
                >
                  <Radio className="h-3.5 w-3.5" />
                  {selected.feedMode === 'free-api'
                    ? language === 'ta' ? 'நேரலை இலவச API' : 'Live Free API'
                    : selected.connected
                      ? language === 'ta' ? 'இணைப்பில்' : 'Connected'
                      : language === 'ta' ? 'துண்டிக்கப்பட்டது' : 'Offline / Stale'}
                </span>
              </div>
            </div>

            {selected.feedMode === 'free-api' && selected.liveHydrology && (
              <div className="rounded-xl border border-teal-500/30 bg-teal-950/25 px-3.5 py-2.5 text-xs text-teal-100">
                {language === 'ta'
                  ? 'கட்டண கேட்வே தேவையில்லை: திறந்த மெட்டியோ வானிலை & GloFAS நதிநீர் வெள்ள API நேரடியாக இணைக்கப்பட்டுள்ளது.'
                  : 'No paid gateway required: connected directly to free Open-Meteo Weather (soil moisture & rain) and GloFAS Flood API (river discharge). Cached automatically for offline use.'}
              </div>
            )}

            {!selected.connected && (
              <div role="alert" className="rounded-xl border border-red-500/40 bg-red-950/30 px-3.5 py-2.5 text-xs text-red-200">
                {language === 'ta'
                  ? 'தொடர்பு கிடைக்கவில்லை — கிடைக்காத அளவுகள் பூஜ்ஜியமாகக் கருதப்படவில்லை.'
                  : 'Data link stale/offline (>15 min since last update). Missing readings are strictly excluded from scoring and never treated as zero.'}
              </div>
            )}

            {/* Live Free Hydrology & Sensor Readings Grid */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {selected.evaluation.sensorReadings.map((r) => (
                <div key={r.id} className="rounded-xl border border-slate-800 bg-[#101f36] p-3">
                  <p className="text-[11px] text-slate-400">{language === 'ta' ? r.labelTa : r.labelEn}</p>
                  <p className="mt-1 font-mono text-base font-bold text-white tabular-nums">
                    {r.value !== null ? `${r.value} ${r.unit}` : '— Missing'}
                  </p>
                  <p className={`mt-0.5 text-[10px] font-medium ${r.status === 'OK' ? 'text-emerald-400' : 'text-amber-300'}`}>
                    {r.status}
                  </p>
                </div>
              ))}
              {selected.liveHydrology && (
                <>
                  <div className="rounded-xl border border-slate-800 bg-[#101f36] p-3">
                    <p className="text-[11px] text-slate-400">
                      {language === 'ta' ? 'நதி வெளியேற்றம் (GloFAS)' : 'River Discharge (GloFAS)'}
                    </p>
                    <p className="mt-1 font-mono text-base font-bold text-white tabular-nums">
                      {selected.liveHydrology.riverDischargeM3s !== null
                        ? `${selected.liveHydrology.riverDischargeM3s} m³/s`
                        : '— Missing'}
                    </p>
                    <p className="mt-0.5 text-[10px] font-medium text-sky-300">
                      {selected.liveHydrology.riverDischargeMax4dM3s !== null
                        ? `4d peak: ${selected.liveHydrology.riverDischargeMax4dM3s} m³/s`
                        : 'Free Satellite Model'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-800 bg-[#101f36] p-3">
                    <p className="text-[11px] text-slate-400">
                      {language === 'ta' ? 'உயரம் & வானிலை' : 'Elevation & Weather'}
                    </p>
                    <p className="mt-1 font-mono text-base font-bold text-white tabular-nums">
                      {selected.liveHydrology.elevationM !== null
                        ? `${Math.round(selected.liveHydrology.elevationM)} m`
                        : '—'}
                    </p>
                    <p className="mt-0.5 text-[10px] text-teal-300">
                      {selected.liveHydrology.temperatureC !== null
                        ? `${selected.liveHydrology.temperatureC}°C · ${selected.liveHydrology.humidityPct ?? '—'}% RH`
                        : 'Open-Meteo Free'}
                    </p>
                  </div>
                </>
              )}
              <div className="rounded-xl border border-slate-800 bg-[#101f36] p-3">
                <p className="flex items-center gap-1 text-[11px] text-slate-400">
                  <HardDrive className="h-3 w-3 text-sky-400" />
                  Offline Buffer
                </p>
                <p className="mt-1 font-mono text-base font-bold text-white tabular-nums">
                  {selected.sdBufferedCount} pkts
                </p>
                <p className="mt-0.5 flex items-center gap-1 text-[10px] text-teal-300">
                  <BatteryCharging className="h-3 w-3" />
                  IndexedDB Ready
                </p>
              </div>
            </div>

            {/* Offline Test Controls */}
            <div className="space-y-2 border-t border-slate-800 pt-4">
              <p className="text-xs font-medium text-slate-300">
                {language === 'ta' ? 'ஆஃப்லைன் எச்சரிக்கை & சோதனை கருவிகள்' : 'Offline Alert & Missing-Data Test Tools (No Paid Gateway Needed)'}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSimulatePacket('normal')}
                  className="min-h-[38px] rounded-xl border border-slate-700 bg-[#101f36] px-3 text-xs font-semibold text-slate-100 hover:border-teal-500/60 disabled:opacity-50"
                >
                  Simulate Normal Packet
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSimulatePacket('surge')}
                  className="min-h-[38px] rounded-xl border border-red-500/50 bg-red-500/15 px-3 text-xs font-semibold text-red-200 hover:bg-red-500/25 disabled:opacity-50"
                >
                  Simulate Surge + Siren
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSimulatePacket('missing')}
                  className="min-h-[38px] rounded-xl border border-amber-500/45 bg-amber-500/15 px-3 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
                >
                  Simulate Missing Sensor
                </button>
              </div>
              {statusMsg && <p className="text-xs text-teal-300">{statusMsg}</p>}
            </div>
          </section>

          {/* Siren, Cloud Sync & Local Queue */}
          <aside className="space-y-4 lg:col-span-5">
            <div className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-2 font-display text-base font-semibold text-white">
                  <ShieldAlert className="h-4 w-4 text-red-400" />
                  {language === 'ta' ? 'உள்ளூர் எச்சரிக்கை சைரன்' : 'Local Warning Siren'}
                </h3>
                <span className={`text-xs font-semibold ${selected.sirenArmed ? 'text-teal-400' : 'text-slate-400'}`}>
                  {selected.sirenArmed ? 'Armed' : 'Disarmed'}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-slate-400">
                Plays a synthesized offline alarm locally and flags the ESP32 relay pin when local risk crosses 70/100.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleSirenTest}
                  className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition-colors ${
                    sirenSoundOn
                      ? 'bg-red-600 text-white hover:bg-red-500'
                      : 'border border-red-500/50 bg-red-500/15 text-red-200 hover:bg-red-500/25'
                  }`}
                >
                  {sirenSoundOn ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                  {sirenSoundOn ? 'Stop Siren' : 'Test Offline Siren'}
                </button>
                <button
                  type="button"
                  onClick={handleToggleArm}
                  className="min-h-[40px] rounded-xl border border-slate-700 bg-[#101f36] px-4 text-xs font-semibold text-slate-200 hover:border-teal-500/50"
                >
                  {selected.sirenArmed ? 'Disarm' : 'Arm'}
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-2 font-display text-base font-semibold text-white">
                  {isOnline ? <CloudOff className="h-4 w-4 text-teal-400" /> : <WifiOff className="h-4 w-4 text-amber-400" />}
                  {language === 'ta' ? 'ஆஃப்லைன் வரிசை & ஒத்திசைவு' : 'Offline Sync Queue (IndexedDB)'}
                </h3>
                <span className="font-mono text-xs text-teal-300 tabular-nums">{pendingCount} pending</span>
              </div>
              <p className="text-xs text-slate-400">
                Cached map regions: <strong className="text-white">{cachedRegions.length}</strong> (
                {cachedRegions.reduce((a, r) => a + r.tileCount, 0)} tiles saved offline).
              </p>
              <button
                type="button"
                disabled={!isOnline || pendingCount === 0}
                onClick={async () => {
                  await onSyncNow();
                  await reloadLocal();
                }}
                className="inline-flex min-h-[38px] w-full items-center justify-center gap-2 rounded-xl bg-teal-500 px-4 text-xs font-semibold text-slate-950 hover:bg-teal-400 disabled:opacity-45"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {isOnline ? 'Sync Queued Readings Now' : 'Waiting for Connectivity'}
              </button>
            </div>

            {offlineAlerts.length > 0 && (
              <div className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5">
                <h3 className="font-display text-sm font-semibold text-white">
                  {language === 'ta' ? 'ஆஃப்லைன் எச்சரிக்கை வரலாறு' : 'Offline Alert History'}
                </h3>
                <div className="mt-2.5 space-y-2 max-h-48 overflow-y-auto">
                  {offlineAlerts.slice(0, 6).map((alt) => (
                    <div key={alt.dedupeKey} className="rounded-lg border border-slate-800 bg-[#101f36] p-2.5 text-xs">
                      <p className="font-semibold text-amber-200">
                        L{alt.escalationLevel} · {language === 'ta' ? alt.titleTa : alt.titleEn}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {new Date(alt.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
};
