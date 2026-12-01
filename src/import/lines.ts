/**
 * Raw reader lines → `SourceLine`s: the label, trailing marks and table cells split off,
 * and rows that carry several items ("A.⇥…⇥B.⇥…", "A. B. C. D. text") split into
 * one line per item, so detectors never see where a line came from.
 */
import { normalizeRuns, sliceRichText } from '@/model/text';
import type { InlineRun } from '@/model/types';
import { bareOptionLetter, labelLevel, parseLabel, trailingMarks, type ParsedLabel } from './labels';
import { fold, labelZone } from './normalize';
import type { RawLine, RawRun } from './readPlain';
import type { Family, SourceLine } from './types';

const plainOf = (runs: readonly InlineRun[]) => runs.map((r) => r.text).join('');

/** Drop the reader-only `highlight` attribute. */
const clean = (runs: readonly RawRun[]): InlineRun[] =>
  runs.map((run) => {
    const { highlight: _h, ...rest } = run;
    void _h;
    return rest;
  });

function trimRuns(runs: InlineRun[]): InlineRun[] {
  const text = plainOf(runs);
  const start = text.length - text.trimStart().length;
  const end = text.trimEnd().length;
  return normalizeRuns(sliceRichText(runs, start, end));
}

interface Piece {
  runs: RawRun[];
  depth: number;
  listLabel?: string;
  clump?: { family: Family; values: number[] };
  /** A table row's text: a bullet at its start begins the first cell's list, not a label (k-0661). */
  inTable?: boolean;
}

// ---- several items on one line ----

type Token = { value: number; start: number; end: number };

/** Option letters standing alone in the line: "A." "(A)" "A)" or a letter between TABs. */
function optionTokens(text: string): Token[] {
  const folded = fold(text);
  const tokens: Token[] = [];
  // The last form: "A.E1 B.E2", no space typed after the letter (k-0655); a row splits only when its letters ascend.
  const re = /(?<=^|[\t ])(?:\(([A-H])\)|([A-H])[.)．](?=[\t ]|$)|([A-H])(?=\t)|([A-H])\.(?=[A-Z(㐀-鿿])(?![A-Z]\.))/g;
  for (let m = re.exec(folded); m; m = re.exec(folded)) {
    const letter = m[1] ?? m[2] ?? m[3] ?? m[4];
    tokens.push({ value: letter.charCodeAt(0) - 64, start: m.index, end: m.index + m[0].length });
  }
  return tokens;
}

function statementTokens(text: string): Token[] {
  const folded = fold(text);
  const tokens: Token[] = [];
  const re = /(?<=^|[\t ])\((\d)\)(?=[\t ]|$)/g;
  for (let m = re.exec(folded); m; m = re.exec(folded)) tokens.push({ value: +m[1], start: m.index, end: m.index + m[0].length });
  return tokens;
}

/** The longest group of ≥2 tokens with only whitespace between them. */
function clumpOf(text: string, tokens: Token[]): Token[] {
  let best: Token[] = [];
  let group: Token[] = [];
  for (const token of tokens) {
    const prev = group[group.length - 1];
    if (prev && text.slice(prev.end, token.start).trim() === '') group.push(token);
    else group = [token];
    if (group.length > best.length) best = [...group];
  }
  return best.length >= 2 ? best : [];
}

/**
 * Split a line that holds several items. A row ("A.⇥x⇥B.⇥y", Word's option table) splits
 * at each letter; a clump of detached letters ("A. B. C. D. text", a PDF copy) becomes
 * one line carrying the letters, with any text before it on a line of its own.
 */
function splitItems(piece: Piece): Piece[] {
  const text = plainOf(piece.runs);
  const lead = text.length - text.trimStart().length;
  const options = optionTokens(text);
  const sub = (from: number, to: number) => sliceRichText(piece.runs, from, to) as RawRun[];

  const clump = clumpOf(text, options);
  if (clump.length) {
    const first = clump[0];
    const last = clump[clump.length - 1];
    const before = text.slice(lead, first.start).trim();
    const out: Piece[] = [];
    if (before) out.push({ runs: sub(lead, first.start), depth: piece.depth, listLabel: piece.listLabel });
    out.push({
      runs: sub(last.end, text.length),
      depth: piece.depth,
      ...(before || !piece.listLabel ? {} : { listLabel: piece.listLabel }),
      clump: { family: 'A.', values: clump.map((t) => t.value) },
    });
    return out;
  }

  if (options.length >= 2) {
    const ascending = options.every((t, k) => k === 0 || t.value === options[k - 1].value + 1);
    const separated = options.every((t, k) => k === 0 || /(\t| {2,})$/.test(text.slice(0, t.start)));
    const atStart = options[0].start === lead;
    if (ascending && atStart && (separated || (options.length >= 3 && options[0].value === 1))) {
      return options.map((t, k) => ({ runs: sub(t.start, options[k + 1]?.start ?? text.length), depth: piece.depth }));
    }
  }

  const statements = statementTokens(text);
  const sclump = clumpOf(text, statements);
  if (sclump.length && sclump[0].start === lead) {
    const last = sclump[sclump.length - 1];
    return [{ runs: sub(last.end, text.length), depth: piece.depth, clump: { family: '(n)', values: sclump.map((t) => t.value) } }];
  }
  return [piece];
}

// ---- one line ----

const LOWER: ReadonlySet<string> = new Set(['part', 'subpart']);

function emphasisOf(runs: readonly RawRun[], text: string): SourceLine['emphasis'] {
  const inked = runs.filter((r) => r.text.trim() !== '');
  if (!inked.length) return undefined;
  if (/^\*\s*\S|\S\s*\*$/.test(text) && !/^\*\*|\*\*$/.test(text)) return 'star';
  if (inked.every((r) => r.highlight)) return 'highlight';
  if (inked.every((r) => r.bold)) return 'bold';
  const color = inked[0].color;
  if (color && inked.every((r) => r.color === color)) return 'color';
  return undefined;
}

function toLines(piece: Piece, base: Omit<SourceLine, 'i' | 'runs' | 'text' | 'raw' | 'depth'>, out: SourceLine[]): void {
  const full = piece.runs;
  const text = plainOf(full);
  const clumpText = piece.clump?.values.map((v) => (piece.clump!.family === '(n)' ? `(${v})` : `${String.fromCharCode(64 + v)}.`)).join(' ');
  const raw = piece.listLabel ? `${piece.listLabel}\t${text}` : clumpText ? `${clumpText} ${text}` : text;
  const tabs = /^\t*/.exec(text)![0].length;
  const spaces = tabs ? 0 : /^ */.exec(text)![0].length;
  const depth = piece.depth >= 0 ? piece.depth : tabs || Math.floor(spaces / 4);
  const start = text.length - text.trimStart().length;
  const line: SourceLine = { ...base, i: 0, runs: [], text: '', raw, depth };
  if (piece.clump) line.clump = piece.clump;

  if (text.trim() === '' && !piece.listLabel && !piece.clump) {
    if (text.includes('\t')) line.tabOnly = true;
    else line.blank = true;
    out.push(line);
    return;
  }

  // The label: from list numbering, or typed at the start.
  let bodyStart = start;
  let label: ParsedLabel | null = null;
  // "*C. text": a teacher's star on the answer, before the label.
  const star = !piece.listLabel && !piece.clump ? /^\*\s*/.exec(text.slice(start)) : null;
  const labelAt = star && parseLabel(labelZone(text.slice(start + star[0].length))) ? start + star[0].length : start;
  if (piece.listLabel) {
    label = parseLabel(labelZone(`${piece.listLabel} `));
    line.labelSource = 'list';
    line.label = piece.listLabel;
    line.labelRuns = [{ text: `${piece.listLabel} ` }];
  } else if (!piece.clump) {
    label = parseLabel(labelZone(text.slice(labelAt)));
    if (label?.family === 'bullet' && piece.inTable) label = null;
    if (label) {
      line.label = text.slice(labelAt, labelAt + label.text.length);
      line.labelRuns = clean(sliceRichText(full, labelAt, labelAt + label.length) as RawRun[]).map((r) => ({ ...r, text: r.text.replace(/\s+/g, ' ') }));
      line.labelSource = 'text';
      bodyStart = labelAt + label.length;
    }
  }
  if (label) line.labelInfo = { family: label.family, value: label.value, ...(label.alt ? { alt: label.alt } : {}) };

  // "1.⇥(a)⇥text" / "(a)⇥(i)⇥text": a lower level on the same line gets its own line.
  if (label && (labelLevel(label.family) === 'question' || labelLevel(label.family) === 'part')) {
    const rest = text.slice(bodyStart);
    const inner = parseLabel(labelZone(rest));
    const innerLevel = inner && labelLevel(inner.family);
    if (inner && innerLevel && LOWER.has(innerLevel) && innerLevel !== labelLevel(label.family) && rest.slice(inner.length).trim() !== '') {
      out.push({ ...line, runs: [], text: '', raw: text.slice(0, bodyStart) });
      toLines({ runs: sliceRichText(full, bodyStart, text.length) as RawRun[], depth: depth + 1 }, base, out);
      return;
    }
  }

  // Trailing marks, possibly twice ("(4 marks)⇥(3 marks)": the first is the stray).
  let bodyEnd = text.length;
  const found = trailingMarks(text.slice(bodyStart, bodyEnd));
  if (found) {
    line.trailingMarks = found.marks;
    line.marksStyle = found.style;
    bodyEnd = bodyStart + found.at;
    const again = trailingMarks(text.slice(bodyStart, bodyEnd));
    if (again && text.slice(bodyStart, bodyStart + again.at).trim() !== '') {
      line.extraMarks = again.marks;
      bodyEnd = bodyStart + again.at;
    } else if (again) {
      line.extraMarks = line.trailingMarks;
      line.trailingMarks = again.marks;
      bodyEnd = bodyStart + again.at;
    }
  }

  const bodyRaw = sliceRichText(full, bodyStart, bodyEnd) as RawRun[];
  let body = trimRuns(clean(bodyRaw));
  const bodyText = plainOf(body);
  line.emphasis = labelAt !== start ? 'star' : emphasisOf(bodyRaw, bodyText.trim());
  if (!line.emphasis) delete line.emphasis;
  if (line.emphasis === 'star') {
    body = trimRuns(normalizeRuns(body.map((r) => ({ ...r, text: r.text.replace(/^\s*\*\s*|\s*\*\s*$/g, '') }))));
  }

  // Table cells: TABs inside the body, or wide space gaps from a layout copy. The body keeps
  // its tabs, for a line that turns out not to be a table (`tabbed`).
  const cellText = plainOf(body);
  const tabCells = cellText.split('\t');
  const gapCells = cellText.split(/ {3,}/);
  const cutAt = tabCells.filter((c) => c.trim()).length >= 2 ? '\t' : gapCells.filter((c) => c.trim()).length >= 2 ? / {3,}/g : null;
  if (cutAt) {
    const cells: InlineRun[][] = [];
    let from = 0;
    const re = cutAt === '\t' ? /\t/g : (cutAt as RegExp);
    for (let m = re.exec(cellText); m; m = re.exec(cellText)) {
      cells.push(trimRuns(sliceRichText(body, from, m.index)));
      from = m.index + m[0].length;
    }
    cells.push(trimRuns(sliceRichText(body, from, cellText.length)));
    while (cells.length && !plainOf(cells[cells.length - 1]).trim()) cells.pop();
    if (cells.filter((c) => plainOf(c).trim()).length >= 2 && !typedLayout(body, cells)) {
      line.cells = cells;
      if (cutAt === '\t') line.tabbed = true;
    }
  }

  line.runs = body;
  line.text = plainOf(body).trim();
  out.push(line);
}

const LONE_PUNCT = /^[.,;:!?。，；：！？、）)」』…]+$/;
const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;
const isProseCell = (text: string) => (text.length >= 40 && wordCount(text) >= 7) || (text.match(/[\u3400-\u9fff]/g) ?? []).length >= 20;
const isSentence = (text: string) => /[.!?。！？]["”’)）]?$/.test(text) && (wordCount(text) >= 4 || (text.match(/[\u3400-\u9fff]/g) ?? []).length >= 6);

/**
 * Typed TABs (or wide gaps) that lay a sentence out rather than cut a row of figures
 * (k-0491): an underlined gap (a blank to fill, "the old system is ⇥ and …"), a cell that
 * is only the sentence's closing stop, a passage after a "label:" ("Tom: ⇥ I love
 * apples…", a dialogue), or nothing but whole sentences side by side. Such a line keeps
 * its TABs as typed and is never a table row.
 */
function typedLayout(body: readonly InlineRun[], cells: readonly InlineRun[][]): boolean {
  if (body.some((run) => run.underline && /\t| {3,}/.test(run.text))) return true;
  const texts = cells.map((c) => plainOf(c).trim()).filter(Boolean);
  if (texts.some((t) => LONE_PUNCT.test(t))) return true;
  if (/[:：]$/.test(texts[0]) && isProseCell(texts[texts.length - 1])) return true;
  // "Issue 2:   The fare level of the new railway": a short "Name:" and words, a list (k-0661).
  if (texts.length === 2 && /^\S+(?:\s+\S+){0,2}\s*[:：]$/.test(texts[0]) && wordCount(texts[1]) >= 3 && !/^[\d$%.,\s()-]+$/.test(texts[1])) return true;
  return texts.every((t) => isSentence(t) || isProseCell(t)) && texts.some(isSentence);
}

/** Every raw line to one or more source lines, numbered in order. */
export function toSourceLines(raw: readonly RawLine[]): SourceLine[] {
  const out: SourceLine[] = [];
  for (const [k, line] of raw.entries()) {
    const base = {
      ...(line.pageBreak ? { pageBreak: true } : {}),
      ...(line.page !== undefined ? { page: line.page, x: line.x, y: line.y, ...(line.right !== undefined ? { right: line.right } : {}) } : {}),
    };
    if (line.image) {
      out.push({ ...base, i: 0, runs: [], text: '', raw: '', depth: 0, image: line.image });
      continue;
    }
    const depth = line.listDepth ?? line.marginDepth ?? -1;
    // An unreadable list label (a symbol, "1.1") stays in the text.
    const listLabel = line.listLabel && parseLabel(labelZone(`${line.listLabel} `)) ? line.listLabel : undefined;
    const runs: RawRun[] = line.listLabel && !listLabel ? [{ text: `${line.listLabel} ` }, ...line.runs] : line.runs;
    const bulletRow = !!line.tableRow && !listLabel && /^\s*[•●▪◦·∙]/.test(plainOf(runs));
    const pieces = bulletRow ? [{ runs, depth, inTable: true }] : listLabel && !/\t/.test(plainOf(runs)) ? [{ runs, depth, listLabel }] : splitItems({ runs, depth, listLabel });
    const next = raw[k + 1];
    for (let p = 0; p < pieces.length; p++) {
      const piece = pieces[p];
      const before = out.length;
      toLines(piece, base, out);
      const rest = out.length === before + 1 ? embeddedOption(piece, out, next) : null;
      if (rest) {
        out.length = before;
        pieces.splice(p, 1, ...rest);
        p--;
        continue;
      }
      // A table row the reader saw as cells keeps them (empty ones too) unless it split into items.
      // A row of a `.docx` table keeps them with one filled cell too ("" | "$ billion"), when
      // the table is one of data (k-0491).
      if (line.cells && pieces.length === 1 && out.length === before + 1) {
        const row = line.tableRow;
        if (row) out[before].tableRow = row;
        const cells = line.cells.map((c) => trimRuns(clean(c)));
        const filled = cells.filter((c) => plainOf(c).trim()).length;
        const sparse = !!row?.table.dense && (filled >= 1 || row.cells.some((c) => c.image)) && out[before].trailingMarks === undefined;
        // A PDF row cut only by its gaps that reads as laid-out text ("Issue 2:   The fare level…")
        // stays text; ruled rows (`tableRow`) are a table whatever they hold (k-0661).
        const laidOut = line.page !== undefined && !row && typedLayout(out[before].runs, cells);
        if (!out[before].labelInfo && !laidOut && (filled >= 2 || sparse)) {
          out[before].cells = cells;
          delete out[before].tabbed;
        }
      }
    }
  }
  return labelBareNumbers(labelBareOptions(out)).map((line, i) => ({ ...line, i }));
}

// ---- a question number typed with no dot ----

const BARE_NUMBER = /^(\d{1,3})[ \t]+(?=[A-Z(“"‘'])/;

/**
 * "29 Suppose…" after "28." (k-0655): a question number that lost its dot. It must be the next
 * number after the last question, the next numbered question after it must fit (counting other
 * such lines between), and on a PDF page it must start where the other numbers start. A figure
 * in prose or a table row has no such place. OCR drops dots at random on a faint scan.
 */
function labelBareNumbers(lines: SourceLine[]): SourceLine[] {
  const isQuestion = (l: SourceLine) => !!l.labelInfo && labelLevel(l.labelInfo.family) === 'question';
  if (lines.filter(isQuestion).length < 2) return lines;
  const bareOf = (line: SourceLine) => {
    if (line.labelInfo || line.clump || line.cells || line.blank || line.tabOnly || line.image) return null;
    const m = BARE_NUMBER.exec(plainOf(line.runs));
    return m ? { value: +m[1], length: m[0].length } : null;
  };
  const out = [...lines];
  let last: { value: number; family: Family; x?: number } | undefined;
  lines.forEach((line, k) => {
    if (isQuestion(line)) {
      last = { value: line.labelInfo!.value, family: line.labelInfo!.family, x: line.x };
      return;
    }
    const bare = bareOf(line);
    if (!bare || !last || bare.value !== last.value + 1) return;
    if (line.x !== undefined && last.x !== undefined && Math.abs(line.x - last.x) > 12) return;
    // The next numbered question must follow on: w, with only bare numbers v+1 … w-1 between.
    let want = bare.value + 1;
    let fits = false;
    for (let j = k + 1; j < lines.length; j++) {
      if (isQuestion(lines[j])) {
        fits = lines[j].labelInfo!.value === want;
        break;
      }
      if (bareOf(lines[j])?.value === want) want++;
    }
    if (!fits) return;
    const whole = plainOf(line.runs);
    const label = whole.slice(0, bare.length).trim();
    const body = trimRuns(sliceRichText(line.runs, bare.length, whole.length));
    out[k] = { ...line, label, labelRuns: [{ text: `${label} ` }], labelInfo: { family: last.family, value: bare.value }, labelSource: 'text' as const, runs: body, text: plainOf(body).trim() };
    last = { value: bare.value, family: last.family, x: line.x };
  });
  return out;
}

// ---- an option label a word space from the one before ----

const OPTION_TOKEN: Partial<Record<Family, (letter: string) => RegExp>> = {
  'A.': (l) => new RegExp(`(?<=[\\t ])${l}[.．](?=[\\t ])`),
  'A)': (l) => new RegExp(`(?<=[\\t ])${l}\\)(?=[\\t ])`),
  '(A)': (l) => new RegExp(`(?<=[\\t ])\\(${l}\\)(?=[\\t ])`),
};

/**
 * "C. (1) and (3) only D. (1), (2) and (3)": the next option set only a word space after
 * this one's text. Split at the next letter in this line's style when the run starts at A
 * (the options just above lead up to this one, or this is A and the next line is C) and
 * nothing below already carries that letter. "U.S. A …" or "Plan A. B …" never fits.
 */
function embeddedOption(piece: Piece, out: readonly SourceLine[], next: RawLine | undefined): Piece[] | null {
  const line = out[out.length - 1];
  const info = line.labelInfo;
  const token = info && OPTION_TOKEN[info.family];
  if (!info || !token || line.cells || labelLevel(info.family) !== 'option') return null;
  const nextLabel = next && !next.image ? parseLabel(labelZone(plainOf(next.runs).trimStart())) : null;
  const nextValue = nextLabel?.family === info.family ? nextLabel.value : undefined;
  if (nextValue === info.value + 1) return null;
  let want = info.value - 1;
  for (let j = out.length - 2; j >= 0 && want >= 1; j--) {
    if (out[j].blank) continue;
    if (out[j].labelInfo?.family !== info.family || out[j].labelInfo?.value !== want) break;
    want--;
  }
  if (info.value === 1 ? nextValue !== 3 : want !== 0) return null;
  const text = plainOf(piece.runs);
  const lead = text.length - text.trimStart().length;
  const m = token(String.fromCharCode(65 + info.value)).exec(fold(text).slice(lead + 1));
  if (!m) return null;
  const at = lead + 1 + m.index;
  if (!text.slice(lead, at).trim() || !text.slice(at + m[0].length).trim()) return null;
  const sub = (from: number, to: number) => sliceRichText(piece.runs, from, to) as RawRun[];
  return [
    { runs: sub(0, at), depth: piece.depth, ...(piece.listLabel ? { listLabel: piece.listLabel } : {}) },
    { runs: sub(at, text.length), depth: piece.depth },
  ];
}

// ---- an option label that lost its dot ----

const optionLabel = (line: SourceLine | undefined) => (line?.labelInfo && labelLevel(line.labelInfo.family) === 'option' ? line.labelInfo : undefined);

/**
 * "A. …", "B (1) and (4) only", "C. …", "D. …": a bare letter is an option when it stands in
 * a run of lines that goes A, B, C, D in order (blank lines between allowed), and the run's
 * labelled lines are of one family. Any mix of bare and dotted letters (OCR drops dots at
 * random, k-0655), but the whole run from A. A capital letter in prose has no such run.
 */
function labelBareOptions(lines: SourceLine[]): SourceLine[] {
  type Item = { k: number; value: number; family?: Family; bare?: { length: number; whole: string; cellLetter: boolean } };
  const itemOf = (line: SourceLine, k: number): Item | null => {
    const info = optionLabel(line);
    if (info) return { k, value: info.value, family: info.family };
    if (line.labelInfo || line.clump || line.blank || line.tabOnly || line.image) return null;
    // "A⇥the dividend…" (k-0655): the letter set apart reads as a first cell.
    const cellLetter = !!line.cells && line.cells.length >= 2 && /^[A-H]$/.test(plainOf(line.cells[0]).trim());
    if (line.cells && !cellLetter) return null;
    const whole = cellLetter ? `${plainOf(line.cells![0]).trim()} ${line.cells!.slice(1).map((c) => plainOf(c).trim()).join(' ')}` : plainOf(line.runs);
    const bare = bareOptionLetter(whole);
    return bare ? { k, value: bare.value, bare: { length: bare.length, whole, cellLetter } } : null;
  };
  const out = [...lines];
  let run: Item[] = [];
  const settle = () => {
    const labelled = run.filter((it) => it.family);
    const family = labelled[0]?.family ?? 'A.';
    const ok = run.length >= 4 && run[0].value === 1 && run.some((it) => it.bare) && labelled.every((it) => it.family === family);
    if (ok) {
      for (const it of run) {
        if (!it.bare) continue;
        const line = lines[it.k];
        const { whole, cellLetter, length } = it.bare;
        const body = cellLetter ? trimRuns(normalizeRuns(line.cells!.slice(1).flatMap((c, j) => (j ? [{ text: ' ' }, ...c] : c)))) : trimRuns(sliceRichText(line.runs, length, whole.length));
        const letter = whole[0];
        const { cells: _cells, tabbed: _tabbed, ...rest } = line;
        void _cells;
        void _tabbed;
        out[it.k] = { ...rest, label: letter, labelRuns: [{ text: `${letter} ` }], labelInfo: { family, value: it.value }, labelSource: 'text' as const, runs: body, text: plainOf(body).trim() };
      }
    }
    run = [];
  };
  lines.forEach((line, k) => {
    if (line.blank) return;
    const it = itemOf(line, k);
    if (it && run.length && it.value === run[run.length - 1].value + 1) run.push(it);
    else {
      settle();
      if (it) run = [it];
    }
  });
  settle();
  return out;
}
