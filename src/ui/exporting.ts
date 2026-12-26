import { useEffect, useState } from 'react';
import { host, type Game, type GameInfo } from '../state';
import { ball } from './format';

interface Downloads {
  save(f: { filename: string; data: string }): Promise<unknown>;
}

/** Salva arquivos pelo recurso do Claude quando a página roda lá; fora dele, por link de download. */
export function useSaver(): ((filename: string, data: string) => Promise<void>) | null {
  const [saver, setSaver] = useState<((f: string, d: string) => Promise<void>) | null>(() => (host?.use ? null : anchorSave));
  useEffect(() => {
    let live = true;
    void host?.use?.('downloads').then((d) => {
      if (live && d) setSaver(() => async (filename: string, data: string) => void (await (d as Downloads).save({ filename, data })));
    });
    return () => {
      live = false;
    };
  }, []);
  return saver;
}

async function anchorSave(filename: string, data: string): Promise<void> {
  const url = URL.createObjectURL(new Blob([data], { type: filename.endsWith('.csv') ? 'text/csv;charset=utf-8' : 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const gamesAsText = (games: readonly Game[]): string => games.map((g, i) => `Jogo ${ball(i + 1)}: ${g.nums.map(ball).join(' - ')}`).join('\n');

export function gamesAsCsv(games: readonly Game[], info: (n: number[]) => GameInfo): string {
  const size = Math.max(...games.map((g) => g.nums.length));
  const num = (v: number, d: number): string => v.toFixed(d).replace('.', ',');
  const head = ['Jogo', ...Array.from({ length: size }, (_, i) => `Dezena${i + 1}`), 'Soma', 'Impares', 'Originalidade', 'Popularidade relativa', 'Pontuacao', 'Premio esperado se sena'];
  const rows = games.map((g, i) => {
    const x = info(g.nums);
    return [i + 1, ...Array.from({ length: size }, (_, j) => g.nums[j] ?? ''), x.structure.sum, x.structure.odd, x.originality, num(x.popularity, 3), g.score ?? '', num(x.senaShare, 2)];
  });
  return `\uFEFF${[head, ...rows].map((r) => r.join(';')).join('\r\n')}\r\n`;
}
