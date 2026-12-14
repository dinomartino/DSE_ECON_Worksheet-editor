import { chatQuestionNow, openQuestionChat, useQuestionChat } from '@/components/questionChat/chatStore';
import { openRewrite, useRewrite } from '@/components/rewrite/rewriteStore';
import { useWorksheetStore } from '@/store/worksheetStore';
import { CHAT_COUNTS } from '../chat/chatTypes';
import { mineLongReference, paperEntries } from '../longReference';
import { mineReference } from '../myQuestions';
import { closeTargets, setChatKind, usePaperChat } from '../panel/paperChat';
import { runQuickVerb } from '../panel/quickVerbs';
import type { ChangeHow, Plan, Target } from './types';

const isQuestion = (t: Target): t is Extract<Target, { kind: 'question' }> => t.kind === 'question';
const isDraft = (t: Target): t is Extract<Target, { kind: 'draft' }> => t.kind === 'draft';

/**
 * Whether Go can run this plan in this build. Not yet (step 4): an answer about the paper's own
 * questions, a change to a long-question draft (its engine writes new ones only), Improve wording
 * of drafts.
 */
export function runnable(plan: Plan): boolean {
  switch (plan.kind) {
    case 'new':
      return true;
    case 'change':
      return plan.target.kind !== 'longDraft';
    case 'rewrite':
      return plan.targets.length > 0 && (plan.targets.every(isQuestion) || plan.targets.every(isDraft));
    case 'explanation':
      return plan.target.kind !== 'longDraft';
    case 'wording':
      return plan.targets.some(isQuestion);
    case 'answer':
      return plan.targets.some(isDraft);
  }
}

/**
 * Whether this plan works on what is open in the ✦ Write tab now (the question chat on that
 * question, or the rewrite run on those questions): sent there as before, in its own thread.
 */
export function runsInOpenThread(plan: Plan): boolean {
  if (plan.kind === 'change' && isQuestion(plan.target)) return useQuestionChat.getState().session?.questionId === plan.target.questionId;
  if (plan.kind === 'rewrite' && plan.targets.every(isQuestion)) {
    const { state } = useRewrite.getState();
    const open = state.phase === 'idle' ? [] : state.ids;
    return open.length === plan.targets.length && plan.targets.every((t) => open.includes(t.questionId));
  }
  return false;
}

/**
 * Go: a plan run on the engines that were already there (k-0876 step 3, DESIGN.md § 3 "What it
 * can decide"; their feature tags unchanged). `quiet`: the teacher's words are already in the
 * chat above the plan card, so a paper-chat run adds only its reply.
 *
 * - New: the paper chat writes them (MC, or one LQ); "like Q3" adds Q3 as a reference first, as
 *   ＋ Reference → This paper does; "like Q16 (draft)" is one more like that draft.
 * - Change: a paper question in the question chat (Draft when it is empty, else Modify); an MC
 *   draft in the paper chat (its new version).
 * - Rewrite: paper questions in the rewrite engine (Reword, or the words as the new focus); MC
 *   drafts in the paper chat, one new version each.
 * - New explanation / Improve wording: their ✦ AI tool on the paper questions.
 * - Answer: about a draft, in the paper chat (the paper's own questions: step 4).
 */
export function runPlan(plan: Plan, text: string, opts: { quiet?: boolean } = {}): void {
  if (!runnable(plan)) return;
  const paper = usePaperChat.getState();
  const quiet = { quiet: opts.quiet === true };
  switch (plan.kind) {
    case 'new': {
      // New questions are the paper chat's: what is open goes into its timeline first.
      closeTargets();
      setChatKind(plan.qtype);
      const count = CHAT_COUNTS.find((c) => c === plan.count);
      if (plan.qtype === 'mc' && count) paper.setSettings({ count });
      if (plan.like && isDraft(plan.like)) return void paper.runPlanned({ kind: 'change', draftIds: [plan.like.draftId], how: 'another', parts: [] }, text, quiet);
      if (plan.like && isQuestion(plan.like)) addPaperReference(plan.like.questionId, plan.qtype);
      return void paper.runPlanned({ kind: 'new' }, text, quiet);
    }
    case 'change': {
      const t = plan.target;
      if (isDraft(t)) {
        closeTargets();
        return void paper.runPlanned({ kind: 'change', draftIds: [t.draftId], how: plan.how, parts: plan.parts }, text, quiet);
      }
      if (isQuestion(t)) changeQuestion(t.questionId, plan.how, text);
      return;
    }
    case 'rewrite': {
      if (plan.targets.every(isDraft)) {
        closeTargets();
        return void paper.runPlanned({ kind: 'change', draftIds: plan.targets.map((t) => t.draftId), how: plan.how, parts: plan.parts }, text, quiet);
      }
      const ids = plan.targets.filter(isQuestion).map((t) => t.questionId);
      if (!runsInOpenThread(plan)) {
        if (useQuestionChat.getState().session) useQuestionChat.getState().close();
        openRewrite(ids);
      }
      const rewrite = useRewrite.getState();
      if (plan.how === 'reword') return rewrite.reword();
      rewrite.setFocus(text.trim());
      rewrite.setMode('focus');
      return rewrite.run();
    }
    case 'explanation': {
      const t = plan.target;
      if (isQuestion(t)) return runQuickVerb('write.explanation', [t.questionId]);
      if (!isDraft(t)) return;
      closeTargets();
      return void paper.runPlanned({ kind: 'change', draftIds: [t.draftId], how: 'change', parts: ['explanation'] }, text, quiet);
    }
    case 'wording':
      return runQuickVerb('check.wording', plan.targets.filter(isQuestion).map((t) => t.questionId));
    case 'answer': {
      const draft = plan.targets.find(isDraft);
      if (!draft) return;
      closeTargets();
      return void paper.send(text, draft.draftId, quiet);
    }
  }
}

/** One paper question changed in the question chat: Draft when it has no words, else Modify. */
function changeQuestion(questionId: string, how: ChangeHow, text: string): void {
  const question = chatQuestionNow(questionId);
  if (!question) return;
  if (useQuestionChat.getState().session?.questionId !== questionId) {
    // What is open goes into the timeline first, as a door does.
    if (useRewrite.getState().state.phase !== 'idle') useRewrite.getState().close();
    openQuestionChat(questionId, question.rewrite ? 'modify' : 'draft');
  }
  const chat = useQuestionChat.getState();
  if (how === 'reword' && question.rewrite) return chat.reword();
  if (how === 'focus' && question.rewrite) chat.setQuick('focus');
  chat.setText(text.trim());
  chat.send();
}

/** "One more like Q3": Q3 as a reference, as ＋ Reference → This paper adds it. */
function addPaperReference(questionId: string, kind: 'mc' | 'lq'): void {
  const ws = useWorksheetStore.getState().worksheet;
  const entry = [...paperEntries(ws, kind), ...paperEntries(ws, kind === 'mc' ? 'lq' : 'mc')].find((e) => e.questionId === questionId);
  if (!entry) return;
  const store = usePaperChat.getState();
  const long = mineLongReference(ws, questionId, entry.label);
  if (long) {
    store.addLongReference(long.example, long.keyPoint);
    return;
  }
  const ref = mineReference(ws, questionId, entry.label, entry.number);
  if (ref) store.addReference(ref.source, ref.keyPoint, ref.item);
}
