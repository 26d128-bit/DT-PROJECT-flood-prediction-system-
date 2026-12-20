import React, { useMemo } from 'react';
import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js';
import { Bar, Line } from 'react-chartjs-2';
import { CloudRain, Droplets, Gauge, RefreshCw, Thermometer, Wind } from 'lucide-react';
import type { HillLocation, Language, WeatherPayload } from '../types/flood';
import { getWeatherLabel } from '../data/locations';
import { getTranslations } from '../lib/i18n';
import { WeatherIcon } from './WeatherIcon';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  Tooltip,
  Legend,
  Filler,
);

interface WeatherScreenProps {
  language: Language;
  location: HillLocation;
  weather: WeatherPayload | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
}

export const WeatherScreen: React.FC<WeatherScreenProps> = ({
  language,
  location,
  weather,
  loading,
  error,
  onRefresh,
}) => {
  const t = getTranslations(language);

  const rainfallChartData = useMemo(() => {
    if (!weather) return null;
    // Show past 24h + next 24h sampled every 2 hours for readable mobile/desktop chart
    const past = weather.hourly.filter((h) => h.isPast).slice(-24);
    const future = weather.hourly.filter((h) => !h.isPast).slice(0, 24);
    const combined = [...past, ...future].filter((_, idx) => idx % 2 === 0);

    return {
      labels: combined.map((p) => {
        const dt = new Date(p.time);
        return Number.isNaN(dt.getTime())
          ? p.time.slice(11, 16)
          : dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
      }),
      datasets: [
        {
          label: language === 'ta' ? 'மழை (மி.மீ)' : 'Rainfall (mm)',
          data: combined.map((p) => Number(Math.max(p.rainMm, p.precipitationMm).toFixed(2))),
          backgroundColor: combined.map((p) =>
            p.isPast ? 'rgba(56, 189, 248, 0.55)' : 'rgba(20, 184, 166, 0.78)',
          ),
          borderRadius: 6,
        },
      ],
    };
  }, [weather, language]);

  const tempChartData = useMemo(() => {
    if (!weather) return null;
    const future = weather.hourly.filter((h) => !h.isPast).slice(0, 24).filter((_, i) => i % 2 === 0);
    return {
      labels: future.map((p) => p.time.slice(11, 16)),
      datasets: [
        {
          label: `${t.temperature} (°C)`,
          data: future.map((p) => p.temperatureC),
          borderColor: '#f59e0b',
          backgroundColor: 'rgba(245, 158, 11, 0.14)',
          tension: 0.35,
          fill: true,
          yAxisID: 'yTemp',
        },
        {
          label: `${t.humidity} (%)`,
          data: future.map((p) => p.humidityPct),
          borderColor: '#38bdf8',
          backgroundColor: 'transparent',
          tension: 0.35,
          borderDash: [4, 4],
          yAxisID: 'yHum',
        },
      ],
    };
  }, [weather, t.temperature, t.humidity]);

  const upcomingHours = weather ? weather.hourly.filter((h) => !h.isPast).slice(0, 18) : [];

  return (
    <div className="space-y-6 animate-fg-enter">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-teal-400">{t.liveWeatherLabel}</p>
          <h1 className="mt-1 font-display text-2xl font-bold text-white sm:text-3xl">
            {t.liveWeatherTitle}
          </h1>
          <p className="text-xs text-slate-400">
            {language === 'ta' ? location.nameTa : location.name}
            <span className="mx-2 text-slate-600" aria-hidden="true">·</span>
            <span className="tabular-nums">
              {weather ? `${weather.elevationM} m` : `${location.baselineElevationM} m`}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-700 bg-[#0b1628] px-3.5 text-xs font-semibold text-slate-100 hover:border-teal-500/60 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">{t.refreshData}</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-red-500/35 bg-red-950/30 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}

      {/* Key Metric Row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {
            label: t.currentRainfall,
            value: weather ? `${Math.max(weather.current.rainMm, weather.current.precipitationMm).toFixed(1)} mm/h` : '—',
            icon: <CloudRain className="h-4 w-4 text-teal-400" />,
            sub: weather ? `${t.past24hRain}: ${weather.historical24hRainMm.toFixed(1)} mm` : '',
          },
          {
            label: t.temperature,
            value: weather ? `${weather.current.temperatureC.toFixed(1)} °C` : '—',
            icon: <Thermometer className="h-4 w-4 text-amber-400" />,
            sub: weather ? getWeatherLabel(weather.current.weatherCode, language).label : '',
          },
          {
            label: t.humidity,
            value: weather ? `${Math.round(weather.current.humidityPct)}%` : '—',
            icon: <Droplets className="h-4 w-4 text-sky-400" />,
            sub: weather ? `Cloud ${Math.round(weather.current.cloudCoverPct)}%` : '',
          },
          {
            label: t.windSpeed,
            value: weather ? `${weather.current.windSpeedKmh.toFixed(1)} km/h` : '—',
            icon: <Wind className="h-4 w-4 text-slate-300" />,
            sub: weather ? `${Math.round(weather.current.pressureHpa)} hPa` : '',
          },
        ].map((card) => (
          <div key={card.label} className="rounded-2xl border border-slate-800 bg-[#0b1628] p-4">
            <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
              <span className="truncate">{card.label}</span>
              {card.icon}
            </div>
            <p className="mt-2 font-mono text-xl font-semibold text-white tabular-nums sm:text-2xl">
              {card.value}
            </p>
            <p className="mt-1 truncate text-[11px] text-slate-400">{card.sub}</p>
          </div>
        ))}
      </div>

      {/* Rainfall Trend Chart (Past 24h + Next 24h) */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-white">
              {t.rainfallTrendTitle}
            </h2>
            <div className="flex items-center gap-3 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-sky-400/70" />
                {t.pastLabel}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-teal-400/85" />
                {t.forecastLabel}
              </span>
            </div>
          </div>
          <div className="h-64 w-full">
            {rainfallChartData ? (
              <Bar
                data={rainfallChartData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: { legend: { display: false } },
                  scales: {
                    x: { ticks: { color: '#94a3b8', font: { size: 10 } }, grid: { display: false } },
                    y: {
                      beginAtZero: true,
                      ticks: { color: '#94a3b8', font: { size: 10 } },
                      grid: { color: 'rgba(148,163,184,0.12)' },
                    },
                  },
                }}
              />
            ) : (
              <div className="h-full w-full rounded-xl bg-slate-800/40 animate-pulse" />
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5">
          <div className="mb-4 flex items-center gap-2">
            <Gauge className="h-4 w-4 text-amber-400" />
            <h2 className="font-display text-base font-semibold text-white">
              {t.temperature} & {t.humidity} (24h)
            </h2>
          </div>
          <div className="h-64 w-full">
            {tempChartData ? (
              <Line
                data={tempChartData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  interaction: { mode: 'index', intersect: false },
                  plugins: {
                    legend: { labels: { color: '#cbd5e1', boxWidth: 12, font: { size: 11 } } },
                  },
                  scales: {
                    x: { ticks: { color: '#94a3b8', font: { size: 10 } }, grid: { display: false } },
                    yTemp: {
                      position: 'left',
                      ticks: { color: '#fbbf24', font: { size: 10 } },
                      grid: { color: 'rgba(148,163,184,0.12)' },
                    },
                    yHum: {
                      position: 'right',
                      min: 0,
                      max: 100,
                      ticks: { color: '#38bdf8', font: { size: 10 } },
                      grid: { display: false },
                    },
                  },
                }}
              />
            ) : (
              <div className="h-full w-full rounded-xl bg-slate-800/40 animate-pulse" />
            )}
          </div>
        </section>
      </div>

      {/* Hourly Forecast Horizontal Strip */}
      <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5">
        <h2 className="mb-4 font-display text-base font-semibold text-white">
          {t.hourlyForecastTitle}
        </h2>
        <div className="flex gap-3 overflow-x-auto pb-2">
          {upcomingHours.map((hr) => (
            <div
              key={hr.time}
              className="flex min-w-[92px] flex-col items-center rounded-xl border border-slate-800/90 bg-[#101f36] px-3 py-3 text-center shrink-0"
            >
              <span className="font-mono text-xs text-slate-400 tabular-nums">
                {hr.time.slice(11, 16)}
              </span>
              <WeatherIcon code={hr.weatherCode} className="my-2 h-5 w-5 text-teal-400" />
              <span className="font-mono text-sm font-semibold text-white tabular-nums">
                {Math.round(hr.temperatureC)}°C
              </span>
              <span className="mt-1 font-mono text-[11px] text-sky-300 tabular-nums">
                {hr.precipitationMm.toFixed(1)} mm
              </span>
              <span className="text-[10px] text-slate-400 tabular-nums">
                {Math.round(hr.precipitationProbPct)}%
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* 7-Day Daily Forecast Table */}
      <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5">
        <h2 className="mb-4 font-display text-base font-semibold text-white">
          {t.dailyForecastTitle}
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[540px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-xs font-medium text-slate-400">
                <th className="py-2.5 pr-4">Date</th>
                <th className="py-2.5 pr-4">Condition</th>
                <th className="py-2.5 pr-4 text-right">{t.currentRainfall}</th>
                <th className="py-2.5 pr-4 text-right">{t.rainProb}</th>
                <th className="py-2.5 pr-4 text-right">{t.windSpeed}</th>
                <th className="py-2.5 text-right">{t.temperature}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {weather?.daily.slice(2).map((day) => {
                const label = new Date(day.date + 'T00:00:00').toLocaleDateString(
                  language === 'ta' ? 'ta-IN' : 'en-US',
                  { weekday: 'short', month: 'short', day: 'numeric' },
                );
                const meta = getWeatherLabel(day.weatherCode, language);
                return (
                  <tr key={day.date} className="hover:bg-slate-800/35">
                    <td className="py-3 pr-4 font-medium text-slate-200 whitespace-nowrap">{label}</td>
                    <td className="py-3 pr-4">
                      <span className="inline-flex items-center gap-2 text-slate-300">
                        <WeatherIcon code={day.weatherCode} className="h-4 w-4 text-teal-400 shrink-0" />
                        <span>{meta.label}</span>
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-right font-mono text-sky-300 tabular-nums">
                      {day.precipitationSumMm.toFixed(1)} mm
                    </td>
                    <td className="py-3 pr-4 text-right font-mono text-slate-300 tabular-nums">
                      {Math.round(day.precipitationProbMaxPct)}%
                    </td>
                    <td className="py-3 pr-4 text-right font-mono text-slate-300 tabular-nums">
                      {day.windSpeedMaxKmh.toFixed(0)} km/h
                    </td>
                    <td className="py-3 text-right font-mono text-white tabular-nums">
                      {Math.round(day.tempMaxC)}° / <span className="text-slate-400">{Math.round(day.tempMinC)}°</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
