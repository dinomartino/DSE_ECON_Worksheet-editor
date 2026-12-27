import { textTokens, type CreditJob } from '@/ai/credits';
import { AiError } from '@/ai/types';
// Not from '../chat/engine': that loads the registry and the editor, 270 files for one number (k-1097).
import { READ_TIMEOUT_MS } from '@/questionStudio/jevRead';
import { DRQ_CHAT } from '../drq/flag';
import { readKind, spellOutCost } from '@/questionStudio/questionKind';
import type { ListedItem } from './paperList';
import { buildPlanRead, routePlanRead } from './readJev';
import { buildIntentRequest, readIntent } from './readMain';
import { countOf, drqMarksOf, levelOf, marksOf, readRules, saysDrq, saysMc, type Item, type NumContext, type NumPlan, type Reading } from './rules';
import type { PaperItem, Plan, ReadContext, Reader, ReadResult, RulesRead, Target } from './types';

/**
 * The ✦ chat's reader (k-0876 step 3, DESIGN § 3; the reader's side of `plan/types.ts`, note
 * `Outbox/k-0876/step3-interface.md`): what a message wants, before anything is spent.
 *
 * 1. The rules (`rules.ts:readRules`), free and instant, as the teacher types. Sure → that plan
 *    (it was on screen under the box before Send, so it runs).
 * 2. On DSEcon Mentor credits (`deps.jev`), Jev (`readJev.ts`, `studio.read`, about 0.05
 *    credits). A plan or a question back when it is sure enough; failing, the main read.
 * 3. Else the main model's intent-only read (`readMain.ts`, `studio.pick`, the paper list and no
 *    syllabus, about 2 credits).
 *
 * A read by 2 or 3 is never sure: a plan card waits for Go, or a question back offers one button
 * per reading. Nothing here writes a question. The rules work on printed numbers; this module
 * turns their plans into the contract's `Target`s.
 */

// ── the contract ↔ the rules' numbers ───────────────────────────────────

export const sameTarget = (a: Target, b: Target): boolean =>
  a.kind === 'question' ? b.kind === 'question' && a.questionId === b.questionId : b.kind === a.kind && a.draftId === b.draftId;

const noOf = (t: Target): number => (/^\d+$/.test(t.number.trim()) ? Number(t.number) : NaN);

/** The paper list as the rules see it (by printed number; `ListedItem`'s table/figure flags kept). */
export function itemsOf(items: readonly PaperItem[]): Item[] {
  return items.map((i) => {
    const listed = i as ListedItem;
    return {
      no: noOf(i.target),
      kind: i.mc ? 'mc' : 'lq',
      empty: i.empty,
      start: i.text,
      ...(i.keyPoint ? { keyPoint: i.keyPoint } : {}),
      ...(i.target.kind !== 'question' ? { draft: true as const } : {}),
      ...(listed.table ? { table: true as const } : {}),
      ...(listed.figure ? { figure: true as const } : {}),
    };
  });
}

/** A target's page number when it is on the page. */
const numberOn = (ctx: ReadContext, t: Target): number | undefined => {
  const n = noOf(t);
  return Number.isInteger(n) && ctx.items.some((i) => sameTarget(i.target, t)) ? n : undefined;
};

/** The context in the rules' numbers. ⚙'s MC pin and the cursor's section only decide a new plan's type (`plansOf`). */
export function numContext(ctx: ReadContext): NumContext {
  const nos = (ts: readonly Target[]) => ts.map((t) => numberOn(ctx, t)).filter((n): n is number => n !== undefined);
  const hint = ctx.selected ? numberOn(ctx, ctx.selected) : undefined;
  return {
    items: itemsOf(ctx.items),
    attached: nos(ctx.attached),
    focus: nos(ctx.focus),
    ...(hint !== undefined ? { hint } : {}),
    ...(ctx.kind === 'lq' ? { lqHint: true } : {}),
    ...(ctx.kind === 'mc' ? { mcHint: true } : {}),
    ...(ctx.paper === 'paper1' ? { paper1: true } : {}),
    ...(DRQ_CHAT ? { drq: true } : {}),
    ...(ctx.refs > 0 ? { refs: ctx.refs } : {}),
  };
}

const uniqTargets = (ts: readonly Target[]): Target[] => ts.filter((t, i) => ts.findIndex((u) => sameTarget(t, u)) === i);

/**
 * The questions a printed number means. Numbering restarts by section, so a number can print
 * twice: then the one(s) attached, in focus or selected, else every one (the rules ask back).
 */
function targetsOf(no: number, ctx: ReadContext): Target[] {
  const all = ctx.items.filter((i) => noOf(i.target) === no).map((i) => i.target);
  if (all.length <= 1) return all;
  const known = uniqTargets([...ctx.attached, ...ctx.focus, ...(ctx.selected ? [ctx.selected] : [])].filter((t) => all.some((a) => sameTarget(a, t))));
  return known.length ? known : all;
}

/** A rules plan as the contract's plans: one, or one per question when a number prints twice. */
export function plansOf(p: NumPlan, ctx: ReadContext): Plan[] {
  const targets = uniqTargets(p.targets.flatMap((n) => targetsOf(n, ctx)));
  switch (p.kind) {
    case 'new': {
      const make = (like?: Target): Plan => {
        const model = like ? ctx.items.find((i) => sameTarget(i.target, like)) : undefined;
        const likeMc = model?.mc;
        // A DRQ by its name, or one more like a DRQ of the paper (unless the words say MC or LQ).
        const drq = DRQ_CHAT && (p.drq === true || (model?.drq === true && ctx.paper !== 'paper1' && (p.qkind === undefined || (p.qkind === 'lq' && ctx.kind === 'lq'))));
        if (drq) return { kind: 'new', qtype: 'lq', drq: true, count: p.count ?? 1, ...(like ? { like } : {}), ...(p.marks ? { marks: p.marks } : {}), ...(p.level ? { level: p.level } : {}) };
        const qtype = ctx.paper === 'paper1' ? 'mc' : (p.qkind ?? (likeMc === undefined ? undefined : likeMc ? 'mc' : 'lq') ?? ctx.kind ?? (ctx.cursorLq ? 'lq' : 'mc'));
        return { kind: 'new', qtype, count: p.count ?? 1, ...(like ? { like } : {}), ...(qtype === 'lq' && p.marks ? { marks: p.marks } : {}), ...(p.level ? { level: p.level } : {}) };
      };
      if (p.like === undefined) return [make()];
      return targetsOf(p.like, ctx).map(make);
    }
    case 'change':
    case 'rewrite': {
      const letters = p.options?.length ? { options: [...p.options] } : {};
      if (targets.length > 1) return p.kind === 'rewrite' ? [{ kind: 'rewrite', targets, how: p.how, parts: p.parts, ...letters }] : targets.map((target) => ({ kind: 'change', target, how: p.how, parts: p.parts, ...letters }));
      return targets.map((target) => ({ kind: 'change', target, how: p.how, parts: p.parts, ...letters }));
    }
    case 'explanation':
    case 'wording':
    case 'answer':
      return targets.length ? [{ kind: p.kind, targets }] : [];
  }
}

/** The questions a plan is about (for a question back's `about`). */
export const targetsIn = (p: Plan): Target[] => ('target' in p ? [p.target] : 'targets' in p ? p.targets : p.like ? [p.like] : []);

const planKey = (p: Plan): string =>
  [p.kind, ...targetsIn(p).map((t) => (t.kind === 'question' ? `q:${t.questionId}` : `${t.kind}:${t.draftId}`)), 'how' in p ? p.how : '', 'parts' in p && Array.isArray(p.parts) ? p.parts.join(',') : '', ...(p.kind === 'new' ? [p.qtype] : []), ...('drq' in p && p.drq ? ['drq'] : [])].join('|');

const uniqPlans = (ps: readonly Plan[]): Plan[] => ps.filter((p, i) => ps.findIndex((q) => planKey(q) === planKey(p)) === i);

function toRulesRead(r: Reading, ctx: ReadContext): RulesRead {
  const best = r.plan ? plansOf(r.plan, ctx) : [];
  const others = uniqPlans(r.others.flatMap((o) => plansOf(o, ctx)));
  // One plan: the plan line, or the plan card. Several (a number printed twice): ask which.
  if (best.length === 1) return { plan: best[0], sure: r.sure, ...(r.confirm ? { confirm: true } : {}), others: others.filter((o) => planKey(o) !== planKey(best[0])) };
  return { sure: false, others: uniqPlans([...best, ...others]), ...(r.askKind ? { askKind: true } : {}) };
}

function toResult(r: Reading, ctx: ReadContext): ReadResult {
  const read = toRulesRead(r, ctx);
  if (read.plan) return { route: 'plan', plan: read.plan, others: read.others, by: r.by };
  return { route: 'ask', choices: read.others, about: uniqTargets(read.others.flatMap(targetsIn)), by: r.by };
}

/** A new plan from Jev or the main read keeps the count, type, marks and level the words said. */
function withWords(r: Reading, local: Reading, text: string): Reading {
  const guess = local.plan?.kind === 'new' ? local.plan : undefined;
  // "For my weaker students" (k-0908): the level is the words', whoever read the plan.
  const level = levelOf(text);
  // Its name in the words settles a DRQ (k-1029); without it, the AI read says (k-1037), unless the words say MC.
  const said = readKind(text);
  const drq = DRQ_CHAT && saysDrq(text) && said.kind !== 'mc';
  const fill = (p: NumPlan): NumPlan => {
    if (p.kind !== 'new') return p;
    if (drq) return { ...p, qkind: 'lq', drq: true, ...(guess?.count ? { count: guess.count } : {}), ...(guess?.marks ? { marks: guess.marks } : {}), ...(level ? { level } : {}) };
    if (p.drq && !saysMc(text)) {
      const { marks: _marks, ...rest } = p;
      void _marks;
      const marks = drqMarksOf(text);
      return { ...rest, ...(marks ? { marks } : {}), ...(level ? { level } : {}) };
    }
    const { drq: _drq, qkind: _read, ...asked } = p;
    void _drq;
    void _read;
    const count = p.count ?? countOf(text);
    // The type the words name wins over the read; an "MC" that is marginal cost can't have made it one (k-1137).
    const read = p.qkind === 'mc' && !said.kind && spellOutCost(text) !== text ? undefined : p.qkind;
    const qkind = p.drq ? 'mc' : (said.kind ?? read ?? guess?.qkind);
    const marks = p.marks ?? marksOf(text);
    return { ...asked, ...(count !== undefined ? { count } : {}), ...(qkind ? { qkind } : {}), ...(marks ? { marks } : {}), ...(level ? { level } : {}) };
  };
  return { ...r, ...(r.plan ? { plan: fill(r.plan) } : {}), others: r.others.map(fill) };
}

/** An empty box: with references, New "like these" waiting for Go (a reference alone never means New sure); else nothing. Whole DRQs plan a DRQ (k-1092), unless ⚙ is on MC or the paper is Paper 1. */
function emptyBox(ctx: ReadContext): RulesRead {
  if (ctx.refs <= 0) return { sure: false, others: [] };
  const drq = ctx.refsDrq === true && ctx.kind !== 'mc' && ctx.paper !== 'paper1';
  return { plan: plansOf({ kind: 'new', targets: [], how: 'change', parts: [], ...(drq ? { drq: true as const } : {}) }, ctx)[0], sure: false, others: [] };
}

// ── the reader ───────────────────────────────────────────────────────────

/** A plan back is about 60 tokens of JSON; the readings offered, about 20 each. */
const MAIN_OUT_TOKENS = 160;

export const reader: Reader = {
  rules(ctx) {
    if (!ctx.text.trim()) return emptyBox(ctx);
    return toRulesRead(readRules(ctx.text, numContext(ctx)), ctx);
  },

  async read(ctx, deps, signal) {
    signal.throwIfAborted();
    const text = ctx.text;
    if (!text.trim()) {
      const box = emptyBox(ctx);
      return box.plan ? { route: 'plan', plan: box.plan, others: [], by: 'rules' } : { route: 'ask', choices: [], about: [], by: 'rules' };
    }
    const nctx = numContext(ctx);
    const local = readRules(text, nctx);
    // Sure, sure but for which part (k-0964 D), or MC or LQ to be asked (k-1137): nothing read or spent.
    if (local.sure || local.confirm || local.askKind) return toResult(local, ctx);

    if (deps.jev && typeof deps.client.decide === 'function') {
      try {
        const res = await deps.client.decide({ ...buildPlanRead(text, nctx, signal), timeoutMs: READ_TIMEOUT_MS });
        const routed = res ? routePlanRead(res, text, nctx, local) : undefined;
        if (routed) return toResult(withWords(routed, local, text), ctx);
      } catch {
        // Jev failing is the main read, never an error.
      }
    }
    signal.throwIfAborted();
    const read = await readIntent(text, nctx, deps, signal);
    signal.throwIfAborted();
    if (read.ok) return toResult(withWords(read.reading, local, text), ctx);
    throw new AiError(read.error);
  },

  readJob(ctx, deps) {
    if (!ctx.text.trim()) return null;
    const nctx = numContext(ctx);
    const local = readRules(ctx.text, nctx);
    if (local.sure || local.confirm || local.askKind) return null;
    const signal = new AbortController().signal;
    if (deps.jev) {
      // Jev bills the state and each question's own words once per question, no output.
      const jev = buildPlanRead(ctx.text, nctx, signal);
      const state = textTokens(JSON.stringify(jev.state));
      const decideInputTokens = Object.values(jev.questions).reduce((sum, q) => sum + state + textTokens(JSON.stringify(q)), 0);
      return { inputTokens: decideInputTokens, outputTokens: 0, decideInputTokens, feature: 'studio.read' };
    }
    const main = buildIntentRequest(ctx.text, nctx, undefined, signal);
    return { inputTokens: textTokens(main.system) + textTokens(main.turns.map((t) => t.content).join('\n')), outputTokens: MAIN_OUT_TOKENS, feature: 'studio.pick' } satisfies CreditJob;
  },
};
