import { ENV } from '../config.ts';
import { findHillLocation } from '../data/hillData.ts';

export type WeatherSource = 'open-meteo' | 'demo';

export interface UnifiedWeatherCurrent {
  time: string;
  temperatureC: number;
  humidityPct: number;
  precipitationMm: number;
  rainMm: number;
  weatherCode: number;
  conditionLabel: string;
  windSpeedKmh: number;
  windDirectionDeg: number;
  pressureHpa: number;
  cloudCoverPct: number;
}

export interface UnifiedWeatherHourlyPoint {
  time: string;
  temperatureC: number;
  humidityPct: number;
  precipitationMm: number;
  rainMm: number;
  precipitationProbPct: number;
  weatherCode: number;
  windSpeedKmh: number;
  isPast: boolean;
}

export interface UnifiedWeatherDailyPoint {
  date: string;
  weatherCode: number;
  tempMaxC: number;
  tempMinC: number;
  precipitationSumMm: number;
  rainSumMm: number;
  precipitationProbMaxPct: number;
  windSpeedMaxKmh: number;
}

export interface UnifiedWeatherPayload {
  source: WeatherSource;
  isSimulated: boolean;
  sourceNotice: string;
  lat: number;
  lon: number;
  elevationM: number;
  timezone: string;
  fetchedAt: string;
  current: UnifiedWeatherCurrent;
  hourly: UnifiedWeatherHourlyPoint[];
  daily: UnifiedWeatherDailyPoint[];
  historical24hRainMm: number;
  historical48hRainMm: number;
  next6hRainMm: number;
  next24hRainMm: number;
  peakHourlyIntensityMm: number;
}

function wmoToCondition(code: number): string {
  if (code === 0) return 'Clear sky';
  if (code === 1) return 'Mainly clear';
  if (code === 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Foggy';
  if (code >= 51 && code <= 55) return 'Drizzle';
  if (code === 61) return 'Light rain';
  if (code === 63) return 'Moderate rain';
  if (code === 65) return 'Heavy rain';
  if (code >= 80 && code <= 82) return 'Rain showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Variable conditions';
}

function buildSimulatedWeather(lat: number, lon: number, reason: string): UnifiedWeatherPayload {
  const ref = findHillLocation({ lat, lon });
  const now = new Date();
  const seed = Math.abs(Math.sin(lat * 12.9898 + lon * 78.233)) * 100;
  const baseTemp = ref.baselineElevationM > 1500 ? 17.5 : 24.0;
  const currentRain = Number((1.5 + (seed % 7)).toFixed(1));

  const hourly: UnifiedWeatherHourlyPoint[] = [];
  for (let offset = -48; offset <= 48; offset++) {
    const dt = new Date(now.getTime() + offset * 3600_000);
    const wave = Math.max(0, Math.sin((offset + seed) / 5.5));
    const rain = Number((wave * 6.8).toFixed(1));
    hourly.push({
      time: dt.toISOString().slice(0, 16),
      temperatureC: Number((baseTemp + Math.sin(offset / 4) * 2.5).toFixed(1)),
      humidityPct: Math.round(74 + wave * 18),
      precipitationMm: rain,
      rainMm: rain,
      precipitationProbPct: Math.round(35 + wave * 55),
      weatherCode: rain > 5 ? 65 : rain > 2 ? 61 : rain > 0.5 ? 51 : 3,
      windSpeedKmh: Number((10 + wave * 14).toFixed(1)),
      isPast: offset < 0,
    });
  }

  const sumRain = (fromIdx: number, toIdx: number) =>
    Number(
      hourly
        .slice(fromIdx, toIdx)
        .reduce((acc, p) => acc + p.precipitationMm, 0)
        .toFixed(1),
    );

  const daily: UnifiedWeatherDailyPoint[] = [];
  for (let d = -2; d < 7; d++) {
    const dt = new Date(now.getTime() + d * 86400_000);
    const rainSum = Number((8 + ((seed + d * 7) % 18)).toFixed(1));
    daily.push({
      date: dt.toISOString().slice(0, 10),
      weatherCode: rainSum > 18 ? 65 : rainSum > 8 ? 63 : 2,
      tempMaxC: Number((baseTemp + 4.2).toFixed(1)),
      tempMinC: Number((baseTemp - 3.6).toFixed(1)),
      precipitationSumMm: rainSum,
      rainSumMm: rainSum,
      precipitationProbMaxPct: Math.min(95, Math.round(45 + rainSum * 2)),
      windSpeedMaxKmh: Number((16 + (d % 5) * 3).toFixed(1)),
    });
  }

  const next12 = hourly.slice(48, 60).map((h) => h.precipitationMm);
  return {
    source: 'demo',
    isSimulated: true,
    sourceNotice: `Demonstration Mode (Simulated Data): ${reason}`,
    lat,
    lon,
    elevationM: ref.baselineElevationM,
    timezone: 'Asia/Kolkata',
    fetchedAt: now.toISOString(),
    current: {
      time: now.toISOString().slice(0, 16),
      temperatureC: baseTemp,
      humidityPct: 82,
      precipitationMm: currentRain,
      rainMm: currentRain,
      weatherCode: currentRain > 5 ? 65 : 61,
      conditionLabel: currentRain > 5 ? 'Heavy rain' : 'Light rain',
      windSpeedKmh: 16.4,
      windDirectionDeg: 235,
      pressureHpa: 1009,
      cloudCoverPct: 86,
    },
    hourly,
    daily,
    historical24hRainMm: sumRain(24, 48),
    historical48hRainMm: sumRain(0, 48),
    next6hRainMm: sumRain(48, 54),
    next24hRainMm: sumRain(48, 72),
    peakHourlyIntensityMm: Number(Math.max(currentRain, ...next12).toFixed(1)),
  };
}

async function fetchFromOpenMeteo(lat: number, lon: number): Promise<UnifiedWeatherPayload> {
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    current:
      'temperature_2m,relative_humidity_2m,precipitation,rain,weather_code,wind_speed_10m,wind_direction_10m,pressure_msl,cloud_cover',
    hourly:
      'temperature_2m,relative_humidity_2m,precipitation,rain,precipitation_probability,weather_code,wind_speed_10m',
    daily:
      'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,rain_sum,precipitation_probability_max,wind_speed_10m_max',
    past_days: '2',
    forecast_days: '7',
    timezone: 'auto',
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params.toString()}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      throw new Error(`Open-Meteo returned HTTP ${response.status}`);
    }

    const raw = (await response.json()) as {
      latitude: number;
      longitude: number;
      elevation?: number;
      timezone?: string;
      current: {
        time: string;
        temperature_2m: number;
        relative_humidity_2m: number;
        precipitation: number;
        rain: number;
        weather_code: number;
        wind_speed_10m: number;
        wind_direction_10m: number;
        pressure_msl: number;
        cloud_cover: number;
      };
      hourly: {
        time: string[];
        temperature_2m: number[];
        relative_humidity_2m: number[];
        precipitation: number[];
        rain: number[];
        precipitation_probability: (number | null)[];
        weather_code: number[];
        wind_speed_10m: number[];
      };
      daily: {
        time: string[];
        weather_code: number[];
        temperature_2m_max: number[];
        temperature_2m_min: number[];
        precipitation_sum: number[];
        rain_sum: number[];
        precipitation_probability_max: (number | null)[];
        wind_speed_10m_max: number[];
      };
    };

    const hourlyTimes = raw.hourly.time || [];
    const currentPrefix = raw.current.time.slice(0, 13);
    let currentIndex = hourlyTimes.findIndex((t) => t.startsWith(currentPrefix));
    if (currentIndex < 0) currentIndex = Math.min(48, Math.max(0, hourlyTimes.length - 25));

    const startSlice = Math.max(0, currentIndex - 48);
    const endSlice = Math.min(hourlyTimes.length, currentIndex + 49);

    const hourly: UnifiedWeatherHourlyPoint[] = [];
    for (let i = startSlice; i < endSlice; i++) {
      hourly.push({
        time: hourlyTimes[i],
        temperatureC: Number(raw.hourly.temperature_2m[i] ?? 0),
        humidityPct: Number(raw.hourly.relative_humidity_2m[i] ?? 0),
        precipitationMm: Number(raw.hourly.precipitation[i] ?? 0),
        rainMm: Number(raw.hourly.rain[i] ?? 0),
        precipitationProbPct: Number(raw.hourly.precipitation_probability[i] ?? 0),
        weatherCode: Number(raw.hourly.weather_code[i] ?? 0),
        windSpeedKmh: Number(raw.hourly.wind_speed_10m[i] ?? 0),
        isPast: i < currentIndex,
      });
    }

    const sumSlice = (from: number, to: number) => {
      let total = 0;
      for (let i = Math.max(0, from); i < Math.min(hourlyTimes.length, to); i++) {
        total += Number(raw.hourly.precipitation[i] ?? 0);
      }
      return Number(total.toFixed(1));
    };

    const historical24hRainMm = sumSlice(currentIndex - 24, currentIndex);
    const historical48hRainMm = sumSlice(currentIndex - 48, currentIndex);
    const next6hRainMm = sumSlice(currentIndex, currentIndex + 6);
    const next24hRainMm = sumSlice(currentIndex, currentIndex + 24);

    let peakHourlyIntensityMm = Number(raw.current.precipitation ?? 0);
    for (let i = currentIndex; i < Math.min(hourlyTimes.length, currentIndex + 12); i++) {
      const val = Number(raw.hourly.precipitation[i] ?? 0);
      if (val > peakHourlyIntensityMm) peakHourlyIntensityMm = val;
    }

    const daily: UnifiedWeatherDailyPoint[] = (raw.daily.time || []).map((date, idx) => ({
      date,
      weatherCode: Number(raw.daily.weather_code[idx] ?? 0),
      tempMaxC: Number(raw.daily.temperature_2m_max[idx] ?? 0),
      tempMinC: Number(raw.daily.temperature_2m_min[idx] ?? 0),
      precipitationSumMm: Number(raw.daily.precipitation_sum[idx] ?? 0),
      rainSumMm: Number(raw.daily.rain_sum[idx] ?? 0),
      precipitationProbMaxPct: Number(raw.daily.precipitation_probability_max[idx] ?? 0),
      windSpeedMaxKmh: Number(raw.daily.wind_speed_10m_max[idx] ?? 0),
    }));

    const code = Number(raw.current.weather_code ?? 0);
    return {
      source: 'open-meteo',
      isSimulated: false,
      sourceNotice: 'Live weather and historical rainfall data from Open-Meteo API (no API key required).',
      lat: raw.latitude,
      lon: raw.longitude,
      elevationM: typeof raw.elevation === 'number' ? Math.round(raw.elevation) : 0,
      timezone: raw.timezone || 'UTC',
      fetchedAt: new Date().toISOString(),
      current: {
        time: raw.current.time,
        temperatureC: Number(raw.current.temperature_2m ?? 0),
        humidityPct: Number(raw.current.relative_humidity_2m ?? 0),
        precipitationMm: Number(raw.current.precipitation ?? 0),
        rainMm: Number(raw.current.rain ?? 0),
        weatherCode: code,
        conditionLabel: wmoToCondition(code),
        windSpeedKmh: Number(raw.current.wind_speed_10m ?? 0),
        windDirectionDeg: Number(raw.current.wind_direction_10m ?? 0),
        pressureHpa: Number(raw.current.pressure_msl ?? 1013),
        cloudCoverPct: Number(raw.current.cloud_cover ?? 0),
      },
      hourly,
      daily,
      historical24hRainMm,
      historical48hRainMm,
      next6hRainMm,
      next24hRainMm,
      peakHourlyIntensityMm: Number(peakHourlyIntensityMm.toFixed(1)),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches live weather directly from the free, keyless Open-Meteo API
 * (includes current weather, hourly/daily forecasts, past 48h rainfall, and elevation).
 * Falls back to clearly labelled Demonstration Mode only when DEMO_MODE=true
 * or Open-Meteo is temporarily unreachable.
 */
export async function getUnifiedWeather(lat: number, lon: number): Promise<UnifiedWeatherPayload> {
  if (ENV.DEMO_MODE) {
    return buildSimulatedWeather(lat, lon, 'DEMO_MODE is enabled on the server.');
  }

  try {
    return await fetchFromOpenMeteo(lat, lon);
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Open-Meteo weather API unreachable.';
    return buildSimulatedWeather(lat, lon, reason);
  }
}
