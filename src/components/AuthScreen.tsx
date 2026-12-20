import React, { useState } from 'react';
import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { AlertCircle, Loader2 } from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { DEFAULT_LOCATION } from '../data/locations';
import { getTranslations } from '../lib/i18n';
import type { Language } from '../types/flood';

const HERO_IMG_URL = '/src/assets/images/floodguard_hero_hills_1797783272775.jpg';
const EMBLEM_URL = '/src/assets/images/floodguard_emblem_mark_1797783273435.jpg';

interface AuthScreenProps {
  language: Language;
  onLanguageChange: (lang: Language) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ language, onLanguageChange }) => {
  const t = getTranslations(language);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await signInWithPopup(auth, provider);
      const user = cred.user;

      const profilePath = `users/${user.uid}`;
      const profileRef = doc(db, 'users', user.uid);
      try {
        const snap = await getDoc(profileRef);
        if (!snap.exists()) {
          const displayName = (user.displayName || user.email?.split('@')[0] || 'FloodGuard User').slice(0, 80);
          const email = (user.email || 'user@example.com').slice(0, 120);
          await setDoc(profileRef, {
            uid: user.uid,
            displayName,
            email,
            language,
            preferredLocationId: DEFAULT_LOCATION.id,
            preferredLocationName: DEFAULT_LOCATION.name,
            preferredLat: DEFAULT_LOCATION.lat,
            preferredLon: DEFAULT_LOCATION.lon,
            notificationsEnabled: true,
            heavyRainThresholdMm: 15,
            riskAlertThreshold: 60,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.WRITE, profilePath);
      }
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setErrorMsg(
          language === 'ta'
            ? 'உள்நுழைவு சாளரம் மூடப்பட்டது. மீண்டும் முயற்சிக்கவும்.'
            : 'Sign-in window was closed before completing. Please try again.',
        );
      } else if (code === 'auth/popup-blocked') {
        setErrorMsg(
          language === 'ta'
            ? 'உலாவி பாப்-அப் தடுக்கப்பட்டுள்ளது. பாப்-அப்பை அனுமதித்து மீண்டும் முயற்சிக்கவும்.'
            : 'Pop-up was blocked by your browser. Please allow pop-ups for this site and try again.',
        );
      } else {
        setErrorMsg(
          language === 'ta'
            ? 'உள்நுழைவு தோல்வியடைந்தது. மீண்டும் முயற்சிக்கவும்.'
            : err instanceof Error
              ? err.message
              : 'Sign-in failed. Please try again.',
        );
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#060e1a] lg:grid lg:grid-cols-12">
      {/* Atmospheric Hilly Region Visual Panel */}
      <div className="relative flex flex-col justify-between overflow-hidden bg-[#0b1628] px-6 py-8 lg:col-span-6 lg:px-12 lg:py-12">
        <img
          src={HERO_IMG_URL}
          alt="Misty Western Ghats mountain valley during monsoon rain"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#060e1a] via-[#060e1a]/65 to-[#060e1a]/40" />

        <div className="relative z-10 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src={EMBLEM_URL}
              alt="FloodGuard AI mark"
              referrerPolicy="no-referrer"
              className="h-10 w-10 rounded-xl border border-white/15 object-cover"
            />
            <span className="font-display text-lg font-bold tracking-tight text-white">
              {t.appName}
            </span>
          </div>

          <div
            className="flex items-center gap-1 rounded-lg border border-white/15 bg-[#060e1a]/70 p-1 backdrop-blur-md"
            role="group"
            aria-label="Language selector"
          >
            <button
              type="button"
              onClick={() => onLanguageChange('en')}
              className={`min-h-[34px] rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                language === 'en'
                  ? 'bg-teal-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => onLanguageChange('ta')}
              className={`min-h-[34px] rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                language === 'ta'
                  ? 'bg-teal-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              தமிழ்
            </button>
          </div>
        </div>

        <div className="relative z-10 mt-10 lg:mt-0">
          <p className="text-sm font-medium text-teal-300">{t.tagline}</p>
          <h1 className="mt-2 max-w-lg font-display text-3xl font-bold leading-tight text-white sm:text-4xl lg:text-5xl">
            {t.subtitle}
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-300">
            {t.softwareOnlyNote}
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-300">
            <span>Open-Meteo Weather</span>
            <span aria-hidden="true">·</span>
            <span>OpenStreetMap & Leaflet</span>
            <span aria-hidden="true">·</span>
            <span>English & தமிழ்</span>
          </div>
        </div>
      </div>

      {/* Unified Single Sign-In Panel */}
      <div className="flex flex-col items-center justify-center px-6 py-12 lg:col-span-6 lg:px-14">
        <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#0b1628] p-7 sm:p-8 animate-fg-enter">
          <div className="mb-6 flex h-12 w-12 items-center justify-center overflow-hidden rounded-xl border border-teal-500/30 bg-[#060e1a]">
            <img
              src={EMBLEM_URL}
              alt="FloodGuard AI icon"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          </div>

          <h2 className="font-display text-2xl font-bold text-white sm:text-3xl">
            {t.signInTitle}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            {t.authSubtitle}
          </p>

          {errorMsg && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-xl border border-red-500/35 bg-red-950/35 px-4 py-3 text-sm text-red-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={loading}
            className="mt-7 flex min-h-[50px] w-full items-center justify-center gap-3 rounded-xl bg-white px-5 text-sm font-semibold text-slate-900 shadow-sm transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-70"
          >
            {loading ? (
              <Loader2 className="h-5 w-5 animate-spin text-slate-700" />
            ) : (
              <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
            )}
            <span>{language === 'ta' ? 'Google மூலம் தொடரவும்' : 'Continue with Google'}</span>
          </button>

          <p className="mt-4 text-center text-xs leading-relaxed text-slate-400">
            {language === 'ta'
              ? 'புதிய மற்றும் ஏற்கனவே உள்ள பயனர்களுக்கு ஒரே பாதுகாப்பான உள்நுழைவு.'
              : 'One secure sign-in for both new and returning users. Your profile, alert history, and saved routes sync automatically.'}
          </p>
        </div>
      </div>
    </div>
  );
};
