'use client';

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import s from '../dashboard.module.css';

/* ---------------- icons (stroke, 24 grid) ---------------- */

const ICONS = {
  money: ['M12 2v20', 'M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6'],
  stack: ['m12 2 10 5-10 5L2 7z', 'm2 17 10 5 10-5M2 12l10 5 10-5'],
  eye: ['M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z', 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'],
  click: ['m9 9 5 12 1.8-5.2L21 14z', 'M7.2 2.2 8 5.1M5.1 8l-2.9-.8M14 4.1 12 6.2'],
  tag: ['M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z', 'M7.5 6a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z'],
  target: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z'],
  pct: ['M19 5 5 19', 'M6.5 4a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z', 'M17.5 15a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z'],
  refresh: ['M21 12a9 9 0 1 1-3-6.7L21 8', 'M21 3v5h-5'],
  download: ['M12 3v12m0 0 4-4m-4 4-4-4', 'M4 21h16'],
  month: ['M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z', 'M3 10h18M8 3v4M16 3v4'],
  quarter: ['M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z'],
  year: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 7v5l3 2'],
  range: ['M4 12h16M4 12l4-4M4 12l4 4M20 12l-4-4M20 12l-4 4'],
  swap: ['M7 7h13l-4-4M17 17H4l4 4'],
  pen: ['M12 20h9', 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z'],
  good: ['M20 6 9 17l-5-5'],
  bad: ['M12 9v4M12 17h.01', 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z'],
  mix: ['M7 17 17 7M7 7h10v10'],
  none: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 8v4M12 16h.01'],
  trend: ['M3 17l6-6 4 4 8-8M15 7h6v6'],
} as const;
export type IconName = keyof typeof ICONS;

export function Ico({ name, width = 2, size }: { name: IconName; width?: number; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" width={size} height={size}>
      {ICONS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

/* ---------------- tooltip ---------------- */

interface TipApi {
  show: (content: ReactNode, x: number, y: number) => void;
  hide: () => void;
}
const TipCtx = createContext<TipApi>({ show: () => undefined, hide: () => undefined });
export const useTip = () => useContext(TipCtx);

/** One floating tooltip for the whole page, placed near the pointer and kept on screen. */
export function TipProvider({ children }: { children: ReactNode }) {
  const [tip, setTip] = useState<{ content: ReactNode; x: number; y: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const show = useCallback((content: ReactNode, x: number, y: number) => setTip({ content, x, y }), []);
  const hide = useCallback(() => setTip(null), []);
  const api = useMemo(() => ({ show, hide }), [show, hide]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !tip) return;
    el.style.left = `${Math.max(8, Math.min(tip.x + 14, window.innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${Math.max(8, tip.y - el.offsetHeight - 12)}px`;
  }, [tip]);
  return (
    <TipCtx.Provider value={api}>
      {children}
      {tip ? (
        <div ref={ref} className={s.tip} role="tooltip">
          {tip.content}
        </div>
      ) : null}
    </TipCtx.Provider>
  );
}

/* ---------------- width of a box (for SVG charts) ---------------- */

export function useWidth<T extends HTMLElement>(fallback = 700): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setW(Math.max(320, Math.round(el.clientWidth)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** Closes a popover when the user clicks outside it or presses Escape. */
export function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !e.composedPath().includes(ref.current)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);
  return ref;
}

/* ---------------- small pieces ---------------- */

/** Change pill. mode: lowerGood (prices), upGood (CTR) or neutral (volume, spend). */
export function Pill({ v, mode = 'lowerGood' }: { v: number | null; mode?: 'lowerGood' | 'upGood' | 'neutral' }) {
  if (v == null) return <span className={`${s.pill} ${s.none}`}>no data</span>;
  const flat = Math.abs(v) < 0.005;
  const arrow = flat ? '→' : v > 0 ? '▲' : '▼';
  const cls = mode === 'neutral' || flat ? s.flat : (v > 0) === (mode === 'upGood') ? s.down : s.up;
  return (
    <span className={`${s.pill} ${cls}`}>
      {arrow} <b>{(v > 0 ? '+' : '') + (v * 100).toFixed(1)}%</b>
    </span>
  );
}

export function Info({ tip }: { tip: string }) {
  return (
    <i className={s.info} data-tip={tip} aria-label={tip}>
      i
    </i>
  );
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className={s.seg} role="group" aria-label={label}>
      {options.map(([v, t]) => (
        <button key={v} type="button" className={v === value ? s.on : undefined} aria-pressed={v === value} onClick={() => onChange(v)}>
          {t}
        </button>
      ))}
    </div>
  );
}

export function Expander({ note, openLabel, closeLabel, children }: { note: ReactNode; openLabel: string; closeLabel: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className={s.expander}>
        <p>{note}</p>
        <button type="button" className={s.expBtn} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <b>{open ? '−' : '+'}</b>
          <span>{open ? closeLabel : openLabel}</span>
        </button>
      </div>
      {open ? <div className={s.stack}>{children}</div> : null}
    </>
  );
}

/** Multi-select with search. Empty selection means "all". */
export function MultiSelect({ options, selected, onChange, label }: { options: readonly string[]; selected: readonly string[]; onChange: (next: string[]) => void; label: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const close = useCallback(() => setOpen(false), []);
  const ref = useDismiss(open, close);
  const set = new Set(selected);
  const shown = options.filter((o) => o.toLowerCase().includes(q.toLowerCase()));
  const text = !selected.length ? 'All advertisers' : selected.length === 1 ? selected[0] : `${selected.length} advertisers`;
  return (
    <div className={s.ms} ref={ref}>
      <button type="button" className={s.msBtn} aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${text}`} onClick={() => setOpen((o) => !o)}>
        {text}
      </button>
      {open ? (
        <div className={s.msPanel}>
          <input type="search" placeholder="Find an advertiser" value={q} onChange={(e) => setQ(e.target.value)} autoFocus aria-label="Find an advertiser" />
          <div className={s.msList} role="listbox" aria-multiselectable="true">
            {shown.length ? (
              shown.map((o) => (
                <label key={o}>
                  <input type="checkbox" checked={set.has(o)} onChange={(e) => onChange(e.target.checked ? [...selected, o] : selected.filter((x) => x !== o))} />
                  {o}
                </label>
              ))
            ) : (
              <div className={s.empty} style={{ padding: 10 }}>
                No match
              </div>
            )}
          </div>
          <div className={s.msFoot}>
            <button type="button" className={s.linkBtn} onClick={() => onChange([])}>
              All advertisers
            </button>
            <button type="button" className={s.linkBtn} onClick={close}>
              Done
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
