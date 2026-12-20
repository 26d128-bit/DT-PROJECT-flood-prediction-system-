import { ENV } from '../config.ts';
import { clampNumber, sanitizeText } from '../middleware/validate.ts';

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH';
export type DataFreshness = 'fresh' | 'stale' | 'simulated' | 'unknown';
export type FallbackReason =
  | 'missing_key'
  | 'auth_error'
  | 'access_denied'
  | 'rate_limit'
  | 'server_error'
  | 'network_error'
  | 'invalid_response';

export interface ExplanationFactorInput {
  labelEn: string;
  labelTa?: string;
  score: number;
  weightPct?: number;
  valueText: string;
  impact?: RiskLevel;
  detailEn?: string;
  detailTa?: string;
}

export interface FloodExplanationInput {
  locationName: string;
  locationNameTa?: string;
  region?: string;
  lat: number | null;
  lon: number | null;
  elevationM: number | null;
  slopeRiskFactor: number | null;
  drainageIndex: number | null;
  temperatureC: number | null;
  currentRainfallMm: number | null;
  historical24hRainMm: number | null;
  historical48hRainMm: number | null;
  next6hRainMm: number | null;
  next24hRainMm: number | null;
  peakHourlyIntensityMm: number | null;
  humidityPct: number | null;
  windSpeedKmh: number | null;
  riskScore: number;
  riskLevel: RiskLevel;
  modelVersion: string;
  weatherSource: 'open-meteo' | 'demo';
  weatherIsSimulated: boolean;
  weatherFetchedAt: string | null;
  assessmentComputedAt: string | null;
  factors: ExplanationFactorInput[];
}

export interface AiRiskExplanationResult {
  headlineEn: string;
  headlineTa: string;
  explanationEn: string;
  explanationTa: string;
  rainfallSummaryEn: string;
  rainfallSummaryTa: string;
  keyTriggersEn: string[];
  keyTriggersTa: string[];
  potentialConcernsEn: string[];
  potentialConcernsTa: string[];
  precautionsEn: string[];
  precautionsTa: string[];
  nextCheckEn: string;
  nextCheckTa: string;
  confidenceNoteEn: string;
  confidenceNoteTa: string;
  generationSource: 'groq' | 'local';
  providerLabel: string;
  modelUsed?: string;
  fallbackReason?: FallbackReason;
  fallbackNoticeEn?: string;
  fallbackNoticeTa?: string;
  riskScore: number;
  riskLevel: RiskLevel;
  dataSource: 'open-meteo' | 'demo';
  weatherFetchedAt: string | null;
  dataFreshness: DataFreshness;
  missingDataEn: string[];
  missingDataTa: string[];
  generatedAt: string;
}

const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_GROQ_MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'];
const REQUEST_TIMEOUT_MS = 15_000;
const STALE_DATA_THRESHOLD_MS = 2 * 60 * 60 * 1000; // 2 hours

function parseOptionalNumber(val: unknown, min: number, max: number): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num)) return null;
  return Math.min(max, Math.max(min, num));
}

function parseIsoDate(val: unknown): string | null {
  if (typeof val !== 'string' || !val.trim()) return null;
  const parsed = Date.parse(val);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString();
}

function normalizeRiskLevel(val: unknown, score: number): RiskLevel {
  if (val === 'HIGH' || val === 'MEDIUM' || val === 'LOW') return val;
  if (score >= 65) return 'HIGH';
  if (score >= 35) return 'MEDIUM';
  return 'LOW';
}

export function validateExplanationRequest(raw: unknown): FloodExplanationInput | null {
  const body = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const locationName = sanitizeText(body.locationName, 120);
  const riskScore = clampNumber(body.riskScore, -1, 0, 100);
  if (!locationName || riskScore < 0) return null;

  const roundedScore = Math.round(riskScore);
  const rawFactors = Array.isArray(body.factors) ? body.factors.slice(0, 8) : [];
  const factors: ExplanationFactorInput[] = [];
  for (const f of rawFactors) {
    const obj = (f && typeof f === 'object' ? f : {}) as Record<string, unknown>;
    const labelEn = sanitizeText(obj.labelEn, 80);
    if (!labelEn) continue;
    const score = Math.round(clampNumber(obj.score, 0, 0, 100));
    const entry: ExplanationFactorInput = {
      labelEn,
      score,
      valueText: sanitizeText(obj.valueText, 60) || 'Not provided',
    };
    const labelTa = sanitizeText(obj.labelTa, 120);
    if (labelTa) entry.labelTa = labelTa;
    const weightPct = parseOptionalNumber(obj.weightPct, 0, 100);
    if (weightPct !== null) entry.weightPct = weightPct;
    if (obj.impact === 'HIGH' || obj.impact === 'MEDIUM' || obj.impact === 'LOW') {
      entry.impact = obj.impact;
    }
    const detailEn = sanitizeText(obj.detailEn, 200);
    if (detailEn) entry.detailEn = detailEn;
    const detailTa = sanitizeText(obj.detailTa, 280);
    if (detailTa) entry.detailTa = detailTa;
    factors.push(entry);
  }

  const weatherSource = body.weatherSource === 'demo' ? 'demo' : 'open-meteo';
  const weatherIsSimulated = Boolean(body.weatherIsSimulated) || weatherSource === 'demo';

  return {
    locationName,
    locationNameTa: sanitizeText(body.locationNameTa, 140) || undefined,
    region: sanitizeText(body.region, 120) || undefined,
    lat: parseOptionalNumber(body.lat, -90, 90),
    lon: parseOptionalNumber(body.lon, -180, 180),
    elevationM: parseOptionalNumber(body.elevationM, -500, 9000),
    slopeRiskFactor: parseOptionalNumber(body.slopeRiskFactor, 0, 1),
    drainageIndex: parseOptionalNumber(body.drainageIndex, 0, 1),
    temperatureC: parseOptionalNumber(body.temperatureC, -60, 60),
    currentRainfallMm: parseOptionalNumber(body.currentRainfallMm, 0, 500),
    historical24hRainMm: parseOptionalNumber(body.historical24hRainMm, 0, 1500),
    historical48hRainMm: parseOptionalNumber(body.historical48hRainMm, 0, 3000),
    next6hRainMm: parseOptionalNumber(body.next6hRainMm, 0, 1000),
    next24hRainMm: parseOptionalNumber(body.next24hRainMm, 0, 1500),
    peakHourlyIntensityMm: parseOptionalNumber(body.peakHourlyIntensityMm, 0, 500),
    humidityPct: parseOptionalNumber(body.humidityPct, 0, 100),
    windSpeedKmh: parseOptionalNumber(body.windSpeedKmh, 0, 400),
    riskScore: roundedScore,
    riskLevel: normalizeRiskLevel(body.riskLevel, roundedScore),
    modelVersion: sanitizeText(body.modelVersion, 40) || 'rule-based-v1',
    weatherSource,
    weatherIsSimulated,
    weatherFetchedAt: parseIsoDate(body.weatherFetchedAt),
    assessmentComputedAt: parseIsoDate(body.assessmentComputedAt),
    factors,
  };
}

function evaluateDataStatus(input: FloodExplanationInput): {
  freshness: DataFreshness;
  missingEn: string[];
  missingTa: string[];
} {
  const missingEn: string[] = [];
  const missingTa: string[] = [];

  if (input.currentRainfallMm === null) {
    missingEn.push('current rainfall');
    missingTa.push('தற்போதைய மழையளவு');
  }
  if (input.historical24hRainMm === null && input.historical48hRainMm === null) {
    missingEn.push('recent rainfall history');
    missingTa.push('சமீபத்திய மழை வரலாறு');
  }
  if (input.next6hRainMm === null && input.next24hRainMm === null) {
    missingEn.push('rainfall forecast');
    missingTa.push('மழை முன்னறிவிப்பு');
  }
  if (input.elevationM === null) {
    missingEn.push('elevation data');
    missingTa.push('உயரத் தரவு');
  }
  if (input.slopeRiskFactor === null || input.drainageIndex === null) {
    missingEn.push('detailed terrain/drainage characteristics');
    missingTa.push('விரிவான நிலப்பரப்பு/வடிகால் விவரம்');
  }

  let freshness: DataFreshness = 'unknown';
  if (input.weatherIsSimulated || input.weatherSource === 'demo') {
    freshness = 'simulated';
  } else if (input.weatherFetchedAt) {
    const ageMs = Date.now() - Date.parse(input.weatherFetchedAt);
    freshness = ageMs > STALE_DATA_THRESHOLD_MS ? 'stale' : 'fresh';
  }

  return { freshness, missingEn, missingTa };
}

function getFallbackNotices(reason: FallbackReason): { en: string; ta: string } {
  switch (reason) {
    case 'missing_key':
      return {
        en: 'Generated by the local rule-based explanation engine because no AI provider key is configured on the server.',
        ta: 'சேவையகத்தில் AI விசை அமைக்கப்படாததால், உள்ளூர் விதிமுறை அடிப்படையிலான விளக்க அமைப்பு இதை உருவாக்கியுள்ளது.',
      };
    case 'auth_error':
    case 'access_denied':
      return {
        en: 'Generated by the local rule-based explanation engine because the AI service could not verify access right now.',
        ta: 'AI சேவை அணுகலை இப்போது உறுதிப்படுத்த முடியாததால், உள்ளூர் விதிமுறை அடிப்படையிலான விளக்கம் வழங்கப்பட்டுள்ளது.',
      };
    case 'rate_limit':
      return {
        en: 'Generated by the local rule-based explanation engine because the AI service is temporarily busy. Please try again shortly.',
        ta: 'AI சேவை தற்காலிகமாக பரபரப்பாக உள்ளதால், உள்ளூர் விதிமுறை அடிப்படையிலான விளக்கம் வழங்கப்பட்டுள்ளது.',
      };
    case 'network_error':
      return {
        en: 'Generated by the local rule-based explanation engine because the AI service could not be reached over the network.',
        ta: 'இணைய வழியாக AI சேவையை அணுக முடியாததால், உள்ளூர் விதிமுறை அடிப்படையிலான விளக்கம் வழங்கப்பட்டுள்ளது.',
      };
    case 'server_error':
    case 'invalid_response':
    default:
      return {
        en: 'Generated by the local rule-based explanation engine while the AI service is temporarily unavailable.',
        ta: 'AI சேவை தற்காலிகமாக கிடைக்காததால், உள்ளூர் விதிமுறை அடிப்படையிலான விளக்கம் வழங்கப்பட்டுள்ளது.',
      };
  }
}

function formatNum(val: number | null, unit: string, fallback = 'Unavailable'): string {
  return val === null ? fallback : `${val.toFixed(1)} ${unit}`;
}

function buildGroqMessages(
  input: FloodExplanationInput,
  freshness: DataFreshness,
  missingEn: string[],
) {
  const systemContent = `You are a hydro-meteorological risk communicator for FloodGuard AI, a software-based flash flood risk estimation app for hilly regions.
Your ONLY job is to explain the existing calculated flood-risk score and inputs clearly in English and Tamil.

Strict accuracy and safety rules:
1. Do NOT invent rainfall measurements, river/water-level readings, landslide/flood reports, or sensor data.
2. Do NOT recalculate or change the provided flood-risk score (${input.riskScore}/100) or category (${input.riskLevel}).
3. Do NOT claim to independently predict an actual flood or replace official government emergency warnings.
4. Clearly mention missing, outdated (stale), or simulated data whenever present.
5. Never describe a LOW-risk location as "guaranteed safe" — hilly terrain weather can change rapidly.
6. Never mention Arduino, ESP32, IoT sensors, or physical hardware.
7. Return strictly valid JSON with ALL required keys and concise, easy-to-read English and natural Tamil.

Required JSON keys:
{
  "headlineEn": "short clear headline",
  "headlineTa": "short clear Tamil headline",
  "explanationEn": "why this location has its current flood-risk score and level",
  "explanationTa": "Tamil explanation of why this location has its current risk level",
  "rainfallSummaryEn": "summary of current, forecast, and recent historical rainfall (state clearly if missing)",
  "rainfallSummaryTa": "Tamil rainfall conditions summary",
  "keyTriggersEn": ["2 to 4 important contributing factors"],
  "keyTriggersTa": ["2 to 4 Tamil contributing factors"],
  "potentialConcernsEn": ["2 to 3 realistic hill-region flood-related concerns"],
  "potentialConcernsTa": ["2 to 3 Tamil potential concerns"],
  "precautionsEn": ["3 to 4 recommended practical safety precautions"],
  "precautionsTa": ["3 to 4 Tamil safety precautions"],
  "nextCheckEn": "clear guidance on when the user should check for updated information",
  "nextCheckTa": "Tamil guidance on when to check next",
  "confidenceNoteEn": "honest statement of data source, freshness, missing data, and non-official estimate disclaimer",
  "confidenceNoteTa": "Tamil honesty and disclaimer note"
}`;

  const factorsText = input.factors.length
    ? input.factors
        .map(
          (f) =>
            `${f.labelEn}: ${f.valueText} (factor score ${f.score}/100${f.weightPct !== undefined ? `, weight ${f.weightPct}%` : ''})`,
        )
        .join('; ')
    : 'No detailed factor breakdown provided.';

  const userContent = `Explain this existing software-estimated flash flood risk calculation:
- Location: ${input.locationName}${input.region ? ` (${input.region})` : ''}
- Coordinates: ${input.lat !== null && input.lon !== null ? `${input.lat.toFixed(4)}, ${input.lon.toFixed(4)}` : 'Unavailable'}
- Elevation: ${input.elevationM !== null ? `${Math.round(input.elevationM)} m` : 'Unavailable'}
- Terrain slope factor (0-1): ${input.slopeRiskFactor !== null ? input.slopeRiskFactor.toFixed(2) : 'Unavailable'}
- Drainage index (0-1): ${input.drainageIndex !== null ? input.drainageIndex.toFixed(2) : 'Unavailable'}
- Calculated flood-risk score: ${input.riskScore}/100
- Calculated flood-risk category: ${input.riskLevel} (0-34 LOW, 35-64 MEDIUM, 65-100 HIGH)
- Model version: ${input.modelVersion}
- Current rainfall: ${formatNum(input.currentRainfallMm, 'mm/h')}
- Peak hourly forecast intensity: ${formatNum(input.peakHourlyIntensityMm, 'mm/h')}
- Forecast rainfall (next 6h): ${formatNum(input.next6hRainMm, 'mm')}
- Forecast rainfall (next 24h): ${formatNum(input.next24hRainMm, 'mm')}
- Recent rainfall history (past 24h): ${formatNum(input.historical24hRainMm, 'mm')}
- Recent rainfall history (past 48h): ${formatNum(input.historical48hRainMm, 'mm')}
- Temperature: ${formatNum(input.temperatureC, '°C')}
- Humidity: ${input.humidityPct !== null ? `${Math.round(input.humidityPct)}%` : 'Unavailable'}
- Wind speed: ${formatNum(input.windSpeedKmh, 'km/h')}
- Weather data source: ${input.weatherSource}${input.weatherIsSimulated ? ' (SIMULATED DEMONSTRATION DATA)' : ' (live forecast API)'}
- Data freshness: ${freshness}
- Weather last updated: ${input.weatherFetchedAt || 'Unavailable'}
- Missing inputs: ${missingEn.length ? missingEn.join(', ') : 'None'}
- Contributing factors: ${factorsText}`;

  return [
    { role: 'system', content: systemContent },
    { role: 'user', content: userContent },
  ];
}

function cleanStringArray(val: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .map((item) => sanitizeText(item, maxLen))
    .filter((s) => s.length > 0)
    .slice(0, maxItems);
}

function parseAndValidateGroqJson(rawText: string): {
  headlineEn: string;
  headlineTa: string;
  explanationEn: string;
  explanationTa: string;
  rainfallSummaryEn: string;
  rainfallSummaryTa: string;
  keyTriggersEn: string[];
  keyTriggersTa: string[];
  potentialConcernsEn: string[];
  potentialConcernsTa: string[];
  precautionsEn: string[];
  precautionsTa: string[];
  nextCheckEn: string;
  nextCheckTa: string;
  confidenceNoteEn: string;
  confidenceNoteTa: string;
} | null {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    return null;
  }

  const headlineEn = sanitizeText(parsed.headlineEn, 180);
  const explanationEn = sanitizeText(parsed.explanationEn, 1200);
  const keyTriggersEn = cleanStringArray(parsed.keyTriggersEn, 5, 220);
  const precautionsEn = cleanStringArray(parsed.precautionsEn, 5, 240);

  if (!headlineEn || !explanationEn || keyTriggersEn.length === 0 || precautionsEn.length === 0) {
    return null;
  }

  const headlineTa = sanitizeText(parsed.headlineTa, 260) || headlineEn;
  const explanationTa = sanitizeText(parsed.explanationTa, 1800) || explanationEn;
  const rainfallSummaryEn =
    sanitizeText(parsed.rainfallSummaryEn, 700) ||
    'Rainfall interpretation is based on the currently available weather inputs.';
  const rainfallSummaryTa = sanitizeText(parsed.rainfallSummaryTa, 1000) || rainfallSummaryEn;
  const keyTriggersTa = cleanStringArray(parsed.keyTriggersTa, 5, 320);
  const potentialConcernsEn = cleanStringArray(parsed.potentialConcernsEn, 4, 240);
  const potentialConcernsTa = cleanStringArray(parsed.potentialConcernsTa, 4, 340);
  const precautionsTa = cleanStringArray(parsed.precautionsTa, 5, 340);
  const nextCheckEn =
    sanitizeText(parsed.nextCheckEn, 320) ||
    'Check again regularly and before hill travel as rainfall forecasts update.';
  const nextCheckTa = sanitizeText(parsed.nextCheckTa, 460) || nextCheckEn;
  const confidenceNoteEn =
    sanitizeText(parsed.confidenceNoteEn, 500) ||
    'This is a software-generated interpretation of estimated risk, not an official flood warning.';
  const confidenceNoteTa = sanitizeText(parsed.confidenceNoteTa, 700) || confidenceNoteEn;

  return {
    headlineEn,
    headlineTa,
    explanationEn,
    explanationTa,
    rainfallSummaryEn,
    rainfallSummaryTa,
    keyTriggersEn,
    keyTriggersTa: keyTriggersTa.length ? keyTriggersTa : keyTriggersEn,
    potentialConcernsEn,
    potentialConcernsTa: potentialConcernsTa.length ? potentialConcernsTa : potentialConcernsEn,
    precautionsEn,
    precautionsTa: precautionsTa.length ? precautionsTa : precautionsEn,
    nextCheckEn,
    nextCheckTa,
    confidenceNoteEn,
    confidenceNoteTa,
  };
}

function getCandidateModels(): string[] {
  const configured = ENV.GROQ_MODEL ? [ENV.GROQ_MODEL] : [];
  const merged = [...configured, ...DEFAULT_GROQ_MODELS];
  return Array.from(new Set(merged));
}

async function callGroqChatCompletions(
  input: FloodExplanationInput,
  freshness: DataFreshness,
  missingEn: string[],
): Promise<
  | { ok: true; model: string; content: string }
  | { ok: false; reason: FallbackReason }
> {
  if (!ENV.GROQ_API_KEY) {
    return { ok: false, reason: 'missing_key' };
  }

  const messages = buildGroqMessages(input, freshness, missingEn);
  const models = getCandidateModels();
  let lastReason: FallbackReason = 'server_error';

  for (const model of models) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const payload: Record<string, unknown> = {
        model,
        messages,
        temperature: 0.2,
        max_completion_tokens: 1800,
        response_format: { type: 'json_object' },
      };
      if (model.startsWith('openai/gpt-oss-')) {
        payload.reasoning_effort = 'low';
      }

      const response = await fetch(GROQ_CHAT_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ENV.GROQ_API_KEY}`,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!response.ok) {
        if (response.status === 401) {
          return { ok: false, reason: 'auth_error' };
        }
        if (response.status === 403) {
          return { ok: false, reason: 'access_denied' };
        }
        if (response.status === 429) {
          lastReason = 'rate_limit';
          continue; // Try backup free-tier model if available
        }
        if (response.status === 404 || response.status === 400) {
          lastReason = 'invalid_response';
          continue; // Try backup model if primary model ID is unavailable
        }
        lastReason = 'server_error';
        continue;
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data?.choices?.[0]?.message?.content?.trim();
      if (!content) {
        lastReason = 'invalid_response';
        continue;
      }

      return { ok: true, model, content };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        lastReason = 'network_error';
      } else {
        lastReason = 'network_error';
      }
    } finally {
      clearTimeout(timer);
    }
  }

  return { ok: false, reason: lastReason };
}

export function generateLocalExplanation(
  input: FloodExplanationInput,
  fallbackReason?: FallbackReason,
): AiRiskExplanationResult {
  const { freshness, missingEn, missingTa } = evaluateDataStatus(input);
  const locEn = input.locationName;
  const locTa = input.locationNameTa || input.locationName;
  const score = input.riskScore;
  const level = input.riskLevel;

  const sortedFactors = [...input.factors].sort((a, b) => b.score - a.score);
  const topFactors = sortedFactors.slice(0, 4);

  const keyTriggersEn = topFactors.length
    ? topFactors.map(
        (f) => `${f.labelEn}: ${f.valueText} (factor score ${f.score}/100${f.weightPct !== undefined ? `, weight ${f.weightPct}%` : ''}).`,
      )
    : [
        `Current rainfall input: ${formatNum(input.currentRainfallMm, 'mm/h')}.`,
        `Upcoming 6h rainfall forecast: ${formatNum(input.next6hRainMm, 'mm')}.`,
        `Terrain elevation: ${input.elevationM !== null ? `${Math.round(input.elevationM)} m` : 'not available'}.`,
      ];

  const keyTriggersTa = topFactors.length
    ? topFactors.map(
        (f) => `${f.labelTa || f.labelEn}: ${f.valueText} (காரணி மதிப்பெண் ${f.score}/100).`,
      )
    : [
        `தற்போதைய மழையளவு: ${formatNum(input.currentRainfallMm, 'mm/h', 'கிடைக்கவில்லை')}.`,
        `அடுத்த 6 மணி நேர மழை முன்னறிவிப்பு: ${formatNum(input.next6hRainMm, 'mm', 'கிடைக்கவில்லை')}.`,
        `நில உயரம்: ${input.elevationM !== null ? `${Math.round(input.elevationM)} மீ` : 'கிடைக்கவில்லை'}.`,
      ];

  const levelWordEn = level === 'HIGH' ? 'HIGH' : level === 'MEDIUM' ? 'MEDIUM' : 'LOW';
  const levelWordTa = level === 'HIGH' ? 'அதிகம்' : level === 'MEDIUM' ? 'மிதமானது' : 'குறைவு';

  const headlineEn =
    level === 'HIGH'
      ? `Elevated flash flood risk estimate (${score}/100) for ${locEn}`
      : level === 'MEDIUM'
        ? `Moderate flash flood risk estimate (${score}/100) for ${locEn}`
        : `Lower estimated flash flood risk (${score}/100) for ${locEn} — stay alert`;

  const headlineTa =
    level === 'HIGH'
      ? `${locTa}: அதிக திடீர் வெள்ள அபாய மதிப்பீடு (${score}/100)`
      : level === 'MEDIUM'
        ? `${locTa}: மிதமான திடீர் வெள்ள அபாய மதிப்பீடு (${score}/100)`
        : `${locTa}: குறைந்த திடீர் வெள்ள அபாய மதிப்பீடு (${score}/100) — விழிப்புடன் இருங்கள்`;

  const topDriverTextEn = topFactors[0]
    ? ` The strongest contributing factor is ${topFactors[0].labelEn.toLowerCase()} (${topFactors[0].valueText}, score ${topFactors[0].score}/100).`
    : '';
  const topDriverTextTa = topFactors[0]
    ? ` முதன்மை காரணி ${topFactors[0].labelTa || topFactors[0].labelEn} (${topFactors[0].valueText}, ${topFactors[0].score}/100).`
    : '';

  const explanationEn = `${locEn} currently has a ${levelWordEn} estimated risk score of ${score}/100 from the software-based ${input.modelVersion} model (0–34 LOW, 35–64 MEDIUM, 65–100 HIGH).${topDriverTextEn}${
    input.elevationM !== null
      ? ` Terrain elevation is around ${Math.round(input.elevationM)} m, which influences how quickly rainwater can run downhill.`
      : ' Elevation data is unavailable, so local slope runoff could differ.'
  }${
    level === 'LOW'
      ? ' A LOW estimate does not mean the area is guaranteed safe, as sudden hillside showers can raise runoff quickly.'
      : ''
  }`;

  const explanationTa = `${locTa} பகுதிக்கான மென்பொருள் அடிப்படையிலான (${input.modelVersion}) திடீர் வெள்ள அபாய மதிப்பெண் ${score}/100 (${levelWordTa}).${topDriverTextTa}${
    input.elevationM !== null
      ? ` இப்பகுதியின் உயரம் சுமார் ${Math.round(input.elevationM)} மீ ஆகும்.`
      : ' உயரத் தரவு கிடைக்காததால் உள்ளூர் நீரோட்ட நிலை மாறுபடலாம்.'
  }${
    level === 'LOW'
      ? ' குறைந்த அபாய மதிப்பீடு என்றால் முழுமையான பாதுகாப்பு என்று அர்த்தமில்லை; மலைப்பகுதிகளில் வானிலை திடீரென மாறக்கூடும்.'
      : ''
  }`;

  const rainfallPartsEn: string[] = [];
  if (input.currentRainfallMm !== null) {
    rainfallPartsEn.push(`Current rainfall is ${input.currentRainfallMm.toFixed(1)} mm/h.`);
  } else {
    rainfallPartsEn.push('Current rainfall data is unavailable.');
  }
  if (input.next6hRainMm !== null || input.next24hRainMm !== null) {
    rainfallPartsEn.push(
      `Forecast rainfall: ${formatNum(input.next6hRainMm, 'mm')} over the next 6h and ${formatNum(input.next24hRainMm, 'mm')} over the next 24h${
        input.peakHourlyIntensityMm !== null
          ? ` (peak hourly intensity ~${input.peakHourlyIntensityMm.toFixed(1)} mm/h)`
          : ''
      }.`,
    );
  } else {
    rainfallPartsEn.push('Forecast rainfall totals are currently unavailable.');
  }
  if (input.historical24hRainMm !== null || input.historical48hRainMm !== null) {
    rainfallPartsEn.push(
      `Recent rainfall history: ${formatNum(input.historical24hRainMm, 'mm')} in the past 24h and ${formatNum(input.historical48hRainMm, 'mm')} in the past 48h.`,
    );
  } else {
    rainfallPartsEn.push('Recent historical rainfall data is unavailable.');
  }

  const rainfallPartsTa: string[] = [];
  rainfallPartsTa.push(
    input.currentRainfallMm !== null
      ? `தற்போதைய மழையளவு ${input.currentRainfallMm.toFixed(1)} மிமீ/மணி.`
      : 'தற்போதைய மழையளவு கிடைக்கவில்லை.',
  );
  rainfallPartsTa.push(
    input.next6hRainMm !== null || input.next24hRainMm !== null
      ? `முன்னறிவிப்பு: அடுத்த 6 மணி நேரத்தில் ${formatNum(input.next6hRainMm, 'மிமீ', 'கிடைக்கவில்லை')}, அடுத்த 24 மணி நேரத்தில் ${formatNum(input.next24hRainMm, 'மிமீ', 'கிடைக்கவில்லை')}.`
      : 'மழை முன்னறிவிப்புத் தரவு தற்போது கிடைக்கவில்லை.',
  );
  rainfallPartsTa.push(
    input.historical24hRainMm !== null || input.historical48hRainMm !== null
      ? `சமீபத்திய மழை வரலாறு: கடந்த 24 மணி நேரத்தில் ${formatNum(input.historical24hRainMm, 'மிமீ', 'கிடைக்கவில்லை')}, 48 மணி நேரத்தில் ${formatNum(input.historical48hRainMm, 'மிமீ', 'கிடைக்கவில்லை')}.`
      : 'சமீபத்திய மழை வரலாறு கிடைக்கவில்லை.',
  );

  const potentialConcernsEn =
    level === 'HIGH'
      ? [
          'Rapid surface runoff through steep gullies, roadside drains, and low-lying hill crossings.',
          'Localized waterlogging or debris flow along ghat roads and valley bridges.',
          'Reduced visibility and slippery road surfaces during intense rain bursts.',
        ]
      : level === 'MEDIUM'
        ? [
            'Short-lived water accumulation near roadside culverts, streams, and valley bends.',
            'Saturated soils on slopes if forecast rain intensifies or persists.',
            'Slower travel and minor drainage overflow on narrow hill roads.',
          ]
        : [
            'Sudden localized downpours are still possible in hilly terrain with little warning.',
            'Residual dampness or runoff near streams if recent rain has fallen upstream.',
          ];

  const potentialConcernsTa =
    level === 'HIGH'
      ? [
          'செங்குத்தான சரிவுகள், சாலையோர வடிகால்கள் மற்றும் தாழ்வான பாலங்களில் வேகமான நீர்வரத்து ஏற்படலாம்.',
          'மலைப்பாதைகளில் நீர் தேக்கம் மற்றும் மண்/கல் சரிவு அபாயம் உள்ளது.',
          'கனமழையின்போது பார்வைத்திறன் குறைந்து சாலைகள் வழுக்கலாக மாறலாம்.',
        ]
      : level === 'MEDIUM'
        ? [
            'சாலையோர வடிகால்கள் மற்றும் பள்ளத்தாக்கு வளைவுகளில் தற்காலிக நீர் தேக்கம் ஏற்படலாம்.',
            'மழை தொடர்ந்தால் மண் ஈரப்பதம் அதிகரித்து நீர்வரத்து வேகமடையலாம்.',
          ]
        : [
            'மலைப்பகுதிகளில் திடீர் உள்ளூர் மழை எந்த நேரமும் பெய்யக்கூடும்.',
            'மேல் பகுதியில் மழை பெய்தால் ஓடைகளுக்கு அருகில் நீர்வரத்து மாறலாம்.',
          ];

  const precautionsEn =
    level === 'HIGH'
      ? [
          'Avoid streams, riverbanks, waterfalls, and low-lying causeways until conditions improve.',
          'Postpone non-essential travel on steep ghat roads and monitor official IMD/local advisories.',
          'Keep phones charged, emergency numbers handy (112 / 1077), and move to higher ground if water rises.',
          'Do not drive or walk through moving floodwater or debris-covered roads.',
        ]
      : level === 'MEDIUM'
        ? [
            'Stay cautious near hill streams, drainage channels, and steep road embankments.',
            'Plan travel with extra buffer time and verify alternate higher-ground routes before leaving.',
            'Watch for rapidly darkening clouds or rising runoff along roadside ditches.',
          ]
        : [
            'Continue checking weather forecasts before hiking, sightseeing, or traveling through hill passes.',
            'Avoid camping or parking directly inside dry stream beds or drainage paths.',
            'Keep emergency contacts (112 / 1077) saved when moving across hilly terrain.',
          ];

  const precautionsTa =
    level === 'HIGH'
      ? [
          'ஓடைகள், ஆற்றங்கரைகள், அருவிகள் மற்றும் தாழ்வான பாலங்களைத் தவிர்க்கவும்.',
          'அவசியமற்ற மலைப்பாதை பயணங்களை ஒத்திவைத்து அதிகாரப்பூர்வ IMD மற்றும் உள்ளூர் எச்சரிக்கைகளைப் பின்பற்றவும்.',
          'தொலைபேசியை சார்ஜ் செய்து, அவசர எண்களை (112 / 1077) தயாராக வைத்திருக்கவும்; நீர் உயர்ந்தால் உயரமான இடத்திற்குச் செல்லவும்.',
          'ஓடும் வெள்ளநீர் வழியாக வாகனத்தையோ நடையையோ செலுத்த வேண்டாம்.',
        ]
      : level === 'MEDIUM'
        ? [
            'மலை ஓடைகள், வடிகால்கள் மற்றும் செங்குத்தான சாலை ஓரங்களில் எச்சரிக்கையாக இருக்கவும்.',
            'பயணத்திற்கு முன் வானிலையை சரிபார்த்து மாற்று உயரமான வழிகளைத் தெரிந்துகொள்ளவும்.',
            'திடீர் கருமேகங்கள் அல்லது சாலையோர நீர்வரத்து அதிகரிப்பைக் கவனிக்கவும்.',
          ]
        : [
            'மலைப்பயணம் அல்லது நடைபயணத்திற்கு முன் வானிலை முன்னறிவிப்பைத் தொடர்ந்து சரிபார்க்கவும்.',
            'உலர்ந்த ஓடைப் பாதைகள் அல்லது வடிகால் பகுதிகளில் வாகனங்களை நிறுத்தவோ தங்கவோ வேண்டாம்.',
            'அவசர உதவி எண்களை (112 / 1077) எப்போதும் சேமித்து வைத்திருக்கவும்.',
          ];

  const nextCheckEn =
    level === 'HIGH'
      ? 'Check for updated forecasts and local official warnings every 15–30 minutes while heavy rain persists.'
      : level === 'MEDIUM'
        ? 'Check for updated weather and risk estimates every 1–2 hours, and immediately before hill travel.'
        : 'Check for updated forecasts every 3–6 hours, or sooner if rain develops or you plan to travel.';

  const nextCheckTa =
    level === 'HIGH'
      ? 'கனமழை தொடரும் வரை ஒவ்வொரு 15–30 நிமிடங்களுக்கும் புதுப்பிக்கப்பட்ட முன்னறிவிப்பு மற்றும் அதிகாரப்பூர்வ எச்சரிக்கைகளைச் சரிபார்க்கவும்.'
      : level === 'MEDIUM'
        ? 'ஒவ்வொரு 1–2 மணி நேரத்திற்கும், மற்றும் மலைப்பயணத்திற்கு முன்பும் புதுப்பிப்புகளைச் சரிபார்க்கவும்.'
        : 'ஒவ்வொரு 3–6 மணி நேரத்திற்கும் அல்லது மழை தொடங்கும்போது முன்னறிவிப்புகளைச் சரிபார்க்கவும்.';

  const freshnessNoteEn =
    freshness === 'simulated'
      ? 'Weather inputs are simulated demonstration data (not live readings).'
      : freshness === 'stale'
        ? 'Weather data is more than 2 hours old — refresh the dashboard for newer inputs.'
        : freshness === 'unknown'
          ? 'Data timestamp is unavailable, so freshness cannot be verified.'
          : 'Weather source: Open-Meteo live forecast API.';

  const missingNoteEn = missingEn.length ? ` Missing inputs: ${missingEn.join(', ')}.` : '';
  const missingNoteTa = missingTa.length ? ` கிடைக்காத தரவுகள்: ${missingTa.join(', ')}.` : '';

  const fallbackNotice = fallbackReason ? getFallbackNotices(fallbackReason) : undefined;

  return {
    headlineEn,
    headlineTa,
    explanationEn,
    explanationTa,
    rainfallSummaryEn: rainfallPartsEn.join(' '),
    rainfallSummaryTa: rainfallPartsTa.join(' '),
    keyTriggersEn,
    keyTriggersTa,
    potentialConcernsEn,
    potentialConcernsTa,
    precautionsEn,
    precautionsTa,
    nextCheckEn,
    nextCheckTa,
    confidenceNoteEn: `Software-based estimate explaining the calculated score — not scientifically validated and not an official flood warning. ${freshnessNoteEn}${missingNoteEn}`,
    confidenceNoteTa: `கணக்கிடப்பட்ட மதிப்பெண்ணை விளக்கும் மென்பொருள் மதிப்பீடு மட்டுமே — இது அதிகாரப்பூர்வ வெள்ள எச்சரிக்கை அல்ல.${missingNoteTa}`,
    generationSource: 'local',
    providerLabel: 'Local Rule-Based Engine',
    fallbackReason,
    fallbackNoticeEn: fallbackNotice?.en,
    fallbackNoticeTa: fallbackNotice?.ta,
    riskScore: input.riskScore,
    riskLevel: input.riskLevel,
    dataSource: input.weatherSource,
    weatherFetchedAt: input.weatherFetchedAt,
    dataFreshness: freshness,
    missingDataEn: missingEn,
    missingDataTa: missingTa,
    generatedAt: new Date().toISOString(),
  };
}

export async function generateFloodRiskExplanation(
  input: FloodExplanationInput,
): Promise<AiRiskExplanationResult> {
  const { freshness, missingEn, missingTa } = evaluateDataStatus(input);
  const groqAttempt = await callGroqChatCompletions(input, freshness, missingEn);

  if (!groqAttempt.ok) {
    return generateLocalExplanation(input, groqAttempt.reason);
  }

  const parsed = parseAndValidateGroqJson(groqAttempt.content);
  if (!parsed) {
    return generateLocalExplanation(input, 'invalid_response');
  }

  return {
    ...parsed,
    generationSource: 'groq',
    providerLabel: 'GroqCloud AI',
    modelUsed: groqAttempt.model,
    riskScore: input.riskScore,
    riskLevel: input.riskLevel,
    dataSource: input.weatherSource,
    weatherFetchedAt: input.weatherFetchedAt,
    dataFreshness: freshness,
    missingDataEn: missingEn,
    missingDataTa: missingTa,
    generatedAt: new Date().toISOString(),
  };
}
