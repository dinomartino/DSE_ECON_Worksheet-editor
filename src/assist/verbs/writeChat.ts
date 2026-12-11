import { questionDraftJob, rewriteJob } from '@/ai/credits';
import { WRITE_DOOR_MESSAGES } from '@/components/rewrite/messages';
import { jobFor, openRewrite, questionsFor, useRewrite } from '@/components/rewrite/rewriteStore';
import { openQuestionChat, useQuestionChat } from '@/components/questionChat/chatStore';
import { useWritePanel } from '@/components/studio/panel/writePanelState';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import type { Worksheet } from '@/model/types';
import { readChatQuestion } from '@/questionChat/context';
import { studioTrialOn } from '@/questionStudio/trial';
import { rewriteQuestions } from '@/rewrite';
import { questionText } from '@/rewrite/prompt';
import { useWorksheetStore } from '@/store/worksheetStore';
import { registerVerb } from '../registry';
import { dismissOpenedBar } from '../runStore';
import { assistMessages } from '../text';
import type { AiVerb, VerbAvailability, VerbContext, VerbOutcome } from '../types';
import { slotsOf } from './translateShared';

/**
 * ✦ AI → Write with AI… (k-0827 step 5, u-ilht "1a"): the menu's one row for every AI tool that
 * writes or changes questions (Write new questions, Draft / Modify this question, Draft an LQ,
 * Rewrite selected questions were five rows until then). It only opens the ✦ Write chat, with
 * what is selected as the composer's target:
 *
 * - nothing (the whole paper) → ＋ New questions, where the ✦ Write tab is (the studio shown: a
 *   develop build; not in the Marking scheme view);
 * - one question → Draft it when it is empty, else Modify it;
 * - several → Rewrite them, one card each.
 *
 * Nothing is sent from here; the chat asks first. ⌘K still finds Draft, Modify and Draft an LQ
 * by name (`components/editor/commands.ts`), and they open the same chat.
 */
const words = () => resolveMessages(WRITE_DOOR_MESSAGES, uiLanguage());

/** The question ids the scope reaches through its texts (none for the whole paper). */
export function rewriteIds(ctx: VerbContext): string[] {
  if (ctx.scope.kind === 'paper') return [];
  return rewriteQuestions(ctx.worksheet, ctx.scope, slotsOf(ctx.worksheet)).map((q) => q.questionId);
}

/** The questions the scope reaches, empty ones too when they are picked by themselves. */
export function chatTargets(ctx: VerbContext): string[] {
  const { scope, worksheet } = ctx;
  if (scope.kind === 'paper') return [];
  if (scope.kind === 'questions' || scope.kind === 'flowItems') {
    const on = new Set(worksheet.questions.map((q) => q.id));
    return scope.ids.filter((id) => on.has(id));
  }
  return rewriteIds(ctx);
}

/** Whether the question has words Modify could change (a key alone is not a question). */
export function questionHasWords(ws: Worksheet, questionId: string): boolean {
  return readChatQuestion(ws, questionId, 'bilingual')?.rewrite != null;
}

/** Where the ✦ Write tab can take new questions: the studio shown, not the Marking scheme view. */
const newQuestionsHere = (): boolean => studioTrialOn() && useWorksheetStore.getState().documentView !== 'answerKey';

function availability(ctx: VerbContext): VerbAvailability | null {
  const ids = chatTargets(ctx);
  if (ids.length === 0) return ctx.scope.kind === 'paper' && newQuestionsHere() ? {} : null;
  return ids.length > 1 ? { count: ids.length, unit: assistMessages().unitQuestions(ids.length) } : {};
}

/** Opens the chat on the scope's target. Exported for ⌘K's Write with AI…. */
export function openWriteChat(ctx: VerbContext): void {
  const ids = chatTargets(ctx);
  if (ids.length > 1) return openRewrite(ids);
  if (ids.length === 1) return openQuestionChat(ids[0], questionHasWords(ctx.worksheet, ids[0]) ? 'modify' : 'draft');
  // ＋ New questions: whatever the composer had as its target gives way.
  if (useQuestionChat.getState().session) useQuestionChat.getState().close();
  if (useRewrite.getState().state.phase !== 'idle') useRewrite.getState().close();
  useWritePanel.getState().requestOpen();
}

export const writeChatVerb: AiVerb = {
  id: 'write.chat',
  group: 'write',
  order: 0,
  needsKey: true,
  label: () => words().verbLabel,
  available: availability,
  sendsLine(ctx, provider) {
    const ids = chatTargets(ctx);
    if (ids.length > 1) return words().sendsMany(ids.length, provider);
    if (ids.length === 1) return words().sendsOne(readChatQuestion(ctx.worksheet, ids[0], ctx.mode.language)?.where ?? ctx.scopeLabel, provider);
    return words().sendsNew(provider);
  },
  // What one request about the target would cost (the chat says nothing is sent until the teacher writes).
  estimate(ctx) {
    const ids = chatTargets(ctx);
    if (ids.length > 1) return jobFor(questionsFor(ctx.worksheet, ids));
    if (ids.length === 0) return null;
    const q = readChatQuestion(ctx.worksheet, ids[0], ctx.mode.language);
    if (!q) return null;
    if (q.rewrite) return rewriteJob([{ mc: q.mc, text: questionText(q.rewrite) }]);
    return questionDraftJob(q.mc, q.paperSides.length, '');
  },
  async run(ctx): Promise<VerbOutcome> {
    openWriteChat(ctx);
    dismissOpenedBar('write.chat');
    return { kind: 'nothing', summary: words().opened };
  },
};

registerVerb(writeChatVerb);
