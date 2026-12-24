import { figuresIn, isYear, showNumber } from './numbers';
import { DRQ_NOTE_MESSAGES as M } from './messages';
import { placeWords, say } from './say';
import type { BiDraft, SourceDraft } from './types';

/**
 * Whether a DRQ's data holds together (k-0830, from k-1024's lessons): free arithmetic on the
 * computer. A total row or column is the sum of what stands over it, a percentage change
 * matches its levels (in a table, in a sentence, in a key's working), the cells of one row use
 * one unit, and two sources that give the same thing for the same time agree.
 *
 * Every check needs an unmistakable label or pattern and stays silent otherwise: a warning on
 * sound data teaches the teacher to ignore the red ones. Rounding is allowed for: each written
 * figure stands for its last digit ± half.
 */

export type DataProblem = { code: 'sum' | 'percent' | 'units' | 'clash'; where: string; detail: string; zh: string };

const problem = (code: DataProblem['code'], where: string, words: BiDraft): DataProblem => ({ code, where, detail: words.en, zh: words.zh });

// ---- one cell ----

interface Amount {
  /** Signed, its scale word applied. */
  value: number;
  /** Half of the last digit written: 4.2 → 0.05. */
  half: number;
  percent: boolean;
  /** The unit written in the cell: `%`, a currency, a scale word; '' for a bare number. */
  unit: string;
}

const SCALES: Record<string, number> = { thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12, 千: 1e3, 萬: 1e4, 百萬: 1e6, 千萬: 1e7, 億: 1e8 };
const NUM = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`;
const AMOUNT = new RegExp(String.raw`^([+\-−–]?)\s*((?:HK|US)?\$|£|€|¥)?\s*([+\-−–]?)\s*(${NUM})\s*(%|％)?\s*(thousand|million|billion|trillion|百萬|千萬|千|萬|億)?\s*元?$`, 'i');

const halfOf = (digits: string): number => 0.5 * 10 ** -(digits.split('.')[1]?.length ?? 0);
const valueOf = (digits: string): number => Number(digits.replace(/,/g, ''));

/** A cell that is one amount and nothing else; null for words, blanks, ranges. */
export function amountOf(cell: string): Amount | null {
  const m = AMOUNT.exec(cell.trim());
  if (!m) return null;
  const scaleWord = (m[6] ?? '').toLowerCase();
  const scale = SCALES[scaleWord] ?? 1;
  const sign = /[-−–]/.test(m[1] + m[3]) ? -1 : 1;
  return { value: sign * valueOf(m[4]) * scale, half: halfOf(m[4]) * scale, percent: Boolean(m[5]), unit: [m[2] ?? '', m[5] ? '%' : '', scaleWord].filter(Boolean).join(' ') };
}

/** Whether `stated` (in %) can be the change from `a` to `b`, each a rounded figure. */
export function changeFits(a: Amount, b: Amount, stated: number, statedHalf: number): boolean {
  if (a.value - a.half <= 0) return true; // no percentage change from zero or below
  const low = ((b.value - b.half) / (a.value + a.half) - 1) * 100;
  const high = ((b.value + b.half) / (a.value - a.half) - 1) * 100;
  return stated + statedHalf >= low - 1e-9 && stated - statedHalf <= high + 1e-9;
}

const changeOf = (a: Amount, b: Amount): string => showSigned(((b.value - a.value) / a.value) * 100);
const showSigned = (n: number): string => `${n < 0 ? '−' : ''}${showNumber(Number(n.toFixed(1)))}%`;

// ---- a table ----

const side = (t: BiDraft): string => (t.en.trim() || t.zh.trim());
/** A label without its unit in brackets, for comparing two of them. */
const bare = (label: string): string => label.replace(/[(（][^)）]*[)）]/g, '').replace(/[\s:：]+/g, ' ').trim().toLowerCase();
const bareWords = (t: BiDraft): BiDraft => ({ en: bare(t.en), zh: bare(t.zh) });
const unitIn = (label: string): string => (/[(（]([^)）]*)[)）]/.exec(label)?.[1] ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

const TOTAL = /^(?:total|sum|grand total|overall total|合計|總計|總和|總數)$/;
/** Only a bare "Percentage change": a "GDP growth rate" row says nothing about the row over it. */
const CHANGE = /^(?:%|percentage|percent) change$|^change$|^百分比(?:變化|變動|改變)$|^變(?:化|動)$/;
const isChange = (label: string): boolean => CHANGE.test(bare(label)) && (/%|％|percent|百分/i.test(label));

function tableProblems(s: SourceDraft): DataProblem[] {
  const where = `Source ${s.letter}`;
  const at = placeWords(where);
  const text = s.table.map((r) => r.map(side));
  /** A cell as each language prints it, to name a row or column by. */
  const label = (r: number, c: number): BiDraft => s.table[r]?.[c] ?? { en: '', zh: '' };
  const cells = text.map((r) => r.map(amountOf));
  const [head, ...body] = text;
  if (!head) return [];
  const out: DataProblem[] = [];

  // A total is the sum of the amounts before it, all of one kind.
  const sum = (parts: Array<Amount | null>, total: Amount | null, name: BiDraft) => {
    if (!total || parts.length < 2 || parts.some((p) => !p || p.percent !== total.percent)) return;
    const real = parts as Amount[];
    const added = real.reduce((n, p) => n + p.value, 0);
    if (Math.abs(added - total.value) > real.reduce((n, p) => n + p.half, total.half) + 1e-9) {
      out.push(problem('sum', where, say(M.sum, at, name, showNumber(total.value), showNumber(added))));
    }
  };
  const totalRow = text.findIndex((r, i) => i > 0 && TOTAL.test(bare(r[0] ?? '')));
  if (totalRow > 0) for (let c = 1; c < text[totalRow].length; c += 1) sum(cells.slice(1, totalRow).map((r) => r[c] ?? null), cells[totalRow][c], say(M.sumUnder, label(0, c)));
  const totalCol = head.findIndex((h, c) => c > 0 && TOTAL.test(bare(h)));
  if (totalCol > 0) cells.forEach((r, i) => i > 0 && sum(r.slice(1, totalCol), r[totalCol] ?? null, say(M.sumFor, label(i, 0))));

  // A "Percentage change" row or column against the levels just before it.
  const change = (a: Amount | null, b: Amount | null, stated: Amount | null, name: BiDraft) => {
    if (!a || !b || !stated || a.percent || b.percent) return;
    if (!changeFits(a, b, stated.value, stated.half)) out.push(problem('percent', where, say(M.percentTable, at, name, showSigned(stated.value), changeOf(a, b))));
  };
  body.forEach((r, i) => {
    const row = i + 1;
    if (row > 1 && isChange(r[0] ?? '')) for (let c = 2; c < r.length; c += 1) change(cells[row - 1][c - 1] ?? null, cells[row - 1][c] ?? null, cells[row][c], say(M.changeTo, label(0, c)));
  });
  const changeCol = head.findIndex((h, c) => c > 2 && isChange(h));
  if (changeCol > 2) cells.forEach((r, i) => i > 0 && change(r[changeCol - 2] ?? null, r[changeCol - 1] ?? null, r[changeCol] ?? null, say(M.changeOf, label(i, 0))));

  // One row, one unit (percentages aside: HKEAA's tables set a level beside its share or change). A bare number beside a "$5" is the same row's shorthand.
  cells.forEach((r, i) => {
    if (i === 0) return;
    const units = [...new Set(r.filter((a, c): a is Amount => c > 0 && c !== changeCol && a !== null && !a.percent && a.unit !== '').map((a) => a.unit))];
    if (units.length > 1) out.push(problem('units', where, say(M.unitsRow, at, label(i, 0), units.join(', '))));
  });
  return out;
}

// ---- two sources ----

interface Datum {
  source: string;
  label: string;
  at: string;
  /** The label and the time as each language prints them, to name them by. */
  shown: { label: BiDraft; at: BiDraft };
  unit: string;
  amount: Amount;
}

/** The values a table or a chart gives, each with its row (series) label and its column (category). */
function dataOf(s: SourceDraft): Datum[] {
  if (s.kind === 'table') {
    const [head, ...body] = s.table.map((r) => r.map(side));
    return body.flatMap((r, i) =>
      r.slice(1).flatMap((cell, c): Datum[] => {
        const amount = amountOf(cell);
        return amount && head[c + 1] ? [{ source: s.letter, label: bare(r[0]), at: bare(head[c + 1]), shown: { label: bareWords(s.table[i + 1][0]), at: bareWords(s.table[0][c + 1]) }, unit: unitIn(r[0]) || amount.unit, amount }] : [];
      }),
    );
  }
  if (s.kind !== 'barChart' && s.kind !== 'lineChart') return [];
  return s.chart.series.flatMap((x) =>
    x.values.flatMap((v, i): Datum[] => {
      const at = s.chart.categories[i];
      if (!at || !Number.isFinite(v)) return [];
      const unit = side(s.chart.yTitle).toLowerCase();
      const digits = String(Math.abs(v));
      return [{ source: s.letter, label: bare(side(x.label)), at: bare(side(at)), shown: { label: bareWords(x.label), at: bareWords(at) }, unit: unitIn(unit) || unit, amount: { value: v, half: halfOf(digits), percent: unit.includes('%'), unit: '' } }];
    }),
  );
}

/** The same label at the same time in two sources: one unit, one figure. */
function clashes(sources: readonly SourceDraft[]): DataProblem[] {
  const out: DataProblem[] = [];
  const first = new Map<string, Datum>();
  const told = new Set<string>();
  for (const d of sources.flatMap(dataOf)) {
    if (!d.label || !d.at) continue;
    const key = `${d.label}|${d.at}`;
    const seen = first.get(key);
    if (!seen) first.set(key, d);
    if (!seen || seen.source === d.source) continue;
    const where = `Source ${d.source}`;
    const pair = `${seen.source}${d.source}`;
    if (seen.unit !== d.unit) {
      const once = `${pair}|${d.label}`;
      if (seen.unit && d.unit && !told.has(once)) out.push(problem('units', where, say(M.unitsPair, seen.source, d.source, d.shown.label, `${seen.unit}; ${d.unit}`)));
      told.add(once);
    } else if (Math.abs(seen.amount.value - d.amount.value) > seen.amount.half + d.amount.half + 1e-9) {
      out.push(problem('clash', where, say(M.clash, seen.source, d.source, d.shown.label, d.shown.at, showNumber(seen.amount.value), showNumber(d.amount.value))));
    }
  }
  return out;
}

export const sourceProblems = (sources: readonly SourceDraft[]): DataProblem[] => [...sources.filter((s) => s.kind === 'table').flatMap(tableProblems), ...clashes(sources)];

// ---- sentences and workings ----

const YEAR = /(?<!\d)(?:19|20)\d{2}(?:\s*[-–/]\s*\d{2,4})?(?!\d|[.,]\d|\s*[%％])\s*年?/g;
const EN_FROM_TO = new RegExp(String.raw`\bfrom\s+(?:HK|US)?\$?\s*(${NUM})\s*(million|billion|thousand)?(?!\s*[%％\d])[^%.;]{0,40}?\bto\s+(?:HK|US)?\$?\s*(${NUM})\s*(million|billion|thousand)?(?!\s*[%％\d]|\s*per\s?cent)`, 'i');
const ZH_FROM_TO = new RegExp(String.raw`[由從][^0-9%％。；]{0,12}(${NUM})\s*(百萬|千萬|萬|億|千)?(?!\s*[%％\d])[^0-9%％。；]{0,16}[至到](?:約|的|\$|\s|港元|美元)*(${NUM})\s*(百萬|千萬|萬|億|千)?(?!\s*[%％\d])`);
/** (b − a) ÷ a × 100% = p% */
const WORKING = new RegExp(String.raw`(${NUM})\s*[−–-]\s*\$?(${NUM})\s*[)）]?\s*[÷/]\s*\$?(${NUM})\s*[)）]?\s*[×x*]\s*100\s*%?\s*=\s*([−–-]?)\s*(${NUM})\s*%`, 'gi');

const amount = (digits: string, scaleWord?: string): Amount => {
  const scale = SCALES[(scaleWord ?? '').toLowerCase()] ?? 1;
  return { value: valueOf(digits) * scale, half: halfOf(digits) * scale, percent: false, unit: '' };
};

/** "rose 15% from $320 to $368" and "(368 − 320) ÷ 320 × 100% = 15%", worked out again. */
export function wordProblems(texts: ReadonlyArray<{ where: string; text: BiDraft }>): DataProblem[] {
  const out = new Map<string, DataProblem>();
  const add = (where: string, words: BiDraft) => out.set(words.en, problem('percent', where, words));
  for (const { where, text } of texts) {
    for (const words of [text.en, text.zh]) {
      for (const m of words.matchAll(WORKING)) {
        const [b, a, base] = [valueOf(m[1].replace('$', '')), valueOf(m[2]), valueOf(m[3])];
        if (!base) continue;
        const real = ((b - a) / base) * 100;
        const stated = (m[4] ? -1 : 1) * valueOf(m[5]);
        if (Math.abs(real - stated) > halfOf(m[5]) + 1e-9) add(where, say(M.percentWorking, placeWords(where), showSigned(real), showSigned(stated)));
      }
      for (const raw of words.split(/(?<=[.!?;])\s+|[。；！？\n]/)) {
        const sentence = raw.replace(YEAR, ' ');
        const m = EN_FROM_TO.exec(sentence) ?? ZH_FROM_TO.exec(sentence);
        if (!m) continue;
        const rates = [...sentence.matchAll(new RegExp(String.raw`(${NUM})\s*(?:%|％)`, 'g'))];
        if (rates.length !== 1 || /percentage point|百分點/i.test(sentence)) continue;
        // One scale word may serve both: "from 2 to 3 million".
        const [a, b] = [amount(m[1], m[2] ?? m[4]), amount(m[3], m[4] ?? m[2])];
        const stated = valueOf(rates[0][1]);
        const half = halfOf(rates[0][1]);
        if (!changeFits(a, b, b.value < a.value ? -stated : stated, half)) add(where, say(M.percentWords, placeWords(where), showNumber(stated), showNumber(a.value), showNumber(b.value), changeOf(a, b)));
      }
    }
  }
  return [...out.values()];
}

// ---- the figure or sentence a part needs ----

/** Figures that are data (years aside), as `figuresIn` reads them. */
export const dataFigures = (text: BiDraft) => figuresIn(`${text.en} ${text.zh}`).filter((f) => !isYear(f));

// ---- what the Sources carry between them (k-1038) ----

/** Figures too few to tell a repeat from a coincidence. */
const REPEAT_FIGURES = 3;

/** Each table or chart whose every figure stands in another one too: [its letter, the other's]. Of two alike, the later. */
export function repeats(sources: readonly SourceDraft[]): Array<[string, string]> {
  const figures = sources.map((s) => {
    const texts = s.kind === 'table' ? s.table.slice(1).flatMap((r) => r.slice(1).map(side)) : s.kind === 'barChart' || s.kind === 'lineChart' ? s.chart.series.flatMap((x) => x.values.map(String)) : [];
    return new Set(texts.flatMap((t) => figuresIn(t).filter((f) => !isYear(f)).map((f) => f.raw)));
  });
  return sources.flatMap((s, i): Array<[string, string]> => {
    if (figures[i].size < REPEAT_FIGURES) return [];
    const other = sources.findIndex((_, j) => j !== i && [...figures[i]].every((n) => figures[j].has(n)) && (figures[j].size > figures[i].size || j < i));
    return other < 0 ? [] : [[s.letter, sources[other].letter]];
  });
}

const NET_EXPORTS = { en: /\bnet exports?\b|\bbalance of trade\b|\btrade (?:balance|surplus|deficit)\b/i, zh: /淨出口|出口淨值|貿易(?:差額|順差|逆差|盈餘|赤字)/ };
const CHANGED = { en: /\b(?:ris|rose|increas|fell|fall|decreas|higher|lower|improv|worsen|grew|grow|widen|narrow)/i, zh: /上升|增加|擴大|改善|下跌|下降|減少|收窄|惡化/ };
const IMPORTS = /\bimports?\b|\bnet exports?\b|\btrade (?:balance|surplus|deficit)\b|進口|入口|輸入|淨出口|貿易(?:差額|順差|逆差|盈餘|赤字)/i;

/** Says that net exports or the trade balance changed, of the data itself: it quotes a figure. "A depreciation raises net exports" is theory and needs none. */
export const saysNetExports = (text: BiDraft): boolean =>
  (['en', 'zh'] as const).some((s) => NET_EXPORTS[s].test(text[s]) && CHANGED[s].test(text[s]) && dataFigures({ en: '', zh: '', [s]: text[s] }).length > 0);

/** Whether a Source gives a figure for imports, or for the balance itself: a row, a column or a series of them, or a sentence with both. */
export function statesImports(sources: readonly SourceDraft[]): boolean {
  const named = (t: BiDraft) => IMPORTS.test(`${t.en} ${t.zh}`);
  const said = (t: BiDraft) => `${t.en}\n${t.zh}`.split(/[\n。；;]|(?<=\D)\.(?=\s|$)/).some((x) => IMPORTS.test(x) && dataFigures({ en: x, zh: '' }).length > 0);
  return sources.some((s) => {
    if (s.kind === 'table') return named(s.caption) || (s.table[0] ?? []).some(named) || s.table.some((r) => r[0] && named(r[0]));
    if (s.kind === 'barChart' || s.kind === 'lineChart') return [s.caption, s.chart.yTitle, ...s.chart.categories, ...s.chart.series.map((x) => x.label)].some(named);
    return s.kind === 'text' ? s.paragraphs.some(said) : s.views.some((v) => said(v.says));
  });
}
