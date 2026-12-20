'use client';

import { useState, type MouseEvent } from 'react';
import { mLabel, money, mShort, niceTicks, num, pct, type Agg } from '@/engine/dashboard/metrics';
import s from '../dashboard.module.css';
import { useTip, useWidth } from './bits';

export interface Panel {
  readonly name: string;
  readonly title: string;
  readonly hex: string;
  readonly grad: 'gBlue' | 'gViolet' | 'gTeal';
  readonly values: readonly (number | null)[];
  readonly fmt: (v: number, full?: boolean) => string;
}

const MONO = 'var(--font-mono)';

/** One bar panel per metric, stacked, sharing the month axis. Months with no data stay empty. */
export function BarPanels({ labels, panels, extra }: { labels: readonly string[]; panels: readonly Panel[]; extra: readonly (Agg | null)[] }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const tip = useTip();
  const [hover, setHover] = useState<number | null>(null);
  const n = labels.length;
  if (!n) return <div ref={ref} className={s.empty}>No data for this selection.</div>;

  const L = 64, R = 14, PH = panels.length > 1 ? 168 : 300, GAP = 26, TOP = 24, XB = 26;
  const H = TOP + panels.length * PH + (panels.length - 1) * GAP + XB;
  const band = (W - L - R) / n;
  const bw = Math.max(4, Math.min(26, band * 0.62));
  const x = (i: number) => L + band * i + band / 2;
  const every = Math.ceil(n / Math.max(2, Math.floor((W - L - R) / 52)));

  const onMove = (e: MouseEvent<SVGRectElement>) => {
    const svg = e.currentTarget.ownerSVGElement;
    if (!svg) return;
    const box = svg.getBoundingClientRect();
    const sx = ((e.clientX - box.left) / box.width) * W;
    const i = Math.max(0, Math.min(n - 1, Math.floor((sx - L) / band)));
    setHover(i);
    const ex = extra[i];
    const isSpend = panels[0]?.name === 'Spend';
    tip.show(
      <>
        <div className={s.tipTitle}>{mLabel(labels[i] ?? '')}</div>
        {panels.map((p) => {
          const val = p.values[i];
          return (
            <div key={p.name}>
              <span className={s.tipSw} style={{ background: p.hex }} />
              {p.name} <b>{val == null ? 'no data' : p.fmt(val, true)}</b>
            </div>
          );
        })}
        {ex ? (
          <span className={s.sumLine}>
            {isSpend ? null : (
              <>
                Spend <b>{money(ex.total, 0)}</b> ·{' '}
              </>
            )}
            Media <b>{money(ex.media, 0)}</b>
            <br />
            Impressions <b>{num(ex.impr)}</b> · Clicks <b>{num(ex.clicks)}</b> · CTR <b>{pct(ex.ctr)}</b>
          </span>
        ) : (
          <span className={s.sumLine}>No rows in the sheet for this month.</span>
        )}
      </>,
      e.clientX,
      e.clientY,
    );
  };

  return (
    <div ref={ref}>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`${panels.map((p) => p.name).join(' and ')} by month`}>
        <defs>
          <linearGradient id="gBlue" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#3558f0" /><stop offset="1" stopColor="#2447d6" /></linearGradient>
          <linearGradient id="gViolet" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#8a7cf0" /><stop offset="1" stopColor="#6c5ce7" /></linearGradient>
          <linearGradient id="gTeal" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#22b5a3" /><stop offset="1" stopColor="#0e8f82" /></linearGradient>
        </defs>
        {hover != null ? <rect x={L + band * hover} y={TOP - 6} width={band} height={H - TOP - XB + 6} rx={6} fill="#2447d6" opacity={0.07} /> : null}
        {panels.map((p, pi) => {
          const top = TOP + pi * (PH + GAP);
          const bot = top + PH;
          const vals = p.values.filter((v): v is number => v != null);
          const ticks = niceTicks(0, Math.max(0, ...vals) * 1.08 || 1, 4);
          const hi = ticks[ticks.length - 1] || 1;
          const y = (v: number) => bot - ((bot - top) * v) / hi;
          let last = -1;
          p.values.forEach((v, i) => {
            if (v != null) last = i;
          });
          const lastVal = last >= 0 ? p.values[last] : null;
          return (
            <g key={p.name}>
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke={t === 0 ? '#d5dbe8' : 'var(--grid)'} />
                  <text x={L - 10} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--axis)" fontFamily={MONO}>{p.fmt(t)}</text>
                </g>
              ))}
              <rect x={L} y={top - 19} width={10} height={10} rx={3} fill={`url(#${p.grad})`} />
              <text x={L + 16} y={top - 10} fontSize="12" fontWeight="600" fill="var(--ink-2)">{p.title}</text>
              {p.values.map((v, i) => {
                if (v == null) return null;
                const h = Math.max(1, bot - y(v));
                const bx = x(i) - bw / 2;
                const r = Math.min(4, bw / 2, h);
                return (
                  <path
                    key={labels[i]}
                    d={`M${bx},${bot}V${bot - h + r}Q${bx},${bot - h} ${bx + r},${bot - h}H${bx + bw - r}Q${bx + bw},${bot - h} ${bx + bw},${bot - h + r}V${bot}Z`}
                    fill={`url(#${p.grad})`}
                    opacity={i === last ? 1 : 0.78}
                  />
                );
              })}
              {lastVal != null ? (
                <text x={x(last) + bw / 2} y={y(lastVal) - 7} textAnchor="end" fontSize="11" fontWeight="600" fill="var(--ink)" fontFamily={MONO}>
                  {p.fmt(lastVal, true)}
                </text>
              ) : null}
            </g>
          );
        })}
        {labels.map((l, i) =>
          i % every === 0 ? (
            <text key={l} x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--axis)">{mShort(l)}</text>
          ) : null,
        )}
        <rect
          x={L}
          y={TOP - 6}
          width={Math.max(0, W - L - R)}
          height={H - TOP - XB + 6}
          fill="transparent"
          onMouseMove={onMove}
          onMouseLeave={() => {
            setHover(null);
            tip.hide();
          }}
        />
      </svg>
    </div>
  );
}

export interface ChangeRow {
  readonly adv: string;
  readonly a: number;
  readonly b: number;
}

/** Diverging bars: % change per advertiser, red = got more expensive, green = cheaper. */
export function ChangeBars({ rows, fmt, name, nA, nB }: { rows: readonly ChangeRow[]; fmt: (v: number) => string; name: string; nA: string; nB: string }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const tip = useTip();
  const [hover, setHover] = useState<number | null>(null);
  const list = rows.filter((r) => r.a > 0).map((r) => ({ ...r, c: (r.b - r.a) / r.a })).sort((x, y) => y.c - x.c);
  if (!list.length) return <div ref={ref} className={s.empty}>No advertiser ran in both periods, so there is nothing to compare.</div>;

  const rowH = 34, T = 8, B = 28, L = Math.min(170, W * 0.32), R = 16;
  const H = T + B + list.length * rowH;
  const mx = Math.max(0.05, ...list.map((r) => Math.abs(r.c)));
  const lim = niceTicks(0, mx * 1.25, 2);
  const hi = lim[lim.length - 1] || 1;
  const mid = L + (W - L - R) / 2;
  const half = (W - L - R) / 2;
  const x = (v: number) => mid + (half * v) / hi;

  return (
    <div ref={ref}>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={`${name} change per advertiser`}>
        {[-hi, -hi / 2, 0, hi / 2, hi].map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={T} y2={H - B} stroke={t === 0 ? '#aab2c5' : 'var(--grid)'} strokeWidth={t === 0 ? 1.5 : 1} />
            <text x={x(t)} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--axis)" fontFamily={MONO}>{`${t > 0 ? '+' : ''}${Math.round(t * 100)}%`}</text>
          </g>
        ))}
        {list.map((r, i) => {
          const y = T + i * rowH + rowH / 2;
          const bh = 18;
          const x0 = x(0);
          const up = r.c > 0;
          const w = Math.max(2, Math.abs(x(r.c) - x0));
          const bx = up ? x0 : x0 - w;
          const rr = Math.min(4, w / 2);
          const d = up
            ? `M${bx},${y - bh / 2}H${bx + w - rr}Q${bx + w},${y - bh / 2} ${bx + w},${y - bh / 2 + rr}V${y + bh / 2 - rr}Q${bx + w},${y + bh / 2} ${bx + w - rr},${y + bh / 2}H${bx}Z`
            : `M${bx + w},${y - bh / 2}H${bx + rr}Q${bx},${y - bh / 2} ${bx},${y - bh / 2 + rr}V${y + bh / 2 - rr}Q${bx},${y + bh / 2} ${bx + rr},${y + bh / 2}H${bx + w}Z`;
          const label = r.adv.length > 24 ? r.adv.slice(0, 23) + '…' : r.adv;
          return (
            <g key={r.adv}>
              <rect x={0} y={y - rowH / 2} width={W} height={rowH} fill={hover === i ? 'rgba(36,71,214,.05)' : 'transparent'} />
              <text x={L - 12} y={y + 4} textAnchor="end" fontSize="12.5" fill="var(--ink)">{label}</text>
              <path d={d} fill={up ? '#e5604f' : '#2f9e63'} />
              <text x={up ? bx + w + 6 : bx - 6} y={y + 4} textAnchor={up ? 'start' : 'end'} fontSize="11.5" fontWeight="600" fill="var(--ink)" fontFamily={MONO}>
                {`${up ? '+' : ''}${(r.c * 100).toFixed(1)}%`}
              </text>
              <rect
                x={0}
                y={y - rowH / 2}
                width={W}
                height={rowH}
                fill="transparent"
                onMouseMove={(e) => {
                  setHover(i);
                  tip.show(
                    <>
                      <div className={s.tipTitle}>{r.adv}</div>
                      {name} {nA}: <b>{fmt(r.a)}</b>
                      <br />
                      {name} {nB}: <b>{fmt(r.b)}</b>
                      <br />
                      {r.c > 0 ? '▲ +' : '▼ '}
                      {(r.c * 100).toFixed(1)}%
                    </>,
                    e.clientX,
                    e.clientY,
                  );
                }}
                onMouseLeave={() => {
                  setHover(null);
                  tip.hide();
                }}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
