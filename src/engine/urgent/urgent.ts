import type { UrgentRow } from './types';

/* ---------------- dates (YYYY-MM-DD, no time zone surprises) ---------------- */

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const utc = (k: string) => Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10)));
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Today's date where the campaigns run (DV360 end dates are Australian). */
export function todayIn(timeZone = 'Australia/Sydney', now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
export const addDays = (k: string, n: number) => iso(utc(k) + n * 86_400_000);
export const daysBetween = (from: string, to: string) => Math.round((utc(to) - utc(from)) / 86_400_000);
export const weekday = (k: string) => WD[new Date(utc(k)).getUTCDay()] ?? '';
export const dayMonth = (k: string) => `${Number(k.slice(8, 10))} ${MN[Number(k.slice(5, 7)) - 1] ?? ''}`;
/** "Tue 22 Dec" */
export const dayLabel = (k: string) => `${weekday(k)} ${dayMonth(k)}`;
/** "21 Dec 2026" */
export const longDate = (k: string) => `${dayMonth(k)} ${k.slice(0, 4)}`;

/** The sheet's "22 Dec 2026 20:23" or the Log's "2026-12-22 20:23" -> "22 Dec, 8:23 pm". Unknown shapes come back as they are. */
export function prettyUpdated(raw: string): string {
  const named = /^(\d{1,2}) ([A-Za-z]{3})[a-z]* \d{4},? (\d{1,2}):(\d{2})/.exec(raw);
  const isoLike = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/.exec(raw);
  const parts = named
    ? { day: `${Number(named[1])} ${(named[2] ?? '').charAt(0).toUpperCase()}${(named[2] ?? '').slice(1, 3).toLowerCase()}`, h: Number(named[3]), m: named[4] ?? '00' }
    : isoLike
      ? { day: dayMonth(`${isoLike[1]}-${isoLike[2]}-${isoLike[3]}`), h: Number(isoLike[4]), m: isoLike[5] ?? '00' }
      : null;
  if (!parts || parts.h > 23) return raw;
  return `${parts.day}, ${parts.h % 12 || 12}:${parts.m} ${parts.h < 12 ? 'am' : 'pm'}`;
}

/* ---------------- the numbers ---------------- */

export type Status = 'push' | 'met';

export interface Calc {
  /** 0 = ends today, 1 = tomorrow, negative = already ended. */
  readonly daysLeft: number;
  /** Delivery days left, today included (clicks are counted up to yesterday). */
  readonly days: number;
  readonly remaining: number | null;
  readonly perDay: number | null;
  readonly delivered: number | null;
  readonly status: Status | null;
}

export function calc(r: UrgentRow, today: string): Calc {
  const daysLeft = daysBetween(today, r.end);
  const days = Math.max(1, daysLeft + 1);
  if (r.target == null) return { daysLeft, days, remaining: null, perDay: null, delivered: null, status: null };
  const remaining = Math.max(0, r.target - r.clicks);
  return {
    daysLeft,
    days,
    remaining,
    perDay: remaining ? Math.ceil(remaining / days) : 0,
    delivered: r.clicks / r.target,
    status: remaining ? 'push' : 'met',
  };
}

/** 0 = today (red), 1 = tomorrow or the day after (orange), 2 = later (blue). */
export const urgency = (daysLeft: number) => (daysLeft <= 0 ? 0 : daysLeft <= 2 ? 1 : 2);
export const whenText = (daysLeft: number) => (daysLeft === 0 ? 'Ends today' : daysLeft === 1 ? 'Ends tomorrow' : `In ${daysLeft} days`);

/** Splits the sheet's rows by today's date: ones still running, and ones the sheet still lists after they ended. */
export function splitByToday(rows: readonly UrgentRow[], today: string): { live: UrgentRow[]; ended: UrgentRow[] } {
  const live: UrgentRow[] = [];
  const ended: UrgentRow[] = [];
  for (const r of rows) (daysBetween(today, r.end) < 0 ? ended : live).push(r);
  return { live, ended };
}
