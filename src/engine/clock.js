// Story time is seconds after 6 PM. The night ends at midnight.
export const NIGHT = 6 * 3600;

export function at(clock) {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(clock);
  if (!m) throw new Error(`Bad clock time "${clock}"`);
  const hour = +m[1], min = +m[2], sec = +(m[3] ?? 0);
  if (hour < 6 || hour > 12 || min > 59 || sec > 59) throw new Error(`"${clock}" is outside 6:00-12:00`);
  const t = (hour - 6) * 3600 + min * 60 + sec;
  if (t > NIGHT) throw new Error(`"${clock}" is after midnight`);
  return t;
}

export function clockText(t, seconds = false) {
  const s = Math.max(0, Math.min(NIGHT, Math.floor(t)));
  const h = 6 + Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  const pad = (n) => String(n).padStart(2, '0');
  return `${h}:${pad(m)}${seconds ? ':' + pad(s % 60) : ''} ${h === 12 ? 'AM' : 'PM'}`;
}

export const BLACKOUT = { from: at('9:47:00'), to: at('9:48:30') };
export const isBlackout = (t) => t >= BLACKOUT.from && t < BLACKOUT.to;
