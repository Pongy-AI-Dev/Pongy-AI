export const REASONING_MODES = Object.freeze([
  'auto', 'low', 'medium', 'high', 'extra_high', 'ultra', 'max', 'persistent'
]);

export const REASONING_FACTORS = Object.freeze({
  off: 1,
  low: 1,
  medium: 1.2,
  high: 1.5,
  extra_high: 2,
  ultra: 3,
  max: 5,
  persistent: 0.5
});

export const SPEED_MULTIPLIERS = Object.freeze([1, 1.5, 2, 3]);

const LEGACY_MODES = Object.freeze({
  middle: 'medium',
  extra: 'max',
  balanced: 'medium',
  fast: 'low',
  deep: 'high',
  maximum: 'max',
  reasoning: 'high',
  none: 'off'
});

export function normalizeReasoningMode(value, fallback = 'auto') {
  const mode = typeof value === 'string' ? value.trim().toLowerCase() : '';
  const migrated = LEGACY_MODES[mode] || mode;
  return REASONING_MODES.includes(migrated) || migrated === 'off' ? migrated : fallback;
}

export function normalizeSpeedMultiplier(value) {
  const parsed = Number(value);
  return SPEED_MULTIPLIERS.find(candidate => candidate === parsed) || 1;
}

// Auto is intentionally a bounded task-fit heuristic, not a claim that the model
// can perfectly assess difficulty. The chosen value is sent to the provider and
// included in the server's reasoning event so the UI can show the decision.
export function resolveAutoReasoning({ text = '', profile = 'general', attachments = 0, hasTools = false } = {}) {
  const value = String(text || '').slice(0, 12000);
  const length = value.length;
  const fileOrMedia = Number(attachments) > 0;
  const coding = profile === 'coding' || /\x60\x60\x60|\b(?:debug|implement|refactor|architecture|security audit|code review|migration)\b|\b(?:код|программ|отлад|рефактор|архитектур|аудит|миграц)/iu.test(value);
  const deepResearch = /\b(?:investigate|verify|audit|cross-check|deep research|multi-step|comprehensive|due diligence|source review)\b|\b(?:исследуй глубоко|проверь источники|сверь источники|аудит|комплексн|многоэтапн|перепроверь)/iu.test(value);
  const research = /\b(?:research|sources|literature review)\b|\b(?:исследован|источники|обзор литературы)/iu.test(value);
  const structured = /\b(?:spreadsheet|workbook|presentation|slides|document|video|transcript|multiple files)\b|\b(?:таблиц|презентац|документ|видео|расшифров|несколько файлов)/iu.test(value);
  if ((coding && (length > 900 || fileOrMedia || hasTools)) ||
      (deepResearch && (length > 1200 || fileOrMedia)) ||
      (structured && fileOrMedia && length > 500) ||
      length > 5500) return 'ultra';
  if (coding || deepResearch || (research && (length > 900 || fileOrMedia)) ||
      (structured && fileOrMedia) || length > 1800 || hasTools) return 'extra_high';
  if (research || fileOrMedia || length > 550 || profile === 'complex' ||
      /\b(?:step by step|plan|analy[sz]e|evaluate|calculate|reason)\b|\b(?:объясни почему|по шагам|составь план|проанализируй|оцени|рассчитай|обоснуй)/iu.test(value)) return 'high';
  if (length < 100 && !/[?？].*[?？]/u.test(value)) return 'low';
  return 'medium';
}

export function resolveReasoningChoice({
  mode = 'auto',
  smart = true,
  agent = 'standard',
  developer = false,
  plusActive = false,
  persistentAvailable = false,
  speedMultiplier = 1,
  text = '',
  profile = 'general',
  attachments = 0,
  hasTools = false
} = {}) {
  const requestedMode = normalizeReasoningMode(mode);
  const speed = normalizeSpeedMultiplier(speedMultiplier);
  if (!smart) {
    return Object.freeze({
      ok: true, requestedMode, mode: 'off', level: 'off', speedMultiplier: speed,
      reasoningFactor: REASONING_FACTORS.off, modelFactor: agent === 'plasmon' ? 0.1 : agent === 'extra' ? 1.5 : 1,
      quotaMultiplier: agent === 'plasmon' ? 0.1 : agent === 'extra' ? 1.5 : 1
    });
  }
  if (requestedMode === 'max' && (agent !== 'extra' || plusActive !== true)) {
    return Object.freeze({ ok: false, code: 'PLUS_REASONING_REQUIRED' });
  }
  if (requestedMode === 'persistent' && (agent !== 'plasmon' || developer !== true)) {
    return Object.freeze({ ok: false, code: 'DEVELOPER_REASONING_REQUIRED' });
  }
  if (requestedMode === 'persistent' && persistentAvailable !== true) {
    return Object.freeze({ ok: false, code: 'PERSISTENT_RUNTIME_UNAVAILABLE' });
  }
  const level = requestedMode === 'auto'
    ? resolveAutoReasoning({ text, profile, attachments, hasTools })
    : requestedMode;
  const reasoningFactor = REASONING_FACTORS[level] ?? REASONING_FACTORS.medium;
  const modelFactor = agent === 'plasmon' ? 0.1 : agent === 'extra' ? 1.5 : 1;
  return Object.freeze({
    ok: true, requestedMode, mode: requestedMode, level, speedMultiplier: speed,
    reasoningFactor, modelFactor,
    quotaMultiplier: Math.round(reasoningFactor * modelFactor * 1000) / 1000
  });
}
