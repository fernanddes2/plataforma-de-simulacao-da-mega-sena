import type { BacktestInput, BacktestResult } from '../engine/backtest';
import type { GeneratorResult } from '../engine/generator';
import type { MonteCarloInput, MonteCarloResult } from '../engine/montecarlo';
import type { Draw, LabConfig } from '../engine/types';
import type { WheelInput, WheelResult } from '../engine/wheel';

export interface Jobs {
  generate: { in: { draws: Draw[]; config: LabConfig }; out: GeneratorResult };
  montecarlo: { in: MonteCarloInput; out: MonteCarloResult };
  wheel: { in: WheelInput; out: WheelResult };
  backtest: { in: BacktestInput; out: BacktestResult };
}
export type JobType = keyof Jobs;

export type Request = { [T in JobType]: { type: T; payload: Jobs[T]['in'] } }[JobType];
export type Response =
  | { kind: 'progress'; value: number }
  | { kind: 'done'; result: Jobs[JobType]['out'] }
  | { kind: 'error'; message: string };
