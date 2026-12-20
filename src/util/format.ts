/** Zeit als „1:05,3“ */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds)) return '–';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${fmt1(s).padStart(4, '0')}`;
}

/** Zahl mit einer Nachkommastelle, deutsch mit Komma (1,5) */
export function fmt1(v: number): string {
  return v.toFixed(1).replace('.', ',');
}

/** Zeitraffer-Faktor als „1,5×“ */
export const fmtFactor = (v: number) => `${String(v).replace('.', ',')}×`;
