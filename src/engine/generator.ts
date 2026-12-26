/**
 * Gerador ensemble. Etapas:
 *  1. amostra milhares de apostas uniformes que passam nos filtros;
 *  2. pontua cada uma por método e converte para percentil (escalas comparáveis);
 *  3. monta a carteira de forma gulosa, somando objetivos de carteira
 *     (cobertura combinatória e cobertura estocástica por Monte Carlo);
 *  4. refina com recozimento simulado, trocando uma dezena por vez.
 */
import { clusterScore } from './cluster';
import { K, N, choose, maskHi, maskLo, pHits, popcnt } from './math';
import { bayesScore, buildModels, markovScore, type Models } from './models';
import { logPopularity } from './popularity';
import { below, createRng, createSampler, uniform } from './rng';
import { analyze, compileFilter, structureScore } from './structure';
import type { Draw, GameScore, LabConfig, MethodKey } from './types';

export interface GeneratorResult {
  games: GameScore[];
  requested: number;
  acceptance: number;
  candidates: number;
  objectiveStart: number;
  objectiveEnd: number;
  pairsCovered: number;
  pairsPossible: number;
  /** P(3+ acertos em alguma aposta), medida em sorteios novos, fora da otimização. */
  ternoCoverage: number;
  /** Teto teórico da mesma probabilidade: apostas que nunca acertam juntas. */
  ternoCeiling: number;
  maxOverlap: number;
  modelDraws: number;
  warnings: string[];
  ms: number;
}

const TICKET_METHODS = ['structure', 'markov', 'bayes', 'cluster', 'antibias'] as const;
type TicketMethod = (typeof TICKET_METHODS)[number];

export const ticketCost = (size: number, price: number): number => choose(size, K) * price;
export const affordable = (c: Pick<LabConfig, 'games' | 'size' | 'budget' | 'price'>): number =>
  Math.min(c.games, Math.floor(c.budget / ticketCost(c.size, c.price)));

function scorers(m: Models, c: LabConfig): Record<TicketMethod, (nums: number[]) => number> {
  return {
    structure: (x) => structureScore(analyze(x), c.size),
    markov: (x) => markovScore(x, m, c.cooccurrence),
    bayes: (x) => bayesScore(x, m, c.temperature),
    cluster: (x) => clusterScore(analyze(x), c.size, m.clusters),
    antibias: (x) => -logPopularity(x, m.popularity),
  };
}

export function trainingDraws(draws: readonly Draw[], holdout: number): readonly Draw[] {
  return holdout > 0 && holdout < draws.length - 100 ? draws.slice(0, draws.length - holdout) : draws;
}

export function generate(draws: readonly Draw[], c: LabConfig, onProgress: (p: number) => void = () => {}): GeneratorResult {
  const t0 = performance.now();
  const warnings: string[] = [];
  const models = buildModels(trainingDraws(draws, c.holdout), c.halfLife);
  onProgress(0.08);
  const rng = createRng(c.rng, c.seed);
  const k = c.size;
  const fixed = c.fixed.slice(0, k);
  const fixedSet = new Set(fixed);
  const excluded = new Set(c.excluded);
  const universe = Array.from({ length: N }, (_, i) => i + 1).filter((n) => !fixedSet.has(n) && !excluded.has(n));
  const free = k - fixed.length;
  if (universe.length < free) throw new Error('Há dezenas excluídas demais para montar uma aposta desse tamanho.');

  const G = affordable(c);
  if (G < 1) throw new Error('O orçamento não cobre nem uma aposta desse tamanho.');
  if (G < c.games) warnings.push(`O orçamento cobre ${G} de ${c.games} jogos.`);

  // 1. Candidatas
  const passes = compileFilter(c.filters, k);
  const sample = createSampler(rng, universe);
  const target = Math.min(24_000, choose(universe.length, free));
  const seen = new Set<string>();
  const cands: number[][] = [];
  const buf: number[] = [];
  let tries = 0;
  let accepted = 0;
  const maxTries = 1_500_000;
  while (cands.length < target && tries < maxTries) {
    tries++;
    sample(free, buf);
    const nums = fixed.concat(buf.slice(0, free)).sort((a, b) => a - b);
    if (!passes(analyze(nums))) continue;
    accepted++;
    const key = nums.join();
    if (seen.has(key)) {
      if (accepted > 20 * cands.length + 2000) break;
      continue;
    }
    seen.add(key);
    cands.push(nums);
  }
  if (!cands.length) throw new Error('Nenhuma combinação passa por todos os filtros. Alargue os limites ou libere dezenas.');
  if (cands.length < G) warnings.push(`Só existem ${cands.length} combinações dentro das restrições atuais.`);
  onProgress(0.3);

  // 2. Percentis por método
  const fn = scorers(models, c);
  const active = TICKET_METHODS.filter((key) => c.methods[key].on && c.methods[key].weight > 0 && !(key === 'bayes' && c.temperature === 0));
  const weight = (key: MethodKey): number => (c.methods[key].on ? c.methods[key].weight / 100 : 0);
  const refs = new Map<TicketMethod, Float64Array>();
  const raws = new Map<TicketMethod, Float64Array>();
  for (const key of active) {
    const raw = Float64Array.from(cands, fn[key]);
    raws.set(key, raw);
    refs.set(key, raw.slice().sort());
  }
  const rank = (key: TicketMethod, value: number): number => {
    const r = refs.get(key)!;
    let lo = 0;
    let hi = r.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (r[mid] <= value) lo = mid + 1;
      else hi = mid;
    }
    return lo / r.length;
  };
  const wSum = active.reduce((s, key) => s + weight(key), 0);
  const combine = (get: (key: TicketMethod) => number): number =>
    wSum ? active.reduce((s, key) => s + weight(key) * rank(key, get(key)), 0) / wSum : 0;
  const indiv = Float64Array.from(cands, (_, i) => combine((key) => raws.get(key)![i]));
  onProgress(0.42);

  // 3. Objetivos de carteira
  const wCover = weight('cover');
  const wMc = weight('mc');
  const M = wMc ? 12_000 : 0;
  const simLo = new Int32Array(M);
  const simHi = new Int32Array(M);
  const simSample = createSampler(createRng(c.rng, c.seed, 77), Array.from({ length: N }, (_, i) => i + 1));
  for (let i = 0; i < M; i++) {
    simSample(K, buf);
    const d = buf.slice(0, K);
    simLo[i] = maskLo(d);
    simHi[i] = maskHi(d);
  }
  const pTerno = [3, 4, 5, 6].reduce((s, h) => s + pHits(h, k), 0);
  // Toda aposta tem a mesma chance individual, então contar acertos brutos premiaria ruído
  // da simulação. O que a carteira controla é o desperdício: acertos que caem juntos.
  const randomWaste = G > 1 ? 1 - (1 - (1 - pTerno) ** G) / (G * pTerno) : 0;
  const winsOf = (nums: number[]): Int32Array => {
    if (!M) return new Int32Array(0);
    const l = maskLo(nums);
    const h = maskHi(nums);
    const out: number[] = [];
    for (let i = 0; i < M; i++) if (popcnt(l & simLo[i]) + popcnt(h & simHi[i]) >= 3) out.push(i);
    return Int32Array.from(out);
  };

  // Pares cobertos, com retorno decrescente para repetição do mesmo par ou dezena.
  const freePairs = choose(k, 2) - choose(fixed.length, 2);
  const pairCount = new Int32Array((N + 1) * (N + 1));
  const numCount = new Int32Array(N + 1);
  const pairsMax = Math.min(G * freePairs, choose(universe.length + fixed.length, 2)) || 1;
  const numTarget = (G * free) / Math.max(1, universe.length);
  const pairDelta = (nums: number[], sign: 1 | -1): number => {
    let d = 0;
    for (let i = 0; i < k; i++)
      for (let j = i + 1; j < k; j++) {
        const id = nums[i] * (N + 1) + nums[j];
        if (sign > 0 ? pairCount[id] === 0 : pairCount[id] === 1) d++;
      }
    return d;
  };
  const balance = (nums: number[]): number => {
    let s = 0;
    for (const n of nums) if (!fixedSet.has(n)) s += Math.max(0, numCount[n] + 1 - Math.ceil(numTarget));
    return s;
  };
  const apply = (nums: number[], sign: 1 | -1): void => {
    for (let i = 0; i < k; i++) {
      numCount[nums[i]] += sign;
      for (let j = i + 1; j < k; j++) pairCount[nums[i] * (N + 1) + nums[j]] += sign;
    }
  };

  const covered = new Int32Array(M);
  const pickCount = Math.min(G, cands.length);
  const order = Array.from(indiv.keys()).sort((a, b) => indiv[b] - indiv[a]);
  const wantBroad = wCover + wMc > 0 || !active.length;
  // Metade da lista curta vem do topo da pontuação; a outra metade, do restante, para dar diversidade.
  const shortSize = Math.min(cands.length, Math.max(1200, pickCount * 3));
  const short = wantBroad
    ? [...order.slice(0, shortSize >> 1), ...order.slice(shortSize >> 1).filter((_, i, a) => i % Math.max(1, Math.floor(a.length / (shortSize / 2))) === 0)]
    : order.slice(0, shortSize);
  const shortWins = short.map((i) => winsOf(cands[i]));
  onProgress(0.52);

  const newWins = (w: Int32Array): number => {
    let s = 0;
    for (let i = 0; i < w.length; i++) if (!covered[w[i]]) s++;
    return s;
  };
  const chosen: number[][] = [];
  const chosenWins: Int32Array[] = [];
  const chosenIndiv: number[] = [];
  const used = new Uint8Array(short.length);
  for (let g = 0; g < pickCount; g++) {
    let best = -Infinity;
    let pick = -1;
    for (let s = 0; s < short.length; s++) {
      if (used[s]) continue;
      const nums = cands[short[s]];
      let v = indiv[short[s]] * wSum;
      if (wCover) v += wCover * ((pairDelta(nums, 1) / Math.max(1, freePairs)) - 0.25 * balance(nums));
      if (wMc) v += (wMc * newWins(shortWins[s])) / Math.max(1, shortWins[s].length);
      if (v > best) {
        best = v;
        pick = s;
      }
    }
    if (pick < 0) break;
    used[pick] = 1;
    const nums = cands[short[pick]];
    chosen.push(nums.slice());
    chosenWins.push(shortWins[pick]);
    chosenIndiv.push(indiv[short[pick]]);
    apply(nums, 1);
    for (const i of shortWins[pick]) covered[i]++;
  }

  const n = chosen.length;
  let distinctPairs = pairCount.reduce((s, x) => s + (x > 0 ? 1 : 0), 0);
  let coveredDraws = covered.reduce((s, x) => s + (x > 0 ? 1 : 0), 0);
  let totalWins = chosenWins.reduce((s, x) => s + x.length, 0);
  let sumIndiv = chosenIndiv.reduce((a, b) => a + b, 0);
  const excess = (): number => {
    let s = 0;
    for (const u of universe) s += Math.max(0, numCount[u] - Math.ceil(numTarget));
    return s / Math.max(1, G * free);
  };
  const mcValue = (): number =>
    wMc && randomWaste && totalWins ? Math.max(-1, 1 - (1 - coveredDraws / totalWins) / randomWaste) : 1;
  const wAll = wSum + wCover + wMc || 1;
  const objective = (): number =>
    (wSum * (sumIndiv / n) + wCover * (distinctPairs / pairsMax - excess()) + wMc * mcValue()) / wAll;

  // 4. Recozimento simulado
  let current = objective();
  const objectiveStart = current;
  const keys = new Set(chosen.map((x) => x.join()));
  const iterations = free > 0 && universe.length > free ? Math.min(wMc ? 8_000 : 24_000, 400 + n * 400) : 0;
  let bestObj = current;
  let bestGames = chosen.map((x) => x.slice());
  for (let it = 0; it < iterations; it++) {
    const temp = (0.02 / Math.sqrt(n)) * (1 - it / iterations) ** 2;
    const g = below(rng, n);
    const old = chosen[g];
    let out = old[below(rng, k)];
    while (fixedSet.has(out)) out = old[below(rng, k)];
    const inn = universe[below(rng, universe.length)];
    if (old.includes(inn)) continue;
    const nums = old.map((x) => (x === out ? inn : x)).sort((a, b) => a - b);
    const key = nums.join();
    if (keys.has(key) || !passes(analyze(nums))) continue;
    const newIndiv = combine((m) => fn[m](nums));
    const oldWins = chosenWins[g];
    const wins = winsOf(nums);

    const before = { distinctPairs, coveredDraws, sumIndiv, totalWins };
    distinctPairs -= pairDelta(old, -1);
    apply(old, -1);
    distinctPairs += pairDelta(nums, 1);
    apply(nums, 1);
    for (const i of oldWins) if (--covered[i] === 0) coveredDraws--;
    for (const i of wins) if (++covered[i] === 1) coveredDraws++;
    totalWins += wins.length - oldWins.length;
    sumIndiv += newIndiv - chosenIndiv[g];
    const next = objective();
    if (next >= current || uniform(rng) < Math.exp((next - current) / Math.max(temp, 1e-9))) {
      keys.delete(old.join());
      keys.add(key);
      chosen[g] = nums;
      chosenWins[g] = wins;
      chosenIndiv[g] = newIndiv;
      current = next;
      if (current > bestObj + 1e-9) {
        bestObj = current;
        bestGames = chosen.map((x) => x.slice());
      }
    } else {
      apply(nums, -1);
      apply(old, 1);
      for (const i of wins) covered[i]--;
      for (const i of oldWins) covered[i]++;
      ({ distinctPairs, coveredDraws, sumIndiv, totalWins } = before);
    }
    if (it % 500 === 0) onProgress(0.55 + (0.43 * it) / iterations);
  }

  // Relatório final sobre a melhor carteira
  const finalPairs = new Set<number>();
  let maxOverlap = 0;
  bestGames.forEach((x, a) => {
    for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) finalPairs.add(x[i] * 100 + x[j]);
    for (let b = 0; b < a; b++) maxOverlap = Math.max(maxOverlap, x.filter((v) => bestGames[b].includes(v)).length);
  });
  // Validação em amostra independente da usada na otimização
  const checks = 60_000;
  const fLo = Int32Array.from(bestGames, maskLo);
  const fHi = Int32Array.from(bestGames, maskHi);
  let ternos = 0;
  for (let i = 0; i < checks; i++) {
    simSample(K, buf);
    const d = buf.slice(0, K);
    const l = maskLo(d);
    const h = maskHi(d);
    for (let g = 0; g < n; g++)
      if (popcnt(l & fLo[g]) + popcnt(h & fHi[g]) >= 3) {
        ternos++;
        break;
      }
  }
  const games = bestGames
    .map((nums): GameScore => {
      const parts: GameScore['parts'] = {};
      for (const key of active) parts[key] = Math.round(100 * rank(key, fn[key](nums)));
      return { nums, score: Math.round(100 * combine((m) => fn[m](nums))), parts };
    })
    .sort((a, b) => b.score - a.score);
  onProgress(1);
  return {
    games,
    requested: c.games,
    acceptance: accepted / tries,
    candidates: cands.length,
    objectiveStart,
    objectiveEnd: bestObj,
    pairsCovered: finalPairs.size,
    pairsPossible: Math.min(n * choose(k, 2), choose(N, 2)),
    ternoCoverage: ternos / checks,
    ternoCeiling: Math.min(1, n * pTerno),
    maxOverlap,
    modelDraws: models.draws,
    warnings,
    ms: performance.now() - t0,
  };
}

/** Pontuação composta por dezena (0 a 1), usada no mapa de calor e na seleção de grupos. */
export function numberScores(m: Models, c: LabConfig): Float64Array {
  const out = new Float64Array(N + 1);
  const layers: [number, Float64Array][] = [];
  const w = (key: MethodKey): number => (c.methods[key].on ? c.methods[key].weight : 0);
  const p0 = K / N;
  if (w('markov')) layers.push([w('markov'), m.next.map((v) => (v ? Math.log(v / p0) : 0))]);
  if (w('bayes') && c.temperature) layers.push([w('bayes'), m.posterior.map((v) => (v ? c.temperature * Math.log(v / p0) : 0))]);
  if (w('antibias')) layers.push([w('antibias'), m.popularity.beta.map((v) => -v)]);
  const total = layers.reduce((s, [x]) => s + x, 0);
  for (const [x, layer] of layers) {
    const sorted = Array.from(layer.slice(1)).sort((a, b) => a - b);
    for (let n = 1; n <= N; n++) out[n] += (x / total) * (sorted.indexOf(layer[n]) / (N - 1));
  }
  if (!total) out.fill(0.5, 1);
  return out;
}
