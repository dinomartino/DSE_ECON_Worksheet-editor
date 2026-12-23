import type { DecideAnswer, DecideQuestion, DecideRequest, DecideResult } from '@/ai/types';
import { TURN_PARTS, type TurnPart } from '@/questionStudio/understand';
import { ANOTHER_MIN, DRAFT_MAYBE, DRAFT_YES, FLAG_MIN, HOW_MIN, INTENT_MIN, PART_MIN } from '@/questionStudio/jevRead';
import { canPlanDrq, MAX_CHOICES, pageNumbers, type Item, type NumContext, type NumPlan, type NumPlanKind, type Reading } from './rules';

/**
 * The read on Jev (k-0876 step 3; k-0567's pre-router widened): when the rules aren't sure, on
 * DSEcon Mentor credits TypeSafe Jev reads the message first (`/ai/decide`, feature `studio.read`,
 * about 0.055 credits, 1–6 s). Its questions now cover every plan kind and the page's numbers
 * (paper questions and drafts in one number space), not only "which draft".
 *
 * Jev is asked about a short list of **candidates** (what the words name, the chips, the focus,
 * the page selection, the drafts, the questions with a table or a figure when the words say
 * so), not the whole paper: a 40-question paper would be 40 more questions on every read. A
 * number named that is not among them is the `missing` flag.
 *
 * Code applies the rules; Jev only answers questions. The cut-offs are k-0567's, pinned to
 * `jev-1.14.0`. Any doubt gives `undefined`, and the main model's intent-only read decides
 * (`readMain.ts`). Jev never makes a plan sure: its plan waits on a plan card with Go.
 */

export const PLAN_READ_VERSION = 'k1037.r1';

/** The most questions Jev is asked about by number. */
export const MAX_CANDIDATES = 10;

type JevIntent = 'new' | 'like' | 'change' | 'explanation' | 'answer' | 'wording';

const INTENT: DecideQuestion = {
  type: 'choice',
  instructions:
    'A Hong Kong economics teacher typed `request` in the AI chat beside an exam paper they are editing. `questions` are questions on the paper by the number printed on the page ("draft": a new question the AI wrote, shown on the page but not yet added). `attached` are questions the teacher attached to the chat; `focus` are what the chat worked on last. What does the teacher want done? The request may be English, Chinese, Cantonese or mixed.',
  criteria: {
    new: { what: 'Write new questions on a topic or idea (how many, MC or long questions); not a change to a question on the page.', examples: ['write 3 MC on price ceilings', 'another one on elasticity', '出兩題關於最高限價', 'an 8-mark LQ on externalities', 'price elasticity of supply with a diagram'] },
    like: { what: 'Write one or more NEW questions modelled on one question already on the page, keeping that question as it is.', examples: ['one more like Q3', 'another like draft 2', '再出一題似第二題', 'give me two more like the first one'] },
    change: { what: 'Change one or more questions on the page: their stem, options, statements, answer, numbers, table, diagram, wording, language or difficulty; or rewrite them.', examples: ['make Q3 harder', 'Q2 太易', '改返啲選項', 'rewrite explanation of Q2', 'use a table instead', 'reword Q4, Q5 and Q7'] },
    explanation: { what: 'Write a NEW explanation of the answer of an MC question, replacing the old one (regenerate it).', examples: ['regenerate Q2\'s explanation', 'new explanation for Q5', '重新寫第三題的解釋'] },
    answer: { what: 'A question about a question on the page that wants an answer or an opinion, with nothing changed.', examples: ['is Q1\'s key right?', 'why is B wrong?', '點解答案係 C？', 'is Q2 at DSE level?'] },
    wording: { what: 'Check and improve the wording or English of questions, as a proof-reader would.', examples: ['improve the wording of Q3', 'polish the English of Q4 and Q5', '改善第二題的字眼'] },
  },
};

function numberQuestion(n: number): DecideQuestion {
  return {
    type: 'noul',
    instructions: `Does \`request\` point at the question printed as number ${n}: by its number ("Q${n}", "question ${n}", "第${n}題", "#${n}"), by its place ("the last one", "the second draft"), or by what only that question has (its table, its diagram, its topic, its options)? A request that names no question ("it", "this one", "呢題", or nothing) points at question ${n} only if ${n} is the one question in \`attached\`, or else the one question in \`focus\`.`,
    criteria: {
      true: `The request means question ${n} in particular.`,
      false: 'The request means another question, every question, a question that is not on the page, or no question at all.',
    },
  };
}

const ALL: DecideQuestion = {
  type: 'noul',
  instructions: 'Does `request` itself contain a word that means every one of them ("all", "all three", "every", "both", "them", "全部", "每題", "所有")?',
  criteria: { true: 'One of those words is in `request`, about the questions.', false: 'No such word. A request that names no question is NOT about every question.' },
};

const MISSING: DecideQuestion = {
  type: 'noul',
  instructions: 'Does `request` name a question by a number that is NOT in `numbersOnPage` (e.g. "Q45" when the paper has 40 questions)?',
};

const HARDER: DecideQuestion = {
  type: 'noul',
  instructions: 'If `request` asks to change a question, is the change ONLY to make it harder ("harder", "too easy", "太易", "深啲", "more challenging"), with no other change named?',
  criteria: { true: 'Only harder.', false: 'Easier, or a specific change, or not a change at all.' },
};

const EASIER: DecideQuestion = {
  type: 'noul',
  instructions: 'If `request` asks to change a question, is the change ONLY to make it easier ("easier", "too hard", "太難", "易啲", "淺啲"), with no other change named?',
  criteria: { true: 'Only easier.', false: 'Harder, or a specific change, or not a change at all.' },
};

/** Asked only where a DRQ can be planned (k-1037). */
const DRQ: DecideQuestion = {
  type: 'noul',
  instructions:
    'If `request` asks for a NEW question, does it describe a data-response question, named or not: one whole question built on several sources (tables, charts, news extracts, people\'s views), often with an essay that weighs two strategies ("four sources on tourism, then an essay on two policies", "turn this news report into an exam question with sources", "用幾項資料出一條題")?',
  criteria: { true: 'A new question built on several sources, or on a news article or a set of data.', false: 'An MC, a long question with no source or a single table or diagram, or not a new question.' },
};

const PART_WHAT: Record<TurnPart, string> = {
  stem: 'the stem: the question text or scenario itself (its length, wording, context)',
  options: 'the options A to D (the choices, distractors)',
  statements: 'the numbered statements (1), (2), (3), or turning it into a statements format',
  answer: 'which option is the answer (the key)',
  explanation: 'the explanation of the answer',
  diagram: 'the diagram, graph or curves (labels, axes, shifts)',
  table: 'the table (its rows, columns)',
  numbers: 'the numbers or values used (prices, quantities, amounts, currency)',
  language: 'the language: translating, or English vs Chinese wording',
};

const partQuestion = (part: TurnPart): DecideQuestion => ({ type: 'noul', instructions: `If \`request\` asks to change a question, does the change touch ${PART_WHAT[part]}?` });

/** "1–40" style: the numbers printed on the page, short. */
export function numbersLine(nos: readonly number[]): string {
  const sorted = [...new Set(nos)].sort((a, b) => a - b);
  const runs: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j += 1;
    runs.push(i === j ? String(sorted[i]) : `${sorted[i]}–${sorted[j]}`);
    i = j + 1;
  }
  return runs.join(', ');
}

/** The questions Jev is asked about by number, most likely first. */
export function candidatesOf(text: string, ctx: NumContext): number[] {
  const on = new Set(ctx.items.map((i) => i.no));
  const out: number[] = [];
  const add = (n: number | undefined) => n !== undefined && on.has(n) && !out.includes(n) && out.push(n);
  const named = pageNumbers(text);
  for (const n of named) if (n > 0) add(n);
  // "The third question": among the drafts, else the chips, else the page (the rules' order). A bare "the third one" is none (u-ay7u).
  const drafts = ctx.items.filter((i) => i.draft).map((i) => i.no);
  const among = drafts.length ? drafts : (ctx.attached ?? []).length > 1 ? [...(ctx.attached ?? [])] : ctx.items.map((i) => i.no);
  for (const n of named) if (n < 0) add(among[-n - 1]);
  for (const n of ctx.attached ?? []) add(n);
  for (const n of ctx.focus ?? []) add(n);
  add(ctx.hint);
  for (const i of ctx.items) if (i.draft) add(i.no);
  if (/table|表/i.test(text)) for (const i of ctx.items) if (i.table) add(i.no);
  if (/diagram|graph|chart|figure|curve|圖/i.test(text)) for (const i of ctx.items) if (i.figure) add(i.no);
  // "The last one", "the second one" with no drafts: the page's own.
  if (/\blast\b|最後|最尾/i.test(text)) add(ctx.items.at(-1)?.no);
  return out.slice(0, MAX_CANDIDATES);
}

/** A question as Jev is told of it: short. */
const brief = (i: Item) => ({ no: i.no, kind: i.kind, ...(i.draft ? { draft: true } : {}), ...(i.empty ? { empty: true } : { start: i.start }), ...(i.table ? { table: true } : {}), ...(i.figure ? { figure: true } : {}) });

export function buildPlanRead(text: string, ctx: NumContext, signal: AbortSignal): DecideRequest {
  const candidates = candidatesOf(text, ctx);
  const questions: Record<string, DecideQuestion> = { intent: INTENT, all: ALL, missing: MISSING, harder: HARDER, easier: EASIER };
  if (canPlanDrq(ctx)) questions.drq = DRQ;
  for (const n of candidates) questions[`q${n}`] = numberQuestion(n);
  for (const p of TURN_PARTS) questions[`part_${p}`] = partQuestion(p);
  const items = ctx.items.filter((i) => candidates.includes(i.no));
  return {
    feature: 'studio.read',
    state: {
      request: text.trim(),
      questions: items.map(brief),
      numbersOnPage: numbersLine(ctx.items.map((i) => i.no)),
      attached: [...(ctx.attached ?? [])],
      focus: [...(ctx.focus ?? [])],
    },
    questions,
    signal,
  };
}

const noul = (a: Record<string, DecideAnswer>, k: string): number | undefined => {
  const x = a[k];
  return x?.type === 'noul' ? x.noul : undefined;
};

/** The plan kinds Jev's intents become (several questions changed is a rewrite). */
const KIND: Record<Exclude<JevIntent, 'like'>, NumPlanKind> = { new: 'new', change: 'change', explanation: 'explanation', answer: 'answer', wording: 'wording' };
/** Another reading worth offering under "Not that" from Jev's probabilities. */
const OTHER_MIN = 0.15;

/**
 * Jev's answers → a reading (never sure: a plan card or a question back), or undefined when in
 * doubt (the main model reads it). `rules` is the rules' reading: it lends the count, MC/LQ, how
 * and parts when Jev isn't sure of them. Pure.
 */
export function routePlanRead(result: Pick<DecideResult, 'answers' | 'fallback'>, text: string, ctx: NumContext, rules: Reading): Reading | undefined {
  if (result.fallback) return undefined;
  const a = result.answers;
  const intent = a.intent;
  if (intent?.type !== 'choice') return undefined;
  const kind = intent.choice as JevIntent;
  if (!(kind in KIND) && kind !== 'like') return undefined;
  const top = intent.probabilities[kind] ?? intent.confidence ?? 0;
  if (top < (kind === 'like' ? ANOTHER_MIN : INTENT_MIN)) return undefined;

  const candidates = candidatesOf(text, ctx);
  const scores = candidates.map((n) => ({ no: n, p: noul(a, `q${n}`) }));
  if (scores.some((s) => s.p === undefined) || noul(a, 'all') === undefined || noul(a, 'missing') === undefined) return undefined;
  const isMc = (n: number) => ctx.items.find((i) => i.no === n)?.kind === 'mc';

  const guess = rules.plan;
  const how = howOf(a) ?? guess?.how ?? 'change';
  const parts = partsOf(a, guess?.parts ?? []) ?? guess?.parts ?? [];
  const drq = canPlanDrq(ctx) && (noul(a, 'drq') ?? 0) >= FLAG_MIN;
  const plan = (k: NumPlanKind, targets: number[], extra: Partial<NumPlan> = {}): NumPlan => ({
    kind: k,
    targets: k === 'new' ? [] : targets,
    how: k === 'change' || k === 'rewrite' ? how : 'change',
    parts: k === 'change' || k === 'rewrite' ? parts : [],
    ...(k === 'new' && guess?.kind === 'new' && guess.count !== undefined ? { count: guess.count } : {}),
    ...(k === 'new' && guess?.kind === 'new' && guess.qkind ? { qkind: guess.qkind } : {}),
    ...(k === 'new' && guess?.kind === 'new' && guess.marks ? { marks: guess.marks } : {}),
    ...(k === 'new' && drq ? { qkind: 'lq' as const, drq: true as const } : {}),
    ...extra,
  });
  const forKind = (k: JevIntent, targets: number[]): NumPlan[] => {
    if (k === 'new') return [plan('new', [])];
    if (k === 'like') return targets.length === 1 ? [plan('new', [], { like: targets[0] })] : targets.map((n) => plan('new', [], { like: n }));
    if (k === 'explanation') return targets.filter(isMc).length ? [plan('explanation', targets.filter(isMc))] : [];
    if (k === 'change') return [plan(targets.length > 1 ? 'rewrite' : 'change', targets)];
    return [plan(KIND[k], targets)];
  };
  /** Readings Jev gave some weight to, on the same questions: "Not that ▾". */
  const othersFor = (targets: number[], best: NumPlan | undefined): NumPlan[] =>
    (Object.entries(intent.probabilities) as Array<[JevIntent, number]>)
      .filter(([k, p]) => k !== kind && p >= OTHER_MIN && (k in KIND || k === 'like'))
      .sort((x, y) => y[1] - x[1])
      .flatMap(([k]) => (k === 'new' || targets.length ? forKind(k, targets) : []))
      .filter((o) => !best || o.kind !== best.kind || o.like !== best.like);
  const done = (best: NumPlan | undefined, others: NumPlan[]): Reading => ({ ...(best ? { plan: best } : {}), others, sure: false, by: 'jev' });
  /** A question back: this reading on each candidate. */
  const which = (offered: number[]): Reading => {
    // Never an empty "which?" when the page has something to offer: the rules' readings, else a short paper's questions.
    const fromRules = [...new Set([...(rules.plan ? [rules.plan] : []), ...rules.others].flatMap((o) => o.targets))];
    const short = ctx.items.length <= MAX_CHOICES ? ctx.items.map((i) => i.no) : [];
    // One half-named question among several in view is not a choice: the rules' candidates join it ("the stem is too long" with three drafts in focus).
    const base = offered.length === 1 && fromRules.length > 1 ? [...new Set([...offered, ...fromRules])].sort((x, y) => x - y) : offered;
    const list = (base.length ? base : candidates.length ? candidates : fromRules.length ? fromRules : short).slice(0, MAX_CHOICES);
    const each = kind === 'new' ? [plan('new', [])] : list.flatMap((n) => forKind(kind, [n]));
    return done(undefined, [...each, ...(kind === 'change' && list.length > 1 ? [plan('rewrite', list)] : [])]);
  };

  if (kind === 'new') {
    const yes = scores.filter((s) => (s.p ?? 0) >= DRAFT_YES).map((s) => s.no);
    const best = plan('new', []);
    return done(best, [...(yes.length === 1 ? [plan('new', [], { like: yes[0] }), plan('change', yes)] : []), ...othersFor(yes, best).filter((o) => o.kind !== 'new')]);
  }
  // A number that isn't on the page: ask which.
  if ((noul(a, 'missing') ?? 0) >= FLAG_MIN) return which([]);
  let targets: number[];
  if ((noul(a, 'all') ?? 0) >= FLAG_MIN) {
    const attached = (ctx.attached ?? []).filter((n) => candidates.includes(n));
    const focus = (ctx.focus ?? []).filter((n) => candidates.includes(n));
    const drafts = ctx.items.filter((i) => i.draft).map((i) => i.no);
    targets = attached.length > 1 ? attached : focus.length > 1 ? focus : drafts;
    if (!targets.length) return which([]);
  } else {
    const yes = scores.filter((s) => (s.p ?? 0) >= DRAFT_YES).map((s) => s.no);
    const maybe = scores.filter((s) => (s.p ?? 0) >= DRAFT_MAYBE && (s.p ?? 0) < DRAFT_YES).map((s) => s.no);
    if (maybe.length) return which([...yes, ...maybe].sort((x, y) => x - y));
    if (yes.length) targets = yes;
    else {
      // Nothing named: the one attached, else the one in focus (the rules' rule).
      const attached = ctx.attached ?? [];
      const focus = ctx.focus ?? [];
      if (attached.length) targets = [...attached];
      else if (focus.length === 1) targets = [...focus];
      else return which(focus.length ? [...focus] : []);
    }
  }
  if (kind === 'like' && targets.length > 1) return which(targets);
  const best = forKind(kind, targets)[0];
  if (!best) return which(targets);
  return done(best, othersFor(targets, best));
}

function howOf(a: Record<string, DecideAnswer>): 'harder' | 'easier' | undefined {
  // Reword and a new focus come from the rules' words; Jev is asked only about difficulty.
  const h = noul(a, 'harder');
  const e = noul(a, 'easier');
  if (h === undefined || e === undefined) return undefined;
  if (h >= HOW_MIN && e < DRAFT_MAYBE) return 'harder';
  if (e >= HOW_MIN && h < DRAFT_MAYBE) return 'easier';
  return undefined;
}

/** The parts Jev is sure of (k-0567's rule: a diagram the words saw and Jev half-saw is kept). */
function partsOf(a: Record<string, DecideAnswer>, local: readonly TurnPart[]): TurnPart[] | undefined {
  const out = TURN_PARTS.filter((p) => (noul(a, `part_${p}`) ?? 0) >= PART_MIN);
  if (!out.length) return undefined;
  if (!out.includes('diagram') && local.includes('diagram') && (noul(a, 'part_diagram') ?? 0) >= DRAFT_MAYBE) out.push('diagram');
  return out;
}
