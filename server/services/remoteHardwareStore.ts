import { MULTI_HAZARD_STATIONS } from '../data/multiHazardData.ts';
import { evaluateRemoteLocal, type MultiHazardEvaluation } from './multiHazardEngines.ts';

export interface RemoteTelemetryPacket {
  packetId: string;
  stationId: string;
  nodeId: string;
  timestamp: string;
  rainfallMmH: number | null;
  waterLevelM: number | null;
  soilMoisturePct: number | null;
  batteryPct: number | null;
  solarCharging: boolean | null;
  rssiDbm: number | null;
  snrDb: number | null;
  sdBufferedCount: number;
  isSimulated: boolean;
  sirenActive: boolean;
  source: 'esp32-lora' | 'simulated-hardware' | 'offline-sync';
}

export interface RemoteStationSnapshot {
  stationId: string;
  name: string;
  nameTa: string;
  region: string;
  nodeId: string;
  gatewayId: string;
  loraFreqMhz: number;
  solarPowered: boolean;
  lat: number;
  lon: number;
  connected: boolean;
  lastCommunicationIso: string | null;
  minutesSinceContact: number | null;
  sdBufferedCount: number;
  sirenArmed: boolean;
  sirenActive: boolean;
  latestPacket: RemoteTelemetryPacket | null;
  recentPackets: RemoteTelemetryPacket[];
  evaluation: MultiHazardEvaluation;
}

const remotePacketsByStation = new Map<string, RemoteTelemetryPacket[]>();
const seenPacketIds = new Set<string>();
const sirenConfigByStation = new Map<string, { armed: boolean; active: boolean }>();

function ensureSeeded() {
  if (remotePacketsByStation.size > 0) return;
  const now = Date.now();
  const remoteStations = MULTI_HAZARD_STATIONS.filter((s) => s.environment === 'remote');
  remoteStations.forEach((st, idx) => {
    // Seed 3 realistic demo packets; mark the last station as deliberately disconnected to showcase detection!
    const isDemoDisconnected = idx === 3;
    const baseAgeMin = isDemoDisconnected ? 42 : idx * 2 + 1;
    const packetTime = new Date(now - baseAgeMin * 60_000).toISOString();
    const pkt: RemoteTelemetryPacket = {
      packetId: `seed-${st.id}-${Math.floor(now / 60_000)}`,
      stationId: st.id,
      nodeId: st.nodeId || 'ESP32-LORA-00',
      timestamp: packetTime,
      rainfallMmH: isDemoDisconnected ? null : Number((3.4 + idx * 5.2).toFixed(1)),
      waterLevelM: isDemoDisconnected ? null : Number((1.1 + idx * 0.55).toFixed(2)),
      soilMoisturePct: idx === 2 ? null : Math.min(92, 58 + idx * 11), // showcase honest missing sensor!
      batteryPct: Math.max(42, 88 - idx * 9),
      solarCharging: !isDemoDisconnected,
      rssiDbm: isDemoDisconnected ? null : -76 - idx * 6,
      snrDb: isDemoDisconnected ? null : Number((7.5 - idx * 1.4).toFixed(1)),
      sdBufferedCount: isDemoDisconnected ? 28 : idx * 4,
      isSimulated: true,
      sirenActive: false,
      source: 'simulated-hardware',
    };
    remotePacketsByStation.set(st.id, [pkt]);
    seenPacketIds.add(pkt.packetId);
    sirenConfigByStation.set(st.id, { armed: true, active: false });
  });
}

export function ingestRemotePacket(packet: RemoteTelemetryPacket): {
  duplicate: boolean;
  packet: RemoteTelemetryPacket;
  evaluation: MultiHazardEvaluation;
} {
  ensureSeeded();
  if (seenPacketIds.has(packet.packetId)) {
    const existingList = remotePacketsByStation.get(packet.stationId) ?? [];
    const existing = existingList.find((p) => p.packetId === packet.packetId) ?? packet;
    return {
      duplicate: true,
      packet: existing,
      evaluation: evaluateRemoteLocal({
        nodeId: existing.nodeId,
        rainfallMmH: existing.rainfallMmH,
        waterLevelM: existing.waterLevelM,
        waterAlertThresholdM: 2.5,
        soilMoisturePct: existing.soilMoisturePct,
        batteryPct: existing.batteryPct,
        solarCharging: existing.solarCharging,
        rssiDbm: existing.rssiDbm,
        lastSeenIso: existing.timestamp,
        isSimulated: existing.isSimulated,
      }),
    };
  }

  // Bound deduplication set
  if (seenPacketIds.size > 5000) {
    seenPacketIds.clear();
  }
  seenPacketIds.add(packet.packetId);

  const list = remotePacketsByStation.get(packet.stationId) ?? [];
  const evalResult = evaluateRemoteLocal({
    nodeId: packet.nodeId,
    rainfallMmH: packet.rainfallMmH,
    waterLevelM: packet.waterLevelM,
    waterAlertThresholdM: 2.5,
    soilMoisturePct: packet.soilMoisturePct,
    batteryPct: packet.batteryPct,
    solarCharging: packet.solarCharging,
    rssiDbm: packet.rssiDbm,
    lastSeenIso: packet.timestamp,
    isSimulated: packet.isSimulated,
  });

  const sirenCfg = sirenConfigByStation.get(packet.stationId) ?? { armed: true, active: false };
  const autoActive = sirenCfg.armed && evalResult.sirenRecommended;
  const stored: RemoteTelemetryPacket = {
    ...packet,
    sirenActive: packet.sirenActive || autoActive,
  };
  if (autoActive) {
    sirenConfigByStation.set(packet.stationId, { ...sirenCfg, active: true });
  }

  list.unshift(stored);
  if (list.length > 40) list.length = 40;
  remotePacketsByStation.set(packet.stationId, list);

  return { duplicate: false, packet: stored, evaluation: evalResult };
}

export function setStationSirenState(
  stationId: string,
  opts: { armed?: boolean; active?: boolean },
): { armed: boolean; active: boolean } {
  ensureSeeded();
  const prev = sirenConfigByStation.get(stationId) ?? { armed: true, active: false };
  const next = {
    armed: typeof opts.armed === 'boolean' ? opts.armed : prev.armed,
    active: typeof opts.active === 'boolean' ? opts.active : prev.active,
  };
  sirenConfigByStation.set(stationId, next);
  return next;
}

export function listRemoteStationSnapshots(): RemoteStationSnapshot[] {
  ensureSeeded();
  const remoteStations = MULTI_HAZARD_STATIONS.filter((s) => s.environment === 'remote');
  return remoteStations.map((st) => {
    const packets = remotePacketsByStation.get(st.id) ?? [];
    const latest = packets[0] ?? null;
    const lastIso = latest?.timestamp ?? null;
    const ageMin = lastIso ? Math.max(0, Math.round((Date.now() - Date.parse(lastIso)) / 60_000)) : null;
    const connected = ageMin !== null && ageMin <= 15;
    const sirenCfg = sirenConfigByStation.get(st.id) ?? { armed: true, active: false };

    const evaluation = evaluateRemoteLocal({
      nodeId: st.nodeId || 'ESP32-LORA',
      rainfallMmH: latest?.rainfallMmH ?? null,
      waterLevelM: latest?.waterLevelM ?? null,
      waterAlertThresholdM: 2.5,
      soilMoisturePct: latest?.soilMoisturePct ?? null,
      batteryPct: latest?.batteryPct ?? null,
      solarCharging: latest?.solarCharging ?? null,
      rssiDbm: latest?.rssiDbm ?? null,
      lastSeenIso: lastIso,
      isSimulated: latest?.isSimulated ?? true,
    });

    return {
      stationId: st.id,
      name: st.name,
      nameTa: st.nameTa,
      region: st.region,
      nodeId: st.nodeId || 'ESP32-LORA',
      gatewayId: st.gatewayId || 'GW-01',
      loraFreqMhz: st.loraFreqMhz || 865.2,
      solarPowered: Boolean(st.solarPowered),
      lat: st.lat,
      lon: st.lon,
      connected,
      lastCommunicationIso: lastIso,
      minutesSinceContact: ageMin,
      sdBufferedCount: latest?.sdBufferedCount ?? 0,
      sirenArmed: sirenCfg.armed,
      sirenActive: sirenCfg.active,
      latestPacket: latest,
      recentPackets: packets.slice(0, 8),
      evaluation,
    };
  });
}
