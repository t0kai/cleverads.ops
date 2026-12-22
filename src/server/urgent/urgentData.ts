import { parseEnding, parseNames, parseStatus } from '@/engine/urgent/parseUrgent';
import type { UrgentPayload } from '@/engine/urgent/types';
import type { SheetSource } from '../analyticsData';
import { URGENT_TABS } from './urgentConfig';

/**
 * Reads the urgent-campaigns sheet and keeps it for a short while, so many people opening the page
 * at once cost one set of Google calls. Its own cache: nothing here touches the other pages.
 */
export const CACHE_MS = 2 * 60 * 1000;
/** "Refresh" can force a new read, but not more often than this. */
export const MIN_REFRESH_MS = 15 * 1000;

type Reader = (source: SheetSource) => Promise<unknown[][]>;

let cached: { payload: UrgentPayload; at: number; sheetId: string } | undefined;
let inFlight: Promise<UrgentPayload> | undefined;

export function clearUrgentCache(): void {
  cached = undefined;
  inFlight = undefined;
}

export async function loadUrgent(sheetId: string, read: Reader, opts: { refresh?: boolean; now?: number } = {}): Promise<UrgentPayload> {
  const now = opts.now ?? Date.now();
  if (cached && cached.sheetId === sheetId) {
    const age = now - cached.at;
    if (age < CACHE_MS && !(opts.refresh && age >= MIN_REFRESH_MS)) return cached.payload;
  }
  inFlight ??= (async () => {
    try {
      const tab = (sheetTab: string) => read({ sheetId, sheetTab });
      // The list is required (its errors reach the user); the other tabs only add detail, so a
      // missing or renamed one just leaves that detail out.
      const optional = (sheetTab: string) => tab(sheetTab).catch((): unknown[][] => []);
      const [ending, running, dashboard, log] = await Promise.all([tab(URGENT_TABS.ending), optional(URGENT_TABS.running), optional(URGENT_TABS.dashboard), optional(URGENT_TABS.log)]);
      const { rows, warnings } = parseEnding(ending, parseNames(running));
      const payload: UrgentPayload = { rows, warnings: warnings.slice(0, 50), fetchedAt: new Date(now).toISOString(), ...parseStatus(dashboard, log) };
      cached = { payload, at: now, sheetId };
      return payload;
    } finally {
      inFlight = undefined;
    }
  })();
  return inFlight;
}
