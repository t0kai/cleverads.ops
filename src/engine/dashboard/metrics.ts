import type { DashRow } from './types';

/* ---------------- formatting ---------------- */

export const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const mi = (k: string) => Number(k.slice(5)) - 1;
export const mLabel = (k: string) => `${MN[mi(k)]} ${k.slice(0, 4)}`;
export const mShort = (k: string) => `${MN[mi(k)]} ${k.slice(2, 4)}`;

const ok = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);
export const money = (v: number | null | undefined, d = 2) =>
  ok(v) ? 'A$' + v.toLocaleString('en-AU', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—';
export const num = (v: number | null | undefined) => (ok(v) ? Math.round(v).toLocaleString('en-AU') : '—');
export const pct = (v: number | null | undefined, d = 2) => (ok(v) ? (v * 100).toFixed(d) + '%' : '—');
/** Short form for tight spaces: 348.4M, A$596k. */
export function compact(v: number | null | undefined, currency = false): string {
  if (!ok(v)) return '—';
  const a = Math.abs(v);
  const p = currency ? 'A$' : '';
  if (a >= 1e9) return p + (v / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return p + (v / 1e6).toFixed(a >= 1e8 ? 1 : 2) + 'M';
  if (a >= 1e4) return p + (v / 1e3).toFixed(a >= 1e5 ? 0 : 1) + 'k';
  return currency ? money(v, 0) : num(v);
}
/** Relative change from a to b, or null when it cannot be worked out. */
export const chg = (a: number | null | undefined, b: number | null | undefined) => (ok(a) && ok(b) && a !== 0 ? (b - a) / a : null);

/** Axis ticks from lo to hi on round steps. */
export function niceTicks(lo: number, hi: number, n = 4): number[] {
  const span = hi - lo || 1;
  const step0 = span / n;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * mag).find((s) => span / s <= n) ?? step0;
  const out: number[] = [];
  // The last tick always reaches hi, so the tallest bar never pokes out of its panel.
  for (let v = Math.floor(lo / step) * step; out.length < 50; v += step) {
    out.push(Number(v.toFixed(6)));
    if (v >= hi - 1e-9) break;
  }
  return out;
}

/* ---------------- money maths ---------------- */

export type Basis = 'total' | 'mediadv' | 'media' | 'fs';
export const BASIS_LABEL: Record<Basis, string> = { total: 'Total cost', mediadv: 'Media + DV cost', media: 'Media cost', fs: 'FS fee' };

export function cost(r: DashRow, b: Basis = 'total'): number {
  if (b === 'total') return r.total;
  if (b === 'mediadv') return r.media + r.dv;
  if (b === 'media') return r.media;
  return r.fs;
}

/** Brand buy: sold on impressions, so its implied CPC (above A$2) would swing eCPC. */
export const BRAND_CPC = 2;
export const isBrand = (r: DashRow) => r.clicks === 0 || r.total / r.clicks > BRAND_CPC;

export interface Agg {
  readonly impr: number;
  readonly clicks: number;
  readonly cost: number;
  /** Cost and clicks behind eCPC (brand buys out when the switch is on). */
  readonly cpcCost: number;
  readonly cpcClicks: number;
  readonly media: number;
  readonly dv: number;
  readonly fs: number;
  readonly total: number;
  readonly cpm: number | null;
  readonly cpc: number | null;
  readonly ctr: number | null;
}

export function agg(rows: readonly DashRow[], basis: Basis = 'total', leaveBrandOut = true): Agg {
  let impr = 0, clicks = 0, c = 0, cpcCost = 0, cpcClicks = 0, media = 0, dv = 0, fs = 0, total = 0;
  for (const r of rows) {
    impr += r.impressions;
    clicks += r.clicks;
    c += cost(r, basis);
    media += r.media;
    dv += r.dv;
    fs += r.fs;
    total += r.total;
    if (!(leaveBrandOut && isBrand(r))) {
      cpcClicks += r.clicks;
      cpcCost += cost(r, basis);
    }
  }
  return {
    impr, clicks, cost: c, cpcCost, cpcClicks, media, dv, fs, total,
    cpm: impr ? (c / impr) * 1000 : null,
    cpc: cpcClicks ? cpcCost / cpcClicks : null,
    ctr: impr ? clicks / impr : null,
  };
}

/* ---------------- months & periods ---------------- */

export const mk = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`;
export function shiftM(k: string, n: number): string {
  let y = Number(k.slice(0, 4));
  let m = Number(k.slice(5)) - 1 + n;
  y += Math.floor(m / 12);
  m = ((m % 12) + 12) % 12;
  return mk(y, m + 1);
}
/** Every month from a to b (inclusive), even ones with no data. */
export function monthSpan(from: string, to: string): string[] {
  const out: string[] = [];
  for (let k = from; k <= to && out.length < 600; k = shiftM(k, 1)) out.push(k);
  return out;
}

export interface Period {
  readonly from: string;
  readonly to: string;
}
export type PeriodType = 'month' | 'quarter' | 'year' | 'range';

export const monthsIn = (p: Period) => monthSpan(p.from, p.to);
export function spanOf(type: Exclude<PeriodType, 'range'>, y: number, v = 1): Period {
  if (type === 'month') return { from: mk(y, v), to: mk(y, v) };
  if (type === 'quarter') return { from: mk(y, v * 3 - 2), to: mk(y, v * 3) };
  return { from: mk(y, 1), to: mk(y, 12) };
}
export function pLabel(p: Period, type: PeriodType): string {
  const y = p.from.slice(0, 4);
  if (type === 'month') return mLabel(p.from);
  if (type === 'quarter') return `Q${Math.ceil(Number(p.from.slice(5)) / 3)} ${y}`;
  if (type === 'year') return y;
  return p.from === p.to ? mLabel(p.from) : `${mShort(p.from)} – ${mShort(p.to)}`;
}
export function pSub(p: Period, type: PeriodType): string {
  if (type === 'quarter') return `${MN[mi(p.from)]} – ${MN[mi(p.to)]}`;
  if (type === 'year') return 'Jan – Dec';
  if (type === 'range') return `${monthsIn(p).length} months`;
  return 'One month';
}
const inP = (r: DashRow, p: Period) => r.month >= p.from && r.month <= p.to;
export const rowsIn = (rows: readonly DashRow[], p: Period, pick: (r: DashRow) => boolean = () => true) => rows.filter((r) => pick(r) && inP(r, p));

/** Sensible A and B for a comparison type, anchored on the latest month with data. */
export function defaultsFor(type: PeriodType, last: string): { a: Period; b: Period } {
  const y = Number(last.slice(0, 4));
  const m = Number(last.slice(5));
  if (type === 'month') return { b: { from: last, to: last }, a: { from: shiftM(last, -12), to: shiftM(last, -12) } };
  if (type === 'quarter') {
    // Latest full quarter.
    let q = Math.floor(m / 3);
    let yy = y;
    if (!q) {
      q = 4;
      yy--;
    }
    return { b: spanOf('quarter', yy, q), a: spanOf('quarter', yy - 1, q) };
  }
  if (type === 'year') return { b: spanOf('year', y), a: spanOf('year', y - 1) };
  return { b: { from: shiftM(last, -5), to: last }, a: { from: shiftM(last, -11), to: shiftM(last, -6) } };
}

export const QUICK_PICKS: readonly { label: string; pick: (last: string) => { type: PeriodType; a: Period; b: Period } }[] = [
  { label: 'Latest month vs same month last year', pick: (l) => ({ type: 'month', ...defaultsFor('month', l) }) },
  { label: 'Latest full quarter vs a year earlier', pick: (l) => ({ type: 'quarter', ...defaultsFor('quarter', l) }) },
  {
    label: 'Latest full quarter vs the one before',
    pick: (l) => {
      const { b } = defaultsFor('quarter', l);
      return { type: 'quarter', b, a: { from: shiftM(b.from, -3), to: shiftM(b.to, -3) } };
    },
  },
  { label: 'This year vs last year', pick: (l) => ({ type: 'year', ...defaultsFor('year', l) }) },
  { label: 'Last 6 months vs the 6 before', pick: (l) => ({ type: 'range', ...defaultsFor('range', l) }) },
];

/* ---------------- comparison verdict ---------------- */

export type VerdictKind = 'good' | 'bad' | 'mix' | 'none';
const up = (v: number) => v > 0.005;
const dn = (v: number) => v < -0.005;

export function verdict(cm: number | null, cc: number | null, each: boolean, nA: string, nB: string): { kind: VerdictKind; head: string } {
  if (cm == null || cc == null) return { kind: 'none', head: 'Not enough data to compare' };
  if (each) {
    if (dn(cm) && dn(cc)) return { kind: 'good', head: `${nB} is cheaper than ${nA}` };
    if (up(cm) && up(cc)) return { kind: 'bad', head: `${nB} costs more than ${nA}` };
    if (!up(cm) && !up(cc)) return { kind: 'good', head: `${nB} costs about the same or less` };
    return { kind: 'mix', head: up(cm) ? `${nB}: impressions cost more, clicks cost less` : `${nB}: clicks cost more, impressions cost less` };
  }
  if (dn(cm) && dn(cc)) return { kind: 'good', head: 'Cheaper than before' };
  if (up(cm) && up(cc)) return { kind: 'bad', head: 'More expensive than before' };
  if (!up(cm) && !up(cc)) return { kind: 'good', head: 'About the same or cheaper' };
  return { kind: 'mix', head: up(cm) ? 'Impressions cost more, clicks cost less' : 'Clicks cost more, impressions cost less' };
}

/* ---------------- per advertiser ---------------- */

export interface AdvChange {
  readonly adv: string;
  readonly inA: boolean;
  readonly inB: boolean;
  readonly cpmA: number | null;
  readonly cpmB: number | null;
  readonly cpcA: number | null;
  readonly cpcB: number | null;
  readonly spendB: number;
}

export function perAdvertiser(advs: readonly string[], ra: readonly DashRow[], rb: readonly DashRow[], basis: Basis, leaveBrandOut: boolean): AdvChange[] {
  return advs.map((a) => {
    const xa = ra.filter((r) => r.advertiser === a);
    const xb = rb.filter((r) => r.advertiser === a);
    const x = agg(xa, basis, leaveBrandOut);
    const y = agg(xb, basis, leaveBrandOut);
    return {
      adv: a,
      inA: xa.length > 0,
      inB: xb.length > 0,
      cpmA: xa.length ? x.cpm : null,
      cpmB: xb.length ? y.cpm : null,
      cpcA: xa.length ? x.cpc : null,
      cpcB: xb.length ? y.cpc : null,
      spendB: y.total,
    };
  });
}

/* ---------------- what's in the sheet ---------------- */

export interface Coverage {
  readonly advertiser: string;
  readonly first: string;
  readonly last: string;
  readonly months: number;
  /** Months between first and last with no row. */
  readonly gaps: readonly string[];
}

export function coverage(rows: readonly DashRow[]): Coverage[] {
  const by = new Map<string, Set<string>>();
  for (const r of rows) {
    const s = by.get(r.advertiser) ?? new Set<string>();
    s.add(r.month);
    by.set(r.advertiser, s);
  }
  return [...by.entries()]
    .map(([advertiser, set]) => {
      const ms = [...set].sort();
      const first = ms[0] ?? '';
      const last = ms[ms.length - 1] ?? first;
      return { advertiser, first, last, months: ms.length, gaps: monthSpan(first, last).filter((m) => !set.has(m)) };
    })
    .sort((a, b) => a.advertiser.localeCompare(b.advertiser));
}

/* ---------------- CSV export ---------------- */

const csvCell = (v: string | number) => {
  // A text cell starting with = + - @ would run as a formula in Excel, so it gets a leading quote.
  const s = typeof v === 'string' && /^[=+\-@]/.test(v) ? `'${v}` : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** Same columns as the sheet, so an export can be pasted back if ever needed. */
export function rowsToCsv(rows: readonly DashRow[]): string {
  const head = ['Advertiser', 'Year', 'Month', 'Impressions', 'Clicks', 'Media Cost (AUD)', 'DV Cost', 'FS cost', 'Total Cost', 'Total eCPM', 'Total eCPC'];
  const body = rows.map((r) => [
    r.advertiser, r.month.slice(0, 4), r.month.replace('-', '/'), r.impressions, r.clicks,
    r.media.toFixed(2), r.dv.toFixed(2), r.fs.toFixed(2), r.total.toFixed(2),
    r.impressions ? ((r.total / r.impressions) * 1000).toFixed(4) : '', r.clicks ? (r.total / r.clicks).toFixed(4) : '',
  ]);
  return [head, ...body].map((line) => line.map(csvCell).join(',')).join('\r\n');
}
