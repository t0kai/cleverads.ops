import { readServerConfig, type ConfigResult } from '../config';

/**
 * Dashboard settings. Same sign-in and service account as Performance Analytics, but its own sheet:
 * the central "CleverAds - Advertiser Data (Central)" sheet, tab "All Data".
 * DASHBOARD_SHEET_ID / DASHBOARD_SHEET_TAB (Vercel env vars) override the defaults.
 * The ID stays on the server; the browser never sees it.
 */
export const DEFAULT_DASHBOARD_SHEET_ID = '1lrhNdoRzOcSrl78hhnavYdl3lttp11O3rsUXKYPhOYI';
export const DEFAULT_DASHBOARD_TAB = 'All Data';

export function readDashboardConfig(env: Record<string, string | undefined> = process.env): ConfigResult {
  return readServerConfig({
    ...env,
    ANALYTICS_SHEET_ID: env.DASHBOARD_SHEET_ID?.trim() || DEFAULT_DASHBOARD_SHEET_ID,
    ANALYTICS_SHEET_TAB: env.DASHBOARD_SHEET_TAB?.trim() || DEFAULT_DASHBOARD_TAB,
  });
}
