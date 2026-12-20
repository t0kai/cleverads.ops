'use client';

import { useEffect, useRef, useState } from 'react';
import { mk, mLabel, MN, monthsIn, pLabel, pSub, spanOf, type Period, type PeriodType } from '@/engine/dashboard/metrics';
import s from '../dashboard.module.css';
import { Ico } from './bits';

const ROW = 36;

/** Scroll-snap year wheel. Years without data are greyed out. */
function YearWheel({ years, value, has, onChange }: { years: readonly number[]; value: number; has: (y: number) => boolean; onChange: (y: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = Math.max(0, years.indexOf(value)) * ROW;
    // Only on open: after that the wheel follows the user's scrolling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <div className={s.wheelWrap}>
      <div
        className={s.wheel}
        ref={ref}
        onScroll={(e) => {
          const el = e.currentTarget;
          clearTimeout(timer.current);
          timer.current = setTimeout(() => {
            const y = years[Math.max(0, Math.min(years.length - 1, Math.round(el.scrollTop / ROW)))];
            if (y != null && y !== value && has(y)) onChange(y);
          }, 110);
        }}
      >
        {years.map((y) => (
          <button
            key={y}
            type="button"
            className={y === value ? s.on : undefined}
            disabled={!has(y)}
            onClick={() => {
              ref.current?.scrollTo({ top: years.indexOf(y) * ROW, behavior: 'smooth' });
              onChange(y);
            }}
          >
            {y}
          </button>
        ))}
      </div>
    </div>
  );
}

function MonthGrid({ year, has, isOn, isIn, onPick }: { year: number; has: (k: string) => boolean; isOn: (k: string) => boolean; isIn?: (k: string) => boolean; onPick: (k: string) => void }) {
  return (
    <div className={s.mGrid}>
      {MN.map((n, i) => {
        const k = mk(year, i + 1);
        const cls = isOn(k) ? s.on : isIn?.(k) ? s.in : undefined;
        return (
          <button key={k} type="button" className={cls} disabled={!has(k)} onClick={() => onPick(k)} aria-pressed={isOn(k)}>
            {n}
          </button>
        );
      })}
    </div>
  );
}

export interface PickerProps {
  readonly side: 'a' | 'b';
  readonly type: PeriodType;
  readonly value: Period;
  readonly years: readonly number[];
  readonly hasMonth: (k: string) => boolean;
  readonly onPick: (p: Period) => void;
  readonly onClose: () => void;
}

/** The popover under period tile A or B. */
export function PeriodPanel({ side, type, value, years, hasMonth, onPick, onClose }: PickerProps) {
  const K = side.toUpperCase();
  const hasYear = (y: number) => MN.some((_, i) => hasMonth(mk(y, i + 1)));
  const [y, setY] = useState(Number(value.from.slice(0, 4)));
  const [draft, setDraft] = useState<Period>(value);
  const [yF, setYF] = useState(Number(value.from.slice(0, 4)));
  const [yT, setYT] = useState(Number(value.to.slice(0, 4)));
  const title = <div className={s.ppTitle}>Period {K} · pick a {type === 'range' ? 'start and end month' : type}</div>;
  const cls = `${s.ppPanel} ${side === 'b' ? s.ppPanelRight : ''}`;

  if (type === 'month' || type === 'quarter') {
    return (
      <div className={cls} role="dialog" aria-label={`Period ${K}`}>
        {title}
        <div className={s.ppBody}>
          <YearWheel years={years} value={y} has={hasYear} onChange={setY} />
          {type === 'month' ? (
            <MonthGrid year={y} has={hasMonth} isOn={(k) => k === value.from} onPick={(k) => onPick({ from: k, to: k })} />
          ) : (
            <div className={s.qGrid}>
              {[1, 2, 3, 4].map((q) => {
                const p = spanOf('quarter', y, q);
                const on = value.from === p.from && value.to === p.to;
                return (
                  <button key={q} type="button" className={on ? s.on : undefined} disabled={!monthsIn(p).some(hasMonth)} onClick={() => onPick(p)} aria-pressed={on}>
                    Q{q}
                    <small>
                      {MN[q * 3 - 3]} – {MN[q * 3 - 1]}
                    </small>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (type === 'year') {
    return (
      <div className={cls} role="dialog" aria-label={`Period ${K}`}>
        {title}
        <div className={s.ppBody}>
          <YearWheel years={years} value={y} has={hasYear} onChange={setY} />
          <div className={s.ppYear}>
            <p>Scroll the wheel or click a year.</p>
            <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={() => onPick(spanOf('year', y))}>
              Use {y}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const inR = (k: string) => k >= draft.from && k <= draft.to;
  const set = (key: 'from' | 'to', k: string) =>
    setDraft((d) => {
      const n = { ...d, [key]: k };
      return n.from > n.to ? { from: n.to, to: n.from } : n;
    });
  return (
    <div className={cls} role="dialog" aria-label={`Period ${K}`}>
      {title}
      <div className={s.ppRange}>
        {(['from', 'to'] as const).map((key) => (
          <div key={key}>
            <small>{key === 'from' ? 'From' : 'To'}</small>
            <div className={s.ppBody}>
              <YearWheel years={years} value={key === 'from' ? yF : yT} has={hasYear} onChange={key === 'from' ? setYF : setYT} />
              <MonthGrid year={key === 'from' ? yF : yT} has={hasMonth} isOn={(k) => k === draft[key]} isIn={inR} onPick={(k) => set(key, k)} />
            </div>
          </div>
        ))}
      </div>
      <div className={s.ppFoot}>
        <span>
          <b>
            {mLabel(draft.from)} – {mLabel(draft.to)}
          </b>{' '}
          · {monthsIn(draft).length} months
        </span>
        <span className={s.ppFootBtns}>
          <button type="button" className={s.btn} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={`${s.btn} ${s.btnPrimary}`} onClick={() => onPick(draft)}>
            Apply
          </button>
        </span>
      </div>
    </div>
  );
}

/** Period tile (A grey, B gradient) that opens its picker. */
export function PeriodTile({ side, type, value, adv, open, onClick }: { side: 'a' | 'b'; type: PeriodType; value: Period; adv: string | null; open: boolean; onClick: () => void }) {
  const K = side.toUpperCase();
  return (
    <button type="button" className={`${s.tile} ${side === 'a' ? s.tileA : s.tileB} ${open ? s.tileOpen : ''}`} aria-expanded={open} onClick={onClick}>
      <span className={s.tLabel}>
        <i className={s.tag}>{K}</i>Period {K}
      </span>
      <span className={s.tName}>{pLabel(value, type)}</span>
      <span className={s.tSub}>{pSub(value, type)}</span>
      {adv ? <span className={s.tAdv}>{adv}</span> : null}
      <span className={s.tEdit}>
        <Ico name="pen" width={2.4} size={12} />
        Change
      </span>
    </button>
  );
}
