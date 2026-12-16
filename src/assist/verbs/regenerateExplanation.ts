import { questionsJob } from '@/ai/credits';
import { groundingTally } from '@/ai/grounding';
import type { GroundingAsk } from '@/ai/types';
import {
  applyExplanations,
  changeIsOpen,
  explanationChanges,
  hasChoiceLeaf,
  readRegenerateMany,
  type ExplanationChange,
  type RegenerateManyRead,
  type RegeneratePlan,
} from '@/answers/regenerate';
import { contextFor } from '@/answers/plan';
import { runAnswers } from '@/answers/run';
import { spentClient } from '@/ai/spent';
import type { AnswerPlan } from '@/answers/types';
import { copyMessages } from '@/components/translate/text';
import { editTargetKey } from '@/model/edits';
import { plain } from '@/model/text';
import { collectTexts } from '@/model/textWalk';
import { computeNumbering } from '@/model/numbering';
import type { Worksheet } from '@/model/types';
import { tagKeyPoints } from '@/questionChat/grounding';
import type { Side } from '@/model/textSlots';
import { notesClient } from '@/settings/grounding';
import { useAppDialogs } from '@/store/appDialogs';
import { useWorksheetStore } from '@/store/worksheetStore';
import { isPaused } from '../paused';
import { registerVerb } from '../registry';
import { assistMessages } from '../text';
import type { AiVerb, FindingsRefresh, ReviewItem, VerbAvailability, VerbContext, VerbOutcome } from '../types';
import { chatTargets } from './writeChat';
import { commitUndo } from './translateShared';
import { answerDeps, type AnswerDepsResult } from './writeAnswers';

/**
 * ✦ AI → Regenerate explanation (k-0801, user u-bo0y): the selected MC question's explanation
 * and rationales, written again from its stem, options and key as they are now
 * (`src/answers/regenerate.ts`, the Write answers engine and prompt). Offered like Improve
 * wording: nothing is written by the run; each new text is a card by the old one with the
 * words taken out and put in, Accept (one commit, one ⌘Z), Accept all on the bar when there
 * are several (one commit), Discard. A question with no explanation yet greys the row and
 * names the action that writes one.
 *
 * Off the ✦ AI menu since k-0827 step 5 (one Write row, u-ilht): its doors are the ✦ Write chat's
 * New explanation button on the question (`studio/panel/quickVerbs.ts`), ⌘K and Balance answer
 * key, which open that chat on it and run this at once. The cards stay by the page's text.
 *
 * Several MC questions (k-0907: a plan's "new explanations for Q2 and Q5", or New explanation on
 * questions attached together) are one run: one request (`readRegenerateMany`), one bar, a card
 * per new text, Accept all in one commit. Every MC among them must be readable, else the row is
 * greyed naming the first that isn't. What the run cost shows on the bar (`io.spent`, k-0907).
 */

const SIDES: readonly Side[] = ['en', 'zh'];

/** The MC questions the scope reaches (any others are left alone, as Improve wording does). */
function choiceIds(ctx: VerbContext): string[] {
  return chatTargets(ctx).filter((id) => {
    const question = ctx.worksheet.questions.find((q) => q.id === id);
    return question !== undefined && hasChoiceLeaf(question);
  });
}

/** Why a question can't be read, as the greyed row says it. */
function whyNot(reason: 'notChoice' | 'noKey' | 'none'): string {
  const m = assistMessages();
  if (reason === 'noKey') return m.regenNoKey;
  if (reason === 'notChoice') return m.regenPickOne;
  // Write answers fills empty explanations; while it is paused, Modify this question writes one.
  return isPaused('write.answers') ? m.regenNoneModify : m.regenNoneAnswers;
}

const readOf = (ctx: VerbContext, ids: readonly string[]): RegenerateManyRead => readRegenerateMany(ctx.worksheet, ids, ctx.mode);

/** The MC questions the scope reaches, each readable; none (or no MC) hides it. */
function availability(ctx: VerbContext): VerbAvailability | null {
  if (ctx.scope.kind === 'paper') return null;
  const ids = choiceIds(ctx);
  if (ids.length === 0) return null;
  const read = readOf(ctx, ids);
  if (read.ok) return {};
  const why = whyNot(read.reason);
  if (ids.length === 1) return { disabledReason: why };
  return { disabledReason: assistMessages().regenWhyFor(shownWhere(ctx.worksheet)(read.questionId, contextFor(read.questionId, collectTexts(ctx.worksheet)).where), why) };
}

/**
 * A question as the greyed reason and the cards name it, in the interface's language (k-0901:
 * 「第 3 題」 in 中文, where the text walk's label is always "Question 3"). Its own label when unnumbered.
 */
function shownWhere(ws: Worksheet): (questionId: string, fallback: string) => string {
  const numbers = computeNumbering(ws).byQuestionId;
  const m = assistMessages();
  return (questionId, fallback) => {
    const numbered = numbers.get(questionId);
    return numbered ? m.questionN(numbered.number) : fallback;
  };
}

function planOf(ctx: VerbContext): { plans: RegeneratePlan[]; answers: AnswerPlan } | null {
  const ids = choiceIds(ctx);
  if (ids.length === 0) return null;
  const read = readOf(ctx, ids);
  return read.ok ? read : null;
}

/** The question's printed lines and its old texts: what the one request reads. */
const requestText = (plan: RegeneratePlan): string =>
  [
    ...[...plan.answers.contexts.values()].flatMap((c) => c.lines.flatMap((line) => [line.en, line.zh])),
    ...plan.texts.flatMap((t) => SIDES.map((side) => plain(t.before[side]))),
  ]
    .filter(Boolean)
    .join('\n');

/**
 * What the request asks Mentor's notes with (k-0806): the question's stem and options as printed
 * and its key, with the key points its tags name. Sent only where the account may ground.
 */
export function regenerateGrounding(plan: RegeneratePlan, tags: readonly string[] | undefined): GroundingAsk | null {
  const lines = [...plan.answers.contexts.values()].flatMap((c) => c.lines.flatMap((line) => [line.en, line.zh])).filter(Boolean);
  const target = plan.answers.targets.values().next().value;
  const leaf = target?.leaf;
  if (leaf?.shape === 'choice' && Number.isInteger(leaf.answerIndex) && leaf.answerIndex >= 0) lines.push(`Answer: ${String.fromCharCode(65 + leaf.answerIndex)}`);
  const query = lines.join('\n').trim();
  if (!query) return null;
  const keyPoints = tagKeyPoints(tags);
  return keyPoints.length ? { query, keyPoints } : { query };
}

/**
 * Several questions sent together (k-0907): one search with all their texts (cut to Mentor's
 * limit as one question's is) and the key points their tags name.
 */
function manyGrounding(plans: readonly RegeneratePlan[], tagsOf: (questionId: string) => readonly string[] | undefined): GroundingAsk | null {
  const asks = plans.map((p) => regenerateGrounding(p, tagsOf(p.questionId))).filter((a): a is GroundingAsk => a !== null);
  if (asks.length <= 1) return asks[0] ?? null;
  const keyPoints = [...new Set(asks.flatMap((a) => a.keyPoints ?? []))];
  const query = asks.map((a) => a.query).join('\n\n');
  return keyPoints.length ? { query, keyPoints } : { query };
}

/** A new text and the question's plan it belongs to. */
interface Offered {
  plan: RegeneratePlan;
  change: ExplanationChange;
}

const openOf = (offered: readonly Offered[]) => {
  const ws = useWorksheetStore.getState().worksheet;
  return offered.filter((o) => changeIsOpen(ws, o.plan, o.change));
};

/** One commit for these changes (one question or several); how many were written. */
function accept(offered: readonly Offered[]): number {
  const store = useWorksheetStore.getState();
  if (store.readOnly || offered.length === 0) return 0;
  const plans = [...new Set(offered.map((o) => o.plan))];
  let applied = 0;
  store.commit((draft) =>
    plans.reduce((ws, plan) => {
      const result = applyExplanations(ws, plan, offered.filter((o) => o.plan === plan).map((o) => o.change));
      applied += result.applied;
      return result.worksheet;
    }, draft),
  );
  return applied;
}

/** A question the AI wrote nothing for, in a run of several: a card saying why, nothing to accept. */
function failedItem(plan: RegeneratePlan, notes: readonly string[], where: string): ReviewItem {
  return { id: `explanation-failed-${plan.key}`, tone: 'failed', kicker: assistMessages().regenKicker, questionId: plan.questionId, where, notes: [...notes] };
}

function reviewItem({ plan, change }: Offered, index: number, where: string): ReviewItem {
  const m = assistMessages();
  const { text, after } = change;
  return {
    id: `explanation-${index}`,
    tone: change.notes.length > 0 ? 'look' : 'finding',
    kicker: m.regenKicker,
    targetKey: editTargetKey(text.target),
    questionId: plan.questionId,
    where: text.kind === 'explanation' ? m.regenWhereExplanation(where) : m.regenWhereRationale(where, text.letter),
    diff: SIDES.filter((side) => text.before[side].length > 0 || after[side].length > 0).map((side) => ({
      side,
      before: plain(text.before[side]),
      after: plain(after[side]),
    })),
    notes: change.notes,
    action: {
      label: m.polishAccept,
      run: () => {
        if (accept([{ plan, change }]) > 0) return true;
        useAppDialogs.getState().notify(m.polishChangedSince);
        return false;
      },
    },
  };
}

function barOf(changes: readonly Offered[], first: boolean): FindingsRefresh {
  const m = assistMessages();
  const open = openOf(changes);
  const summary = first ? m.regenHead(changes.length) : open.length ? m.polishLeft(open.length) : m.polishAllDone;
  return {
    summary,
    dismissLabel: open.length === changes.length ? m.polishDiscard : open.length ? m.polishDiscardRest : undefined,
    // One text: its card's Accept is the whole job, so the bar does not repeat it.
    ...(open.length > 1
      ? {
          applyAll: {
            label: m.polishAcceptAll(open.length),
            run: () => {
              const n = accept(openOf(changes));
              if (n === 0) return useAppDialogs.getState().notify(m.polishChangedSince);
              const undo = commitUndo();
              useAppDialogs.getState().notify(m.polishAccepted(n), { label: copyMessages().undoAction, ...undo });
            },
          },
        }
      : {}),
  };
}

export function makeRegenerateExplanationVerb(deps: () => Promise<AnswerDepsResult> = answerDeps): AiVerb {
  return {
    id: 'write.explanation',
    group: 'write',
    order: 4,
    menu: false,
    needsKey: true,
    label: () => assistMessages().regenLabel,
    available: availability,
    sendsLine: (ctx, provider) => assistMessages().sendsRegen(Math.max(1, choiceIds(ctx).length), provider),
    estimate(ctx) {
      const read = planOf(ctx);
      return read ? questionsJob(read.plans.length, read.plans.map(requestText).join('\n'), 450, 'answers') : null;
    },
    async run(ctx, io): Promise<VerbOutcome> {
      const m = assistMessages();
      const read = planOf(ctx);
      if (!read) return { kind: 'nothing', summary: m.regenNothing(availability(ctx)?.disabledReason ?? m.regenPickOne) };
      const { plans, answers } = read;
      const resolved = await deps();
      if (!resolved.ok) return { kind: 'error', error: resolved.error };
      // Notes grounding (k-0806): only where the account may and "Use my notes" is on (k-0812); else the client is unchanged.
      const tally = groundingTally();
      const tagsOf = (id: string) => ctx.worksheet.questions.find((q) => q.id === id)?.tags;
      // What it cost, from the receipts, for the bar (k-0907); an own key has none.
      const client = spentClient(resolved.deps.client, (credits) => io.spent?.(credits));
      const runDeps = { ...resolved.deps, client: notesClient(client, manyGrounding(plans, tagsOf), tally.seen) };
      const outcome = await runAnswers(answers, runDeps, io.signal, ({ done, total }) => io.progress(done, total, m.regenRunning(plans.length)));
      const results = plans.map((plan) => ({ plan, result: outcome.results.get(plan.key) }));
      if (results.every((r) => !r.result)) return outcome.fatal ? { kind: 'error', error: outcome.fatal } : { kind: 'nothing', summary: m.regenStopped };
      const failed = results.filter((r) => r.result?.status === 'failed');
      if (failed.length === plans.length) return { kind: 'nothing', summary: m.regenNothing(failed[0].result!.notes[0] ?? '') };
      const changes: Offered[] = plans.flatMap((plan) => explanationChanges(plan, outcome).map((change) => ({ plan, change })));
      // In a run of several, a question that came back with nothing says why on its own card.
      const shown = shownWhere(ctx.worksheet);
      const failures = plans.length > 1 ? failed.map((r) => failedItem(r.plan, r.result!.notes, shown(r.plan.questionId, r.plan.where))) : [];
      if (changes.length === 0) return { kind: 'nothing', summary: failed.length ? m.regenNothing(failed[0].result!.notes[0] ?? '') : m.regenSame };
      const bar = barOf(changes, true);
      const passages = tally.passages();
      return {
        kind: 'findings',
        summary: passages > 0 ? `${bar.summary} · ${m.groundedInNotes(passages)}` : bar.summary,
        items: [...changes.map((change, index) => reviewItem(change, index, shown(change.plan.questionId, change.plan.where))), ...failures],
        ...(bar.applyAll ? { applyAll: bar.applyAll } : {}),
        ...(bar.dismissLabel ? { dismissLabel: bar.dismissLabel } : {}),
        refresh: () => barOf(changes, false),
        // The explanation prints only in the teacher version: the cards sit by it there.
        showTeacher: true,
        openFirst: true,
      };
    },
  };
}

registerVerb(makeRegenerateExplanationVerb());
