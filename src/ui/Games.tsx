import { useState, type FormEvent } from 'react';
import type { MethodKey } from '../engine/types';
import { useLab, type Game } from '../state';
import { Ball, Panel } from './controls';
import { gamesAsCsv, gamesAsText, useSaver } from './exporting';
import { brl, brlShort, int, pct, times } from './format';

const PART: Partial<Record<MethodKey, string>> = {
  antibias: 'Anti-divisão', structure: 'Distribuição', cluster: 'Clusters', markov: 'Markov', bayes: 'Bayes',
};

type Sort = 'score' | 'orig' | 'num';

export function Games() {
  const { games, setGames, origin, info } = useLab();
  const save = useSaver();
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [entry, setEntry] = useState('');
  const [undo, setUndo] = useState<{ games: Game[]; origin: string } | null>(null);
  const [sort, setSort] = useState<Sort>('score');
  const [limit, setLimit] = useState(30);

  const say = (t: string): void => {
    setMsg(t);
    setTimeout(() => setMsg((m) => (m === t ? '' : m)), 5000);
  };
  const file = async (name: string, data: string): Promise<void> => {
    try {
      await save!(name, data);
      say(`${name} enviado para download.`);
    } catch {
      say('O download não foi concluído.');
    }
  };
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(gamesAsText(games));
      say(`${games.length} jogos copiados.`);
    } catch {
      say('O navegador bloqueou a cópia. Use a exportação em TXT.');
    }
  };
  const change = (next: Game[]): void => {
    setUndo({ games, origin });
    setGames(next, origin || 'manual');
  };
  const add = (e: FormEvent): void => {
    e.preventDefault();
    const nums = [...new Set(entry.split(/[^\d]+/).filter(Boolean).map(Number))].sort((a, b) => a - b);
    if (nums.length < 6 || nums.length > 15 || nums.some((n) => n < 1 || n > 60)) return say('Digite de 6 a 15 dezenas diferentes entre 1 e 60.');
    if (games.length && games[0].nums.length !== nums.length) return say(`Esta carteira usa ${games[0].nums.length} dezenas por jogo.`);
    if (games.some((g) => g.nums.join() === nums.join())) return say('Esse jogo já está na lista.');
    change([...games, { nums }]);
    setEntry('');
    say('Jogo adicionado ao fim da lista.');
  };

  const rows = games.map((g) => ({ g, i: info(g.nums) }));
  if (sort === 'orig') rows.sort((a, b) => b.i.originality - a.i.originality);
  if (sort === 'num') rows.sort((a, b) => a.g.nums.map((n) => 10 + n).join().localeCompare(b.g.nums.map((n) => 10 + n).join()));
  const small = (games[0]?.nums.length ?? 6) > 6;

  return (
    <Panel title="Meus jogos" aside={games.length > 0 && (
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" onClick={copy}>Copiar</button>
        {save && <button type="button" className="btn" onClick={() => file('jogos-virada.csv', gamesAsCsv(games, info))}>CSV</button>}
        {save && <button type="button" className="btn" onClick={() => file('jogos-virada.txt', `${gamesAsText(games)}\n`)}>TXT</button>}
      </div>
    )}>
      <div aria-live="polite" className="text-[15px]">{msg && <p className="mb-3 rounded-lg bg-raise px-3 py-2">{msg}</p>}</div>
      {games.length === 0 ? <p className="text-mute">Nenhum jogo ainda. Gere uma carteira ou digite um jogo abaixo.</p> : (
        <>
          <label className="mb-1 flex items-center gap-2 text-sm text-mute">Ordenar por
            <select id="sort" className="h-9 rounded-lg border border-line bg-ground px-2 text-base text-ink" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="score">ordem do gerador</option>
              <option value="orig">originalidade</option>
              <option value="num">dezenas</option>
            </select>
          </label>
          <ol className="divide-y divide-line/60">
            {rows.slice(0, limit).map(({ g, i }) => {
              const key = g.nums.join();
              const isOpen = open === key;
              return (
                <li key={key} className="py-3">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                    <div className="flex flex-wrap gap-1.5">{g.nums.map((n) => <Ball key={n} n={n} small={small} />)}</div>
                    <div className="flex flex-1 flex-wrap items-center justify-between gap-x-2 gap-y-1">
                      <span className="flex items-center gap-2 text-sm">
                        <span className="text-mute">Originalidade</span>
                        <span className="h-2 w-9 overflow-hidden sm:w-16 rounded-full bg-[#4a3a10]"><span className="block h-full rounded-full bg-gold" style={{ width: `${i.originality}%` }} /></span>
                        <strong className="w-7 text-right tabular-nums">{i.originality}</strong>
                      </span>
                      <span className="flex items-center gap-1">
                        <button type="button" className="min-h-10 rounded-lg px-1.5 text-sm underline underline-offset-4 hover:bg-raise" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : key)}>{isOpen ? 'Fechar' : 'Detalhes'}</button>
                        <button type="button" className="min-h-10 rounded-lg px-1.5 text-sm text-mute hover:bg-raise hover:text-ink" aria-label={`Remover jogo ${key}`} onClick={() => change(games.filter((x) => x !== g))}>Remover</button>
                      </span>
                    </div>
                  </div>
                  {isOpen && (
                    <div className="mt-3 grid gap-x-8 gap-y-4 rounded-xl bg-ground p-4 text-sm sm:grid-cols-2">
                      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
                        {[
                          ['Se acertar a sena, recebe', brlShort(i.senaShare)],
                          ['Jogada em relação à média', times(i.popularity)],
                          ['Retorno esperado da aposta', brl(i.perBet)],
                          ['Soma', int(i.structure.sum)],
                          ['Ímpares e pares', `${i.structure.odd} e ${g.nums.length - i.structure.odd}`],
                          ['Baixas e altas', `${i.structure.low} e ${g.nums.length - i.structure.low}`],
                          ['Primos', int(i.structure.primes)],
                          ['Entropia espacial', pct(i.structure.entropy, 0)],
                        ].map(([k, v]) => <div key={k} className="contents"><dt className="text-mute">{k}</dt><dd className="text-right font-medium tabular-nums">{v}</dd></div>)}
                      </dl>
                      <div>
                        {g.parts && Object.keys(g.parts).length > 0 ? (
                          <>
                            <p className="mb-2 text-mute">Percentil em cada método. Composto: <strong className="text-ink">{g.score}</strong></p>
                            <ul className="space-y-1.5">
                              {(Object.entries(g.parts) as [MethodKey, number][]).map(([k, v]) => (
                                <li key={k} className="grid grid-cols-[6.5rem_minmax(0,1fr)_2rem] items-center gap-2">
                                  <span>{PART[k]}</span>
                                  <span className="h-2 overflow-hidden rounded-r bg-raise"><span className="block h-full rounded-r bg-s1" style={{ width: `${v}%` }} /></span>
                                  <span className="text-right tabular-nums">{v}</span>
                                </li>
                              ))}
                            </ul>
                          </>
                        ) : <p className="text-mute">{origin === 'gerador' && !g.parts ? 'Jogo adicionado manualmente, sem pontuação do gerador.' : 'Jogo sem pontuação por método.'}</p>}
                        {i.penalties.length > 0 && <p className="mt-3">Padrão visado por apostadores: {i.penalties.join('; ').toLowerCase()}.</p>}
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
          {rows.length > limit && <button type="button" className="btn mt-3" onClick={() => setLimit((l) => l + 50)}>Mostrar mais ({rows.length - limit} restantes)</button>}
        </>
      )}
      <form onSubmit={add} className="mt-4 flex flex-wrap gap-2">
        <input id="manual" className="field min-w-0 flex-1 basis-56" placeholder="Digite um jogo: 04 11 27 38 45 59" aria-label="Adicionar jogo manualmente" value={entry} onChange={(e) => setEntry(e.target.value)} />
        <button type="submit" className="btn">Adicionar</button>
        {undo && <button type="button" className="btn" onClick={() => { setGames(undo.games, undo.origin); setUndo(null); }}>Desfazer</button>}
      </form>
    </Panel>
  );
}
