/** Leitura de históricos em CSV/JSON (formatos da Caixa e variações comuns) e base sintética. */
import { createRng, createSampler } from './rng';
import type { Draw } from './types';

export class ImportError extends Error {}

export interface ImportResult {
  draws: Draw[];
  skipped: number;
}

const strip = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Aceita 1234.56, 1.234,56 e "R$ 1.234,56". */
export function parseNumber(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  let s = String(v ?? '').replace(/[^\d,.-]/g, '');
  if (!s) return 0;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if ((s.match(/\./g) ?? []).length > 1 || /^-?\d{1,3}\.\d{3}$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function normalizeDate(v: unknown): string {
  const s = String(v ?? '').trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return iso ? `${iso[3]}/${iso[2]}/${iso[1]}` : s;
}

function validNums(values: readonly unknown[]): number[] | null {
  if (values.length !== 6) return null;
  const nums = values.map((v) => (String(v ?? '').trim() === '' ? NaN : Number(String(v).trim())));
  if (nums.some((n) => !Number.isInteger(n) || n < 1 || n > 60)) return null;
  return new Set(nums).size === 6 ? nums.sort((a, b) => a - b) : null;
}

function splitCsv(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell.replace(/\r$/, ''));
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

function finish(draws: Draw[], skipped: number): ImportResult {
  if (!draws.length)
    throw new ImportError('Nenhum sorteio válido encontrado. Cada linha precisa de 6 dezenas distintas entre 1 e 60.');
  const byId = new Map<number, Draw>();
  for (const d of draws) byId.set(d.id, d);
  return { draws: [...byId.values()].sort((a, b) => a.id - b.id), skipped };
}

export function parseCsv(text: string): ImportResult {
  const clean = text.replace(/^\uFEFF/, '');
  const probe = clean.split('\n').slice(0, 5).join('\n');
  const sep = [';', '\t', ','].sort((a, b) => probe.split(b).length - probe.split(a).length)[0];
  const rows = splitCsv(clean, sep);
  const headerAt = rows.slice(0, 15).findIndex((r) => r.some((c) => /bola|dezena|concurso|^d\s?1$|^n\s?1$/.test(strip(c))));

  let ballCols: number[] = [];
  let singleCol = -1;
  let idCol = -1;
  let dateCol = -1;
  let revenueCol = -1;
  const win = [-1, -1, -1];
  const prize = [-1, -1, -1];
  if (headerAt >= 0) {
    const h = rows[headerAt].map(strip);
    h.forEach((c, i) => {
      if (/^(bola|dezena|coluna|numero|num|n|d)\s?0?[1-6]$/.test(c) || /^[1-6]a? dezena$/.test(c)) ballCols.push(i);
      else if (/^(dezenas|numeros|resultado|bolas)$/.test(c)) singleCol = i;
      else if (/^(concurso|id|numero do concurso|sorteio)$/.test(c)) idCol = i;
      else if (/^data/.test(c) && dateCol < 0) dateCol = i;
      else if (/^(arrecadacao|valor arrecadado)/.test(c) && revenueCol < 0) revenueCol = i;
      const t = /(6|sena)/.test(c) ? 0 : /(5|quina)/.test(c) ? 1 : /(4|quadra)/.test(c) ? 2 : -1;
      if (t >= 0 && /^ganhadores/.test(c)) win[t] = i;
      if (t >= 0 && /^(rateio|premio)/.test(c)) prize[t] = i;
    });
    ballCols = ballCols.slice(0, 6);
  }

  const draws: Draw[] = [];
  let skipped = 0;
  const body = rows.slice(headerAt + 1);
  body.forEach((r, i) => {
    let nums: number[] | null = null;
    let id = 0;
    let date = '';
    if (ballCols.length === 6) nums = validNums(ballCols.map((c) => r[c]));
    else if (singleCol >= 0) nums = validNums((r[singleCol] ?? '').split(/[^\d]+/).filter(Boolean));
    else {
      // Sem cabeçalho: as 6 dezenas são as primeiras 6 células seguidas válidas,
      // procuradas da direita para não confundir o número do concurso com uma bola.
      for (let s = Math.min(r.length - 6, 3); s >= 0 && !nums; s--) {
        nums = validNums(r.slice(s, s + 6));
        if (nums) {
          const head = r.slice(0, s);
          id = Number(head.find((c) => /^\s*\d+\s*$/.test(c)) ?? 0);
          date = normalizeDate(head.find((c) => /[/-]/.test(c)));
        }
      }
    }
    if (!nums) {
      skipped++;
      return;
    }
    const at = (c: number): number => (c >= 0 ? parseNumber(r[c]) : 0);
    draws.push({
      id: (idCol >= 0 ? at(idCol) : id) || i + 1,
      date: dateCol >= 0 ? normalizeDate(r[dateCol]) : date,
      nums,
      revenue: at(revenueCol),
      winners: [at(win[0]), at(win[1]), at(win[2])],
      prizes: [at(prize[0]), at(prize[1]), at(prize[2])],
    });
  });
  return finish(draws, skipped);
}

type Json = Record<string, unknown>;

export function parseJson(text: string): ImportResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ImportError('O arquivo não é um JSON válido.');
  }
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    const list = Object.values(data as Json).find((v) => Array.isArray(v) && v.length > 0 && typeof v[0] === 'object');
    data = list ?? [data];
  }
  if (!Array.isArray(data)) throw new ImportError('O JSON precisa conter uma lista de sorteios.');
  const draws: Draw[] = [];
  let skipped = 0;
  data.forEach((item: unknown, i) => {
    if (Array.isArray(item)) {
      const nums = validNums(item);
      if (nums) draws.push({ id: i + 1, date: '', nums, revenue: 0, winners: [0, 0, 0], prizes: [0, 0, 0] });
      else skipped++;
      return;
    }
    const o = (item ?? {}) as Json;
    const pick = (...keys: string[]): unknown => keys.map((k) => o[k]).find((v) => v !== undefined && v !== null);
    const raw = pick('dezenas', 'listaDezenas', 'nums', 'numeros', 'resultado', 'dezenasSorteadasOrdemSorteio', 'bolas');
    const nums = validNums(
      Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[^\d]+/).filter(Boolean) : [1, 2, 3, 4, 5, 6].map((k) => o[`bola${k}`] ?? o[`Bola${k}`]),
    );
    if (!nums) {
      skipped++;
      return;
    }
    const winners: [number, number, number] = [0, 0, 0];
    const prizes: [number, number, number] = [0, 0, 0];
    const tiers = pick('premiacoes', 'listaRateioPremio');
    if (Array.isArray(tiers))
      for (const t of tiers as Json[]) {
        const f = Number(t.faixa) - 1;
        if (f >= 0 && f < 3) {
          winners[f] = parseNumber(t.ganhadores ?? t.numeroDeGanhadores);
          prizes[f] = parseNumber(t.valorPremio);
        }
      }
    else {
      (pick('winners') as number[] | undefined)?.slice(0, 3).forEach((v, k) => (winners[k] = parseNumber(v)));
      (pick('prizes') as number[] | undefined)?.slice(0, 3).forEach((v, k) => (prizes[k] = parseNumber(v)));
    }
    draws.push({
      id: parseNumber(pick('concurso', 'numero', 'id')) || i + 1,
      date: normalizeDate(pick('data', 'dataApuracao', 'date')),
      nums,
      revenue: parseNumber(pick('valorArrecadado', 'revenue', 'arrecadacaoTotal')),
      winners,
      prizes,
    });
  });
  return finish(draws, skipped);
}

export function parseHistory(text: string, filename: string): ImportResult {
  const looksJson = /\.json$/i.test(filename) || /^\s*[[{]/.test(text);
  return looksJson ? parseJson(text) : parseCsv(text);
}

export function toCsv(draws: readonly Draw[]): string {
  const head =
    'Concurso;Data do Sorteio;Bola1;Bola2;Bola3;Bola4;Bola5;Bola6;Ganhadores 6 acertos;Rateio 6 acertos;Ganhadores 5 acertos;Rateio 5 acertos;Ganhadores 4 acertos;Rateio 4 acertos;Arrecadacao Total';
  const f = (v: number): string => (Number.isInteger(v) ? String(v) : v.toFixed(2).replace('.', ','));
  return [
    head,
    ...draws.map((d) =>
      [d.id, d.date, ...d.nums, ...[0, 1, 2].flatMap((t) => [d.winners[t], f(d.prizes[t])]), f(d.revenue)].join(';'),
    ),
  ].join('\n');
}

/** Base sintética uniforme, útil como grupo de controle: nela nenhum padrão é real. */
export function syntheticHistory(count: number, seed: number): Draw[] {
  const sample = createSampler(createRng('pcg32', seed), Array.from({ length: 60 }, (_, i) => i + 1));
  const start = Date.UTC(2000, 0, 1);
  return Array.from({ length: count }, (_, i) => {
    const nums: number[] = [];
    sample(6, nums);
    const d = new Date(start + i * 3 * 86400000);
    const pad = (v: number): string => String(v).padStart(2, '0');
    return {
      id: i + 1,
      date: `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`,
      nums: nums.sort((a, b) => a - b),
      revenue: 0,
      winners: [0, 0, 0],
      prizes: [0, 0, 0],
    };
  });
}
