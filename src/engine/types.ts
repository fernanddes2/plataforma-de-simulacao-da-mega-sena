import type { RngKind } from './rng';

export interface Draw {
  id: number;
  /** dd/mm/aaaa, como na base da Caixa. */
  date: string;
  nums: number[];
  /** Arrecadação total em reais; 0 quando não informada. */
  revenue: number;
  /** Ganhadores e rateio na ordem [sena, quina, quadra]. */
  winners: [number, number, number];
  prizes: [number, number, number];
}

export type MethodKey = 'mc' | 'cover' | 'structure' | 'markov' | 'bayes' | 'cluster' | 'antibias';

export interface MethodSetting {
  on: boolean;
  /** 0 a 100 */
  weight: number;
}

export interface FilterConfig {
  on: boolean;
  /** Largura da faixa central da soma, em desvios-padrão. */
  sumSigma: number;
  odd: [number, number];
  low: [number, number];
  primes: [number, number];
  /** Maior sequência de números consecutivos permitida. */
  maxRun: number;
  maxPerRow: number;
  maxPerCol: number;
  minQuadrants: number;
  /** Entropia espacial mínima normalizada (0 a 1). */
  minEntropy: number;
}

export interface LabConfig {
  games: number;
  size: number;
  budget: number;
  price: number;
  methods: Record<MethodKey, MethodSetting>;
  filters: FilterConfig;
  fixed: number[];
  excluded: number[];
  /** Meia-vida do decaimento exponencial, em concursos. */
  halfLife: number;
  /** -1 = favorece atrasadas; +1 = favorece quentes. */
  temperature: number;
  /** Peso relativo da co-ocorrência frente à transição de Markov (0 a 1). */
  cooccurrence: number;
  /** Últimos concursos escondidos dos modelos e reservados ao backtest. */
  holdout: number;
  /** Apostas simples equivalentes no concurso alvo e prêmio da sena. */
  marketBets: number;
  jackpot: number;
  rng: RngKind;
  seed: number;
}

export interface GameScore {
  nums: number[];
  score: number;
  /** Percentil 0-100 em cada método individual. */
  parts: Partial<Record<MethodKey, number>>;
}
