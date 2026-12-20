import React, { useEffect, useState } from 'react';
import {
  CategoryScale,
  Chart as ChartJS,
  Filler,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Brain,
  CheckCircle2,
  Clock,
  CloudRain,
  Info,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import type {
  AiRiskExplanation,
  FloodRiskAssessment,
  HillLocation,
  Language,
  WeatherPayload,
} from '../types/flood';
import { requestAiRiskExplanation } from '../lib/api';
import { formatRiskLevel, getTranslations } from '../lib/i18n';
import { RiskGauge } from './RiskGauge';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Filler);

interface RiskAnalysisScreenProps {
  language: Language;
  location: HillLocation;
  weather: WeatherPayload | null;
  assessment: FloodRiskAssessment | null;
  onBack: () => void;
}

export const RiskAnalysisScreen: React.FC<RiskAnalysisScreenProps> = ({
  language,
  location,
  weather,
  assessment,
  onBack,
}) => {
  const t = getTranslations(language);
  const [aiResult, setAiResult] = useState<AiRiskExplanation | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  useEffect(() => {
    setAiResult(null);
    setAiError(null);
  }, [location.id]);

  const handleGenerateAi = async () => {
    if (!weather || !assessment) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await requestAiRiskExplanation(location.name, weather, assessment, location);
      setAiResult(res);
    } catch {
      setAiError(
        language === 'ta'
          ? 'விளக்கத்தை இப்போது உருவாக்க முடியவில்லை. தயவுசெய்து மீண்டும் முயற்சிக்கவும்.'
          : 'Unable to prepare the explanation right now. Please try again in a moment.',
      );
    } finally {
      setAiLoading(false);
    }
  };

  const timelineData = assessment
    ? {
        labels: assessment.forecastTimeline.map((pt) => pt.label),
        datasets: [
          {
            label: language === 'ta' ? 'அபாய மதிப்பெண்' : 'Risk Score (0–100)',
            data: assessment.forecastTimeline.map((pt) => pt.score),
            borderColor:
              assessment.level === 'HIGH'
                ? '#ef4444'
                : assessment.level === 'MEDIUM'
                  ? '#f59e0b'
                  : '#14b8a6',
            backgroundColor:
              assessment.level === 'HIGH'
                ? 'rgba(239,68,68,0.16)'
                : assessment.level === 'MEDIUM'
                  ? 'rgba(245,158,11,0.16)'
                  : 'rgba(20,184,166,0.16)',
            fill: true,
            tension: 0.35,
            pointRadius: 4,
          },
        ],
      }
    : null;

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
          <p className="text-xs font-medium text-teal-400">
            {t.estimatedModelLabel}
            <span className="mx-2 text-slate-600" aria-hidden="true">·</span>
            <span className="text-slate-400">{language === 'ta' ? location.nameTa : location.name}</span>
          </p>
          <h1 className="font-display text-2xl font-bold text-white">{t.aiRiskTitle}</h1>
        </div>
      </div>

      {/* Summary Hero */}
      <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-6">
        <div className="flex flex-col items-center gap-6 md:flex-row">
          <RiskGauge
            score={assessment?.score ?? 0}
            level={assessment?.level ?? 'LOW'}
            language={language}
            size={172}
          />
          <div className="flex-1 text-center md:text-left">
            <p className="text-xs text-slate-400">
              {t.currentRiskStatus}:{' '}
              <span className="font-semibold text-white">
                {assessment ? formatRiskLevel(assessment.level, language) : '—'}
              </span>
            </p>
            <p className="mt-2 text-sm leading-relaxed text-slate-200">
              {assessment
                ? language === 'ta'
                  ? assessment.summaryTa
                  : assessment.summaryEn
                : t.loadingSystem}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3 md:justify-start">
              <button
                type="button"
                onClick={handleGenerateAi}
                disabled={aiLoading || !weather || !assessment}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-500 px-5 text-sm font-semibold text-slate-950 transition-colors hover:bg-teal-400 disabled:opacity-50"
              >
                {aiLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Brain className="h-4 w-4" />}
                {aiLoading ? t.aiRefreshing : t.aiExplainBtn}
              </button>
            </div>
            <p className="mt-3 text-[11px] text-slate-400">{t.softwareOnlyNote}</p>
          </div>
        </div>
      </section>

      {/* AI or Local Explanation Panel */}
      {(aiError || aiResult) && (
        <section className="rounded-2xl border border-teal-500/35 bg-[#0e1f33] p-6">
          {aiError ? (
            <div role="alert" className="flex items-start gap-3 text-sm text-amber-200">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
              <div>
                <p className="font-semibold text-amber-300">
                  {language === 'ta' ? 'விளக்கம் கிடைக்கவில்லை' : 'Explanation Unavailable'}
                </p>
                <p className="mt-1">{aiError}</p>
              </div>
            </div>
          ) : (
            aiResult && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                        aiResult.generationSource === 'groq'
                          ? 'border-teal-400/50 bg-teal-500/15 text-teal-300'
                          : 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                      }`}
                    >
                      <Brain className="h-3.5 w-3.5" />
                      {aiResult.generationSource === 'groq'
                        ? language === 'ta'
                          ? 'AI உருவாக்கியது · GroqCloud'
                          : 'AI-Generated · GroqCloud AI'
                        : language === 'ta'
                          ? 'உள்ளூரில் உருவாக்கப்பட்டது · விதிமுறை அமைப்பு'
                          : 'Locally Generated · Rule-Based Engine'}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {aiResult.dataSource === 'demo'
                        ? language === 'ta'
                          ? 'மாதிரித் தரவு'
                          : 'Simulated demo data'
                        : 'Open-Meteo'}
                      {aiResult.dataFreshness === 'stale'
                        ? language === 'ta'
                          ? ' · பழைய தரவு'
                          : ' · Outdated'
                        : ''}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {language === 'ta' ? 'உருவாக்கப்பட்டது: ' : 'Updated: '}
                    {new Date(aiResult.weatherFetchedAt || aiResult.generatedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>

                {aiResult.generationSource === 'local' && aiResult.fallbackNoticeEn && (
                  <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-950/25 px-3 py-2 text-xs text-amber-100">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span>{language === 'ta' ? aiResult.fallbackNoticeTa : aiResult.fallbackNoticeEn}</span>
                  </p>
                )}

                <div>
                  <h2 className="font-display text-lg font-bold text-white">
                    {language === 'ta' ? aiResult.headlineTa : aiResult.headlineEn}
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-slate-200">
                    {language === 'ta' ? aiResult.explanationTa : aiResult.explanationEn}
                  </p>
                </div>

                {/* Rainfall Conditions */}
                <div className="rounded-xl border border-slate-700/70 bg-[#0b1628]/70 p-3.5">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold text-sky-300">
                    <CloudRain className="h-3.5 w-3.5" />
                    {language === 'ta' ? 'மழை நிலைமைகள்' : 'Rainfall Conditions'}
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
                    {language === 'ta' ? aiResult.rainfallSummaryTa : aiResult.rainfallSummaryEn}
                  </p>
                </div>

                {((language === 'ta' ? aiResult.missingDataTa : aiResult.missingDataEn)?.length ?? 0) > 0 && (
                  <p className="rounded-xl border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-xs text-amber-200">
                    <strong>{language === 'ta' ? 'கிடைக்காத தரவுகள்: ' : 'Missing data: '}</strong>
                    {(language === 'ta' ? aiResult.missingDataTa : aiResult.missingDataEn)?.join(', ')}
                  </p>
                )}

                <div className="grid gap-4 pt-1 sm:grid-cols-2">
                  <div>
                    <h3 className="text-xs font-semibold text-teal-300">
                      {language === 'ta' ? 'முக்கிய காரணங்கள்' : 'Contributing Risk Factors'}
                    </h3>
                    <ul className="mt-2 space-y-1.5 text-sm text-slate-300">
                      {(language === 'ta' ? aiResult.keyTriggersTa : aiResult.keyTriggersEn).map((item, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-400" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h3 className="text-xs font-semibold text-amber-300">{t.recommendedActions}</h3>
                    <ul className="mt-2 space-y-1.5 text-sm text-slate-300">
                      {(language === 'ta' ? aiResult.precautionsTa : aiResult.precautionsEn).map((item, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {(language === 'ta' ? aiResult.potentialConcernsTa : aiResult.potentialConcernsEn).length > 0 && (
                  <div className="rounded-xl border border-slate-700/70 bg-[#0b1628]/55 p-3.5">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-orange-300">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {language === 'ta' ? 'ஏற்படக்கூடிய வெள்ள அபாயங்கள்' : 'Potential Flood-Related Concerns'}
                    </h3>
                    <ul className="mt-2 space-y-1 text-sm text-slate-300">
                      {(language === 'ta' ? aiResult.potentialConcernsTa : aiResult.potentialConcernsEn).map((item, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-orange-400" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="flex items-start gap-2 rounded-xl border border-slate-700/60 bg-[#0b1628]/50 px-3.5 py-2.5 text-xs text-slate-300">
                  <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-400" />
                  <span>
                    <strong className="text-white">
                      {language === 'ta' ? 'அடுத்த சரிபார்ப்பு: ' : 'When to check next: '}
                    </strong>
                    {language === 'ta' ? aiResult.nextCheckTa : aiResult.nextCheckEn}
                  </span>
                </div>

                <p className="border-t border-slate-700/70 pt-3 text-xs leading-relaxed text-slate-400">
                  {language === 'ta' ? aiResult.confidenceNoteTa : aiResult.confidenceNoteEn}
                </p>
              </div>
            )
          )}
        </section>
      )}

      {/* Contributing Factors & Forecast Risk Chart */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5 lg:col-span-7">
          <h2 className="mb-4 font-display text-base font-semibold text-white">
            {t.contributingFactors}
          </h2>
          <div className="space-y-4">
            {assessment?.factors.map((factor) => {
              const barColor =
                factor.impact === 'HIGH'
                  ? 'bg-red-500'
                  : factor.impact === 'MEDIUM'
                    ? 'bg-amber-400'
                    : 'bg-teal-400';
              return (
                <div key={factor.id} className="border-b border-slate-800/70 pb-3.5 last:border-b-0 last:pb-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-100">
                      {language === 'ta' ? factor.labelTa : factor.labelEn}
                    </span>
                    <span className="font-mono text-xs text-slate-300 tabular-nums whitespace-nowrap">
                      {factor.valueText}
                      <span className="mx-1.5 text-slate-600" aria-hidden="true">·</span>
                      {t.weightLabel} {factor.weightPct}%
                    </span>
                  </div>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full ${barColor} transition-[width] duration-500`}
                      style={{ width: `${Math.max(4, factor.score)}%` }}
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-slate-400">
                    <span>{language === 'ta' ? factor.detailTa : factor.detailEn}</span>
                    <span className="font-mono text-[11px] font-medium text-slate-300 tabular-nums shrink-0">
                      {factor.score}/100
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="flex flex-col gap-5 lg:col-span-5">
          <div className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5">
            <h2 className="mb-4 font-display text-base font-semibold text-white">
              {t.forecastRiskTimeline}
            </h2>
            <div className="h-56 w-full">
              {timelineData ? (
                <Line
                  data={timelineData}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                      x: { ticks: { color: '#94a3b8', font: { size: 10 } }, grid: { display: false } },
                      y: {
                        min: 0,
                        max: 100,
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
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#0b1628] p-5">
            <div className="mb-3 flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-400" />
              <h2 className="font-display text-base font-semibold text-white">
                {t.recommendedActions}
              </h2>
            </div>
            <ul className="space-y-2.5 text-sm text-slate-300">
              {(assessment
                ? language === 'ta'
                  ? assessment.recommendedActionsTa
                  : assessment.recommendedActionsEn
                : []
              ).map((act, i) => (
                <li key={i} className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-400" />
                  <span>{act}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
};
