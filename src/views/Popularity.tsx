import { useMemo, useState } from 'react';
import { TOTAL } from '../engine/math';
import { expectedShare } from '../engine/popularity';
import { useLab } from '../state';
import { LineChart } from '../ui/charts';
import { Panel, Stats } from '../ui/controls';
import { brlShort, dec, dec2, int, pct, times } from '../ui/format';
import { Volante } from '../ui/Volante';

const QUART = ['Menos jogadas', 'Abaixo da média', 'Acima da média', 'Mais jogadas'];

export function PopularityView() {
  const { models, config, info } = useLab();
  const m = models.popularity;
  const [pick, setPick] = useState<number[]>([3, 5, 7, 10, 13, 17]);
  const calibrated = m.source === 'calibrado';
  const ratio = m.quartiles.map((q) => q.observed / q.expected);
  const x = useMemo(() => Array.from({ length: 49 }, (_, i) => 0.2 * 40 ** (i / 48)), []);
  const y = x.map((v) => expectedShare(Math.log(v), config.marketBets) * config.jackpot);
  const chosen = pick.length === 6 ? info(pick) : null;
  const top = Math.max(1.4, ...ratio);

  return (
    <div className="space-y-5">
      <Panel title={calibrated ? `Combinações populares tiveram ${dec(ratio[3] / ratio[0])} vezes os ganhadores das menos jogadas, na proporção das apostas` : 'Índice heurístico de popularidade'}
        note={calibrated
          ? `O modelo lê quantas apostas acertaram a quadra em ${int(m.sampleSize)} concursos, descontada a arrecadação, e estima quanto cada dezena é jogada. Abaixo, ganhadores de sena por grupo de popularidade, em concursos que o modelo não viu.`
          : 'A base atual não traz arrecadação e ganhadores suficientes para calibrar. O índice usa regras gerais: datas, progressões e desenhos no volante.'}>
        {calibrated && (
          <>
            <ul className="space-y-3">
              {m.quartiles.map((q, i) => (
                <li key={QUART[i]} className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-3 sm:grid-cols-[9rem_minmax(0,1fr)_17rem]">
                  <span className="text-[15px]">{QUART[i]}</span>
                  <span className="relative block">
                    <span className={`block h-6 rounded-r ${i === 0 ? 'bg-gold' : 'bg-s1'}`} style={{ width: `${(ratio[i] / top) * 100}%` }} />
                    <span className="absolute -inset-y-1.5 border-l-[1.5px] border-dashed border-ink" style={{ left: `${(1 / top) * 100}%` }} aria-hidden />
                  </span>
                  <span className="col-start-2 text-sm sm:col-start-3"><strong className="text-base">{times(ratio[i])}</strong> <span className="text-mute">{int(q.observed)} ganhadores, {int(q.expected)} esperados</span></span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-mute">Linha tracejada: 1,00×, o que se veria se todas as combinações fossem jogadas por igual.</p>
          </>
        )}
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Teste uma combinação" note="Escolha 6 dezenas. A cor mostra quanto cada uma é jogada.">
          <Volante values={m.beta.map((b) => Math.exp(b))} format={times} state={(n) => (pick.includes(n) ? 'fixed' : undefined)}
            onPick={(n) => setPick((v) => (v.includes(n) ? v.filter((q) => q !== n) : v.length < 6 ? [...v, n].sort((a, b) => a - b) : v))} />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[15px] text-mute">{pick.length} de 6 escolhidas</p>
            <button type="button" className="btn h-10" onClick={() => setPick([])}>Limpar</button>
          </div>
        </Panel>
        <Panel title={chosen ? `Originalidade ${chosen.originality} de 100` : 'Escolha 6 dezenas'} note={`Cenário: ${int(config.marketBets / 1e6)} milhões de apostas e prêmio de ${brlShort(config.jackpot)}, ajustáveis no gerador.`}>
          {chosen && (
            <>
              <Stats cols={2} items={[
                { label: 'Se acertar, recebe', value: brlShort(chosen.senaShare), note: 'em média' },
                { label: 'Jogada em relação à média', value: times(chosen.popularity) },
                { label: 'Outros ganhadores', value: dec((config.marketBets / TOTAL) * chosen.popularity), note: 'esperados' },
                { label: 'Fica com', value: pct(chosen.senaShare / config.jackpot), note: 'do prêmio da sena' },
              ]} />
              {chosen.penalties.length > 0 && <p className="mt-4 text-[15px]">Padrão visado: {chosen.penalties.join('; ').toLowerCase()}.</p>}
            </>
          )}
          <h3 className="mb-2 mt-6 font-medium">Prêmio esperado conforme a popularidade</h3>
          <LineChart label="Prêmio esperado por popularidade" logX x={x} xTicks={[0.25, 0.5, 1, 2, 4, 8]} series={[{ name: 'Prêmio por ganhador', color: 'var(--color-s1)', y }]} domain={[0, Math.max(...y) * 1.05]} height={230}
            markX={chosen ? { x: Math.min(8, Math.max(0.2, chosen.popularity)), label: 'sua combinação' } : undefined}
            xTitle="popularidade relativa (1 = média)" fx={(v) => dec2(v).replace(/,?0+$/, '')} fy={brlShort} tipTitle={(i) => `${times(x[i])} a média`} />
        </Panel>
      </div>

      <Panel title="O que o modelo aprendeu">
        <div className="grid gap-8 sm:grid-cols-2">
          {([['Dezenas mais jogadas', 1], ['Dezenas menos jogadas', -1]] as const).map(([title, dir]) => (
            <div key={title}>
              <h3 className="mb-2 font-medium">{title}</h3>
              <table className="data"><tbody>
                {Array.from({ length: 60 }, (_, i) => i + 1).sort((a, b) => dir * (m.beta[b] - m.beta[a])).slice(0, 8).map((n) => (
                  <tr key={n}><td className="font-semibold">{String(n).padStart(2, '0')}</td><td className="num">{times(Math.exp(m.beta[n]))}</td></tr>
                ))}
              </tbody></table>
            </div>
          ))}
        </div>
        <p className="mt-4 max-w-[70ch] text-sm text-mute">
          Efeitos de estrutura: {m.structLabels.map((l, i) => `${l}, ${times(Math.exp(m.struct[i]))}`).join('; ')}.
          {calibrated && ` Correlação fora da amostra: ${dec2(m.cvQuadra)} com a quadra e ${dec2(m.cvQuina)} com a quina.`}
          {' '}Progressões, linhas, colunas e diagonais inteiras recebem penalidades definidas à mão, porque quase nunca são sorteadas e o histórico não permite medi-las.
        </p>
      </Panel>
    </div>
  );
}
