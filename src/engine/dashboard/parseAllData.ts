import type { DashRow, DashWarning } from './types';

/**
 * Reads the central sheet's "All Data" tab (Sheets API, UNFORMATTED_VALUE) into clean rows.
 * Columns are found by their heading, so their order does not matter. Headings are the old
 * dashboard's: Advertiser, Year, Month, Partner Currency, Impressions, Clicks,
 * Media Cost (Partner Currency), DV Cost, FS cost, Total Cost, Total eCPM, Total eCPC.
 * A bad row is skipped with a warning; it never stops the rest from loading.
 */

export class DashboardSheetError extends Error {}

export const MAX_ROWS = 20_000;

const HEADINGS = {
  advertiser: /^advertiser$/,
  year: /^year$/,
  month: /^month$/,
  impressions: /^impressions?$/,
  clicks: /^clicks?$/,
  media: /^media cost/,
  dv: /^dv cost/,
  fs: /^fs cost/,
  total: /^total cost/,
} as const;
type Field = keyof typeof HEADINGS;
const REQUIRED: readonly Field[] = ['advertiser', 'month', 'impressions', 'clicks', 'media'];
const LABEL: Record<Field, string> = {
  advertiser: 'Advertiser',
  year: 'Year',
  month: 'Month',
  impressions: 'Impressions',
  clicks: 'Clicks',
  media: 'Media Cost',
  dv: 'DV Cost',
  fs: 'FS cost',
  total: 'Total Cost',
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const text = (v: unknown): string => (v == null ? '' : String(v).trim());

/** "1,147", "A$12.25", 12.25, "" -> number. Empty -> 0. Anything else -> NaN. */
export function toNumber(v: unknown): number {
  if (typeof v === 'number') return v;
  const t = text(v).replace(/[A$£€,\s]|AUD|USD|GBP/gi, '');
  if (t === '' || t === '-') return 0;
  return /^-?\d*\.?\d+(e-?\d+)?$/i.test(t) ? Number(t) : Number.NaN;
}

const two = (n: number) => String(n).padStart(2, '0');
const valid = (y: number, m: number) => y >= 2000 && y <= 2100 && m >= 1 && m <= 12;

/** Google Sheets date serial (days since 1899-12-30) -> YYYY-MM. */
function serialToMonth(serial: number): string | null {
  const d = new Date(Date.UTC(1899, 11, 30) + Math.round(serial) * 86_400_000);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  return valid(y, m) ? `${y}-${two(m)}` : null;
}

/** Accepts 2024/08, 2024-08, 08/2024, Aug 2024, August 2024, a date serial, or a month number with the Year column. */
export function toMonthKey(month: unknown, year?: unknown): string | null {
  if (typeof month === 'number') {
    if (month > 20_000) return serialToMonth(month);
    const y = Number(year);
    return Number.isInteger(month) && valid(y, month) ? `${y}-${two(month)}` : null;
  }
  const t = text(month).toLowerCase();
  const ym = /^(\d{4})[/\-.](\d{1,2})(?:[/\-.]\d{1,2})?$/.exec(t);
  if (ym) {
    const [, y = '', m = ''] = ym;
    return valid(+y, +m) ? `${y}-${two(+m)}` : null;
  }
  const my = /^(\d{1,2})[/\-.](\d{4})$/.exec(t);
  if (my) {
    const [, m = '', y = ''] = my;
    return valid(+y, +m) ? `${y}-${two(+m)}` : null;
  }
  const named = /^([a-z]{3})[a-z]*\.?\s+(\d{4})$/.exec(t);
  if (named) {
    const [, mon = '', y = ''] = named;
    const i = MONTHS.indexOf(mon);
    return i >= 0 && valid(+y, i + 1) ? `${y}-${two(i + 1)}` : null;
  }
  if (/^\d{1,2}$/.test(t)) return toMonthKey(Number(t), year);
  return null;
}

function findHeader(values: readonly (readonly unknown[])[]): { row: number; cols: Partial<Record<Field, number>> } | null {
  for (let r = 0; r < Math.min(values.length, 10); r++) {
    const cells = (values[r] ?? []).map((c) => text(c).toLowerCase().replace(/\s+/g, ' '));
    const cols: Partial<Record<Field, number>> = {};
    (Object.keys(HEADINGS) as Field[]).forEach((f) => {
      const i = cells.findIndex((c) => HEADINGS[f].test(c));
      if (i >= 0) cols[f] = i;
    });
    if (cols.advertiser !== undefined && cols.month !== undefined) return { row: r, cols };
  }
  return null;
}

export function parseAllData(values: readonly (readonly unknown[])[]): { rows: DashRow[]; warnings: DashWarning[] } {
  const head = findHeader(values);
  if (!head) throw new DashboardSheetError('The data tab has no heading row with "Advertiser" and "Month".');
  const missing = REQUIRED.filter((f) => head.cols[f] === undefined);
  if (missing.length) throw new DashboardSheetError(`The data tab is missing these columns: ${missing.map((f) => LABEL[f]).join(', ')}.`);

  const c = head.cols;
  const rows: DashRow[] = [];
  const warnings: DashWarning[] = [];
  const cell = (r: readonly unknown[], f: Field) => {
    const i = c[f];
    return i === undefined ? undefined : r[i];
  };

  for (let i = head.row + 1; i < values.length; i++) {
    const r = values[i] ?? [];
    const sheetRow = i + 1;
    const advertiser = text(cell(r, 'advertiser'));
    if (!advertiser && r.every((v) => text(v) === '')) continue;
    if (!advertiser) {
      warnings.push({ row: sheetRow, message: 'No advertiser name, row skipped.' });
      continue;
    }
    if (advertiser.length > 120) {
      warnings.push({ row: sheetRow, message: 'Advertiser name is too long, row skipped.' });
      continue;
    }
    const month = toMonthKey(cell(r, 'month'), cell(r, 'year'));
    if (!month) {
      warnings.push({ row: sheetRow, message: `${advertiser}: month "${text(cell(r, 'month'))}" is not a month, row skipped.` });
      continue;
    }
    const n = {
      impressions: toNumber(cell(r, 'impressions')),
      clicks: toNumber(cell(r, 'clicks')),
      media: toNumber(cell(r, 'media')),
      dv: toNumber(cell(r, 'dv')),
      fs: toNumber(cell(r, 'fs')),
    };
    const bad = (Object.keys(n) as (keyof typeof n)[]).find((k) => !Number.isFinite(n[k]) || n[k] < 0);
    if (bad) {
      warnings.push({ row: sheetRow, message: `${advertiser} ${month}: ${bad} is not a valid number, row skipped.` });
      continue;
    }
    const sum = n.media + n.dv + n.fs;
    const totalCell = toNumber(cell(r, 'total'));
    // Trust the sheet's own Total Cost when it has one: fee rates are not the same for every client.
    const total = c.total !== undefined && Number.isFinite(totalCell) && totalCell > 0 ? totalCell : sum;
    rows.push({ advertiser, month, ...n, total });
    if (rows.length >= MAX_ROWS) {
      warnings.push({ row: sheetRow, message: `Only the first ${MAX_ROWS.toLocaleString('en-AU')} rows are read.` });
      break;
    }
  }
  return { rows, warnings };
}
