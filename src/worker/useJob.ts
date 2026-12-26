import { useCallback, useEffect, useRef, useState } from 'react';
import LabWorker from './lab.worker?worker&inline';
import type { Jobs, JobType, Response } from './protocol';

export interface JobState<T extends JobType> {
  running: boolean;
  progress: number;
  result: Jobs[T]['out'] | null;
  error: string | null;
  run(payload: Jobs[T]['in'], onDone?: (r: Jobs[T]['out']) => void): void;
  cancel(): void;
}

/** Executa um tipo de tarefa em Web Worker próprio. Rodar de novo cancela a execução anterior. */
export function useJob<T extends JobType>(type: T): JobState<T> {
  const worker = useRef<Worker | null>(null);
  const [state, setState] = useState<Pick<JobState<T>, 'running' | 'progress' | 'result' | 'error'>>({
    running: false, progress: 0, result: null, error: null,
  });

  const stop = useCallback(() => {
    worker.current?.terminate();
    worker.current = null;
  }, []);
  useEffect(() => stop, [stop]);

  const run = useCallback<JobState<T>['run']>(
    (payload, onDone) => {
      stop();
      setState((s) => ({ ...s, running: true, progress: 0, error: null }));
      const w = new LabWorker();
      worker.current = w;
      const fail = (message: string): void => {
        stop();
        setState((s) => ({ ...s, running: false, error: message }));
      };
      w.onmessage = (e: MessageEvent<Response>) => {
        const m = e.data;
        if (m.kind === 'progress') setState((s) => ({ ...s, progress: m.value }));
        else if (m.kind === 'error') fail(m.message);
        else {
          stop();
          const result = m.result as Jobs[T]['out'];
          setState({ running: false, progress: 1, result, error: null });
          onDone?.(result);
        }
      };
      w.onerror = (e) => fail(e.message || 'O cálculo foi interrompido.');
      w.postMessage({ type, payload });
    },
    [stop, type],
  );
  const cancel = useCallback(() => {
    stop();
    setState((s) => ({ ...s, running: false, progress: 0 }));
  }, [stop]);

  return { ...state, run, cancel };
}
