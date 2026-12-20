import React, { useState } from 'react';
import {
  ArrowLeft,
  CheckSquare,
  MapPin,
  Phone,
  ShieldAlert,
  Square,
} from 'lucide-react';
import { EMERGENCY_CONTACTS, VERIFIED_SHELTERS } from '../data/locations';
import { getTranslations } from '../lib/i18n';
import type { Language } from '../types/flood';

interface EmergencySupportScreenProps {
  language: Language;
  onBack: () => void;
  onLocateShelter: (lat: number, lon: number, label: string) => void;
}

const SAFETY_STEPS = [
  {
    en: 'Move immediately to higher ground if heavy rain persists or you hear rushing water in a ravine.',
    ta: 'கனமழை தொடர்ந்தாலோ அல்லது பள்ளத்தாக்கில் வேகமான நீரோட்ட ஒலி கேட்டாலோ உடனே உயரமான இடத்திற்குச் செல்லவும்.',
  },
  {
    en: 'Never walk, swim, or drive through flooded culverts, bridges, or fast-moving hill streams.',
    ta: 'வெள்ளம் ஓடும் பாலங்கள், கால்வாய்கள் அல்லது வேகமான மலை ஓடைகளை நடந்து அல்லது வாகனத்தில் கடக்க வேண்டாம்.',
  },
  {
    en: 'Watch for sudden slope hazards including muddy water flow, falling rocks, and tilted trees.',
    ta: 'சேற்று நீர் ஓட்டம், கற்கள் விழுதல் மற்றும் சாய்ந்த மரங்கள் போன்ற மலைச்சரிவு அபாயங்களைக் கவனிக்கவும்.',
  },
  {
    en: 'Switch off main electricity only if safe and dry; avoid touching damp switches or downed wires.',
    ta: 'பாதுகாப்பாக இருந்தால் மட்டுமே மின் இணைப்பைத் துண்டிக்கவும்; ஈரமான சுவிட்சுகள் அல்லது அறுந்த கம்பிகளைத் தொட வேண்டாம்.',
  },
  {
    en: 'Follow official advisories from IMD and District Disaster Control Room (1077) over rumours.',
    ta: 'வதந்திகளை நம்பாமல் IMD மற்றும் மாவட்ட பேரிடர் கட்டுப்பாட்டு அறை (1077) அறிவிப்புகளை மட்டுமே பின்பற்றவும்.',
  },
];

const PREP_CHECKLIST = [
  {
    id: 'docs',
    en: 'Keep ID proofs & medical records in a waterproof pouch',
    ta: 'அடையாள அட்டை மற்றும் மருத்துவ ஆவணங்களை நீர் புகாத பையில் வைக்கவும்',
  },
  {
    id: 'water',
    en: 'Store 2–3 days of drinking water and dry food',
    ta: '2–3 நாட்களுக்கான குடிநீர் மற்றும் உலர் உணவுகளைத் தயாராக வைக்கவும்',
  },
  {
    id: 'power',
    en: 'Charge mobile phones and a portable power bank',
    ta: 'கைபேசி மற்றும் பவர் பேங்கை முழுமையாக மின்னேற்றம் செய்யவும்',
  },
  {
    id: 'meds',
    en: 'Pack first-aid kit, torchlight, whistle, and essential medicines',
    ta: 'முதலுதவிப் பெட்டி, டார்ச், விசில் மற்றும் அத்தியாவசிய மருந்துகளை வைக்கவும்',
  },
  {
    id: 'family',
    en: 'Agree on an elevated meeting point with family members',
    ta: 'குடும்பத்தினருடன் பாதுகாப்பான உயரமான சந்திப்பு இடத்தை முன்கூட்டியே முடிவு செய்யவும்',
  },
];

export const EmergencySupportScreen: React.FC<EmergencySupportScreenProps> = ({
  language,
  onBack,
  onLocateShelter,
}) => {
  const t = getTranslations(language);
  const [checked, setChecked] = useState<Record<string, boolean>>({});

  const toggleItem = (id: string) => {
    setChecked((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-6 animate-fg-enter">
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
          <p className="text-xs font-medium text-red-400">24/7 Helplines</p>
          <h1 className="font-display text-2xl font-bold text-white">{t.emergencyTitle}</h1>
        </div>
      </div>

      {/* Verified Emergency Contacts */}
      <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5">
        <h2 className="mb-4 font-display text-base font-semibold text-white">
          {t.emergencyContacts}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {EMERGENCY_CONTACTS.map((c) => (
            <div
              key={c.id}
              className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#101f36] p-4"
            >
              <div>
                <p className="text-[11px] font-medium text-teal-400">
                  {language === 'ta' ? c.availabilityTa : c.availabilityEn}
                </p>
                <h3 className="mt-1 font-display text-sm font-bold text-white">
                  {language === 'ta' ? c.nameTa : c.nameEn}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  {language === 'ta' ? c.descriptionTa : c.descriptionEn}
                </p>
              </div>
              <a
                href={`tel:${c.number.replace(/[^0-9+]/g, '')}`}
                className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-red-600 px-4 font-mono text-sm font-semibold text-white transition-colors hover:bg-red-500 tabular-nums"
              >
                <Phone className="h-4 w-4" />
                {t.callNow} {c.number}
              </a>
            </div>
          ))}
        </div>
      </section>

      {/* Safety Instructions & Checklist */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5 lg:col-span-6">
          <div className="mb-4 flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-red-400" />
            <h2 className="font-display text-base font-semibold text-white">
              {t.safetyInstructions}
            </h2>
          </div>
          <ol className="space-y-3">
            {SAFETY_STEPS.map((step, i) => (
              <li
                key={i}
                className="flex items-start gap-3 border-b border-slate-800/70 pb-3 text-sm text-slate-200 last:border-b-0 last:pb-0"
              >
                <span className="font-mono text-xs font-semibold text-teal-400 tabular-nums mt-0.5">
                  0{i + 1}.
                </span>
                <span className="leading-relaxed">{language === 'ta' ? step.ta : step.en}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5 lg:col-span-6">
          <h2 className="mb-4 font-display text-base font-semibold text-white">
            {t.preparednessTitle}
          </h2>
          <div className="space-y-2.5">
            {PREP_CHECKLIST.map((item) => {
              const isDone = Boolean(checked[item.id]);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggleItem(item.id)}
                  className="flex min-h-[46px] w-full items-start gap-3 rounded-xl border border-slate-800/90 bg-[#101f36] px-3.5 py-3 text-left transition-colors hover:border-teal-500/40"
                >
                  {isDone ? (
                    <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-teal-400" />
                  ) : (
                    <Square className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                  )}
                  <span
                    className={`text-sm ${
                      isDone ? 'text-slate-400 line-through' : 'text-slate-200'
                    }`}
                  >
                    {language === 'ta' ? item.ta : item.en}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Reference Shelters */}
      <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5">
        <h2 className="mb-4 font-display text-base font-semibold text-white">
          {t.shelterTitle}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {VERIFIED_SHELTERS.map((sh) => (
            <div
              key={sh.id}
              className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#101f36] p-4"
            >
              <div>
                <p className="text-[11px] font-medium text-teal-400">
                  {language === 'ta' ? sh.typeTa : sh.typeEn}
                  <span className="mx-2 text-slate-600" aria-hidden="true">·</span>
                  <span className="font-mono text-slate-300 tabular-nums">{sh.elevationM} m</span>
                </p>
                <h3 className="mt-1 font-display text-sm font-bold text-white">
                  {language === 'ta' ? sh.nameTa : sh.nameEn}
                </h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  {language === 'ta' ? sh.locationTa : sh.locationEn}
                </p>
                <p className="mt-2 text-xs leading-relaxed text-amber-200/80">
                  {language === 'ta' ? sh.noteTa : sh.noteEn}
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onLocateShelter(sh.lat, sh.lon, language === 'ta' ? sh.nameTa : sh.nameEn)
                }
                className="mt-4 inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800/70 px-4 text-xs font-semibold text-slate-100 hover:border-teal-500/60"
              >
                <MapPin className="h-3.5 w-3.5 text-teal-400" />
                {t.viewOnMap}
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
