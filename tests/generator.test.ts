import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runBacktest } from '../src/engine/backtest';
import { DEFAULT_CONFIG } from '../src/engine/defaults';
import { affordable, generate } from '../src/engine/generator';
import { parseCsv, syntheticHistory } from '../src/engine/history';
import { buildModels } from '../src/engine/models';
import { analyze, compileFilter } from '../src/engine/structure';

const csv = readFileSync(new URL('../src/data/megasena.csv', import.meta.url), 'utf8');
const { draws } = parseCsv(csv);


describe('gerador', () => {
  it('respeita orçamento, fixas, excluídas e filtros', () => {
    const c = { ...DEFAULT_CONFIG, games: 20, budget: 90, fixed: [44], excluded: [1, 2, 3] };
    const r = generate(draws, c);
    console.log('ger', r.ms, r.objectiveStart, r.objectiveEnd, r.pairsCovered, r.pairsPossible, r.acceptance);
    expect(affordable(c)).toBe(15);
    expect(r.games.length).toBe(15);
    const pass = compileFilter(c.filters, 6);
    for (const g of r.games) {
      expect(g.nums).toContain(44);
      expect(g.nums.some((n) => n < 4)).toBe(false);
      expect(pass(analyze(g.nums))).toBe(true);
    }
    expect(new Set(r.games.map((g) => g.nums.join())).size).toBe(15);
  });
  it('cada método isolado move a carteira na direção certa', () => {
    const only = (key: string) => ({
      ...DEFAULT_CONFIG, games: 10, budget: 1e6, filters: { ...DEFAULT_CONFIG.filters, on: false },
      methods: Object.fromEntries(Object.keys(DEFAULT_CONFIG.methods).map((k) => [k, { on: k === key, weight: 100 }])) as typeof DEFAULT_CONFIG.methods,
    });
    for (const key of ['structure', 'markov', 'bayes', 'cluster', 'antibias'] as const) {
      const r = generate(draws, only(key));
      expect(Math.min(...r.games.map((g) => g.parts[key]!))).toBeGreaterThan(97);
    }
    const cover = generate(draws, only('cover'));
    expect(cover.pairsCovered).toBe(150);
    expect(new Set(cover.games.flatMap((g) => g.nums)).size).toBe(60);
    const mc = generate(draws, only('mc'));
    console.log('mc', mc.ternoCoverage, mc.ternoCeiling, 'anti', generate(draws, only('antibias')).ternoCoverage);
    expect(mc.ternoCoverage).toBeGreaterThan(0.095);
    expect(mc.ternoCoverage).toBeLessThan(mc.ternoCeiling + 0.004);
  });
  it('apostas de 15 dezenas e carteiras grandes', () => {
    expect(generate(draws, { ...DEFAULT_CONFIG, size: 15, games: 3, budget: 1e6 }).games[0].nums.length).toBe(15);
    const r = generate(draws, { ...DEFAULT_CONFIG, games: 200, budget: 1e6 });
    console.log('ger200', r.ms, r.objectiveStart, r.objectiveEnd);
    expect(r.games.length).toBe(200);
  });
  it('é reprodutível com a mesma semente', () => {
    const a = generate(draws, DEFAULT_CONFIG).games.map((g) => g.nums);
    expect(generate(draws, DEFAULT_CONFIG).games.map((g) => g.nums)).toEqual(a);
  });
});

describe('backtest', () => {
  it('contagens batem com o esperado exato', () => {
    const tickets = generate(draws, DEFAULT_CONFIG).games.map((g) => g.nums);
    const common = { tickets, draws, simulations: 100_000, assumedPrizes: [1e8, 1e4, 200] as [number, number, number], price: 6, rng: 'pcg32' as const, seed: 5 };
    for (const source of ['historico', 'simulado'] as const) {
      const r = runBacktest({ ...common, source });
      console.log(source, r.ms, r.percentile, r.hits.map((h) => h.observed), r.won, r.cost);
      expect(r.hits.reduce((s, h) => s + h.observed, 0)).toBe(r.draws * r.tickets);
      expect(r.meanHits).toBeCloseTo(0.6, 1);
    }
  });
  it('um sorteio histórico acerta a si mesmo', () => {
    const r = runBacktest({ tickets: [draws[2954].nums], source: 'historico', draws, simulations: 0, assumedPrizes: [0, 0, 0], price: 6, rng: 'pcg32', seed: 1 });
    expect(r.best[0]).toMatchObject({ id: 2955, hits: 6 });
    expect(r.best[0].prize).toBeCloseTo(181892881.09, 1);
  });
  it('base sintética funciona sem dados de ganhadores', () => {
    const s = syntheticHistory(500, 3);
    expect(buildModels(s, 60).popularity.source).toBe('heurístico');
    expect(generate(s, DEFAULT_CONFIG).games.length).toBeGreaterThan(0);
  });
});
