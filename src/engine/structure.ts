/** Métricas estruturais de uma aposta, filtros rígidos e pontuação por entropia. */
import type { FilterConfig } from './types';
import { K, N, sumMean, sumSd } from './math';

export const PRIMES: ReadonlySet<number> = new Set([2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59]);
const IS_PRIME = Uint8Array.from({ length: N + 1 }, (_, n) => (PRIMES.has(n) ? 1 : 0));

export const rowOf = (n: number): number => Math.floor((n - 1) / 10);
export const colOf = (n: number): number => (n - 1) % 10;
/** Quadrantes 3x5 do volante: 0 = sup. esq., 1 = sup. dir., 2 = inf. esq., 3 = inf. dir. */
export const quadOf = (n: number): number => (rowOf(n) >= 3 ? 2 : 0) + (colOf(n) >= 5 ? 1 : 0);

export interface Structure {
  sum: number;
  sumZ: number;
  odd: number;
  low: number;
  primes: number;
  maxRun: number;
  adjacent: number;
  maxRow: number;
  maxCol: number;
  quadrants: number;
  /** Média das entropias de linha, coluna e quadrante, normalizada pelo máximo atingível. */
  entropy: number;
  rowEntropy: number;
  colEntropy: number;
}

const LOG = Float64Array.from({ length: 64 }, (_, i) => (i ? i * Math.log(i) : 0));

/** Entropia de Shannon máxima ao espalhar `k` bolas em `cells` células. */
function maxEntropy(k: number, cells: number): number {
  const q = Math.floor(k / cells);
  const r = k % cells;
  return Math.log(k) - (r * LOG[q + 1] + (cells - r) * LOG[q]) / k;
}

/** `nums` precisa estar em ordem crescente. */
export function analyze(nums: ArrayLike<number>): Structure {
  const k = nums.length;
  const rows = [0, 0, 0, 0, 0, 0];
  const cols = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const quads = [0, 0, 0, 0];
  let sum = 0;
  let odd = 0;
  let low = 0;
  let primes = 0;
  let run = 1;
  let maxRun = 1;
  let adjacent = 0;
  for (let i = 0; i < k; i++) {
    const n = nums[i];
    sum += n;
    odd += n & 1;
    if (n <= 30) low++;
    primes += IS_PRIME[n];
    const r = rowOf(n);
    const c = n - 1 - r * 10;
    rows[r]++;
    cols[c]++;
    quads[(r >= 3 ? 2 : 0) + (c >= 5 ? 1 : 0)]++;
    if (i > 0 && n === nums[i - 1] + 1) {
      adjacent++;
      run++;
      if (run > maxRun) maxRun = run;
    } else run = 1;
  }
  let hr = 0;
  let hc = 0;
  let hq = 0;
  let maxRow = 0;
  let maxCol = 0;
  let quadrants = 0;
  for (const v of rows) {
    hr += LOG[v];
    if (v > maxRow) maxRow = v;
  }
  for (const v of cols) {
    hc += LOG[v];
    if (v > maxCol) maxCol = v;
  }
  for (const v of quads) {
    hq += LOG[v];
    if (v) quadrants++;
  }
  const lk = Math.log(k);
  const rowEntropy = (lk - hr / k) / maxEntropy(k, 6);
  const colEntropy = (lk - hc / k) / maxEntropy(k, 10);
  const quadEntropy = (lk - hq / k) / maxEntropy(k, 4);
  return {
    sum,
    sumZ: (sum - sumMean(k)) / sumSd(k),
    odd,
    low,
    primes,
    maxRun,
    adjacent,
    maxRow,
    maxCol,
    quadrants,
    entropy: (rowEntropy + colEntropy + quadEntropy) / 3,
    rowEntropy,
    colEntropy,
  };
}

/** Os limites são definidos para 6 dezenas e escalados quando a aposta é maior. */
export function compileFilter(f: FilterConfig, size: number): (s: Structure) => boolean {
  if (!f.on) return () => true;
  const r = size / K;
  const lo = (v: number): number => Math.floor(v * r);
  const hi = (v: number): number => Math.ceil(v * r);
  const odd = [lo(f.odd[0]), hi(f.odd[1])];
  const low = [lo(f.low[0]), hi(f.low[1])];
  const primes = [lo(f.primes[0]), hi(f.primes[1])];
  const maxRun = f.maxRun + (size > 9 ? 1 : 0);
  const maxRow = hi(f.maxPerRow);
  const maxCol = hi(f.maxPerCol);
  return (s) =>
    Math.abs(s.sumZ) <= f.sumSigma &&
    s.odd >= odd[0] &&
    s.odd <= odd[1] &&
    s.low >= low[0] &&
    s.low <= low[1] &&
    s.primes >= primes[0] &&
    s.primes <= primes[1] &&
    s.maxRun <= maxRun &&
    s.maxRow <= maxRow &&
    s.maxCol <= maxCol &&
    s.quadrants >= f.minQuadrants &&
    s.entropy >= f.minEntropy;
}

/**
 * Log-densidade aproximada em torno do centro da distribuição nula, somada à
 * entropia espacial. Quanto maior, mais "típica" e espalhada é a aposta.
 */
export function structureScore(s: Structure, size: number): number {
  const v = (size * (N - size)) / (4 * (N - 1));
  const vp = (size * (17 / 60) * (43 / 60) * (N - size)) / (N - 1);
  return (
    -0.5 * s.sumZ ** 2 -
    (0.5 * (s.odd - size / 2) ** 2) / v -
    (0.5 * (s.low - size / 2) ** 2) / v -
    (0.5 * (s.primes - (size * 17) / 60) ** 2) / vp -
    0.4 * Math.max(0, s.adjacent - (size * (size - 1)) / N) +
    4 * s.entropy
  );
}
