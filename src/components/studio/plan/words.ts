import type { useMessages } from '@/i18n/language';
import type { TurnPart } from '@/questionStudio/understand';
import { quickVerbWhyNot } from '../panel/quickVerbs';
import { PLAN_MESSAGES } from './plan.messages';
import type { Plan, Target } from './types';

type M = ReturnType<typeof useMessages<typeof PLAN_MESSAGES>>;

/** A question by the number the teacher sees: "Q16", or "Q16 (draft)" for a draft on the page. */
export const targetWords = (t: Target, m: M): string => (t.kind === 'question' ? m.q(t.number) : m.qDraft(t.number));

/**
 * The words with a draft named as the full-screen studio names it ("draft 2", k-0905): it has no
 * paper, so no page number (DESIGN.md Decision 8). The ✦ Write tab names it by the page's ("Q16 (draft)").
 */
export const draftNamed = (m: M): M => ({ ...m, qDraft: m.draftNo });

/** "Q4, Q5 and Q7" / 「第 4 題、第 5 題、第 7 題」. */
export const listWords = (items: readonly string[], m: M): string =>
  items.length <= 1 ? (items[0] ?? '') : m.listLast(items.slice(0, -1).join(m.listSep), items[items.length - 1]);

const PART_WORDS: Record<TurnPart, keyof M> = {
  stem: 'partStem',
  options: 'partOptions',
  statements: 'partStatements',
  answer: 'partAnswer',
  explanation: 'partExplanation',
  diagram: 'partDiagram',
  table: 'partTable',
  numbers: 'partNumbers',
  language: 'partLanguage',
};

/** The parts as words; the options by their letters when the plan names them ("options A, D", k-0964). */
export const partsWords = (parts: readonly TurnPart[], m: M, options: readonly number[] = []): string =>
  listWords(parts.map((p) => (p === 'options' && options.length ? m.partOptionsSome(options.map((o) => String.fromCharCode(65 + o)).join(m.letterSep)) : (m[PART_WORDS[p]] as string))), m);

/**
 * What a plan does, in one sentence (k-0876 step 3, DESIGN.md § 3): the plan card's first line,
 * the plan line under the box ("→ Make Q2 harder"), a choice in "Not that" and the question back.
 * `empty`: whether a paper question has no words yet (a change to it drafts it), as its type when
 * known, so that every plan that writes a question names MC or LQ before it runs (k-1137).
 */
export function planWords(plan: Plan, m: M, empty: (t: Target) => boolean | 'mc' | 'lq' = () => false): string {
  switch (plan.kind) {
    case 'new': {
      const like = plan.like ? targetWords(plan.like, m) : undefined;
      if (plan.drq) return like ? m.newDrqLike(like) : m.newDrq;
      if (plan.qtype === 'lq') return like ? m.newLqLike(plan.count, like) : m.newLq(plan.count);
      // The level the words asked for (k-0908). An LQ has no level setting: its words carry it.
      const level = plan.level === 'easier' ? m.levelEasier : plan.level === 'harder' ? m.levelHarder : undefined;
      if (level) return like ? m.newMcLevelLike(plan.count, level, like) : m.newMcLevel(plan.count, level);
      return like ? m.newMcLike(plan.count, like) : m.newMc(plan.count);
    }
    case 'change': {
      const q = targetWords(plan.target, m);
      const blank = plan.target.kind === 'question' && empty(plan.target);
      if (blank) return blank === true ? m.draftInto(q) : m.draftIntoKind(q, blank === 'mc' ? 'MC' : 'LQ');
      if (plan.how === 'harder') return m.harder(q);
      if (plan.how === 'easier') return m.easier(q);
      if (plan.how === 'reword') return m.reword(q);
      if (plan.how === 'focus') return m.focus(q);
      return plan.parts.length ? m.changeParts(q, partsWords(plan.parts, m, plan.options)) : m.change(q);
    }
    case 'rewrite': {
      const qs = listWords(plan.targets.map((t) => targetWords(t, m)), m);
      if (plan.how === 'reword') return m.rewordMany(qs);
      if (plan.how === 'harder') return m.harder(qs);
      if (plan.how === 'easier') return m.easier(qs);
      return m.rewrite(qs);
    }
    case 'explanation':
      return m.explanation(listWords(plan.targets.map((t) => targetWords(t, m)), m), plan.targets.length);
    case 'wording':
      return m.wording(listWords(plan.targets.map((t) => targetWords(t, m)), m));
    case 'answer':
      return plan.targets.length ? m.answer(listWords(plan.targets.map((t) => targetWords(t, m)), m)) : m.answerNone;
  }
}

/** Why Go is greyed for a plan this build can't run (the card and the line under the box say the same). */
export function notYetWords(plan: Plan, m: M): string {
  if (plan.kind === 'new' && plan.drq) return m.notYetDrq;
  // The paper's questions: why their tool won't run, in its own words (k-0907: several run as one).
  if (plan.kind === 'explanation' && plan.targets.length && plan.targets.every((t) => t.kind === 'question')) {
    return quickVerbWhyNot('write.explanation', plan.targets.map((t) => (t as Extract<Target, { kind: 'question' }>).questionId)) ?? m.notYet;
  }
  return m.notYet;
}
