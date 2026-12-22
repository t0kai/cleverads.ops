/** One running DV360 campaign that ends soon, from the "Ending in 7 Days" tab. */
export interface UrgentRow {
  readonly advertiser: string;
  readonly campaign: string;
  /** YYYY-MM-DD */
  readonly end: string;
  /** Clicks so far (the sheet counts them up to yesterday). */
  readonly clicks: number;
  /** From the Click Target column; null when the cell is empty. */
  readonly target: number | null;
  /** How many campaign names (copies like "2nd") run under it, from "Running Campaigns". */
  readonly names: number;
}

export interface UrgentWarning {
  readonly row: number;
  readonly message: string;
}

export interface UrgentPayload {
  readonly rows: readonly UrgentRow[];
  readonly warnings: readonly UrgentWarning[];
  readonly fetchedAt: string;
  /** Last day the clicks cover, YYYY-MM-DD, or null if the sheet does not say. */
  readonly dataAsOf: string | null;
  /** When the sheet was last refreshed, as the sheet writes it (e.g. "22 Dec 2026 20:23"). */
  readonly updatedAt: string | null;
}
