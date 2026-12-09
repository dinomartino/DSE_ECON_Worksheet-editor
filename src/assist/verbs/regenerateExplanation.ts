import { questionsJob } from '@/ai/credits';
import {
  applyExplanations,
  changeIsOpen,
  explanationChanges,
  hasChoiceLeaf,
  readRegenerate,
  type ExplanationChange,
  type RegeneratePlan,
} from '@/answers/regenerate';
import { runAnswers } from '@/answers/run';
import { copyMessages } from '@/components/translate/text';
import { editTargetKey } from '@/model/edits';
import { plain } from '@/model/text';
import type { Side } from '@/model/textSlots';
import { useAppDialogs } from '@/store/appDialogs';
import { useWorksheetStore } from '@/store/worksheetStore';
import { isPaused } from '../paused';
import { registerVerb } from '../registry';
import { assistMessages } from '../text';
import type { AiVerb, FindingsRefresh, ReviewItem, VerbAvailability, VerbContext, VerbOutcome } from '../types';
import { chatTargets } from './questionChat';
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
 */

const SIDES: readonly Side[] = ['en', 'zh'];

/** The one question the scope reaches; several greys the row, none (or no MC) hides it. */
function availability(ctx: VerbContext): VerbAvailability | null {
  if (ctx.scope.kind === 'paper') return null;
  const ids = chatTargets(ctx);
  const choice = ids.filter((id) => {
    const question = ctx.worksheet.questions.find((q) => q.id === id);
    return question !== undefined && hasChoiceLeaf(question);
  });
  if (choice.length === 0) return null;
  const m = assistMessages();
  if (ids.length > 1) return { disabledReason: m.regenPickOne };
  const read = readRegenerate(ctx.worksheet, ids[0], ctx.mode);
  if (read.ok) return {};
  if (read.reason === 'noKey') return { disabledReason: m.regenNoKey };
  // Write answers fills empty explanations; while it is paused, Modify this question writes one.
  return { disabledReason: isPaused('write.answers') ? m.regenNoneModify : m.regenNoneAnswers };
}

function planOf(ctx: VerbContext): RegeneratePlan | null {
  const ids = chatTargets(ctx);
  if (ids.length !== 1) return null;
  const read = readRegenerate(ctx.worksheet, ids[0], ctx.mode);
  return read.ok ? read.plan : null;
}

/** The question's printed lines and its old texts: what the one request reads. */
const requestText = (plan: RegeneratePlan): string =>
  [
    ...[...plan.answers.contexts.values()].flatMap((c) => c.lines.flatMap((line) => [line.en, line.zh])),
    ...plan.texts.flatMap((t) => SIDES.map((side) => plain(t.before[side]))),
  ]
    .filter(Boolean)
    .join('\n');

const openOf = (plan: RegeneratePlan, changes: readonly ExplanationChange[]) => {
  const ws = useWorksheetStore.getState().worksheet;
  return changes.filter((c) => changeIsOpen(ws, plan, c));
};

/** One commit for these changes; how many were written. */
function accept(plan: RegeneratePlan, changes: readonly ExplanationChange[]): number {
  const store = useWorksheetStore.getState();
  if (store.readOnly || changes.length === 0) return 0;
  let applied = 0;
  store.commit((draft) => {
    const result = applyExplanations(draft, plan, changes);
    applied = result.applied;
    return result.worksheet;
  });
  return applied;
}

function reviewItem(plan: RegeneratePlan, change: ExplanationChange, index: number): ReviewItem {
  const m = assistMessages();
  const { text, after } = change;
  return {
    id: `explanation-${index}`,
    tone: change.notes.length > 0 ? 'look' : 'finding',
    kicker: m.regenKicker,
    targetKey: editTargetKey(text.target),
    questionId: plan.questionId,
    where: text.kind === 'explanation' ? m.regenWhereExplanation(plan.where) : m.regenWhereRationale(plan.where, text.letter),
    diff: SIDES.filter((side) => text.before[side].length > 0 || after[side].length > 0).map((side) => ({
      side,
      before: plain(text.before[side]),
      after: plain(after[side]),
    })),
    notes: change.notes,
    action: {
      label: m.polishAccept,
      run: () => {
        if (accept(plan, [change]) > 0) return true;
        useAppDialogs.getState().notify(m.polishChangedSince);
        return false;
      },
    },
  };
}

function barOf(plan: RegeneratePlan, changes: readonly ExplanationChange[], first: boolean): FindingsRefresh {
  const m = assistMessages();
  const open = openOf(plan, changes);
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
              const n = accept(plan, openOf(plan, changes));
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
    needsKey: true,
    label: () => assistMessages().regenLabel,
    available: availability,
    sendsLine: (_ctx, provider) => assistMessages().sendsRegen(provider),
    estimate(ctx) {
      const plan = planOf(ctx);
      return plan ? questionsJob(1, requestText(plan), 450, 'answers') : null;
    },
    async run(ctx, io): Promise<VerbOutcome> {
      const m = assistMessages();
      const plan = planOf(ctx);
      if (!plan) return { kind: 'nothing', summary: m.regenNothing(availability(ctx)?.disabledReason ?? m.regenPickOne) };
      const resolved = await deps();
      if (!resolved.ok) return { kind: 'error', error: resolved.error };
      const outcome = await runAnswers(plan.answers, resolved.deps, io.signal, ({ done, total }) => io.progress(done, total, m.regenRunning));
      const result = outcome.results.get(plan.answers.chunks[0].targetKeys[0]);
      if (!result) return outcome.fatal ? { kind: 'error', error: outcome.fatal } : { kind: 'nothing', summary: m.regenStopped };
      if (result.status === 'failed') return { kind: 'nothing', summary: m.regenNothing(result.notes[0] ?? '') };
      const changes = explanationChanges(plan, outcome);
      if (changes.length === 0) return { kind: 'nothing', summary: m.regenSame };
      const bar = barOf(plan, changes, true);
      return {
        kind: 'findings',
        summary: bar.summary,
        items: changes.map((change, index) => reviewItem(plan, change, index)),
        ...(bar.applyAll ? { applyAll: bar.applyAll } : {}),
        ...(bar.dismissLabel ? { dismissLabel: bar.dismissLabel } : {}),
        refresh: () => barOf(plan, changes, false),
        // The explanation prints only in the teacher version: the cards sit by it there.
        showTeacher: true,
        openFirst: true,
      };
    },
  };
}

registerVerb(makeRegenerateExplanationVerb());
