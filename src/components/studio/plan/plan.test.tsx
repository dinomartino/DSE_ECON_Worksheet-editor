import { renderToStaticMarkup } from 'react-dom/server';
import { localizedErrorMessage } from '@/components/ai/errorCopy';
import { describe, expect, it } from 'vitest';
import { addJobs, studioJob } from '@/ai/credits';
import { resolveMessages } from '@/i18n/catalogue';
import { lqChangeJob, lqDraftJob } from '@/lqDraft/estimate';
import type { AiTurn, SavedPlan } from '../chat/chatTypes';
import { planJob } from './cost';
import { detailsOf, PlanCard, type PlanCardProps } from './PlanCard';
import { PLAN_MESSAGES } from './plan.messages';
import { runnable } from './run';
import type { Plan, Target } from './types';
import { answersPaper } from '@/answers/testKit';
import { bi } from '@/model/text';
import type { McqQuestion } from '@/model/types';
import { useWorksheetStore } from '@/store/worksheetStore';
import { quickVerbJob } from '../panel/quickVerbs';
import '@/assist/verbs/index';
import { planWords, targetWords } from './words';

/**
 * The plan's words, cost and card (k-0876 steps 3–4, DESIGN.md §§ 3–4). Hand-made plans: the reader that
 * makes them is the other worker's (`plan/read.ts`); the chat is tested against `types.ts` only.
 */

const EN = resolveMessages(PLAN_MESSAGES, 'en');
const ZH = resolveMessages(PLAN_MESSAGES, 'zh-HK');
const q = (n: string): Target => ({ kind: 'question', questionId: `q${n}`, number: n });
const draft = (n: string): Target => ({ kind: 'draft', draftId: `d${n}`, number: n });
const long = (n: string): Target => ({ kind: 'longDraft', draftId: `l${n}`, number: n });
/** A question on the paper `loadTwoMcs` opens (Q2, Q3). */
const mc = (n: string): Target => ({ kind: 'question', questionId: `Q${n}`, number: n });

/** The answers kit's paper with a second explained MC, Q3 (k-0907). */
function loadTwoMcs(change3: (q: McqQuestion) => McqQuestion = (q) => q) {
  const { ws, mcq } = answersPaper();
  const q2: McqQuestion = { ...mcq, explanation: bi('Old: lights are shared.', '') };
  const q3 = change3({ ...q2, id: 'Q3', options: q2.options.map((o, i) => ({ id: `P${i}`, text: bi(`Choice ${i}`, '') })), answerIndex: 2, explanation: bi('Old: three.', '') });
  const store = useWorksheetStore.getState();
  store.replaceWorksheet({ ...ws, questions: [ws.questions[0], q2, q3], flow: [...ws.flow, { type: 'question', id: 'Q3' }] });
  store.setMode({ language: 'en', version: 'student' });
}

describe('a plan in one sentence, by the numbers on the page', () => {
  it('names a question as printed, a draft as the number it would print as', () => {
    expect(targetWords(q('2'), EN)).toBe('Q2');
    expect(targetWords(draft('16'), EN)).toBe('Q16 (draft)');
    expect(targetWords(draft('16'), ZH)).toBe('第 16 題（草稿）');
  });

  it('says each kind of plan, in English and 中文', () => {
    const cases: Array<[Plan, string, string]> = [
      [{ kind: 'new', qtype: 'mc', count: 3 }, 'Write 3 new MC', '擬寫 3 條新 MC'],
      [{ kind: 'new', qtype: 'mc', count: 1, like: q('5') }, 'Write 1 new MC like Q5', '仿照第 5 題擬寫 1 條新 MC'],
      [{ kind: 'new', qtype: 'lq', count: 1 }, 'Write a new LQ', '擬寫 1 條新 LQ'],
      [{ kind: 'change', target: q('2'), how: 'harder', parts: [] }, 'Make Q2 harder', '把第 2 題改難'],
      [{ kind: 'change', target: q('2'), how: 'change', parts: ['options', 'answer'] }, "Change Q2's options and answer", '修改第 2 題的選項、答案'],
      [{ kind: 'rewrite', targets: [q('4'), q('5'), q('7')], how: 'reword', parts: [] }, 'Reword Q4, Q5 and Q7, one card each', '把第 4 題、第 5 題、第 7 題換個說法，每題一張卡'],
      [{ kind: 'explanation', targets: [q('2')] }, 'Write a new explanation for Q2', '為第 2 題重寫解釋'],
      [{ kind: 'wording', targets: [q('3')] }, 'Improve the wording of Q3', '改善第 3 題的字眼'],
      [{ kind: 'answer', targets: [q('1')] }, 'Answer about Q1; nothing changes', '解答有關第 1 題的問題，不作修改'],
    ];
    for (const [plan, en, zh] of cases) {
      expect(planWords(plan, EN), en).toBe(en);
      expect(planWords(plan, ZH), zh).toBe(zh);
    }
  });

  it('a change to an empty paper question drafts it', () => {
    const plan: Plan = { kind: 'change', target: q('3'), how: 'change', parts: [] };
    expect(planWords(plan, EN, () => true)).toBe('Draft Q3');
    expect(planWords(plan, EN, () => false)).toBe('Change Q3');
  });
});

describe('what a plan costs: the estimates the engines\' own buttons show', () => {
  it('New: the studio write for that many, or one LQ each; a draft change is one new version; an answer is not priced yet', () => {
    expect(planJob({ kind: 'new', qtype: 'mc', count: 3 }, { language: 'en' })).toEqual(studioJob({ questions: 3, sides: 1 }));
    expect(planJob({ kind: 'new', qtype: 'mc', count: 1 }, { language: 'bilingual' })).toEqual(studioJob({ questions: 1, sides: 2 }));
    expect(planJob({ kind: 'new', qtype: 'lq', count: 1 }, { language: 'zh' })).toEqual(lqDraftJob(1));
    expect(planJob({ kind: 'change', target: draft('16'), how: 'harder', parts: [] }, { language: 'en' })).toEqual(studioJob({ questions: 1, sides: 1 }));
    // An LQ draft's change (k-0906): one write with the draft in, no pick and no real LQ, so less than a new LQ.
    expect(planJob({ kind: 'change', target: long('9'), how: 'harder', parts: [] }, { language: 'bilingual' })).toEqual(lqChangeJob(2));
    expect(lqChangeJob(1).inputTokens).toBeLessThan(lqDraftJob(1).inputTokens);
    expect(planJob({ kind: 'rewrite', targets: [long('9'), long('10')], how: 'easier', parts: [] }, { language: 'en' })).toEqual(addJobs(lqChangeJob(1), lqChangeJob(1)));
    expect(planJob({ kind: 'answer', targets: [q('1')] }, { language: 'en' })).toBeNull();
    // A paper question that is not on the open paper has nothing to price.
    expect(planJob({ kind: 'change', target: q('99'), how: 'harder', parts: [] }, { language: 'en' })).toBeNull();
  });

  it('Go runs only what this build can run: an LQ draft\'s change, answers, New explanation and Improve wording too (k-0906, k-0901); answers about the paper\'s own questions too (step 4)', () => {
    expect(runnable({ kind: 'change', target: long('9'), how: 'change', parts: [] })).toBe(true);
    expect(runnable({ kind: 'rewrite', targets: [long('9'), long('10')], how: 'harder', parts: [] })).toBe(true);
    expect(runnable({ kind: 'rewrite', targets: [long('9'), draft('16')], how: 'harder', parts: [] })).toBe(false);
    expect(runnable({ kind: 'answer', targets: [q('1')] })).toBe(true);
    expect(runnable({ kind: 'answer', targets: [draft('16')] })).toBe(true);
    expect(runnable({ kind: 'answer', targets: [long('9')] })).toBe(true);
    expect(runnable({ kind: 'answer', targets: [] })).toBe(false);
    // New explanation (its marking scheme) and Improve wording on LQ drafts too (k-0901), by the LQ engine; never MC and LQ drafts at once.
    expect(runnable({ kind: 'explanation', targets: [long('9')] })).toBe(true);
    expect(runnable({ kind: 'wording', targets: [long('9'), long('10')] })).toBe(true);
    expect(runnable({ kind: 'explanation', targets: [long('9'), draft('16')] })).toBe(false);
    expect(runnable({ kind: 'wording', targets: [long('9'), draft('16')] })).toBe(false);
    expect(runnable({ kind: 'rewrite', targets: [q('1'), draft('16')], how: 'reword', parts: [] })).toBe(false);
    // Drafts: a new version each. The paper's questions: only where their ✦ AI tool would run (Q1 is on no paper here).
    expect(runnable({ kind: 'wording', targets: [draft('16'), draft('17')] })).toBe(true);
    expect(runnable({ kind: 'explanation', targets: [draft('16')] })).toBe(true);
    expect(runnable({ kind: 'wording', targets: [q('1')] })).toBe(false);
    expect(runnable({ kind: 'explanation', targets: [q('1'), draft('16')] })).toBe(false);
  });
});

/** The card's props around a saved plan, and a plain waiting one. */
const turn = (plan: SavedPlan): AiTurn => ({ id: 't', role: 'ai', steps: [], notes: [], draftIds: [], plan });
const props = (plan: SavedPlan, over: Partial<PlanCardProps> = {}): PlanCardProps => ({
  turn: turn(plan),
  language: 'en',
  where: 'after Q1',
  reading: false,
  busy: false,
  onGo: () => {},
  onChoose: () => {},
  onSomethingElse: () => {},
  onStop: () => {},
  onReadAgain: () => {},
  ...over,
});
const NEW: Plan = { kind: 'new', qtype: 'mc', count: 1 };
const base: SavedPlan = { text: 'pie chart', attached: [], plan: NEW, others: [{ kind: 'change', target: q('1'), how: 'change', parts: [] }], by: 'jev', state: 'waiting' };

describe('the plan card', () => {
  it('waiting: the sentence, where it goes, Go and Not that ▾ (the other readings fold until asked for)', () => {
    const html = renderToStaticMarkup(<PlanCard {...props(base)} />);
    expect(html).toContain(EN.cardTitle);
    expect(html).toContain(EN.newMc(1));
    expect(html).toContain('after Q1');
    expect(html).toContain('data-plan-go');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('data-plan-others');
    // Busy (a run or a read going): Go waits.
    expect(renderToStaticMarkup(<PlanCard {...props(base, { busy: true })} />)).toMatch(/<button[^>]*disabled=""[^>]*data-plan-go/);
  });

  it('reading: a spinner line with Stop; a reading card left by a reload shows as not done', () => {
    const reading: SavedPlan = { ...base, plan: undefined, others: [], state: 'reading' };
    expect(renderToStaticMarkup(<PlanCard {...props(reading, { reading: true })} />)).toContain('data-plan-stop');
    const stale = renderToStaticMarkup(<PlanCard {...props(reading)} />);
    expect(stale).toContain('data-plan-state="dropped"');
    expect(stale).toContain(EN.dropped);
  });

  it('went or chosen: one line saying what was done', () => {
    expect(renderToStaticMarkup(<PlanCard {...props({ ...base, state: 'went' })} />)).toContain(EN.wentWhat(EN.newMc(1)));
    expect(renderToStaticMarkup(<PlanCard {...props({ ...base, state: 'chosen', chosenAt: 0 })} />)).toContain(EN.switched(EN.change('Q1')));
  });

  it('a failed read: not done, its error and Try again', () => {
    const failed = { ...turn({ ...base, plan: undefined, others: [], state: 'dropped' }), error: { kind: 'network' as const, provider: 'mentor' as const, message: 'No connection.', fatal: false, actions: [] } };
    const html = renderToStaticMarkup(<PlanCard {...props(base)} turn={failed} />);
    expect(html).toContain(localizedErrorMessage(failed.error).replace(/'/g, '&#x27;'));
    expect(html).toContain('data-plan-retry');
  });

  it('a question back: what it is unsure about, one button per reading, nothing spent until one is picked', () => {
    const ask: SavedPlan = { ...base, plan: undefined, about: [q('2')], others: [{ kind: 'change', target: q('2'), how: 'harder', parts: [] }, { kind: 'explanation', targets: [q('2')] }], state: 'waiting' };
    const html = renderToStaticMarkup(<PlanCard {...props(ask)} />);
    expect(html).toContain(EN.askAbout('Q2'));
    expect(html.match(/data-plan-choice=/g)).toHaveLength(2);
    expect(html).toContain(EN.askNothing);
    // No readings at all (a long paper, nothing named or in view): it asks for a number.
    const none = renderToStaticMarkup(<PlanCard {...props({ ...ask, about: [], others: [] })} />);
    expect(none).toContain(EN.askNumber.replace(/"/g, '&quot;'));
    expect(none).not.toContain('data-plan-choice');
  });

  it('step 4: a New plan\'s MC/LQ switch (none on Paper 1), LQs one after another, the notes, and what reading it cost', () => {
    const html = renderToStaticMarkup(<PlanCard {...props(base, { onKind: () => {} })} />);
    expect(html).toContain('data-plan-kind-switch');
    expect(html).toMatch(/aria-pressed="true"[^>]*data-plan-kind-option="mc"/);
    expect(renderToStaticMarkup(<PlanCard {...props(base)} />)).not.toContain('data-plan-kind-switch');
    const lqs: SavedPlan = { ...base, plan: { kind: 'new', qtype: 'lq', count: 2 } };
    expect(renderToStaticMarkup(<PlanCard {...props(lqs)} />)).toContain(EN.lqOneByOne);
    expect(renderToStaticMarkup(<PlanCard {...props({ ...base, plan: { kind: 'new', qtype: 'lq', count: 5 } })} />)).toContain(EN.lqAtMost(3));
    expect(detailsOf(NEW, 'after Q1', true, EN)).toEqual(['after Q1', EN.withNotes]);
    expect(detailsOf({ kind: 'explanation', targets: [q('2')] }, '', true, EN)).toEqual([EN.withNotes]);
    // A DRQ's plan is written with them too (k-1077).
    expect(detailsOf({ kind: 'new', qtype: 'lq', count: 1, drq: true }, '', true, EN)).toEqual([EN.drqSteps, EN.withNotes]);
    // Improve wording and an answer are not written with notes.
    expect(detailsOf({ kind: 'wording', targets: [q('2')] }, '', true, EN)).toEqual([]);
    expect(detailsOf({ kind: 'answer', targets: [q('2')] }, '', true, EN)).toEqual([]);
    expect(detailsOf(NEW, 'after Q1', false, EN)).toEqual(['after Q1']);
    const paid = renderToStaticMarkup(<PlanCard {...props({ ...base, readCredits: 4.75 })} />);
    expect(paid).toContain(EN.readCost('4.8'));
    expect(renderToStaticMarkup(<PlanCard {...props({ ...base, readCredits: 4.75, state: 'went' })} />)).toContain(EN.readCost('4.8'));
    // An LQ draft's change (k-0906): Go runs it, nothing greyed, no "not yet".
    const lqChange: SavedPlan = { ...base, plan: { kind: 'change', target: long('9'), how: 'harder', parts: [] } };
    const lqHtml = renderToStaticMarkup(<PlanCard {...props(lqChange)} />);
    expect(lqHtml).toContain(EN.harder(EN.qDraft('9')));
    expect(lqHtml).not.toContain(EN.notYet);
    expect(lqHtml).not.toMatch(/<button[^>]*disabled=""[^>]*data-plan-go/);
  });

  it('k-0907: New explanation for several of the paper\'s questions is one Go (one request); one that can\'t be read greys it, naming it and why', () => {
    loadTwoMcs();
    const many: SavedPlan = { ...base, plan: { kind: 'explanation', targets: [mc('2'), mc('3')] } };
    expect(runnable(many.plan!)).toBe(true);
    const html = renderToStaticMarkup(<PlanCard {...props(many)} />);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*data-plan-go/);
    expect(html).not.toContain('one question of the paper at a time');
    expect(planJob(many.plan!, { language: 'en' })).toEqual(quickVerbJob('write.explanation', ['Q2', 'Q3']));

    loadTwoMcs((q) => ({ ...q, answerIndex: -1 }));
    expect(runnable(many.plan!)).toBe(false);
    const greyed = renderToStaticMarkup(<PlanCard {...props(many)} />);
    expect(greyed).toMatch(/<button[^>]*disabled=""[^>]*data-plan-go/);
    expect(greyed).toContain('Question 3: Set the answer first');
    // Several drafts run (a new version each): nothing to say.
    expect(renderToStaticMarkup(<PlanCard {...props({ ...base, plan: { kind: 'explanation', targets: [draft('16'), draft('17')] } })} />)).not.toContain('Set the answer first');
  });
});

describe('the type is asked or named, never switched in silence (k-1137)', () => {
  const EITHER: Plan[] = [{ kind: 'new', qtype: 'mc', count: 1 }, { kind: 'new', qtype: 'lq', count: 1 }];
  const show = (plan: SavedPlan, over: Partial<PlanCardProps> = {}) => renderToStaticMarkup(<PlanCard {...props(plan, over)} />);

  it('"MC" that may be either: one short question and why, a button for each; both asked for: which first', () => {
    const ask: SavedPlan = { ...base, text: 'write something with MC', plan: undefined, others: EITHER, state: 'waiting' };
    const html = show(ask);
    expect(html).toContain(EN.askKind);
    expect(html).toContain(EN.askKindWhy);
    expect(html).toContain(EN.newMc(1));
    expect(html).toContain(EN.newLq(1));
    const both = show({ ...ask, text: '3 MC and 2 LQs on tax' });
    expect(both).toContain(EN.askBoth);
    expect(both).not.toContain(EN.askKindWhy);
  });

  it('a long question where only MC goes says so before Go; a plan of the type asked for says nothing', () => {
    const lqAsked: SavedPlan = { ...base, text: 'a long question on P = MC', plan: EITHER[0], others: [] };
    expect(show(lqAsked)).toContain(EN.onlyMcPaper);
    expect(show(lqAsked, { studio: {} as PlanCardProps['studio'] })).toContain(EN.onlyMcStudio);
    expect(show({ ...lqAsked, plan: EITHER[1] })).not.toContain('data-plan-kind-note');
  });

  it('"turn it into an LQ": a new one like it, and the question stays', () => {
    const html = show({ ...base, text: 'turn it into an LQ', plan: { kind: 'new', qtype: 'lq', count: 1, like: draft('3') }, others: [] });
    expect(html).toContain(EN.newKindOf(targetWords(draft('3'), EN)));
  });

  it('an empty question’s draft names its type', () => {
    const plan: Plan = { kind: 'change', target: q('5'), how: 'change', parts: [] };
    expect(planWords(plan, EN, () => 'lq')).toBe('Draft Q5 (LQ)');
    expect(planWords(plan, EN, () => 'mc')).toBe('Draft Q5 (MC)');
    expect(planWords(plan, ZH, () => 'lq')).toContain('（LQ）');
  });
});
