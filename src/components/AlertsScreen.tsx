import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Check,
  CloudRain,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type {
  AlertRecord,
  FloodRiskAssessment,
  HillLocation,
  Language,
  WeatherPayload,
} from '../types/flood';
import { formatRiskLevel, getTranslations } from '../lib/i18n';

interface AlertsScreenProps {
  language: Language;
  location: HillLocation;
  weather: WeatherPayload | null;
  assessment: FloodRiskAssessment | null;
  alerts: AlertRecord[];
  onLogCurrentAdvisory: () => Promise<void>;
  onMarkRead: (alertId: string) => Promise<void>;
  onDeleteAlert: (alertId: string) => Promise<void>;
  onOpenEmergency: () => void;
}

type AlertFilter = 'all' | 'estimated' | 'official' | 'unread';

export const AlertsScreen: React.FC<AlertsScreenProps> = ({
  language,
  location,
  weather,
  assessment,
  alerts,
  onLogCurrentAdvisory,
  onMarkRead,
  onDeleteAlert,
  onOpenEmergency,
}) => {
  const t = getTranslations(language);
  const [filter, setFilter] = useState<AlertFilter>('all');
  const [logging, setLogging] = useState(false);
  const [pushState, setPushState] = useState<string>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });

  const handleEnablePush = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    const perm = await Notification.requestPermission();
    setPushState(perm);
    if (perm === 'granted' && assessment) {
      new Notification(`FloodGuard AI — ${location.name}`, {
        body: language === 'ta' ? assessment.summaryTa : assessment.summaryEn,
      });
    }
  };

  const handleLogAdvisory = async () => {
    setLogging(true);
    try {
      await onLogCurrentAdvisory();
    } finally {
      setLogging(false);
    }
  };

  // Official reference advisories so users clearly see the distinction vs software-estimated alerts
  const officialReferenceNotice: AlertRecord = useMemo(
    () => ({
      id: 'ref-imd-helpline',
      userId: 'reference',
      locationName: language === 'ta' ? 'அனைத்து மலை மாவட்டங்கள்' : 'All Hill Districts',
      severity: 'LOW',
      sourceType: 'OFFICIAL_REFERENCE',
      category: 'WEATHER_ALERT',
      titleEn: 'Official Warnings Verification Notice',
      titleTa: 'அதிகாரப்பூர்வ எச்சரிக்கை சரிபார்ப்பு அறிவிப்பு',
      messageEn:
        'Official red/orange/yellow rain warnings are issued solely by IMD and State/District Disaster Management Authorities (TNSDMA 1070 / District Control 1077). FloodGuard AI alerts are software estimates for awareness.',
      messageTa:
        'சிவப்பு / ஆரஞ்சு / மஞ்சள் மழை எச்சரிக்கைகள் இந்திய வானிலை ஆய்வு மையம் (IMD) மற்றும் மாநில/மாவட்ட பேரிடர் மேலாண்மை (1070 / 1077) மூலம் மட்டுமே வழங்கப்படுகின்றன.',
      riskScore: 0,
      rainfallMm: 0,
      read: true,
      createdAtIso: new Date().toISOString(),
    }),
    [language],
  );

  // Live current check item synthesized from real Open-Meteo data
  const liveAdvisoryItem: AlertRecord | null = useMemo(() => {
    if (!weather || !assessment) return null;
    const rain = Math.max(weather.current.rainMm, weather.current.precipitationMm);
    return {
      id: 'live-current',
      userId: 'live',
      locationName: language === 'ta' ? location.nameTa : location.name,
      severity: assessment.level,
      sourceType: 'ESTIMATED_MODEL',
      category: rain >= 10 ? 'HEAVY_RAIN' : assessment.level === 'HIGH' ? 'FLOOD_WARNING' : 'WEATHER_ALERT',
      titleEn: `Current ${formatRiskLevel(assessment.level, 'en')} (${assessment.score}/100) — ${location.name}`,
      titleTa: `தற்போதைய ${formatRiskLevel(assessment.level, 'ta')} (${assessment.score}/100) — ${location.nameTa}`,
      messageEn: assessment.summaryEn,
      messageTa: assessment.summaryTa,
      riskScore: assessment.score,
      rainfallMm: Number(rain.toFixed(1)),
      read: false,
      createdAtIso: weather.fetchedAt,
    };
  }, [weather, assessment, location, language]);

  const combinedAlerts = useMemo(() => {
    const base = [...alerts];
    if (liveAdvisoryItem) base.unshift(liveAdvisoryItem);
    base.push(officialReferenceNotice);

    return base.filter((a) => {
      if (filter === 'estimated') return a.sourceType === 'ESTIMATED_MODEL';
      if (filter === 'official') return a.sourceType === 'OFFICIAL_REFERENCE';
      if (filter === 'unread') return !a.read;
      return true;
    });
  }, [alerts, liveAdvisoryItem, officialReferenceNotice, filter]);

  return (
    <div className="space-y-6 animate-fg-enter">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-medium text-teal-400">{t.estimatedAlertLabel}</p>
          <h1 className="mt-0.5 font-display text-2xl font-bold text-white">{t.alertsTitle}</h1>
          <p className="text-xs text-slate-400">{t.alertsSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {pushState !== 'unsupported' && (
            <button
              type="button"
              onClick={handleEnablePush}
              disabled={pushState === 'denied' || pushState === 'granted'}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-700 bg-[#0b1628] px-3.5 text-xs font-semibold text-slate-100 hover:border-teal-500/60 disabled:opacity-70 whitespace-nowrap"
            >
              {pushState === 'granted' ? (
                <BellRing className="h-4 w-4 text-teal-400" />
              ) : (
                <Bell className="h-4 w-4 text-slate-300" />
              )}
              {pushState === 'granted'
                ? t.pushEnabled
                : pushState === 'denied'
                  ? t.pushDenied
                  : t.enablePushBtn}
            </button>
          )}
          <button
            type="button"
            onClick={handleLogAdvisory}
            disabled={logging || !weather || !assessment}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-teal-500 px-3.5 text-xs font-semibold text-slate-950 hover:bg-teal-400 disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            {t.logCurrentAdvisory}
          </button>
        </div>
      </div>

      {/* Clear Distinction Notice */}
      <div className="flex flex-col gap-3 rounded-2xl border border-amber-500/30 bg-[#1a1610] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3 text-xs leading-relaxed text-amber-100/90">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <p>{t.alertDistinctionNote}</p>
        </div>
        <button
          type="button"
          onClick={onOpenEmergency}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-950/50 px-3 text-xs font-semibold text-red-200 hover:bg-red-900/50 whitespace-nowrap shrink-0"
        >
          <ShieldAlert className="h-3.5 w-3.5 text-red-400" />
          {t.emergencySupport}
        </button>
      </div>

      {/* Filter Tabs */}
      <div className="flex gap-1 overflow-x-auto rounded-xl border border-slate-800 bg-[#0b1628] p-1">
        {(
          [
            ['all', t.filterAll],
            ['estimated', t.filterEstimated],
            ['official', t.filterOfficial],
            ['unread', t.filterUnread],
          ] as Array<[AlertFilter, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`min-h-[38px] flex-1 rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
              filter === key
                ? 'bg-slate-800 text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Alert List */}
      <div className="space-y-3">
        {combinedAlerts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-700 bg-[#0b1628]/60 p-10 text-center">
            <CloudRain className="mx-auto h-8 w-8 text-slate-500" />
            <h2 className="mt-3 font-display text-base font-semibold text-white">
              {t.noAlertsTitle}
            </h2>
            <p className="mt-1 text-xs text-slate-400">{t.noAlertsDesc}</p>
          </div>
        ) : (
          combinedAlerts.map((item) => {
            const isPersistent = item.id !== 'live-current' && item.id !== 'ref-imd-helpline';
            const severityText =
              item.severity === 'HIGH'
                ? 'text-red-400'
                : item.severity === 'MEDIUM'
                  ? 'text-amber-400'
                  : 'text-teal-400';
            const borderColor =
              item.sourceType === 'OFFICIAL_REFERENCE'
                ? 'border-sky-500/35'
                : item.severity === 'HIGH'
                  ? 'border-red-500/40'
                  : item.severity === 'MEDIUM'
                    ? 'border-amber-500/35'
                    : 'border-slate-800';

            return (
              <article
                key={item.id}
                className={`rounded-2xl border ${borderColor} bg-[#0b1628] p-5`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`font-semibold ${
                        item.sourceType === 'OFFICIAL_REFERENCE' ? 'text-sky-300' : 'text-slate-300'
                      }`}
                    >
                      {item.sourceType === 'OFFICIAL_REFERENCE'
                        ? t.officialNoticeLabel
                        : t.estimatedAlertLabel}
                    </span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span className={`font-bold ${severityText}`}>
                      {formatRiskLevel(item.severity, language)}
                    </span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span className="text-slate-400">{item.locationName}</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {new Date(item.createdAtIso).toLocaleString(
                      language === 'ta' ? 'ta-IN' : 'en-US',
                      { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' },
                    )}
                  </span>
                </div>

                <h3 className="mt-2 font-display text-base font-bold text-white">
                  {language === 'ta' ? item.titleTa : item.titleEn}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
                  {language === 'ta' ? item.messageTa : item.messageEn}
                </p>

                {item.sourceType === 'ESTIMATED_MODEL' && (
                  <p className="mt-2.5 text-xs text-slate-400 tabular-nums">
                    {t.currentRainfall}: {item.rainfallMm.toFixed(1)} mm/h
                    <span className="mx-2 text-slate-600" aria-hidden="true">·</span>
                    Score: {Math.round(item.riskScore)}/100
                  </p>
                )}

                {isPersistent && (
                  <div className="mt-4 flex items-center justify-end gap-2 border-t border-slate-800/80 pt-3">
                    {!item.read && (
                      <button
                        type="button"
                        onClick={() => onMarkRead(item.id)}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/60 px-3 text-xs font-medium text-teal-300 hover:border-teal-500/50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {t.markRead}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteAlert(item.id)}
                      aria-label="Delete alert"
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-red-950/40 hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </div>
  );
};
