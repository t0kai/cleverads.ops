import { afterEach, describe, expect, it, vi } from 'vitest';
import { UrgentSheetError } from '@/engine/urgent/parseUrgent';
import type { UrgentPayload } from '@/engine/urgent/types';
import { SheetAccessError, type SheetSource } from '../analyticsData';
import type { ServerConfig } from '../config';
import { resetRateLimit } from '../rateLimit';
import { NotAllowedError } from '../verifyUser';
import { DEFAULT_URGENT_SHEET_ID, readUrgentConfig, URGENT_TABS } from './urgentConfig';
import { clearUrgentCache, loadUrgent, MIN_REFRESH_MS } from './urgentData';
import { handleUrgentRequest, type UrgentDeps } from './urgentRoute';

const CLIENT = '123-abc.apps.googleusercontent.com';
const KEY = { client_email: 'reader@test-project.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n' };
const ENV = { NEXT_PUBLIC_GOOGLE_CLIENT_ID: CLIENT, GOOGLE_SERVICE_ACCOUNT_KEY: JSON.stringify(KEY) };

// Made-up sheet content.
const TABS: Record<string, unknown[][]> = {
  [URGENT_TABS.ending]: [
    ['Advertiser', 'Campaign', 'End Date', 'Days Left', 'Total Clicks', 'Click Target'],
    ['Harbour Media', 'Spring Sale', '22 Dec 2026', '0', '284', '250'],
  ],
  [URGENT_TABS.running]: [['Advertiser', 'Campaign', 'End Date', 'Days Left', 'Status', 'Names Running'], ['Harbour Media', 'Spring Sale', '22 Dec 2026', '0', 'Ends today', '2']],
  [URGENT_TABS.dashboard]: [['Running campaigns by advertiser'], ['Updated 22 Dec 2026 20:23 | Report received 22 Dec 2026 20:20 | Clicks up to 21/12/2026']],
  [URGENT_TABS.log]: [['Time', 'Result', 'Details']],
};
const reader = (tabs = TABS) =>
  vi.fn(async ({ sheetTab }: SheetSource) => {
    const v = tabs[sheetTab];
    if (!v) throw new Error('no such tab');
    return v;
  });

describe('readUrgentConfig', () => {
  it('uses the campaigns end date sheet by default, with its own override', () => {
    const r = readUrgentConfig({ ...ENV, ANALYTICS_SHEET_ID: 'AnalyticsSheet_0123456789abcdef' });
    expect(r.ok && r.config.sheetId).toBe(DEFAULT_URGENT_SHEET_ID);
    const o = readUrgentConfig({ ...ENV, URGENT_SHEET_ID: 'OtherSheet_0123456789abcdefXYZ' });
    expect(o.ok && o.config.sheetId).toBe('OtherSheet_0123456789abcdefXYZ');
  });
});

describe('loadUrgent', () => {
  afterEach(clearUrgentCache);
  it('reads the list, the copies and the data date together', async () => {
    const p = await loadUrgent('S', reader(), { now: 0 });
    expect(p.rows).toEqual([{ advertiser: 'Harbour Media', campaign: 'Spring Sale', end: '2026-12-22', clicks: 284, target: 250, names: 2 }]);
    expect([p.dataAsOf, p.updatedAt]).toEqual(['2026-12-21', '22 Dec 2026 20:23']);
  });
  it('still works when the extra tabs are missing', async () => {
    const p = await loadUrgent('S', reader({ [URGENT_TABS.ending]: TABS[URGENT_TABS.ending] ?? [] }), { now: 0 });
    expect(p.rows[0]?.names).toBe(1);
    expect([p.dataAsOf, p.updatedAt]).toEqual([null, null]);
  });
  it('fails when the list tab itself is missing', async () => {
    await expect(loadUrgent('S', reader({}), { now: 0 })).rejects.toThrow('no such tab');
  });
  it('caches, and refreshes only after the minimum gap', async () => {
    const r = reader();
    await loadUrgent('S', r, { now: 0 });
    await loadUrgent('S', r, { now: 1000, refresh: true });
    await loadUrgent('S', r, { now: MIN_REFRESH_MS + 1, refresh: true });
    expect(r.mock.calls.filter(([s]) => s.sheetTab === URGENT_TABS.ending)).toHaveLength(2);
  });
});

describe('handleUrgentRequest', () => {
  afterEach(resetRateLimit);
  const config = { googleClientId: CLIENT, allowedDomain: 'cleverads.com.au', sheetId: 'S', sheetTab: URGENT_TABS.ending, credentials: { kind: 'key', clientEmail: KEY.client_email, privateKey: KEY.private_key } } as ServerConfig;
  const payload: UrgentPayload = { rows: [], warnings: [], fetchedAt: '2026-01-01T00:00:00.000Z', dataAsOf: null, updatedAt: null };
  const deps = (over: Partial<UrgentDeps> = {}): UrgentDeps => ({ config: () => ({ ok: true, config }), verify: async () => ({ email: 'someone@cleverads.com.au' }), load: async () => payload, ...over });
  const req = (auth = 'Bearer tok') => new Request('https://app.test/api/urgent/data', { headers: { authorization: auth } });
  const body = async (r: Response) => (await r.json()) as { error?: string; action?: string };

  it('answers a signed-in CleverAds user, never cached', async () => {
    const r = await handleUrgentRequest(req(), deps());
    expect(r.status).toBe(200);
    expect(r.headers.get('Cache-Control')).toContain('no-store');
  });
  it('refuses signed-out and outside users', async () => {
    expect((await handleUrgentRequest(req(''), deps())).status).toBe(401);
    expect((await handleUrgentRequest(req(), deps({ verify: async () => { throw new NotAllowedError('Not a CleverAds account.', 403); } }))).status).toBe(403);
  });
  it('says which address to share the sheet with, without leaking the sheet ID', async () => {
    const r = await handleUrgentRequest(req(), deps({ load: async () => { throw new SheetAccessError('x'); } }));
    const b = await body(r);
    expect([r.status, b.error]).toEqual([502, 'no_access']);
    expect(b.action).toContain(KEY.client_email);
    expect(JSON.stringify(b)).not.toContain(DEFAULT_URGENT_SHEET_ID);
  });
  it('explains a broken tab and a missing setup', async () => {
    expect((await handleUrgentRequest(req(), deps({ load: async () => { throw new UrgentSheetError('missing'); } }))).status).toBe(422);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await body(await handleUrgentRequest(req(), deps({ config: () => ({ ok: false, reason: 'x' }) })))).error).toBe('not_configured');
  });
});
