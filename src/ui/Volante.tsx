import type { CSSProperties, ReactNode } from 'react';
import { ball } from './format';

export type CellState = 'fixed' | 'excluded' | 'picked' | undefined;

/** Volante 6x10 com escala sequencial de um só matiz (verde-escuro ao dourado). */
export function Volante(p: {
  /** Valores 1..60; ausente = volante neutro. */
  values?: ArrayLike<number>;
  format?(v: number): string;
  legend?: string;
  state?(n: number): CellState;
  onPick?(n: number): void;
  note?: ReactNode;
}) {
  const nums = Array.from({ length: 60 }, (_, i) => i + 1);
  const vals = p.values ? nums.map((n) => p.values![n]) : [];
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const fmt = p.format ?? ((v: number) => v.toFixed(2));
  return (
    <div>
      <div className="grid grid-cols-10 gap-1 sm:gap-1.5" role="group" aria-label="Volante com 60 dezenas">
        {nums.map((n) => {
          const t = p.values ? (hi > lo ? (p.values[n] - lo) / (hi - lo) : 0.5) : 0;
          const s = p.state?.(n);
          const style: CSSProperties = s === 'excluded' ? {} : { background: p.values ? `color-mix(in oklab, #f3c64f ${Math.round(t * 100)}%, #15493a)` : s ? undefined : '#15493a' };
          const dark = p.values ? t > 0.45 : !!s;
          const label = `${ball(n)}${p.values ? `, ${fmt(p.values[n])}` : ''}${s === 'fixed' ? ', fixa' : s === 'excluded' ? ', excluída' : s === 'picked' ? ', escolhida' : ''}`;
          const cls = `flex aspect-square w-full items-center justify-center rounded-full text-[13px] font-semibold tabular-nums sm:aspect-[1.25] sm:rounded-xl sm:text-base ${
            s === 'excluded' ? 'border border-dashed border-line text-mute line-through opacity-60' : dark ? 'text-goldink' : 'text-ink'
          } ${s === 'fixed' ? 'outline-3 -outline-offset-1 outline-ink' : ''} ${s === 'picked' && !p.values ? 'bg-gold' : ''}`;
          return p.onPick ? (
            <button key={n} type="button" title={label} aria-label={label} aria-pressed={!!s} className={`${cls} hover:brightness-125`} style={style} onClick={() => p.onPick!(n)}>{ball(n)}</button>
          ) : (
            <span key={n} title={label} aria-label={label} className={cls} style={style}>{ball(n)}</span>
          );
        })}
      </div>
      {p.values && (
        <div className="mt-3 flex items-center gap-3 text-[13px] text-mute">
          <span className="tabular-nums">{fmt(lo)}</span>
          <span className="h-2 flex-1 rounded" style={{ background: 'linear-gradient(to right in oklab, #15493a, #f3c64f)' }} />
          <span className="tabular-nums">{fmt(hi)}</span>
        </div>
      )}
      {p.legend && <p className="mt-1 text-sm text-mute">{p.legend}</p>}
      {p.note}
    </div>
  );
}
