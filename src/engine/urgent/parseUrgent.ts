import type { UrgentRow, UrgentWarning } from './types';

/**
 * Reads the "Campaigns End Date - dashboard data" sheet (Sheets API, UNFORMATTED_VALUE).
 * Columns are found by their heading, so their order does not matter. A bad row is skipped with
 * a warning and never stops the rest from loading.
 */

export class UrgentSheetError extends Error {}

export const MAX_ROWS = 5_000;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const text = (v: unknown): string => (v == null ? '' : String(v).trim());
const two = (n: number) => String(n).padStart(2, '0');
const key = (advertiser: string, campaign: string) => `${advertiser.toLowerCase()}|${campaign.toLowerCase()}`;

/** "2,038", 2038, "" -> number. Empty -> null. Anything else -> NaN. */
export function toCount(v: unknown): number | null {
  if (typeof v === 'number') return v;
  const t = text(v).replace(/[,\s]/g, '');
  if (t === '' || t === '-' || t === '—') return null;
  return /^-?\d*\.?\d+$/.test(t) ? Number(t) : Number.NaN;
}

function validDate(y: number, m: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (y < 2000 || y > 2100 || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${two(m)}-${two(d)}`;
}

/** Accepts 22 Dec 2026, 22-Dec-2026, 22/12/2026, 2026-12-22, or a Sheets date serial. */
export function toDate(v: unknown): string | null {
  if (typeof v === 'number') {
    if (v < 20_000 || v > 80_000) return null;
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86_400_000);
    return validDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  const t = text(v).toLowerCase();
  const named = /^(\d{1,2})[\s-]+([a-z]{3})[a-z]*\.?[\s-]+(\d{4})$/.exec(t);
  if (named) {
    const [, d = '', mon = '', y = ''] = named;
    const m = MONTHS.indexOf(mon) + 1;
    return m ? validDate(+y, m, +d) : null;
  }
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  if (dmy) {
    const [, d = '', m = '', y = ''] = dmy;
    return validDate(+y, +m, +d);
  }
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  if (iso) {
    const [, y = '', m = '', d = ''] = iso;
    return validDate(+y, +m, +d);
  }
  return null;
}

type Values = readonly (readonly unknown[])[];

function findHeader(values: Values, needs: readonly RegExp[]): { row: number; cells: string[] } | null {
  for (let r = 0; r < Math.min(values.length, 10); r++) {
    const cells = (values[r] ?? []).map((c) => text(c).toLowerCase().replace(/\s+/g, ' '));
    if (needs.every((re) => cells.some((c) => re.test(c)))) return { row: r, cells };
  }
  return null;
}
const col = (cells: readonly string[], re: RegExp) => cells.findIndex((c) => re.test(c));

/** "Running Campaigns" tab -> how many names run under each campaign. Optional: an odd tab gives an empty map. */
export function parseNames(values: Values): Map<string, number> {
  const out = new Map<string, number>();
  const head = findHeader(values, [/^advertiser$/, /^campaign$/, /^names running$/]);
  if (!head) return out;
  const a = col(head.cells, /^advertiser$/);
  const c = col(head.cells, /^campaign$/);
  const n = col(head.cells, /^names running$/);
  for (let i = head.row + 1; i < values.length; i++) {
    const r = values[i] ?? [];
    const count = toCount(r[n]);
    if (text(r[a]) && text(r[c]) && count != null && Number.isInteger(count) && count > 0) out.set(key(text(r[a]), text(r[c])), count);
  }
  return out;
}

/** "Ending in 7 Days" tab -> rows. */
export function parseEnding(values: Values, names: Map<string, number> = new Map()): { rows: UrgentRow[]; warnings: UrgentWarning[] } {
  const head = findHeader(values, [/^advertiser$/, /^campaign$/]);
  if (!head) throw new UrgentSheetError('The "Ending in 7 Days" tab has no heading row with "Advertiser" and "Campaign".');
  const c = {
    advertiser: col(head.cells, /^advertiser$/),
    campaign: col(head.cells, /^campaign$/),
    end: col(head.cells, /^end date$/),
    clicks: col(head.cells, /^(total )?clicks$/),
    target: col(head.cells, /^click target$/),
  };
  const missing = [c.end < 0 ? 'End Date' : '', c.clicks < 0 ? 'Total Clicks' : ''].filter(Boolean);
  if (missing.length) throw new UrgentSheetError(`The "Ending in 7 Days" tab is missing: ${missing.join(', ')}.`);

  const rows: UrgentRow[] = [];
  const warnings: UrgentWarning[] = [];
  for (let i = head.row + 1; i < values.length; i++) {
    const r = values[i] ?? [];
    const row = i + 1;
    const advertiser = text(r[c.advertiser]);
    const campaign = text(r[c.campaign]);
    if (!advertiser && !campaign) continue;
    const who = `${advertiser || '(no advertiser)'} · ${campaign || '(no campaign)'}`;
    if (!advertiser || !campaign) {
      warnings.push({ row, message: `${who}: advertiser or campaign is empty, row skipped.` });
      continue;
    }
    const end = toDate(r[c.end]);
    if (!end) {
      warnings.push({ row, message: `${who}: end date "${text(r[c.end])}" is not a date, row skipped.` });
      continue;
    }
    const clicks = toCount(r[c.clicks]) ?? 0;
    if (!Number.isFinite(clicks) || clicks < 0) {
      warnings.push({ row, message: `${who}: Total Clicks "${text(r[c.clicks])}" is not a number, row skipped.` });
      continue;
    }
    let target = c.target < 0 ? null : toCount(r[c.target]);
    // 0 means "no target set yet", the same as an empty cell.
    if (target === 0) target = null;
    if (target != null && (!Number.isFinite(target) || target < 0)) {
      warnings.push({ row, message: `${who}: Click Target "${text(r[c.target])}" is not a positive number, so it is ignored.` });
      target = null;
    }
    rows.push({ advertiser, campaign, end, clicks, target, names: names.get(key(advertiser, campaign)) ?? 1 });
    if (rows.length >= MAX_ROWS) {
      warnings.push({ row, message: `Only the first ${MAX_ROWS.toLocaleString('en-AU')} rows are read.` });
      break;
    }
  }
  return { rows, warnings };
}

/**
 * When the data is from. The sheet's Dashboard tab says e.g.
 * "Updated 22 Dec 2026 20:23 | Report received 22 Dec 2026 20:20 | Clicks up to 21/12/2026".
 * Falls back to the newest OK line of the Log tab ("2026-12-22 20:23").
 */
export function parseStatus(dashboard: Values, log: Values = []): { dataAsOf: string | null; updatedAt: string | null } {
  let dataAsOf: string | null = null;
  let updatedAt: string | null = null;
  for (const r of dashboard.slice(0, 10)) {
    for (const cell of r) {
      const t = text(cell);
      const up = /updated\s+([^|]+?)\s*(\||$)/i.exec(t);
      const asOf = /clicks up to\s+([^|]+?)\s*(\||$)/i.exec(t);
      if (up?.[1]) updatedAt ??= up[1];
      if (asOf?.[1]) dataAsOf ??= toDate(asOf[1]);
    }
  }
  if (!updatedAt) {
    for (let i = log.length - 1; i >= 1; i--) {
      const r = log[i] ?? [];
      if (/^ok$/i.test(text(r[1])) && /^\d{4}-\d{2}-\d{2} \d{1,2}:\d{2}/.test(text(r[0]))) {
        updatedAt = text(r[0]);
        break;
      }
    }
  }
  return { dataAsOf, updatedAt };
}
