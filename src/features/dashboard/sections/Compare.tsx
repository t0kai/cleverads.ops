'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  agg, BASIS_LABEL, chg, defaultsFor, money, monthsIn, num, pct, perAdvertiser, pLabel, QUICK_PICKS, rowsIn, shiftM, verdict, isBrand,
  type Basis, type Period, type PeriodType,
} from '@/engine/dashboard/metrics';
import type { DashRow } from '@/engine/dashboard/types';
import s from '../dashboard.module.css';
import { ChangeBars } from '../ui/charts';
import { Expander, Ico, Info, MultiSelect, Pill, Seg, useDismiss, useTip, type IconName } from '../ui/bits';
import { PeriodPanel, PeriodTile } from '../ui/PeriodPicker';

type Mode = 'same' | 'each';
interface CState {
  readonly type: PeriodType;
  readonly a: Period;
  readonly b: Period;
  readonly adv: readonly string[];
  readonly basis: Basis;
  readonly mode: Mode;
  readonly advA: string;
  readonly advB: string;
  readonly metric: 'cpm' | 'cpc';
}

const TYPES: readonly (readonly [PeriodType, string, IconName])[] = [
  ['month', 'Month', 'month'],
  ['quarter', 'Quarter', 'quarter'],
  ['year', 'Year', 'year'],
  ['range', 'Custom range', 'range'],
];
const ALL = 'all';
const advName = (a: string) => (a === ALL ? 'All advertisers' : a);
const pctTxt = (c: number) => `${Math.abs(c * 100).toFixed(1)}%`;
const moveTxt = (c: number | null) => (c == null ? '—' : Math.abs(c) < 0.005 ? 'about the same' : `${c > 0 ? 'up' : 'down'} ${pctTxt(c)}`);

export function CompareSection({ rows, advertisers, brand }: { rows: readonly DashRow[]; advertisers: readonly string[]; brand: boolean }) {
  const monthSet = useMemo(() => new Set(rows.map((r) => r.month)), [rows]);
  const last = useMemo(() => [...monthSet].sort().pop() ?? '', [monthSet]);
  const years = useMemo(() => {
    const ys = [...monthSet].map((m) => Number(m.slice(0, 4)));
    const out: number[] = [];
    for (let y = Math.min(...ys); y <= Math.max(...ys); y++) out.push(y);
    return out;
  }, [monthSet]);
  const hasMonth = useCallback((k: string) => monthSet.has(k), [monthSet]);

  const [c, setC] = useState<CState>(() => ({ type: 'quarter', ...defaultsFor('quarter', last), adv: [], basis: 'total', mode: 'same', advA: ALL, advB: ALL, metric: 'cpm' }));
  const update = (p: Partial<CState>) => setC((x) => ({ ...x, ...p }));
  const [open, setOpen] = useState<'a' | 'b' | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const duelRef = useDismiss(open !== null, close);
  const [flash, setFlash] = useState(false);
  const tileA = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(false), 2600);
    return () => clearTimeout(t);
  }, [flash]);

  const EACH = c.mode === 'each';
  const pick = (r: DashRow) => !c.adv.length || c.adv.includes(r.advertiser);
  const pickA = EACH ? (r: DashRow) => c.advA === ALL || r.advertiser === c.advA : pick;
  const pickB = EACH ? (r: DashRow) => c.advB === ALL || r.advertiser === c.advB : pick;
  const ra = rowsIn(rows, c.a, pickA);
  const rb = rowsIn(rows, c.b, pickB);
  const A = agg(ra, c.basis, brand);
  const B = agg(rb, c.basis, brand);
  const both = new Set(ra.map((r) => r.advertiser).filter((a) => rb.some((r) => r.advertiser === a)));
  const LA = agg(ra.filter((r) => both.has(r.advertiser)), c.basis, brand);
  const LB = agg(rb.filter((r) => both.has(r.advertiser)), c.basis, brand);
  const pA = pLabel(c.a, c.type);
  const pB = pLabel(c.b, c.type);
  const samePer = pA === pB;
  const nA = EACH ? (samePer ? advName(c.advA) : `${advName(c.advA)} · ${pA}`) : pA;
  const nB = EACH ? (samePer ? advName(c.advB) : `${advName(c.advB)} · ${pB}`) : pB;
  const cm = chg(A.cpm, B.cpm);
  const cc = chg(A.cpc, B.cpc);
  const lm = chg(LA.cpm, LB.cpm);
  const lc = chg(LA.cpc, LB.cpc);
  const v = verdict(cm, cc, EACH, nA, nB);

  let sub: ReactNode = null;
  if (EACH) sub = `Two different ${c.advA === c.advB ? 'periods' : 'advertisers'} side by side${samePer ? ` in ${pA}` : ''}. Positive % = B costs more than A.`;
  else if (both.size && lm != null && cm != null)
    sub =
      Math.abs(cm - lm) < 0.02 ? (
        `It's a real price change: the ${both.size} advertiser${both.size === 1 ? '' : 's'} in both periods moved the same way.`
      ) : (
        <>
          Part of it is <b>which advertisers ran</b>: the {both.size} in both periods moved {lm > 0 ? '+' : ''}
          {(lm * 100).toFixed(1)}% (eCPM).
        </>
      );
  else if (!both.size && ra.length && rb.length) sub = 'No advertiser ran in both periods, so this is a change in the mix, not in price.';

  // Projection: the same change again, one gap later (not for custom ranges or advertiser vs advertiser).
  const gapM = (Number(c.b.from.slice(0, 4)) - Number(c.a.from.slice(0, 4))) * 12 + (Number(c.b.from.slice(5)) - Number(c.a.from.slice(5)));
  const next = { from: shiftM(c.b.from, gapM), to: shiftM(c.b.to, gapM) };
  const projCpm = !EACH && c.type !== 'range' && gapM > 0 && cm != null && B.cpm != null ? B.cpm * (1 + cm) : null;
  const projCpc = projCpm != null && cc != null && B.cpc != null ? B.cpc * (1 + cc) : null;
  const showProj = projCpm != null && projCpc != null;

  const cov = (p: Period, pk: (r: DashRow) => boolean) => {
    const ms = monthsIn(p);
    return `${ms.filter((m) => rows.some((r) => pk(r) && r.month === m)).length} of ${ms.length} months`;
  };
  const br = [...ra, ...rb].filter(isBrand);
  const brSpend = br.reduce((t, r) => t + r.total, 0);
  const brAdvs = [...new Set(br.map((r) => r.advertiser))];
  const brTip = brAdvs
    .map((a) => {
      const rs = br.filter((r) => r.advertiser === a);
      return `${a} (${rs.length} month${rs.length === 1 ? '' : 's'}, worst A$${Math.max(...rs.map((r) => (r.clicks ? r.total / r.clicks : 0))).toFixed(2)} per click)`;
    })
    .join('; ');

  const setType = (type: PeriodType) => update({ type, ...defaultsFor(type, last) });
  const setMode = (mode: Mode) => {
    if (mode === 'each' && c.advA === ALL && c.advB === ALL) {
      // Start with the two biggest spenders in period B, same period on both sides.
      const spend = advertisers
        .map((a) => [a, rowsIn(rows, c.b, (r) => r.advertiser === a).reduce((t, r) => t + r.media, 0)] as const)
        .sort((x, y) => y[1] - x[1]);
      update({ mode, advA: spend[0]?.[0] ?? ALL, advB: spend[1]?.[0] ?? ALL, a: c.b });
    } else update({ mode });
  };
  const goPeriods = () => {
    if (EACH) update({ mode: 'same' });
    duelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setFlash(false);
    requestAnimationFrame(() => setFlash(true));
    setTimeout(() => tileA.current?.querySelector('button')?.focus({ preventScroll: true }), 600);
  };

  const advList = perAdvertiser(advertisers.filter((a) => !c.adv.length || c.adv.includes(a)), ra, rb, c.basis, brand);
  const inBoth = advList.filter((l) => l.inA && l.inB).sort((x, y) => y.spendB - x.spendB);
  const stopped = advList.filter((l) => l.inA && !l.inB);
  const started = advList.filter((l) => !l.inA && l.inB);
  const metricRows = inBoth
    .map((l) => ({ adv: l.adv, a: c.metric === 'cpm' ? l.cpmA : l.cpcA, b: c.metric === 'cpm' ? l.cpmB : l.cpcB }))
    .filter((r): r is { adv: string; a: number; b: number } => r.a != null && r.b != null);
  const tip = useTip();
  const H = (t: string, help: string, right = true) => (
    <th className={right ? s.r : undefined} onMouseMove={(e) => tip.show(help, e.clientX, e.clientY)} onMouseLeave={tip.hide}>
      <span>{t}</span>
    </th>
  );
  const BN = BASIS_LABEL[c.basis];
  const pc = (a: number, b: number) => {
    const x = chg(a, b);
    return x == null ? '—' : `${x > 0 ? 'rose' : 'fell'} ${pctTxt(x)}`;
  };

  return (
    <>
      <div className={s.sectionTitle} id="compare">
        <h2>Compare periods</h2>
        <span>Month · quarter · year · any range</span>
      </div>

      <section className={`${s.card} ${s.cmp2}`}>
        <div className={s.cmp2Head}>
          <div>
            <h2>Are we paying more or less than before?</h2>
            <p>Pick two periods. Everything below updates straight away.</p>
          </div>
          <div className={s.typeTabs} role="tablist" aria-label="Compare by">
            {TYPES.map(([t, label, icon]) => (
              <button key={t} type="button" role="tab" aria-selected={c.type === t} className={c.type === t ? s.on : undefined} onClick={() => setType(t)}>
                <Ico name={icon} />
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className={`${s.duel} ${flash ? s.flash : ''}`} ref={duelRef}>
          {(['a', 'b'] as const).map((side) => {
            const tile = (
              <div className={s.pp} key={side} ref={side === 'a' ? tileA : undefined}>
                <PeriodTile side={side} type={c.type} value={c[side]} adv={EACH ? advName(side === 'a' ? c.advA : c.advB) : null} open={open === side} onClick={() => setOpen((o) => (o === side ? null : side))} />
                {open === side ? (
                  <PeriodPanel
                    key={`${side}-${c.type}`}
                    side={side}
                    type={c.type}
                    value={c[side]}
                    years={years}
                    hasMonth={hasMonth}
                    onClose={close}
                    onPick={(p) => {
                      update({ [side]: p } as Partial<CState>);
                      close();
                    }}
                  />
                ) : null}
              </div>
            );
            return side === 'a' ? (
              tile
            ) : (
              <SwapAnd key="swap-b" onSwap={() => update({ a: c.b, b: c.a, ...(EACH ? { advA: c.advB, advB: c.advA } : {}) })}>
                {tile}
              </SwapAnd>
            );
          })}
        </div>

        {EACH ? (
          <div className={s.sideAdv}>
            <label>
              <i className={s.tag}>A</i>Advertiser for A
              <select value={c.advA} onChange={(e) => update({ advA: e.target.value })}>
                <option value={ALL}>All advertisers</option>
                {advertisers.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </label>
            <span />
            <label className={s.b}>
              <i className={`${s.tag} ${s.tagB}`}>B</i>Advertiser for B
              <select value={c.advB} onChange={(e) => update({ advB: e.target.value })}>
                <option value={ALL}>All advertisers</option>
                {advertisers.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}

        <div className={s.quick2}>
          <b>Quick picks</b>
          {QUICK_PICKS.map((q) => (
            <button key={q.label} type="button" className={s.chip} onClick={() => update(q.pick(last))}>
              {q.label}
            </button>
          ))}
        </div>

        <div className={s.optRow}>
          <div className={s.fld}>
            Compare
            <Seg label="Compare" value={c.mode} onChange={setMode} options={[['same', 'Same advertisers, two periods'], ['each', 'Advertiser vs advertiser']]} />
          </div>
          {EACH ? null : (
            <div className={s.fld}>
              Advertisers
              <MultiSelect label="Advertisers to compare" options={advertisers} selected={c.adv} onChange={(adv) => update({ adv })} />
            </div>
          )}
          <div className={s.fld}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
              Cost
              <Info tip="Which cost the rates use. Total = media + DV360 fee + Five Stone fee (what the client pays). Media = inventory price only. Media + DV = before the Five Stone fee. FS fee = the Five Stone fee alone." />
            </span>
            <Seg label="Cost" value={c.basis} onChange={(basis) => update({ basis })} options={[['total', 'Total'], ['mediadv', 'Media + DV'], ['media', 'Media'], ['fs', 'FS fee']]} />
          </div>
        </div>

        <div className={s.cmpBody}>
          <div className={`${s.verdict} ${{ good: s.vGood, bad: s.vBad, mix: s.vMix, none: s.vNone }[v.kind]} ${s.pop}`} key={`${v.kind}${nA}${nB}`}>
            <div className={s.vIcon}>
              <Ico name={v.kind} width={2.4} />
            </div>
            <div>
              <h3>{v.head}</h3>
              <p>
                {cm == null ? (
                  'One of the periods has no data for this selection.'
                ) : (
                  <>
                    {EACH ? (
                      <>
                        <b>{nA}</b> vs <b>{nB}</b>
                      </>
                    ) : (
                      <>
                        From <b>{nA}</b> to <b>{nB}</b>
                      </>
                    )}
                    : eCPM {moveTxt(cm)}, eCPC {moveTxt(cc)}.{' '}
                  </>
                )}
                {sub}
              </p>
            </div>
          </div>

          <div className={s.mCards}>
            <MetricCard acc={s.cpmAcc} icon="eye" name="eCPM" unit="cost per 1,000 impressions" a={A.cpm} b={B.cpm} f={(x) => money(x)} nA={nA} nB={nB} same={EACH ? null : { n: both.size, c: lm }} />
            <MetricCard acc={s.cpcAcc} icon="click" name="eCPC" unit="cost per click" a={A.cpc} b={B.cpc} f={(x) => money(x, 3)} nA={nA} nB={nB} same={EACH ? null : { n: both.size, c: lc }} />
          </div>

          {showProj ? (
            <div className={s.proj2}>
              <span className={s.pIcon}>
                <Ico name="trend" size={18} />
              </span>
              <div className={s.pVal}>
                <small>eCPM · {pLabel(next, c.type)}</small>
                <b>{money(projCpm)}</b>
              </div>
              <div className={s.pVal}>
                <small>eCPC · {pLabel(next, c.type)}</small>
                <b>{money(projCpc, 3)}</b>
              </div>
              <span className={s.pTxt}>If the same change happens again by {pLabel(next, c.type)}. A simple forecast, not a promise.</span>
            </div>
          ) : null}

          <Expander note="Impressions, clicks, CTR and cost for both periods: the numbers the rates are made from." openLabel="Show what's behind it" closeLabel="Hide">
            <div className={s.why}>
              Why the rates moved, {nA} → {nB}:
              <ul>
                {cm != null ? (
                  <li>
                    <b>
                      eCPM {cm > 0 ? 'rose' : 'fell'} {pctTxt(cm)}
                    </b>{' '}
                    because {BN.toLowerCase()} {pc(A.cost, B.cost)} while impressions {pc(A.impr, B.impr)}.
                  </li>
                ) : null}
                {cc != null ? (
                  <li>
                    <b>
                      eCPC {cc > 0 ? 'rose' : 'fell'} {pctTxt(cc)}
                    </b>{' '}
                    because {BN.toLowerCase()} {pc(A.cpcCost, B.cpcCost)} while {brand ? 'clicks (brand buys left out)' : 'clicks'} {pc(A.cpcClicks, B.cpcClicks)}.
                  </li>
                ) : null}
              </ul>
              <span className={s.hint}>Big number = {nB}. Grey = volume or spend (neither good nor bad); CTR is green when it goes up.</span>
            </div>
            <div className={s.uTiles}>
              <UTile l="Impressions" a={A.impr} b={B.impr} f={num} mode="neutral" />
              <UTile l="Clicks" a={A.clicks} b={B.clicks} f={num} mode="neutral" />
              <UTile l="CTR" a={A.ctr} b={B.ctr} f={(x) => pct(x)} mode="upGood" />
              <UTile l="Media cost" a={A.media} b={B.media} f={(x) => money(x, 0)} mode="neutral" />
              <UTile l="Total cost" a={A.total} b={B.total} f={(x) => money(x, 0)} mode="neutral" />
            </div>
          </Expander>

          <div className={s.fine2}>
            <span>
              <i className={s.tag}>A</i>data for {cov(c.a, pickA)}
            </span>
            <span>
              <i className={`${s.tag} ${s.tagB}`}>B</i>data for {cov(c.b, pickB)}
            </span>
            {br.length ? (
              <span>
                {brand ? 'Left out of eCPC' : 'Counted in eCPC'}: {br.length} brand-buy row{br.length === 1 ? '' : 's'} ({pct(A.total + B.total ? brSpend / (A.total + B.total) : null, 1)} of spend) · {brAdvs.join(', ')}
                <Info tip={`Campaigns sold on impressions with an implied CPC above A$2: ${brTip}. They would swing eCPC, so the switch at the top of the page leaves them out of eCPC. eCPM always counts them.`} />
              </span>
            ) : null}
          </div>
        </div>
      </section>

      {EACH ? (
        <section className={s.card}>
          <div className={s.cmpBar}>
            <span>
              Comparing <i className={s.tag}>A</i>
              <b>{nA}</b> → <i className={`${s.tag} ${s.tagB}`}>B</i>
              <b>{nB}</b> · advertiser vs advertiser. The per-advertiser breakdown needs the same advertisers on both sides.
            </span>
            <button type="button" className={s.goBtn} onClick={goPeriods}>
              Switch to same advertisers
            </button>
          </div>
        </section>
      ) : (
        <section className={s.card}>
          <div className={s.cmpBar}>
            <span>
              Comparing <i className={s.tag}>A</i>
              <b>{nA}</b> → <i className={`${s.tag} ${s.tagB}`}>B</i>
              <b>{nB}</b>
              {c.adv.length ? ` · ${c.adv.length} advertiser${c.adv.length === 1 ? '' : 's'}` : ' · all advertisers'}
            </span>
            <button type="button" className={s.goBtn} onClick={goPeriods}>
              Change periods ↑
            </button>
          </div>
          <div className={s.cardHead}>
            <div>
              <h2>Advertiser by advertiser</h2>
              <p>
                How each advertiser&apos;s rate changed from {nA} to {nB}. {c.adv.length ? `${c.adv.length} selected` : 'All'} advertiser{c.adv.length === 1 ? '' : 's'}; the table also lists new and stopped ones.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div className={s.fld}>
                Show advertisers
                <MultiSelect label="Show advertisers" options={advertisers} selected={c.adv} onChange={(adv) => update({ adv })} />
              </div>
              <Seg label="Rate" value={c.metric} onChange={(metric) => update({ metric })} options={[['cpm', 'eCPM'], ['cpc', 'eCPC']]} />
            </div>
          </div>
          <div className={s.chartBox}>
            <div className={s.rateHead}>
              <div className={s.chgKey}>
                <span>
                  <i style={{ background: '#e5604f' }} />
                  Got more expensive
                </span>
                <span>
                  <i style={{ background: '#2f9e63' }} />
                  Got cheaper
                </span>
              </div>
              <span className={s.hint}>{inBoth.length ? `${inBoth.length} ran in both periods · hover a bar for the rates` : ''}</span>
            </div>
            <ChangeBars rows={metricRows} fmt={c.metric === 'cpm' ? (x) => money(x) : (x) => money(x, 3)} name={c.metric === 'cpm' ? 'eCPM' : 'eCPC'} nA={nA} nB={nB} />
          </div>
          <Expander
            note={`Full numbers behind the chart for ${inBoth.length} advertiser${inBoth.length === 1 ? '' : 's'}${stopped.length || started.length ? `, plus ${[stopped.length ? `${stopped.length} stopped` : '', started.length ? `${started.length} new` : ''].filter(Boolean).join(' and ')}.` : '. No advertiser started or stopped between these periods.'}`}
            openLabel="See full table"
            closeLabel="Hide table"
          >
            <div className={s.tableHelp}>
              Each row is one advertiser: its <b>eCPM</b> (cost per 1,000 impressions) and <b>eCPC</b> (cost per click) in <b>{nA}</b> and in <b>{nB}</b>, and the <b>change</b> between them (red ▲ = got more expensive, green ▼ = got cheaper). <b>Spend</b> is what it cost in {nB}. Rows are grouped: ran in both periods, only in {nA} (stopped), only in {nB} (new). Hover a heading for more.
            </div>
            <div className={s.tableWrap}>
              <table className={s.table}>
                <thead>
                  <tr>
                    {H('Advertiser', 'The advertiser. Grouped by whether it ran in both periods, only the first, or only the second.', false)}
                    {H(`eCPM ${nA}`, `Cost per 1,000 impressions in ${nA} (period A).`)}
                    {H(`eCPM ${nB}`, `Cost per 1,000 impressions in ${nB} (period B).`)}
                    {H('eCPM change', `How much eCPM moved from ${nA} to ${nB}. Red ▲ = more expensive, green ▼ = cheaper.`)}
                    {H(`eCPC ${nA}`, `Cost per click in ${nA} (period A). Brand buys are left out if the switch at the top is on.`)}
                    {H(`eCPC ${nB}`, `Cost per click in ${nB} (period B).`)}
                    {H('eCPC change', `How much eCPC moved from ${nA} to ${nB}. Red ▲ = more expensive, green ▼ = cheaper.`)}
                    {H(`Spend ${nB}`, `Total cost of this advertiser in ${nB}. Shows how much each change matters.`)}
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ['Ran in both', inBoth],
                      [`Only in A · ${nA}`, stopped],
                      [`Only in B · ${nB}`, started],
                    ] as const
                  )
                    .filter(([, ls]) => ls.length)
                    .flatMap(([title, ls]) => [
                      <tr className={s.grp} key={title}>
                        <td colSpan={8}>
                          {title} · {ls.length}
                        </td>
                      </tr>,
                      ...ls.map((l) => (
                        <tr key={`${title}-${l.adv}`}>
                          <td>{l.adv}</td>
                          <td className={s.num}>{money(l.cpmA)}</td>
                          <td className={s.num}>{money(l.cpmB)}</td>
                          <td className={s.r}>{l.inA && l.inB ? <Pill v={chg(l.cpmA, l.cpmB)} /> : null}</td>
                          <td className={s.num}>{money(l.cpcA, 3)}</td>
                          <td className={s.num}>{money(l.cpcB, 3)}</td>
                          <td className={s.r}>{l.inA && l.inB ? <Pill v={chg(l.cpcA, l.cpcB)} /> : null}</td>
                          <td className={s.num}>{l.inB ? money(l.spendB, 0) : '—'}</td>
                        </tr>
                      )),
                    ])}
                </tbody>
              </table>
            </div>
          </Expander>
        </section>
      )}
    </>
  );
}

/** Puts the VS / swap button before the B tile. */
function SwapAnd({ onSwap, children }: { onSwap: () => void; children: ReactNode }) {
  return (
    <>
      <button type="button" className={s.vs} title="Swap A and B" aria-label="Swap A and B" onClick={onSwap}>
        <span>VS</span>
        <Ico name="swap" width={2.2} />
      </button>
      {children}
    </>
  );
}

function MetricCard({ acc, icon, name, unit, a, b, f, nA, nB, same }: {
  acc: string | undefined;
  icon: IconName;
  name: string;
  unit: string;
  a: number | null;
  b: number | null;
  f: (v: number | null) => string;
  nA: string;
  nB: string;
  same: { n: number; c: number | null } | null;
}) {
  const c = chg(a, b);
  const mx = Math.max(a ?? 0, b ?? 0) || 1;
  const cls = c == null || Math.abs(c) < 0.005 ? s.flat : c > 0 ? s.up : s.down;
  const word = c == null ? '' : Math.abs(c) < 0.005 ? 'same' : c > 0 ? 'pricier' : 'cheaper';
  // Bars grow from 0 after mount so the change is easy to see.
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setGrown(true));
    return () => cancelAnimationFrame(id);
  }, []);
  const w = (v: number | null) => `${grown && v != null ? (v / mx) * 100 : 0}%`;
  return (
    <div className={`${s.mCard} ${acc} ${s.pop}`}>
      <div className={s.mHead}>
        <span className={s.mIcon}>
          <Ico name={icon} />
        </span>
        <div>
          <b>{name}</b>
          <small>{unit}</small>
        </div>
        <span className={`${s.chgBig} ${cls}`}>
          {c == null ? (
            '—'
          ) : (
            <>
              {c > 0.005 ? '▲' : c < -0.005 ? '▼' : '→'} {pctTxt(c)} <small>{word}</small>
            </>
          )}
        </span>
      </div>
      <div className={s.mRows}>
        <div className={s.mRow}>
          <i className={s.tag}>A</i>
          <span>{nA}</span>
          <div className={s.mTrack}>
            <div className={s.mFill} style={{ width: w(a) }} />
          </div>
          <span className={s.mVal}>{f(a)}</span>
        </div>
        <div className={`${s.mRow} ${s.mRowB}`}>
          <i className={s.tag}>B</i>
          <span>{nB}</span>
          <div className={s.mTrack}>
            <div className={s.mFill} style={{ width: w(b) }} />
          </div>
          <span className={s.mVal}>{f(b)}</span>
        </div>
      </div>
      {same ? (
        <div className={s.mSame}>
          <span>
            Same advertisers only ({same.n})
            <Info tip="Only the advertisers that ran in both periods. This takes out the effect of which advertisers ran, so it shows the real price change." />
          </span>
          <Pill v={same.c} />
        </div>
      ) : null}
    </div>
  );
}

function UTile({ l, a, b, f, mode }: { l: string; a: number | null; b: number | null; f: (v: number | null) => string; mode: 'neutral' | 'upGood' }) {
  return (
    <div className={s.uTile}>
      <small>{l}</small>
      <b>{f(b)}</b>
      <span className={s.was}>was {f(a)}</span>
      <Pill v={chg(a, b)} mode={mode} />
    </div>
  );
}
