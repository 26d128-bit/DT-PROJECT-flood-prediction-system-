import type {
  MultiHazardEvaluation,
  MultiHazardStation,
  OfflineAlertEntry,
  RemoteTelemetryPacket,
  TileCacheMeta,
} from '../types/multiHazard';

import type { OceanOverviewPayload } from '../types/ocean';

const DB_NAME = 'FloodGuardOfflineDB';
const DB_VERSION = 2;
export const TILE_CACHE_NAME = 'floodguard-map-tiles';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('cached_locations')) {
        db.createObjectStore('cached_locations', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('sensor_readings')) {
        db.createObjectStore('sensor_readings', { keyPath: 'packetId' });
      }
      if (!db.objectStoreNames.contains('alert_history')) {
        db.createObjectStore('alert_history', { keyPath: 'dedupeKey' });
      }
      if (!db.objectStoreNames.contains('map_tile_cache_meta')) {
        db.createObjectStore('map_tile_cache_meta', { keyPath: 'regionId' });
      }
      if (!db.objectStoreNames.contains('ocean_snapshots')) {
        db.createObjectStore('ocean_snapshots', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut<T>(storeName: string, value: T): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result || []) as T[]);
    req.onerror = () => reject(req.error);
  });
}

// --- Cached Station Locations & Last Evaluation ---
export interface CachedStationRecord {
  id: string;
  station: MultiHazardStation;
  lastEvaluation?: MultiHazardEvaluation | null;
  cachedAt: string;
}

export async function cacheStationSnapshot(
  station: MultiHazardStation,
  lastEvaluation?: MultiHazardEvaluation | null,
): Promise<void> {
  try {
    await idbPut<CachedStationRecord>('cached_locations', {
      id: station.id,
      station,
      lastEvaluation: lastEvaluation ?? null,
      cachedAt: new Date().toISOString(),
    });
  } catch {
    // Graceful no-op when storage quota blocked
  }
}

export async function getCachedStations(): Promise<CachedStationRecord[]> {
  try {
    return await idbGetAll<CachedStationRecord>('cached_locations');
  } catch {
    return [];
  }
}

// --- Offline Sensor Readings Queue (ESP32/LoRa) ---
export async function queueSensorPacket(packet: RemoteTelemetryPacket): Promise<void> {
  try {
    await idbPut<RemoteTelemetryPacket>('sensor_readings', {
      ...packet,
      synced: false,
    });
  } catch {
    // ignore storage errors
  }
}

export async function getUnsyncedPackets(): Promise<RemoteTelemetryPacket[]> {
  try {
    const all = await idbGetAll<RemoteTelemetryPacket>('sensor_readings');
    return all.filter((p) => !p.synced);
  } catch {
    return [];
  }
}

export async function getAllQueuedPackets(): Promise<RemoteTelemetryPacket[]> {
  try {
    const all = await idbGetAll<RemoteTelemetryPacket>('sensor_readings');
    return all.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  } catch {
    return [];
  }
}

export async function markPacketsSynced(packetIds: string[]): Promise<void> {
  if (!packetIds.length) return;
  try {
    const all = await idbGetAll<RemoteTelemetryPacket>('sensor_readings');
    const idSet = new Set(packetIds);
    for (const pkt of all) {
      if (idSet.has(pkt.packetId)) {
        await idbPut<RemoteTelemetryPacket>('sensor_readings', { ...pkt, synced: true });
      }
    }
  } catch {
    // ignore
  }
}

// --- Offline Alert History (Deduplicated) ---
export async function recordOfflineAlert(entry: OfflineAlertEntry): Promise<boolean> {
  try {
    const existing = await idbGetAll<OfflineAlertEntry>('alert_history');
    if (existing.some((a) => a.dedupeKey === entry.dedupeKey)) {
      return false; // Duplicate prevented
    }
    await idbPut<OfflineAlertEntry>('alert_history', entry);
    return true;
  } catch {
    return false;
  }
}

export async function getOfflineAlerts(): Promise<OfflineAlertEntry[]> {
  try {
    const all = await idbGetAll<OfflineAlertEntry>('alert_history');
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 60);
  } catch {
    return [];
  }
}

// --- Regional OpenStreetMap Tile Pre-Caching (Respects OSM tile policy: small area, sequential) ---
function latLonToTile(lat: number, lon: number, zoom: number): { x: number; y: number } {
  const n = Math.pow(2, zoom);
  const x = Math.floor(((lon + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n,
  );
  return { x, y };
}

export async function cacheRegionMapTiles(
  regionId: string,
  regionName: string,
  lat: number,
  lon: number,
  onProgress?: (done: number, total: number) => void,
): Promise<TileCacheMeta> {
  if (typeof caches === 'undefined') {
    throw new Error('Cache API is unavailable in this browser.');
  }
  const zooms = [10, 11]; // Small polite region footprint (~18 tiles total)
  const urls: string[] = [];
  for (const z of zooms) {
    const center = latLonToTile(lat, lon, z);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        urls.push(`https://tile.openstreetmap.org/${z}/${center.x + dx}/${center.y + dy}.png`);
      }
    }
  }

  const cache = await caches.open(TILE_CACHE_NAME);
  let cachedCount = 0;
  for (let i = 0; i < urls.length; i++) {
    try {
      const existing = await cache.match(urls[i]);
      if (existing) {
        cachedCount++;
      } else {
        const res = await fetch(urls[i], { mode: 'no-cors' });
        await cache.put(urls[i], res);
        cachedCount++;
      }
    } catch {
      // Skip individual failed tiles while offline
    }
    onProgress?.(i + 1, urls.length);
  }

  const meta: TileCacheMeta = {
    regionId,
    regionName,
    tileCount: cachedCount,
    cachedAt: new Date().toISOString(),
  };
  await idbPut<TileCacheMeta>('map_tile_cache_meta', meta);
  return meta;
}

export async function getCachedTileRegions(): Promise<TileCacheMeta[]> {
  try {
    return await idbGetAll<TileCacheMeta>('map_tile_cache_meta');
  } catch {
    return [];
  }
}

// --- Client-Side Local Remote Risk Calculator (100% Offline, never treats missing as 0) ---
export function calculateOfflineLocalRisk(
  rainfallMmH: number | null,
  waterLevelM: number | null,
  soilMoisturePct: number | null,
  waterThresholdM = 2.5,
): { score: number | null; category: 'LOW' | 'MODERATE' | 'HIGH' | 'CRITICAL' | 'INSUFFICIENT_DATA' } {
  const parts: Array<{ s: number; w: number }> = [];
  if (rainfallMmH !== null) {
    parts.push({ s: Math.min(100, Math.max(0, (rainfallMmH / 22) * 100)), w: 35 });
  }
  if (waterLevelM !== null) {
    parts.push({ s: Math.min(100, Math.max(0, (waterLevelM / waterThresholdM) * 100)), w: 45 });
  }
  if (soilMoisturePct !== null) {
    parts.push({ s: Math.min(100, Math.max(0, ((soilMoisturePct - 25) / 70) * 100)), w: 20 });
  }
  const availW = parts.reduce((acc, p) => acc + p.w, 0);
  if (availW < 30) return { score: null, category: 'INSUFFICIENT_DATA' };
  const score = Math.round(parts.reduce((acc, p) => acc + p.s * p.w, 0) / availW);
  const category = score >= 75 ? 'CRITICAL' : score >= 55 ? 'HIGH' : score >= 30 ? 'MODERATE' : 'LOW';
  return { score, category };
}

// --- Offline Ocean Intelligence Cache (Never labelled as live when offline!) ---
export async function cacheOceanOverview(payload: OceanOverviewPayload): Promise<void> {
  try {
    await idbPut('ocean_snapshots', {
      key: 'latest',
      payload,
      cachedAt: new Date().toISOString(),
    });
  } catch {
    // ignore storage quota errors
  }
}

export async function getCachedOceanOverview(): Promise<{
  payload: OceanOverviewPayload;
  cachedAt: string;
} | null> {
  try {
    const all = await idbGetAll<{ key: string; payload: OceanOverviewPayload; cachedAt: string }>('ocean_snapshots');
    const hit = all.find((r) => r.key === 'latest');
    return hit ? { payload: hit.payload, cachedAt: hit.cachedAt } : null;
  } catch {
    return null;
  }
}
