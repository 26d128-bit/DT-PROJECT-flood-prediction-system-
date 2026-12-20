import React from 'react';
import { CloudOff, RefreshCw } from 'lucide-react';
import type { Language } from '../types/flood';

interface OfflineBannerProps {
  isOnline: boolean;
  pendingSyncCount: number;
  syncing: boolean;
  language: Language;
  onSyncNow: () => void;
}

export const OfflineBanner: React.FC<OfflineBannerProps> = ({
  isOnline,
  pendingSyncCount,
  syncing,
  language,
  onSyncNow,
}) => {
  if (isOnline && pendingSyncCount === 0) return null;

  return (
    <div
      role="status"
      className={`border-b px-4 py-2 text-xs ${
        !isOnline
          ? 'border-amber-500/40 bg-amber-950/60 text-amber-100'
          : 'border-teal-500/35 bg-teal-950/45 text-teal-100'
      }`}
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {!isOnline ? (
            <CloudOff className="h-3.5 w-3.5 shrink-0 text-amber-300" />
          ) : (
            <RefreshCw className={`h-3.5 w-3.5 shrink-0 text-teal-300 ${syncing ? 'animate-spin' : ''}`} />
          )}
          <span>
            {!isOnline
              ? language === 'ta'
                ? 'ஆஃப்லைன் நிலை — சேமிக்கப்பட்ட வரைபடம், உணரிகள் மற்றும் எச்சரிக்கைகள் பயன்படுத்தப்படுகின்றன.'
                : 'Offline Mode — Showing cached map tiles, local ESP32/LoRa readings, and alert history. Cloud forecasts are unavailable.'
              : language === 'ta'
                ? `${pendingSyncCount} ஆஃப்லைன் பதிவுகள் மேக ஒத்திசைவுக்குத் தயாராக உள்ளன.`
                : `${pendingSyncCount} offline sensor reading(s) ready to sync to the cloud.`}
          </span>
        </div>
        {isOnline && pendingSyncCount > 0 && (
          <button
            type="button"
            onClick={onSyncNow}
            disabled={syncing}
            className="rounded-lg bg-teal-500 px-3 py-1 text-[11px] font-semibold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
          >
            {syncing ? 'Syncing...' : language === 'ta' ? 'இப்போது ஒத்திசை' : 'Sync Now'}
          </button>
        )}
      </div>
    </div>
  );
};
