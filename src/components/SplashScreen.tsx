import React from 'react';
import type { Language } from '../types/flood';
import { getTranslations } from '../lib/i18n';

const EMBLEM_URL = '/src/assets/images/floodguard_emblem_mark_1797783273435.jpg';

interface SplashScreenProps {
  language: Language;
  statusText?: string;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ language, statusText }) => {
  const t = getTranslations(language);

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#060e1a] px-6 text-center">
      <div className="relative mb-7 flex h-24 w-24 items-center justify-center overflow-hidden rounded-3xl border border-teal-500/25 bg-[#0b1628] shadow-2xl shadow-teal-950/50">
        <img
          src={EMBLEM_URL}
          alt="FloodGuard AI logo"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.display = 'none';
          }}
        />
      </div>

      <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
        {t.appName}
      </h1>
      <p className="mt-2 text-base font-medium tracking-wide text-teal-400">
        {t.tagline}
      </p>
      <p className="mt-3 max-w-sm text-sm leading-relaxed text-slate-400">
        {t.subtitle}
      </p>

      <div className="mt-10 w-52">
        <div className="h-1 w-full overflow-hidden rounded-full bg-slate-800/90">
          <div className="h-full w-full origin-left rounded-full bg-gradient-to-r from-teal-500 via-teal-300 to-teal-500 animate-fg-progress" />
        </div>
        <p className="mt-3 text-xs text-slate-400">{statusText || t.loadingSystem}</p>
      </div>
    </div>
  );
};
