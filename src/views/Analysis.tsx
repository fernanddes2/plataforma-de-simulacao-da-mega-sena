import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { correlation, wilson } from '../engine/math';
import { W } from '../engine/models';
import { useLab } from '../state';
import { Bars, Columns } from '../ui/charts';
import { Ball, Panel, Slider, Stats, TableView } from '../ui/controls';
import { ball, dec, dec2, int, pValue, pct } from '../ui/format';

export function AnalysisView() {
  const { models: m, config, set, draws } = useLab();
  const nums = useMemo(() => Array.from({ length: 60 }, (_, i) => i + 1), []);
  // Se houvesse dezenas favorecidas de fato, as frequências das duas metades andariam juntas.
  const persistence = useMemo(() => {
    const used = draws.slice(0, m.draws);
    const half = [new Array<number>(60).fill(0), new Array<number>(60).fill(0)];
    used.forEach((d, i) => d.nums.forEach((n) => half[i < used.length / 2 ? 0 : 1][n - 1]++));
    return correlation(half[0], half[1]);
  }, [draws, m.draws]);
  const order = (a: ArrayLike<number>): number[] => [...nums].sort((x, y) => a[y] - a[x]);
  const byFreq = order(m.freq);
  const byPost = order(m.posterior);
  const byNext = order(m.next);
  const gapTop = order(m.gap)[0];
  const e = m.draws / 10;
  const pairMean = (m.draws * 30) / 3540;
  const tripleMean = (m.draws * 120) / 205320;
  const chosen = (list: number[], a: ArrayLike<number>) => list.map((n) => ({ key: String(n), label: <Ball n={n} small />, value: a[n], show: pct(a[n], 1) }));

  return (
    <div className="space-y-5">
      <Panel>
        <Stats items={[
          { label: 'Concursos no modelo', value: int(m.draws), note: config.holdout ? `${config.holdout} reservados para teste` : 'todos os carregados' },
          { label: 'Uniformidade', value: pValue(m.chi.p), note: m.chi.p > 0.05 ? 'compatível com sorteio uniforme' : 'desvio maior que o usual do acaso' },
          { label: 'Mais sorteada', value: ball(byFreq[0]), note: `${int(m.freq[byFreq[0]])} vezes; esperado ${int(e)}` },
          { label: 'Maior atraso', value: ball(gapTop), note: `${int(m.gap[gapTop])} concursos sem sair` },
        ]} />
      </Panel>

      <Panel title="Frequência das 60 dezenas" note={`IC 95% da dezena mais sorteada: ${wilson(m.freq[byFreq[0]], m.draws).map((v) => pct(v)).join(' a ')}. O valor uniforme é 10%. Correlação entre a primeira e a segunda metade do histórico: ${dec2(persistence)}.`}>
        <Columns label="Frequência por dezena" name="Vezes sorteada" xTitle="dezena" fy={int} refLine={{ y: e, name: 'Esperado', value: int(e) }} every={5}
          data={nums.map((n) => ({ x: ball(n), value: m.freq[n], tip: [{ value: int(m.freq[n]), label: 'vezes' }, { value: pct(m.freq[n] / m.draws, 2), label: 'dos concursos' }, { value: int(m.gap[n]), label: 'concursos de atraso' }] }))} />
        <TableView head={['Dezena', 'Vezes', 'Frequência', 'Atraso']} rows={nums.map((n) => [ball(n), int(m.freq[n]), pct(m.freq[n] / m.draws, 2), int(m.gap[n])])} />
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Matriz de transição de Markov" note="Linha: dezena que saiu. Coluna: dezena do concurso seguinte. A cor é o desvio-padrão contra a independência.">
          <Matrix />
        </Panel>
        <Panel title={`A partir do concurso ${m.lastId}`} note="Dezenas com maior probabilidade de transição, com suavização de Dirichlet.">
          <div className="mb-4 flex flex-wrap gap-1.5">{m.last.map((n) => <Ball key={n} n={n} />)}</div>
          <Bars labelWidth="2.5rem" base={0.08} data={chosen(byNext.slice(0, 10), m.next)} />
          <p className="mt-3 text-[13px] text-mute">Barras a partir de 8%. A referência do acaso é 10%.</p>
        </Panel>
      </div>

      <Panel title="Quentes e atrasadas pelo modelo bayesiano" note={`Beta-Binomial com decaimento exponencial: ${int(m.effectiveDraws)} concursos efetivos.`}>
        <div className="mb-5 max-w-md"><Slider label="Meia-vida" value={config.halfLife} min={10} max={1000} step={10} show={`${config.halfLife} concursos`} onChange={(v) => set({ halfLife: v })} /></div>
        <div className="grid gap-8 sm:grid-cols-2">
          <div><h3 className="mb-3 font-medium">Mais quentes</h3><Bars labelWidth="2.5rem" max={m.posterior[byPost[0]]} data={chosen(byPost.slice(0, 8), m.posterior)} /></div>
          <div><h3 className="mb-3 font-medium">Mais frias</h3><Bars labelWidth="2.5rem" max={m.posterior[byPost[0]]} data={chosen(byPost.slice(-8).reverse(), m.posterior)} /></div>
        </div>
        <TableView head={['Dezena', 'Média a posteriori', 'Desvio']} rows={byPost.map((n) => [ball(n), pct(m.posterior[n], 2), pct(m.posteriorSd[n], 2)])} />
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        {([['Pares mais frequentes', m.topPairs, pairMean], ['Trincas mais frequentes', m.topTriples, tripleMean]] as const).map(([title, list, avg]) => (
          <Panel key={title} title={title} note={`O acaso produz em média ${dec(avg)} aparições de cada ${title.startsWith('Pares') ? 'par, entre 1.770' : 'trinca, entre 34.220'}.`}>
            <Bars labelWidth={title.startsWith('Pares') ? '4.5rem' : '6.5rem'} data={list.map((c) => ({ key: c.nums.join(), label: <span className="flex gap-1">{c.nums.map((n) => <Ball key={n} n={n} small />)}</span>, value: c.count, show: int(c.count), note: `(z ${dec(c.z)})` }))} />
          </Panel>
        ))}
      </div>

      <Panel title="Perfis de sorteio por clustering" note={`K-means com 5 grupos sobre 7 características estruturais; explica ${pct(m.clusters.explained, 0)} da variância.`}>
        <div className="scroll">
          <table className="data min-w-[640px]">
            <thead><tr><th>Perfil</th><th className="num">Parcela</th><th className="num">Soma média</th><th className="num">Ímpares</th><th className="num">Baixas</th><th>Sorteio mais típico</th></tr></thead>
            <tbody>{m.clusters.clusters.map((c) => (
              <tr key={c.label + c.share}><td>{c.label}</td><td className="num">{pct(c.share, 0)}</td><td className="num">{int(c.meanSum)}</td><td className="num">{dec(c.meanOdd)}</td><td className="num">{dec(c.meanLow)}</td>
                <td><span className="flex gap-1">{c.example.map((n) => <Ball key={n} n={n} small />)}</span></td></tr>
            ))}</tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

const NEG = [61, 143, 230];
const MID = [30, 72, 58];
const POS = [243, 198, 79];

function Matrix() {
  const { models: m } = useLab();
  const ref = useRef<HTMLCanvasElement>(null);
  const [cell, setCell] = useState<[number, number]>([10, 53]);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(60, 60);
    for (let i = 0; i < 60; i++)
      for (let j = 0; j < 60; j++) {
        const z = Math.max(-1, Math.min(1, m.transitionZ[(i + 1) * W + j + 1] / 3));
        const to = z < 0 ? NEG : POS;
        const o = (i * 60 + j) * 4;
        for (let c = 0; c < 3; c++) img.data[o + c] = MID[c] + (to[c] - MID[c]) * Math.abs(z);
        img.data[o + 3] = 255;
      }
    ctx.putImageData(img, 0, 0);
  }, [m]);
  const move = (e: PointerEvent<HTMLCanvasElement>): void => {
    const b = e.currentTarget.getBoundingClientRect();
    const at = (v: number): number => Math.min(60, Math.max(1, Math.floor(v * 60) + 1));
    setCell([at((e.clientY - b.top) / b.height), at((e.clientX - b.left) / b.width)]);
  };
  const [i, j] = cell;
  const pick = (label: string, k: 0 | 1) => (
    <label className="flex items-center gap-2">{label}
      <select aria-label={label} className="h-9 rounded-lg border border-line bg-ground px-2 text-base text-ink" value={cell[k]} onChange={(e) => setCell((c) => (k ? [c[0], Number(e.target.value)] : [Number(e.target.value), c[1]]))}>
        {Array.from({ length: 60 }, (_, n) => <option key={n} value={n + 1}>{ball(n + 1)}</option>)}
      </select>
    </label>
  );
  return (
    <div>
      <canvas ref={ref} width={60} height={60} role="img" aria-label="Mapa de calor 60 por 60 das transições" onPointerMove={move} onPointerDown={move} className="aspect-square w-full max-w-[460px] rounded-lg" style={{ imageRendering: 'pixelated' }} />
      <div className="mt-3 flex max-w-[460px] items-center gap-3 text-[13px] text-mute"><span>−3σ</span><span className="h-2 flex-1 rounded" style={{ background: `linear-gradient(to right, rgb(${NEG}), rgb(${MID}), rgb(${POS}))` }} /><span>+3σ</span></div>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-mute">{pick('De', 0)}{pick('para', 1)}
        <span><strong className="text-ink">{int(m.transitions[i * W + j])}</strong> vezes, desvio de <strong className="text-ink">{dec2(m.transitionZ[i * W + j])}σ</strong></span>
      </div>
    </div>
  );
}
