import type { FloodPredictionResult } from './floodModelService.ts';
import type { ServerAlertRecord } from './alertService.ts';

export interface ServerUserProfile {
  uid: string;
  displayName: string;
  email: string;
  language: 'en' | 'ta';
  preferredLocationId: string;
  preferredLocationName: string;
  preferredLat: number;
  preferredLon: number;
  notificationsEnabled: boolean;
  heavyRainThresholdMm: number;
  riskAlertThreshold: number;
  updatedAt: string;
}

const MAX_HISTORY_PER_USER = 50;
const MAX_ALERTS_PER_USER = 60;

const profiles = new Map<string, ServerUserProfile>();
const floodHistory = new Map<string, FloodPredictionResult[]>();
const userAlerts = new Map<string, ServerAlertRecord[]>();

export function getOrCreateProfile(
  uid: string,
  email: string,
  displayName?: string,
): ServerUserProfile {
  const existing = profiles.get(uid);
  if (existing) return existing;
  const created: ServerUserProfile = {
    uid,
    displayName: (displayName || email.split('@')[0] || 'FloodGuard User').slice(0, 80),
    email: email.slice(0, 120),
    language: 'en',
    preferredLocationId: 'ooty',
    preferredLocationName: 'Udhagamandalam (Ooty)',
    preferredLat: 11.4102,
    preferredLon: 76.6950,
    notificationsEnabled: true,
    heavyRainThresholdMm: 15,
    riskAlertThreshold: 60,
    updatedAt: new Date().toISOString(),
  };
  profiles.set(uid, created);
  return created;
}

export function saveProfile(uid: string, profile: ServerUserProfile): ServerUserProfile {
  const updated = { ...profile, uid, updatedAt: new Date().toISOString() };
  profiles.set(uid, updated);
  return updated;
}

export function recordFloodPrediction(uid: string, prediction: FloodPredictionResult): void {
  const list = floodHistory.get(uid) || [];
  list.unshift(prediction);
  floodHistory.set(uid, list.slice(0, MAX_HISTORY_PER_USER));
}

export function getFloodHistory(uid: string): FloodPredictionResult[] {
  return floodHistory.get(uid) || [];
}

export function listUserAlerts(uid: string): ServerAlertRecord[] {
  return userAlerts.get(uid) || [];
}

/**
 * Adds an alert with duplicate prevention via dedupeKey.
 * Returns { added: true, alert } or { added: false, alert: existing }.
 */
export function addUserAlertDeduped(
  uid: string,
  alert: ServerAlertRecord,
): { added: boolean; alert: ServerAlertRecord } {
  const list = userAlerts.get(uid) || [];
  const existing = list.find((a) => a.dedupeKey === alert.dedupeKey);
  if (existing) {
    return { added: false, alert: existing };
  }
  list.unshift(alert);
  userAlerts.set(uid, list.slice(0, MAX_ALERTS_PER_USER));
  return { added: true, alert };
}
