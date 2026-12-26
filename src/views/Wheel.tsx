import { useEffect, useMemo, useRef, useState } from 'react';
import { ticketCost } from '../engine/generator';
import { choose } from '../engine/math';
import { logPopularity } from '../engine/popularity';
import { below, createRng, createSampler } from '../engine/rng';
import { useLab } from '../state';
import { Ball, Panel, RunBar, Select, Slider, Stats } from '../ui/controls';
import { brl0, int, pct, secs } from '../ui/format';
import { Volante } from '../ui/Volante';
import { useJob } from '../worker/useJob';

const TIER: Record<number, string> = { 3: 'terno', 4: 'quadra', 5: 'quina', 6: 'sena' };

export function WheelView(p: { onSent(): void }) {
  const { models, config, setGames } = useLab();
  const job = useJob('wheel');
  /** Grupo original de dezenas pouco jogadas: melhor de várias amostras espalhadas. */
  const unpopular = (v: number, seed: number): number[] => {
    const rank = Array.from({ length: 60 }, (_, i) => i + 1).sort((a, b) => models.popularity.beta[a] - models.popularity.beta[b]).slice(0, Math.max(30, v + 8));
    const sample = createSampler(createRng('pcg32', seed), rank);
    let best: number[] = [];
    let bv = Infinity;
    for (let i = 0; i < 40; i++) {
      const x: number[] = new Array<number>(v);
      sample(v, x);
      const s = x.slice().sort((a, b) => a - b);
      const val = logPopularity(s, models.popularity);
      if (val < bv) {
        bv = val;
        best = s;
      }
    }
    return best;
  };
  const [pool, setPool] = useState<number[]>(() => unpopular(10, 3));
  const [size, setSize] = useState(6);
  const [guarantee, setGuarantee] = useState(4);
  const [condition, setCondition] = useState(5);
  const [max, setMax] = useState(0);
  const [shown, setShown] = useState(40);
  const run = (): void => {
    setShown(40);
    job.run({ pool, size, guarantee, condition, maxTickets: max, seed: below(createRng('csprng', 0), 1e9), budgetMs: 2500 });
  };
  const first = useRef(true);
  useEffect(() => {
    if (first.current) run();
    first.current = false;
  });

  const r = job.result;
  const cost = ticketCost(size, config.price);
  const inPool = useMemo(() => new Set(pool), [pool]);
  const toggle = (n: number): void => setPool((v) => (v.includes(n) ? v.filter((x) => x !== n) : v.length < 20 ? [...v, n].sort((a, b) => a - b) : v));
  const problem = pool.length < size ? `Escolha ao menos ${size} dezenas.` : '';
  const poolOdds = (h: number): number => (choose(pool.length, h) * choose(60 - pool.length, 6 - h)) / choose(60, 6);

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Panel title={`Grupo de ${pool.length} dezenas`} note="Toque para incluir ou retirar. Limite de 20."
          aside={<div className="flex flex-wrap gap-2">
            <button type="button" className="btn h-10" onClick={() => setPool((v) => unpopular(Math.max(size, v.length || 10), below(createRng('csprng', 0), 1e9)))}>Pouco jogadas</button>
            <button type="button" className="btn h-10" onClick={() => setPool([])}>Limpar</button>
          </div>}>
          <Volante onPick={toggle} state={(n) => (inPool.has(n) ? 'picked' : undefined)} />
        </Panel>
        <Panel title="Garantia">
          <div className="space-y-4">
            <Slider label="Tamanho do grupo" value={Math.max(6, pool.length)} min={6} max={20} onChange={(v) => setPool((x) => (v < x.length ? x.slice(0, v) : [...x, ...unpopular(20, 9).concat(Array.from({ length: 60 }, (_, i) => i + 1)).filter((n) => !x.includes(n))].slice(0, v).sort((a, b) => a - b)))} />
            <Slider label="Dezenas por jogo" value={size} min={6} max={Math.min(12, Math.max(6, pool.length))} show={`${size} (${brl0(cost)} cada)`} onChange={setSize} />
            <div className="grid grid-cols-2 gap-3">
              <Select label="Garantir" value={guarantee} options={[4, 5, 6].map((v) => ({ value: v, label: TIER[v] }))} onChange={(v) => { setGuarantee(v); setCondition((c) => Math.max(c, v)); }} />
              <Select label="Se acertar no grupo" value={condition} options={[4, 5, 6].filter((v) => v >= guarantee).map((v) => ({ value: v, label: `${v} dezenas` }))} onChange={setCondition} />
            </div>
            <Slider label="Limite de jogos" value={max} min={0} max={200} step={5} show={max ? String(max) : 'sem limite'} hint={max ? 'Se o limite for curto, a cobertura fica parcial e é informada.' : undefined} onChange={setMax} />
            {problem && <p className="text-[15px] text-bad">{problem}</p>}
            <RunBar running={job.running} progress={job.progress} error={job.error} label="Montar fechamento" disabled={!!problem} onRun={run} onCancel={job.cancel} />
          </div>
        </Panel>
      </div>

      {r && (
        <div className={`space-y-5 ${job.running ? 'opacity-60' : ''}`}>
          <Panel>
            <Stats items={[
              { label: 'Jogos necessários', value: int(r.tickets.length), note: `${brl0(r.tickets.length * ticketCost(r.tickets[0].length, config.price))} no total` },
              { label: 'Cobertura verificada', value: pct(r.coverage, r.coverage === 1 ? 0 : 1), note: `${int(r.scenarios)} cenários conferidos um a um` },
              { label: 'Economia', value: pct(1 - r.tickets.length / r.fullWheel, 0), note: `o desdobramento total tem ${int(r.fullWheel)} jogos` },
              { label: 'Limite teórico inferior', value: int(r.lowerBound), note: r.tickets.length === r.lowerBound ? 'atingido: não existe menor' : r.improvedFrom > r.tickets.length ? `busca local cortou de ${r.improvedFrom} para ${r.tickets.length}` : `calculado em ${secs(r.ms)}` },
            ]} />
          </Panel>
          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="O que cada cenário rende" note="Melhor jogo do fechamento conforme quantas das 6 sorteadas caem no seu grupo.">
              <div className="scroll">
                <table className="data">
                  <thead><tr><th>No grupo</th><th>Pior caso</th><th className="num">Quadra ou mais</th><th className="num">Quina ou mais</th><th className="num">Sena</th></tr></thead>
                  <tbody>{r.guarantees.map((g) => (
                    <tr key={g.inPool}><td>{g.inPool} dezenas</td><td>{g.worst >= 3 ? TIER[g.worst] : `${g.worst} acertos`}</td>{g.atLeast.map((a, i) => <td key={i} className="num">{pct(a, a === 1 || a === 0 ? 0 : 1)}</td>)}</tr>
                  ))}</tbody>
                </table>
              </div>
              <p className="mt-3 text-sm text-mute">Chance de {condition} ou mais sorteadas caírem num grupo de {pool.length}: {pct([4, 5, 6].filter((h) => h >= condition).reduce((s, h) => s + poolOdds(h), 0), 3)}.</p>
            </Panel>
            <Panel title="Jogos do fechamento" aside={<button type="button" className="btn-main h-11" onClick={() => { setGames(r.tickets.map((nums) => ({ nums })), 'fechamento'); p.onSent(); }}>Usar estes jogos</button>}>
              <ol className="grid max-h-96 gap-2 overflow-y-auto">
                {r.tickets.slice(0, shown).map((t) => <li key={t.join()} className="flex flex-wrap gap-1.5">{t.map((n) => <Ball key={n} n={n} small />)}</li>)}
              </ol>
              {r.tickets.length > shown && <button type="button" className="btn mt-3" onClick={() => setShown((s) => s + 100)}>Mostrar mais ({r.tickets.length - shown} restantes)</button>}
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
