import { readServerConfig, type ConfigResult } from '../config';

/**
 * Urgent campaigns settings. Same sign-in and service account as the rest of the app, but its own
 * sheet: "Campaigns End Date - dashboard data"
 * https://docs.google.com/spreadsheets/d/1Ll5tVc5-ZinP_wFzutXJzWZZrh5BdOc67X-krS9Vuao/edit
 * URGENT_SHEET_ID (Vercel env var) overrides it. The ID stays on the server; the browser never sees it.
 */
export const DEFAULT_URGENT_SHEET_ID = '1Ll5tVc5-ZinP_wFzutXJzWZZrh5BdOc67X-krS9Vuao';

export const URGENT_TABS = {
  /** The list itself. Required. */
  ending: 'Ending in 7 Days',
  /** "Names Running" per campaign. Optional. */
  running: 'Running Campaigns',
  /** Row 2: "Updated … | Report received … | Clicks up to …". Optional. */
  dashboard: 'Dashboard',
  /** Fallback for "last updated". Optional. */
  log: 'Log',
} as const;

export function readUrgentConfig(env: Record<string, string | undefined> = process.env): ConfigResult {
  return readServerConfig({ ...env, ANALYTICS_SHEET_ID: env.URGENT_SHEET_ID?.trim() || DEFAULT_URGENT_SHEET_ID, ANALYTICS_SHEET_TAB: URGENT_TABS.ending });
}
