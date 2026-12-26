/** Modelos exploratórios sobre o histórico: frequência, Markov, co-ocorrência e Bayes. */
import { clusterDraws, type ClusterModel } from './cluster';
import { K, N, frequencyChiSquare } from './math';
import { fitPopularity, type PopularityModel } from './popularity';
import type { Draw } from './types';

export const W = N + 1; // lado das matrizes 1-indexadas

export interface Combo {
  nums: number[];
  count: number;
  z: number;
}

export interface Models {
  draws: number;
  last: number[];
  lastId: number;
  freq: Float64Array;
  /** Concursos desde a última aparição. */
  gap: Float64Array;
  chi: { stat: number; p: number };
  /** Matriz W*W: vezes que j saiu no concurso seguinte a um em que i saiu. */
  transitions: Float64Array;
  /** Desvio padronizado de cada transição frente à independência. */
  transitionZ: Float64Array;
  /** P(j no próximo | dezenas do último), média das linhas com suavização. */
  next: Float64Array;
  pairs: Float64Array;
  topPairs: Combo[];
  topTriples: Combo[];
  /** Média a posteriori Beta-Binomial com decaimento exponencial. */
  posterior: Float64Array;
  posteriorSd: Float64Array;
  effectiveDraws: number;
  clusters: ClusterModel;
  popularity: PopularityModel;
}

const P0 = K / N;

export function buildModels(draws: readonly Draw[], halfLife: number): Models {
  const T = draws.length;
  const freq = new Float64Array(W);
  const gap = new Float64Array(W).fill(T);
  const pairs = new Float64Array(W * W);
  const triples = new Uint16Array(W * W * W);
  const transitions = new Float64Array(W * W);
  const weighted = new Float64Array(W);
  const decay = Math.pow(0.5, 1 / halfLife);
  let effectiveDraws = 0;

  for (let t = 0; t < T; t++) {
    const a = draws[t].nums;
    const w = Math.pow(decay, T - 1 - t);
    effectiveDraws += w;
    for (let i = 0; i < K; i++) {
      freq[a[i]]++;
      gap[a[i]] = T - 1 - t;
      weighted[a[i]] += w;
      for (let j = i + 1; j < K; j++) {
        pairs[a[i] * W + a[j]]++;
        pairs[a[j] * W + a[i]]++;
        for (let k = j + 1; k < K; k++) triples[(a[i] * W + a[j]) * W + a[k]]++;
      }
      if (t + 1 < T) for (const n of draws[t + 1].nums) transitions[a[i] * W + n]++;
    }
  }

  const transitionZ = new Float64Array(W * W);
  const out = new Float64Array(W);
  for (let i = 1; i <= N; i++) {
    for (let j = 1; j <= N; j++) out[i] += transitions[i * W + j];
    const visits = out[i] / K;
    const s = Math.sqrt(visits * P0 * (1 - P0)) || 1;
    for (let j = 1; j <= N; j++) transitionZ[i * W + j] = (transitions[i * W + j] - visits * P0) / s;
  }

  // Suavização de Dirichlet: cada linha recebe o equivalente a 30 concursos de prior uniforme.
  const last = T ? draws[T - 1].nums : [];
  const next = new Float64Array(W);
  const prior = 30;
  for (let j = 1; j <= N; j++) {
    for (const i of last) next[j] += (transitions[i * W + j] + prior * P0) / (out[i] / K + prior) / last.length;
    if (!last.length) next[j] = P0;
  }

  // Prior Beta(α, β) centrado em 1/10 com força de 50 concursos.
  const alpha = 50 * P0;
  const posterior = new Float64Array(W);
  const posteriorSd = new Float64Array(W);
  for (let n = 1; n <= N; n++) {
    const a = alpha + weighted[n];
    const b = 50 - alpha + effectiveDraws - weighted[n];
    posterior[n] = a / (a + b);
    posteriorSd[n] = Math.sqrt((a * b) / ((a + b) ** 2 * (a + b + 1)));
  }

  return {
    draws: T,
    last,
    lastId: T ? draws[T - 1].id : 0,
    freq,
    gap,
    chi: frequencyChiSquare(freq, T),
    transitions,
    transitionZ,
    next,
    pairs,
    topPairs: topCombos(pairs, T, 2, 12),
    topTriples: topCombos(triples, T, 3, 12),
    posterior,
    posteriorSd,
    effectiveDraws,
    clusters: clusterDraws(draws, 5),
    popularity: fitPopularity(draws),
  };
}

function topCombos(m: Float64Array | Uint16Array, T: number, order: 2 | 3, limit: number): Combo[] {
  const p = order === 2 ? (K * (K - 1)) / (N * (N - 1)) : (K * (K - 1) * (K - 2)) / (N * (N - 1) * (N - 2));
  const s = Math.sqrt(T * p * (1 - p)) || 1;
  const all: Combo[] = [];
  let floor = 0;
  const push = (nums: number[], count: number): void => {
    if (count <= floor) return;
    all.push({ nums, count, z: (count - T * p) / s });
    if (all.length > limit * 20) {
      all.sort((a, b) => b.count - a.count);
      all.length = limit;
      floor = all[limit - 1].count;
    }
  };
  for (let i = 1; i <= N; i++)
    for (let j = i + 1; j <= N; j++)
      if (order === 2) push([i, j], m[i * W + j]);
      else for (let k = j + 1; k <= N; k++) push([i, j, k], m[(i * W + j) * W + k]);
  return all.sort((a, b) => b.count - a.count).slice(0, limit);
}

/** Força Markov + co-ocorrência de uma aposta, em log-razão média contra o acaso. */
export function markovScore(nums: ArrayLike<number>, m: Models, cooccurrence: number): number {
  let t = 0;
  let c = 0;
  let pairs = 0;
  const expected = Math.max(1, (m.draws * K * (K - 1)) / (N * (N - 1)));
  for (let i = 0; i < nums.length; i++) {
    t += Math.log(m.next[nums[i]] / P0);
    for (let j = i + 1; j < nums.length; j++) {
      c += (m.pairs[nums[i] * W + nums[j]] - expected) / Math.sqrt(expected);
      pairs++;
    }
  }
  // Escalas a priori: ~0,1 para o log da transição e 1 para o z dos pares.
  return (1 - cooccurrence) * (t / nums.length) * 10 + cooccurrence * (c / pairs);
}

/** Temperatura > 0 favorece quentes; < 0 favorece atrasadas. */
export function bayesScore(nums: ArrayLike<number>, m: Models, temperature: number): number {
  let s = 0;
  for (let i = 0; i < nums.length; i++) s += Math.log(m.posterior[nums[i]] / P0);
  return (temperature * s) / nums.length;
}
