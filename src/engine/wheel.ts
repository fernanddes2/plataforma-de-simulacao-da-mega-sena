/**
 * Fechamentos (lotto designs): conjunto de apostas de k dezenas sobre um grupo de
 * v dezenas que garante >= t acertos sempre que >= m das 6 sorteadas caírem no grupo.
 *
 * Guloso com atualização incremental de ganhos + busca local por destruição e
 * reconstrução. A garantia final é verificada por enumeração completa.
 */
import { choose, combinationMasks, popcnt } from './math';
import { below, createRng } from './rng';

export interface WheelInput {
  pool: number[];
  size: number;
  guarantee: number;
  condition: number;
  /** 0 = sem limite. Com limite, o fechamento pode ficar parcial. */
  maxTickets: number;
  seed: number;
  budgetMs: number;
}

export interface WheelGuarantee {
  /** Dezenas sorteadas que caíram no grupo. */
  inPool: number;
  worst: number;
  /** Proporção dos cenários em que a melhor aposta faz ao menos 4, 5 e 6. */
  atLeast: [number, number, number];
}

export interface WheelResult {
  tickets: number[][];
  coverage: number;
  scenarios: number;
  /** Nenhum fechamento completo pode ter menos apostas que isto. */
  lowerBound: number;
  fullWheel: number;
  guarantees: WheelGuarantee[];
  improvedFrom: number;
  ms: number;
}

/** Cenários (m-subconjuntos do grupo) cobertos por uma única aposta. */
function coveredByOne(v: number, k: number, t: number, m: number): number {
  let g = 0;
  for (let i = t; i <= Math.min(k, m); i++) g += choose(k, i) * choose(v - k, m - i);
  return g;
}

function lowerBound(v: number, k: number, t: number, m: number): number {
  const g = coveredByOne(v, k, t, m);
  const volume = Math.ceil(choose(v, m) / g - 1e-9);
  if (m !== t) return volume;
  let s = 1; // Schönheim
  for (let i = t - 1; i >= 0; i--) s = Math.ceil((s * (v - i)) / (k - i) - 1e-9);
  return Math.max(volume, s);
}

export function buildWheel(input: WheelInput, onProgress: (p: number) => void = () => {}): WheelResult {
  const t0 = performance.now();
  const pool = [...input.pool].sort((a, b) => a - b);
  const v = pool.length;
  const { size: k, guarantee: t, condition: m } = input;
  if (v < k) throw new Error(`O grupo precisa de pelo menos ${k} dezenas.`);
  if (t > m) throw new Error('A garantia não pode ser maior que a condição.');
  const rng = createRng('pcg32', input.seed);
  const targets = combinationMasks(v, m);
  let cands = combinationMasks(v, k);
  // Nos grupos maiores uma amostra de candidatas mantém o custo (cenários x candidatas) limitado.
  const CAP = Math.max(5_000, Math.min(40_000, Math.floor(2.5e8 / targets.length)));
  if (cands.length > CAP) {
    for (let i = 0; i < CAP; i++) {
      const j = i + below(rng, cands.length - i);
      const x = cands[i];
      cands[i] = cands[j];
      cands[j] = x;
    }
    cands = cands.slice(0, CAP);
  }
  const T = targets.length;
  const C = cands.length;
  const perTicket = coveredByOne(v, k, t, m);
  const max = input.maxTickets || Infinity;
  const hits = new Int32Array(T);
  let chosen: number[] = [];

  const add = (c: number, delta: 1 | -1): void => {
    for (let i = 0; i < T; i++) if (popcnt(c & targets[i]) >= t) hits[i] += delta;
  };

  /** Completa a cobertura escolhendo sempre a candidata que cobre mais cenários abertos. */
  const complete = (report: boolean): void => {
    let open: number[] = [];
    for (let i = 0; i < T; i++) if (!hits[i]) open.push(targets[i]);
    const gain = new Int32Array(C);
    if (open.length === T) gain.fill(perTicket); // por simetria, toda candidata começa igual
    else for (const x of open) for (let c = 0; c < C; c++) if (popcnt(cands[c] & x) >= t) gain[c]++;
    const start = open.length || 1;
    while (open.length && chosen.length < max) {
      let best = 0;
      let ties = 0;
      let pick = -1;
      for (let c = 0; c < C; c++) {
        if (gain[c] > best) {
          best = gain[c];
          pick = c;
          ties = 1;
        } else if (gain[c] === best && best > 0 && below(rng, ++ties) === 0) pick = c;
      }
      if (pick < 0) {
        // Amostra de candidatas esgotada: usa a própria combinação aberta como semente.
        let mask = open[0];
        while (popcnt(mask) < k) mask |= 1 << below(rng, v);
        while (popcnt(mask) > k) mask &= mask - 1;
        chosen.push(mask);
        add(mask, 1);
        open = open.filter((x) => popcnt(mask & x) < t);
        continue;
      }
      const mask = cands[pick];
      chosen.push(mask);
      add(mask, 1);
      const rest: number[] = [];
      for (const x of open) {
        if (popcnt(mask & x) >= t) {
          for (let c = 0; c < C; c++) if (popcnt(cands[c] & x) >= t) gain[c]--;
        } else rest.push(x);
      }
      open = rest;
      if (report) onProgress(0.6 * (1 - open.length / start));
    }
  };

  /** Remove apostas cujos cenários já estão todos cobertos por outras. */
  const prune = (): void => {
    for (let i = chosen.length - 1; i >= 0; i--) {
      const c = chosen[i];
      let needed = false;
      for (let j = 0; j < T && !needed; j++) if (hits[j] === 1 && popcnt(c & targets[j]) >= t) needed = true;
      if (!needed) {
        add(c, -1);
        chosen.splice(i, 1);
      }
    }
  };

  complete(true);
  prune();
  const improvedFrom = chosen.length;
  const openCount = (): number => hits.reduce((s, h) => s + (h ? 0 : 1), 0);
  const bound = lowerBound(v, k, t, m);

  let best = chosen.slice();
  let bestOpen = openCount();
  if (T * C <= 3e7) {
    const deadline = t0 + input.budgetMs;
    while (performance.now() < deadline && (best.length > bound || bestOpen > 0)) {
      const drop = Math.max(2, Math.round(chosen.length * (0.1 + 0.25 * (rng.next() / 2 ** 32))));
      for (let i = 0; i < drop && chosen.length; i++) {
        const j = below(rng, chosen.length);
        add(chosen[j], -1);
        chosen.splice(j, 1);
      }
      complete(false);
      prune();
      const open = openCount();
      if (open < bestOpen || (open === bestOpen && chosen.length <= best.length)) {
        best = chosen.slice();
        bestOpen = open;
      } else {
        hits.fill(0);
        chosen = best.slice();
        for (const c of chosen) add(c, 1);
      }
      onProgress(0.6 + 0.35 * Math.min(1, (performance.now() - t0) / input.budgetMs));
    }
  }

  const guarantees: WheelGuarantee[] = [];
  for (let h = 3; h <= Math.min(6, v); h++) {
    const all = combinationMasks(v, h);
    let worst = 6;
    const at: [number, number, number] = [0, 0, 0];
    for (const x of all) {
      let b = 0;
      for (const c of best) {
        const p = popcnt(c & x);
        if (p > b) b = p;
        if (b === h) break;
      }
      if (b < worst) worst = b;
      for (let q = 0; q < 3; q++) if (b >= q + 4) at[q]++;
    }
    guarantees.push({ inPool: h, worst, atLeast: at.map((a) => a / all.length) as WheelGuarantee['atLeast'] });
  }
  onProgress(1);

  return {
    tickets: best
      .map((c) => pool.filter((_, i) => c & (1 << i)))
      .sort((a, b) => {
        for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
        return 0;
      }),
    coverage: 1 - bestOpen / T,
    scenarios: T,
    lowerBound: bound,
    fullWheel: choose(v, k),
    guarantees,
    improvedFrom,
    ms: performance.now() - t0,
  };
}
