import { computeNumbering } from '@/model/numbering';
import { areBlocksEmpty, isBiTextEmpty, plain } from '@/model/text';
import type { BiText, ContentBlock, McqQuestion, Question, Worksheet } from '@/model/types';
import { keepsOptionOrder, optionStaysPut } from '@/registry/mcq';
import { namesOptions, remapLetters } from './letters';

/**
 * Balance answer key (k-0802, user u-kxaz → u-npsm): one paper, its MC options reordered in
 * place so the keys spread about evenly over A–D, with no letter more than `MAX_RUN` times
 * in a row, moving as few questions as that takes. Not paper versions (`model/versions.ts`,
 * which derive orders and store none): this changes the authored order, once, as one commit.
 *
 * - **What moves.** A question that moves swaps exactly two options: the key's and the one
 *   at the letter it goes to. Every other option keeps its letter. Rationales ride on their
 *   option; the explanation's and rationales' option letters are remapped (`letters.ts`),
 *   unsure ones left alone and reported.
 * - **What is held.** Anything whose order means something or that names its own letters:
 *   statement ladders and combination options (`keepsOptionOrder`), numbers in order,
 *   All/None of the above or "Both A and B" (`optionStaysPut`), a pinned key, empty options
 *   (printed in a picture), a stem or option naming option letters, no key, or a different
 *   number of options from the paper's usual.
 * - **How.** An exact search over the MC questions in paper order (`solve`): spread first,
 *   then runs, then fewest moves, ties broken by `seed` so another seed gives another plan
 *   that is just as good. Same paper + same seed = same plan, so the preview is what lands.
 */

export const MAX_RUN = 3;

export type HoldReason =
  | 'noKey'
  | 'statements'
  | 'ordered'
  | 'positional'
  | 'pinned'
  | 'emptyOptions'
  | 'namesLetters'
  | 'optionCount';

export interface BalanceQuestion {
  questionId: string;
  /** Its printed number. */
  number: number;
}

export interface BalanceMove extends BalanceQuestion {
  from: number;
  to: number;
  /** How many option letters in the explanation and rationales are rewritten. */
  remapped: number;
  /** Letter mentions that might be labels on a figure, left as they were ("point A"). */
  unsure: string[];
}

export interface HeldQuestion extends BalanceQuestion {
  reason: HoldReason;
}

export interface BalancePlan {
  /** How many letters the paper's MC questions have (A–D = 4). */
  letters: number;
  /** Keys per letter now, over every keyed MC question with the usual number of options. */
  before: number[];
  after: number[];
  longestRunBefore: number;
  longestRunAfter: number;
  moves: BalanceMove[];
  held: HeldQuestion[];
  seed: number;
}

interface Entry extends BalanceQuestion {
  question: McqQuestion;
  from: number;
  /** Letters it may take; `[from]` when held. */
  allowed: number[];
  held?: HoldReason;
}

const NUMBER = /[-−]?\d[\d,]*(?:\.\d+)?/;

function firstNumber(text: BiText): number | undefined {
  for (const side of [plain(text.en), plain(text.zh)]) {
    const match = NUMBER.exec(side.replace(/(\d)[  ](?=\d{3}\b)/g, '$1'));
    if (match) return Number(match[0].replace(/,/g, '').replace('−', '-'));
  }
  return undefined;
}

/** Options that are numbers in ascending or descending order ($5, $10, $15, $20). */
export function numbersInOrder(question: McqQuestion): boolean {
  const values = question.options.map((option) => firstNumber(option.text));
  if (values.length < 3 || values.some((value) => value === undefined || !Number.isFinite(value))) return false;
  const numbers = values as number[];
  const pairs = numbers.slice(1).map((value, i) => value - numbers[i]);
  if (pairs.every((d) => d === 0)) return false;
  return pairs.every((d) => d >= 0) || pairs.every((d) => d <= 0);
}

function stemText(blocks: ContentBlock[]): string[] {
  const texts: string[] = [];
  for (const block of blocks) {
    if (block.kind === 'paragraph') texts.push(plain(block.text.en), plain(block.text.zh));
  }
  return texts;
}

function holdReason(question: McqQuestion, size: number): HoldReason | undefined {
  const { options, answerIndex } = question;
  if (!Number.isInteger(answerIndex) || answerIndex < 0 || answerIndex >= options.length) return 'noKey';
  if (options.length !== size) return 'optionCount';
  if (keepsOptionOrder(question)) return 'statements';
  if (options.some((option) => optionStaysPut(option) && option.pinned !== true)) return 'positional';
  if (options.some((option) => isBiTextEmpty(option.text) && areBlocksEmpty(option.blocks))) return 'emptyOptions';
  if (numbersInOrder(question)) return 'ordered';
  const own = [...stemText(question.blocks), ...options.flatMap((option) => [plain(option.text.en), plain(option.text.zh)])];
  if (own.some((text) => namesOptions(text, size))) return 'namesLetters';
  if (options[answerIndex].pinned === true) return 'pinned';
  return undefined;
}

/** The option count most MC questions have; the larger on a tie. */
function usualSize(questions: McqQuestion[]): number {
  const tally = new Map<number, number>();
  for (const question of questions) tally.set(question.options.length, (tally.get(question.options.length) ?? 0) + 1);
  let best = 4;
  let bestCount = 0;
  for (const [size, count] of tally) {
    if (count > bestCount || (count === bestCount && size > best)) {
      best = size;
      bestCount = count;
    }
  }
  return best;
}

function entriesOf(worksheet: Worksheet): { entries: Entry[]; held: HeldQuestion[]; letters: number } {
  const numbered = computeNumbering(worksheet).questions.filter(
    (entry): entry is typeof entry & { question: McqQuestion } => entry.question.type === 'mcq',
  );
  const letters = usualSize(numbered.map((entry) => entry.question));
  const entries: Entry[] = [];
  const held: HeldQuestion[] = [];
  for (const { question, number } of numbered) {
    const reason = holdReason(question, letters);
    const base = { questionId: question.id, number };
    if (reason) held.push({ ...base, reason });
    if (reason === 'noKey' || reason === 'optionCount') continue;
    const from = question.answerIndex;
    const allowed = reason
      ? [from]
      : question.options.flatMap((option, index) => (index === from || option.pinned !== true ? [index] : []));
    if (!reason && allowed.length < 2) {
      held.push({ ...base, reason: 'pinned' });
      entries.push({ ...base, question, from, allowed: [from], held: 'pinned' });
      continue;
    }
    entries.push({ ...base, question, from, allowed, ...(reason ? { held: reason } : {}) });
  }
  return { entries, held, letters };
}

function tally(keys: number[], letters: number): number[] {
  const counts = new Array<number>(letters).fill(0);
  for (const key of keys) counts[key] += 1;
  return counts;
}

export function longestRun(keys: number[]): number {
  let best = 0;
  let run = 0;
  keys.forEach((key, i) => {
    run = i > 0 && keys[i - 1] === key ? run + 1 : 1;
    best = Math.max(best, run);
  });
  return best;
}

/** FNV-1a, then mulberry32's mix: a stable number in [0, 1) for one (seed, question, letter). */
function jitter(seed: number, id: string, letter: number): number {
  let h = 0x811c9dc5;
  const key = `${seed}:${id}:${letter}`;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  let t = (h + 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

const SPREAD = 1e6;
const RUN = 1e3;

/**
 * The letter each entry ends on. Minimises, in this order: the squared distance of the
 * counts from even, how many keys sit past `MAX_RUN` in a row, how many questions move;
 * then the seed's jitter (under one move in total, so it never buys a move).
 *
 * A layer per question of states (counts per letter, last letter, run length), each count
 * capped at the even share (or what held keys force), so a 40-question paper is a few
 * hundred thousand steps. Counts are packed into one number, base `cap + 1`.
 */
function solve(entries: Entry[], letters: number, seed: number): number[] {
  const n = entries.length;
  if (n === 0) return [];
  const even = n / letters;
  const forced = new Array<number>(letters).fill(0);
  for (const entry of entries) if (entry.allowed.length === 1) forced[entry.allowed[0]] += 1;
  const epsilon = 0.5 / (n + 1);
  const runs = MAX_RUN + 1;

  for (let slack = 0; slack <= n; slack++) {
    const cap = forced.map((count) => Math.max(Math.ceil(even), count) + slack);
    const base = Math.max(...cap) + 1;
    const place = Array.from({ length: letters }, (_, letter) => base ** letter);
    // Per layer: packed counts, last letter, run, cost, and the state it came from.
    const layers: { code: number[]; last: number[]; run: number[]; cost: number[]; prev: number[]; letter: number[] }[] = [];
    let code = [0];
    let last = [-1];
    let run = [0];
    let cost = [0];
    for (const entry of entries) {
      const index = new Map<number, number>();
      const next = { code: [] as number[], last: [] as number[], run: [] as number[], cost: [] as number[], prev: [] as number[], letter: [] as number[] };
      const moveCost = entry.allowed.map((letter) => (letter !== entry.from ? 1 + epsilon * jitter(seed, entry.questionId, letter) : 0));
      for (let s = 0; s < code.length; s++) {
        for (let a = 0; a < entry.allowed.length; a++) {
          const letter = entry.allowed[a];
          const count = Math.floor(code[s] / place[letter]) % base;
          if (count + 1 > cap[letter]) continue;
          const nextRun = last[s] === letter ? Math.min(run[s] + 1, runs) : 1;
          const c = cost[s] + moveCost[a] + (nextRun > MAX_RUN ? RUN : 0);
          const nextCode = code[s] + place[letter];
          const key = (nextCode * letters + letter) * (runs + 1) + nextRun;
          const at = index.get(key);
          if (at === undefined) {
            index.set(key, next.code.length);
            next.code.push(nextCode);
            next.last.push(letter);
            next.run.push(nextRun);
            next.cost.push(c);
            next.prev.push(s);
            next.letter.push(letter);
          } else if (c < next.cost[at]) {
            next.cost[at] = c;
            next.prev[at] = s;
          }
        }
      }
      layers.push(next);
      ({ code, last, run, cost } = next);
      if (code.length === 0) break;
    }
    if (layers.length < n || code.length === 0) continue;
    let best = -1;
    let bestCost = Infinity;
    for (let s = 0; s < code.length; s++) {
      let spread = 0;
      for (let letter = 0; letter < letters; letter++) {
        const count = Math.floor(code[s] / place[letter]) % base;
        spread += (count - even) ** 2;
      }
      const total = spread * SPREAD + cost[s];
      if (total < bestCost - 1e-9) {
        best = s;
        bestCost = total;
      }
    }
    const keys = new Array<number>(n);
    for (let i = n - 1, s = best; i >= 0; i--) {
      keys[i] = layers[i].letter[s];
      s = layers[i].prev[s];
    }
    return keys;
  }
  return entries.map((entry) => entry.from);
}

/** The swap that puts the key at `to`: `moveTo[old] = new`. */
export function swapOrder(size: number, from: number, to: number): number[] {
  const order = Array.from({ length: size }, (_, i) => i);
  order[from] = to;
  order[to] = from;
  return order;
}

function remapBi(text: BiText | undefined, moveTo: number[]): { text?: BiText; changed: number; unsure: string[] } {
  if (!text) return { changed: 0, unsure: [] };
  const en = remapLetters(text.en, moveTo);
  const zh = remapLetters(text.zh, moveTo);
  const changed = en.changed + zh.changed;
  return {
    text: changed > 0 ? { en: en.text, zh: zh.text } : text,
    changed,
    unsure: [...en.unsure, ...zh.unsure.filter((s) => !en.unsure.includes(s))],
  };
}

/** `question` with its key moved from `from` to `to`, and what the words said about it. */
export function moveKey(
  question: McqQuestion,
  from: number,
  to: number,
): { question: McqQuestion; remapped: number; unsure: string[] } {
  const moveTo = swapOrder(question.options.length, from, to);
  const options = question.options.slice();
  options[to] = question.options[from];
  options[from] = question.options[to];
  let remapped = 0;
  const unsure: string[] = [];
  const note = (result: { changed: number; unsure: string[] }) => {
    remapped += result.changed;
    for (const s of result.unsure) if (!unsure.includes(s)) unsure.push(s);
  };
  const explanation = remapBi(question.explanation, moveTo);
  note(explanation);
  const withRationales = options.map((option) => {
    if (!option.rationale) return option;
    const result = remapBi(option.rationale, moveTo);
    note(result);
    return result.text === option.rationale ? option : { ...option, rationale: result.text! };
  });
  return {
    question: {
      ...question,
      options: withRationales,
      answerIndex: to,
      ...(explanation.text && explanation.text !== question.explanation ? { explanation: explanation.text } : {}),
    },
    remapped,
    unsure,
  };
}

/** The paper's balance plan for `seed`. Reads only; `applyBalance` writes it. */
export function planBalance(worksheet: Worksheet, seed = 1): BalancePlan {
  const { entries, held, letters } = entriesOf(worksheet);
  const keys = solve(entries, letters, seed);
  const moves: BalanceMove[] = [];
  entries.forEach((entry, i) => {
    if (keys[i] === entry.from) return;
    const { remapped, unsure } = moveKey(entry.question, entry.from, keys[i]);
    moves.push({ questionId: entry.questionId, number: entry.number, from: entry.from, to: keys[i], remapped, unsure });
  });
  const before = entries.map((entry) => entry.from);
  return {
    letters,
    before: tally(before, letters),
    after: tally(keys, letters),
    longestRunBefore: longestRun(before),
    longestRunAfter: longestRun(keys),
    moves,
    held,
    seed,
  };
}

/** Keys per letter now, for Setup's line. Cheap: no search. */
export function keyTally(worksheet: Worksheet): { letters: number; counts: number[]; total: number } {
  const { entries, letters } = entriesOf(worksheet);
  return { letters, counts: tally(entries.map((entry) => entry.from), letters), total: entries.length };
}

/**
 * `worksheet` with `plan`'s moves made: each moved question's two options swapped, its key
 * following, its explanation's and rationales' option letters remapped. A move whose question
 * no longer has its key at `from` is skipped (the plan is stale for it). The same object when
 * nothing changes, so a commit records no step.
 */
export function applyBalance(worksheet: Worksheet, plan: BalancePlan): Worksheet {
  if (plan.moves.length === 0) return worksheet;
  const byId = new Map(plan.moves.map((move) => [move.questionId, move]));
  let changed = false;
  const questions = worksheet.questions.map((question): Question => {
    const move = byId.get(question.id);
    if (!move || question.type !== 'mcq' || question.answerIndex !== move.from) return question;
    if (move.to < 0 || move.to >= question.options.length) return question;
    changed = true;
    return moveKey(question, move.from, move.to).question;
  });
  return changed ? { ...worksheet, questions } : worksheet;
}
