import { useRef, useState, type DragEvent } from 'react';
import { ImportError, parseHistory, syntheticHistory, toCsv } from '../engine/history';
import { useLab } from '../state';
import { Ball, Panel, Stats } from '../ui/controls';
import { useSaver } from '../ui/exporting';
import { brlShort, int } from '../ui/format';

export function DataView() {
  const { draws, source, bundledSource, setHistory, resetHistory, models } = useLab();
  const input = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [over, setOver] = useState(false);
  const [q, setQ] = useState('');
  const save = useSaver();

  const load = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    try {
      if (/\.xlsx?$/i.test(file.name)) throw new ImportError('Planilhas do Excel não são lidas diretamente. Abra o arquivo da Caixa e salve como CSV.');
      const r = parseHistory(await file.text(), file.name);
      setHistory(r.draws, file.name);
      setMsg({ text: `${int(r.draws.length)} concursos carregados de ${file.name}.${r.skipped ? ` ${int(r.skipped)} linhas ignoradas por não terem 6 dezenas válidas.` : ''}` });
    } catch (e) {
      setMsg({ text: e instanceof ImportError ? e.message : 'Não foi possível ler o arquivo.', bad: true });
    }
  };
  const drop = (e: DragEvent): void => {
    e.preventDefault();
    setOver(false);
    void load(e.dataTransfer.files[0]);
  };
  const term = q.trim();
  const byNumbers = term.split(/[^\d]+/).filter(Boolean).map(Number);
  const rows = (term
    ? draws.filter((d) => String(d.id) === term || d.date.includes(term) || (byNumbers.length > 1 && byNumbers.every((n) => d.nums.includes(n))))
    : draws).slice(-25).reverse();

  return (
    <div className="space-y-5">
      <Panel>
        <Stats items={[
          { label: 'Base em uso', value: bundledSource ? 'Oficial' : 'Importada', note: source },
          { label: 'Concursos', value: int(draws.length), note: `do ${draws[0].id} ao ${draws[draws.length - 1].id}` },
          { label: 'Último sorteio', value: draws[draws.length - 1].date || 'sem data' },
          { label: 'Modelo anti-divisão', value: models.popularity.source, note: models.popularity.sampleSize ? `${int(models.popularity.sampleSize)} concursos com arrecadação` : 'sem dados de arrecadação' },
        ]} />
      </Panel>
      <Panel title="Importar histórico" note="CSV ou JSON com 6 dezenas por concurso. Reconhece os cabeçalhos da planilha da Caixa (salva como CSV) e as APIs mais usadas.">
        <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop} className={`flex flex-col items-center gap-3 rounded-xl border-2 border-dashed px-4 py-9 text-center ${over ? 'border-gold bg-raise' : 'border-line'}`}>
          <p>Solte o arquivo aqui</p>
          <button type="button" className="btn-main" onClick={() => input.current?.click()}>Escolher arquivo</button>
          <input ref={input} id="arquivo" type="file" accept=".csv,.json,.txt,text/csv,application/json" className="sr-only" tabIndex={-1} aria-label="Arquivo de histórico" onChange={(e) => { void load(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
        <div aria-live="polite">{msg && <p className={`mt-3 text-[15px] ${msg.bad ? 'text-bad' : ''}`}>{msg.text}</p>}</div>
        <div className="mt-4 flex flex-wrap gap-2">
          {!bundledSource && <button type="button" className="btn" onClick={() => { resetHistory(); setMsg({ text: 'Histórico oficial restaurado.' }); }}>Voltar ao histórico oficial</button>}
          <button type="button" className="btn" onClick={() => { setHistory(syntheticHistory(3000, Date.now() % 1e9), 'Base sintética uniforme'); setMsg({ text: 'Base sintética com 3.000 sorteios uniformes. Serve de controle: qualquer padrão nela é acaso.' }); }}>Gerar base sintética</button>
          {save && <button type="button" className="btn" onClick={() => void save('historico-mega-sena.csv', toCsv(draws)).catch(() => setMsg({ text: 'O download não foi concluído.', bad: true }))}>Exportar base em CSV</button>}
        </div>
        <details className="mt-4 text-sm"><summary className="min-h-9 text-mute underline underline-offset-4">Formato mínimo do CSV</summary>
          <pre className="scroll mt-2 rounded-lg bg-ground p-3 text-[13px]">{'Concurso;Data do Sorteio;Bola1;Bola2;Bola3;Bola4;Bola5;Bola6\n2955;01/01/2026;9;13;21;32;33;59'}</pre>
          <p className="mt-2 text-mute">Para calibrar o anti-divisão, inclua também Ganhadores 6, 5 e 4 acertos e Arrecadação Total.</p>
        </details>
      </Panel>
      <Panel title={term ? 'Resultado da busca' : 'Sorteios mais recentes'} aside={<input id="busca" className="field max-w-64" placeholder="Concurso, data ou dezenas" aria-label="Buscar sorteio" value={q} onChange={(e) => setQ(e.target.value)} />}>
        {rows.length === 0 ? <p className="text-mute">Nenhum sorteio corresponde à busca.</p> : (
          <div className="scroll">
            <table className="data min-w-[620px]">
              <thead><tr><th>Concurso</th><th>Data</th><th>Dezenas</th><th className="num">Senas</th><th className="num">Quadras</th><th className="num">Arrecadação</th></tr></thead>
              <tbody>{rows.map((d) => (
                <tr key={d.id}><td>{d.id}</td><td>{d.date}</td><td><span className="flex gap-1">{d.nums.map((n) => <Ball key={n} n={n} small hit={byNumbers.length > 1 && byNumbers.includes(n)} />)}</span></td>
                  <td className="num">{d.revenue ? int(d.winners[0]) : '–'}</td><td className="num">{d.winners[2] ? int(d.winners[2]) : '–'}</td><td className="num">{d.revenue ? brlShort(d.revenue) : '–'}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
