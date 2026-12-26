const nf = (min: number, max: number): Intl.NumberFormat =>
  new Intl.NumberFormat('pt-BR', { minimumFractionDigits: min, maximumFractionDigits: max });
const n0 = nf(0, 0);
const n1 = nf(1, 1);
const n2 = nf(2, 2);
const sig = new Intl.NumberFormat('pt-BR', { maximumSignificantDigits: 3 });

export const int = (v: number): string => n0.format(v);
export const dec = (v: number): string => n1.format(v);
export const dec2 = (v: number): string => n2.format(v);
export const pct = (v: number, digits = 1): string => `${nf(digits, digits).format(v * 100)}%`;
export const pctSig = (v: number): string => `${sig.format(v * 100)}%`;
export const brl = (v: number): string => `${v < 0 ? '−' : ''}R$\u00a0${n2.format(Math.abs(v))}`;
export const brl0 = (v: number): string => `${v < 0 ? '−' : ''}R$\u00a0${n0.format(Math.abs(v))}`;
export const ball = (n: number): string => String(n).padStart(2, '0');

/** Valores grandes em mil, mi, bi. */
export function short(v: number): string {
  const a = Math.abs(v);
  const s = v < 0 ? '−' : '';
  if (a >= 1e9) return `${s}${sig.format(a / 1e9)}\u00a0bi`;
  if (a >= 1e6) return `${s}${sig.format(a / 1e6)}\u00a0mi`;
  if (a >= 1e4) return `${s}${sig.format(a / 1e3)}\u00a0mil`;
  return s + n0.format(a);
}
export const brlShort = (v: number): string => `${v < 0 ? '−' : ''}R$\u00a0${short(Math.abs(v))}`;
export const oneIn = (p: number): string => (p > 0 ? `1 em ${n0.format(1 / p)}` : 'nula');
export const times = (v: number): string => `${n2.format(v)}×`;
export const pValue = (p: number): string => (p < 0.001 ? 'p < 0,001' : `p = ${nf(3, 3).format(p)}`);
export const secs = (ms: number): string => (ms < 1000 ? `${n0.format(ms)} ms` : `${n1.format(ms / 1000)} s`);
