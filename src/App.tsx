import { useEffect, useState } from 'react';
import { AnalysisView } from './views/Analysis';
import { BacktestView } from './views/Backtest';
import { DataView } from './views/Data';
import { GeneratorView } from './views/Generator';
import { MonteCarloView } from './views/MonteCarlo';
import { PopularityView } from './views/Popularity';
import { WheelView } from './views/Wheel';

const VIEWS = [
  ['gerador', 'Gerador'],
  ['anti-divisao', 'Anti-divisão'],
  ['monte-carlo', 'Monte Carlo'],
  ['fechamentos', 'Fechamentos'],
  ['modelos', 'Markov, Bayes e clusters'],
  ['backtest', 'Backtest'],
  ['dados', 'Dados'],
] as const;
type ViewId = (typeof VIEWS)[number][0];

const fromHash = (): ViewId => VIEWS.find(([id]) => id === location.hash.slice(1))?.[0] ?? 'gerador';

export function App() {
  const [view, setView] = useState<ViewId>(fromHash);
  useEffect(() => {
    const on = (): void => setView(fromHash());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  useEffect(() => {
    const tab = document.querySelector<HTMLElement>('nav a[aria-current]');
    const bar = tab?.parentElement;
    if (tab && bar) bar.scrollLeft = tab.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2;
  }, [view]);
  const go = (id: ViewId): void => {
    location.hash = id;
    setView(id);
    scrollTo({ top: 0 });
  };
  return (
    <>
      <header className="relative overflow-hidden bg-[#0a5a3c]">
        <Fireworks />
        <div className="relative mx-auto max-w-[1280px] px-4 pb-6 pt-7 sm:px-6 sm:pb-8 sm:pt-9">
          <h1 className="max-w-[15ch] text-[34px] font-semibold leading-[1.05] sm:text-[46px]">Laboratório da Virada</h1>
          <p className="mt-3 max-w-[30rem] text-[15px] text-[#d5eddd] sm:text-base">Concurso 3100, 1º de janeiro de 2027. Prêmio estimado de R$&nbsp;1&nbsp;bilhão, apostas até 22h de 31 de dezembro.</p>
        </div>
      </header>
      <nav aria-label="Seções" className="sticky top-0 z-20 border-b border-line bg-ground">
        <div className="scroll mx-auto flex max-w-[1280px] gap-1 px-2 sm:px-4">
          {VIEWS.map(([id, name]) => (
            <a key={id} href={`#${id}`} onClick={(e) => { e.preventDefault(); go(id); }} aria-current={view === id ? 'page' : undefined}
              className={`flex h-12 shrink-0 items-center border-b-[3px] px-3 text-[15px] ${view === id ? 'border-gold font-semibold text-ink' : 'border-transparent text-mute hover:text-ink'}`}>{name}</a>
          ))}
        </div>
      </nav>
      <main className="mx-auto max-w-[1280px] px-3 py-5 sm:px-6">
        {view === 'gerador' && <GeneratorView />}
        {view === 'anti-divisao' && <PopularityView />}
        {view === 'monte-carlo' && <MonteCarloView />}
        {view === 'fechamentos' && <WheelView onSent={() => go('gerador')} />}
        {view === 'modelos' && <AnalysisView />}
        {view === 'backtest' && <BacktestView />}
        {view === 'dados' && <DataView />}
      </main>
      <footer className="mx-auto max-w-[1280px] px-4 pb-10 pt-2 text-sm text-mute sm:px-6">
        Ferramenta independente, sem vínculo com a Caixa. Confira preço, prazo e resultado nos canais oficiais. Os cálculos rodam no seu navegador.
      </footer>
    </>
  );
}

/** Fogos da virada feitos de bolas de sorteio: 5 anéis de 12 raios, como as 60 dezenas. */
function Fireworks() {
  const burst = (cx: number, cy: number, R: number, fill: string, turn: number) =>
    Array.from({ length: 60 }, (_, i) => {
      const ring = Math.floor(i / 12) + 1;
      const a = ((i % 12) / 12) * Math.PI * 2 + turn + (ring % 2) * 0.12;
      const r = (ring / 5) ** 0.8 * R;
      return <circle key={`${cx}-${i}`} cx={cx + Math.cos(a) * r} cy={cy + Math.sin(a) * r + ring * ring * 0.25} r={1.2 + ring * (R / 88)} fill={fill} opacity={0.4 + ring * 0.12} />;
    });
  return (
    <svg aria-hidden viewBox="0 0 560 220" preserveAspectRatio="xMaxYMid slice" className="absolute right-0 top-0 h-[60%] w-[62%] opacity-40 sm:h-full sm:opacity-100">
      {burst(400, 105, 112, '#f3c64f', 0.2)}
      {burst(205, 70, 56, '#8fdcb0', 0.5)}
      {burst(528, 40, 44, '#f2f8f1', 0.1)}
    </svg>
  );
}
