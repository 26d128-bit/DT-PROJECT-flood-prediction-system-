import type { ThreatCheckResult, ThreatHistoryEntry } from '../types/threatChecker';

const STORAGE_KEY = 'fg_threat_history_v1';
const MAX_ENTRIES = 25;

export function loadThreatHistory(): ThreatHistoryEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ThreatHistoryEntry[]) : [];
  } catch {
    return [];
  }
}

function saveAll(entries: ThreatHistoryEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)));
  } catch {
    // ignore storage quota errors
  }
}

export function saveThreatResult(result: ThreatCheckResult): ThreatHistoryEntry[] {
  const existing = loadThreatHistory();
  const key = `${result.location.lat.toFixed(3)}:${result.location.lon.toFixed(3)}`;
  const prevMatch = existing.find((e) => e.id === key);
  const entry: ThreatHistoryEntry = {
    id: key,
    label: result.location.label,
    lat: result.location.lat,
    lon: result.location.lon,
    monitored: prevMatch ? prevMatch.monitored : false,
    savedAt: result.analyzedAt,
    result,
  };
  const next = [entry, ...existing.filter((e) => e.id !== key)].slice(0, MAX_ENTRIES);
  saveAll(next);
  return next;
}

export function toggleMonitorEntry(id: string): ThreatHistoryEntry[] {
  const next = loadThreatHistory().map((e) =>
    e.id === id ? { ...e, monitored: !e.monitored } : e,
  );
  saveAll(next);
  return next;
}

export function removeThreatEntry(id: string): ThreatHistoryEntry[] {
  const next = loadThreatHistory().filter((e) => e.id !== id);
  saveAll(next);
  return next;
}

export function clearThreatHistory(): ThreatHistoryEntry[] {
  saveAll([]);
  return [];
}
