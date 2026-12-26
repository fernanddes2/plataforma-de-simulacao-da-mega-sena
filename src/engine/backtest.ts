/** Backtest da carteira contra o histórico (ou sorteios simulados) e contra carteiras aleatórias. */
import { K, N, choose, maskHi, maskLo, pHits, popcnt, prizeMultiplicity } from './math';
import { createRng, createSampler, type RngKind } from './rng';
import type { Draw } from './types';

export interface BacktestInput {
  tickets: number[][];
  source: 'historico' | 'simulado';
  draws: Draw[];
  simulations: number;
  /** Prêmio por ganhador [sena, quina, quadra] usado nos sorteios simulados. */
  assumedPrizes: [number, number, number];
  price: number;
  rng: RngKind;
  seed: number;
}

export interface BacktestResult {
  source: BacktestInput['source'];
  draws: number;
  tickets: number;
  size: number;
  /** Apostas por número de acertos (0..6) e a contagem esperada exata. */
  hits: { h: number; observed: number; expected: number }[];
  anyPrize: number;
  cost: number;
  won: number;
  curve: { i: number; label: string; balance: number }[];
  best: { id: number; date: string; nums: number[]; ticket: number[]; hits: number; prize: number }[];
  /** Total de acertos da carteira e percentil frente a 300 carteiras aleatórias iguais. */
  meanHits: number;
  percentile: number;
  baseline: number[];
  ownScore: number;
  ms: number;
}

/** Preço da aposta simples por data; valores antes de 2009 são aproximados. */
const PRICES: [number, number][] = [
  [20250709, 6], [20230430, 5], [20191110, 4.5], [20150524, 3.5], [20140511, 2.5], [20090901, 2], [0, 1.5],
];
export function priceAt(date: string): number {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(date);
  const key = m ? Number(m[3] + m[2] + m[1]) : 99999999;
  return PRICES.find(([from]) => key >= from)![1];
}

export function runBacktest(input: BacktestInput, onProgress: (p: number) => void = () => {}): BacktestResult {
  const t0 = performance.now();
  const { tickets } = input;
  const G = tickets.length;
  if (!G) throw new Error('Gere ou envie jogos antes de rodar o backtest.');
  const size = tickets[0].length;
  const simulated = input.source === 'simulado';
  const D = simulated ? input.simulations : input.draws.length;
  if (!D) throw new Error('Não há sorteios para testar.');
  const pool = Array.from({ length: N }, (_, i) => i + 1);

  const lo = new Int32Array(D);
  const hi = new Int32Array(D);
  if (simulated) {
    const sample = createSampler(createRng(input.rng, input.seed, 1234), pool);
    const nums = new Array<number>(K);
    for (let i = 0; i < D; i++) {
      sample(K, nums);
      lo[i] = maskLo(nums);
      hi[i] = maskHi(nums);
    }
  } else input.draws.forEach((d, i) => {
    lo[i] = maskLo(d.nums);
    hi[i] = maskHi(d.nums);
  });
  onProgress(0.1);

  const tLo = Int32Array.from(tickets, maskLo);
  const tHi = Int32Array.from(tickets, maskHi);
  const count = new Float64Array(7);
  const mult = Array.from({ length: 7 }, (_, h) => prizeMultiplicity(h, size));
  const entries = choose(size, K) * G;
  const best: { draw: number; g: number; hits: number; prize: number }[] = [];
  const curve: BacktestResult['curve'] = [];
  const every = Math.max(1, Math.floor(D / 240));
  let cost = 0;
  let won = 0;
  let anyPrize = 0;
  let floor = 0;
  for (let i = 0; i < D; i++) {
    const d = simulated ? null : input.draws[i];
    cost += entries * (d ? priceAt(d.date) : input.price);
    let top = 0;
    let topG = 0;
    let prize = 0;
    for (let g = 0; g < G; g++) {
      const h = popcnt(lo[i] & tLo[g]) + popcnt(hi[i] & tHi[g]);
      count[h]++;
      if (h >= 4) {
        const m = mult[h];
        for (let t = 0; t < 3; t++) if (m[t]) prize += m[t] * (d ? prizeFor(d, t) : input.assumedPrizes[t]);
      }
      if (h > top) {
        top = h;
        topG = g;
      }
    }
    if (top >= 4) anyPrize++;
    won += prize;
    if (top > floor || best.length < 200) {
      best.push({ draw: i, g: topG, hits: top, prize });
      if (best.length > 400) {
        best.sort((a, b) => b.hits - a.hits || b.prize - a.prize);
        best.length = 12;
        floor = best[11].hits;
      }
    }
    if (i % every === 0 || i === D - 1) curve.push({ i: i + 1, label: d ? `${d.id}` : String(i + 1), balance: won - cost });
  }
  best.sort((a, b) => b.hits - a.hits || b.prize - a.prize || b.draw - a.draw);
  onProgress(0.3);

  // Referência: 300 carteiras do mesmo tamanho, uniformes. Pontua 3+ acertos,
  // evento frequente o bastante para separar habilidade de ruído.
  const score = (l: Int32Array, h: Int32Array, limit: number): number => {
    let s = 0;
    for (let i = 0; i < limit; i++) for (let g = 0; g < G; g++) if (popcnt(lo[i] & l[g]) + popcnt(hi[i] & h[g]) >= 3) s++;
    return s;
  };
  const limit = simulated ? Math.min(D, Math.max(200, Math.floor(3e5 / G))) : D;
  const own = score(tLo, tHi, limit);
  const sample = createSampler(createRng('pcg32', input.seed, 991), pool);
  const nums = new Array<number>(size);
  const baseline: number[] = [];
  for (let b = 0; b < 300; b++) {
    const l = new Int32Array(G);
    const h = new Int32Array(G);
    for (let g = 0; g < G; g++) {
      sample(size, nums);
      l[g] = maskLo(nums);
      h[g] = maskHi(nums);
    }
    baseline.push(score(l, h, limit));
    if (b % 10 === 0) onProgress(0.3 + (0.7 * b) / 300);
  }
  const below = baseline.filter((x) => x < own).length + baseline.filter((x) => x === own).length / 2;

  return {
    source: input.source,
    draws: D,
    tickets: G,
    size,
    hits: Array.from({ length: 7 }, (_, h) => ({ h, observed: count[h], expected: D * G * pHits(h, size) })),
    anyPrize,
    cost,
    won,
    curve,
    best: best.slice(0, 10).map((b) => {
      const d = simulated ? null : input.draws[b.draw];
      return {
        id: d ? d.id : b.draw + 1,
        date: d ? d.date : 'simulado',
        nums: d ? d.nums : pool.filter((n) => (n <= 30 ? lo[b.draw] & (1 << (n - 1)) : hi[b.draw] & (1 << (n - 31)))),
        ticket: tickets[b.g],
        hits: b.hits,
        prize: b.prize,
      };
    }),
    meanHits: count.reduce((s, c, h) => s + c * h, 0) / (D * G),
    percentile: (100 * below) / baseline.length,
    baseline,
    ownScore: own,
    ms: performance.now() - t0,
  };
}

/** Rateio publicado; sem ganhador na faixa, usa o acumulado aproximado pela mediana da faixa. */
function prizeFor(d: Draw, tier: number): number {
  if (d.prizes[tier] > 0) return d.prizes[tier];
  return tier === 0 ? 0.35 * 0.43 * d.revenue : tier === 1 ? 40_000 : 800;
}
