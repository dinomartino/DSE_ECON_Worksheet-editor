import { questionDraftJob, rewriteJob } from '@/ai/credits';
import { QUESTION_CHAT_MESSAGES } from '@/components/questionChat/messages';
import { chatQuestionNow, openQuestionChat } from '@/components/questionChat/chatStore';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import { readChatQuestion } from '@/questionChat/context';
import type { ChatMode } from '@/questionChat/types';
import { questionText } from '@/rewrite/prompt';
import type { Worksheet } from '@/model/types';
import { registerVerb } from '../registry';
import { dismissOpenedBar } from '../runStore';
import type { AiVerb, VerbAvailability, VerbContext, VerbOutcome } from '../types';
import { rewriteIds } from './rewrite';

/**
 * ✦ AI → Draft this question… / Modify this question… (u-x2xl): a chat about the one question
 * the scope reaches, in the ✦ Write tab (Draft u-cq0j, Modify k-0808), every reply a proposal for
 * that same question, written in place on Accept (never a new question). Draft writes an empty or
 * near-empty question whole; Modify changes what is there, as the teacher asks, or with its quick
 * actions Change the focus / Reword (Rewrite question's modes, k-0808). Both sit under Write on a
 * question's own menu (its ✦ AI chip, right-click, ⌘J on a selection); a selection of several
 * questions offers them greyed, with the reason, beside Rewrite selected questions…. The whole
 * paper's menu leaves them out.
 */
const words = () => resolveMessages(QUESTION_CHAT_MESSAGES, uiLanguage());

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

function availability(ctx: VerbContext, mode: ChatMode): VerbAvailability | null {
  // Per-question tools: off the whole paper's menu, where Rewrite selected questions' greyed row already
  // says to select a question first (three greyed rows would say it three times).
  if (ctx.scope.kind === 'paper') return null;
  const ids = chatTargets(ctx);
  if (ids.length === 0) return null;
  if (ids.length > 1) return { disabledReason: words().pickOne };
  if (mode === 'modify' && !questionHasWords(ctx.worksheet, ids[0])) return { disabledReason: words().modifyEmpty };
  return {};
}

function makeVerb(mode: ChatMode, order: number): AiVerb {
  const id = mode === 'draft' ? 'write.draft' : 'write.modify';
  return {
    id,
    group: 'write',
    order,
    needsKey: true,
    label: () => (mode === 'draft' ? words().draftLabel : words().modifyLabel),
    available: (ctx) => availability(ctx, mode),
    sendsLine: (_ctx, provider) => (mode === 'draft' ? words().draftSends(provider) : words().modifySends(provider)),
    // One message's worth: the chat says nothing is sent until the teacher writes.
    estimate(ctx) {
      const ids = chatTargets(ctx);
      if (ids.length !== 1) return null;
      const q = readChatQuestion(ctx.worksheet, ids[0], ctx.mode.language);
      if (!q) return null;
      if (mode === 'modify') return q.rewrite ? rewriteJob([{ mc: q.mc, text: questionText(q.rewrite) }]) : null;
      return questionDraftJob(q.mc, q.paperSides.length, q.rewrite ? questionText(q.rewrite) : '');
    },
    async run(ctx): Promise<VerbOutcome> {
      const [questionId] = chatTargets(ctx);
      if (questionId) openQuestionChat(questionId, mode === 'modify' && !chatQuestionNow(questionId)?.rewrite ? 'draft' : mode);
      dismissOpenedBar(id);
      return { kind: 'nothing', summary: mode === 'draft' || !chatQuestionNow(questionId ?? '')?.rewrite ? words().openedPanel : words().opened };
    },
  };
}

export const draftVerb = makeVerb('draft', 2);
export const modifyVerb = makeVerb('modify', 3);

/** The row a question's ✦ AI chip highlights: Draft for an empty question, else Modify (k-0808). */
export function chipPreselect(ws: Worksheet, questionId: string): string {
  return questionHasWords(ws, questionId) ? 'write.modify' : 'write.draft';
}

registerVerb(draftVerb);
registerVerb(modifyVerb);
