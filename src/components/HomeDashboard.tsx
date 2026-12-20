import React from 'react';
import {
  Activity,
  ChevronRight,
  CloudRain,
  Compass,
  Database,
  Droplets,
  Globe2,
  Mountain,
  Radio,
  RefreshCw,
  ShieldAlert,
  Thermometer,
  Waves,
  Wind,
} from 'lucide-react';
import type {
  FloodRiskAssessment,
  HillLocation,
  Language,
  SecondaryView,
  WeatherPayload,
} from '../types/flood';
import { getWeatherLabel, HILL_LOCATIONS } from '../data/locations';
import { formatRiskLevel, getTranslations } from '../lib/i18n';
import { RiskGauge } from './RiskGauge';
import { WeatherIcon } from './WeatherIcon';

interface HomeDashboardProps {
  language: Language;
  selectedLocation: HillLocation;
  onSelectLocation: (loc: HillLocation) => void;
  weather: WeatherPayload | null;
  assessment: FloodRiskAssessment | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onOpenWeather: () => void;
  onOpenSecondary: (view: SecondaryView) => void;
  onOpenMultiHazard?: (env: 'hilly' | 'coastal' | 'remote') => void;
  onOpenMap: () => void;
}

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  language,
  selectedLocation,
  onSelectLocation,
  weather,
  assessment,
  loading,
  error,
  onRefresh,
  onOpenWeather,
  onOpenSecondary,
  onOpenMultiHazard,
  onOpenMap,
}) => {
  const t = getTranslations(language);

  const weatherMeta = weather ? getWeatherLabel(weather.current.weatherCode, language) : null;
  const lastUpdatedText = weather
    ? new Date(weather.fetchedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

  const nextDays = weather ? weather.daily.slice(2, 6) : []; // today + next 3 days (since past_days=2)

  return (
    <div className="space-y-6 animate-fg-enter">
      {/* Top Location Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-medium text-teal-400">
            {t.greetingWelcome}
            <span className="mx-2 text-slate-600" aria-hidden="true">·</span>
            <span className={weather?.isSimulated ? 'text-amber-400' : 'text-slate-400'}>
              {weather?.isSimulated
                ? language === 'ta'
                  ? 'மாதிரி முறை (உருவகப்படுத்தப்பட்ட தரவு)'
                  : 'Demonstration Mode (Simulated Data)'
                : t.liveWeatherLabel}
            </span>
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-white sm:text-3xl">
            {language === 'ta' ? selectedLocation.nameTa : selectedLocation.name}
          </h1>
          <p className="text-xs text-slate-400">
            {language === 'ta' ? selectedLocation.regionTa : selectedLocation.region}
            <span className="mx-2 text-slate-600" aria-hidden="true">·</span>
            <span className="tabular-nums">
              {t.lastUpdated}: {lastUpdatedText}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="home-location-select" className="sr-only">
            {t.selectLocation}
          </label>
          <select
            id="home-location-select"
            value={selectedLocation.id}
            onChange={(e) => {
              const found = HILL_LOCATIONS.find((l) => l.id === e.target.value);
              if (found) onSelectLocation(found);
            }}
            className="min-h-[42px] max-w-[220px] truncate rounded-xl border border-slate-700/80 bg-[#0b1628] px-3 text-xs font-medium text-slate-100 focus:border-teal-500 focus:outline-none"
          >
            {HILL_LOCATIONS.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {language === 'ta' ? loc.nameTa : loc.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label={t.refreshData}
            className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded-xl border border-slate-700/80 bg-[#0b1628] text-slate-200 transition-colors hover:border-teal-500/60 hover:text-teal-300 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {weather?.isSimulated && (
        <div
          role="status"
          className="rounded-xl border border-amber-500/35 bg-amber-950/25 px-4 py-3 text-xs text-amber-200"
        >
          {weather.sourceNotice || 'Demonstration Mode: showing clearly labelled simulated weather data.'}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/35 bg-red-950/30 px-4 py-3 text-sm text-red-200"
        >
          {error}
        </div>
      )}

      {/* Main Risk Hero + Live Weather Conditions */}
      <div className="grid gap-5 lg:grid-cols-12 items-stretch">
        {/* Flood Risk Hero Card */}
        <section className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-[#0b1628] p-6 lg:col-span-7">
          <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center">
            {loading && !assessment ? (
              <div className="h-[168px] w-[168px] shrink-0 rounded-full bg-slate-800/60 animate-pulse" />
            ) : (
              <RiskGauge
                score={assessment?.score ?? 0}
                level={assessment?.level ?? 'LOW'}
                language={language}
                size={168}
              />
            )}

            <div className="flex-1 text-center sm:text-left">
              <p className="text-xs font-medium text-slate-400">
                {t.currentRiskStatus}
                <span className="mx-2 text-slate-600" aria-hidden="true">·</span>
                <span className="text-teal-400">{t.estimatedModelLabel}</span>
              </p>
              <h2 className="mt-1.5 font-display text-2xl font-bold text-white">
                {assessment
                  ? `${formatRiskLevel(assessment.level, language)} (${assessment.score} ${t.riskScoreOutOf})`
                  : '—'}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                {assessment
                  ? language === 'ta'
                    ? assessment.summaryTa
                    : assessment.summaryEn
                  : t.loadingSystem}
              </p>

              <div className="mt-5 flex flex-wrap justify-center gap-3 sm:justify-start">
                <button
                  type="button"
                  onClick={() => onOpenSecondary('risk')}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-teal-500 px-4 text-xs font-semibold text-slate-950 transition-colors hover:bg-teal-400 whitespace-nowrap"
                >
                  <Activity className="h-4 w-4" />
                  {t.viewAiAnalysis}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenSecondary('route')}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-700 bg-slate-800/60 px-4 text-xs font-semibold text-slate-100 transition-colors hover:border-teal-500/50 hover:text-white whitespace-nowrap"
                >
                  <Compass className="h-4 w-4 text-teal-400" />
                  {t.findSafeRoute}
                </button>
              </div>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-4 border-t border-slate-800 pt-5 sm:grid-cols-3">
            <div>
              <p className="text-xs text-slate-400">{t.past24hRain}</p>
              <p className="mt-1 font-mono text-lg font-semibold text-white tabular-nums">
                {weather ? `${weather.historical24hRainMm.toFixed(1)} mm` : '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-400">{t.forecastNext24h}</p>
              <p className="mt-1 font-mono text-lg font-semibold text-teal-300 tabular-nums">
                {weather ? `${weather.next24hRainMm.toFixed(1)} mm` : '—'}
              </p>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <p className="text-xs text-slate-400">{t.elevation}</p>
              <p className="mt-1 font-mono text-lg font-semibold text-white tabular-nums">
                {weather ? `${weather.elevationM} m` : `${selectedLocation.baselineElevationM} m`}
              </p>
            </div>
          </div>
        </section>

        {/* Current Conditions Summary Card */}
        <section className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-[#0b1628] p-6 lg:col-span-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-slate-400">{t.liveWeatherLabel}</p>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="font-mono text-4xl font-semibold text-white tabular-nums">
                  {weather ? `${Math.round(weather.current.temperatureC)}°C` : '—'}
                </span>
              </div>
              <p className="mt-1 text-sm font-medium text-slate-200">
                {weatherMeta ? weatherMeta.label : '—'}
              </p>
            </div>
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-500/12 text-teal-400">
              <WeatherIcon code={weather?.current.weatherCode ?? 3} className="h-6 w-6" />
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-4 border-t border-slate-800 pt-5">
            <div className="flex items-center gap-2.5">
              <CloudRain className="h-4 w-4 text-teal-400 shrink-0" />
              <div>
                <p className="text-[11px] text-slate-400">{t.currentRainfall}</p>
                <p className="font-mono text-sm font-semibold text-white tabular-nums">
                  {weather ? `${Math.max(weather.current.rainMm, weather.current.precipitationMm).toFixed(1)} mm/h` : '—'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <Droplets className="h-4 w-4 text-sky-400 shrink-0" />
              <div>
                <p className="text-[11px] text-slate-400">{t.humidity}</p>
                <p className="font-mono text-sm font-semibold text-white tabular-nums">
                  {weather ? `${Math.round(weather.current.humidityPct)}%` : '—'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <Wind className="h-4 w-4 text-slate-300 shrink-0" />
              <div>
                <p className="text-[11px] text-slate-400">{t.windSpeed}</p>
                <p className="font-mono text-sm font-semibold text-white tabular-nums">
                  {weather ? `${weather.current.windSpeedKmh.toFixed(1)} km/h` : '—'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <Thermometer className="h-4 w-4 text-amber-400 shrink-0" />
              <div>
                <p className="text-[11px] text-slate-400">{t.pressure}</p>
                <p className="font-mono text-sm font-semibold text-white tabular-nums">
                  {weather ? `${Math.round(weather.current.pressureHpa)} hPa` : '—'}
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenWeather}
            className="mt-5 flex min-h-[42px] w-full items-center justify-between rounded-xl border border-slate-700/80 bg-[#101f36] px-4 text-xs font-semibold text-slate-200 transition-colors hover:border-teal-500/50 hover:text-white"
          >
            <span>{t.viewFullWeather}</span>
            <ChevronRight className="h-4 w-4 text-teal-400" />
          </button>
        </section>
      </div>

      {/* Short Forecast Strip */}
      <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-display text-base font-semibold text-white">
            {t.weatherForecast}
          </h3>
          <button
            type="button"
            onClick={onOpenWeather}
            className="text-xs font-medium text-teal-400 hover:text-teal-300 hover:underline"
          >
            {t.dailyForecastTitle}
          </button>
        </div>

        {loading && !nextDays.length ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-20 rounded-xl bg-slate-800/50 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {nextDays.map((day) => {
              const label = new Date(day.date + 'T00:00:00').toLocaleDateString(
                language === 'ta' ? 'ta-IN' : 'en-US',
                { weekday: 'short', month: 'short', day: 'numeric' },
              );
              const meta = getWeatherLabel(day.weatherCode, language);
              return (
                <div
                  key={day.date}
                  className="flex flex-col justify-between rounded-xl border border-slate-800/80 bg-[#101f36] p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-medium text-slate-300">{label}</span>
                    <WeatherIcon code={day.weatherCode} className="h-4 w-4 text-teal-400 shrink-0" />
                  </div>
                  <div className="mt-2.5 flex items-baseline justify-between gap-2">
                    <span className="font-mono text-sm font-semibold text-white tabular-nums">
                      {Math.round(day.tempMaxC)}° / {Math.round(day.tempMinC)}°
                    </span>
                    <span className="font-mono text-xs text-sky-300 tabular-nums">
                      {day.precipitationSumMm.toFixed(1)} mm
                    </span>
                  </div>
                  <p className="mt-1 truncate text-[11px] text-slate-400">{meta.label}</p>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Quick Action Tools */}
      <section>
        <h3 className="mb-3 font-display text-base font-semibold text-white">{t.quickTools}</h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <button
            type="button"
            onClick={() => onOpenSecondary('threat')}
            className="flex items-center justify-between rounded-2xl border border-teal-500/40 bg-[#0d1f38] p-4 text-left transition-colors hover:border-teal-400"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-500/20 text-teal-300">
                <Compass className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-white">
                  {language === 'ta' ? 'இட அபாயச் சோதனை' : 'Threat Checker'}
                </p>
                <p className="text-xs text-teal-200/80">Any village or city</p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-teal-400/80" />
          </button>
          <button
            type="button"
            onClick={() => onOpenSecondary('risk')}
            className="flex items-center justify-between rounded-2xl border border-slate-800 bg-[#0b1628] p-4 text-left transition-colors hover:border-teal-500/50"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-500/15 text-teal-400">
                <Activity className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-white">{t.viewAiAnalysis}</p>
                <p className="text-xs text-slate-400">{t.estimatedModelLabel}</p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-slate-500" />
          </button>

          <button
            type="button"
            onClick={() => onOpenSecondary('route')}
            className="flex items-center justify-between rounded-2xl border border-slate-800 bg-[#0b1628] p-4 text-left transition-colors hover:border-teal-500/50"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400">
                <Mountain className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-white">{t.findSafeRoute}</p>
                <p className="text-xs text-slate-400">OSRM & Leaflet</p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-slate-500" />
          </button>

          <button
            type="button"
            onClick={() => onOpenSecondary('emergency')}
            className="flex items-center justify-between rounded-2xl border border-red-900/50 bg-[#17121e] p-4 text-left transition-colors hover:border-red-500/60"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-500/15 text-red-400">
                <ShieldAlert className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-white">{t.emergencySupport}</p>
                <p className="text-xs text-red-300/80">112 · 1070 · 1077</p>
              </div>
            </div>
            <ChevronRight className="h-4 w-4 text-red-400/70" />
          </button>
        </div>
      </section>

      {/* Multi-Hazard Environment Modules */}
      {onOpenMultiHazard && (
        <section>
          <h3 className="mb-3 font-display text-base font-semibold text-white">
            {language === 'ta' ? 'பல்வகை அபாயக் கண்காணிப்பு' : 'Multi-Hazard Environments'}
          </h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <button
              type="button"
              onClick={() => onOpenSecondary('ocean')}
              className="flex items-center gap-3 rounded-2xl border border-teal-500/40 bg-[#0d1f38] p-4 text-left transition-colors hover:border-teal-400"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-500/20 text-teal-300">
                <Globe2 className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-white">
                  {language === 'ta' ? 'உலகக் கடல்சார் நுண்ணறிவு' : 'Global Ocean Intel'}
                </p>
                <p className="text-xs text-teal-200/80">Cyclones · SST · Ocean-to-Land</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onOpenMultiHazard('hilly')}
              className="flex items-center gap-3 rounded-2xl border border-slate-800 bg-[#0b1628] p-4 text-left transition-colors hover:border-teal-500/50"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-500/15 text-teal-400">
                <Mountain className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-white">
                  {language === 'ta' ? 'மலைப் பகுதிகள்' : 'Hilly & Mountain'}
                </p>
                <p className="text-xs text-slate-400">Flash flood · Stream · Landslide</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onOpenMultiHazard('coastal')}
              className="flex items-center gap-3 rounded-2xl border border-slate-800 bg-[#0b1628] p-4 text-left transition-colors hover:border-sky-500/50"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400">
                <Waves className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-white">
                  {language === 'ta' ? 'கடற்கரைப் பகுதிகள்' : 'Coastal & Seaside'}
                </p>
                <p className="text-xs text-slate-400">Tide · Sea level · Storm surge</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onOpenMultiHazard('remote')}
              className="flex items-center gap-3 rounded-2xl border border-slate-800 bg-[#0b1628] p-4 text-left transition-colors hover:border-amber-500/50"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
                <Radio className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-white">
                  {language === 'ta' ? 'தொலைதூர / ஆஃப்லைன்' : 'Remote & Offline'}
                </p>
                <p className="text-xs text-slate-400">Free API · Siren · Sync</p>
              </div>
            </button>
          </div>
        </section>
      )}

      {/* Live External Data Sources Status Entry */}
      <button
        type="button"
        onClick={() => onOpenSecondary('sources')}
        className="flex w-full items-center justify-between gap-4 rounded-2xl border border-emerald-500/35 bg-[#0b1b2d] px-4 py-3.5 text-left transition-colors hover:border-emerald-400"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
            <Database className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-semibold text-white">
              {language === 'ta'
                ? 'தரவு மூல நிலைப் பலகை (நேரடி API)'
                : 'External Data Sources Status Dashboard'}
            </p>
            <p className="text-xs text-slate-400">
              Open-Meteo · Nominatim · NASA GPM IMERG · NOAA IBTrACS · ECMWF · Copernicus Marine
            </p>
          </div>
        </div>
        <ChevronRight className="h-4 w-4 shrink-0 text-emerald-400" />
      </button>

      {/* Transparent Software-Only Note */}
      <p className="rounded-xl border border-slate-800/80 bg-[#0b1628]/70 px-4 py-3 text-xs leading-relaxed text-slate-400">
        {t.softwareOnlyNote}{' '}
        <button
          type="button"
          onClick={onOpenMap}
          className="font-medium text-teal-400 hover:underline"
        >
          {t.mapTitle}
        </button>
      </p>
    </div>
  );
};
