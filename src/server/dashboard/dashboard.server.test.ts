import { afterEach, describe, expect, it, vi } from 'vitest';
import { DashboardSheetError } from '@/engine/dashboard/parseAllData';
import type { DashPayload } from '@/engine/dashboard/types';
import { SheetAccessError } from '../analyticsData';
import type { ServerConfig } from '../config';
import { resetRateLimit } from '../rateLimit';
import { NotAllowedError } from '../verifyUser';
import { DEFAULT_DASHBOARD_SHEET_ID, DEFAULT_DASHBOARD_TAB, readDashboardConfig } from './dashboardConfig';
import { clearDashboardCache, loadDashboard, MIN_REFRESH_MS } from './dashboardData';
import { handleDashboardRequest, type DashboardDeps } from './dashboardRoute';

const CLIENT = '123-abc.apps.googleusercontent.com';
const KEY = { client_email: 'reader@test-project.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n' };
const ENV = { NEXT_PUBLIC_GOOGLE_CLIENT_ID: CLIENT, GOOGLE_SERVICE_ACCOUNT_KEY: JSON.stringify(KEY) };
const VALUES = [
  ['Advertiser', 'Year', 'Month', 'Partner Currency', 'Impressions', 'Clicks', 'Media Cost (Partner Currency)', 'DV Cost', 'FS cost', 'Total Cost'],
  ['Harbour Media', 2025, '2025/03', 'AUD', 1000, 10, 1, 0.1, 0.045, 1.145],
];

describe('readDashboardConfig', () => {
  it('uses the central sheet and its All Data tab by default', () => {
    const r = readDashboardConfig(ENV);
    expect(r.ok && r.config.sheetId).toBe(DEFAULT_DASHBOARD_SHEET_ID);
    expect(r.ok && r.config.sheetTab).toBe(DEFAULT_DASHBOARD_TAB);
  });
  it('ignores the Performance Analytics sheet and lets env vars override', () => {
    const r = readDashboardConfig({ ...ENV, ANALYTICS_SHEET_ID: 'AnalyticsSheet_0123456789abcdef', DASHBOARD_SHEET_ID: 'OtherSheet_0123456789abcdefXYZ', DASHBOARD_SHEET_TAB: 'Data 2' });
    expect(r.ok && r.config.sheetId).toBe('OtherSheet_0123456789abcdefXYZ');
    expect(r.ok && r.config.sheetTab).toBe('Data 2');
  });
  it('reports a missing service account', () => {
    expect(readDashboardConfig({ NEXT_PUBLIC_GOOGLE_CLIENT_ID: CLIENT }).ok).toBe(false);
  });
});

describe('loadDashboard', () => {
  afterEach(clearDashboardCache);
  const src = { sheetId: 'S', sheetTab: 'All Data' };
  it('parses the tab and caches it', async () => {
    const read = vi.fn(async () => VALUES);
    const a = await loadDashboard(src, read, { now: 1000 });
    await loadDashboard(src, read, { now: 2000 });
    expect(a.rows[0]).toMatchObject({ advertiser: 'Harbour Media', month: '2025-03' });
    expect(read).toHaveBeenCalledTimes(1);
  });
  it('re-reads on refresh only after the minimum gap', async () => {
    const read = vi.fn(async () => VALUES);
    await loadDashboard(src, read, { now: 0 });
    await loadDashboard(src, read, { now: 1000, refresh: true });
    await loadDashboard(src, read, { now: MIN_REFRESH_MS + 1, refresh: true });
    expect(read).toHaveBeenCalledTimes(2);
  });
});

describe('handleDashboardRequest', () => {
  afterEach(resetRateLimit);
  const config = { googleClientId: CLIENT, allowedDomain: 'cleverads.com.au', sheetId: 'S', sheetTab: 'All Data', credentials: { kind: 'key', clientEmail: KEY.client_email, privateKey: KEY.private_key } } as ServerConfig;
  const payload: DashPayload = { rows: [], warnings: [], fetchedAt: '2026-01-01T00:00:00.000Z' };
  const deps = (over: Partial<DashboardDeps> = {}): DashboardDeps => ({
    config: () => ({ ok: true, config }),
    verify: async () => ({ email: 'someone@cleverads.com.au' }),
    load: async () => payload,
    ...over,
  });
  const req = (auth = 'Bearer tok') => new Request('https://app.test/api/dashboard/data', { headers: { authorization: auth } });
  const body = async (r: Response) => (await r.json()) as { error?: string; action?: string };

  it('returns the rows to a signed-in CleverAds user, never cached', async () => {
    const r = await handleDashboardRequest(req(), deps());
    expect(r.status).toBe(200);
    expect(r.headers.get('Cache-Control')).toContain('no-store');
    expect(await r.json()).toEqual(payload);
  });
  it('refuses signed-out and outside users', async () => {
    expect((await handleDashboardRequest(req(''), deps())).status).toBe(401);
    const r = await handleDashboardRequest(req(), deps({ verify: async () => { throw new NotAllowedError('Not a CleverAds account.', 403); } }));
    expect(r.status).toBe(403);
  });
  it('explains a sheet that is not shared, without leaking the sheet ID', async () => {
    const r = await handleDashboardRequest(req(), deps({ load: async () => { throw new SheetAccessError('x'); } }));
    const b = await body(r);
    expect(r.status).toBe(502);
    expect(b.error).toBe('no_access');
    expect(b.action).toContain(KEY.client_email);
    expect(JSON.stringify(b)).not.toContain('"S"');
  });
  it('explains a tab with the wrong headings', async () => {
    const r = await handleDashboardRequest(req(), deps({ load: async () => { throw new DashboardSheetError('missing columns'); } }));
    expect(r.status).toBe(422);
  });
  it('says when it is not set up', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const r = await handleDashboardRequest(req(), deps({ config: () => ({ ok: false, reason: 'x' }) }));
    expect((await body(r)).error).toBe('not_configured');
  });
});
