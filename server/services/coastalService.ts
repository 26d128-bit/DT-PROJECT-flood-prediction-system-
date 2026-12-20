import { ENV } from '../config.ts';

export interface CoastalMarinePayload {
  source: 'open-meteo-marine' | 'demo';
  isSimulated: boolean;
  sourceNotice: string;
  lat: number;
  lon: number;
  fetchedAt: string;
  waveHeightM: number | null;
  peakWaveHeight24hM: number | null;
  seaLevelMslM: number | null;
  peakSeaLevel24hM: number | null;
  tideRangeEstimateM: number | null;
  stormSurgeProxyM: number | null;
  hourly: Array<{
    time: string;
    waveHeightM: number | null;
    seaLevelMslM: number | null;
  }>;
}

function buildSimulatedMarine(lat: number, lon: number, reason: string): CoastalMarinePayload {
  const now = new Date();
  const seed = Math.abs(Math.sin(lat * 9.13 + lon * 47.71));
  const baseWave = 0.8 + seed * 1.4;
  const baseSea = 0.15 + seed * 0.45;
  const hourly = Array.from({ length: 24 }, (_, idx) => {
    const dt = new Date(now.getTime() + idx * 3600_000);
    const tideOsc = Math.sin((idx / 12.4) * Math.PI * 2) * 0.55;
    const wave = Number((baseWave + Math.sin(idx / 5) * 0.35).toFixed(2));
    const msl = Number((baseSea + tideOsc).toFixed(2));
    return {
      time: dt.toISOString().slice(0, 16),
      waveHeightM: Math.max(0.2, wave),
      seaLevelMslM: msl,
    };
  });

  const waves = hourly.map((h) => h.waveHeightM ?? 0);
  const msls = hourly.map((h) => h.seaLevelMslM ?? 0);
  const minMsl = Math.min(...msls);
  const maxMsl = Math.max(...msls);

  return {
    source: 'demo',
    isSimulated: true,
    sourceNotice: `Demonstration Mode (Simulated Marine Data): ${reason}`,
    lat,
    lon,
    fetchedAt: now.toISOString(),
    waveHeightM: hourly[0].waveHeightM,
    peakWaveHeight24hM: Number(Math.max(...waves).toFixed(2)),
    seaLevelMslM: hourly[0].seaLevelMslM,
    peakSeaLevel24hM: Number(maxMsl.toFixed(2)),
    tideRangeEstimateM: Number((maxMsl - minMsl).toFixed(2)),
    stormSurgeProxyM: Number(Math.max(0, maxMsl * 0.45 + Math.max(...waves) * 0.18).toFixed(2)),
    hourly,
  };
}

export async function getCoastalMarineData(
  lat: number,
  lon: number,
): Promise<CoastalMarinePayload> {
  if (ENV.DEMO_MODE) {
    return buildSimulatedMarine(lat, lon, 'DEMO_MODE is enabled on the server.');
  }

  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    hourly: 'wave_height,sea_level_height_msl',
    forecast_days: '2',
    timezone: 'auto',
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(`https://marine-api.open-meteo.com/v1/marine?${params.toString()}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`Open-Meteo Marine returned HTTP ${res.status}`);
    }
    const raw = (await res.json()) as {
      latitude: number;
      longitude: number;
      hourly?: {
        time?: string[];
        wave_height?: (number | null)[];
        sea_level_height_msl?: (number | null)[];
      };
    };

    const times = raw.hourly?.time ?? [];
    const waves = raw.hourly?.wave_height ?? [];
    const msls = raw.hourly?.sea_level_height_msl ?? [];

    const hourly = times.slice(0, 24).map((time, i) => ({
      time,
      waveHeightM: typeof waves[i] === 'number' && Number.isFinite(waves[i]) ? Number(waves[i]) : null,
      seaLevelMslM: typeof msls[i] === 'number' && Number.isFinite(msls[i]) ? Number(msls[i]) : null,
    }));

    const validWaves = hourly.map((h) => h.waveHeightM).filter((v): v is number => v !== null);
    const validMsls = hourly.map((h) => h.seaLevelMslM).filter((v): v is number => v !== null);

    // If inland coordinates return all nulls, leave readings honestly as null (never fake zero)
    const peakWave = validWaves.length ? Number(Math.max(...validWaves).toFixed(2)) : null;
    const peakMsl = validMsls.length ? Number(Math.max(...validMsls).toFixed(2)) : null;
    const minMsl = validMsls.length ? Number(Math.min(...validMsls).toFixed(2)) : null;
    const tideRange = peakMsl !== null && minMsl !== null ? Number((peakMsl - minMsl).toFixed(2)) : null;
    const surgeProxy =
      peakMsl !== null && peakWave !== null
        ? Number(Math.max(0, Math.max(0, peakMsl) * 0.6 + peakWave * 0.16).toFixed(2))
        : null;

    return {
      source: 'open-meteo-marine',
      isSimulated: false,
      sourceNotice: 'Live marine wave height and MSL sea-level data from Open-Meteo Marine API (free, non-commercial licence).',
      lat: raw.latitude ?? lat,
      lon: raw.longitude ?? lon,
      fetchedAt: new Date().toISOString(),
      waveHeightM: hourly[0]?.waveHeightM ?? null,
      peakWaveHeight24hM: peakWave,
      seaLevelMslM: hourly[0]?.seaLevelMslM ?? null,
      peakSeaLevel24hM: peakMsl,
      tideRangeEstimateM: tideRange,
      stormSurgeProxyM: surgeProxy,
      hourly,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Open-Meteo Marine unreachable';
    return buildSimulatedMarine(lat, lon, reason);
  } finally {
    clearTimeout(timer);
  }
}
