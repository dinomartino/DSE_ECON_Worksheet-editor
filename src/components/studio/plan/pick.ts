import { create } from 'zustand';
import type { TurnPart } from '@/questionStudio/understand';
import type { Plan, ReadContext, RulesRead, Target } from './types';

/**
 * The target chips under the box (k-0964 B, `Outbox/k-0964/PROPOSAL.md`): while one MC question
 * or draft is in view, the line under the box shows what a message would touch, as chips:
 * Stem · Options (A B C D) · Key · Explanation · Whole | New · Ask. The rules light them as the
 * teacher types; a tap changes them, and Send then runs what is lit, read by nobody (nothing is
 * spent on reading). A tap is kept for that question only, until the box empties or the message
 * is sent.
 */

/** The parts a chip names; a change's other parts (numbers, a diagram) stay as the rules read them. */
export const CHIP_PARTS = ['stem', 'options', 'answer', 'explanation'] as const;
export type ChipPart = (typeof CHIP_PARTS)[number];

/** What the chips say: a change of these parts ([] = the whole question), a new question, or a question about it. */
export interface Pick {
  mode: 'change' | 'new' | 'ask';
  parts: TurnPart[];
  /** Which options, 0 = A ([] = whichever the change needs). Only with the `options` part. */
  options: number[];
}

/** Four options: every DSE MC has A–D. */
export const OPTION_COUNT = 4;

const sameTarget = (a: Target, b: Target): boolean =>
  a.kind === b.kind && (a.kind === 'question' ? a.questionId === (b as typeof a).questionId : a.draftId === (b as Exclude<Target, { kind: 'question' }>).draftId);

export const targetKey = (t: Target): string => `${t.kind}:${t.kind === 'question' ? t.questionId : t.draftId}`;

/** The one question a plan works on, when it works on one. */
function oneTarget(plan: Plan | undefined): Target | undefined {
  if (!plan || plan.kind === 'new') return undefined;
  if (plan.kind === 'change') return plan.target;
  return plan.targets.length === 1 ? plan.targets[0] : undefined;
}

/**
 * The question the chips are about: the one the rules' plan names, else the one chip attached,
 * else the one question the last plan worked on. Only an MC question or MC draft with words: an
 * LQ keeps the plain line, and an empty question is drafted into, part by part meaning nothing.
 */
export function chipTarget(ctx: ReadContext, rules: RulesRead): Target | undefined {
  const one = (ts: readonly Target[]) => (ts.length === 1 ? ts[0] : undefined);
  // A plan on several questions has no one question to show parts of.
  const target = rules.plan && rules.plan.kind !== 'new' ? oneTarget(rules.plan) : ctx.attached.length ? one(ctx.attached) : one(ctx.focus);
  if (!target || target.kind === 'longDraft') return undefined;
  const item = ctx.items.find((i) => sameTarget(i.target, target));
  return item && item.mc && !item.empty ? item.target : undefined;
}

/** What the rules' plan lights on the chips of `target`; undefined = nothing lit (the reader will read it). */
export function pickOf(plan: Plan | undefined, target: Target): Pick | undefined {
  if (!plan) return undefined;
  if (plan.kind === 'new') return { mode: 'new', parts: [], options: [] };
  const on = oneTarget(plan);
  if (!on || !sameTarget(on, target)) return undefined;
  if (plan.kind === 'answer') return { mode: 'ask', parts: [], options: [] };
  if (plan.kind === 'explanation') return { mode: 'change', parts: ['explanation'], options: [] };
  if (plan.kind === 'wording') return { mode: 'change', parts: ['language'], options: [] };
  return { mode: 'change', parts: [...plan.parts], options: plan.parts.includes('options') ? [...(plan.options ?? [])] : [] };
}

const ORDER: readonly TurnPart[] = ['stem', 'statements', 'options', 'answer', 'explanation', 'diagram', 'table', 'numbers', 'language'];
const ordered = (parts: readonly TurnPart[]): TurnPart[] => ORDER.filter((p) => parts.includes(p));

/** A chip tapped: what the chips say next. `from`: what they said (undefined = nothing lit). */
export function tap(from: Pick | undefined, chip: ChipPart | 'whole' | 'new' | 'ask' | { option: number }): Pick {
  if (chip === 'whole') return { mode: 'change', parts: [], options: [] };
  if (chip === 'new' || chip === 'ask') return { mode: chip, parts: [], options: [] };
  const base: Pick = from?.mode === 'change' ? from : { mode: 'change', parts: [], options: [] };
  if (typeof chip === 'object') {
    // A letter: that option in or out; the options part comes with it.
    const options = base.options.includes(chip.option) ? base.options.filter((o) => o !== chip.option) : [...base.options, chip.option].sort((a, b) => a - b);
    return { mode: 'change', parts: ordered([...base.parts, 'options']), options };
  }
  const on = base.parts.includes(chip);
  const parts = on ? base.parts.filter((p) => p !== chip) : [...base.parts, chip];
  return { mode: 'change', parts: ordered(parts), options: chip === 'options' && on ? [] : base.options };
}

/** The plan the chips say for `target`; the rules' own way of changing it (harder, reword…) kept. */
export function planOfPick(pick: Pick, target: Target, rules: RulesRead): Plan {
  if (pick.mode === 'ask') return { kind: 'answer', targets: [target] };
  if (pick.mode === 'new') {
    const said = [rules.plan, ...rules.others].find((p): p is Extract<Plan, { kind: 'new' }> => p?.kind === 'new');
    return said ?? { kind: 'new', qtype: 'mc', count: 1 };
  }
  const how = rules.plan?.kind === 'change' || rules.plan?.kind === 'rewrite' ? rules.plan.how : 'change';
  const options = pick.parts.includes('options') && pick.options.length ? { options: [...pick.options] } : {};
  return { kind: 'change', target, how, parts: [...pick.parts], ...options };
}

interface PickState {
  /** The question the tap was for (`targetKey`); a tap for another question is not used. */
  key?: string;
  pick?: Pick;
}

/** The chips' tap, kept until the box empties or the message is sent. */
export const usePick = create<PickState>(() => ({}));

export function setPick(target: Target, pick: Pick): void {
  usePick.setState({ key: targetKey(target), pick });
}

export function clearPick(): void {
  if (usePick.getState().pick) usePick.setState({ key: undefined, pick: undefined });
}

/** The teacher's tap for `target`, if any. */
function tappedFor(target: Target): Pick | undefined {
  const { key, pick } = usePick.getState();
  return pick && key === targetKey(target) ? pick : undefined;
}

/** What the chips show for this message: the tap if there is one, else what the rules light. */
export function chipsOf(ctx: ReadContext, rules: RulesRead): { target: Target; pick: Pick | undefined; tapped: boolean } | undefined {
  const target = chipTarget(ctx, rules);
  if (!target) return undefined;
  const tapped = tappedFor(target);
  return { target, pick: tapped ?? pickOf(rules.plan, target), tapped: tapped !== undefined };
}

/** The plan a tap chose for this message, run on Send as a sure one; the rules' readings become its others. */
export function pickedPlan(ctx: ReadContext, rules: RulesRead): { plan: Plan; others: Plan[] } | undefined {
  const target = chipTarget(ctx, rules);
  const tapped = target ? tappedFor(target) : undefined;
  // ＋ New on a message whose type can't be told: still asked (k-1137).
  if (!target || !tapped || (tapped.mode === 'new' && rules.askKind)) return undefined;
  const plan = planOfPick(tapped, target, rules);
  const key = JSON.stringify(plan);
  const others = [rules.plan, ...rules.others].filter((p): p is Plan => p !== undefined && JSON.stringify(p) !== key);
  return { plan, others };
}

/**
 * What Send does with a message, before any read: a tapped pick or the rules' sure plan runs
 * (`go`), or waits on its card when this chat can't run it; a part the rules are unsure of (D)
 * waits on its card with the other parts one tap away. Undefined: the reader reads it.
 */
export function sendDecision(ctx: ReadContext, rules: RulesRead, runnable: (plan: Plan) => boolean): { plan: Plan; others: Plan[]; go: boolean } | undefined {
  const picked = pickedPlan(ctx, rules);
  if (picked) return { ...picked, go: runnable(picked.plan) };
  if (rules.plan && rules.sure) return { plan: rules.plan, others: rules.others, go: runnable(rules.plan) };
  if (rules.plan && rules.confirm) return { plan: rules.plan, others: rules.others, go: false };
  return undefined;
}
