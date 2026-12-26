import { useDeferredValue, useMemo, useState } from 'react';
import { PRESETS } from '../engine/defaults';
import { affordable, numberScores, ticketCost } from '../engine/generator';
import { choose, pHits, sumMean, sumSd } from '../engine/math';
import { createRng, createSampler, type RngKind } from '../engine/rng';
import { analyze, compileFilter } from '../engine/structure';
import type { FilterConfig, LabConfig, MethodKey } from '../engine/types';
import { useLab } from '../state';
import { NumberField, Panel, RangeField, RunBar, Segmented, Slider, Stats, Toggle } from '../ui/controls';
import { brl0, brlShort, dec, int, oneIn, pct, secs, times } from '../ui/format';
import { Games } from '../ui/Games';
import { Volante } from '../ui/Volante';

const METHODS: { key: MethodKey; name: string; hint: string }[] = [
  { key: 'antibias', name: 'Anti-divisão', hint: 'Prefere combinações pouco jogadas por outras pessoas' },
  { key: 'cover', name: 'Cobertura combinatória', hint: 'Evita repetir pares e dezenas entre os jogos' },
  { key: 'mc', name: 'Monte Carlo', hint: 'Reduz acertos que caem em dois jogos ao mesmo tempo' },
  { key: 'structure', name: 'Distribuição e entropia', hint: 'Soma, paridade, primos e espalhamento típicos' },
  { key: 'cluster', name: 'Clusters', hint: 'Aproxima dos perfis mais comuns do histórico' },
  { key: 'markov', name: 'Markov e co-ocorrência', hint: 'Transição a partir do último concurso e pares recorrentes' },
  { key: 'bayes', name: 'Bayes com decaimento', hint: 'Quentes ou atrasadas, conforme a temperatura' },
];

type Layer = 'score' | 'use' | 'freq' | 'gap' | 'bayes' | 'markov' | 'pop';

export function GeneratorView() {
  const lab = useLab();
  const { config: c, set, models, games, generator } = lab;
  const [layer, setLayer] = useState<Layer>('score');
  const n = Math.max(0, affordable(c));
  const cost = ticketCost(c.size, c.price);

  const heat = useMemo((): { values: ArrayLike<number>; format(v: number): string; legend: string } => {
    switch (layer) {
      case 'use': {
        const u = new Float64Array(61);
        for (const g of games) for (const x of g.nums) u[x]++;
        return { values: u, format: int, legend: 'Em quantos dos seus jogos cada dezena aparece' };
      }
      case 'freq': return { values: models.freq, format: int, legend: `Vezes sorteada em ${int(models.draws)} concursos` };
      case 'gap': return { values: models.gap, format: int, legend: 'Concursos desde a última aparição' };
      case 'bayes': return { values: models.posterior, format: (v) => pct(v), legend: `Probabilidade a posteriori, meia-vida de ${c.halfLife} concursos` };
      case 'markov': return { values: models.next, format: (v) => pct(v), legend: `Transição de Markov a partir do concurso ${models.lastId}` };
      case 'pop': return { values: models.popularity.beta.map((b) => Math.exp(b)), format: times, legend: 'Quanto cada dezena é jogada, comparada à média' };
      default: return { values: numberScores(models, c), format: (v) => int(v * 100), legend: 'Pontuação por dezena com os pesos atuais (anti-divisão, Markov e Bayes)' };
    }
  }, [layer, games, models, c]);

  const cycle = (x: number): void => {
    if (c.fixed.includes(x)) set({ fixed: c.fixed.filter((v) => v !== x), excluded: [...c.excluded, x] });
    else if (c.excluded.includes(x)) set({ excluded: c.excluded.filter((v) => v !== x) });
    else if (c.fixed.length < c.size - 1) set({ fixed: [...c.fixed, x].sort((a, b) => a - b) });
    else set({ excluded: [...c.excluded, x] });
  };

  const entries = games.reduce((s, g) => s + choose(g.nums.length, 6), 0);
  const quadra = games.reduce((s, g) => s + pHits(4, g.nums.length) + pHits(5, g.nums.length) + pHits(6, g.nums.length), 0);
  const infos = games.map((g) => lab.info(g.nums));
  const avg = (f: (i: (typeof infos)[number]) => number): number => (infos.length ? infos.reduce((s, i) => s + f(i), 0) / infos.length : 0);
  const r = generator.result;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-5">
        <Panel>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-3 text-[15px]">
              Mapa de calor
              <select id="layer" className="h-10 rounded-lg border border-line bg-ground px-3 text-base" value={layer} onChange={(e) => setLayer(e.target.value as Layer)}>
                <option value="score">Pontuação composta</option>
                <option value="use">Uso nos meus jogos</option>
                <option value="freq">Frequência histórica</option>
                <option value="gap">Atraso</option>
                <option value="bayes">Bayes</option>
                <option value="markov">Markov</option>
                <option value="pop">Popularidade</option>
              </select>
            </label>
            {(c.fixed.length > 0 || c.excluded.length > 0) && <button type="button" className="btn h-10" onClick={() => set({ fixed: [], excluded: [] })}>Limpar marcações</button>}
          </div>
          <Volante {...heat} onPick={cycle} state={(x) => (c.fixed.includes(x) ? 'fixed' : c.excluded.includes(x) ? 'excluded' : undefined)}
            note={<p className="mt-2 text-sm text-mute">Toque uma vez para fixar a dezena em todos os jogos, duas para excluir, três para liberar.</p>} />
          <div className="mt-5">
            <RunBar running={generator.running} progress={generator.progress} error={generator.error} label={`Gerar ${n} ${n === 1 ? 'jogo' : 'jogos'} por ${brl0(n * cost)}`} disabled={n < 1}
              onRun={() => {
                const next = { ...c, seed: c.seed + 1 };
                set({ seed: next.seed });
                lab.runGenerator(next);
              }} onCancel={generator.cancel} />
          </div>
        </Panel>

        {games.length > 0 && (
          <Panel>
            <Stats items={[
              { label: 'Custo da carteira', value: brl0(entries * c.price), note: `${games.length} jogos, ${int(entries)} combinações` },
              { label: 'Chance de sena', value: oneIn(entries / 50_063_860), note: `quadra ou mais: ${oneIn(Math.min(1, quadra))}` },
              { label: 'Originalidade média', value: int(avg((i) => i.originality)), note: 'de 0 a 100' },
              { label: 'Prêmio médio se der sena', value: brlShort(avg((i) => i.senaShare)), note: 'já descontada a divisão esperada' },
            ]} />
          </Panel>
        )}
        <Games />
        {r && lab.origin === 'gerador' && (
          <p className="px-1 text-sm text-mute">
            {int(r.candidates)} candidatas avaliadas em {secs(r.ms)}; {r.pairsCovered} de {r.pairsPossible} pares distintos cobertos; no máximo {r.maxOverlap} {r.maxOverlap === 1 ? 'dezena' : 'dezenas'} em comum entre dois jogos.
            Chance de terno ou mais em algum jogo: {pct(r.ternoCoverage)}, com teto teórico de {pct(r.ternoCeiling)}. Modelos treinados em {int(r.modelDraws)} concursos.
            {r.warnings.map((w) => <span key={w} className="block text-ink">{w}</span>)}
          </p>
        )}
      </div>

      <div className="min-w-0 space-y-5">
        <Panel title="Carteira">
          <div className="space-y-4">
            <Slider label="Quantidade de jogos" value={c.games} min={1} max={200} onChange={(v) => set({ games: v })} />
            <Slider label="Dezenas por jogo" value={c.size} min={6} max={15} show={`${c.size} (${brl0(cost)} cada)`} onChange={(v) => set({ size: v, fixed: c.fixed.slice(0, v - 1), budget: Math.max(c.budget, ticketCost(v, c.price)) })} />
            <NumberField label="Orçamento máximo" prefix="R$" value={c.budget} min={0} step={6} onChange={(v) => set({ budget: v })} />
            <p className="text-sm text-mute">{n < c.games ? `O orçamento cobre ${n} de ${c.games} jogos.` : `Sobram ${brl0(c.budget - n * cost)}.`}
              {n < c.games && <button type="button" className="ml-2 min-h-9 text-ink underline underline-offset-4" onClick={() => set({ budget: c.games * cost })}>Ajustar para {brl0(c.games * cost)}</button>}
            </p>
          </div>
        </Panel>

        <Panel title="Métodos e pesos">
          <div className="mb-4 flex flex-wrap gap-2">
            {PRESETS.map((x) => (
              <button key={x.name} type="button" title={x.hint} className="min-h-10 rounded-full border border-line px-3.5 text-sm hover:bg-raise"
                onClick={() => set({
                  methods: Object.fromEntries(Object.entries(x.weights).map(([k, w]) => [k, { on: w > 0, weight: w }])) as LabConfig['methods'],
                  ...(x.temperature !== undefined ? { temperature: x.temperature } : {}),
                })}>{x.name}</button>
            ))}
          </div>
          <ul className="space-y-3">
            {METHODS.map((m) => {
              const s = c.methods[m.key];
              const put = (patch: Partial<typeof s>): void => set({ methods: { ...c.methods, [m.key]: { ...s, ...patch } } });
              return (
                <li key={m.key}>
                  <div className="flex items-center justify-between gap-3">
                    <Toggle label={m.name} on={s.on} onChange={(on) => put({ on, weight: on && !s.weight ? 50 : s.weight })} />
                    <span className="text-[15px] font-medium tabular-nums">{s.on ? s.weight : 'desligado'}</span>
                  </div>
                  <Slider hideLabel label={`Peso de ${m.name}`} value={s.on ? s.weight : 0} min={0} max={100} step={5} disabled={!s.on} hint={m.hint} onChange={(v) => put({ weight: v })} />
                  {m.key === 'markov' && s.on && <div className="mt-2 pl-4"><Slider label="Transição ou pares" value={c.cooccurrence} min={0} max={1} step={0.1} show={`${int((1 - c.cooccurrence) * 100)} / ${int(c.cooccurrence * 100)}`} onChange={(v) => set({ cooccurrence: v })} /></div>}
                  {m.key === 'bayes' && s.on && (
                    <div className="mt-2 space-y-2 pl-4">
                      <Slider label="Temperatura" value={c.temperature} min={-1} max={1} step={0.1} show={c.temperature > 0 ? `quentes ${dec(c.temperature)}` : c.temperature < 0 ? `atrasadas ${dec(-c.temperature)}` : 'neutra'} onChange={(v) => set({ temperature: v })} />
                      <Slider label="Meia-vida" value={c.halfLife} min={10} max={1000} step={10} show={`${c.halfLife} concursos`} onChange={(v) => set({ halfLife: v })} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </Panel>

      </div>

      <div className="grid items-start gap-5 lg:col-span-2 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Filters />
        <Panel title="Cenário e semente">
          <div className="space-y-4">
            <NumberField label="Prêmio da sena" prefix="R$" value={c.jackpot} step={10_000_000} onChange={(v) => set({ jackpot: v })} />
            <Slider label="Apostas no concurso" value={Math.round(c.marketBets / 1e6)} min={5} max={1000} step={5} show={`${int(c.marketBets / 1e6)} milhões`} hint="Padrão: volume da Virada de 2025, R$ 3,05 bi a R$ 6 por aposta" onChange={(v) => set({ marketBets: v * 1e6 })} />
            <Segmented<RngKind> label="Gerador aleatório" value={c.rng} onChange={(rng) => set({ rng })} options={[{ value: 'pcg32', label: 'PCG32' }, { value: 'mulberry32', label: 'Mulberry32' }, { value: 'csprng', label: 'CSPRNG' }]} />
            <NumberField label="Semente" value={c.seed} max={2 ** 31} onChange={(v) => set({ seed: Math.floor(v) })} />
            <p className="text-sm text-mute">{c.rng === 'csprng' ? 'O CSPRNG usa entropia do sistema e ignora a semente.' : 'A mesma semente com os mesmos ajustes repete o resultado. Cada clique em gerar avança a semente.'}</p>
          </div>
        </Panel>
      </div>
    </div>
  );
}

function Filters() {
  const { config: c, set } = useLab();
  const f = c.filters;
  const put = (patch: Partial<FilterConfig>): void => set({ filters: { ...f, ...patch } });
  const probe = useMemo(() => {
    const s = createSampler(createRng('pcg32', 5), Array.from({ length: 60 }, (_, i) => i + 1));
    const nums: number[] = new Array<number>(c.size);
    return Array.from({ length: 12_000 }, () => {
      s(c.size, nums);
      return analyze(nums.slice().sort((a, b) => a - b));
    });
  }, [c.size]);
  const deferred = useDeferredValue(f);
  const rate = useMemo(() => probe.filter(compileFilter(deferred, c.size)).length / probe.length, [probe, deferred, c.size]);
  const range = [-1, 1].map((d) => Math.round(sumMean(c.size) + d * f.sumSigma * sumSd(c.size)));
  return (
    <Panel title="Filtros rígidos" aside={<Toggle label="Usar filtros" hideLabel on={f.on} onChange={(on) => put({ on })} />}>
      {f.on ? (
        <div className="grid gap-x-10 gap-y-4 md:grid-cols-2">
          <p className="text-[15px] md:col-span-2">Aceitam <strong>{pct(rate, 0)}</strong> das combinações possíveis.</p>
          <Slider label="Faixa da soma" value={f.sumSigma} min={0.25} max={3.5} step={0.25} show={`${range[0]} a ${range[1]}`} hint={`Até ${dec(f.sumSigma)} desvios-padrão da média ${dec(sumMean(c.size))}`} onChange={(v) => put({ sumSigma: v })} />
          <RangeField label="Ímpares" value={f.odd} max={6} onChange={(odd) => put({ odd })} />
          <RangeField label="Baixas (1 a 30)" value={f.low} max={6} onChange={(low) => put({ low })} />
          <RangeField label="Primos" value={f.primes} max={6} onChange={(primes) => put({ primes })} />
          <Slider label="Maior sequência seguida" value={f.maxRun} min={1} max={6} onChange={(v) => put({ maxRun: v })} />
          <Slider label="Máximo por linha" value={f.maxPerRow} min={1} max={6} onChange={(v) => put({ maxPerRow: v })} />
          <Slider label="Máximo por coluna" value={f.maxPerCol} min={1} max={6} onChange={(v) => put({ maxPerCol: v })} />
          <Slider label="Quadrantes ocupados" value={f.minQuadrants} min={1} max={4} show={`pelo menos ${f.minQuadrants}`} onChange={(v) => put({ minQuadrants: v })} />
          <Slider label="Entropia espacial mínima" value={f.minEntropy} min={0} max={0.95} step={0.05} show={pct(f.minEntropy, 0)} onChange={(v) => put({ minEntropy: v })} />
          {c.size > 6 && <p className="text-sm text-mute">Os limites valem para 6 dezenas e são escalados para {c.size}.</p>}
        </div>
      ) : <p className="text-[15px] text-mute">Desligados: qualquer combinação pode entrar.</p>}
    </Panel>
  );
}
