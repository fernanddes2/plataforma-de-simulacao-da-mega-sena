import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import bundled from './data/megasena.csv?raw';
import { DEFAULT_CONFIG, VIRADA_POOLS } from './engine/defaults';
import { trainingDraws, type GeneratorResult } from './engine/generator';
import { parseCsv, toCsv } from './engine/history';
import { choose } from './engine/math';
import { buildModels, type Models } from './engine/models';
import { expectedValue, logPopularity, originality, patternPenalties } from './engine/popularity';
import { analyze, type Structure } from './engine/structure';
import type { Draw, GameScore, LabConfig } from './engine/types';
import { useJob, type JobState } from './worker/useJob';

export interface Game {
  nums: number[];
  score?: number;
  parts?: GameScore['parts'];
}

export interface Saved {
  v: 1;
  config: LabConfig;
  games: Game[];
  origin: string;
  /** Base importada pelo usuário, em CSV; ausente quando se usa a embutida. */
  history?: { name: string; csv: string };
}

const KEY = 'lab-virada';

interface ClaudeHost {
  use?(name: string): Promise<unknown>;
  hot?: { snapshot(fn: () => unknown): void; ready?(fn: (data: unknown) => void): void; data?: unknown };
}
export const host = (window as unknown as { claude?: ClaudeHost }).claude;

export function loadSaved(hot: unknown): Saved | null {
  const valid = (s: unknown): s is Saved => !!s && typeof s === 'object' && (s as Saved).v === 1 && Array.isArray((s as Saved).games);
  if (valid(hot)) return hot;
  try {
    const s: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return valid(s) ? s : null;
  } catch {
    return null;
  }
}

export interface GameInfo {
  structure: Structure;
  logPop: number;
  /** Popularidade relativa: 1 = média. */
  popularity: number;
  originality: number;
  penalties: string[];
  senaShare: number;
  perBet: number;
}

interface Lab {
  config: LabConfig;
  set(patch: Partial<LabConfig>): void;
  draws: Draw[];
  source: string;
  bundledSource: boolean;
  setHistory(draws: Draw[], name: string): void;
  resetHistory(): void;
  models: Models;
  games: Game[];
  origin: string;
  setGames(games: Game[], origin: string): void;
  generator: JobState<'generate'>;
  runGenerator(config?: LabConfig): void;
  info(nums: number[]): GameInfo;
}

const Ctx = createContext<Lab | null>(null);
export const useLab = (): Lab => {
  const v = useContext(Ctx);
  if (!v) throw new Error('LabProvider ausente');
  return v;
};

const BUNDLED = 'Histórico oficial, concursos 1 a 3099';
const bundledDraws = parseCsv(bundled).draws;

export function LabProvider(p: { saved: Saved | null; children: ReactNode }) {
  const [config, setConfig] = useState<LabConfig>(() => {
    const c = p.saved?.config;
    if (!c) return DEFAULT_CONFIG;
    return { ...DEFAULT_CONFIG, ...c, methods: { ...DEFAULT_CONFIG.methods, ...c.methods }, filters: { ...DEFAULT_CONFIG.filters, ...c.filters } };
  });
  const [history, setHist] = useState<{ draws: Draw[]; name: string; own: boolean }>(() => {
    try {
      if (p.saved?.history) return { draws: parseCsv(p.saved.history.csv).draws, name: p.saved.history.name, own: true };
    } catch {
      // base salva ilegível: volta para a embutida
    }
    return { draws: bundledDraws, name: BUNDLED, own: false };
  });
  const [games, setG] = useState<Game[]>(p.saved?.games ?? []);
  const [origin, setOrigin] = useState(p.saved?.origin ?? '');
  const generator = useJob('generate');
  const { draws } = history;

  const models = useMemo(() => buildModels(trainingDraws(draws, config.holdout), config.halfLife), [draws, config.holdout, config.halfLife]);

  const historyCsv = useMemo(() => (history.own ? { name: history.name, csv: toCsv(draws) } : undefined), [history, draws]);
  const snap = useRef<Saved>(null!);
  snap.current = { v: 1, config, games, origin, history: historyCsv };
  useEffect(() => host?.hot?.snapshot(() => snap.current), []);
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(KEY, JSON.stringify(snap.current));
      } catch {
        // armazenamento indisponível ou cheio: a sessão continua sem persistência
      }
    }, 300);
    return () => clearTimeout(t);
  }, [config, games, origin, historyCsv]);

  const set = useCallback((patch: Partial<LabConfig>) => setConfig((c) => ({ ...c, ...patch })), []);
  const setGames = useCallback((g: Game[], o: string) => {
    setG(g);
    setOrigin(o);
  }, []);
  const runJob = generator.run;
  const runGenerator = useCallback(
    (c?: LabConfig) => runJob({ draws, config: c ?? config }, (r: GeneratorResult) => setGames(r.games, 'gerador')),
    [runJob, draws, config, setGames],
  );

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!games.length) runGenerator();
  }, [games.length, runGenerator]);

  const { marketBets, jackpot } = config;
  const info = useCallback(
    (nums: number[]): GameInfo => {
      const structure = analyze(nums);
      const logPop = logPopularity(nums, models.popularity, structure);
      const ev = expectedValue(logPop, { marketBets, jackpot, pools: VIRADA_POOLS });
      return {
        structure, logPop,
        popularity: Math.exp(logPop),
        originality: Math.round(originality(logPop, models.popularity)),
        penalties: patternPenalties(nums).map((x) => x.label),
        senaShare: ev.senaShare,
        perBet: ev.perBet * choose(nums.length, 6),
      };
    },
    [models, marketBets, jackpot],
  );

  const value = useMemo<Lab>(
    () => ({
      config, set, draws, source: history.name, bundledSource: !history.own,
      setHistory: (d, name) => setHist({ draws: d, name, own: true }),
      resetHistory: () => setHist({ draws: bundledDraws, name: BUNDLED, own: false }),
      models, games, origin, setGames, generator, runGenerator, info,
    }),
    [config, set, draws, history, models, games, origin, setGames, generator, runGenerator, info],
  );
  return <Ctx.Provider value={value}>{p.children}</Ctx.Provider>;
}
