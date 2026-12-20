'use client';

import { useMemo, useState } from 'react';
import { agg, compact, coverage, mLabel, money, monthSpan, num, pct, type Agg } from '@/engine/dashboard/metrics';
import type { DashRow } from '@/engine/dashboard/types';
import s from '../dashboard.module.css';
import { BarPanels, type Panel } from '../ui/charts';
import { Expander, Ico, MultiSelect, Seg, type IconName } from '../ui/bits';

export interface TopFilters {
  readonly adv: readonly string[];
  readonly year: string;
  readonly month: string;
}

/* ---------------- what the sheet holds ---------------- */

export function SheetSummary({ rows }: { rows: readonly DashRow[] }) {
  const cov = useMemo(() => coverage(rows), [rows]);
  const months = rows.map((r) => r.month).sort();
  const withGaps = cov.filter((c) => c.gaps.length);
  return (
    <section className={s.card} aria-label="What is in the sheet">
      <div className={s.sheetBar} style={{ boxShadow: 'none', border: 0, padding: 0 }}>
        <div className={s.sheetFacts}>
          <span>
            <b>{num(rows.length)}</b> rows
          </span>
          <span>
            <b>{cov.length}</b> advertisers
          </span>
          <span>
            <b>{mLabel(months[0] ?? '')}</b> to <b>{mLabel(months[months.length - 1] ?? '')}</b>
          </span>
          <span>
            <b>{withGaps.length}</b> advertiser{withGaps.length === 1 ? '' : 's'} with gaps
          </span>
        </div>
      </div>
      <Expander note="Which months each advertiser has in the sheet, and the months missing between its first and last." openLabel="See what's in the sheet" closeLabel="Hide">
        <div className={s.tableWrap}>
          <table className={s.covTable}>
            <thead>
              <tr>
                <th>Advertiser</th>
                <th>First month</th>
                <th>Last month</th>
                <th>Months with data</th>
                <th>Missing in between</th>
              </tr>
            </thead>
            <tbody>
              {cov.map((c) => (
                <tr key={c.advertiser}>
                  <td>{c.advertiser}</td>
                  <td className={s.num}>{mLabel(c.first)}</td>
                  <td className={s.num}>{mLabel(c.last)}</td>
                  <td className={s.num}>{c.months}</td>
                  <td>
                    {c.gaps.length ? (
                      <span className={s.gapList}>
                        {c.gaps.map((g) => (
                          <span key={g}>{mLabel(g)}</span>
                        ))}
                      </span>
                    ) : (
                      <span className={s.noGap}>None</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Expander>
    </section>
  );
}

/* ---------------- filters ---------------- */

export function Filters({ rows, advertisers, value, onChange, brand, onBrand }: {
  rows: readonly DashRow[];
  advertisers: readonly string[];
  value: TopFilters;
  onChange: (f: TopFilters) => void;
  brand: boolean;
  onBrand: (b: boolean) => void;
}) {
  const months = useMemo(() => [...new Set(rows.map((r) => r.month))].sort().reverse(), [rows]);
  const years = [...new Set(months.map((m) => m.slice(0, 4)))];
  return (
    <div className={s.filters} id="overview">
      <div className={s.fld}>
        Advertisers
        <MultiSelect label="Advertisers" options={advertisers} selected={value.adv} onChange={(adv) => onChange({ ...value, adv })} />
      </div>
      <label className={s.fld}>
        Year
        <select value={value.year} style={{ minWidth: 110 }} onChange={(e) => onChange({ ...value, year: e.target.value, month: 'all' })}>
          <option value="all">All years</option>
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </label>
      <label className={s.fld}>
        Month
        <select value={value.month} style={{ minWidth: 130 }} onChange={(e) => onChange({ ...value, month: e.target.value })}>
          <option value="all">All months</option>
          {months
            .filter((m) => value.year === 'all' || m.startsWith(value.year))
            .map((m) => (
              <option key={m} value={m}>
                {mLabel(m)}
              </option>
            ))}
        </select>
      </label>
      <label className={s.toggle} title="Campaigns sold on impressions with an implied CPC above A$2 are left out of every CPC figure. CPM always counts them.">
        <input type="checkbox" checked={brand} onChange={(e) => onBrand(e.target.checked)} />
        Leave brand buys out of CPC
      </label>
      <button
        type="button"
        className={`${s.btn} ${s.pushRight}`}
        onClick={() => {
          onChange({ adv: [], year: 'all', month: 'all' });
          onBrand(true);
        }}
      >
        Reset
      </button>
    </div>
  );
}

/* ---------------- KPI cards ---------------- */

function Kpi({ cls, icon, label, value, full, note }: { cls: string | undefined; icon: IconName; label: string; value: string; full: string; note: React.ReactNode }) {
  return (
    <div className={`${s.kpi} ${cls}`} title={`${label}: ${full}`}>
      <div className={s.kpiTop}>
        <span className={s.kpiIcon}>
          <Ico name={icon} />
        </span>
        <span className={s.kpiLabel}>{label}</span>
      </div>
      <div className={s.kpiValue}>{value}</div>
      <div className={s.kpiNote}>{note}</div>
    </div>
  );
}

export function Kpis({ a, brand }: { a: Agg; brand: boolean }) {
  return (
    <section className={s.kpis} aria-label="Totals">
      <div className={`${s.kRow} ${s.kRow4}`}>
        <Kpi cls={s.k1} icon="money" label="Media cost" value={compact(a.media, true)} full={money(a.media)} note={<><b>{money(a.media, 0)}</b> to publishers</>} />
        <Kpi cls={s.k2} icon="stack" label="Total cost" value={compact(a.total, true)} full={money(a.total)} note={<><b>{pct(a.media ? (a.total - a.media) / a.media : null, 1)}</b> above media</>} />
        <Kpi cls={s.k3} icon="eye" label="Impressions" value={compact(a.impr)} full={num(a.impr)} note={<b>{num(a.impr)}</b>} />
        <Kpi cls={s.k4} icon="click" label="Clicks" value={compact(a.clicks)} full={num(a.clicks)} note={<b>{num(a.clicks)}</b>} />
      </div>
      <div className={`${s.kRow} ${s.kRow3}`}>
        <Kpi cls={s.k5} icon="tag" label="eCPM" value={money(a.cpm)} full={money(a.cpm, 4)} note="per 1,000 impressions" />
        <Kpi cls={s.k6} icon="target" label="eCPC" value={money(a.cpc, 3)} full={money(a.cpc, 4)} note={brand ? 'brand buys left out' : 'all rows'} />
        <Kpi cls={s.k7} icon="pct" label="CTR" value={pct(a.ctr)} full={pct(a.ctr, 4)} note="clicks ÷ impressions" />
      </div>
    </section>
  );
}

/* ---------------- rates over time ---------------- */

type RMode = 'both' | 'cpm' | 'cpc' | 'spend';
const fmtCpm = (v: number, full?: boolean) => 'A$' + v.toFixed(full ? 3 : 2);
const fmtCpc = (v: number, full?: boolean) => 'A$' + v.toFixed(full ? 4 : 3);
const fmtSpend = (v: number, full?: boolean) => (full ? money(v, 0) : v >= 1000 ? 'A$' + (v / 1000).toFixed(v >= 10000 ? 0 : 1) + 'k' : 'A$' + Math.round(v));

export function RatesCard({ rows, adv, brand }: { rows: readonly DashRow[]; adv: readonly string[]; brand: boolean }) {
  const [mode, setMode] = useState<RMode>('both');
  const { labels, aggs, all } = useMemo(() => {
    const by = new Map<string, DashRow[]>();
    for (const r of rows) by.set(r.month, [...(by.get(r.month) ?? []), r]);
    const ms = [...by.keys()].sort();
    // Every month between the first and the last, so a month missing from the sheet shows as a gap.
    const first = ms[0];
    const lastM = ms[ms.length - 1];
    const labels = first && lastM ? monthSpan(first, lastM) : [];
    const aggs = labels.map((m) => {
      const g = by.get(m);
      return g ? agg(g, 'total', brand) : null;
    });
    return { labels, aggs, all: agg(rows, 'total', brand) };
  }, [rows, brand]);

  const cpm: Panel = { name: 'eCPM', title: 'eCPM (A$)', hex: '#2447d6', grad: 'gBlue', values: aggs.map((q) => q?.cpm ?? null), fmt: fmtCpm };
  const cpc: Panel = { name: 'eCPC', title: 'eCPC (A$)', hex: '#6c5ce7', grad: 'gViolet', values: aggs.map((q) => q?.cpc ?? null), fmt: fmtCpc };
  const spend: Panel = { name: 'Spend', title: 'Spend per month (A$, total cost)', hex: '#0e8f82', grad: 'gTeal', values: aggs.map((q) => q?.total ?? null), fmt: fmtSpend };
  const panels = mode === 'both' ? [cpm, cpc] : mode === 'cpm' ? [cpm] : mode === 'cpc' ? [cpc] : [spend];
  const who = adv.length ? (adv.length === 1 ? adv[0] : `${adv.length} selected advertisers`) + ' combined' : 'All advertisers combined';
  const missing = labels.filter((_, i) => !aggs[i]).length;

  return (
    <section className={s.card} id="rates">
      <div className={s.cardHead}>
        <div>
          <h2>eCPM, eCPC &amp; spend over time</h2>
          <p>{who}, monthly, on total cost (AUD).</p>
        </div>
        <Seg label="Chart" value={mode} onChange={setMode} options={[['both', 'Both'], ['cpm', 'eCPM only'], ['cpc', 'eCPC only'], ['spend', 'Spend']]} />
      </div>
      <div className={s.chartBox}>
        <div className={s.rateHead}>
          <div className={s.axisKey}>
            {mode === 'spend' ? (
              <span>
                <i style={{ background: spend.hex }} />
                Spend total <b>{money(all.total, 0)}</b>
              </span>
            ) : (
              <>
                {mode !== 'cpc' ? (
                  <span>
                    <i style={{ background: cpm.hex }} />
                    eCPM overall <b>{money(all.cpm)}</b>
                  </span>
                ) : null}
                {mode !== 'cpm' ? (
                  <span>
                    <i style={{ background: cpc.hex }} />
                    eCPC overall <b>{money(all.cpc, 3)}</b>
                  </span>
                ) : null}
              </>
            )}
          </div>
          <span className={s.hint}>
            {missing ? `${missing} month${missing === 1 ? '' : 's'} with no data show as gaps · ` : ''}hover a month for spend, impressions and clicks
          </span>
        </div>
        <BarPanels labels={labels} panels={panels} extra={aggs} />
      </div>
    </section>
  );
}
