'use client';

import { Fragment, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { addDays, calc, dayLabel, dayMonth, daysBetween, longDate, prettyUpdated, splitByToday, todayIn, urgency, weekday, whenText, type Calc } from '@/engine/urgent/urgent';
import type { UrgentPayload, UrgentRow } from '@/engine/urgent/types';
import { useAuth } from '@/features/auth/AuthProvider';
import s from './urgent.module.css';
import { useUrgentData } from './useUrgentData';

/** Dashboard › Urgent campaigns. Shows only what the "Campaigns End Date" sheet holds. */

const num = (v: number) => Math.round(v).toLocaleString('en-AU');
const rowKey = (r: UrgentRow) => `${r.advertiser}|${r.campaign}|${r.end}`;

const ICONS = {
  clock: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 7v5l3 2'],
  refresh: ['M21 12a9 9 0 1 1-3-6.7L21 8', 'M21 3v5h-5'],
  cal: ['M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z', 'M3 10h18M8 3v4M16 3v4'],
  users: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8'],
  alert: ['M12 9v4M12 17h.01', 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z'],
  click: ['m9 9 5 12 1.8-5.2L21 14z'],
  info: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 8h.01M11 12h1v4h1'],
} as const;
function Ico({ name, size }: { name: keyof typeof ICONS; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" width={size} height={size}>
      {ICONS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

function Head({ children }: { children?: ReactNode }) {
  return (
    <div className={s.head}>
      <div>
        <div className={s.crumb}>Dashboard · Urgent campaigns</div>
        <h1>Urgent campaigns</h1>
        <p className={s.lead}>Running campaigns from every advertiser that end in the next 7 days, and how many clicks each still needs per day.</p>
      </div>
      {children ? <div className={s.actions}>{children}</div> : null}
    </div>
  );
}

export function UrgentView() {
  const state = useUrgentData();
  const { signIn } = useAuth();

  if (state.status === 'loading') {
    return (
      <div className={s.root} aria-busy="true">
        <Head />
        <p className={s.lead} role="status">
          Loading campaigns from the sheet…
        </p>
        <div className={s.skel} />
        <div className={s.skel} style={{ height: 320 }} />
      </div>
    );
  }
  if (state.status === 'error') {
    const e = state.error;
    return (
      <div className={s.root}>
        <Head />
        <div className={`${s.note} ${s.noteBad}`} role="alert">
          <Ico name="alert" size={16} />
          <div>
            <b>{e.title}</b>
            <div>{e.action}</div>
          </div>
        </div>
        <div>
          {e.signIn ? (
            <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={() => void signIn()}>
              Sign in with Google
            </button>
          ) : e.retryable ? (
            <button type="button" className={s.btn} onClick={() => state.reload(false)}>
              <Ico name="refresh" />
              Try again
            </button>
          ) : null}
        </div>
      </div>
    );
  }
  return <Ready data={state.data} refreshing={state.refreshing} refreshError={state.refreshError?.title ?? null} onRefresh={() => state.reload(true)} />;
}

type SortKey = 'end' | 'adv' | 'camp' | 'clicks' | 'target' | 'rem' | 'pct' | 'perDay' | 'status';
type StatusFilter = 'all' | 'push' | 'met';

const BASE_COLS: readonly (readonly [SortKey, string, boolean, string])[] = [
  ['adv', 'Advertiser', false, 'The advertiser in DV360.'],
  ['camp', 'Campaign', false, 'Campaign name in DV360. ×2, ×3 = how many names (copies like "2nd") run under it.'],
  ['end', 'Ends', false, 'Campaign end date.'],
  ['clicks', 'Clicks so far', true, 'Clicks up to the "data as of" date.'],
];
const TARGET_COLS: readonly (readonly [SortKey, string, boolean, string])[] = [
  ['target', 'Click target', true, 'From the Click Target column of the sheet.'],
  ['rem', 'Remaining', true, 'Click target minus clicks so far.'],
  ['pct', 'Delivered', true, 'Clicks so far as a share of the click target.'],
  ['perDay', 'Per day needed', true, 'Remaining clicks ÷ days left, today included.'],
  ['status', 'Status', false, 'Needs a push = target not reached yet. Target met = clicks so far are at or above the target.'],
];

function Ready({ data, refreshing, refreshError, onRefresh }: { data: UrgentPayload; refreshing: boolean; refreshError: string | null; onRefresh: () => void }) {
  // "Today" where the campaigns run; worked out again whenever fresh data arrives.
  const today = useMemo(() => todayIn(), [data.fetchedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const { live, ended } = useMemo(() => splitByToday(data.rows, today), [data.rows, today]);
  const withT = live.some((r) => r.target != null);
  const calcs = useMemo(() => new Map(live.map((r) => [rowKey(r), calc(r, today)])), [live, today]);
  const cOf = (r: UrgentRow): Calc => calcs.get(rowKey(r)) ?? calc(r, today);

  const [day, setDay] = useState<string | null>(null);
  const [adv, setAdv] = useState('all');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'end', dir: 1 });
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const statusOn: StatusFilter = withT ? status : 'all';

  const advertisers = useMemo(() => [...new Set(live.map((r) => r.advertiser))].sort((a, b) => a.localeCompare(b)), [live]);
  const advOn = adv === 'all' || advertisers.includes(adv) ? adv : 'all';
  const reset = () => {
    setDay(null);
    setAdv('all');
    setStatus('all');
    setQ('');
  };

  const base = live.filter((r) => (advOn === 'all' || r.advertiser === advOn) && (!day || r.end === day));
  const query = q.trim().toLowerCase();
  const val = (r: UrgentRow, k: SortKey): number | string => {
    const c = cOf(r);
    if (k === 'end') return r.end;
    if (k === 'adv') return r.advertiser.toLowerCase();
    if (k === 'camp') return r.campaign.toLowerCase();
    if (k === 'clicks') return r.clicks;
    if (k === 'target') return r.target ?? -1;
    if (k === 'rem') return c.remaining ?? -1;
    if (k === 'pct') return c.delivered ?? -1;
    if (k === 'perDay') return c.perDay ?? -1;
    return c.status === 'push' ? 0 : c.status === 'met' ? 1 : 2;
  };
  const rows = base
    .filter((r) => (statusOn === 'all' || cOf(r).status === statusOn) && (!query || `${r.advertiser} ${r.campaign}`.toLowerCase().includes(query)))
    .sort((a, b) => {
      const x = val(a, sort.key);
      const y = val(b, sort.key);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir || a.end.localeCompare(b.end) || a.advertiser.localeCompare(b.advertiser) || a.campaign.localeCompare(b.campaign);
    });

  const push = live.filter((r) => cOf(r).status === 'push');
  const stillNeeded = push.reduce((t, r) => t + (cOf(r).remaining ?? 0), 0);
  const cols = withT ? [...BASE_COLS, ...TARGET_COLS] : BASE_COLS;
  const days = Array.from({ length: 8 }, (_, i) => addDays(today, i));
  const perDayCount = days.map((d) => live.filter((r) => r.end === d).length);
  const maxDay = Math.max(1, ...perDayCount);
  const stale = data.dataAsOf ? daysBetween(data.dataAsOf, today) : 0;
  const loadedAt = new Date(data.fetchedAt).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' });

  const toggleRow = (k: string) =>
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const onSort = (k: SortKey) => setSort((x) => (x.key === k ? { key: k, dir: x.dir === 1 ? -1 : 1 } : { key: k, dir: k === 'perDay' || k === 'rem' || k === 'clicks' ? -1 : 1 }));
  const kpi = (cls: string | undefined, icon: keyof typeof ICONS, label: string, value: string, note: string, on: boolean, act: () => void) => (
    <button type="button" className={`${s.kpi} ${cls ?? ''} ${on ? s.kpiSel : ''}`} onClick={act} aria-pressed={on}>
      <div className={s.kpiTop}>
        <span className={s.kpiIcon}>
          <Ico name={icon} />
        </span>
        <span className={s.kpiLabel}>{label}</span>
      </div>
      <div className={s.kpiValue}>{value}</div>
      <div className={s.kpiNote}>{note}</div>
    </button>
  );

  return (
    <div className={s.root}>
      <Head>
        <div className={s.fresh} title="From the sheet's Dashboard and Log tabs">
          <span className={s.fIcon}>
            <Ico name="clock" />
          </span>
          <div className={s.fTxt}>
            <span className={s.fLabel}>Data as of</span>
            <b>{data.dataAsOf ? longDate(data.dataAsOf) : 'Not stated'}</b>
          </div>
          <span className={s.fSep} />
          <div className={s.fTxt}>
            <span className={s.fLabel}>Last updated</span>
            <b>{data.updatedAt ? prettyUpdated(data.updatedAt) : `Loaded ${loadedAt}`}</b>
          </div>
        </div>
        <button type="button" className={`${s.btn} ${refreshing ? s.spin : ''}`} onClick={onRefresh} disabled={refreshing}>
          <Ico name="refresh" />
          {refreshing ? 'Refreshing…' : 'Refresh'}
        </button>
      </Head>

      {refreshError ? (
        <div className={`${s.note} ${s.noteWarn}`} role="alert">
          <Ico name="alert" size={16} />
          <span>
            <b>Refresh failed:</b> {refreshError} Showing the data loaded at {loadedAt}.
          </span>
        </div>
      ) : null}
      {stale > 1 && data.dataAsOf ? (
        <div className={`${s.note} ${s.noteWarn}`}>
          <Ico name="clock" size={16} />
          <span>
            <b>The sheet may be out of date.</b> Its clicks only go up to {longDate(data.dataAsOf)}, so remaining clicks could be lower than shown. Update the sheet, then press Refresh.
          </span>
        </div>
      ) : null}
      {ended.length ? (
        <div className={`${s.note} ${s.noteInfo}`}>
          <Ico name="info" size={16} />
          <span>
            {ended.length} campaign{ended.length === 1 ? '' : 's'} in the sheet already ended, so {ended.length === 1 ? 'it is' : 'they are'} not shown. They drop off the next time the sheet updates.
          </span>
        </div>
      ) : null}
      {data.warnings.length ? (
        <div className={`${s.note} ${s.noteWarn}`}>
          <Ico name="alert" size={16} />
          <div>
            <b>
              {data.warnings.length} row{data.warnings.length === 1 ? ' was' : 's were'} skipped or partly read in the sheet:
            </b>
            <ul>
              {data.warnings.slice(0, 6).map((w) => (
                <li key={`${w.row}-${w.message}`}>
                  Row {w.row}: {w.message}
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      {!live.length ? (
        <section className={s.card}>
          <div className={s.empty}>
            <b>No running campaign ends in the next 7 days.</b>
            The &quot;Ending in 7 Days&quot; tab of the sheet is empty right now.
          </div>
        </section>
      ) : (
        <>
          <section className={`${s.kpis} ${withT ? s.c3 : s.c2}`} aria-label="Summary">
            {kpi(s.kBlue, 'cal', 'Ending in 7 days', String(live.length), `campaign${live.length === 1 ? '' : 's'} · ${advertisers.length} advertiser${advertisers.length === 1 ? '' : 's'}`, false, reset)}
            {withT ? (
              <>
                {kpi(s.kAmber, 'alert', 'Need a push', String(push.length), 'click target not reached yet', statusOn === 'push', () => {
                  setStatus(statusOn === 'push' ? 'all' : 'push');
                  setDay(null);
                })}
                {kpi(s.kViolet, 'click', 'Clicks still needed', num(stillNeeded), 'across campaigns that need a push', statusOn === 'push', () => {
                  setStatus('push');
                  setDay(null);
                })}
              </>
            ) : (
              kpi(s.kViolet, 'users', 'Advertisers', String(advertisers.length), 'with a campaign ending this week', false, reset)
            )}
          </section>

          <section className={s.card} aria-label="Next 7 days">
            <div className={s.weekHead}>
              <div>
                <h2>Next 7 days</h2>
                <p>How many campaigns end each day. Click a day to show only those.</p>
              </div>
              {day ? (
                <button type="button" className={s.linkBtn} onClick={() => setDay(null)}>
                  Show all 7 days
                </button>
              ) : null}
            </div>
            <div className={s.week}>
              {days.map((d, i) => {
                const n = perDayCount[i] ?? 0;
                return (
                  <button
                    key={d}
                    type="button"
                    className={`${s.day} ${[s.u0, s.u1, s.u2][urgency(i)] ?? ''} ${day === d ? s.daySel : ''}`}
                    disabled={!n}
                    aria-pressed={day === d}
                    aria-label={`${dayLabel(d)}: ${n} campaign${n === 1 ? '' : 's'} ending`}
                    onClick={() => setDay((x) => (x === d ? null : d))}
                  >
                    <small>{i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : weekday(d)}</small>
                    <b>{dayMonth(d)}</b>
                    <span className={s.cnt}>{n}</span>
                    <span className={s.bar}>
                      <i style={{ width: `${(n / maxDay) * 100}%` }} />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className={s.card} aria-label="Campaigns">
            <div className={s.filters}>
              <label className={s.fld}>
                Advertiser
                <select className={s.select} value={advOn} onChange={(e) => setAdv(e.target.value)}>
                  <option value="all">All advertisers ({advertisers.length})</option>
                  {advertisers.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </label>
              {withT ? (
                <div className={s.fld}>
                  Status
                  <div className={s.chips} role="group" aria-label="Status">
                    {(
                      [
                        ['all', 'All', base.length],
                        ['push', 'Needs a push', base.filter((r) => cOf(r).status === 'push').length],
                        ['met', 'Target met', base.filter((r) => cOf(r).status === 'met').length],
                      ] as const
                    ).map(([k, label, n]) => (
                      <button key={k} type="button" className={`${s.chip} ${statusOn === k ? s.chipOn : ''}`} aria-pressed={statusOn === k} onClick={() => setStatus(k)}>
                        {label} <b>{n}</b>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              <label className={`${s.fld} ${s.right}`}>
                Search
                <input className={s.search} type="search" placeholder="Campaign or advertiser" value={q} onChange={(e) => setQ(e.target.value)} />
              </label>
            </div>

            <div className={s.tableWrap}>
              <table className={`${s.table} ${withT ? '' : s.wide}`}>
                <thead>
                  <tr>
                    {cols.map(([k, label, right, help]) => (
                      <th key={k} className={`${right ? s.r : ''} ${sort.key === k ? s.sorted : ''}`} aria-sort={sort.key === k ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                        <button type="button" className={s.thBtn} title={help} onClick={() => onSort(k)}>
                          {label}
                          {sort.key === k ? <span className={s.arr}>{sort.dir === 1 ? '▲' : '▼'}</span> : null}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {!rows.length ? (
                    <tr>
                      <td colSpan={cols.length}>
                        <div className={s.empty}>
                          <b>No campaign matches these filters.</b>
                          <button type="button" className={s.linkBtn} onClick={reset}>
                            Clear filters
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    rows.map((r, i) => {
                      const c = cOf(r);
                      const k = rowKey(r);
                      const isOpen = open.has(k);
                      const prev = rows[i - 1];
                      const newGroup = sort.key === 'end' && (!prev || prev.end !== r.end);
                      const groupSize = newGroup ? rows.filter((x) => x.end === r.end).length : 0;
                      const pill = [s.pd0, s.pd1, s.pd2][urgency(c.daysLeft)] ?? '';
                      const onKey = (e: KeyboardEvent) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggleRow(k);
                        }
                      };
                      return (
                        <Fragment key={k}>
                          {newGroup ? (
                            <tr className={s.grp}>
                              <td colSpan={cols.length}>
                                <span className={s.when}>
                                  {dayLabel(r.end)} <span className={`${s.pill} ${pill}`}>{whenText(c.daysLeft)}</span>
                                  <span className={s.grpCount}>
                                    {groupSize} campaign{groupSize === 1 ? '' : 's'}
                                  </span>
                                </span>
                              </td>
                            </tr>
                          ) : null}
                          <tr className={s.row} tabIndex={0} aria-expanded={isOpen} onClick={() => toggleRow(k)} onKeyDown={onKey}>
                            <td className={s.adv}>{r.advertiser}</td>
                            <td>
                              <div className={s.camp} title={r.campaign}>
                                {r.campaign}
                                {r.names > 1 ? <span className={s.copies}>×{r.names}</span> : null}
                              </div>
                            </td>
                            <td className={s.ends}>
                              <span className={`${s.pill} ${pill}`}>{c.daysLeft === 0 ? 'Today' : c.daysLeft === 1 ? 'Tomorrow' : dayLabel(r.end)}</span>
                            </td>
                            <td className={s.num}>{num(r.clicks)}</td>
                            {withT ? <TargetCells r={r} c={c} /> : null}
                          </tr>
                          {isOpen ? (
                            <tr className={s.detail}>
                              <td colSpan={cols.length}>
                                <div className={s.det}>
                                  {r.target != null && c.remaining != null ? (
                                    <div>
                                      <small>Clicks per day, worked out</small>
                                      {c.remaining === 0 ? (
                                        <>
                                          Target reached: <b>{num(r.clicks)}</b> of <b>{num(r.target)}</b> ({num(r.clicks - r.target)} over).
                                        </>
                                      ) : (
                                        <>
                                          <code>
                                            {num(c.remaining)} remaining ÷ {c.days} day{c.days === 1 ? '' : 's'}
                                          </code>{' '}
                                          (today to {dayLabel(r.end)}) = <b>{num(c.perDay ?? 0)} clicks a day</b>.
                                        </>
                                      )}
                                    </div>
                                  ) : null}
                                  <div>
                                    <small>Campaign</small>
                                    {r.campaign}
                                  </div>
                                  <div>
                                    <small>In DV360</small>
                                    {r.names} campaign name{r.names === 1 ? '' : 's'} running{r.names > 1 ? ' (incl. copies like "2nd")' : ''}. Ends <b>{dayLabel(r.end)}</b>.
                                    {data.dataAsOf ? (
                                      <>
                                        {' '}
                                        Clicks counted up to <b>{longDate(data.dataAsOf)}</b>.
                                      </>
                                    ) : null}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          ) : null}
                        </Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {withT ? (
              <p className={s.foot}>
                <b>Per day needed</b> = remaining clicks ÷ days left, today included (the sheet counts clicks up to yesterday). A campaign ending today needs all its remaining clicks today. Click a row for the details.
              </p>
            ) : (
              <p className={s.foot}>Click a row for the details. Add click targets in the sheet&apos;s Click Target column to see remaining clicks and clicks needed per day.</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function TargetCells({ r, c }: { r: UrgentRow; c: Calc }) {
  const blank = <span className={s.na}>–</span>;
  if (r.target == null || c.remaining == null || c.delivered == null || c.perDay == null) {
    return (
      <>
        <td className={s.num}>{blank}</td>
        <td className={s.num}>{blank}</td>
        <td>{blank}</td>
        <td className={s.num}>{blank}</td>
        <td>{blank}</td>
      </>
    );
  }
  const fill = c.status === 'met' ? s.fillDone : c.daysLeft <= 2 ? s.fillLate : '';
  return (
    <>
      <td className={s.num}>{num(r.target)}</td>
      <td className={s.num}>{num(c.remaining)}</td>
      <td>
        <div className={s.prog} title={`${Math.round(c.delivered * 100)}% of the click target`}>
          <div className={s.track}>
            <div className={`${s.fill} ${fill}`} style={{ width: `${Math.min(100, c.delivered * 100)}%` }} />
          </div>
          <span>{Math.round(c.delivered * 100)}%</span>
        </div>
      </td>
      <td className={s.num}>
        {c.perDay === 0 ? (
          <span className={s.zero}>0</span>
        ) : (
          <span className={`${s.need} ${c.daysLeft <= 1 || c.perDay >= 500 ? s.hot : ''}`}>
            {num(c.perDay)}
            <small>/day</small>
          </span>
        )}
      </td>
      <td>{c.status === 'met' ? <span className={`${s.st} ${s.stMet}`}>✓ Target met</span> : <span className={`${s.st} ${s.stPush}`}>▲ Needs a push</span>}</td>
    </>
  );
}
