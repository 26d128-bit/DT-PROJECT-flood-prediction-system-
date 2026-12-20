import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  AlertRecord,
  FloodRiskAssessment,
  HillLocation,
  SavedRoute,
  WeatherPayload,
} from '../types/flood';

// Snapshot weather reading into `weather_data` and `historical_weather`
export async function persistWeatherSnapshot(
  userId: string,
  location: HillLocation,
  weather: WeatherPayload,
): Promise<void> {
  const weatherPath = 'weather_data';
  try {
    await addDoc(collection(db, weatherPath), {
      userId,
      locationId: location.id.slice(0, 64),
      locationName: location.name.slice(0, 120),
      lat: weather.lat,
      lon: weather.lon,
      source: weather.source,
      isSimulated: Boolean(weather.isSimulated),
      elevationM: Math.round(weather.elevationM),
      temperatureC: weather.current.temperatureC,
      humidityPct: Math.min(100, Math.max(0, weather.current.humidityPct)),
      rainfallMm: Math.max(0, weather.current.rainMm, weather.current.precipitationMm),
      windSpeedKmh: Math.max(0, weather.current.windSpeedKmh),
      pressureHpa: weather.current.pressureHpa,
      weatherCode: weather.current.weatherCode,
      conditionLabel: (weather.current.conditionLabel || 'Observed').slice(0, 80),
      recordedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, weatherPath);
  }

  const histPath = 'historical_weather';
  try {
    await addDoc(collection(db, histPath), {
      userId,
      locationId: location.id.slice(0, 64),
      locationName: location.name.slice(0, 120),
      source: weather.source,
      isSimulated: Boolean(weather.isSimulated),
      historical24hRainMm: Math.max(0, weather.historical24hRainMm),
      historical48hRainMm: Math.max(0, weather.historical48hRainMm),
      peakHourlyIntensityMm: Math.max(0, weather.peakHourlyIntensityMm),
      next24hForecastRainMm: Math.max(0, weather.next24hRainMm),
      recordedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, histPath);
  }
}

// Record software flood-risk estimation into `flood_predictions`
export async function persistFloodPrediction(
  userId: string,
  location: HillLocation,
  weather: WeatherPayload,
  prediction: FloodRiskAssessment,
): Promise<void> {
  const path = 'flood_predictions';
  try {
    await addDoc(collection(db, path), {
      userId,
      locationId: location.id.slice(0, 64),
      locationName: location.name.slice(0, 120),
      lat: weather.lat,
      lon: weather.lon,
      score: Math.round(prediction.score),
      level: prediction.level,
      modelVersion: (prediction.modelVersion || 'rule-based-v1.0-demo').slice(0, 64),
      isSimulatedModel: true,
      weatherSource: weather.source,
      rainfallMm: Math.max(0, weather.current.rainMm, weather.current.precipitationMm),
      historical24hRainMm: Math.max(0, weather.historical24hRainMm),
      elevationM: Math.round(weather.elevationM),
      summaryEn: prediction.summaryEn.slice(0, 600),
      summaryTa: prediction.summaryTa.slice(0, 1000),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// Save alert with duplicate check against `dedupeKey` in `alerts`
export async function persistAlertDeduped(
  userId: string,
  alert: Omit<AlertRecord, 'id' | 'userId' | 'createdAtIso'>,
): Promise<boolean> {
  const path = 'alerts';
  const dedupeKey = (
    alert.dedupeKey ||
    `${alert.locationName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}:${alert.category}:${alert.severity}:${new Date().toISOString().slice(0, 13)}`
  ).slice(0, 160);

  try {
    const existingQ = query(
      collection(db, path),
      where('userId', '==', userId),
      where('dedupeKey', '==', dedupeKey),
      limit(1),
    );
    const snap = await getDocs(existingQ);
    if (!snap.empty) return false;

    await addDoc(collection(db, path), {
      userId,
      dedupeKey,
      locationName: alert.locationName.slice(0, 120),
      severity: alert.severity,
      sourceType: alert.sourceType,
      category: alert.category,
      titleEn: alert.titleEn.slice(0, 140),
      titleTa: alert.titleTa.slice(0, 240),
      messageEn: alert.messageEn.slice(0, 700),
      messageTa: alert.messageTa.slice(0, 1200),
      riskScore: Math.min(100, Math.max(0, alert.riskScore)),
      rainfallMm: Math.min(500, Math.max(0, alert.rainfallMm)),
      read: Boolean(alert.read),
      createdAt: serverTimestamp(),
    });
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function markAlertReadDoc(alertId: string): Promise<void> {
  const path = `alerts/${alertId}`;
  try {
    await updateDoc(doc(db, 'alerts', alertId), { read: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteAlertDoc(alertId: string): Promise<void> {
  const path = `alerts/${alertId}`;
  try {
    await deleteDoc(doc(db, 'alerts', alertId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function saveLocationBookmark(
  userId: string,
  loc: HillLocation,
  elevationM: number,
): Promise<void> {
  const path = 'saved_locations';
  try {
    const existingQ = query(
      collection(db, path),
      where('userId', '==', userId),
      where('locationId', '==', loc.id.slice(0, 64)),
      limit(1),
    );
    const snap = await getDocs(existingQ);
    if (!snap.empty) return;

    await addDoc(collection(db, path), {
      userId,
      locationId: loc.id.slice(0, 64),
      name: loc.name.slice(0, 120),
      nameTa: (loc.nameTa || loc.name).slice(0, 180),
      region: (loc.region || 'Hilly Region').slice(0, 140),
      lat: loc.lat,
      lon: loc.lon,
      elevationM: Math.round(elevationM),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function saveRouteHistoryDoc(
  userId: string,
  route: Omit<SavedRoute, 'id' | 'userId' | 'createdAtIso'>,
): Promise<void> {
  const path = 'route_search_history';
  try {
    await addDoc(collection(db, path), {
      userId,
      name: route.name.slice(0, 140),
      fromName: route.fromName.slice(0, 120),
      toName: route.toName.slice(0, 120),
      fromLat: route.fromLat,
      fromLon: route.fromLon,
      toLat: route.toLat,
      toLon: route.toLon,
      distanceKm: Math.max(0, route.distanceKm),
      durationMin: Math.max(0, route.durationMin ?? 0),
      safetyRating: route.safetyRating,
      hasInsufficientData: Boolean(route.hasInsufficientData),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteRouteHistoryDoc(historyId: string): Promise<void> {
  const path = `route_search_history/${historyId}`;
  try {
    await deleteDoc(doc(db, 'route_search_history', historyId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
