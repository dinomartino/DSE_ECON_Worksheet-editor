import { afterEach, describe, expect, it } from 'vitest';
import type { TurnPart } from '@/questionStudio/understand';
import { chipTarget, clearPick, pickOf, planOfPick, sendDecision, setPick, tap, usePick } from './pick';
import type { PaperItem, Plan, ReadContext, RulesRead, Target } from './types';

/**
 * The target chips (k-0964 B, PROPOSAL.md mock 1): Stem · Options (A B C D) · Key · Explanation ·
 * Whole | New · Ask, for the one MC question in view; a tap decides what Send runs.
 */

const q = (n: number): Target => ({ kind: 'question', questionId: `q${n}`, number: String(n) });
const draft: Target = { kind: 'draft', draftId: 'd1', number: '16' };
const long: Target = { kind: 'longDraft', draftId: 'l1', number: '17' };
const item = (target: Target, more: Partial<PaperItem> = {}): PaperItem => ({ target, mc: true, empty: false, text: '', ...more });
const ITEMS = [item(q(1)), item(q(2)), item(q(3), { empty: true }), item(q(4), { mc: false }), item(draft), item(long, { mc: false })];
const ctx = (more: Partial<ReadContext> = {}): ReadContext => ({ text: 'x', attached: [], focus: [], refs: 0, paper: 'paper1', cursorLq: false, items: ITEMS, ...more });
const unsure: RulesRead = { sure: false, others: [] };
const change = (target: Target, parts: TurnPart[] = [], options?: number[]): Plan => ({ kind: 'change', target, how: 'change', parts, ...(options ? { options } : {}) });

afterEach(() => clearPick());

describe('which question the chips are about', () => {
  it('the one the rules name, else the one attached, else the one in focus', () => {
    expect(chipTarget(ctx({ attached: [q(2)] }), { sure: true, plan: change(q(1)), others: [] })).toEqual(q(1));
    expect(chipTarget(ctx({ attached: [q(2)], focus: [q(1)] }), unsure)).toEqual(q(2));
    expect(chipTarget(ctx({ focus: [draft] }), unsure)).toEqual(draft);
    // A New plan keeps the question in view.
    expect(chipTarget(ctx({ attached: [q(1)] }), { sure: true, plan: { kind: 'new', qtype: 'mc', count: 1 }, others: [] })).toEqual(q(1));
  });

  it('none for several questions, an LQ, an empty question or nothing in view', () => {
    expect(chipTarget(ctx({ attached: [q(1), q(2)] }), unsure)).toBeUndefined();
    expect(chipTarget(ctx({ focus: [q(1), q(2)] }), unsure)).toBeUndefined();
    expect(chipTarget(ctx(), { sure: true, plan: { kind: 'rewrite', targets: [q(1), q(2)], how: 'harder', parts: [] }, others: [] })).toBeUndefined();
    expect(chipTarget(ctx({ attached: [q(4)] }), unsure)).toBeUndefined();
    expect(chipTarget(ctx({ attached: [long] }), unsure)).toBeUndefined();
    expect(chipTarget(ctx({ attached: [q(3)] }), unsure)).toBeUndefined();
    expect(chipTarget(ctx(), unsure)).toBeUndefined();
  });
});

describe('what is lit, and a tap', () => {
  it('the rules\' plan lights its parts and letters; New and Ask light themselves; nothing when they can\'t tell', () => {
    expect(pickOf(change(q(1), ['options', 'explanation'], [0, 3]), q(1))).toEqual({ mode: 'change', parts: ['options', 'explanation'], options: [0, 3] });
    expect(pickOf(change(q(1)), q(1))).toEqual({ mode: 'change', parts: [], options: [] });
    expect(pickOf({ kind: 'answer', targets: [q(1)] }, q(1))?.mode).toBe('ask');
    expect(pickOf({ kind: 'new', qtype: 'mc', count: 1 }, q(1))?.mode).toBe('new');
    expect(pickOf({ kind: 'explanation', targets: [q(1)] }, q(1))).toEqual({ mode: 'change', parts: ['explanation'], options: [] });
    expect(pickOf(undefined, q(1))).toBeUndefined();
    expect(pickOf(change(q(2)), q(1))).toBeUndefined();
  });

  it('a part toggles; a letter brings the options with it; Whole clears; off the last part is the whole question', () => {
    const d = tap(undefined, { option: 3 });
    expect(d).toEqual({ mode: 'change', parts: ['options'], options: [3] });
    const ad = tap(d, { option: 0 });
    expect(ad.options).toEqual([0, 3]);
    const withExplanation = tap(ad, 'explanation');
    expect(withExplanation).toEqual({ mode: 'change', parts: ['options', 'explanation'], options: [0, 3] });
    // Options off: its letters go too.
    expect(tap(withExplanation, 'options')).toEqual({ mode: 'change', parts: ['explanation'], options: [] });
    expect(tap(tap(undefined, 'stem'), 'stem')).toEqual({ mode: 'change', parts: [], options: [] });
    expect(tap(withExplanation, 'whole')).toEqual({ mode: 'change', parts: [], options: [] });
    // From New or Ask, a part is a change again.
    expect(tap({ mode: 'new', parts: [], options: [] }, 'stem')).toEqual({ mode: 'change', parts: ['stem'], options: [] });
  });

  it('the plan a pick says, the rules\' own way of changing kept', () => {
    const rules: RulesRead = { sure: true, plan: { kind: 'change', target: q(1), how: 'harder', parts: [] }, others: [{ kind: 'new', qtype: 'mc', count: 2 }] };
    expect(planOfPick({ mode: 'change', parts: ['options'], options: [1] }, q(1), rules)).toEqual({ kind: 'change', target: q(1), how: 'harder', parts: ['options'], options: [1] });
    expect(planOfPick({ mode: 'change', parts: ['stem'], options: [] }, q(1), unsure)).toEqual({ kind: 'change', target: q(1), how: 'change', parts: ['stem'] });
    expect(planOfPick({ mode: 'new', parts: [], options: [] }, q(1), rules)).toEqual({ kind: 'new', qtype: 'mc', count: 2 });
    expect(planOfPick({ mode: 'new', parts: [], options: [] }, q(1), unsure)).toEqual({ kind: 'new', qtype: 'mc', count: 1 });
    expect(planOfPick({ mode: 'ask', parts: [], options: [] }, q(1), rules)).toEqual({ kind: 'answer', targets: [q(1)] });
  });
});

describe('what Send does before any read', () => {
  const runs = () => true;
  it('a tap runs as shown; the rules\' readings become its others', () => {
    const c = ctx({ attached: [q(1)] });
    const rules: RulesRead = { sure: false, others: [change(q(1)), { kind: 'new', qtype: 'mc', count: 1 }] };
    expect(sendDecision(c, rules, runs)).toBeUndefined();
    setPick(q(1), tap(undefined, 'explanation'));
    expect(sendDecision(c, rules, runs)).toEqual({ plan: change(q(1), ['explanation']), others: rules.others, go: true });
    // Another question's tap is not this one's.
    expect(sendDecision(ctx({ attached: [q(2)] }), rules, runs)).toBeUndefined();
    clearPick();
    expect(usePick.getState().pick).toBeUndefined();
  });

  it('the rules\' sure plan goes; one they are unsure of the part of waits on its card; neither is read', () => {
    const c = ctx({ attached: [q(1)] });
    expect(sendDecision(c, { sure: true, plan: change(q(1)), others: [] }, runs)).toEqual({ plan: change(q(1)), others: [], go: true });
    expect(sendDecision(c, { sure: true, plan: change(q(1)), others: [] }, () => false)?.go).toBe(false);
    expect(sendDecision(c, { sure: false, confirm: true, plan: change(q(1), ['options'], [3]), others: [] }, runs)).toEqual({ plan: change(q(1), ['options'], [3]), others: [], go: false });
  });
});
