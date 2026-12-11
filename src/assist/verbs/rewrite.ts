import { REWRITE_MESSAGES } from '@/components/rewrite/messages';
import { jobFor, openRewrite, questionsFor } from '@/components/rewrite/rewriteStore';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import { rewriteQuestions } from '@/rewrite';
import { registerVerb } from '../registry';
import { dismissOpenedBar } from '../runStore';
import { assistMessages } from '../text';
import type { AiVerb, VerbContext, VerbOutcome } from '../types';
import { slotsOf } from './translateShared';

/**
 * ✦ AI → Rewrite selected questions… (k-0687, user u-5gxb; renamed k-0808): the questions the
 * scope reaches, MC or long, become the ✦ Write chat's target (k-0827 step 4; a dialog before):
 * Change the focus (typed) or Reword, then one card per question with its original beside its
 * rewrite, Accept / Try again / Keep original, and Accept all. Nothing is written from here.
 *
 * Since k-0808 (u-8hko) it is the several-questions tool: on one question its two modes are
 * Modify this question's quick actions, so the row is left out there (the menu shows Modify).
 * A whole-paper scope offers it greyed with the reason (select questions first).
 */
const words = () => resolveMessages(REWRITE_MESSAGES, uiLanguage());

/** The question ids the scope reaches (none for the whole paper). */
export function rewriteIds(ctx: VerbContext): string[] {
  if (ctx.scope.kind === 'paper') return [];
  return rewriteQuestions(ctx.worksheet, ctx.scope, slotsOf(ctx.worksheet)).map((q) => q.questionId);
}

export const rewriteVerb: AiVerb = {
  id: 'write.rewrite',
  group: 'write',
  order: 1,
  needsKey: true,
  label: () => words().verbLabel,

  available(ctx) {
    if (ctx.scope.kind === 'paper') {
      return ctx.worksheet.questions.length ? { disabledReason: words().verbPickFirst } : null;
    }
    const count = rewriteIds(ctx).length;
    // One question: Modify this question… carries Change the focus and Reword (k-0808).
    return count > 1 ? { count, unit: assistMessages().unitQuestions(count) } : null;
  },

  sendsLine: (ctx, providerLabel) => words().verbSends(rewriteIds(ctx).length, providerLabel),

  estimate: (ctx) => jobFor(questionsFor(ctx.worksheet, rewriteIds(ctx))),

  async run(ctx): Promise<VerbOutcome> {
    openRewrite(rewriteIds(ctx));
    dismissOpenedBar('write.rewrite');
    return { kind: 'nothing', summary: words().verbOpened };
  },
};

registerVerb(rewriteVerb);
