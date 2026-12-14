import { chatQuestionNow, openQuestionChat, useQuestionChat } from '@/components/questionChat/chatStore';
import { openRewrite, useRewrite } from '@/components/rewrite/rewriteStore';
import { useWorksheetStore } from '@/store/worksheetStore';
import { CHAT_COUNTS, type AiTurn } from '../chat/chatTypes';
import { mineLongReference, paperEntries } from '../longReference';
import { mineReference } from '../myQuestions';
import { activePaperChat, closeTargets, usePaperChat } from '../panel/paperChat';
import { quickVerbOffered, runQuickVerb } from '../panel/quickVerbs';
import { answerAbout } from './answer';
import { PLAN_MESSAGES } from './plan.messages';
import type { ChangeHow, Plan, Target } from './types';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';

const isQuestion = (t: Target): t is Extract<Target, { kind: 'question' }> => t.kind === 'question';
const isDraft = (t: Target): t is Extract<Target, { kind: 'draft' }> => t.kind === 'draft';
const isLong = (t: Target): t is Extract<Target, { kind: 'longDraft' }> => t.kind === 'longDraft';

/**
 * Whether Go can run this plan in this build. Not yet: a plan that mixes the paper's questions
 * with drafts, or MC drafts with LQ drafts, where one engine can't take both; New explanation and
 * Improve wording on an LQ draft. A change to an LQ draft runs (k-0906), as an MC draft's does.
 */
export function runnable(plan: Plan): boolean {
  switch (plan.kind) {
    case 'new':
      return true;
    case 'change':
      return true;
    case 'rewrite':
      return plan.targets.length > 0 && (plan.targets.every(isQuestion) || plan.targets.every(isDraft) || plan.targets.every(isLong));
    case 'explanation':
      // MC only (`write.explanation`), all on the paper or all drafts (each a new version).
      if (plan.targets.every(isDraft)) return plan.targets.length > 0;
      return plan.targets.every(isQuestion) && quickVerbOffered('write.explanation', plan.targets.map((t) => t.questionId));
    case 'wording':
      if (plan.targets.every(isDraft)) return plan.targets.length > 0;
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
 * - New: the paper chat writes them (MC, or LQs one after another); "like Q3" adds Q3 as a reference first, as
 *   ＋ Reference → This paper does; "like Q16 (draft)" is one more like that draft.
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
      // "Like Q3" puts Q3 in the box as a reference for this run (k-0908): it leaves with the message.
      const added = plan.like && isQuestion(plan.like) ? addPaperReference(plan.like.questionId, plan.qtype) : undefined;
      const ran = paper.runPlanned({ kind: 'new', qtype: plan.qtype, count: plan.count, ...level }, text, quiet);
      if (!added) return;
      // MC: the run took the references as it was sent (`chatStore.ts` turnRefs), so the chip goes now.
      // LQ (`longChat.ts` reads the box for each LQ it writes): once the run is over.
      if (plan.qtype === 'mc') usePaperChat.getState().removeReference(added.refId);
      else void ran.finally(() => dropPlanReference(added));
      return;
    }
    case 'change': {
      const t = plan.target;
      if (!isQuestion(t)) {
        // An MC draft gets its new version in the paper chat; an LQ draft too, by its own engine (k-0906).
        closeTargets();
        return void paper.runPlanned({ kind: 'change', draftIds: [t.draftId], how: plan.how, parts: plan.parts }, text, quiet);
      }
      changeQuestion(t.questionId, plan.how, text);
      return;
    }
    case 'rewrite': {
      if (plan.targets.every(isDraft) || plan.targets.every(isLong)) {
        closeTargets();
        const drafts = plan.targets as Array<Exclude<Target, { kind: 'question' }>>;
        return void paper.runPlanned({ kind: 'change', draftIds: drafts.map((t) => t.draftId), how: plan.how, parts: plan.parts }, text, quiet);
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
      // each, the explanation (or the language) changed as the words say.
      const drafts = plan.targets.filter(isDraft);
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
      const none = resolveMessages(PLAN_MESSAGES, uiLanguage()).noAnswer;
      return void paper.runPlanned({ kind: 'answer', about: read.about, target: read.target, none }, text, quiet);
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

/**
 * "One more like Q3": Q3 as a reference, as ＋ Reference → This paper adds it. Its chat and
 * reference id when this added it; undefined when it was in the box already (the teacher's own).
 */
function addPaperReference(questionId: string, kind: 'mc' | 'lq'): { chatId: string; refId: string; turns: number } | undefined {
  const ws = useWorksheetStore.getState().worksheet;
  const entry = [...paperEntries(ws, kind), ...paperEntries(ws, kind === 'mc' ? 'lq' : 'mc')].find((e) => e.questionId === questionId);
  if (!entry) return undefined;
  const store = usePaperChat.getState();
  const chat = activePaperChat();
  const at = { chatId: chat.id, turns: chat.turns.length };
  const long = mineLongReference(ws, questionId, entry.label);
  if (long) return store.addLongReference(long.example, long.keyPoint) ? { ...at, refId: long.example.id } : undefined;
  const ref = mineReference(ws, questionId, entry.label, entry.number);
  return ref && store.addReference(ref.source, ref.keyPoint, ref.item) ? { ...at, refId: ref.source.id } : undefined;
}

/**
 * An LQ "like Q3" run is over (k-0908): the Q3 reference it put in the box leaves, as the message
 * did at Go. Kept when the reply failed or was stopped, so Try again writes like Q3 again; and
 * left alone once the teacher is in another chat.
 */
function dropPlanReference(added: { chatId: string; refId: string; turns: number }): void {
  const chat = activePaperChat();
  if (chat.id !== added.chatId) return;
  const replies = chat.turns.slice(added.turns).filter((t): t is AiTurn => t.role === 'ai');
  if (replies.some((t) => t.error || t.notes.some((n) => n.kind === 'stopped'))) return;
  usePaperChat.getState().removeReference(added.refId);
}
