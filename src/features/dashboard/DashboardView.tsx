'use client';

import { useMemo, useState } from 'react';
import { agg, rowsToCsv } from '@/engine/dashboard/metrics';
import type { DashPayload } from '@/engine/dashboard/types';
import { useAuth } from '@/features/auth/AuthProvider';
import { Notice } from '@/components/Notice';
import s from './dashboard.module.css';
import { CompareSection } from './sections/Compare';
import { Filters, Kpis, RatesCard, SheetSummary, type TopFilters } from './sections/Overview';
import { Ico, TipProvider } from './ui/bits';
import { useDashboardData } from './useDashboardData';

/** Dashboard page: loads the central sheet, then shows it. Nothing on this page uses made-up data. */
export function DashboardView() {
  const state = useDashboardData();
  const { signIn } = useAuth();

  const head = (actions?: React.ReactNode) => (
    <div className={s.head}>
      <div>
        <div className={s.crumb}>Dashboard · CPM &amp; CPC comparison</div>
        <h1>CPM &amp; CPC comparison</h1>
        <p className={s.lead}>DV360 spend, eCPM and eCPC for every advertiser, from the central data sheet.</p>
      </div>
      {actions ? <div className={s.headActions}>{actions}</div> : null}
    </div>
  );

  if (state.status === 'loading') {
    return (
      <div className={s.root}>
        {head()}
        <Notice kind="info" title="Loading the central sheet…" />
      </div>
    );
  }
  if (state.status === 'error') {
    const e = state.error;
    return (
      <div className={s.root}>
        {head()}
        <Notice kind="bad" title={e.title}>
          <p style={{ marginTop: 4 }}>{e.action}</p>
        </Notice>
        <div>
          {e.signIn ? (
            <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={() => void signIn()}>
              Sign in with Google
            </button>
          ) : e.retryable ? (
            <button type="button" className={s.btn} onClick={() => state.reload(false)}>
              Try again
            </button>
          ) : null}
        </div>
      </div>
    );
  }
  return <Ready data={state.data} refreshing={state.refreshing} refreshError={state.refreshError?.title ?? null} onRefresh={() => state.reload(true)} head={head} />;
}

function Ready({ data, refreshing, refreshError, onRefresh, head }: {
  data: DashPayload;
  refreshing: boolean;
  refreshError: string | null;
  onRefresh: () => void;
  head: (actions?: React.ReactNode) => React.ReactNode;
}) {
  const rows = data.rows;
  const advertisers = useMemo(() => [...new Set(rows.map((r) => r.advertiser))].sort((a, b) => a.localeCompare(b)), [rows]);
  const [f, setF] = useState<TopFilters>({ adv: [], year: 'all', month: 'all' });
  const [brand, setBrand] = useState(true);

  const okAdv = (a: string) => !f.adv.length || f.adv.includes(a);
  const trendRows = rows.filter((r) => okAdv(r.advertiser) && (f.year === 'all' || r.month.startsWith(f.year)));
  const topRows = trendRows.filter((r) => f.month === 'all' || r.month === f.month);
  const loaded = new Date(data.fetchedAt).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' });

  const exportCsv = () => {
    const blob = new Blob(['\ufeff' + rowsToCsv(topRows)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dashboard-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const actions = (
    <>
      <span className={s.sync}>
        <span className={s.dot} />
        Central sheet · loaded {loaded}
      </span>
      <button type="button" className={s.btn} onClick={onRefresh} disabled={refreshing}>
        <Ico name="refresh" />
        {refreshing ? 'Refreshing…' : 'Refresh'}
      </button>
      <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={exportCsv} disabled={!topRows.length} title="Download the rows behind the numbers at the top (current filters) as CSV">
        <Ico name="download" />
        Export CSV
      </button>
    </>
  );

  return (
    <TipProvider>
      <div className={s.root}>
        {head(actions)}
        {refreshError ? <Notice kind="warn" title={`Refresh failed: ${refreshError}`}>Showing the data loaded at {loaded}.</Notice> : null}
        {data.warnings.length ? (
          <Notice kind="warn" title={`${data.warnings.length} row${data.warnings.length === 1 ? ' was' : 's were'} skipped in the sheet`} items={data.warnings.slice(0, 8).map((w) => `Row ${w.row}: ${w.message}`)} />
        ) : null}
        {!rows.length ? (
          <Notice kind="info" title="The All Data tab has no rows yet.">
            Add data to the advertiser tabs of the central sheet, then press Refresh.
          </Notice>
        ) : (
          <>
            <SheetSummary rows={rows} />
            <nav className={s.jump} aria-label="On this page">
              <a href="#overview">Overview</a>
              <a href="#rates">Rates over time</a>
              <a href="#compare">Compare periods</a>
            </nav>
            <Filters rows={rows} advertisers={advertisers} value={f} onChange={setF} brand={brand} onBrand={setBrand} />
            <Kpis a={agg(topRows, 'total', brand)} brand={brand} />
            <RatesCard rows={trendRows} adv={f.adv} brand={brand} />
            <CompareSection rows={rows} advertisers={advertisers} brand={brand} />
          </>
        )}
      </div>
    </TipProvider>
  );
}
