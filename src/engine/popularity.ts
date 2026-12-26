/**
 * Modelo anti-divisão: quantas outras pessoas jogam cada combinação?
 *
 * A Caixa publica quantas apostas acertaram a quadra em cada concurso. Dividindo
 * pela arrecadação, sobra um índice de quão "jogadas" eram as dezenas sorteadas.
 * Uma regressão ridge sobre ~2.000 concursos estima a popularidade de cada número.
 * Como uma quadra envolve 4 das 6 dezenas, o efeito sobre a aposta inteira é 6/4 maior.
 */
import { K, N, TOTAL, choose, correlation, median, pHits, solveSpd } from './math';
import { createRng, createSampler, below } from './rng';
import { analyze, rowOf, colOf, type Structure } from './structure';
import type { Draw } from './types';

const SF = 3;
const STRUCT_LABELS = ['cada par de vizinhas', 'coluna com 3 ou mais', 'todas até 31'] as const;

export interface PopularityModel {
  source: 'calibrado' | 'heurístico';
  /** Log-multiplicador por dezena, centrado em zero (índice 1..60). */
  beta: Float64Array;
  struct: number[];
  structLabels: readonly string[];
  /** Constante que faz o multiplicador médio de uma aposta aleatória valer 1. */
  offset: number;
  sampleSize: number;
  /** Correlações fora da amostra entre popularidade prevista e ganhadores observados. */
  cvQuadra: number;
  cvQuina: number;
  /** Ganhadores de sena observados e esperados por quartil previsto (fora da amostra). */
  quartiles: { observed: number; expected: number; predicted: number }[];
  /** Log-multiplicadores ordenados de apostas aleatórias, para calcular percentis. */
  reference: Float64Array;
}

function structFeatures(s: Structure, size: number): number[] {
  return [s.adjacent * (K / size), s.maxCol * (K / size) >= 3 ? 1 : 0, 0];
}

function fullStruct(nums: ArrayLike<number>, s: Structure): number[] {
  const f = structFeatures(s, nums.length);
  f[2] = nums[nums.length - 1] <= 31 ? 1 : 0;
  return f;
}

/** Penalidades para padrões que quase nunca são sorteados e, por isso, o histórico não mede. */
export function patternPenalties(nums: ArrayLike<number>): { label: string; log: number }[] {
  const k = nums.length;
  const out: { label: string; log: number }[] = [];
  const step = nums[1] - nums[0];
  let ap = true;
  let row = true;
  let col = true;
  let diag = true;
  let mult5 = true;
  let parity = true;
  for (let i = 1; i < k; i++) {
    const n = nums[i];
    const p = nums[i - 1];
    if (n - p !== step) ap = false;
    if (rowOf(n) !== rowOf(p)) row = false;
    if (colOf(n) !== colOf(p)) col = false;
    if (rowOf(n) - rowOf(p) !== 1 || Math.abs(colOf(n) - colOf(p)) !== 1) diag = false;
    if ((n & 1) !== (p & 1)) parity = false;
  }
  for (let i = 0; i < k; i++) if (nums[i] % 5) mult5 = false;
  if (ap) out.push({ label: `Progressão aritmética de passo ${step}`, log: 3 });
  if (row) out.push({ label: 'Linha inteira do volante', log: 2 });
  if (col && !ap) out.push({ label: 'Coluna única do volante', log: 2 });
  if (diag && !ap) out.push({ label: 'Desenho em diagonal no volante', log: 2 });
  if (mult5) out.push({ label: 'Só múltiplos de 5', log: 1.5 });
  if (parity && !ap && k === K) out.push({ label: 'Todas de mesma paridade', log: 0.15 });
  return out;
}

const linear = (nums: ArrayLike<number>, beta: ArrayLike<number>): number => {
  let s = 0;
  for (let i = 0; i < nums.length; i++) s += beta[nums[i]];
  return (s * K) / nums.length;
};

/** Log da popularidade relativa: 0 = média, log 2 = duas vezes mais jogada. `nums` ordenado. */
export function logPopularity(nums: ArrayLike<number>, m: PopularityModel, s: Structure = analyze(nums)): number {
  const f = fullStruct(nums, s);
  let v = linear(nums, m.beta) - m.offset;
  for (let i = 0; i < SF; i++) v += f[i] * m.struct[i];
  for (const p of patternPenalties(nums)) v += p.log;
  return v;
}

/** 0 a 100: porcentagem de apostas aleatórias mais jogadas que esta. */
export function originality(logPop: number, m: PopularityModel): number {
  const r = m.reference;
  let lo = 0;
  let hi = r.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (r[mid] < logPop) lo = mid + 1;
    else hi = mid;
  }
  return (100 * (r.length - lo)) / r.length;
}

/** Fração esperada do prêmio dado que você acertou, com K outros ganhadores ~ Poisson(μ): E[1/(1+K)]. */
export function expectedShare(logPop: number, marketBets: number): number {
  const mu = (marketBets / TOTAL) * Math.exp(logPop);
  return mu < 1e-9 ? 1 : -Math.expm1(-mu) / mu;
}

interface Row {
  x: number[]; // índices 0..59 das dezenas presentes
  f: number[];
  y: number;
  y5: number;
  senas: number;
  bets: number;
}

function collect(draws: readonly Draw[]): Row[] {
  const usable = draws.filter((d) => d.revenue > 0 && d.winners[2] > 0);
  const logs = usable.map((d) => Math.log(d.winners[2] / d.revenue));
  const logs5 = usable.map((d) => Math.log((d.winners[1] + 0.5) / d.revenue));
  // A mediana móvel elimina preço da aposta e mudanças de regra sem precisar conhecê-los.
  const base = rollingMedian(logs, 60);
  const base5 = rollingMedian(logs5, 60);
  return usable.map((d, i) => ({
    x: d.nums.map((n) => n - 1),
    f: fullStruct(d.nums, analyze(d.nums)),
    y: logs[i] - base[i],
    y5: logs5[i] - base5[i],
    senas: d.winners[0],
    bets: (Math.exp(base[i]) * d.revenue) / pHits(4),
  }));
}

function rollingMedian(v: number[], w: number): number[] {
  return v.map((_, i) => median(v.slice(Math.max(0, i - w), i + w + 1)));
}

/** Ridge com variáveis centradas; as 60 dezenas somam 6, então a penalização resolve a colinearidade. */
function ridge(rows: readonly Row[], lambda: number): { coef: number[]; mean: number[]; my: number } {
  const p = N + SF;
  const m = new Array<number>(p).fill(0);
  let my = 0;
  for (const r of rows) {
    my += r.y / rows.length;
    for (const i of r.x) m[i] += 1 / rows.length;
    for (let i = 0; i < SF; i++) m[N + i] += r.f[i] / rows.length;
  }
  const A = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const b = new Array<number>(p).fill(0);
  for (const r of rows) {
    const idx = [...r.x, ...r.f.flatMap((v, i) => (v ? [N + i] : []))];
    const val = idx.map((i) => (i < N ? 1 : r.f[i - N]));
    for (let a = 0; a < idx.length; a++) {
      b[idx[a]] += val[a] * (r.y - my);
      for (let c = 0; c < idx.length; c++) A[idx[a]][idx[c]] += val[a] * val[c];
    }
  }
  for (let i = 0; i < p; i++) {
    for (let j = 0; j < p; j++) A[i][j] -= rows.length * m[i] * m[j];
    A[i][i] += lambda;
  }
  return { coef: solveSpd(A, b), mean: m, my };
}

function predict(r: Row, fit: { coef: number[]; mean: number[] }): number {
  let s = 0;
  for (let i = 0; i < fit.coef.length; i++) s -= fit.coef[i] * fit.mean[i];
  for (const i of r.x) s += fit.coef[i];
  for (let i = 0; i < SF; i++) s += r.f[i] * fit.coef[N + i];
  return s;
}

const LIFT = K / 4;

export function fitPopularity(draws: readonly Draw[]): PopularityModel {
  const rows = collect(draws);
  const beta = new Float64Array(N + 1);
  let struct = [0, 0, 0];
  let source: PopularityModel['source'] = 'heurístico';
  let cvQuadra = 0;
  let cvQuina = 0;
  let quartiles: PopularityModel['quartiles'] = [];

  if (rows.length >= 300) {
    source = 'calibrado';
    const lambda = 8;
    const fit = ridge(rows, lambda);
    const avg = fit.coef.slice(0, N).reduce((a, b) => a + b, 0) / N;
    for (let n = 1; n <= N; n++) beta[n] = LIFT * (fit.coef[n - 1] - avg);
    struct = fit.coef.slice(N).map((v) => v * LIFT);

    // Validação cruzada em 5 blocos embaralhados.
    const rng = createRng('pcg32', 7);
    const order = rows.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = below(rng, i + 1);
      [order[i], order[j]] = [order[j], order[i]];
    }
    const pred = new Array<number>(rows.length).fill(0);
    for (let k = 0; k < 5; k++) {
      const f = ridge(order.filter((_, i) => i % 5 !== k).map((i) => rows[i]), lambda);
      order.forEach((i, pos) => {
        if (pos % 5 === k) pred[i] = predict(rows[i], f);
      });
    }
    cvQuadra = correlation(pred, rows.map((r) => r.y));
    cvQuina = correlation(pred, rows.map((r) => r.y5));
    const ranked = rows.map((_, i) => i).sort((a, b) => pred[a] - pred[b]);
    const meanMult = pred.reduce((s, v) => s + Math.exp(LIFT * v), 0) / pred.length;
    quartiles = [0, 1, 2, 3].map((q) => {
      const part = ranked.slice(Math.floor((q * ranked.length) / 4), Math.floor(((q + 1) * ranked.length) / 4));
      return {
        observed: part.reduce((s, i) => s + rows[i].senas, 0),
        expected: part.reduce((s, i) => s + rows[i].bets / TOTAL, 0),
        predicted: part.reduce((s, i) => s + Math.exp(LIFT * pred[i]), 0) / part.length / meanMult,
      };
    });
  } else {
    for (let n = 1; n <= N; n++) beta[n] = (n <= 12 ? 0.22 : n <= 31 ? 0.1 : -0.12) + (n % 10 === 0 ? -0.05 : 0) + ([3, 7, 13].includes(n) ? 0.1 : 0);
    const avg = beta.reduce((a, b) => a + b, 0) / N;
    for (let n = 1; n <= N; n++) beta[n] -= avg;
    struct = [-0.05, -0.05, 0.3];
  }

  const model: PopularityModel = {
    source, beta, struct, structLabels: STRUCT_LABELS, offset: 0, sampleSize: rows.length, cvQuadra, cvQuina, quartiles,
    reference: new Float64Array(0),
  };
  const sample = createSampler(createRng('pcg32', 11), Array.from({ length: N }, (_, i) => i + 1));
  const ref = new Float64Array(8000);
  const nums = new Array<number>(K);
  let total = 0;
  for (let i = 0; i < ref.length; i++) {
    sample(K, nums);
    nums.sort((a, b) => a - b);
    ref[i] = logPopularity(nums, model);
    total += Math.exp(ref[i]);
  }
  model.offset = Math.log(total / ref.length);
  model.reference = ref.map((v) => v - model.offset).sort();
  return model;
}

/** Valor esperado (R$) de uma aposta de 6 dezenas, dado o cenário do concurso. */
export function expectedValue(
  logPop: number,
  scenario: { marketBets: number; jackpot: number; pools: [number, number] },
): { senaShare: number; perBet: number } {
  const share = expectedShare(logPop, scenario.marketBets);
  const tier = (hits: 4 | 5, pool: number): number => {
    const winners = scenario.marketBets * pHits(hits) * Math.exp((logPop * hits) / K);
    return (pHits(hits) * pool) / (winners + 1);
  };
  return {
    senaShare: share * scenario.jackpot,
    perBet: (share * scenario.jackpot) / choose(N, K) + tier(5, scenario.pools[0]) + tier(4, scenario.pools[1]),
  };
}
