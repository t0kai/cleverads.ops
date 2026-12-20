import { describe, expect, it } from 'vitest';
import {
  agg, chg, compact, coverage, defaultsFor, isBrand, monthSpan, niceTicks, perAdvertiser, pLabel, rowsToCsv, shiftM, spanOf, verdict,
} from './metrics';
import { DashboardSheetError, parseAllData, toMonthKey, toNumber } from './parseAllData';
import type { DashRow } from './types';

// Made-up advertisers and numbers only.
const HEAD = ['Advertiser', 'Year', 'Month', 'Partner Currency', 'Impressions', 'Clicks', 'Media Cost (Partner Currency)', 'DV Cost', 'FS cost', 'Total Cost', 'Total eCPM', 'Total eCPC'];
const row = (adv: string, month: string, impressions: number, clicks: number, media: number): DashRow => {
  const dv = media * 0.1;
  const fs = media * 0.045;
  return { advertiser: adv, month, impressions, clicks, media, dv, fs, total: media + dv + fs };
};

describe('parseAllData', () => {
  it('reads the sheet layout, numbers as text or numbers', () => {
    const { rows, warnings } = parseAllData([
      HEAD,
      ['Harbour Media', 2025, '2025/03', 'AUD', '1,000,000', 20000, '1,200.50', 120.05, 54.02, 1374.57, 1.37, 0.07],
      ['Coastline News', 2025, '2025/04', 'AUD', 5000, 0, 10, 1, 0.45, 11.45, 2.29, 0],
    ]);
    expect(warnings).toEqual([]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ advertiser: 'Harbour Media', month: '2025-03', impressions: 1_000_000, clicks: 20000, media: 1200.5, total: 1374.57 });
  });

  it('works when columns move and Total Cost is missing', () => {
    const { rows } = parseAllData([
      ['Month', 'Clicks', 'Impressions', 'Advertiser', 'Media Cost', 'DV Cost', 'FS cost'],
      ['2024-08', 10, 1000, 'Summit Travel', 100, 10, 4.5],
    ]);
    expect(rows[0]).toMatchObject({ advertiser: 'Summit Travel', month: '2024-08', total: 114.5 });
  });

  it('skips bad rows with a warning and ignores blank rows', () => {
    const { rows, warnings } = parseAllData([
      HEAD,
      [],
      ['', '', '', '', '', '', '', '', '', '', '', ''],
      ['Kestrel Auto', 2025, 'not a month', 'AUD', 1, 1, 1],
      ['Kestrel Auto', 2025, '2025/05', 'AUD', 'abc', 1, 1],
      ['', 2025, '2025/05', 'AUD', 1, 1, 1],
      ['Kestrel Auto', 2025, '2025/06', 'AUD', 100, 1, 1],
    ]);
    expect(rows).toHaveLength(1);
    expect(warnings.map((w) => w.row)).toEqual([4, 5, 6]);
  });

  it('refuses a tab without the needed columns', () => {
    expect(() => parseAllData([['Advertiser', 'Month', 'Clicks']])).toThrow(DashboardSheetError);
    expect(() => parseAllData([['nothing', 'here']])).toThrow(/heading row/);
  });

  it('understands the usual month spellings', () => {
    expect(toMonthKey('2024/08')).toBe('2024-08');
    expect(toMonthKey('2024-8')).toBe('2024-08');
    expect(toMonthKey('08/2024')).toBe('2024-08');
    expect(toMonthKey('Aug 2024')).toBe('2024-08');
    expect(toMonthKey('September 2025')).toBe('2025-09');
    expect(toMonthKey(8, 2024)).toBe('2024-08');
    expect(toMonthKey(45505)).toBe('2024-08'); // 1 Aug 2024 as a Sheets serial
    expect(toMonthKey('2024/13')).toBeNull();
    expect(toNumber('A$1,234.50')).toBe(1234.5);
    expect(toNumber('')).toBe(0);
    expect(Number.isNaN(toNumber('n/a'))).toBe(true);
  });
});

describe('metrics', () => {
  const h1 = row('Harbour Media', '2025-01', 1_000_000, 10_000, 1000);
  const brandBuy = row('Coastline News', '2025-01', 100_000, 10, 100);
  const rows = [h1, row('Harbour Media', '2025-02', 500_000, 5_000, 600), brandBuy];

  it('works out eCPM, eCPC and CTR, leaving brand buys out of eCPC', () => {
    const a = agg(rows);
    expect(a.impr).toBe(1_600_000);
    expect(a.cpm).toBeCloseTo((a.total / 1_600_000) * 1000, 8);
    expect(isBrand(brandBuy)).toBe(true); // A$11.45 per click
    expect(a.cpcClicks).toBe(15_000);
    expect(a.cpc).toBeCloseTo((1600 * 1.145) / 15_000, 8);
    expect(agg(rows, 'total', false).cpcClicks).toBe(15_010);
    expect(agg(rows, 'media').cost).toBe(1700);
    expect(agg([]).cpm).toBeNull();
  });

  it('handles months, periods and labels', () => {
    expect(shiftM('2025-01', -1)).toBe('2024-12');
    expect(shiftM('2024-11', 14)).toBe('2026-01');
    expect(monthSpan('2024-11', '2025-02')).toEqual(['2024-11', '2024-12', '2025-01', '2025-02']);
    expect(spanOf('quarter', 2025, 3)).toEqual({ from: '2025-07', to: '2025-09' });
    expect(pLabel({ from: '2025-07', to: '2025-09' }, 'quarter')).toBe('Q3 2025');
    expect(defaultsFor('quarter', '2026-09').b).toEqual({ from: '2026-07', to: '2026-09' });
    expect(defaultsFor('quarter', '2026-02').b).toEqual({ from: '2025-10', to: '2025-12' });
    expect(defaultsFor('month', '2026-09').a).toEqual({ from: '2025-09', to: '2025-09' });
  });

  it('gives a plain verdict', () => {
    expect(verdict(-0.1, -0.2, false, 'A', 'B').kind).toBe('good');
    expect(verdict(0.1, 0.2, false, 'A', 'B').kind).toBe('bad');
    expect(verdict(0.1, -0.2, false, 'A', 'B').kind).toBe('mix');
    expect(verdict(null, 0.1, false, 'A', 'B').kind).toBe('none');
    expect(verdict(-0.1, -0.1, true, 'Harbour', 'Coastline').head).toBe('Coastline is cheaper than Harbour');
  });

  it('compares advertisers and finds gaps in the sheet', () => {
    const list = perAdvertiser(['Harbour Media', 'Coastline News'], rows.filter((r) => r.month === '2025-01'), rows.filter((r) => r.month === '2025-02'), 'total', true);
    expect(list[0]).toMatchObject({ inA: true, inB: true });
    expect(list[1]).toMatchObject({ inA: true, inB: false, cpmB: null });
    const cov = coverage([...rows, row('Coastline News', '2025-04', 1, 1, 1)]);
    expect(cov.find((c) => c.advertiser === 'Coastline News')).toMatchObject({ first: '2025-01', last: '2025-04', months: 2, gaps: ['2025-02', '2025-03'] });
  });

  it('formats and exports safely', () => {
    expect(compact(348_400_000)).toBe('348.4M');
    expect(compact(12_340_000)).toBe('12.34M');
    expect(compact(596_000, true)).toBe('A$596k');
    expect(chg(2, 3)).toBe(0.5);
    expect(chg(0, 3)).toBeNull();
    expect(niceTicks(0, 1.08)).toEqual([0, 0.5, 1, 1.5]);
    const csv = rowsToCsv([{ ...h1, advertiser: '=HYPERLINK("x")' }]);
    expect(csv.split('\r\n')[1]).toMatch(/^"'=HYPERLINK\(""x""\)",2025,2025\/01,/);
  });
});
