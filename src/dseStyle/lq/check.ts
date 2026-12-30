import { checkDseStyle, type StyleFinding, type StyleFindingId, type StyleSide, type StyleText } from '../check';
import { commandsOf, plainOf, pointsAsked } from './commands';
import { LQ_BAND_MIN_PARTS, LQ_STYLE } from './data';

/**
 * The deterministic half of the HKDSE Paper 2 long-question house style (k-0837): the rules of
 * `profile.ts:LQ_STYLE_PROFILE` a program can check. A port of the dse-econ-wording skill's
 * `check_lq` (0.2.1), pinned to it by `lqCases.json` (`lqCheck.test.ts`). Findings are notes to
 * read, never a block (k-0531: the teacher decides).
 *
 * Input is the skill's model of a long question, plain text per side with `**bold**`: stem blocks
 * (texts, and table rows as "a | b"), then the parts in paper order with labels "a", "b(i)", "(i)";
 * a part with sub-parts only leads in. A table inside a part is read like a stem's for the words of
 * the paper, never for the part's command or points (k-1198). `adapt.ts` turns an editor question into it.
 */

export interface LqStylePart {
  /** "a", "b", "b(i)", "(i)": the skill's form (`showLabel` prints "(b)(i)"). */
  label: string;
  /** The part's marks; null when it has none (a part that only leads into (i), (ii) has none). */
  marks: number | null;
  /** The part's own words, its paragraphs joined: what its command and points are read from (never a table's). */
  text: StyleText;
  /** Its paragraphs and tables in paper order, when it has a table; absent = `text` is all of it. */
  blocks?: readonly LqStyleBlock[];
}

export type LqStyleBlock = { text: StyleText } | { lines: Readonly<Partial<Record<StyleSide, readonly string[]>>> };

export interface LqStyleQuestion {
  /** The languages the question has. */
  sides: readonly StyleSide[];
  /** The printed total, or the marks of a question with no parts; null when none. */
  marks: number | null;
  blocks: readonly LqStyleBlock[];
  parts: readonly LqStylePart[];
}

export type LqFindingId =
  | 'lq.marksMissing'
  | 'lq.marksTotal'
  | 'lq.labelOrder'
  | 'lq.noCommand'
  | 'lq.commandMarks'
  | 'lq.countMarks'
  | 'lq.never'
  | 'lq.explainCue'
  | 'lq.quotes';

export interface LqStyleFinding {
  id: LqFindingId | StyleFindingId;
  params?: Readonly<Record<string, string | number>>;
}

/** The MC check's rules that hold for any HKDSE text, so they run on long questions too. */
export const LQ_FROM_MC: readonly StyleFindingId[] = ['style.thousandsComma', 'style.zhPunctuation', 'style.zhSimplified', 'style.zhMoney', 'style.contraction', 'style.spelling'];

const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii'];

/** "b(i)" → "(b)(i)"; "a" → "(a)"; "(i)" stays. */
export const showLabel = (label: string): string => label.replace(/^([a-h])/, '($1)');

/** The parts that carry marks: those with no sub-part under them. */
export function leafParts(q: LqStyleQuestion): LqStylePart[] {
  const labels = q.parts.map((p) => p.label);
  return q.parts.filter((p) => !labels.some((o) => o !== p.label && o.startsWith(`${p.label}(`)));
}

const sideText = (t: StyleText | undefined, side: StyleSide): string => t?.[side] ?? '';

/** Every text in one language, in paper order (table rows as "a | b"). */
export function allTexts(q: LqStyleQuestion, side: StyleSide): string[] {
  const blockTexts = (b: LqStyleBlock): readonly string[] => ('text' in b ? [sideText(b.text, side)] : (b.lines[side] ?? []));
  return [...q.blocks, ...q.parts.flatMap((p) => p.blocks ?? [{ text: p.text }])].flatMap(blockTexts).filter(Boolean);
}

const stemTexts = (q: LqStyleQuestion, side: StyleSide): string[] => q.blocks.flatMap((b) => ('text' in b ? [sideText(b.text, side)] : []));

function labelKey(label: string): [string, number] | null {
  const m = /^([a-h]?)(?:\(([ivx]+)\))?$/.exec(label);
  if (!m) return null;
  const roman = m[2] ? ROMAN.indexOf(m[2]) + 1 : 0;
  return [m[1], roman];
}

/** (a), (b), (c) … and under each (i), (ii) … with nothing skipped. */
export function labelsInOrder(labels: readonly string[]): boolean {
  let lastLetter = '';
  let lastRoman = 0;
  for (const label of labels) {
    const k = labelKey(label);
    if (!k) return false;
    const [letter, roman] = k;
    if (letter !== lastLetter) {
      const want = lastLetter ? String.fromCharCode(lastLetter.charCodeAt(0) + 1) : 'a';
      if (letter && letter !== want) return false;
      lastLetter = letter;
      lastRoman = 0;
    }
    if (roman) {
      if (roman !== lastRoman + 1) return false;
      lastRoman = roman;
    } else if (letter === lastLetter && lastRoman && label === letter) {
      return false;
    }
  }
  return true;
}

/** The command a leaf part carries out: its own first instruction, else its parent part's, else the stem's last. */
export function partCommand(q: LqStyleQuestion, part: LqStylePart | null, side: StyleSide): string | null {
  if (part) {
    const own = commandsOf(sideText(part.text, side), side);
    if (own.length) return own[0];
    const parent = part.label.includes('(') ? q.parts.find((p) => p.label === part.label.slice(0, 1)) : undefined;
    if (parent) {
      const up = commandsOf(sideText(parent.text, side), side);
      if (up.length) return up[0];
    }
  }
  const stem = stemTexts(q, side).flatMap((t) => commandsOf(t, side));
  return stem.length ? stem[stem.length - 1] : null;
}

/** Each leaf part (or a question with no parts): an instruction, marks in its command's band, at least a mark a point asked. */
function commandFindings(q: LqStyleQuestion): LqStyleFinding[] {
  const leaves: Array<[LqStylePart | null, number | null, string]> = leafParts(q).map((p) => [p, p.marks, showLabel(p.label)]);
  if (!leaves.length) leaves.push([null, q.marks, '—']);
  const sideOfQ: StyleSide = q.sides.includes('en') ? 'en' : (q.sides[0] ?? 'en');
  const noCommand: string[] = [];
  const bands: Array<Record<string, string | number>> = [];
  const points: Array<Record<string, string | number>> = [];
  for (const [part, marks, label] of leaves) {
    const side: StyleSide =
      part === null || sideText(part.text, sideOfQ).trim() ? sideOfQ : (q.sides.find((s) => sideText(part.text, s).trim()) ?? sideOfQ);
    const c = partCommand(q, part, side);
    if (c === null) {
      noCommand.push(label);
      continue;
    }
    const info = LQ_STYLE.commands[c];
    if (marks !== null && info && info.n[0] >= LQ_BAND_MIN_PARTS && !(info.range[0] <= marks && marks <= info.range[1])) {
      bands.push({ label, command: c, marks, low: info.range[0], high: info.range[1], median: info.median });
    }
    const text = part ? sideText(part.text, side) : stemTexts(q, side).join(' ');
    const n = pointsAsked(text, side);
    if (marks !== null && n > marks) points.push({ label, points: n, marks });
  }
  const out: LqStyleFinding[] = [];
  if (noCommand.length) out.push({ id: 'lq.noCommand', params: { label: noCommand.join(' ') } });
  out.push(...bands.slice(0, 1).map((params) => ({ id: 'lq.commandMarks' as const, params })));
  out.push(...points.slice(0, 1).map((params) => ({ id: 'lq.countMarks' as const, params })));
  return out;
}

const escapeRx = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** House-style findings for one long question: the MC rules that hold for any text, then the long-question ones. */
export function checkLqStyle(q: LqStyleQuestion): LqStyleFinding[] {
  const stem = { en: allTexts(q, 'en').join('\n'), zh: allTexts(q, 'zh').join('\n') };
  const found: LqStyleFinding[] = checkDseStyle({ stem, statements: [], options: [] }, q.sides).filter((f: StyleFinding) => LQ_FROM_MC.includes(f.id));
  const leaves = leafParts(q);
  if (!q.parts.length && q.marks === null) found.push({ id: 'lq.marksMissing', params: { label: '—' } });
  const missing = leaves.filter((p) => p.marks === null).map((p) => showLabel(p.label));
  if (missing.length) found.push({ id: 'lq.marksMissing', params: { label: missing.join(' ') } });
  const sum = leaves.reduce((n, p) => n + (p.marks ?? 0), 0);
  if (q.parts.length && q.marks !== null && !missing.length && sum !== q.marks) found.push({ id: 'lq.marksTotal', params: { total: q.marks, sum } });
  if (q.parts.length && !labelsInOrder(q.parts.map((p) => p.label))) {
    found.push({ id: 'lq.labelOrder', params: { labels: q.parts.map((p) => showLabel(p.label)).join(' ') } });
  }
  found.push(...commandFindings(q));

  const texts = q.sides.map((side) => [side, plainOf(allTexts(q, side).join('\n'))] as const);
  for (const [side, flat] of texts) {
    const hit = side === 'en' ? LQ_STYLE.neverEn.find((w) => new RegExp(`\\b${escapeRx(w)}\\b`, 'i').test(flat)) : LQ_STYLE.neverZh.find((w) => flat.includes(w));
    if (hit) {
      found.push({ id: 'lq.never', params: { side, example: hit } });
      break;
    }
  }
  for (const [side, flat] of texts) {
    const m = side === 'en' ? /\?\s*(Explain\s*\.)/.exec(flat) : /試加以?解釋/.exec(flat);
    if (m) {
      found.push({ id: 'lq.explainCue', params: { side, example: side === 'en' ? m[1] : m[0], paper: side === 'en' ? 'Explain your answer.' : '解釋你的答案' } });
      break;
    }
  }
  for (const [side, flat] of texts) {
    if ((side === 'en' ? /“[^”\n]{8,}”|"[^"\n]{8,}"/ : /“[^”\n]+”|"[^"\n]+"/).test(flat)) {
      found.push({ id: 'lq.quotes', params: { side, quotes: side } });
      break;
    }
  }
  return found;
}
