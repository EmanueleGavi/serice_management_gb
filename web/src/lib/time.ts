/** Date/time helpers (Italian UI, ISO values for the API). */

export const pad = (n: number) => String(n).padStart(2, "0");

/** Local date as yyyy-MM-dd (not UTC!). */
export function isoDate(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return isoDate(new Date(y, m - 1, d + days));
}

/** "9", "9.30", "09:30" -> "09:30"; null when invalid. */
export function clock(text: string): string | null {
  const m = /^(\d{1,2})(?:[:.](\d{2}))?$/.exec(text.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  return h <= 23 && min <= 59 ? `${pad(h)}:${pad(min)}` : null;
}

/** Minutes between two clock times; null when the end is not after the start. */
export function between(start: string, end: string): number | null {
  const s = clock(start);
  const e = clock(end);
  if (!s || !e) return null;
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const diff = toMin(e) - toMin(s);
  return diff > 0 ? diff : null;
}

/** "3:30", "3.30", "3,5", "3" -> minutes; null when invalid. */
export function parseDuration(text: string): number | null {
  const t = text.trim();
  let m = /^(\d{1,2})[:.](\d{2})$/.exec(t);
  if (m) return Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : null;
  m = /^(\d{1,2})(?:,(\d+))?$/.exec(t);
  if (m) return Number(m[1]) * 60 + Math.round(Number(`0.${m[2] ?? 0}`) * 60);
  return null;
}

export const formatMinutes = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("it-IT", opts);
const shortFmt = fmt({ weekday: "short", day: "numeric", month: "short" });
const longFmt = fmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" });

const toDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};

export const formatShort = (iso: string) => shortFmt.format(toDate(iso));
export const formatLong = (iso: string) => longFmt.format(toDate(iso));
export const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Monday-Friday days between two ISO dates, inclusive. */
export function workingDays(from: string, to: string): number {
  let n = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const day = toDate(d).getDay();
    if (day !== 0 && day !== 6) n++;
  }
  return n;
}
