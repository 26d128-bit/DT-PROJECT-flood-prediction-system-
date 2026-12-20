import React, { useEffect, useState } from 'react';
import { sendEmailVerification, User } from 'firebase/auth';
import {
  CheckCircle2,
  Loader2,
  LogOut,
  MailWarning,
  Save,
  ShieldAlert,
} from 'lucide-react';
import { HILL_LOCATIONS } from '../data/locations';
import { getTranslations } from '../lib/i18n';
import type { HillLocation, Language, UserProfile } from '../types/flood';

interface ProfileScreenProps {
  user: User;
  profile: UserProfile | null;
  language: Language;
  selectedLocation: HillLocation;
  onLanguageChange: (lang: Language) => void;
  onSavePreferences: (updates: {
    displayName: string;
    language: Language;
    preferredLocationId: string;
    preferredLocationName: string;
    preferredLat: number;
    preferredLon: number;
    notificationsEnabled: boolean;
    heavyRainThresholdMm: number;
    riskAlertThreshold: number;
  }) => Promise<void>;
  onOpenEmergency: () => void;
  onLogout: () => Promise<void>;
}

export const ProfileScreen: React.FC<ProfileScreenProps> = ({
  user,
  profile,
  language,
  selectedLocation,
  onLanguageChange,
  onSavePreferences,
  onOpenEmergency,
  onLogout,
}) => {
  const t = getTranslations(language);

  const [displayName, setDisplayName] = useState(
    profile?.displayName || user.displayName || user.email?.split('@')[0] || 'User',
  );
  const [locId, setLocId] = useState(profile?.preferredLocationId || selectedLocation.id);
  const [notificationsEnabled, setNotificationsEnabled] = useState(
    profile?.notificationsEnabled ?? true,
  );
  const [rainThreshold, setRainThreshold] = useState(profile?.heavyRainThresholdMm ?? 15);
  const [riskThreshold, setRiskThreshold] = useState(profile?.riskAlertThreshold ?? 60);
  const [saving, setSaving] = useState(false);
  const [savedOk, setSavedOk] = useState(false);
  const [verifySent, setVerifySent] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName);
      setLocId(profile.preferredLocationId);
      setNotificationsEnabled(profile.notificationsEnabled);
      setRainThreshold(profile.heavyRainThresholdMm);
      setRiskThreshold(profile.riskAlertThreshold);
    }
  }, [profile]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedOk(false);
    setErrorMsg(null);
    const matchedLoc = HILL_LOCATIONS.find((l) => l.id === locId) || selectedLocation;

    try {
      await onSavePreferences({
        displayName: displayName.trim().slice(0, 80) || 'User',
        language,
        preferredLocationId: matchedLoc.id,
        preferredLocationName: matchedLoc.name,
        preferredLat: matchedLoc.lat,
        preferredLon: matchedLoc.lon,
        notificationsEnabled,
        heavyRainThresholdMm: Math.min(100, Math.max(5, Number(rainThreshold))),
        riskAlertThreshold: Math.min(95, Math.max(20, Number(riskThreshold))),
      });
      setSavedOk(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save preferences.');
    } finally {
      setSaving(false);
    }
  };

  const handleSendVerification = async () => {
    try {
      await sendEmailVerification(user);
      setVerifySent(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send verification email.');
    }
  };

  return (
    <div className="space-y-6 animate-fg-enter max-w-3xl">
      <div>
        <p className="text-xs font-medium text-teal-400">{t.accountInfo}</p>
        <h1 className="mt-0.5 font-display text-2xl font-bold text-white">{t.profileTitle}</h1>
      </div>

      {!user.emailVerified && (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-500/35 bg-[#1a1610] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5 text-xs text-amber-100">
            <MailWarning className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <span>{verifySent ? t.verifyEmailSent : t.emailUnverified}</span>
          </div>
          {!verifySent && (
            <button
              type="button"
              onClick={handleSendVerification}
              className="min-h-[36px] rounded-lg border border-amber-400/50 bg-amber-500/15 px-3 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 whitespace-nowrap"
            >
              {t.verifyEmailBtn}
            </button>
          )}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-5">
        {/* Account Details */}
        <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5 space-y-4">
          <h2 className="font-display text-base font-semibold text-white">{t.accountInfo}</h2>
          <div>
            <label htmlFor="prof-name" className="mb-1.5 block text-xs font-medium text-slate-300">
              {t.fullNameLabel}
            </label>
            <input
              id="prof-name"
              type="text"
              maxLength={80}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-[#101f36] px-4 text-sm text-white focus:border-teal-500 focus:outline-none"
            />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-400">{t.emailLabel}</p>
            <p className="mt-1 font-mono text-sm text-slate-200">{user.email}</p>
          </div>
        </section>

        {/* Language & Location Preferences */}
        <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5 space-y-4">
          <div>
            <p className="mb-2 text-xs font-medium text-slate-300">{t.languagePref}</p>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onLanguageChange('en')}
                className={`min-h-[44px] rounded-xl border text-sm font-semibold transition-colors ${
                  language === 'en'
                    ? 'border-teal-400 bg-teal-500/20 text-teal-200'
                    : 'border-slate-700 bg-[#101f36] text-slate-300 hover:border-slate-500'
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => onLanguageChange('ta')}
                className={`min-h-[44px] rounded-xl border text-sm font-semibold transition-colors ${
                  language === 'ta'
                    ? 'border-teal-400 bg-teal-500/20 text-teal-200'
                    : 'border-slate-700 bg-[#101f36] text-slate-300 hover:border-slate-500'
                }`}
              >
                தமிழ் (Tamil)
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="prof-loc" className="mb-1.5 block text-xs font-medium text-slate-300">
              {t.locationPrefs}
            </label>
            <select
              id="prof-loc"
              value={locId}
              onChange={(e) => setLocId(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-slate-700 bg-[#101f36] px-3 text-sm text-white focus:border-teal-500 focus:outline-none"
            >
              {HILL_LOCATIONS.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {language === 'ta' ? loc.nameTa : loc.name}
                </option>
              ))}
            </select>
          </div>
        </section>

        {/* Notification Threshold Preferences */}
        <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5 space-y-4">
          <h2 className="font-display text-base font-semibold text-white">
            {t.notificationPrefs}
          </h2>

          <label className="flex cursor-pointer items-center justify-between gap-4">
            <span className="text-sm text-slate-200">{t.enableAlertsToggle}</span>
            <input
              type="checkbox"
              checked={notificationsEnabled}
              onChange={(e) => setNotificationsEnabled(e.target.checked)}
              className="h-5 w-5 rounded accent-teal-500"
            />
          </label>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="text-slate-300">{t.rainThresholdLabel}</span>
              <span className="font-mono font-semibold text-teal-300 tabular-nums">
                {rainThreshold} mm/h
              </span>
            </div>
            <input
              type="range"
              min={5}
              max={60}
              step={1}
              value={rainThreshold}
              onChange={(e) => setRainThreshold(Number(e.target.value))}
              className="w-full accent-teal-500"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="text-slate-300">{t.riskThresholdLabel}</span>
              <span className="font-mono font-semibold text-amber-300 tabular-nums">
                {riskThreshold}/100
              </span>
            </div>
            <input
              type="range"
              min={20}
              max={95}
              step={5}
              value={riskThreshold}
              onChange={(e) => setRiskThreshold(Number(e.target.value))}
              className="w-full accent-teal-500"
            />
          </div>
        </section>

        {errorMsg && (
          <p role="alert" className="text-sm text-red-300">
            {errorMsg}
          </p>
        )}
        {savedOk && (
          <p role="status" className="inline-flex items-center gap-2 text-sm text-emerald-300">
            <CheckCircle2 className="h-4 w-4" />
            {t.savedOk}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-teal-500 px-6 text-sm font-semibold text-slate-950 hover:bg-teal-400 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {saving ? t.saving : t.savePreferences}
          </button>

          <button
            type="button"
            onClick={onOpenEmergency}
            className="inline-flex min-h-[46px] items-center gap-2 rounded-xl border border-red-900/60 bg-red-950/30 px-4 text-xs font-semibold text-red-300 hover:border-red-500/50"
          >
            <ShieldAlert className="h-4 w-4" />
            {t.emergencySupport}
          </button>
        </div>
      </form>

      {/* Sign Out */}
      <div className="border-t border-slate-800 pt-5">
        <button
          type="button"
          onClick={onLogout}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-700 bg-[#0b1628] px-5 text-sm font-semibold text-red-300 hover:border-red-500/60 hover:bg-red-950/30"
        >
          <LogOut className="h-4 w-4" />
          {t.logoutBtn}
        </button>
      </div>
    </div>
  );
};
