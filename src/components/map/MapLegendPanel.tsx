import React from 'react';
import {
  CloudRain,
  Compass,
  Droplets,
  LocateFixed,
  MapPin,
  ShieldCheck,
  Thermometer,
  Wind,
} from 'lucide-react';
import type { Language, WeatherPayload } from '../../types/flood';
import { getWeatherLabel } from '../../data/locations';
import { getTranslations } from '../../lib/i18n';
import { FOUR_TIER_COLORS } from './mapHelpers';

interface MapLegendPanelProps {
  language: Language;
}

export const MapLegendPanel: React.FC<MapLegendPanelProps> = ({ language }) => {
  const items = [
    {
      color: '#2563eb',
      label: language === 'ta' ? 'உங்கள் நேரடி இடம் (நீலம்)' : 'Your live location (Blue)',
    },
    {
      color: FOUR_TIER_COLORS.LOW,
      label: language === 'ta' ? 'குறைந்த அபாயம் (பச்சை)' : 'Low risk (Green)',
    },
    {
      color: FOUR_TIER_COLORS.MODERATE,
      label: language === 'ta' ? 'மிதமான அபாயம் (மஞ்சள்)' : 'Moderate risk (Yellow)',
    },
    {
      color: FOUR_TIER_COLORS.HIGH,
      label: language === 'ta' ? 'அதிக அபாயம் (ஆரஞ்சு)' : 'High risk (Orange)',
    },
    {
      color: FOUR_TIER_COLORS.VERY_HIGH,
      label: language === 'ta' ? 'மிக அதிக அபாயம் (சிவப்பு)' : 'Very high risk (Red)',
    },
    {
      color: '#14b8a6',
      label: language === 'ta' ? 'தேர்ந்தெடுக்கப்பட்ட சேருமிடம்' : 'Selected destination',
    },
  ];

  return (
    <div className="rounded-2xl border border-slate-800 bg-[#0b1628] p-4">
      <h3 className="font-display text-sm font-semibold text-white">
        {language === 'ta' ? 'வரைபடக் குறியீடுகள் (Legend)' : 'Map Legend'}
      </h3>
      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
        {items.map((it) => (
          <div key={it.label} className="flex items-center gap-2.5 text-xs text-slate-300">
            <span
              className="h-3 w-3 shrink-0 rounded-full border border-white/80"
              style={{ backgroundColor: it.color }}
            />
            <span>{it.label}</span>
          </div>
        ))}
        <div className="flex items-center gap-2.5 text-xs text-slate-300">
          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded border border-emerald-100 bg-emerald-600 text-white">
            <ShieldCheck className="h-2.5 w-2.5" />
          </span>
          <span>
            {language === 'ta' ? 'அவசர நிவாரண முகாம் (குறிப்பு)' : 'Emergency relief shelter (Reference)'}
          </span>
        </div>
        <div className="flex items-center gap-2.5 text-xs text-slate-300">
          <span className="h-1 w-4 shrink-0 rounded-full bg-emerald-400" />
          <span>
            {language === 'ta' ? 'பாதுகாப்பான பரிந்துரைக்கப்பட்ட வழி' : 'Recommended safest route'}
          </span>
        </div>
        <div className="flex items-center gap-2.5 text-xs text-slate-300">
          <span className="w-4 shrink-0 border-t-2 border-dashed border-amber-400" />
          <span>
            {language === 'ta' ? 'மாற்று வழி' : 'Alternate route option'}
          </span>
        </div>
      </div>
      <p className="mt-3 border-t border-slate-800 pt-2.5 text-[11px] leading-relaxed text-slate-400">
        {language === 'ta'
          ? 'குறியீடுகள் Open-Meteo வானிலை மற்றும் குறிப்பு மலைப்பகுதி தரவுகளை அடிப்படையாகக் கொண்ட மதிப்பீடுகள். அதிகாரப்பூர்வ நேரடி வெள்ள உணரித் தரவு அல்ல.'
          : 'Estimated from Open-Meteo rainfall forecasts and reference hill corridors — not live physical flood sensors or official inundation maps.'}
      </p>
    </div>
  );
};

interface CurrentLocationDetailsProps {
  language: Language;
  label: string;
  lat: number;
  lon: number;
  accuracyM?: number | null;
  isLiveGps: boolean;
  weather: WeatherPayload | null;
  loading?: boolean;
  onCenterLive?: () => void;
  onUseAsActive?: () => void;
  onRouteHere?: () => void;
  onRouteToShelter?: () => void;
}

export const CurrentLocationDetails: React.FC<CurrentLocationDetailsProps> = ({
  language,
  label,
  lat,
  lon,
  accuracyM,
  isLiveGps,
  weather,
  loading,
  onCenterLive,
  onUseAsActive,
  onRouteHere,
  onRouteToShelter,
}) => {
  const t = getTranslations(language);

  return (
    <div className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-medium text-teal-400">
            {isLiveGps
              ? language === 'ta'
                ? 'தற்போதைய GPS இடம்'
                : 'Current Location Details (Live GPS)'
              : language === 'ta'
                ? 'தேர்ந்தெடுக்கப்பட்ட இட விவரம்'
                : 'Current Location Details'}
          </p>
          <h2 className="mt-1 font-display text-lg font-bold text-white">{label}</h2>
        </div>
        <MapPin className="h-5 w-5 shrink-0 text-teal-400" />
      </div>

      <div className="mt-3 rounded-xl border border-slate-800/80 bg-[#101f36] px-3 py-2 font-mono text-xs text-slate-200 tabular-nums">
        <span>Lat: {lat.toFixed(5)}°</span>
        <span className="mx-2 text-slate-600" aria-hidden="true">·</span>
        <span>Lon: {lon.toFixed(5)}°</span>
        {typeof accuracyM === 'number' && (
          <span className="mt-1 block text-[11px] text-sky-300">
            Accuracy: ±{Math.round(accuracyM)} m
          </span>
        )}
      </div>

      {loading ? (
        <p className="mt-4 text-xs text-slate-400">Loading Open-Meteo weather...</p>
      ) : weather ? (
        <>
          <p className="mt-3 text-xs text-slate-400">
            {getWeatherLabel(weather.current.weatherCode, language).label}
            {weather.isSimulated ? ' · Simulated Demo' : ' · Open-Meteo Live'}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-3 border-t border-slate-800 pt-3 text-xs">
            <div className="flex items-center gap-2">
              <Thermometer className="h-4 w-4 text-amber-400 shrink-0" />
              <div>
                <span className="block text-slate-400">{t.temperature}</span>
                <span className="font-mono text-sm font-semibold text-white tabular-nums">
                  {weather.current.temperatureC.toFixed(1)}°C
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <CloudRain className="h-4 w-4 text-sky-400 shrink-0" />
              <div>
                <span className="block text-slate-400">{t.currentRainfall}</span>
                <span className="font-mono text-sm font-semibold text-white tabular-nums">
                  {Math.max(weather.current.rainMm, weather.current.precipitationMm).toFixed(1)} mm/h
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Droplets className="h-4 w-4 text-teal-400 shrink-0" />
              <div>
                <span className="block text-slate-400">{t.humidity}</span>
                <span className="font-mono text-sm font-semibold text-white tabular-nums">
                  {Math.round(weather.current.humidityPct)}%
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Wind className="h-4 w-4 text-slate-300 shrink-0" />
              <div>
                <span className="block text-slate-400">{t.windSpeed}</span>
                <span className="font-mono text-sm font-semibold text-white tabular-nums">
                  {weather.current.windSpeedKmh.toFixed(1)} km/h
                </span>
              </div>
            </div>
          </div>
          <p className="mt-3 text-[11px] text-slate-400 tabular-nums">
            {t.elevation}: <span className="font-mono text-slate-200">{weather.elevationM} m</span>
          </p>
        </>
      ) : null}

      <div className="mt-4 flex flex-col gap-2">
        {onCenterLive && (
          <button
            type="button"
            onClick={onCenterLive}
            className="inline-flex min-h-[38px] w-full items-center justify-center gap-2 rounded-xl border border-blue-500/45 bg-blue-950/35 px-3 text-xs font-semibold text-blue-200 hover:bg-blue-900/40"
          >
            <LocateFixed className="h-3.5 w-3.5" />
            {language === 'ta' ? 'என் இடத்திற்குத் திரும்புக' : 'Return to my location'}
          </button>
        )}
        {onUseAsActive && (
          <button
            type="button"
            onClick={onUseAsActive}
            className="min-h-[38px] w-full rounded-xl bg-teal-500 px-3 text-xs font-semibold text-slate-950 hover:bg-teal-400"
          >
            {t.useThisLocation}
          </button>
        )}
        {onRouteToShelter && (
          <button
            type="button"
            onClick={onRouteToShelter}
            className="inline-flex min-h-[38px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-3 text-xs font-bold text-slate-950 hover:bg-emerald-400"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {language === 'ta'
              ? 'முகாமிற்கு பாதுகாப்பான வழி'
              : 'Safest Route to Shelter'}
          </button>
        )}
        {onRouteHere && (
          <button
            type="button"
            onClick={onRouteHere}
            className="inline-flex min-h-[38px] w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-[#101f36] px-3 text-xs font-semibold text-slate-100 hover:border-teal-500/60"
          >
            <Compass className="h-3.5 w-3.5 text-teal-400" />
            {t.findSafeRoute}
          </button>
        )}
      </div>
    </div>
  );
};
