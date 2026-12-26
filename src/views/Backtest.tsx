import { useEffect, useRef, useState } from 'react';
import type { BacktestInput } from '../engine/backtest';
import { VIRADA_TIER_PRIZES } from '../engine/defaults';
import { useLab } from '../state';
import { Columns, LineChart } from '../ui/charts';
import { Ball, Panel, RunBar, Segmented, Slider, Stats, TableView } from '../ui/controls';
import { brl0, brlShort, dec2, int, pct, secs, short } from '../ui/format';
import { useJob } from '../worker/useJob';

const SIMS = [10_000, 50_000, 100_000, 250_000, 500_000, 1_000_000];

export function BacktestView() {
  const { games, draws, config: c, set, models, origin, generator, runGenerator, info } = useLab();
  const job = useJob('backtest');
  const [source, setSource] = useState<BacktestInput['source']>('historico');
  const [sims, setSims] = useState(2);
  const test = c.holdout > 0 && draws.length > c.holdout + 100 ? draws.slice(-c.holdout) : draws;
  const share = games.length ? games.reduce((s, g) => s + info(g.nums).senaShare, 0) / games.length : c.jackpot;
  const run = (): void => job.run({
    tickets: games.map((g) => g.nums), source, draws: source === 'historico' ? test : [], simulations: SIMS[sims],
    assumedPrizes: [share, ...VIRADA_TIER_PRIZES], price: c.price, rng: c.rng, seed: c.seed,
  });
  const first = useRef(true);
  useEffect(() => {
    if (first.current && games.length) {
      first.current = false;
      run();
    }
  });
  const r = job.result;
  const stale = origin === 'gerador' && generator.result !== null && c.holdout > 0 && generator.result.modelDraws !== models.draws;

  const hist = (() => {
    if (!r) return null;
    const lo = Math.min(...r.baseline, r.ownScore);
    const hi = Math.max(...r.baseline, r.ownScore);
    const step = Math.max(1, Math.ceil((hi - lo + 1) / 22));
    const bins = Array.from({ length: Math.floor((hi - lo) / step) + 1 }, (_, i) => ({ from: lo + i * step, n: 0 }));
    for (const b of r.baseline) bins[Math.floor((b - lo) / step)].n++;
    return { bins, step, own: Math.floor((r.ownScore - lo) / step) };
  })();

  return (
    <div className="space-y-5">
      <Panel title="Testar a carteira" note={games.length ? `${games.length} jogos de ${games[0].nums.length} dezenas.` : 'Gere ou adicione jogos antes de testar.'}>
        <div className="grid items-end gap-5 md:grid-cols-2">
          <div>
            <p className="mb-1 text-[15px]">Contra</p>
            <Segmented<BacktestInput['source']> label="Fonte dos sorteios" value={source} onChange={setSource} options={[{ value: 'historico', label: 'Histórico carregado' }, { value: 'simulado', label: 'Sorteios simulados' }]} />
          </div>
          {source === 'simulado'
            ? <Slider label="Sorteios simulados" value={sims} min={0} max={SIMS.length - 1} show={int(SIMS[sims])} onChange={setSims} />
            : <Slider label="Reservar os últimos concursos para teste" value={c.holdout} min={0} max={1000} step={50} show={c.holdout ? int(c.holdout) : 'nenhum'} hint={c.holdout ? `Os modelos param no concurso ${models.lastId}; o teste usa só os ${int(test.length)} seguintes.` : 'Sem reserva, os modelos já viram os sorteios do teste.'} onChange={(v) => set({ holdout: v })} />}
        </div>
        {stale && (
          <p className="mt-4 flex flex-wrap items-center gap-3 text-[15px]">Os jogos atuais foram gerados com outra reserva e já viram parte do teste.
            <button type="button" className="btn" onClick={() => runGenerator()} disabled={generator.running}>{generator.running ? 'Gerando' : 'Gerar de novo com a reserva'}</button>
          </p>
        )}
        <div className="mt-5"><RunBar running={job.running} progress={job.progress} error={job.error} label="Rodar backtest" disabled={!games.length} onRun={run} onCancel={job.cancel} /></div>
      </Panel>

      {r && hist && (
        <div className={`space-y-5 ${job.running ? 'opacity-60' : ''}`}>
          <Panel>
            <Stats items={[
              { label: 'Sorteios testados', value: int(r.draws), note: `em ${secs(r.ms)}` },
              { label: 'Sorteios com prêmio', value: int(r.anyPrize), note: `${pct(r.anyPrize / r.draws, 2)} deles` },
              { label: 'Recebido', value: brlShort(r.won), note: `de ${brlShort(r.cost)} apostados` },
              { label: 'Contra carteiras aleatórias', value: `percentil ${int(r.percentile)}`, note: 'em ternos ou mais' },
            ]} />
          </Panel>
          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="Acertos por jogo" note={`Média de ${dec2(r.meanHits)} acertos por jogo; o acaso dá ${dec2((r.size * 6) / 60)}.`}>
              <div className="scroll">
                <table className="data">
                  <thead><tr><th>Acertos</th><th className="num">Observado</th><th className="num">Esperado</th><th className="num">Razão</th></tr></thead>
                  <tbody>{r.hits.map((h) => (
                    <tr key={h.h}><td>{h.h}{h.h === 4 ? ' (quadra)' : h.h === 5 ? ' (quina)' : h.h === 6 ? ' (sena)' : ''}</td><td className="num">{int(h.observed)}</td><td className="num">{h.expected < 100 ? dec2(h.expected) : int(h.expected)}</td><td className="num">{h.expected >= 1 ? dec2(h.observed / h.expected) : 'poucos casos'}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            </Panel>
            <Panel title="Comparação com 300 carteiras aleatórias" note="Quantos ternos ou mais cada carteira faria nos mesmos sorteios.">
              <Columns label="Distribuição das carteiras aleatórias" name="Carteiras" xTitle="ternos ou mais" fy={int} data={hist.bins.map((b) => ({ x: int(b.from), value: b.n, tip: [{ value: int(b.n), label: 'carteiras' }] }))}
                marker={{ index: hist.own, label: `a sua: ${int(r.ownScore)}` }} tipTitle={(x) => `${x.x}${hist.step > 1 ? ` a ${int(Number(String(x.x).replace(/\./g, '')) + hist.step - 1)}` : ''} ternos ou mais`} />
              <TableView head={['Ternos ou mais', 'Carteiras']} rows={hist.bins.map((b) => [int(b.from), b.n])} />
            </Panel>
          </div>
          <Panel title="Saldo acumulado" note={r.source === 'historico' ? 'Prêmios reais de cada concurso, com a aposta ao preço da época (aproximado antes de 2009).' : `Quadra a ${brl0(VIRADA_TIER_PRIZES[1])} e quina a ${brl0(VIRADA_TIER_PRIZES[0])}, valores da Virada de 2025; sena com a divisão esperada.`}>
            <LineChart label="Saldo acumulado" x={r.curve.map((p) => p.i)} series={[{ name: 'Saldo', color: 'var(--color-s1)', y: r.curve.map((p) => p.balance) }]} xTitle="sorteios" fx={short} fy={brlShort} tipTitle={(i) => (r.source === 'historico' ? `Concurso ${r.curve[i].label}` : `Sorteio ${int(r.curve[i].i)}`)} />
          </Panel>
          <Panel title="Melhores resultados">
            <ul className="divide-y divide-line/60">
              {r.best.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3 text-sm">
                  <span className="w-32"><strong className="block text-[15px]">{b.hits} acertos</strong><span className="text-mute">{r.source === 'historico' ? `${b.id}, ${b.date}` : `sorteio ${int(b.id)}`}</span></span>
                  <span className="flex flex-wrap gap-1" aria-label="Jogo, com acertos em destaque">{b.ticket.map((n) => <Ball key={n} n={n} small hit={b.nums.includes(n)} dim={!b.nums.includes(n)} />)}</span>
                  <span className="ml-auto tabular-nums">{b.prize ? brl0(b.prize) : 'sem prêmio'}</span>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      )}
    </div>
  );
}
