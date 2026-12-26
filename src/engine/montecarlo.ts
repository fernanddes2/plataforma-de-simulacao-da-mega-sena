/** Simulação de Monte Carlo em blocos, com convergência e intervalos de confiança. */
import { K, N, chiSquareSf, exactSumDistribution, frequencyChiSquare, maskHi, maskLo, pHits, popcnt, wilson } from './math';
import { createRng, createSampler, type RngKind } from './rng';

export interface MonteCarloInput {
  draws: number;
  rng: RngKind;
  seed: number;
  /** Apostas avaliadas contra cada sorteio (podem estar vazias). */
  tickets: number[][];
}

export interface Checkpoint {
  n: number;
  /** Frequências relativas mínima e máxima entre as 60 dezenas, e erro RMS. */
  min: number;
  max: number;
  rms: number;
  /** Média de acertos exatos por aposta e por sorteio, para h = 3..6, com erro-padrão. */
  rate: [number, number, number, number];
  se: [number, number, number, number];
}

export interface TierRow {
  hits: number;
  observed: number;
  expected: number;
  rate: number;
  ci: [number, number];
  theory: number;
}

export interface MonteCarloResult {
  draws: number;
  tickets: number;
  size: number;
  freq: number[];
  chi: { stat: number; p: number };
  /** Contagem por soma (índice = soma). */
  sums: number[];
  sumChiP: number;
  checkpoints: Checkpoint[];
  tiers: TierRow[];
  /** Proporção de sorteios em que ao menos uma aposta fez h ou mais acertos (h = 3..6). */
  anyAtLeast: { hits: number; p: number; ci: [number, number] }[];
  ms: number;
}

const POOL = Array.from({ length: N }, (_, i) => i + 1);

function checkpointsFor(total: number): number[] {
  const pts = new Set<number>();
  for (let e = 2; ; e += 0.1) {
    const n = Math.round(10 ** e);
    if (n >= total) break;
    pts.add(n);
  }
  pts.add(total);
  return [...pts];
}

export function runMonteCarlo(input: MonteCarloInput, onProgress: (p: number, partial?: Checkpoint[]) => void = () => {}): MonteCarloResult {
  const t0 = performance.now();
  const total = input.draws;
  const rng = createRng(input.rng, input.seed);
  const sample = createSampler(rng, POOL);
  const G = input.tickets.length;
  const size = G ? input.tickets[0].length : K;
  const lo = Int32Array.from(input.tickets, maskLo);
  const hi = Int32Array.from(input.tickets, maskHi);
  const freq = new Float64Array(N + 1);
  const sums = new Float64Array(346);
  const nums = new Array<number>(K);
  const count = new Float64Array(7);
  const sq = new Float64Array(7);
  const atLeast = new Float64Array(7);
  const per = new Int32Array(7);
  const marks = checkpointsFor(total);
  const checkpoints: Checkpoint[] = [];
  let mark = 0;

  for (let i = 1; i <= total; i++) {
    sample(K, nums);
    let l = 0;
    let h = 0;
    let s = 0;
    for (let j = 0; j < K; j++) {
      const n = nums[j];
      freq[n]++;
      s += n;
      if (n <= 30) l |= 1 << (n - 1);
      else h |= 1 << (n - 31);
    }
    sums[s]++;
    if (G) {
      per.fill(0);
      let best = 0;
      for (let g = 0; g < G; g++) {
        const c = popcnt(l & lo[g]) + popcnt(h & hi[g]);
        per[c]++;
        if (c > best) best = c;
      }
      for (let c = 0; c <= K; c++) {
        if (per[c]) {
          count[c] += per[c];
          sq[c] += per[c] * per[c];
        }
        if (c <= best) atLeast[c]++;
      }
    }
    if (i === marks[mark]) {
      mark++;
      let mn = Infinity;
      let mx = 0;
      let e = 0;
      for (let n = 1; n <= N; n++) {
        const f = freq[n] / i;
        if (f < mn) mn = f;
        if (f > mx) mx = f;
        e += (f - K / N) ** 2;
      }
      const tier = (c: number): [number, number] => {
        if (!G) return [0, 0];
        const m = count[c] / i;
        // variância entre sorteios: apostas da mesma carteira não são independentes
        const v = Math.max(0, sq[c] / i - m * m);
        return [m / G, Math.sqrt(v / i) / G];
      };
      const r = [3, 4, 5, 6].map(tier);
      checkpoints.push({
        n: i, min: mn, max: mx, rms: Math.sqrt(e / N),
        rate: r.map((x) => x[0]) as Checkpoint['rate'],
        se: r.map((x) => x[1]) as Checkpoint['se'],
      });
    }
    if (i % 50_000 === 0) onProgress(i / total, checkpoints);
  }

  const exact = exactSumDistribution();
  let chi = 0;
  let df = -1;
  let o = 0;
  let e = 0;
  for (let s = 21; s <= 345; s++) {
    o += sums[s];
    e += exact[s] * total;
    if (e >= 20 || s === 345) {
      if (e > 0) {
        chi += (o - e) ** 2 / e;
        df++;
      }
      o = 0;
      e = 0;
    }
  }

  const trials = total * G;
  return {
    draws: total,
    tickets: G,
    size,
    freq: [...freq],
    chi: frequencyChiSquare(freq, total),
    sums: [...sums],
    sumChiP: chiSquareSf(chi, Math.max(1, df)),
    checkpoints,
    tiers: G
      ? [3, 4, 5, 6].map((h) => ({
          hits: h, observed: count[h], expected: trials * pHits(h, size), rate: count[h] / trials,
          ci: wilson(count[h], trials), theory: pHits(h, size),
        }))
      : [],
    anyAtLeast: G ? [3, 4, 5, 6].map((h) => ({ hits: h, p: atLeast[h] / total, ci: wilson(atLeast[h], total) })) : [],
    ms: performance.now() - t0,
  };
}
