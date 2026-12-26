/** K-means (k-means++) sobre o perfil estrutural dos sorteios. */
import { createRng, uniform } from './rng';
import { analyze, type Structure } from './structure';
import type { Draw } from './types';

export const FEATURES = ['soma', 'ímpares', 'baixas', 'primos', 'espalhamento em linhas', 'espalhamento em colunas', 'vizinhas'] as const;
const D = FEATURES.length;

export interface Cluster {
  share: number;
  centroid: number[];
  label: string;
  /** Sorteio real mais próximo do centro. */
  example: number[];
  meanSum: number;
  meanOdd: number;
  meanLow: number;
}

export interface ClusterModel {
  clusters: Cluster[];
  mean: number[];
  sd: number[];
  /** Fração da variância explicada pela partição. */
  explained: number;
}

function features(s: Structure, size: number): number[] {
  return [s.sumZ, s.odd / size, s.low / size, s.primes / size, s.rowEntropy, s.colEntropy, s.adjacent / (size - 1)];
}

const WORDS: [string, string][] = [
  ['soma baixa', 'soma alta'],
  ['mais pares', 'mais ímpares'],
  ['mais altas', 'mais baixas'],
  ['poucos primos', 'muitos primos'],
  ['linhas concentradas', 'linhas espalhadas'],
  ['colunas concentradas', 'colunas espalhadas'],
  ['sem vizinhas', 'com vizinhas'],
];

function describe(c: number[]): string {
  const order = c.map((v, i) => [Math.abs(v), i] as const).sort((a, b) => b[0] - a[0]);
  const words: string[] = [];
  for (const [abs, i] of order) {
    if (words.length === 2 || abs < 0.45) break;
    // soma e proporção de baixas dizem a mesma coisa; mantém só a mais forte
    if ((i === 0 && words.some((w) => w.startsWith('mais altas') || w.startsWith('mais baixas'))) || (i === 2 && words.some((w) => w.startsWith('soma')))) continue;
    words.push(WORDS[i][c[i] > 0 ? 1 : 0]);
  }
  const text = words.join(', ') || 'perfil central';
  return text[0].toUpperCase() + text.slice(1);
}

export function clusterDraws(draws: readonly Draw[], kMax: number): ClusterModel {
  const raw = draws.map((d) => features(analyze(d.nums), 6));
  const n = raw.length;
  const mean = new Array<number>(D).fill(0);
  const sd = new Array<number>(D).fill(0);
  for (const r of raw) for (let f = 0; f < D; f++) mean[f] += r[f] / n;
  for (const r of raw) for (let f = 0; f < D; f++) sd[f] += (r[f] - mean[f]) ** 2 / n;
  for (let f = 0; f < D; f++) sd[f] = Math.sqrt(sd[f]) || 1;
  const X = raw.map((r) => r.map((v, f) => (v - mean[f]) / sd[f]));
  const k = Math.min(kMax, n);
  const rng = createRng('pcg32', 20270101);
  const d2 = (a: number[], b: number[]): number => {
    let s = 0;
    for (let f = 0; f < D; f++) s += (a[f] - b[f]) ** 2;
    return s;
  };

  let best: { cost: number; C: number[][]; lab: Int32Array } | null = null;
  for (let restart = 0; restart < 4; restart++) {
    const C: number[][] = [X[Math.floor(uniform(rng) * n)].slice()];
    const near = X.map((x) => d2(x, C[0]));
    while (C.length < k) {
      let r = uniform(rng) * near.reduce((a, b) => a + b, 0);
      let i = 0;
      while (i < n - 1 && (r -= near[i]) > 0) i++;
      C.push(X[i].slice());
      for (let q = 0; q < n; q++) near[q] = Math.min(near[q], d2(X[q], C[C.length - 1]));
    }
    const lab = new Int32Array(n);
    let cost = Infinity;
    for (let it = 0; it < 40; it++) {
      let now = 0;
      const sums = C.map(() => new Array<number>(D).fill(0));
      const size = new Array<number>(k).fill(0);
      for (let i = 0; i < n; i++) {
        let bd = Infinity;
        for (let c = 0; c < k; c++) {
          const d = d2(X[i], C[c]);
          if (d < bd) {
            bd = d;
            lab[i] = c;
          }
        }
        now += bd;
        size[lab[i]]++;
        for (let f = 0; f < D; f++) sums[lab[i]][f] += X[i][f];
      }
      for (let c = 0; c < k; c++) if (size[c]) C[c] = sums[c].map((v) => v / size[c]);
      if (cost - now < 1e-6 * now) break;
      cost = now;
    }
    if (!best || cost < best.cost) best = { cost, C, lab: lab.slice() };
  }
  if (!best) return { clusters: [], mean, sd, explained: 0 };

  const clusters = best.C.map((centroid, c) => {
    let count = 0;
    let bd = Infinity;
    let example: number[] = [];
    let meanSum = 0;
    let meanOdd = 0;
    let meanLow = 0;
    for (let i = 0; i < n; i++) {
      if (best.lab[i] !== c) continue;
      const nums = draws[i].nums;
      count++;
      meanSum += nums.reduce((a, b) => a + b, 0);
      meanOdd += nums.filter((v) => v % 2).length;
      meanLow += nums.filter((v) => v <= 30).length;
      const d = d2(X[i], centroid);
      if (d < bd) {
        bd = d;
        example = nums;
      }
    }
    const q = count || 1;
    return {
      share: count / n,
      centroid,
      label: describe(centroid),
      example,
      meanSum: meanSum / q,
      meanOdd: meanOdd / q,
      meanLow: meanLow / q,
    };
  });
  clusters.sort((a, b) => b.share - a.share);
  const total = X.reduce((s, x) => s + x.reduce((a, v) => a + v * v, 0), 0);
  return { clusters, mean, sd, explained: total ? 1 - best.cost / total : 0 };
}

/** Log-verossimilhança sob uma mistura esférica: proximidade ao centro ponderada pelo tamanho do grupo. */
export function clusterScore(s: Structure, size: number, m: ClusterModel): number {
  const x = features(s, size).map((v, f) => (v - m.mean[f]) / m.sd[f]);
  let sum = 0;
  for (const c of m.clusters) {
    let d = 0;
    for (let f = 0; f < D; f++) d += (x[f] - c.centroid[f]) ** 2;
    sum += c.share * Math.exp(-0.5 * d);
  }
  return Math.log(sum + 1e-12);
}
