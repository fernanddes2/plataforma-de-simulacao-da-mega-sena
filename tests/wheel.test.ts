import { describe, expect, it } from 'vitest';
import { buildWheel } from '../src/engine/wheel';

describe('fechamentos', () => {
  const base = { seed: 1, budgetMs: 1500, maxTickets: 0 };
  const pool = (v: number): number[] => Array.from({ length: v }, (_, i) => i * 3 + 1);
  it.each([[8, 6, 4, 4], [10, 6, 4, 4], [10, 6, 4, 5], [10, 6, 5, 6], [12, 6, 4, 6], [14, 7, 4, 5]])('v=%i k=%i garante %i se %i', (v, k, t, m) => {
    const r = buildWheel({ ...base, pool: pool(v), size: k, guarantee: t, condition: m });
    console.log(v, k, t, m, '→', r.improvedFrom, r.tickets.length, 'limite', r.lowerBound);
    expect(r.coverage).toBe(1);
    expect(r.guarantees.find((g) => g.inPool === m)!.worst).toBeGreaterThanOrEqual(t);
    expect(r.tickets.length).toBeGreaterThanOrEqual(r.lowerBound);
    expect(r.tickets.every((x) => new Set(x).size === k)).toBe(true);
  });
  it('respeita o limite de jogos', () => {
    const r = buildWheel({ ...base, pool: pool(12), size: 6, guarantee: 5, condition: 6, maxTickets: 10 });
    expect(r.tickets.length).toBeLessThanOrEqual(10);
    expect(r.coverage).toBeGreaterThan(0.2);
    expect(r.coverage).toBeLessThan(1);
  });
  it('termina no maior caso', () => {
    const r = buildWheel({ ...base, pool: pool(20), size: 6, guarantee: 4, condition: 6 });
    console.log('v=20', r.tickets.length, r.ms);
    expect(r.coverage).toBe(1);
  });
});

