import { describe, expect, it } from 'vitest';
import { serialFromYmd } from '@/engine/dates/serial';
import { ValidationError } from '@/shared/errors';
import { TIMEOUT_DEFAULTS, parseTimeOutConfig } from './config';
import { groupTimeOutCampaigns, splitTimeOutName } from './names';
import { calculateTimeOut, ioMargin, type TimeOutTarget } from './rules';
import { TIMEOUT_COL, TIMEOUT_GROUP_KEY_COLUMN, TIMEOUT_HEADERS, TIMEOUT_LETTER as L, buildTimeOutSheetSpec } from './sheet';

// Made-up campaigns shaped like the real Time Out export; numbers worked out by hand.
const day = (d: number) => serialFromYmd(2026, 10, d);
const io = (name: string, clicks: number, impressions: number, cost: number) => ({ name, clicks, impressions, cost, objective: 'Click', status: 'Active' });
const target = (t: Partial<TimeOutTarget>): TimeOutTarget => ({ start: day(2), end: day(31), clicks: null, ...t });

describe('Time Out settings', () => {
  it('bills A$0.30 per click with a 1.5–3% healthy CTR and ACM-style fees', () => {
    expect(TIMEOUT_DEFAULTS).toMatchObject({ clientCpc: 0.3, clientCpm: 1.5, ctrLow: 0.015, ctrHigh: 0.03, fsRate: 0.15, novaCpm: 0.8, minMargin: 0.75, clickBuffer: 0.1, urgentDays: 12 });
  });
  it('rejects bad settings', () => {
    expect(() => parseTimeOutConfig({ clientCpc: 0 })).toThrow(ValidationError);
    expect(() => parseTimeOutConfig({ ctrLow: 0.04, ctrHigh: 0.03 })).toThrow(ValidationError);
  });
});

describe('Time Out IO names', () => {
  it('reads "X 2nd 3rd" (from "X 2nd IO 3rd") as the 3rd IO of X', () => {
    expect(splitTimeOutName('Harbour Gin | Launch GC')).toEqual({ base: 'Harbour Gin | Launch GC', order: 1, label: '' });
    expect(splitTimeOutName('Harbour Gin | Launch GC 2nd')).toEqual({ base: 'Harbour Gin | Launch GC', order: 2, label: '2nd' });
    expect(splitTimeOutName('Harbour Gin | Launch GC 2nd 3rd')).toEqual({ base: 'Harbour Gin | Launch GC', order: 3, label: '3rd' });
    expect(splitTimeOutName('Harbour Gin | Launch GC 3rd')).toEqual({ base: 'Harbour Gin | Launch GC', order: 3, label: '3rd' });
  });
  it('keeps a campaign whose name ends in "1st" whole', () => {
    expect(splitTimeOutName('Spring Sale 1st')).toEqual({ base: 'Spring Sale 1st', order: 1, label: '' });
  });
  it('groups main, 2nd and 3rd in order, whatever order the CSV has', () => {
    const g = groupTimeOutCampaigns([{ name: 'A 2nd' }, { name: 'A 2nd 3rd' }, { name: 'A' }, { name: 'B 2nd' }]);
    expect(g.map((x) => [x.key, x.members.map((m) => m.label), x.hasMain])).toEqual([
      ['a', ['', '2nd', '3rd'], true],
      ['b', ['2nd'], false],
    ]);
  });
});

describe('calculateTimeOut', () => {
  const today = day(12);
  const rows = [
    io('Harbour Gin | Launch GC 2nd', 124, 18716, 24.26),
    io('Harbour Gin | Launch GC 2nd 3rd', 21, 1593, 1.85),
    io('Harbour Gin | Launch GC', 136, 17417, 21.73),
  ];
  // These checks cover the Nova maths, so they run with every impression on Nova creatives (Time Out's default is 0%).
  const allNova = parseTimeOutConfig({ novaShare: 1 });
  const r = calculateTimeOut({ today, rows, targets: new Map([['harbour gin | launch gc', target({ clicks: 3000 })]]) }, allNova);

  it('by default (non-Nova creatives) charges no Nova fee; a Nova % puts it back on that share', () => {
    const none = calculateTimeOut({ today, rows, targets: new Map([['harbour gin | launch gc', target({ clicks: 3000 })]]) }, TIMEOUT_DEFAULTS);
    expect(TIMEOUT_DEFAULTS.novaShare).toBe(0);
    expect(none.rows[0]).toMatchObject({ novaShare: 0, novaImpressions: 0, nonNovaImpressions: 17417, novaFee: 0 });
    expect(none.rows.every((x) => (x.novaFee ?? 0) === 0)).toBe(true);
    expect(none.rows[0]?.ioMargin).toBeCloseTo((136 * 0.3 - 21.73 * 1.15) / (136 * 0.3), 12);
    const half = calculateTimeOut({ today, rows, targets: new Map([['harbour gin | launch gc', target({ clicks: 3000 })]]) }, parseTimeOutConfig({ novaShare: 0.5 }));
    expect(half.rows[0]).toMatchObject({ novaShare: 0.5, novaImpressions: 8708.5 });
    expect(half.rows[0]?.novaFee).toBeCloseTo(8.7085 * 0.8, 12);
    expect(half.rows[1]?.novaShare).toBeNull(); // the campaign's Nova % sits on its first row
  });

  it('one budget = target × A$0.30; Targeted on the main IO, what is still needed on the last IO', () => {
    expect(r.groups).toHaveLength(1);
    const [main, second, third] = r.rows;
    expect(main).toMatchObject({ campaignType: 'CPC', totalClicks: 3000, targetedClicks: 3300, requiredClicks: null, budget: 900, isLatest: false });
    // Each follow-on IO shows what is left for it (main Total − earlier IOs' clicks) and that + 10%; one budget, on the main.
    expect(second).toMatchObject({ isChild: true, totalClicks: 3000 - 136, targetedClicks: 3150, requiredClicks: null, budget: null, isLatest: false });
    expect(third).toMatchObject({ isChild: true, totalClicks: 3000 - 136 - 124, targetedClicks: 3014, requiredClicks: 3000 - 136 - 124 - 21, budget: null, isLatest: true }); // Total − all IOs, no buffer
    // Campaign health on every IO: 281 of 3,000 clicks on day 11 of 30, 2,719 still needed over 19 days.
    expect(r.rows.map((x) => x.health)).toEqual(['🔴 Critical | 143/day', '🔴 Critical | 143/day', '🔴 Critical | 143/day']);
  });

  it('gives each IO its own margin on delivered clicks, and the campaign an overall margin', () => {
    const [main, second, third] = r.rows;
    expect(main?.ioMargin).toBeCloseTo((136 * 0.3 - 21.73 * 1.15 - 17.417 * 0.8) / (136 * 0.3), 12);
    expect(second?.ioMargin).toBeCloseTo((124 * 0.3 - 24.26 * 1.15 - 18.716 * 0.8) / (124 * 0.3), 12);
    expect(third?.ioMargin).toBeCloseTo((21 * 0.3 - 1.85 * 1.15 - 1.593 * 0.8) / (21 * 0.3), 12);
    expect(main?.overallMargin).toBeCloseTo((281 * 0.3 - 47.84 * 1.15 - 37.726 * 0.8) / (281 * 0.3), 9);
    expect(third?.overallMargin).toBeNull();
    expect(ioMargin(0, 1, 100, TIMEOUT_DEFAULTS)).toBeNull();
  });

  it('costs the clicks still to come once, on the latest IO', () => {
    const [main, second] = r.rows;
    expect(main?.novaFee).toBeCloseTo(17.417 * 0.8, 12);
    expect(second?.projectedMediaCost).toBe(24.26);
  });

  it('works out the group margin on the main row', () => {
    const main = r.rows[0];
    const media = 21.73 + 24.26 + 1.85;
    expect(main?.netProfit).toBeCloseTo(900 - media - media * 0.15 - r.rows.reduce((s, x) => s + (x.novaFee ?? 0), 0), 9);
    expect(main?.margin).toBeCloseTo((main?.netProfit ?? 0) / 900, 12);
    expect(r.warnings).toEqual([]);
  });

  it('three IOs: still needed = Total Clicks − (1st + 2nd + 3rd), on the 3rd only (13 Oct report check)', () => {
    const three = calculateTimeOut(
      {
        today,
        rows: [io('Sparkling Co | Gala', 208, 20000, 10), io('Sparkling Co | Gala 2nd', 184, 18000, 9), io('Sparkling Co | Gala 2nd 3rd', 74, 7000, 4)],
        targets: new Map([['sparkling co | gala', target({ clicks: 3000 })]]),
      },
      TIMEOUT_DEFAULTS,
    );
    expect(three.rows.map((x) => x.requiredClicks)).toEqual([null, null, 2534]); // 3,000 − (208 + 184 + 74)
    expect(three.rows[0]?.targetedClicks).toBe(3300); // Targeted still shows the 10% buffer, on the main IO
    // Each IO's own Total: 3,000; 3,000 − 208 = 2,792; 2,792 − 184 = 2,608. Targeted = that + 10%.
    expect(three.rows.map((x) => [x.totalClicks, x.targetedClicks])).toEqual([[3000, 3300], [2792, 3071], [2608, 2869]]);
  });

  it('warns when the tracker has no target, and comments a lone 2nd IO', () => {
    const lone = calculateTimeOut({ today, rows: [io('Solo 2nd', 1, 100, 1), io('Missing', 1, 100, 1)], targets: new Map() }, TIMEOUT_DEFAULTS);
    expect(lone.rows[0]?.comment).toBe('Main campaign not in CSV – target not calculated');
    expect(lone.warnings).toEqual(['No Clicks/View Target in the Campaign Tracker for "Missing".']);
  });
});

describe('Time Out Report tab', () => {
  const r = calculateTimeOut(
    {
      today: day(12),
      rows: [io('Harbour Gin | Launch GC', 136, 17417, 21.73), io('Harbour Gin | Launch GC 2nd', 124, 18716, 24.26), io('Coastal Stage | Show', 50, 4000, 6)],
      targets: new Map([
        ['harbour gin | launch gc', target({ clicks: 3000 })],
        ['coastal stage | show', target({ clicks: 6900 })],
      ]),
    },
    TIMEOUT_DEFAULTS,
  );
  const spec = buildTimeOutSheetSpec(r, TIMEOUT_DEFAULTS);
  const cell = (row: number, col: number) => spec.rows[row]?.[col]?.value;

  it('has Campaign Type, Health and days after the impressions, the four margins side by side, Comment last', () => {
    expect(spec.headers[1]).toBe('Campaign Type');
    expect(spec.headers).not.toContain('Required Clicks / Day');
    expect(spec.headers.slice(9, 29)).toEqual([
      'Impressions spent', 'Nova Impressions', 'Non-Nova Impressions', 'Nova %', 'Impression needed for required clicks',
      'Required Total Impression', 'Campaign Health', 'Remaining Days', 'Margin %', 'Projected Margin %', 'IO Margin %', 'Overall Margin %',
      'Inventory cost', 'FS Service fee', 'Nova fee', 'Budget', 'Net profit', 'Projected Media Cost', 'Projected Net Profit', 'Comment',
    ]);
    expect(spec.headers[TIMEOUT_GROUP_KEY_COLUMN - 1]).toBe('Group Key');
    expect(spec.hiddenColumns).toEqual([TIMEOUT_GROUP_KEY_COLUMN]);
    expect(spec.rows.every((row) => row.length === TIMEOUT_HEADERS.length)).toBe(true);
    expect(spec.rows.every((row) => row[1]?.value === 'CPC')).toBe(true);
    // Notes: Required, and what each of the four margins shows, its formula and when to use it.
    const C = TIMEOUT_COL;
    expect(Object.keys(spec.headerNotes ?? {}).map(Number)).toEqual([C.required, C.novaShare, C.margin, C.projMargin, C.ioMargin, C.overallMargin]);
    expect(spec.headerNotes?.[C.novaShare]).toContain('Default 0%: Time Out runs non-Nova creatives');
    expect(spec.headerNotes?.[TIMEOUT_COL.ioMargin]).toContain('clicks × A$0.30');
    expect(spec.headerNotes?.[TIMEOUT_COL.projMargin]).toContain('When to use: the main number for decisions.');
  });

  it('uses Time Out rates in the formulas', () => {
    const at = (row: number, k: keyof typeof TIMEOUT_COL) => cell(row, TIMEOUT_COL[k]);
    const G = L.groupKey;
    expect(at(0, 'budget')).toBe('=IF(E2="","",E2*0.3)'); // budget on the main only
    expect(at(1, 'budget')).toBeNull();
    expect(at(1, 'ioMargin')).toBe(`=IFERROR((G3*0.3-${L.media}3*(1+0.15)-(${L.novaImpr}3/1000)*0.8)/(G3*0.3),"")`); // Nova fee on Nova impressions
    expect(String(at(0, 'overallMargin'))).toContain(`SUMIF($${G}$2:$${G},$${G}2,$G$2:$G)*0.3`);
    expect(at(1, 'overallMargin')).toBeNull();
    expect(String(at(0, 'netProfit'))).toContain(`SUMIF($${G}$2:$${G},$${G}2,$${L.media}$2:$${L.media})`);
    expect(at(0, 'nova')).toBe(`=IF(${L.novaImpr}2="","",(${L.novaImpr}2/1000)*0.8)`); // main is not the latest IO: Nova on its Nova impressions
    expect(at(0, 'novaShare')).toBe(0); // Time Out: 0% Nova by default
    expect(at(1, 'novaImpr')).toBe(`=IF(J3="","",J3*IF(ISNUMBER($${L.novaShare}$2),$${L.novaShare}$2,0))`);
    expect(at(0, 'projMedia')).toBe(`=${L.media}2`);
    expect(at(0, 'margin')).toBe(`=IF(${L.netProfit}2="","",${L.netProfit}2/${L.budget}2)`);
    expect(at(0, 'projMargin')).toBe(`=IF(${L.projNet}2="","",${L.projNet}2/${L.budget}2)`);
    expect(at(0, 'targeted')).toBe('=IF(E2="","",ROUND(E2+(E2*10%),0))');
    // The 2nd IO's own Total (main Total − main's clicks) and Targeted (+10%).
    expect(at(1, 'total')).toBe('=IF($E$2="","",MAX($E$2-SUM($G$2:G2),0))');
    expect(at(1, 'targeted')).toBe('=IF(E3="","",ROUND(E3+(E3*10%),0))');
    expect(at(0, 'required')).toBeNull(); // Required only on the last IO
    expect(at(1, 'required')).toBe(`=IFERROR(IF($E$2="","",MAX($E$2-SUMIF($${G}$2:$${G},$${G}3,$G$2:$G),0)),"")`);
    expect(String(at(0, 'health'))).toContain(`SUMIF($${G}$2:$${G},$${G}2,$G$2:$G)>=$E$2`); // campaign health on every IO
    expect(at(2, 'required')).toBe(`=IFERROR(IF($E$4="","",MAX($E$4-SUMIF($${G}$2:$${G},$${G}4,$G$2:$G),0)),"")`); // single IO: its own row
    expect(at(2, 'total')).toBe(6900);
  });

  it('every formula has balanced brackets and quotes', () => {
    const formulas = spec.rows.flat().map((c) => c.value).filter((v): v is string => typeof v === 'string' && v.startsWith('='));
    expect(formulas.length).toBeGreaterThan(30);
    for (const f of formulas) {
      expect((f.match(/"/g) ?? []).length % 2, f).toBe(0);
      let depth = 0;
      for (const ch of f.replace(/"[^"]*"/g, '')) {
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        expect(depth, f).toBeGreaterThanOrEqual(0);
      }
      expect(depth, f).toBe(0);
    }
  });
});
