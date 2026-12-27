import { chatQuestionNow, openQuestionChat, useQuestionChat } from '@/components/questionChat/chatStore';
import { openRewrite, useRewrite } from '@/components/rewrite/rewriteStore';
import { useWorksheetStore } from '@/store/worksheetStore';
import { paperKind } from '@/model/documentShape';
import { createMcqQuestion } from '@/model/factories';
import type { McqQuestion } from '@/model/types';
import { studioBuilds } from '@/questionStudio/insert';
import { sourceFromQuestion } from '@/questionStudio/source';
import { CHAT_COUNTS, drqsOf } from '../chat/chatTypes';
import { mineLongReference, paperEntries } from '../longReference';
import { mineReference } from '../myQuestions';
import { activePaperChat, closeTargets, drqOfQuestion, targetDrq, usePaperChat } from '../panel/paperChat';
import { useWritePanel } from '../panel/writePanelState';
import { quickVerbOffered, runQuickVerb } from '../panel/quickVerbs';
import { answerAbout, planOfAnswerRead } from './answer';
import { PLAN_MESSAGES } from './plan.messages';
import type { ChangeHow, Plan, Target } from './types';
import { planWords, targetWords } from './words';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import type { TurnRead } from '@/questionStudio/understand';
import type { ChatScope } from '@/questionChat';

const isQuestion = (t: Target): t is Extract<Target, { kind: 'question' }> => t.kind === 'question';
const isDraft = (t: Target): t is Extract<Target, { kind: 'draft' }> => t.kind === 'draft';
const isLong = (t: Target): t is Extract<Target, { kind: 'longDraft' }> => t.kind === 'longDraft';

/**
 * Whether Go can run this plan in this build. Not yet: a plan that mixes the paper's questions
 * with drafts, or MC drafts with LQ drafts, where one engine can't take both. A change to an LQ
 * draft runs (k-0906), as an MC draft's does; so do its New explanation (its marking scheme) and
 * Improve wording (k-0901).
 */
export function runnable(plan: Plan): boolean {
  switch (plan.kind) {
    case 'new':
      // A DRQ is a Paper 2 question (k-1029).
      return !plan.drq || paperKind(useWorksheetStore.getState().worksheet) !== 'paper1';
    case 'change':
      return true;
    case 'rewrite':
      return plan.targets.length > 0 && (plan.targets.every(isQuestion) || plan.targets.every(isDraft) || plan.targets.every(isLong));
    case 'explanation':
      // The paper's MC (`write.explanation`), or all MC drafts or all LQ drafts (each a new version).
      if (plan.targets.every(isDraft) || plan.targets.every(isLong)) return plan.targets.length > 0;
      return plan.targets.every(isQuestion) && quickVerbOffered('write.explanation', plan.targets.map((t) => t.questionId));
    case 'wording':
      if (plan.targets.every(isDraft) || plan.targets.every(isLong)) return plan.targets.length > 0;
      return plan.targets.every(isQuestion) && quickVerbOffered('check.wording', plan.targets.map((t) => t.questionId));
    case 'answer':
      return plan.targets.length > 0;
  }
}

/**
 * Whether this plan works on what is open in the ✦ Write tab now (the question chat on that
 * question, or the rewrite run on those questions): sent there as before, in its own thread.
 */
export function runsInOpenThread(plan: Plan): boolean {
  if (plan.kind === 'change' && isQuestion(plan.target)) return !drqOfQuestion(plan.target.questionId) && useQuestionChat.getState().session?.questionId === plan.target.questionId;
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
 * - New: the paper chat writes them (MC, or LQs one after another); "like Q3" adds Q3 as a reference first, as
 *   ＋ Reference → This paper does; "like Q16 (draft)" is one more like that draft.
 *   A DRQ (k-1029) gets its plan first (`chat/drqChat.ts`).
 * - Change: a paper question in the question chat (Draft when it is empty, else Modify); an MC
 *   or LQ draft in the paper chat (its new version; an LQ's by the LQ engine, k-0906).
 * - Rewrite: paper questions in the rewrite engine (Reword, or the words as the new focus); MC
 *   drafts, or LQ drafts, in the paper chat, one new version each.
 * - New explanation / Improve wording: their ✦ AI tool on the paper questions; a draft's new
 *   version with its explanation (or language) changed as the words say.
 * - Answer: a short reply in the paper chat, nothing changed (`answer.ts`).
 */
export function runPlan(plan: Plan, text: string, opts: { quiet?: boolean } = {}): void {
  if (!runnable(plan)) return;
  const paper = usePaperChat.getState();
  const quiet = { quiet: opts.quiet === true };
  switch (plan.kind) {
    case 'new': {
      // New questions are the paper chat's: what is open goes into its timeline first. The plan's
      // MC or LQ runs as read (Auto, or flipped on the card); ⚙'s pin stays as the teacher left it.
      closeTargets();
      const count = CHAT_COUNTS.find((c) => c === plan.count);
      if (plan.qtype === 'mc' && count) paper.setSettings({ count });
      // The level the words asked for ("for my weaker students", k-0908): MC only, an LQ's words carry it.
      const level = plan.qtype === 'mc' && (plan.level === 'easier' || plan.level === 'harder') ? { level: plan.level } : {};
      if (plan.like && isDraft(plan.like) && plan.qtype === 'mc') return void paper.runPlanned({ kind: 'change', draftIds: [plan.like.draftId], how: 'another', parts: [], ...level }, text, quiet);
      // "Like Q3" puts Q3 in the box as a reference for this run (k-0908). "Like Q3 (draft)" on an
      // LQ draft sends that draft as the LQ to write like (k-0901). Every chip of the box goes with
      // the message: the run keeps them as sent (`chatStore.ts` turnRefs), the box is emptied.
      if (plan.like && isQuestion(plan.like)) addPaperReference(plan.like.questionId, plan.qtype);
      // An LQ like an MC draft ("turn it into an LQ", k-1137): the draft goes as its reference.
      if (plan.like && isDraft(plan.like)) addDraftReference(plan.like.draftId, targetWords(plan.like, resolveMessages(PLAN_MESSAGES, uiLanguage())));
      const likeLong = plan.like && isLong(plan.like) ? { likeLong: { draftId: plan.like.draftId, label: targetWords(plan.like, resolveMessages(PLAN_MESSAGES, uiLanguage())) } } : {};
      if (plan.drq) {
        // Its plan only (k-1029): one at a time, and nothing more is spent until the teacher presses Write.
        void paper.runPlanned({ kind: 'drq', ...(plan.marks ? { start: { marks: plan.marks } } : {}), ...likeLong }, text, quiet);
        usePaperChat.getState().clearReferences();
        return;
      }
      void paper.runPlanned({ kind: 'new', qtype: plan.qtype, count: plan.count, ...level, ...likeLong }, text, quiet);
      usePaperChat.getState().clearReferences();
      return;
    }
    case 'change': {
      const t = plan.target;
      if (!isQuestion(t)) {
        // An MC draft gets its new version in the paper chat; an LQ draft too, by its own engine (k-0906).
        closeTargets();
        return void paper.runPlanned({ kind: 'change', draftIds: [t.draftId], how: plan.how, parts: plan.parts, ...(plan.options?.length ? { options: plan.options } : {}) }, text, quiet);
      }
      // A DRQ this paper's chats wrote (k-1058): changed by its own writer, a new version to put in.
      const drq = drqOfQuestion(t.questionId);
      if (drq) {
        const here = activePaperChat().id === drq.chatId;
        targetDrq(drq);
        useWritePanel.getState().setAsk(undefined);
        // In another of its chats, the words have still to be said there.
        return void usePaperChat.getState().runPlanned({ kind: 'change', draftIds: [drq.drq.id], how: 'change', parts: plan.parts }, text, { quiet: quiet.quiet && here });
      }
      changeQuestion(t.questionId, plan.how, text, plan.parts.length ? { parts: plan.parts, ...(plan.options?.length ? { options: plan.options } : {}) } : undefined);
      return;
    }
    case 'rewrite': {
      if (plan.targets.every(isDraft) || plan.targets.every(isLong)) {
        closeTargets();
        const drafts = plan.targets as Array<Exclude<Target, { kind: 'question' }>>;
        return void paper.runPlanned({ kind: 'change', draftIds: drafts.map((t) => t.draftId), how: plan.how, parts: plan.parts, ...(plan.options?.length ? { options: plan.options } : {}) }, text, quiet);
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
    case 'explanation':
    case 'wording': {
      // The paper's questions: their ✦ AI tool, as the quick buttons run it. Drafts: a new version
      // each, the explanation (or the language) changed as the words say; an LQ draft's by the LQ
      // engine (k-0901), where the explanation is its marking scheme (`lqDraft/change.ts` TOUCH).
      const drafts = plan.targets.filter((t): t is Exclude<Target, { kind: 'question' }> => isDraft(t) || isLong(t));
      if (drafts.length) {
        closeTargets();
        return void paper.runPlanned({ kind: 'change', draftIds: drafts.map((t) => t.draftId), how: 'change', parts: [plan.kind === 'explanation' ? 'explanation' : 'language'] }, text, quiet);
      }
      return runQuickVerb(plan.kind === 'explanation' ? 'write.explanation' : 'check.wording', plan.targets.filter(isQuestion).map((t) => t.questionId));
    }
    case 'answer': {
      const read = answerAbout(plan.targets, activePaperChat());
      if (!read) return;
      closeTargets();
      const m = resolveMessages(PLAN_MESSAGES, uiLanguage());
      // The read says it is a change after all (k-0964): that plan's card, waiting for Go.
      const instead = (turn: TurnRead) => {
        const planned = planOfAnswerRead(plan.targets, read.about, turn);
        // One more like a DRQ is a DRQ (k-1029).
        const like = planned?.kind === 'new' ? planned.like : undefined;
        const next: Plan | undefined = planned?.kind === 'new' && like?.kind === 'longDraft' && drqsOf(activePaperChat()).some((d) => d.id === like.draftId) ? { ...planned, qtype: 'lq', drq: true } : planned;
        if (!next || !runnable(next)) return undefined;
        return { plan: { text, attached: [...plan.targets], plan: next, others: [plan], by: 'main' as const, state: 'waiting' as const }, said: planWords(next, m) };
      };
      return void paper.runPlanned({ kind: 'answer', about: read.about, target: read.target, none: m.noAnswer, instead }, text, quiet);
    }
  }
}

/** One paper question changed in the question chat: Draft when it has no words, else Modify. */
function changeQuestion(questionId: string, how: ChangeHow, text: string, scope?: ChatScope): void {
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
  // Only the parts the words or the chips name (k-0964 B): Modify's reply is cut to them.
  chat.send(undefined, scope && question.rewrite ? { scope } : undefined);
}

/** An LQ modelled on an MC draft of this chat: the draft as a reference, its version on show. */
function addDraftReference(draftId: string, label: string): void {
  const entry = activePaperChat().drafts.find((d) => d.id === draftId)?.entry;
  if (!entry) return;
  const keyPoint = entry.request.keyPoint;
  const question = studioBuilds([entry.draft], keyPoint)[0].fill(createMcqQuestion()) as McqQuestion;
  usePaperChat.getState().addReference(sourceFromQuestion(question, { id: `draft:${draftId}`, label }), keyPoint || undefined);
}

/** "One more like Q3": Q3 as a reference, as ＋ Reference → This paper adds it (the run takes it out of the box again at Go). */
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
