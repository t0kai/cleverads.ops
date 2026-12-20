/** One advertiser, one month, from the central sheet's "All Data" tab. Money is AUD. */
export interface DashRow {
  readonly advertiser: string;
  /** YYYY-MM */
  readonly month: string;
  readonly impressions: number;
  readonly clicks: number;
  readonly media: number;
  readonly dv: number;
  readonly fs: number;
  readonly total: number;
}

export interface DashWarning {
  /** Row number as people see it in the sheet (1 = heading row). */
  readonly row: number;
  readonly message: string;
}

export interface DashPayload {
  readonly rows: readonly DashRow[];
  readonly warnings: readonly DashWarning[];
  readonly fetchedAt: string;
}
