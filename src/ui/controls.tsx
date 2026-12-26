import { useId, type CSSProperties, type ReactNode } from 'react';
import { ball } from './format';

export function Slider(p: {
  label: string; value: number; min: number; max: number; step?: number; show?: string; hint?: string; disabled?: boolean;
  hideLabel?: boolean; onChange(v: number): void;
}) {
  const id = useId();
  const fill = { '--fill': `${((p.value - p.min) / (p.max - p.min)) * 100}%` } as CSSProperties;
  return (
    <div>
      {!p.hideLabel && (
        <div className="flex items-baseline justify-between gap-3 text-[15px]">
          <label htmlFor={id}>{p.label}</label>
          <span className="shrink-0 font-medium tabular-nums">{p.show ?? p.value}</span>
        </div>
      )}
      <input id={id} type="range" aria-label={p.hideLabel ? p.label : undefined} aria-valuetext={p.show} style={fill} min={p.min} max={p.max} step={p.step ?? 1}
        value={p.value} disabled={p.disabled} onChange={(e) => p.onChange(Number(e.target.value))} />
      {p.hint && <p className="text-[13px] leading-snug text-mute">{p.hint}</p>}
    </div>
  );
}

export function Toggle(p: { label: string; on: boolean; onChange(v: boolean): void; hideLabel?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={p.on} aria-label={p.label} onClick={() => p.onChange(!p.on)} className="flex min-h-11 items-center gap-3 text-left text-[15px]">
      <span className={`flex h-6 w-10 shrink-0 items-center rounded-full p-0.5 transition-colors ${p.on ? 'bg-gold' : 'bg-line'}`}>
        <span className={`h-5 w-5 rounded-full transition-transform ${p.on ? 'translate-x-4 bg-goldink' : 'bg-mute'}`} />
      </span>
      {!p.hideLabel && <span>{p.label}</span>}
    </button>
  );
}

export function Segmented<T extends string | number>(p: { label: string; value: T; options: { value: T; label: string }[]; onChange(v: T): void }) {
  return (
    <div role="radiogroup" aria-label={p.label} className="flex flex-wrap gap-1 rounded-lg bg-ground p-1">
      {p.options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === p.value} onClick={() => p.onChange(o.value)}
          className={`min-h-9 flex-auto rounded-md px-3 text-sm font-medium ${o.value === p.value ? 'bg-ink text-ground' : 'text-mute hover:text-ink'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function NumberField(p: { label: string; value: number; min?: number; max?: number; step?: number; prefix?: string; onChange(v: number): void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[15px]">{p.label}</label>
      <div className="relative">
        {p.prefix && <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-mute">{p.prefix}</span>}
        <input id={id} className={`field tabular-nums ${p.prefix ? 'pl-10' : ''}`} type="number" inputMode="numeric" min={p.min} max={p.max} step={p.step} value={p.value}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v)) p.onChange(Math.min(p.max ?? Infinity, Math.max(p.min ?? 0, v)));
          }} />
      </div>
    </div>
  );
}

export function Select<T extends number>(p: { label: string; value: T; options: { value: T; label: string }[]; onChange(v: T): void }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[15px]">{p.label}</label>
      <select id={id} className="field" value={p.value} onChange={(e) => p.onChange(Number(e.target.value) as T)}>
        {p.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

/** Faixa inteira [mín, máx] com dois seletores. */
export function RangeField(p: { label: string; value: [number, number]; max: number; onChange(v: [number, number]): void }) {
  const opts = Array.from({ length: p.max + 1 }, (_, i) => i);
  const cls = 'h-10 w-16 rounded-lg border border-line bg-ground px-2 text-base tabular-nums';
  return (
    <div className="flex items-center justify-between gap-3 text-[15px]">
      <span>{p.label}</span>
      <span className="flex shrink-0 items-center gap-2">
        <select aria-label={`${p.label}, mínimo`} className={cls} value={p.value[0]} onChange={(e) => p.onChange([Number(e.target.value), Math.max(Number(e.target.value), p.value[1])])}>
          {opts.map((o) => <option key={o}>{o}</option>)}
        </select>
        <span className="text-mute">a</span>
        <select aria-label={`${p.label}, máximo`} className={cls} value={p.value[1]} onChange={(e) => p.onChange([Math.min(Number(e.target.value), p.value[0]), Number(e.target.value)])}>
          {opts.map((o) => <option key={o}>{o}</option>)}
        </select>
      </span>
    </div>
  );
}

export function Panel(p: { title?: string; note?: ReactNode; children: ReactNode; className?: string; aside?: ReactNode }) {
  return (
    <section className={`panel min-w-0 ${p.className ?? ''}`}>
      {p.title && (
        <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 max-w-[62ch]">
            <h2 className="text-lg font-semibold leading-snug">{p.title}</h2>
            {p.note && <p className="mt-1 text-sm text-mute">{p.note}</p>}
          </div>
          {p.aside}
        </header>
      )}
      {p.children}
    </section>
  );
}

export function Stats(p: { cols?: 2; items: { label: string; value: string; note?: string }[] }) {
  return (
    <dl className={`grid grid-cols-2 gap-x-6 gap-y-5 ${p.cols ? '' : 'md:grid-cols-4'}`}>
      {p.items.map((s) => (
        <div key={s.label} className="min-w-0 border-t-2 border-line pt-2">
          <dt className="text-sm text-mute">{s.label}</dt>
          <dd className="mt-0.5 text-xl font-semibold leading-tight sm:text-2xl">{s.value}</dd>
          {s.note && <dd className="mt-0.5 text-[13px] text-mute">{s.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

export function Ball(p: { n: number; hit?: boolean; small?: boolean; dim?: boolean }) {
  return (
    <span className={`inline-flex shrink-0 items-center justify-center rounded-full font-semibold tabular-nums ${p.small ? 'h-7 w-7 text-[13px]' : 'h-9 w-9 text-[15px]'} ${
      p.hit ? 'bg-gold text-goldink' : p.dim ? 'bg-ground text-mute' : 'bg-clover text-[#03170f]'}`}>
      {ball(p.n)}
    </span>
  );
}

export function RunBar(p: { running: boolean; progress: number; error: string | null; label: string; onRun(): void; onCancel(): void; disabled?: boolean }) {
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-main" onClick={p.onRun} disabled={p.running || p.disabled}>{p.running ? `Calculando ${Math.round(p.progress * 100)}%` : p.label}</button>
        {p.running && <button type="button" className="btn" onClick={p.onCancel}>Cancelar</button>}
      </div>
      <div className="mt-3 h-1 overflow-hidden rounded bg-ground" aria-hidden>
        <div className="h-full bg-gold" style={{ width: p.running ? `${p.progress * 100}%` : 0 }} />
      </div>
      {p.error && <p role="alert" className="mt-2 text-[15px] text-bad">{p.error}</p>}
    </div>
  );
}

export function TableView(p: { head: string[]; rows: (string | number)[][] }) {
  return (
    <details className="mt-3 text-sm">
      <summary className="inline-flex min-h-9 items-center text-mute underline underline-offset-4 hover:text-ink">Ver em tabela</summary>
      <div className="scroll mt-2 max-h-72 overflow-y-auto">
        <table className="data">
          <thead><tr>{p.head.map((h, i) => <th key={h} className={i ? 'num' : ''}>{h}</th>)}</tr></thead>
          <tbody>{p.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j ? 'num' : ''}>{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </details>
  );
}
