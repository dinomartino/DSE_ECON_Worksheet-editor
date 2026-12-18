import type { ListedItem } from './paperList';
import type { PlanKind, ReadContext, Target } from './types';

/**
 * Real phrasings of a message to the ✦ chat (k-0876 step 3), on a paper, with what each should
 * become. `rules.test.ts` runs every row through the reader's rules; rows the rules aren't sure
 * of go through the recorded reads (`phrasings.jev.json`, `phrasings.main.json`, made live by
 * `evals/intentPlanRecord.eval.ts`), as `read.ts:reader.read` would.
 *
 * Rows say questions by their printed numbers; `ctxOf` makes the contract's `ReadContext`.
 *
 * The export rows (x-) replay the teacher's 14 Dec export: the pie-chart MC written by the chat
 * and added as Q2, then "rewrite explanation", "Q2", "rewrite explaination of Q2".
 */

const q = (no: number): Target => ({ kind: 'question', questionId: `q${no}`, number: String(no) });
const mc = (no: number, text: string, extra: Partial<ListedItem> = {}): ListedItem => ({ target: q(no), mc: true, empty: false, text, ...extra });
const draft = (no: number, text: string, extra: Partial<ListedItem> = {}): ListedItem => ({ target: { kind: 'draft', draftId: `d${no}`, number: String(no) }, mc: true, empty: false, text, ...extra });

/** The paper as the export left it: Q2 is the chat's pie-chart MC, now added. No drafts. */
export const PAPER: ListedItem[] = [
  mc(1, 'The price of good X rises from $10 to $12 and the quantity demanded falls from 100 to 90 units…', { keyPoint: 'C.ped' }),
  mc(2, 'The pie chart below shows how a household spends its monthly income of $20 000. If the price of…', { keyPoint: 'C.ped', figure: true }),
  mc(3, 'The table shows the supply schedule of good Y. | Price ($) | 4 | 6 | 8 | | Quantity supplied | 20…', { keyPoint: 'C.pes', table: true }),
  mc(4, 'Refer to the diagram. The government imposes a unit tax on good Z. Which of the following are…', { keyPoint: 'E.tax', figure: true }),
  { target: q(5), mc: false, empty: true, text: '' },
];

/** The same paper with three drafts on the page after Q5 (they would print as Q6–Q8). */
export const WITH_DRAFTS: ListedItem[] = [
  ...PAPER,
  draft(6, 'Which of the following is an example of an external cost?', { keyPoint: 'E.ext' }),
  draft(7, 'The table shows the total cost of firm Z at different outputs. | Output | 0 | 1 | 2 | | Total co…', { keyPoint: 'D.cost', table: true }),
  draft(8, 'Refer to the diagram. The government sets a price ceiling at P1. Which of the following…', { keyPoint: 'E.ceiling', figure: true }),
];

/**
 * The 18 Dec export (k-0964): a Paper 1 of 15 MC, the chat's plastic-bottle MC on the page as
 * draft 16, then added to the paper as Q16. Its teacher dictates ("option dot" is option D).
 */
const BOTTLES = 'Used plastic bottles collected for recycling are ________.';
const FIFTEEN: ListedItem[] = Array.from({ length: 15 }, (_, i) => mc(i + 1, `Paper 1 question ${i + 1}…`));
export const BOTTLE_DRAFT: ListedItem[] = [...FIFTEEN, draft(16, BOTTLES, { keyPoint: 'A.scarcity' })];
export const BOTTLE_ADDED: ListedItem[] = [...FIFTEEN, mc(16, BOTTLES, { keyPoint: 'A.scarcity' })];

/**
 * The 18 Dec 09:42 export (u-9cx5, u-n9ez): a topic quiz whose numbering restarts by topic (Topic
 * A Q1-Q2 MC, Topic B Q1-Q2 long questions, an empty long question). 1.0.0 and develop read "the
 * second one" in these requests as Q2: "你想我做甚麼？" between the two Q2s, or "new LQ like Q2".
 */
const lq = (id: string, no: number, text: string, extra: Partial<ListedItem> = {}): ListedItem => ({ target: { kind: 'question', questionId: id, number: String(no) }, mc: false, empty: false, text, ...extra });
export const WAGE_QUIZ: ListedItem[] = [
  { ...mc(1, 'Topic A: which of the following is a free good?'), target: { kind: 'question', questionId: 'a1', number: '1' } },
  { ...mc(2, 'Topic A: the opportunity cost of studying is…'), target: { kind: 'question', questionId: 'a2', number: '2' } },
  lq('b1', 1, 'Topic B: Mary works in a bakery and is paid by piece rate…'),
  lq('b2', 2, 'Topic B: Firm X pays its workers a time rate…'),
  lq('b3', 3, '', { empty: true }),
];
/**
 * A paper with long questions (k-0970 follow-up): MC Q1–Q2, LQ Q3 with (a)–(c), LQ Q4 with
 * (a), (b)(i), (b)(ii), (c), and an LQ draft that would print as Q5.
 */
export const LQ_PAPER: ListedItem[] = [
  mc(1, 'Which of the following is a free good?'),
  mc(2, 'The opportunity cost of studying is…'),
  lq('q3', 3, '(a) Explain what is meant by a minimum wage. (b) Using a diagram, explain… (c) Discuss…'),
  lq('q4', 4, '(a) Define division of labour. (b) (i) State one advantage… (ii) State one disadvantage… (c) Explain…'),
  { target: { kind: 'draft', draftId: 'd5', number: '5' }, mc: false, empty: false, text: '(a) What is a public good? (b) Explain… (c) Should the government…' },
];

/** The two requests, verbatim (chat 02, then chat 01 with its typo). */
export const WAGE_TURNS = {
  chat02:
    'Draft a new long question about wage payment method, comparing between time weight only with the second one is paying time weight plus equity. Which past people should never have never been tasked this before? But we can still test about what does this advantage with add to the employer. Yeah, which is we can spread risk to them. Like the explanation is actually just like a profit sharing scheme.',
  chat01:
    'Draft a new LQ new question from scacrhlong question about wage payment method, comparing between time weight only with the second one is paying time weight plus equity. Which past people should never have never been tasked this before? But we can still test about what does this advantage with add to the employer. Yeah, which is we can spread risk to them. Like the explanation is actually just like a profit sharing scheme.',
} as const;

/** The export's words, verbatim (k-0964). */
export const BOTTLE_TURNS = {
  recycle:
    "What I mean is used plastic bottle and why is economic good? Because people is willing to pay a cost to preserve them. Yeah, something like that.\n\nHelp me to check if my explanation is correct. But yeah, if we want to, make the used plastic bottles as for recycling use, then it will be economic good. Help me to think about the reason why it's this.",
  optionsAD: 'Help me to change the expression of option A to be "make them into" because they are discarded free of charge, and change "option dot" into another wrong answer distractor, which is "producer good."',
  optionD: 'Help me to modify the option D text too with a better discrtor explain of producer good.',
  optionsAD16: 'Help me to modify question 16 the expression of option A to be "make them into" because they are discarded free of charge, and change "option dot" into another wrong answer distractor, which is "producer good."',
  rethinkDot: "Help me to rethink about the explanation of the distracted option dot for explaining wrongly of the producer good. It should be something like the definition, but it's actually one.",
  rethinkD: "Help me to rethink about the text of the distracted option D for explaining wrongly of the producer good. It should be something like the definition, but it's actually wrong.",
  swap: 'Swap option C and option D.',
} as const;

/** A row's context, by printed numbers. */
export interface RowContext {
  attached?: number[];
  /** The dashed page selection. */
  hint?: number;
  focus?: number[];
  /** ⚙ / ⌘K pinned long questions. */
  lqHint?: boolean;
  paper1?: boolean;
  /** The cursor is in a section of long questions (Auto leans LQ). */
  cursorLq?: boolean;
}

export type WantKind = PlanKind | 'askBack';

export interface PlanPhrasing {
  id: string;
  text: string;
  /** `bottleDraft` / `bottleAdded`: the 18 Dec export's Paper 1 (k-0964). */
  page: 'paper' | 'drafts' | 'bottleDraft' | 'bottleAdded';
  ctx?: RowContext;
  want: {
    kind: WantKind;
    targets?: number[];
    like?: number;
    count?: number;
    qkind?: 'mc' | 'lq';
    how?: 'harder' | 'easier';
    /** A part the change must touch. */
    part?: string;
    /** askBack: readings that must be among the buttons, as `kind:numbers` ("change:2"). */
    offers?: string[];
  };
  /** The rules alone are sure (shown under the box before Send, no read). */
  sure?: true;
  /** Sure but for which part (k-0964 D): a plan card on Send, nothing read. */
  confirm?: true;
}

const D = [6, 7, 8];

export const PLAN_PHRASINGS: PlanPhrasing[] = [
  // The export (one chat, the pie-chart MC added as Q2, the chat's focus on it).
  { id: 'x-01', text: 'rewrite explanation', page: 'paper', ctx: { focus: [2] }, want: { kind: 'change', targets: [2], part: 'explanation' }, sure: true },
  { id: 'x-02', text: 'Q2', page: 'paper', ctx: { focus: [2] }, want: { kind: 'askBack', offers: ['change:2', 'answer:2'] } },
  { id: 'x-03', text: 'rewrite explaination of Q2', page: 'paper', ctx: { focus: [2] }, want: { kind: 'change', targets: [2], part: 'explanation' }, sure: true },
  { id: 'x-04', text: 'rewrite explanation', page: 'paper', want: { kind: 'askBack', offers: ['change:2'] } },
  // No default action: with no drafts a message is read, not written as new questions.
  { id: 'n-01', text: 'price elasticity of supply with a diagram', page: 'paper', want: { kind: 'new' } },
  { id: 'n-02', text: 'write 3 MC on price ceilings', page: 'paper', want: { kind: 'new', count: 3, qkind: 'mc' }, sure: true },
  { id: 'n-03', text: 'an 8-mark LQ on externalities', page: 'paper', want: { kind: 'new', qkind: 'lq' } },
  { id: 'n-04', text: '出兩題關於最低工資', page: 'paper', want: { kind: 'new', count: 2 }, sure: true },
  { id: 'n-05', text: 'one more like Q3', page: 'paper', want: { kind: 'new', like: 3 }, sure: true },
  { id: 'n-06', text: 'follow 2025 Q5\'s style while changing Q3', page: 'paper', want: { kind: 'change', targets: [3] }, sure: true },
  { id: 'n-07', text: 'write 2 on tariffs', page: 'paper', ctx: { paper1: true }, want: { kind: 'new', count: 2, qkind: 'mc' }, sure: true },
  { id: 'n-08', text: 'on externalities, 8 marks', page: 'paper', ctx: { lqHint: true }, want: { kind: 'new', qkind: 'lq' } },
  // Paper questions by their numbers.
  { id: 'p-01', text: 'make Q3 harder', page: 'paper', want: { kind: 'change', targets: [3], how: 'harder' }, sure: true },
  { id: 'p-02', text: 'Q4 太易', page: 'paper', want: { kind: 'change', targets: [4], how: 'harder' }, sure: true },
  { id: 'p-03', text: 'reword Q1, Q3 and Q4', page: 'paper', want: { kind: 'rewrite', targets: [1, 3, 4] }, sure: true },
  { id: 'p-04', text: 'regenerate Q1\'s explanation', page: 'paper', want: { kind: 'explanation', targets: [1] }, sure: true },
  { id: 'p-05', text: 'is Q1\'s key right?', page: 'paper', want: { kind: 'answer', targets: [1] }, sure: true },
  { id: 'p-06', text: 'improve the wording of Q3', page: 'paper', want: { kind: 'wording', targets: [3] }, sure: true },
  { id: 'p-07', text: 'make Q9 harder', page: 'paper', want: { kind: 'askBack' } },
  { id: 'p-08', text: 'Q5', page: 'paper', want: { kind: 'askBack', offers: ['change:5'] } },
  { id: 'p-09', text: 'draft Q5 on monopoly pricing', page: 'paper', want: { kind: 'change', targets: [5] }, sure: true },
  { id: 'p-10', text: '第二題點解答案係B？', page: 'paper', want: { kind: 'answer', targets: [2] }, sure: true },
  { id: 'p-11', text: 'Q2 的 pie chart 改成 bar chart', page: 'paper', want: { kind: 'change', targets: [2], part: 'diagram' }, sure: true },
  { id: 'p-12', text: 'make 第四題 harder', page: 'paper', want: { kind: 'change', targets: [4], how: 'harder' }, sure: true },
  { id: 'p-13', text: 'Q3 and Q4', page: 'paper', want: { kind: 'askBack', offers: ['rewrite:3,4'] } },
  { id: 'p-14', text: '重新寫第一題的解釋', page: 'paper', want: { kind: 'explanation', targets: [1] }, sure: true },
  // Attached chips, the page selection.
  { id: 'a-01', text: 'why C?', page: 'paper', ctx: { attached: [1] }, want: { kind: 'answer', targets: [1] }, sure: true },
  { id: 'a-02', text: 'make it harder', page: 'paper', ctx: { attached: [4] }, want: { kind: 'change', targets: [4], how: 'harder' }, sure: true },
  // Two attached: the rules are sure only with exactly one (DESIGN § 3), so it is read.
  { id: 'a-03', text: 'use simpler words', page: 'paper', ctx: { attached: [1, 3] }, want: { kind: 'rewrite', targets: [1, 3] } },
  { id: 'a-04', text: 'make this harder', page: 'paper', ctx: { hint: 3 }, want: { kind: 'change', targets: [3], how: 'harder' } },
  { id: 'a-05', text: 'the numbers are too easy to work out', page: 'paper', ctx: { attached: [3] }, want: { kind: 'change', targets: [3] }, sure: true },
  // Drafts on the page, by the numbers they would print as.
  { id: 'd-01', text: 'make it harder', page: 'drafts', ctx: { focus: D }, want: { kind: 'askBack', offers: ['change:6', 'change:7', 'change:8'] } },
  { id: 'd-02', text: 'make it harder', page: 'drafts', ctx: { focus: [7] }, want: { kind: 'change', targets: [7], how: 'harder' }, sure: true },
  { id: 'd-03', text: 'the one with the table: use bigger numbers', page: 'drafts', ctx: { focus: D }, want: { kind: 'change', targets: [7] }, sure: true },
  { id: 'd-04', text: '改返啲選項', page: 'drafts', ctx: { focus: [6] }, want: { kind: 'change', targets: [6], part: 'options' }, sure: true },
  // A bare "the first one" never counts on its own (u-ay7u a): Jev picks Q6 but under its bar, so
  // the teacher gets one tap, "two more like Q6?", not a plan card (u-xw95; the bar stays as it is).
  { id: 'd-05', text: 'give me two more like the first one', page: 'drafts', ctx: { focus: D }, want: { kind: 'askBack', offers: ['new:6'] } },
  { id: 'd-06', text: 'the second one is too wordy', page: 'drafts', ctx: { focus: D }, want: { kind: 'change', targets: [7] } },
  { id: 'd-07', text: 'now do the same on unit tax', page: 'drafts', ctx: { focus: D }, want: { kind: 'new' } },
  { id: 'd-08', text: 'make them all easier', page: 'drafts', ctx: { focus: D }, want: { kind: 'rewrite', targets: D, how: 'easier' }, sure: true },
  { id: 'd-09', text: '最後一題太難', page: 'drafts', ctx: { focus: D }, want: { kind: 'change', targets: [8], how: 'easier' }, sure: true },
  { id: 'd-10', text: '再出一題似第三題', page: 'drafts', ctx: { focus: D }, want: { kind: 'new', like: 3 }, sure: true },
  { id: 'd-11', text: 'can you explain the answer to Q8', page: 'drafts', ctx: { focus: D }, want: { kind: 'answer', targets: [8] }, sure: true },
  { id: 'd-12', text: '呢題係咪太長？', page: 'drafts', ctx: { focus: [7] }, want: { kind: 'answer', targets: [7] }, sure: true },
  { id: 'd-13', text: 'the stem is too long', page: 'drafts', ctx: { focus: D }, want: { kind: 'askBack', offers: ['change:6', 'change:7', 'change:8'] } },
  { id: 'd-14', text: 'write 3 more on price ceilings', page: 'drafts', ctx: { focus: D }, want: { kind: 'new', count: 3 }, sure: true },
  { id: 'd-15', text: 'Q7 太多字', page: 'drafts', want: { kind: 'change', targets: [7] } },
  { id: 'd-16', text: 'the one with the diagram should shift supply, not demand', page: 'drafts', ctx: { focus: D }, want: { kind: 'change', targets: [8], part: 'diagram' }, sure: true },
  { id: 'd-17', text: 'why is (2) wrong?', page: 'drafts', ctx: { attached: [4] }, want: { kind: 'answer', targets: [4] }, sure: true },
  { id: 'd-18', text: '幫我出兩題 MC 關於外部成本', page: 'drafts', ctx: { focus: D }, want: { kind: 'new', count: 2, qkind: 'mc' }, sure: true },
  // Found by the chat side probing the rules (k-0876): an instruction of what an option says, one question attached; 改難 / 改淺.
  { id: 'c-01', text: 'Say in A that rice is a normal good', page: 'paper', ctx: { attached: [1] }, want: { kind: 'change', targets: [1], part: 'options' }, sure: true },
  { id: 'c-02', text: '把第 2 題改難', page: 'paper', want: { kind: 'change', targets: [2], how: 'harder' }, sure: true },
  { id: 'c-03', text: '第三題調淺啲', page: 'paper', want: { kind: 'change', targets: [3], how: 'easier' }, sure: true },
  { id: 'c-04', text: 'is it fine to say that rice is a normal good?', page: 'paper', ctx: { attached: [1] }, want: { kind: 'answer', targets: [1] }, sure: true },
  // Step 4 (k-0876): answers, new explanations and Improve wording from words, LQs through Auto.
  { id: 's-01', text: 'what does Q3 test?', page: 'paper', want: { kind: 'answer', targets: [3] }, sure: true },
  { id: 's-02', text: 'Q2 考咩？', page: 'paper', want: { kind: 'answer', targets: [2] }, sure: true },
  { id: 's-03', text: 'is the answer to Q4 correct?', page: 'paper', want: { kind: 'answer', targets: [4] }, sure: true },
  { id: 's-04', text: 'explain why B is wrong in Q1', page: 'paper', want: { kind: 'answer', targets: [1] }, sure: true },
  { id: 's-05', text: 'regenerate the explanations of Q1 and Q3', page: 'paper', want: { kind: 'explanation', targets: [1, 3] }, sure: true },
  { id: 's-06', text: 'Q1\'s explanation is wrong, write a new one', page: 'paper', want: { kind: 'explanation', targets: [1] }, sure: true },
  { id: 's-07', text: 'write a fresh explanation', page: 'paper', ctx: { attached: [1] }, want: { kind: 'explanation', targets: [1] }, sure: true },
  { id: 's-08', text: 'polish the English in Q2', page: 'paper', want: { kind: 'wording', targets: [2] }, sure: true },
  { id: 's-09', text: 'check the wording of Q1 and Q4', page: 'paper', want: { kind: 'wording', targets: [1, 4] }, sure: true },
  { id: 's-10', text: '改善第一題嘅字眼', page: 'paper', want: { kind: 'wording', targets: [1] }, sure: true },
  { id: 's-11', text: 'Q2 啲英文要改善', page: 'paper', want: { kind: 'wording', targets: [2] }, sure: true },
  { id: 's-12', text: 'write a 10-mark question on tariffs', page: 'paper', want: { kind: 'new', qkind: 'lq' }, sure: true },
  { id: 's-13', text: 'an LQ like Q5', page: 'paper', want: { kind: 'new', like: 5, qkind: 'lq' }, sure: true },
  { id: 's-14', text: '出一條長題目關於通脹', page: 'paper', want: { kind: 'new', count: 1, qkind: 'lq' }, sure: true },
  { id: 's-15', text: '8分題 關於最低工資', page: 'paper', want: { kind: 'new', qkind: 'lq' } },
  { id: 's-16', text: 'write a question on tariffs', page: 'paper', ctx: { lqHint: true }, want: { kind: 'new', qkind: 'lq' }, sure: true },
  { id: 's-17', text: 'write a question on tariffs', page: 'paper', ctx: { cursorLq: true }, want: { kind: 'new', qkind: 'lq' }, sure: true },
  { id: 's-18', text: 'write a question on tariffs', page: 'paper', want: { kind: 'new', qkind: 'mc' }, sure: true },
  { id: 's-19', text: 'polish the English of the second one', page: 'drafts', ctx: { focus: D }, want: { kind: 'wording', targets: [7] } },
  { id: 's-20', text: 'regenerate the explanation of Q6', page: 'drafts', want: { kind: 'explanation', targets: [6] }, sure: true },
  { id: 's-21', text: 'why is the answer to Q7 B?', page: 'drafts', want: { kind: 'answer', targets: [7] }, sure: true },
  { id: 's-22', text: 'is Q4 too hard for F.5?', page: 'paper', want: { kind: 'answer', targets: [4] }, sure: true },
  { id: 's-23', text: '改善第 2 題和第 3 題的英文', page: 'paper', want: { kind: 'wording', targets: [2, 3] }, sure: true },
  { id: 's-24', text: '為第 1 題和第 2 題寫新的解釋', page: 'paper', want: { kind: 'explanation', targets: [1, 2] }, sure: true },
  { id: 's-25', text: 'write new explanations for Q1 and Q2', page: 'paper', want: { kind: 'explanation', targets: [1, 2] }, sure: true },
  // The 18 Dec export (k-0964), the teacher's words verbatim: each was a change to the bottle MC
  // (draft 16, then Q16 with its chip on), read as a new MC (optionsAD) or as an answer (optionD).
  { id: 'k-01', text: BOTTLE_TURNS.recycle, page: 'bottleDraft', ctx: { attached: [16], paper1: true }, want: { kind: 'change', targets: [16] }, sure: true },
  { id: 'k-02', text: BOTTLE_TURNS.optionsAD, page: 'bottleAdded', ctx: { attached: [16], paper1: true }, want: { kind: 'change', targets: [16], part: 'options' }, sure: true },
  { id: 'k-03', text: BOTTLE_TURNS.optionsAD, page: 'bottleAdded', ctx: { focus: [16], paper1: true }, want: { kind: 'change', targets: [16], part: 'options' }, sure: true },
  { id: 'k-04', text: BOTTLE_TURNS.optionD, page: 'bottleAdded', ctx: { attached: [16], paper1: true }, want: { kind: 'change', targets: [16], part: 'options' }, sure: true },
  { id: 'k-05', text: BOTTLE_TURNS.optionsAD16, page: 'bottleAdded', ctx: { paper1: true }, want: { kind: 'change', targets: [16], part: 'options' }, sure: true },
  // "The explanation of option dot": the option's words or the explanation? Asked on a card (k-0964 D).
  { id: 'k-06', text: BOTTLE_TURNS.rethinkDot, page: 'bottleAdded', ctx: { attached: [16], paper1: true }, want: { kind: 'change', targets: [16], part: 'options' }, confirm: true },
  { id: 'k-07', text: BOTTLE_TURNS.rethinkD, page: 'bottleAdded', ctx: { attached: [16], paper1: true }, want: { kind: 'change', targets: [16], part: 'options' }, sure: true },
  { id: 'k-08', text: BOTTLE_TURNS.swap, page: 'bottleAdded', ctx: { attached: [16], paper1: true }, want: { kind: 'change', targets: [16], part: 'options' }, sure: true },
  // The same on a Paper 2 (no Paper 1 MC pin): the words decide alike.
  { id: 'k-09', text: BOTTLE_TURNS.optionsAD, page: 'bottleAdded', ctx: { attached: [16] }, want: { kind: 'change', targets: [16], part: 'options' }, sure: true },
];

const PAGES: Record<PlanPhrasing['page'], ListedItem[]> = { paper: PAPER, drafts: WITH_DRAFTS, bottleDraft: BOTTLE_DRAFT, bottleAdded: BOTTLE_ADDED };
export const pageOf = (p: Pick<PlanPhrasing, 'page'>): ListedItem[] => PAGES[p.page];

/** The contract's context for a row: each printed number as the target on its page. */
export function contextOf(text: string, items: readonly ListedItem[], row: RowContext = {}): ReadContext {
  const at = (n: number) => items.find((i) => i.target.number === String(n))?.target ?? q(n);
  return {
    text,
    items,
    attached: (row.attached ?? []).map(at),
    focus: (row.focus ?? []).map(at),
    ...(row.hint !== undefined ? { selected: at(row.hint) } : {}),
    refs: 0,
    ...(row.lqHint ? { kind: 'lq' as const } : {}),
    paper: row.paper1 ? 'paper1' : 'other',
    cursorLq: row.cursorLq === true,
  };
}

export const ctxOf = (p: PlanPhrasing): ReadContext => contextOf(p.text, pageOf(p), p.ctx);
