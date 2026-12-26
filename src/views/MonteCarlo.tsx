import { useEffect, useMemo, useRef, useState } from 'react';
import { exactSumDistribution } from '../engine/math';
import type { RngKind } from '../engine/rng';
import { useLab } from '../state';
import { Columns, LineChart } from '../ui/charts';
import { NumberField, Panel, RunBar, Segmented, Slider, Stats, TableView } from '../ui/controls';
import { ball, int, oneIn, pValue, pct, pctSig, secs, short } from '../ui/format';
import { useJob } from '../worker/useJob';

const SIZES = [10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000, 2_500_000, 5_000_000];
const NAMES = ['Terno', 'Quadra', 'Quina', 'Sena'];
const BIN = 10;

export function MonteCarloView() {
  const { games, config } = useLab();
  const job = useJob('montecarlo');
  const [size, setSize] = useState(5);
  const [rng, setRng] = useState<RngKind>('pcg32');
  const [seed, setSeed] = useState(config.seed);
  const [tier, setTier] = useState(0);
  const run = (): void => job.run({ draws: SIZES[size], rng, seed, tickets: games.map((g) => g.nums) });
  const first = useRef(true);
  useEffect(() => {
    if (first.current) run();
    first.current = false;
  });

  const r = job.result;
  const cp = useMemo(() => r?.checkpoints.filter((c) => c.n >= 1000) ?? [], [r]);
  const bins = useMemo(() => {
    if (!r) return null;
    const exact = exactSumDistribution();
    const out: { from: number; obs: number; exp: number }[] = [];
    for (let s = 20; s < 350; s += BIN) {
      let obs = 0;
      let exp = 0;
      for (let k = s; k < s + BIN && k <= 345; k++) {
        obs += r.sums[k];
        exp += exact[k] * r.draws;
      }
      out.push({ from: s, obs, exp });
    }
    return out;
  }, [r]);
  const theory = r?.tiers[tier]?.theory ?? 0;
  const spread = Math.max(theory * 0.02, ...cp.map((c) => Math.abs(c.rate[tier] - theory) + 1.96 * c.se[tier])) * 1.05;

  return (
    <div className="space-y-5">
      <Panel title="Simulação em larga escala" note={games.length ? `Avalia os ${games.length} jogos da sua carteira em cada sorteio simulado.` : 'Sem jogos na carteira: simula só os sorteios.'}>
        <div className="grid items-end gap-5 md:grid-cols-3">
          <Slider label="Sorteios simulados" value={size} min={0} max={SIZES.length - 1} show={int(SIZES[size])} onChange={setSize} />
          <div>
            <p className="mb-1 text-[15px]">Gerador aleatório</p>
            <Segmented<RngKind> label="Gerador aleatório" value={rng} onChange={setRng} options={[{ value: 'pcg32', label: 'PCG32' }, { value: 'mulberry32', label: 'Mulberry32' }, { value: 'csprng', label: 'CSPRNG' }]} />
          </div>
          <NumberField label="Semente" value={seed} max={2 ** 31} onChange={(v) => setSeed(Math.floor(v))} />
        </div>
        <div className="mt-5"><RunBar running={job.running} progress={job.progress} error={job.error} label="Simular" onRun={run} onCancel={job.cancel} /></div>
      </Panel>

      {r && (
        <div className={`space-y-5 ${job.running ? 'opacity-60' : ''}`}>
          <Panel>
            <Stats items={[
              { label: 'Sorteios', value: int(r.draws), note: `em ${secs(r.ms)}` },
              { label: 'Uniformidade das dezenas', value: pValue(r.chi.p), note: `χ² = ${r.chi.stat.toFixed(1).replace('.', ',')} com 59 graus` },
              { label: 'Soma contra a exata', value: pValue(r.sumChiP), note: 'aderência à distribuição exata' },
              { label: 'Quadra ou mais na carteira', value: r.anyAtLeast.length ? pctSig(r.anyAtLeast[1].p) : 'sem jogos', note: r.anyAtLeast.length ? `IC 95%: ${pctSig(r.anyAtLeast[1].ci[0])} a ${pctSig(r.anyAtLeast[1].ci[1])}` : undefined },
            ]} />
          </Panel>

          {r.tiers.length > 0 && (
            <Panel title="Convergência da taxa de acertos" note="Taxa por jogo e por sorteio, com intervalo de confiança de 95% que considera a dependência entre jogos da mesma carteira."
              aside={<Segmented<number> label="Faixa" value={tier} onChange={setTier} options={NAMES.map((label, value) => ({ value, label }))} />}>
              <LineChart label={`Convergência da taxa de ${NAMES[tier]}`} logX x={cp.map((c) => c.n)} series={[{ name: 'Simulado', color: 'var(--color-s1)', y: cp.map((c) => c.rate[tier]) }]}
                band={{ name: 'IC 95%', color: 'var(--color-s1)', lo: cp.map((c) => Math.max(0, c.rate[tier] - 1.96 * c.se[tier])), hi: cp.map((c) => c.rate[tier] + 1.96 * c.se[tier]) }}
                refLine={{ y: theory, name: 'Probabilidade exata', value: oneIn(theory) }} domain={[Math.max(0, theory - spread), theory + spread]}
                xTitle="sorteios" fx={short} fy={pctSig} />
              <div className="scroll mt-4">
                <table className="data">
                  <thead><tr><th>Faixa</th><th className="num">Observado</th><th className="num">Esperado</th><th className="num">Taxa simulada</th><th className="num">IC 95%</th><th className="num">Exata</th></tr></thead>
                  <tbody>{r.tiers.map((t, i) => (
                    <tr key={t.hits}><td>{NAMES[i]}</td><td className="num">{int(t.observed)}</td><td className="num">{t.expected < 10 ? t.expected.toFixed(2).replace('.', ',') : int(t.expected)}</td><td className="num">{t.observed ? oneIn(t.rate) : '0'}</td>
                      <td className="num whitespace-nowrap">{pctSig(t.ci[0])} a {pctSig(t.ci[1])}</td><td className="num">{oneIn(t.theory)}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            </Panel>
          )}

          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="Frequências se fecham em 10%" note="Dezena mais e menos sorteada entre as 60, conforme a simulação avança.">
              <LineChart label="Convergência das frequências" logX x={cp.map((c) => c.n)}
                series={[{ name: 'Mais sorteada', color: 'var(--color-s1)', y: cp.map((c) => c.max) }, { name: 'Menos sorteada', color: 'var(--color-s2)', y: cp.map((c) => c.min) }]}
                band={{ name: 'IC 95% de uma dezena', color: 'var(--color-ink)', lo: cp.map((c) => 0.1 - 1.96 * Math.sqrt(0.09 / c.n)), hi: cp.map((c) => 0.1 + 1.96 * Math.sqrt(0.09 / c.n)) }}
                xTitle="sorteios" fx={short} fy={(v) => pct(v, 1)} />
              <TableView head={['Dezena', 'Vezes', 'Frequência']} rows={Array.from({ length: 60 }, (_, i) => [ball(i + 1), int(r.freq[i + 1]), pct(r.freq[i + 1] / r.draws, 3)])} />
            </Panel>
            <Panel title="Soma das 6 dezenas" note="Simulação comparada à distribuição exata, calculada por programação dinâmica.">
              {bins && (
                <>
                  <Columns label="Histograma da soma" name="Simulado" xTitle="soma" fy={(v) => pct(v, 1)} every={4}
                    data={bins.map((b) => ({ x: b.from, value: b.obs / r.draws, tip: [{ color: 'var(--color-s1)', value: pct(b.obs / r.draws, 2), label: 'simulado' }, { color: 'var(--color-s2)', value: pct(b.exp / r.draws, 2), label: 'exato' }] }))}
                    line={{ name: 'Exata', y: bins.map((b) => b.exp / r.draws) }} tipTitle={(c) => `Soma de ${c.x} a ${Number(c.x) + BIN - 1}`} />
                  <TableView head={['Soma', 'Simulado', 'Exato']} rows={bins.map((b) => [`${b.from} a ${b.from + BIN - 1}`, int(b.obs), int(b.exp)])} />
                </>
              )}
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
