import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CloudRain,
  Database,
  ExternalLink,
  Globe2,
  Loader2,
  MapPin,
  RefreshCw,
  Satellite,
  Settings2,
  Waves,
  Wind,
} from 'lucide-react';
import type { Language } from '../types/flood';
import type {
  ExternalSourceId,
  ExternalSourcesSummary,
  SourceConnectionStatus,
  SourceFetchResult,
} from '../types/dataSources';
import { fetchDataSourcesStatus, fetchSingleDataSource } from '../lib/api';

interface DataSourcesDashboardProps {
  language: Language;
  defaultLat: number;
  defaultLon: number;
  defaultQuery: string;
  onBack: () => void;
}

const PRESETS = [
  { labelEn: 'Chennai Coast', labelTa: 'சென்னை கடற்கரை', lat: 13.0827, lon: 80.2707, q: 'Chennai, Tamil Nadu' },
  { labelEn: 'Ooty / Nilgiris', labelTa: 'ஊட்டி / நீலகிரி', lat: 11.4102, lon: 76.695, q: 'Ooty, Tamil Nadu' },
  { labelEn: 'Nagapattinam', labelTa: 'நாகப்பட்டினம்', lat: 10.7672, lon: 79.8449, q: 'Nagapattinam, Tamil Nadu' },
  { labelEn: 'Kanyakumari', labelTa: 'கன்னியாகுமரி', lat: 8.0883, lon: 77.5385, q: 'Kanyakumari, Tamil Nadu' },
];

function formatTs(ts: string | null): string {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  });
}

function getSafeHref(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.toString() : '#';
  } catch {
    return '#';
  }
}

function getSourceIcon(id: ExternalSourceId) {
  switch (id) {
    case 'open-meteo':
      return <CloudRain className="h-5 w-5 text-sky-400" />;
    case 'nominatim':
      return <MapPin className="h-5 w-5 text-teal-400" />;
    case 'nasa-gpm-imerg':
      return <Satellite className="h-5 w-5 text-indigo-400" />;
    case 'noaa-ibtracs':
      return <Wind className="h-5 w-5 text-amber-400" />;
    case 'ecmwf':
      return <Globe2 className="h-5 w-5 text-emerald-400" />;
    case 'copernicus-marine':
      return <Waves className="h-5 w-5 text-cyan-400" />;
  }
}

function statusStyles(status: SourceConnectionStatus): {
  badge: string;
  icon: React.ReactNode;
} {
  switch (status) {
    case 'Connected':
      return {
        badge: 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300',
        icon: <CheckCircle2 className="h-3.5 w-3.5" />,
      };
    case 'Cached':
      return {
        badge: 'border-sky-500/50 bg-sky-500/15 text-sky-300',
        icon: <Clock className="h-3.5 w-3.5" />,
      };
    case 'Not Configured':
      return {
        badge: 'border-amber-500/50 bg-amber-500/15 text-amber-300',
        icon: <Settings2 className="h-3.5 w-3.5" />,
      };
    case 'Unavailable':
    default:
      return {
        badge: 'border-red-500/50 bg-red-500/15 text-red-300',
        icon: <AlertCircle className="h-3.5 w-3.5" />,
      };
  }
}

export const DataSourcesDashboard: React.FC<DataSourcesDashboardProps> = ({
  language,
  defaultLat,
  defaultLon,
  defaultQuery,
  onBack,
}) => {
  const [lat, setLat] = useState(defaultLat);
  const [lon, setLon] = useState(defaultLon);
  const [searchQuery, setSearchQuery] = useState(defaultQuery || 'Chennai, Tamil Nadu');
  const [summary, setSummary] = useState<ExternalSourcesSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshingId, setRefreshingId] = useState<ExternalSourceId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'ALL' | SourceConnectionStatus>('ALL');
  const [expandedId, setExpandedId] = useState<ExternalSourceId | null>('open-meteo');

  const loadAll = useCallback(
    async (opts?: { lat?: number; lon?: number; q?: string; refresh?: boolean }) => {
      const targetLat = opts?.lat ?? lat;
      const targetLon = opts?.lon ?? lon;
      const targetQ = opts?.q ?? searchQuery;
      setLoading(true);
      setError(null);
      try {
        const res = await fetchDataSourcesStatus({
          lat: targetLat,
          lon: targetLon,
          q: targetQ,
          refresh: opts?.refresh,
        });
        setSummary(res);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to fetch external data source statuses.',
        );
      } finally {
        setLoading(false);
      }
    },
    [lat, lon, searchQuery],
  );

  useEffect(() => {
    void loadAll({ lat: defaultLat, lon: defaultLon, q: defaultQuery || 'Chennai, Tamil Nadu' });
  }, []);

  const handleRefreshSingle = async (id: ExternalSourceId) => {
    setRefreshingId(id);
    try {
      const updated = await fetchSingleDataSource(id, {
        lat,
        lon,
        q: searchQuery,
        refresh: true,
      });
      setSummary((prev) => {
        if (!prev) return prev;
        const nextSources = prev.sources.map((s) => (s.id === id ? updated : s));
        return {
          ...prev,
          checkedAt: new Date().toISOString(),
          sources: nextSources,
          counts: {
            total: nextSources.length,
            connected: nextSources.filter((s) => s.status === 'Connected').length,
            cached: nextSources.filter((s) => s.status === 'Cached').length,
            unavailable: nextSources.filter((s) => s.status === 'Unavailable').length,
            notConfigured: nextSources.filter((s) => s.status === 'Not Configured').length,
          },
        };
      });
    } catch {
      // Keep current card state if refresh call fails
    } finally {
      setRefreshingId(null);
    }
  };

  const renderSourceDetail = (src: SourceFetchResult) => {
    if (!src.data) return null;

    if (src.id === 'nasa-gpm-imerg') {
      const data = src.data as {
        precipitationUnit?: string;
        dailySeries?: Array<{ date: string; precipitationMmPerDay: number | null; isFillValue: boolean }>;
        gibsWmtsAvailable?: boolean;
        rawArchiveStatus?: string;
      };
      const series = data.dailySeries ?? [];
      const maxVal = Math.max(
        1,
        ...series.map((d) => d.precipitationMmPerDay ?? 0),
      );
      return (
        <div className="mt-3 rounded-xl border border-slate-800 bg-[#071120] p-3.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-indigo-300">
              {language === 'ta'
                ? 'NASA GPM IMERG தினசரி மழைப்பொழிவு'
                : 'NASA GPM IMERG Daily Satellite Precipitation'}
            </span>
            <span className="font-mono text-[11px] text-slate-400">
              Unit: {data.precipitationUnit || 'mm/day'} · Raw HDF5: {data.rawArchiveStatus || 'Not Configured'}
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-11">
            {series.map((pt) => {
              const pct =
                pt.precipitationMmPerDay === null
                  ? 0
                  : Math.max(8, Math.round((pt.precipitationMmPerDay / maxVal) * 100));
              return (
                <div key={pt.date} className="flex flex-col items-center gap-1">
                  <div className="flex h-14 w-full items-end justify-center rounded bg-slate-900/90 p-0.5">
                    {pt.isFillValue ? (
                      <span className="text-[9px] text-slate-500">—</span>
                    ) : (
                      <div
                        className="w-full rounded-sm bg-indigo-400"
                        style={{ height: `${pct}%` }}
                        title={`${pt.date}: ${pt.precipitationMmPerDay} ${data.precipitationUnit || 'mm/day'}`}
                      />
                    )}
                  </div>
                  <span className="font-mono text-[9px] text-slate-400">
                    {pt.date.slice(5)}
                  </span>
                  <span className="font-mono text-[9px] text-slate-200">
                    {pt.isFillValue ? 'N/A' : pt.precipitationMmPerDay?.toFixed(1)}
                  </span>
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-[10px] text-slate-500">
            {language === 'ta'
              ? 'N/A என்பது செயற்கைக்கோள் தரவு இன்னும் வெளியிடப்படாத நாட்களைக் குறிக்கும் (-999 வடிகட்டப்பட்டது).'
              : 'Days marked N/A are still pending satellite publication (raw -999 fill values are filtered out, never fabricated).'}
          </p>
        </div>
      );
    }

    if (src.id === 'noaa-ibtracs') {
      const data = src.data as {
        storms?: Array<{
          sid: string;
          name: string;
          basin: string;
          latestTime: string;
          lat: number;
          lon: number;
          maxWindKmh: number | null;
          minPressureHpa: number | null;
          distToLandKm: number | null;
          pointCount: number;
        }>;
      };
      const storms = data.storms ?? [];
      return (
        <div className="mt-3 rounded-xl border border-slate-800 bg-[#071120] p-3.5">
          <p className="mb-2 text-xs font-semibold text-amber-300">
            {language === 'ta'
              ? `செயலில் உள்ள புயல்கள் (${storms.length})`
              : `Active Tropical Cyclones from NOAA IBTrACS CSV (${storms.length})`}
          </p>
          {storms.length === 0 ? (
            <p className="text-xs text-slate-400">
              {language === 'ta'
                ? 'தற்போது NOAA IBTrACS கோப்பில் செயலில் உள்ள புயல்கள் இல்லை.'
                : 'No active tropical cyclones reported in the live NOAA IBTrACS file right now.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                  <tr>
                    <th className="py-1.5 pr-3">Name</th>
                    <th className="py-1.5 pr-3">Basin</th>
                    <th className="py-1.5 pr-3">Latest UTC</th>
                    <th className="py-1.5 pr-3">Coords</th>
                    <th className="py-1.5 pr-3">Max Wind</th>
                    <th className="py-1.5 pr-3">Min Pres</th>
                    <th className="py-1.5">Dist Land</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 font-mono text-[11px] text-slate-200">
                  {storms.slice(0, 8).map((s) => (
                    <tr key={s.sid}>
                      <td className="py-1.5 pr-3 font-sans font-semibold text-white">{s.name}</td>
                      <td className="py-1.5 pr-3">{s.basin}</td>
                      <td className="py-1.5 pr-3">{s.latestTime}</td>
                      <td className="py-1.5 pr-3">
                        {s.lat.toFixed(1)}°, {s.lon.toFixed(1)}°
                      </td>
                      <td className="py-1.5 pr-3">
                        {s.maxWindKmh !== null ? `${s.maxWindKmh} km/h` : '—'}
                      </td>
                      <td className="py-1.5 pr-3">
                        {s.minPressureHpa !== null ? `${s.minPressureHpa} hPa` : '—'}
                      </td>
                      <td className="py-1.5">
                        {s.distToLandKm !== null ? `${s.distToLandKm} km` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      );
    }

    if (src.id === 'ecmwf') {
      const data = src.data as {
        model?: string;
        units?: { temperature?: string; precipitation?: string; pressure?: string; windSpeed?: string };
        hourlyPreview?: Array<{
          time: string;
          temperatureC: number | null;
          precipitationMm: number | null;
          pressureHpa: number | null;
          windSpeedKmh: number | null;
        }>;
      };
      const rows = (data.hourlyPreview ?? []).slice(0, 6);
      return (
        <div className="mt-3 rounded-xl border border-slate-800 bg-[#071120] p-3.5">
          <p className="mb-2 text-xs font-semibold text-emerald-300">
            {data.model || 'ECMWF IFS 0.25°'} — {language === 'ta' ? 'மணிநேர முன்னறிவிப்பு' : 'Hourly Forecast Preview'}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                <tr>
                  <th className="py-1.5 pr-3">Time (GMT)</th>
                  <th className="py-1.5 pr-3">Temp ({data.units?.temperature || '°C'})</th>
                  <th className="py-1.5 pr-3">Rain ({data.units?.precipitation || 'mm'})</th>
                  <th className="py-1.5 pr-3">Pressure ({data.units?.pressure || 'hPa'})</th>
                  <th className="py-1.5">Wind ({data.units?.windSpeed || 'km/h'})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 font-mono text-[11px] text-slate-200">
                {rows.map((r) => (
                  <tr key={r.time}>
                    <td className="py-1.5 pr-3">{r.time}</td>
                    <td className="py-1.5 pr-3">{r.temperatureC ?? '—'}</td>
                    <td className="py-1.5 pr-3 text-sky-300">{r.precipitationMm ?? '—'}</td>
                    <td className="py-1.5 pr-3">{r.pressureHpa ?? '—'}</td>
                    <td className="py-1.5">{r.windSpeedKmh ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      );
    }

    if (src.id === 'nominatim') {
      const data = src.data as {
        places?: Array<{ placeId: number; displayName: string; lat: number; lon: number; type: string }>;
      };
      const places = data.places ?? [];
      return (
        <div className="mt-3 rounded-xl border border-slate-800 bg-[#071120] p-3.5">
          <p className="mb-2 text-xs font-semibold text-teal-300">
            {language === 'ta' ? 'Nominatim தேடல் முடிவுகள்' : 'Live Nominatim Geocoding Results'}
          </p>
          <ul className="space-y-1.5 text-xs text-slate-200">
            {places.slice(0, 4).map((p) => (
              <li key={p.placeId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-900/70 px-2.5 py-1.5">
                <span className="line-clamp-1 flex-1">{p.displayName}</span>
                <span className="font-mono text-[11px] text-teal-300">
                  {p.lat.toFixed(4)}°, {p.lon.toFixed(4)}°
                </span>
              </li>
            ))}
          </ul>
        </div>
      );
    }

    if (src.id === 'copernicus-marine') {
      const data = src.data as {
        catalogTitle?: string | null;
        catalogDescription?: string | null;
        authenticatedSubsetStatus?: string;
        liveOceanCompanion?: { source?: string; timestamp?: string | null } | null;
      };
      return (
        <div className="mt-3 space-y-2 rounded-xl border border-slate-800 bg-[#071120] p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-cyan-300">
              {data.catalogTitle || 'Copernicus Marine STAC Catalog'}
            </span>
            <span
              className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                data.authenticatedSubsetStatus === 'Configured'
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
              }`}
            >
              Raw NetCDF Subset: {data.authenticatedSubsetStatus || 'Not Configured'}
            </span>
          </div>
          {data.catalogDescription && (
            <p className="text-[11px] leading-relaxed text-slate-400">
              {data.catalogDescription}
            </p>
          )}
          {data.liveOceanCompanion?.source && (
            <p className="text-[11px] text-slate-300">
              Ocean grid metrics via <span className="font-medium text-cyan-200">{data.liveOceanCompanion.source}</span>
              {data.liveOceanCompanion.timestamp ? ` (${data.liveOceanCompanion.timestamp}Z)` : ''}.
            </p>
          )}
        </div>
      );
    }

    if (src.id === 'open-meteo') {
      const data = src.data as {
        hourlyPreview?: Array<{ time: string; precipitationMm: number | null; temperatureC: number | null; windSpeedKmh: number | null }>;
      };
      const rows = (data.hourlyPreview ?? []).slice(0, 6);
      return (
        <div className="mt-3 rounded-xl border border-slate-800 bg-[#071120] p-3.5">
          <p className="mb-2 text-xs font-semibold text-sky-300">
            {language === 'ta' ? 'அடுத்த மணிநேர Open-Meteo முன்னறிவிப்பு' : 'Open-Meteo Hourly Preview (GMT)'}
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {rows.map((r) => (
              <div key={r.time} className="rounded-lg border border-slate-800 bg-slate-900/70 p-2 font-mono text-[11px]">
                <p className="text-slate-400">{r.time.slice(11, 16)}</p>
                <p className="mt-0.5 font-semibold text-white">{r.temperatureC ?? '—'}°C</p>
                <p className="text-sky-300">{r.precipitationMm ?? '—'} mm</p>
                <p className="text-[10px] text-slate-400">{r.windSpeedKmh ?? '—'} km/h</p>
              </div>
            ))}
          </div>
        </div>
      );
    }

    return null;
  };

  const filteredSources =
    summary?.sources.filter((s) => statusFilter === 'ALL' || s.status === statusFilter) ?? [];

  return (
    <div className="space-y-6 animate-fg-enter">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-700/80 bg-[#0b1628] text-slate-200 hover:border-teal-500/50 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <p className="text-xs font-medium text-teal-400">
              {language === 'ta'
                ? '100% இலவச பொது அறிவியல் APIகள் · கட்டண API இல்லை'
                : '100% Free Public Data APIs · Zero Paid Keys'}
            </p>
            <h1 className="font-display text-2xl font-bold text-white">
              {language === 'ta' ? 'தரவு மூல நிலைப் பலகை' : 'External Data Sources Dashboard'}
            </h1>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadAll({ refresh: true })}
          disabled={loading}
          className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-teal-500 px-4 text-xs font-bold text-slate-950 hover:bg-teal-400 disabled:opacity-60 whitespace-nowrap"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          {language === 'ta' ? 'அனைத்தையும் சரிபார்' : 'Verify & Refresh All'}
        </button>
      </div>

      {/* Location Probe Controls */}
      <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-teal-400">
            {language === 'ta' ? 'தமிழ்நாடு சோதனை இடங்கள்:' : 'Test Coordinates:'}
          </span>
          {PRESETS.map((p) => (
            <button
              key={p.labelEn}
              type="button"
              onClick={() => {
                setLat(p.lat);
                setLon(p.lon);
                setSearchQuery(p.q);
                void loadAll({ lat: p.lat, lon: p.lon, q: p.q, refresh: true });
              }}
              className="rounded-lg border border-slate-700 bg-[#101f36] px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-teal-400 hover:text-teal-200"
            >
              {language === 'ta' ? p.labelTa : p.labelEn}
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadAll({ refresh: true });
          }}
          className="mt-3 grid gap-3 sm:grid-cols-12 sm:items-end"
        >
          <div className="sm:col-span-5">
            <label htmlFor="ds-query" className="mb-1 block text-[11px] text-slate-400">
              {language === 'ta' ? 'Nominatim தேடல் சொல்' : 'Nominatim Geocode Query'}
            </label>
            <input
              id="ds-query"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-[#101f36] px-3 text-xs text-white focus:border-teal-400 focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="ds-lat" className="mb-1 block text-[11px] text-slate-400">
              Latitude
            </label>
            <input
              id="ds-lat"
              type="number"
              step="0.0001"
              value={lat}
              onChange={(e) => setLat(Number(e.target.value))}
              className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-[#101f36] px-3 font-mono text-xs text-white focus:border-teal-400 focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="ds-lon" className="mb-1 block text-[11px] text-slate-400">
              Longitude
            </label>
            <input
              id="ds-lon"
              type="number"
              step="0.0001"
              value={lon}
              onChange={(e) => setLon(Number(e.target.value))}
              className="min-h-[40px] w-full rounded-xl border border-slate-700 bg-[#101f36] px-3 font-mono text-xs text-white focus:border-teal-400 focus:outline-none"
            />
          </div>
          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={loading}
              className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-teal-500/60 bg-teal-500/15 px-3 text-xs font-semibold text-teal-200 hover:bg-teal-500/25 disabled:opacity-50"
            >
              <Database className="h-3.5 w-3.5" />
              {language === 'ta' ? 'நேரடி தரவு எடு' : 'Test Live Endpoints'}
            </button>
          </div>
        </form>
      </section>

      {error && (
        <div role="alert" className="rounded-xl border border-red-500/40 bg-red-950/30 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Status Summary KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(
          [
            {
              key: 'Connected' as const,
              label: language === 'ta' ? 'இணைக்கப்பட்டது' : 'Connected',
              value: summary?.counts.connected ?? 0,
              tone: 'border-emerald-500/35 text-emerald-300',
            },
            {
              key: 'Cached' as const,
              label: language === 'ta' ? 'தற்காலிக சேமிப்பு' : 'Cached',
              value: summary?.counts.cached ?? 0,
              tone: 'border-sky-500/35 text-sky-300',
            },
            {
              key: 'Unavailable' as const,
              label: language === 'ta' ? 'கிடைக்கவில்லை' : 'Unavailable',
              value: summary?.counts.unavailable ?? 0,
              tone: 'border-red-500/35 text-red-300',
            },
            {
              key: 'Not Configured' as const,
              label: language === 'ta' ? 'அமைக்கப்படவில்லை' : 'Not Configured',
              value: summary?.counts.notConfigured ?? 0,
              tone: 'border-amber-500/35 text-amber-300',
            },
          ]
        ).map((kpi) => {
          const active = statusFilter === kpi.key;
          return (
            <button
              key={kpi.key}
              type="button"
              onClick={() => setStatusFilter(active ? 'ALL' : kpi.key)}
              className={`rounded-2xl border bg-[#0b1628] p-4 text-left transition-colors ${
                active ? 'border-teal-400 bg-[#10243d]' : kpi.tone
              }`}
            >
              <p className="text-xs text-slate-400">{kpi.label}</p>
              <p className={`mt-1 font-mono text-2xl font-bold tabular-nums ${kpi.tone.split(' ')[1]}`}>
                {loading && !summary ? '—' : kpi.value}
              </p>
            </button>
          );
        })}
      </div>

      {/* Filter Note */}
      {statusFilter !== 'ALL' && (
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>Showing status: {statusFilter}</span>
          <button
            type="button"
            onClick={() => setStatusFilter('ALL')}
            className="font-semibold text-teal-400 hover:underline"
          >
            Show all sources
          </button>
        </div>
      )}

      {/* Source Cards */}
      {loading && !summary ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-800 bg-[#0b1628] p-10 text-sm text-slate-300">
          <Loader2 className="h-5 w-5 animate-spin text-teal-400" />
          {language === 'ta'
            ? 'வெளிப்புற பொது API இணைப்புகள் சரிபார்க்கப்படுகின்றன...'
            : 'Verifying live public endpoints (Open-Meteo, Nominatim, NASA GPM, NOAA IBTrACS, ECMWF, Copernicus Marine)...'}
        </div>
      ) : (
        <div className="space-y-4">
          {filteredSources.map((src) => {
            const st = statusStyles(src.status);
            const isExpanded = expandedId === src.id;
            return (
              <article
                key={src.id}
                className="rounded-2xl border border-slate-800 bg-[#0b1628] p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 border border-slate-800">
                      {getSourceIcon(src.id)}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-display text-base font-bold text-white sm:text-lg">
                          {src.name}
                        </h2>
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${st.badge}`}
                        >
                          {st.icon}
                          {src.status}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {src.category}
                        {' · '}
                        Cache TTL: {Math.round(src.cacheTtlSeconds / 60)} min
                        {typeof src.latencyMs === 'number' && ` · ${src.latencyMs} ms`}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleRefreshSingle(src.id)}
                      disabled={refreshingId === src.id}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#101f36] px-2.5 text-[11px] font-semibold text-slate-200 hover:border-teal-500/60 disabled:opacity-50"
                    >
                      {refreshingId === src.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      {language === 'ta' ? 'புதுப்பி' : 'Refresh'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : src.id)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-700 bg-[#101f36] px-2.5 text-[11px] font-semibold text-slate-200 hover:border-slate-500"
                    >
                      {isExpanded ? (
                        <>
                          Hide <ChevronUp className="h-3.5 w-3.5" />
                        </>
                      ) : (
                        <>
                          Details <ChevronDown className="h-3.5 w-3.5" />
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Live Parsed Metrics with Units & Timestamps */}
                {src.metrics.length > 0 && (
                  <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                    {src.metrics.map((m) => (
                      <div
                        key={m.label}
                        className="rounded-xl border border-slate-800/80 bg-[#101f36] px-3 py-2"
                      >
                        <p className="truncate text-[10px] text-slate-400">{m.label}</p>
                        <p className="mt-0.5 font-mono text-sm font-semibold text-white tabular-nums">
                          {m.value === null || m.value === undefined ? 'N/A' : String(m.value)}{' '}
                          <span className="text-[10px] font-normal text-slate-400">{m.unit}</span>
                        </p>
                        {m.note && <p className="text-[9px] text-slate-500">{m.note}</p>}
                      </div>
                    ))}
                  </div>
                )}

                {/* Honest Error / Unavailable / Optional Credential Notices */}
                {src.error && (
                  <p className="mt-3 rounded-lg border border-red-500/35 bg-red-950/25 px-3 py-2 text-xs text-red-200">
                    Error: {src.error}
                  </p>
                )}
                {src.unavailableReason && (
                  <p className="mt-2 rounded-lg border border-amber-500/35 bg-amber-950/20 px-3 py-2 text-xs text-amber-200">
                    {src.unavailableReason}
                  </p>
                )}
                {src.optionalCredentialsNote && (
                  <p className="mt-2 text-[11px] text-slate-300">
                    {src.optionalCredentialsNote}
                  </p>
                )}

                {/* Expanded Source Details, Timestamps & Attribution */}
                {isExpanded && (
                  <div className="mt-3 space-y-3 border-t border-slate-800 pt-3">
                    {renderSourceDetail(src)}
                    <div className="grid gap-2 text-[11px] text-slate-400 sm:grid-cols-2">
                      <p>
                        <span className="font-semibold text-slate-300">Data Timestamp:</span>{' '}
                        {formatTs(src.dataTimestamp)}
                      </p>
                      <p>
                        <span className="font-semibold text-slate-300">Fetched / Cached:</span>{' '}
                        {formatTs(src.cachedAt ?? src.fetchedAt)}
                      </p>
                      <p>
                        <span className="font-semibold text-slate-300">Attribution:</span>{' '}
                        {src.attribution}
                      </p>
                      <p>
                        <span className="font-semibold text-slate-300">Licence:</span> {src.licence}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="truncate font-mono text-slate-500">
                        Endpoint: {src.endpointUrl.split('?')[0]}
                      </span>
                      <a
                        href={getSafeHref(src.documentationUrl)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-teal-400 hover:underline"
                      >
                        Official Docs <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Footer Honesty Notice */}
      <p className="rounded-xl border border-slate-800 bg-[#0b1628]/70 px-4 py-3 text-xs leading-relaxed text-slate-400">
        {language === 'ta'
          ? 'எந்தவொரு வெளிப்புற API தோல்வியுற்றாலும் FloodGuard AI போலித் தரவை உருவாக்காது. செல்லுபடியாகும் தற்காலிக சேமிப்பு இருந்தால் "Cached" என்றும், இல்லையெனில் "Unavailable" என்றும் தெளிவாகக் காண்பிக்கப்படும்.'
          : 'When any external API fails, FloodGuard AI never substitutes fabricated readings. Valid previously fetched responses are marked Cached with their original timestamp; otherwise the source is marked Unavailable.'}
        {summary?.checkedAt && (
          <span className="ml-2 font-mono text-slate-500">
            Last checked: {formatTs(summary.checkedAt)}
          </span>
        )}
      </p>
    </div>
  );
};
