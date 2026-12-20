import { parseAllData } from '@/engine/dashboard/parseAllData';
import type { DashPayload } from '@/engine/dashboard/types';
import type { SheetSource } from '../analyticsData';

/**
 * Reads the dashboard's "All Data" tab and keeps it for a few minutes, so many people opening the
 * page at once cost one Google call. Its own cache: nothing here touches Performance Analytics.
 */
export const CACHE_MS = 5 * 60 * 1000;
/** "Refresh" can force a new read, but not more often than this. */
export const MIN_REFRESH_MS = 30 * 1000;

type Reader = (source: SheetSource) => Promise<unknown[][]>;

let cached: { payload: DashPayload; at: number; sourceKey: string } | undefined;
let inFlight: Promise<DashPayload> | undefined;

export function clearDashboardCache(): void {
  cached = undefined;
  inFlight = undefined;
}

export async function loadDashboard(source: SheetSource, read: Reader, opts: { refresh?: boolean; now?: number } = {}): Promise<DashPayload> {
  const now = opts.now ?? Date.now();
  const sourceKey = `${source.sheetId}|${source.sheetTab}`;
  if (cached && cached.sourceKey === sourceKey) {
    const age = now - cached.at;
    if (age < CACHE_MS && !(opts.refresh && age >= MIN_REFRESH_MS)) return cached.payload;
  }
  inFlight ??= (async () => {
    try {
      const { rows, warnings } = parseAllData(await read(source));
      const payload: DashPayload = { rows, warnings: warnings.slice(0, 50), fetchedAt: new Date(now).toISOString() };
      cached = { payload, at: now, sourceKey };
      return payload;
    } finally {
      inFlight = undefined;
    }
  })();
  return inFlight;
}
