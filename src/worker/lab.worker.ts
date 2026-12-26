import { runBacktest } from '../engine/backtest';
import { generate } from '../engine/generator';
import { runMonteCarlo } from '../engine/montecarlo';
import { buildWheel } from '../engine/wheel';
import type { Request, Response } from './protocol';

const post = (m: Response): void => self.postMessage(m);

self.onmessage = (e: MessageEvent<Request>) => {
  const progress = (value: number): void => post({ kind: 'progress', value });
  const job = e.data;
  try {
    switch (job.type) {
      case 'generate':
        return post({ kind: 'done', result: generate(job.payload.draws, job.payload.config, progress) });
      case 'montecarlo':
        return post({ kind: 'done', result: runMonteCarlo(job.payload, progress) });
      case 'wheel':
        return post({ kind: 'done', result: buildWheel(job.payload, progress) });
      case 'backtest':
        return post({ kind: 'done', result: runBacktest(job.payload, progress) });
    }
  } catch (err) {
    post({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
