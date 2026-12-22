import { describe, expect, it } from 'vitest';
import { parseEnding, parseNames, parseStatus, toCount, toDate, UrgentSheetError } from './parseUrgent';
import { addDays, calc, dayLabel, daysBetween, longDate, prettyUpdated, splitByToday, todayIn, urgency, whenText } from './urgent';
import type { UrgentRow } from './types';

// Made-up advertisers and campaigns only.
const HEAD = ['Advertiser', 'Campaign', 'End Date', 'Days Left', 'Total Clicks', 'Click Target', 'Remaining Clicks', 'Clicks Needed Per Day'];
const row = (over: Partial<UrgentRow>): UrgentRow => ({ advertiser: 'Harbour Media', campaign: 'Spring Sale', end: '2026-12-29', clicks: 100, target: null, names: 1, ...over });

describe('parseEnding', () => {
  it('reads the tab as the sheet writes it', () => {
    const { rows, warnings } = parseEnding([
      HEAD,
      ['Harbour Media', 'Spring Sale', '22 Dec 2026', '0', '284'],
      ['Coastline News', 'Winter Push', '29 Dec 2026', '7', '2,704', '1,875'],
    ]);
    expect(warnings).toEqual([]);
    expect(rows).toEqual([
      { advertiser: 'Harbour Media', campaign: 'Spring Sale', end: '2026-12-22', clicks: 284, target: null, names: 1 },
      { advertiser: 'Coastline News', campaign: 'Winter Push', end: '2026-12-29', clicks: 2704, target: 1875, names: 1 },
    ]);
  });

  it('takes the number of copies from Running Campaigns', () => {
    const names = parseNames([
      ['Advertiser', 'Campaign', 'End Date', 'Days Left', 'Status', 'Names Running'],
      ['Harbour Media', 'Spring Sale', '22 Dec 2026', '0', 'Ends today', '3'],
    ]);
    const { rows } = parseEnding([HEAD, ['Harbour Media', 'Spring Sale', '22 Dec 2026', '0', '10']], names);
    expect(rows[0]?.names).toBe(3);
    expect(parseNames([['nothing']]).size).toBe(0);
  });

  it('skips bad rows with a clear warning and ignores blank ones', () => {
    const { rows, warnings } = parseEnding([
      HEAD,
      [],
      ['Harbour Media', '', '22 Dec 2026', '0', '1'],
      ['Harbour Media', 'A', 'soon', '0', '1'],
      ['Harbour Media', 'B', '22 Dec 2026', '0', 'lots'],
      ['Harbour Media', 'C', '22 Dec 2026', '0', '5', 'abc'],
      ['Harbour Media', 'D', '22 Dec 2026', '0', ''],
      ['Harbour Media', 'E', '22 Dec 2026', '0', '3', '0'],
      ['Harbour Media', 'F', '22 Dec 2026', '0', '3', '-5'],
    ]);
    expect(warnings.map((w) => w.row)).toEqual([3, 4, 5, 6, 9]);
    expect(rows.map((r) => [r.campaign, r.clicks, r.target])).toEqual([
      ['C', 5, null],
      ['D', 0, null],
      ['E', 3, null],
      ['F', 3, null],
    ]);
  });

  it('refuses a tab without the needed columns', () => {
    expect(() => parseEnding([['Something', 'Else']])).toThrow(UrgentSheetError);
    expect(() => parseEnding([['Advertiser', 'Campaign']])).toThrow(/End Date, Total Clicks/);
  });

  it('understands the usual date and number spellings', () => {
    expect(toDate('22 Dec 2026')).toBe('2026-12-22');
    expect(toDate('22-Dec-2026')).toBe('2026-12-22');
    expect(toDate('22/12/2026')).toBe('2026-12-22');
    expect(toDate('2026-12-22')).toBe('2026-12-22');
    expect(toDate(46378)).toBe('2026-12-22');
    expect(toDate('31/02/2026')).toBeNull();
    expect(toDate('')).toBeNull();
    expect(toCount('2,038')).toBe(2038);
    expect(toCount('')).toBeNull();
    expect(Number.isNaN(toCount('n/a'))).toBe(true);
  });
});

describe('parseStatus', () => {
  it('reads "Updated … | Clicks up to …" from the Dashboard tab', () => {
    expect(parseStatus([['Running campaigns by advertiser'], ['Updated 22 Dec 2026 20:23 | Report received 22 Dec 2026 20:20 | Clicks up to 21/12/2026']])).toEqual({
      dataAsOf: '2026-12-21',
      updatedAt: '22 Dec 2026 20:23',
    });
  });
  it('falls back to the newest OK line in the Log tab', () => {
    const log = [['Time', 'Result', 'Details'], ['2026-12-22 14:44', 'OK', 'x'], ['2026-12-22 20:23', 'OK', 'y'], ['2026-12-22 21:00', 'Error', 'z']];
    expect(parseStatus([], log)).toEqual({ dataAsOf: null, updatedAt: '2026-12-22 20:23' });
    expect(parseStatus([], [])).toEqual({ dataAsOf: null, updatedAt: null });
  });
});

describe('calc', () => {
  const today = '2026-12-22';
  it('works out remaining and clicks per day, today included', () => {
    expect(calc(row({ end: '2026-12-29', clicks: 1286, target: 2500 }), today)).toEqual({ daysLeft: 7, days: 8, remaining: 1214, perDay: 152, delivered: 1286 / 2500, status: 'push' });
    expect(calc(row({ end: '2026-12-22', clicks: 100, target: 300 }), today)).toMatchObject({ daysLeft: 0, days: 1, perDay: 200 });
  });
  it('marks a reached target and leaves rows without a target alone', () => {
    expect(calc(row({ clicks: 2704, target: 1875 }), today)).toMatchObject({ remaining: 0, perDay: 0, status: 'met' });
    expect(calc(row({ target: null }), today)).toMatchObject({ remaining: null, perDay: null, status: null });
  });
  it('never divides by zero for a campaign that already ended', () => {
    expect(calc(row({ end: '2026-12-20', clicks: 0, target: 50 }), today)).toMatchObject({ daysLeft: -2, days: 1, perDay: 50 });
  });
  it('splits out campaigns that ended since the sheet was updated', () => {
    const { live, ended } = splitByToday([row({ end: '2026-12-21' }), row({ end: '2026-12-22' })], today);
    expect([live.length, ended.length]).toEqual([1, 1]);
  });
});

describe('dates', () => {
  it('labels days and counts between them across months and years', () => {
    expect(addDays('2026-12-29', 5)).toBe('2027-01-03');
    expect(daysBetween('2026-12-22', '2027-01-01')).toBe(10);
    expect(dayLabel('2026-12-22')).toBe('Tue 22 Dec');
    expect(longDate('2026-12-21')).toBe('21 Dec 2026');
    expect(urgency(0)).toBe(0);
    expect(urgency(2)).toBe(1);
    expect(urgency(5)).toBe(2);
    expect(whenText(1)).toBe('Ends tomorrow');
  });
  it('shows the update time in a friendly way', () => {
    expect(prettyUpdated('22 Dec 2026 20:23')).toBe('22 Dec, 8:23 pm');
    expect(prettyUpdated('2026-12-22 09:05')).toBe('22 Dec, 9:05 am');
    expect(prettyUpdated('2026-12-22 00:10')).toBe('22 Dec, 12:10 am');
    expect(prettyUpdated('sometime')).toBe('sometime');
  });
  it("gives today's date in Sydney, not the computer's time zone", () => {
    // 22 Dec 14:00 UTC is already 23 Dec in Sydney (UTC+11 in summer).
    expect(todayIn('Australia/Sydney', new Date('2026-12-22T14:00:00Z'))).toBe('2026-12-23');
    expect(todayIn('Australia/Sydney', new Date('2026-12-22T10:00:00Z'))).toBe('2026-12-22');
  });
});
