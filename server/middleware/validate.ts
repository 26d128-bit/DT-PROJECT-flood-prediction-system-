export function parseFiniteCoord(val: unknown, min: number, max: number): number | null {
  const num = typeof val === 'string' ? Number(val) : typeof val === 'number' ? val : NaN;
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
}

export function sanitizeText(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, maxLen);
}

export function isValidLocationId(val: unknown): val is string {
  return typeof val === 'string' && /^[a-zA-Z0-9_\-]{1,64}$/.test(val);
}

export function clampNumber(val: unknown, fallback: number, min: number, max: number): number {
  const num = typeof val === 'number' ? val : typeof val === 'string' ? Number(val) : NaN;
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}
