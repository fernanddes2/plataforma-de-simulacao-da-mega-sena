import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver((e) => setW(Math.max(240, e[0].contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

function niceTicks(lo: number, hi: number, count: number): number[] {
  const span = hi - lo || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-6; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

const MUTE = 'var(--color-mute)';
const LINE = 'var(--color-line)';
const TEXT = { fill: MUTE, fontSize: 13 } as const;

export interface TipRow { color?: string; value: string; label: string }

function Tip(p: { x: number; width: number; title: string; rows: TipRow[] }) {
  const right = p.x > p.width / 2;
  return (
    <div className="pointer-events-none absolute top-1 z-10 max-w-[240px] rounded-lg bg-ink px-3 py-2 text-[13px] leading-snug text-ground shadow-lg"
      style={right ? { right: p.width - p.x + 12 } : { left: p.x + 12 }}>
      <div className="opacity-75">{p.title}</div>
      {p.rows.map((r) => (
        <div key={r.label} className="flex items-center gap-2">
          {r.color && <span className="h-0.5 w-3 shrink-0" style={{ background: r.color }} />}
          <strong className="tabular-nums">{r.value}</strong>
          <span className="opacity-75">{r.label}</span>
        </div>
      ))}
    </div>
  );
}

function Legend(p: { items: { name: string; color: string; kind?: 'line' | 'band' | 'dash' }[] }) {
  return (
    <ul className="mb-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-mute">
      {p.items.map((i) => (
        <li key={i.name} className="flex items-center gap-2">
          {i.kind === 'dash' ? <span className="w-5 border-t-2 border-dashed" style={{ borderColor: i.color }} />
            : <span className={i.kind === 'band' ? 'h-3 w-5 rounded-sm opacity-30' : 'h-0.5 w-5'} style={{ background: i.color }} />}
          {i.name}
        </li>
      ))}
    </ul>
  );
}

export interface Series { name: string; color: string; y: number[] }

export function LineChart(p: {
  label: string; x: number[]; series: Series[]; band?: { name: string; color: string; lo: number[]; hi: number[] };
  refLine?: { y: number; name: string; value: string }; logX?: boolean; xTicks?: number[]; domain?: [number, number]; height?: number; markX?: { x: number; label: string };
  xTitle: string; fx(v: number): string; fy(v: number): string; tipTitle?(i: number): string;
}) {
  const [ref, W] = useWidth();
  const [at, setAt] = useState<number | null>(null);
  const H = p.height ?? 260;
  const tx = (v: number): number => (p.logX ? Math.log10(v) : v);
  const x0 = tx(p.x[0]);
  const x1 = tx(p.x[p.x.length - 1]);
  const all = [...p.series.flatMap((s) => s.y), ...(p.band ? [...p.band.lo, ...p.band.hi] : []), ...(p.refLine ? [p.refLine.y] : [])];
  let [lo, hi] = p.domain ?? [Math.min(...all), Math.max(...all)];
  if (!p.domain) {
    const pad = (hi - lo || Math.abs(hi) || 1) * 0.06;
    lo = lo >= 0 && lo - pad < 0 ? 0 : lo - pad;
    hi += pad;
  }
  const yt = niceTicks(lo, hi, 4);
  const m = { l: 16 + 7.6 * Math.max(...yt.map((t) => p.fy(t).length)), r: 14, t: 12, b: 44 };
  const X = (v: number): number => m.l + ((tx(v) - x0) / (x1 - x0 || 1)) * (W - m.l - m.r);
  const Y = (v: number): number => m.t + (1 - (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * (H - m.t - m.b);
  const path = (ys: number[]): string => ys.map((y, i) => `${i ? 'L' : 'M'}${X(p.x[i]).toFixed(1)},${Y(y).toFixed(1)}`).join('');
  const xt = p.xTicks ? p.xTicks : p.logX
    ? Array.from({ length: Math.floor(x1 + 1e-9) - Math.ceil(x0 - 1e-9) + 1 }, (_, i) => 10 ** (Math.ceil(x0 - 1e-9) + i))
    : niceTicks(x0, x1, W < 480 ? 3 : 6);
  const move = (e: PointerEvent<SVGSVGElement>): void => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let b = 0;
    p.x.forEach((v, i) => { if (Math.abs(X(v) - px) < Math.abs(X(p.x[b]) - px)) b = i; });
    setAt(b);
  };
  const key = (e: KeyboardEvent): void => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    setAt((v) => Math.min(p.x.length - 1, Math.max(0, (v ?? p.x.length - 1) + d)));
  };
  const items = [
    ...p.series.map((s) => ({ name: s.name, color: s.color, kind: 'line' as const })),
    ...(p.band ? [{ name: p.band.name, color: p.band.color, kind: 'band' as const }] : []),
    ...(p.refLine ? [{ name: `${p.refLine.name}: ${p.refLine.value}`, color: MUTE, kind: 'dash' as const }] : []),
  ];
  const i = at !== null && at < p.x.length ? at : null;
  return (
    <div>
      {items.length > 1 && <Legend items={items} />}
      <div ref={ref} className="relative">
        <svg width={W} height={H} role="img" aria-label={p.label} tabIndex={0} onKeyDown={key} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)} className="block touch-pan-y">
          {yt.map((t) => (
            <g key={t}>
              <line x1={m.l} x2={W - m.r} y1={Y(t)} y2={Y(t)} stroke={LINE} />
              <text x={m.l - 8} y={Y(t) + 4} textAnchor="end" {...TEXT}>{p.fy(t)}</text>
            </g>
          ))}
          {xt.map((t) => <text key={t} x={Math.min(W - 24, X(t))} y={H - 24} textAnchor="middle" {...TEXT}>{p.fx(t)}</text>)}
          <text x={(m.l + W - m.r) / 2} y={H - 5} textAnchor="middle" {...TEXT}>{p.xTitle}</text>
          {p.band && <path fill={p.band.color} opacity={0.18} d={`${path(p.band.hi)}${p.band.lo.map((_, k, a) => { const j = a.length - 1 - k; return `L${X(p.x[j]).toFixed(1)},${Y(a[j]).toFixed(1)}`; }).join('')}Z`} />}
          {p.refLine && <line x1={m.l} x2={W - m.r} y1={Y(p.refLine.y)} y2={Y(p.refLine.y)} stroke={MUTE} strokeWidth={1.5} strokeDasharray="6 4" />}
          {p.series.map((s) => <path key={s.name} d={path(s.y)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)}
          {p.markX && (
            <g>
              <line x1={X(p.markX.x)} x2={X(p.markX.x)} y1={m.t} y2={H - m.b} stroke="var(--color-ink)" strokeWidth={1.5} strokeDasharray="6 4" />
              <text x={X(p.markX.x) + (X(p.markX.x) > W * 0.6 ? -8 : 8)} y={m.t + 12} textAnchor={X(p.markX.x) > W * 0.6 ? 'end' : 'start'} fill="var(--color-ink)" fontSize={13}>{p.markX.label}</text>
            </g>
          )}
          {i !== null && (
            <g>
              <line x1={X(p.x[i])} x2={X(p.x[i])} y1={m.t} y2={H - m.b} stroke={MUTE} />
              {p.series.map((s) => <circle key={s.name} cx={X(p.x[i])} cy={Y(s.y[i])} r={5} fill={s.color} stroke="var(--color-panel)" strokeWidth={2} />)}
            </g>
          )}
        </svg>
        {i !== null && (
          <Tip x={X(p.x[i])} width={W} title={p.tipTitle ? p.tipTitle(i) : `${p.fx(p.x[i])} ${p.xTitle}`}
            rows={[...p.series.map((s) => ({ color: s.color, value: p.fy(s.y[i]), label: s.name })), ...(p.band ? [{ value: `${p.fy(p.band.lo[i])} a ${p.fy(p.band.hi[i])}`, label: p.band.name }] : [])]} />
        )}
      </div>
    </div>
  );
}

export interface Column { x: number | string; value: number; tip: TipRow[]; accent?: boolean }

export function Columns(p: {
  label: string; data: Column[]; line?: { name: string; y: number[] }; name: string; refLine?: { y: number; name: string; value: string };
  xTitle: string; fy(v: number): string; every?: number; height?: number; min?: number; marker?: { index: number; label: string }; tipTitle?(c: Column): string;
}) {
  const [ref, W] = useWidth();
  const [at, setAt] = useState<number | null>(null);
  const H = p.height ?? 240;
  const lo = p.min ?? 0;
  const hi = (Math.max(...p.data.map((d) => d.value), ...(p.line?.y ?? []), p.refLine?.y ?? 0) || 1) * 1.04;
  const yt = niceTicks(lo, hi, 4);
  const m = { l: 16 + 7.6 * Math.max(...yt.map((t) => p.fy(t).length)), r: 10, t: p.marker ? 26 : 12, b: 44 };
  const slot = (W - m.l - m.r) / p.data.length;
  const bar = Math.max(1, Math.min(24, slot - (slot > 5 ? 2 : slot > 3 ? 1 : 0)));
  const X = (i: number): number => m.l + slot * (i + 0.5);
  const Y = (v: number): number => m.t + (1 - (v - lo) / (hi - lo)) * (H - m.t - m.b);
  const every = p.every ?? Math.ceil(p.data.length / (W < 480 ? 5 : 10));
  const move = (e: PointerEvent<SVGSVGElement>): void => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    const i = Math.floor((px - m.l) / slot);
    setAt(i >= 0 && i < p.data.length ? i : null);
  };
  const key = (e: KeyboardEvent): void => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    setAt((v) => Math.min(p.data.length - 1, Math.max(0, (v ?? -1) + d)));
  };
  const items = [
    { name: p.name, color: 'var(--color-s1)', kind: 'line' as const },
    ...(p.line ? [{ name: p.line.name, color: 'var(--color-s2)', kind: 'line' as const }] : []),
    ...(p.refLine ? [{ name: `${p.refLine.name}: ${p.refLine.value}`, color: MUTE, kind: 'dash' as const }] : []),
  ];
  const mx = p.marker ? X(p.marker.index) : 0;
  return (
    <div>
      {items.length > 1 && <Legend items={items} />}
      <div ref={ref} className="relative">
        <svg width={W} height={H} role="img" aria-label={p.label} tabIndex={0} onKeyDown={key} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)} className="block touch-pan-y">
          {yt.map((t) => (
            <g key={t}>
              <line x1={m.l} x2={W - m.r} y1={Y(t)} y2={Y(t)} stroke={LINE} />
              <text x={m.l - 8} y={Y(t) + 4} textAnchor="end" {...TEXT}>{p.fy(t)}</text>
            </g>
          ))}
          {p.data.map((d, i) => {
            const h = Y(lo) - Y(Math.max(lo, d.value));
            if (h <= 0) return null;
            const r = Math.min(4, bar / 2, h);
            const x = X(i) - bar / 2;
            const y = Y(d.value);
            return <path key={i} fill={d.accent ? 'var(--color-gold)' : 'var(--color-s1)'} opacity={at === null || at === i ? 1 : 0.6} d={`M${x},${Y(lo)}V${y + r}Q${x},${y} ${x + r},${y}H${x + bar - r}Q${x + bar},${y} ${x + bar},${y + r}V${Y(lo)}Z`} />;
          })}
          {p.refLine && <line x1={m.l} x2={W - m.r} y1={Y(p.refLine.y)} y2={Y(p.refLine.y)} stroke="var(--color-ink)" strokeWidth={1.5} strokeDasharray="6 4" />}
          {p.line && <path fill="none" stroke="var(--color-s2)" strokeWidth={2} strokeLinejoin="round" d={p.line.y.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join('')} />}
          {p.marker && (
            <g>
              <line x1={mx} x2={mx} y1={m.t - 4} y2={H - m.b} stroke="var(--color-ink)" strokeWidth={1.5} strokeDasharray="6 4" />
              <text x={mx} y={14} textAnchor={mx > W * 0.75 ? 'end' : mx < W * 0.25 ? 'start' : 'middle'} fill="var(--color-ink)" fontSize={13}>{p.marker.label}</text>
            </g>
          )}
          {p.data.map((d, i) => (i % every === 0 ? <text key={i} x={X(i)} y={H - 24} textAnchor="middle" {...TEXT}>{d.x}</text> : null))}
          <text x={(m.l + W - m.r) / 2} y={H - 5} textAnchor="middle" {...TEXT}>{p.xTitle}</text>
        </svg>
        {at !== null && p.data[at] && <Tip x={X(at)} width={W} title={p.tipTitle ? p.tipTitle(p.data[at]) : `${p.xTitle} ${p.data[at].x}`} rows={p.data[at].tip} />}
      </div>
    </div>
  );
}

/** Barras horizontais em HTML, com valor na ponta. */
export function Bars(p: { data: { key: string; label: ReactNode; value: number; show: string; note?: string }[]; max?: number; base?: number; labelWidth?: string }) {
  const max = p.max ?? Math.max(...p.data.map((d) => d.value), 1e-12);
  const base = p.base ?? 0;
  return (
    <ul className="space-y-2">
      {p.data.map((d) => (
        <li key={d.key} className="grid items-center gap-3 text-sm" style={{ gridTemplateColumns: `${p.labelWidth ?? '8rem'} minmax(0,1fr)` }}>
          <span className="min-w-0">{d.label}</span>
          <span className="flex min-w-0 items-center gap-2">
            <span className="h-3.5 min-w-0.5 rounded-r bg-s1" style={{ width: `${Math.max(0, (d.value - base) / (max - base)) * 70}%` }} />
            <span className="shrink-0 tabular-nums">{d.show}{d.note && <span className="text-mute"> {d.note}</span>}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
