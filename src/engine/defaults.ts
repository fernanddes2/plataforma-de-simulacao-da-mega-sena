import type { LabConfig } from './types';

export const DEFAULT_CONFIG: LabConfig = {
  games: 10,
  size: 6,
  budget: 60,
  price: 6,
  methods: {
    mc: { on: true, weight: 40 },
    cover: { on: true, weight: 60 },
    structure: { on: true, weight: 45 },
    markov: { on: true, weight: 15 },
    bayes: { on: true, weight: 15 },
    cluster: { on: true, weight: 20 },
    antibias: { on: true, weight: 100 },
  },
  filters: {
    on: true,
    sumSigma: 1.5,
    odd: [2, 4],
    low: [1, 4],
    primes: [0, 3],
    maxRun: 2,
    maxPerRow: 2,
    maxPerCol: 2,
    minQuadrants: 3,
    minEntropy: 0.75,
  },
  fixed: [],
  excluded: [],
  halfLife: 120,
  temperature: 0.4,
  cooccurrence: 0.5,
  holdout: 0,
  // Mega da Virada de 2025: R$ 3,05 bi arrecadados a R$ 6 por aposta simples.
  marketBets: 508_738_620,
  jackpot: 1_000_000_000,
  rng: 'pcg32',
  seed: 2026,
};

/** Totais pagos às faixas de quina e quadra na Mega da Virada de 2025 (concurso 2955). */
export const VIRADA_POOLS: [number, number] = [3921 * 11931.42, 308_315 * 216.76];
export const VIRADA_TIER_PRIZES: [number, number] = [11931.42, 216.76];

export interface Preset {
  name: string;
  hint: string;
  weights: Record<keyof LabConfig['methods'], number>;
  temperature?: number;
}

export const PRESETS: Preset[] = [
  { name: 'Equilibrado', hint: 'Combina os sete métodos, com ênfase em não dividir o prêmio', weights: { mc: 40, cover: 60, structure: 45, markov: 15, bayes: 15, cluster: 20, antibias: 100 }, temperature: 0.4 },
  { name: 'Prêmio inteiro', hint: 'Só combinações que quase ninguém joga', weights: { mc: 20, cover: 30, structure: 0, markov: 0, bayes: 0, cluster: 0, antibias: 100 } },
  { name: 'Cobertura', hint: 'Jogos com o mínimo de sobreposição entre si', weights: { mc: 80, cover: 100, structure: 10, markov: 0, bayes: 0, cluster: 0, antibias: 20 } },
  { name: 'Quentes', hint: 'Frequência recente, Markov e pares recorrentes', weights: { mc: 10, cover: 20, structure: 10, markov: 80, bayes: 100, cluster: 0, antibias: 0 }, temperature: 1 },
  { name: 'Atrasadas', hint: 'Dezenas frias no decaimento exponencial', weights: { mc: 10, cover: 20, structure: 10, markov: 0, bayes: 100, cluster: 0, antibias: 0 }, temperature: -1 },
];
