import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCsv, parseHistory, parseNumber, toCsv } from '../src/engine/history';
import { TOTAL, chiSquareSf, combinationMasks, exactSumDistribution, pHits, popcnt, prizeMultiplicity, sumMean, sumSd } from '../src/engine/math';
import { buildModels, W } from '../src/engine/models';
import { runMonteCarlo } from '../src/engine/montecarlo';
import { expectedShare, logPopularity, originality } from '../src/engine/popularity';
import { below, createRng } from '../src/engine/rng';

const csv = readFileSync(new URL('../src/data/megasena.csv', import.meta.url), 'utf8');
const { draws } = parseCsv(csv);
const models = buildModels(draws, 120);


describe('rng', () => {
  it('PCG32 reproduz os vetores de referência (seed 42, stream 54)', () => {
    const r = createRng('pcg32', 42, 54);
    expect([1, 2, 3, 4, 5, 6].map(() => r.next())).toEqual([0xa15c02b7, 0x7b47f409, 0xba1d3330, 0x83d2f293, 0xbfa4784b, 0xcbed606e]);
  });
  it('below é uniforme', () => {
    for (const kind of ['pcg32', 'mulberry32', 'csprng'] as const) {
      const r = createRng(kind, 1);
      const c = new Array<number>(60).fill(0);
      for (let i = 0; i < 600_000; i++) c[below(r, 60)]++;
      const chi = c.reduce((s, x) => s + (x - 10_000) ** 2 / 10_000, 0);
      expect(chiSquareSf(chi, 59)).toBeGreaterThan(1e-5);
    }
  });
});

describe('math', () => {
  it('combinatória e probabilidades oficiais', () => {
    expect(TOTAL).toBe(50_063_860);
    expect(Math.round(1 / pHits(5))).toBe(154_518);
    expect(Math.round(1 / pHits(4))).toBe(2_332);
    expect(Math.round(1 / pHits(6, 15))).toBe(10_003);
    expect(prizeMultiplicity(6, 7)).toEqual([1, 6, 0]);
    expect(prizeMultiplicity(4, 15)).toEqual([0, 0, 55]);
  });
  it('distribuição exata da soma confere com os momentos', () => {
    const p = exactSumDistribution();
    const m = p.reduce((s, v, i) => s + v * i, 0);
    const v = p.reduce((s, x, i) => s + x * (i - m) ** 2, 0);
    expect(p.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    expect(m).toBeCloseTo(sumMean(6), 8);
    expect(Math.sqrt(v)).toBeCloseTo(sumSd(6), 8);
  });
  it('qui-quadrado', () => {
    expect(chiSquareSf(3.841459, 1)).toBeCloseTo(0.05, 5);
    expect(chiSquareSf(77.93, 59)).toBeCloseTo(0.05, 3);
  });
  it('enumera combinações', () => {
    const m = combinationMasks(10, 6);
    expect(new Set(m).size).toBe(210);
    expect(m.every((x) => popcnt(x) === 6)).toBe(true);
  });
});

describe('histórico', () => {
  it('base embutida é contígua e válida', () => {
    expect(draws.length).toBe(3099);
    expect(draws.every((d, i) => d.id === i + 1 && new Set(d.nums).size === 6)).toBe(true);
    const v = draws.find((d) => d.id === 2955)!;
    expect(v.nums).toEqual([9, 13, 21, 32, 33, 59]);
    expect(v.winners).toEqual([6, 3921, 308315]);
    expect(v.prizes[0]).toBeCloseTo(181892881.09, 2);
  });
  it('exportação e reimportação são idempotentes', () => {
    expect(parseCsv(toCsv(draws)).draws).toEqual(draws);
  });
  it('aceita formatos variados', () => {
    expect(parseNumber('R$ 1.234,56')).toBe(1234.56);
    expect(parseNumber('1.234')).toBe(1234);
    expect(parseNumber('1234.56')).toBe(1234.56);
    expect(parseHistory('1,2,3,4,5,6\n10,20,30,40,50,60', 'x.csv').draws.map((d) => d.nums)).toEqual([[1, 2, 3, 4, 5, 6], [10, 20, 30, 40, 50, 60]]);
    expect(parseHistory('7;01/02/2020;60;2;33;4;50;6', 'x.csv').draws[0]).toMatchObject({ id: 7, date: '01/02/2020', nums: [2, 4, 6, 33, 50, 60] });
    expect(parseHistory('Concurso,Data,Dezenas\n5,2020-02-01,"01-02-03-04-05-60"', 'x.csv').draws[0]).toMatchObject({ id: 5, date: '01/02/2020', nums: [1, 2, 3, 4, 5, 60] });
    expect(parseHistory('[{"numero":9,"listaDezenas":["01","12","23","34","45","56"],"valorArrecadado":10}]', 'x.json').draws[0]).toMatchObject({ id: 9, revenue: 10, nums: [1, 12, 23, 34, 45, 56] });
    expect(() => parseHistory('a,b\n1,2', 'x.csv')).toThrow();
    expect(parseHistory('Concurso;Bola1;Bola2;Bola3;Bola4;Bola5;Bola6\n1;1;2;3;4;5;6\n2;1;1;3;4;5;6', 'x.csv').skipped).toBe(1);
  });
});

describe('modelos', () => {
  it('frequências e transições fecham', () => {
    expect(models.freq.reduce((a, b) => a + b, 0)).toBe(3099 * 6);
    expect(models.transitions.reduce((a, b) => a + b, 0)).toBe(3098 * 36);
    expect(models.next.reduce((a, b) => a + b, 0)).toBeCloseTo(6, 6);
    expect(models.pairs[1 * W + 2]).toBe(models.pairs[2 * W + 1]);
    expect(models.clusters.clusters.reduce((s, c) => s + c.share, 0)).toBeCloseTo(1, 10);
  });
  it('popularidade prevê ganhadores fora da amostra', () => {
    const p = models.popularity;
    console.log('struct', p.struct, 'cv', p.cvQuadra, p.cvQuina, p.quartiles.map((q) => [q.observed / q.expected, q.predicted]));
    console.log(models.clusters.clusters.map((c) => [c.label, c.share]), models.clusters.explained);
    expect(p.source).toBe('calibrado');
    expect(p.cvQuadra).toBeGreaterThan(0.3);
    const r = p.quartiles.map((q) => q.observed / q.expected);
    expect(r[3] / r[0]).toBeGreaterThan(1.5);
    expect(originality(logPopularity([1, 2, 3, 4, 5, 6], p), p)).toBeLessThan(2);
    expect(originality(logPopularity([5, 10, 15, 20, 25, 30], p), p)).toBeLessThan(2);
    expect(p.reference.reduce((s, v) => s + Math.exp(v), 0) / p.reference.length).toBeCloseTo(1, 6);
  });
  it('fração esperada do prêmio é decrescente', () => {
    expect(expectedShare(0, 0)).toBe(1);
    expect(expectedShare(0.5, 5e8)).toBeLessThan(expectedShare(0, 5e8));
  });
});

describe('monte carlo', () => {
  it('converge para as probabilidades exatas', () => {
    const r = runMonteCarlo({ draws: 1_000_000, rng: 'pcg32', seed: 2026, tickets: [[4, 11, 27, 38, 45, 59], [3, 12, 24, 36, 41, 60]] });
    console.log('mc ms', r.ms, r.chi, r.sumChiP);
    expect(r.freq.reduce((a, b) => a + b, 0)).toBe(6_000_000);
    expect(r.chi.p).toBeGreaterThan(1e-4);
    expect(r.sumChiP).toBeGreaterThan(1e-4);
    const q = r.tiers.find((t) => t.hits === 4)!;
    expect(Math.abs(q.observed - q.expected)).toBeLessThan(5 * Math.sqrt(q.expected));
    expect(r.checkpoints.at(-1)!.n).toBe(1_000_000);
  });
});
