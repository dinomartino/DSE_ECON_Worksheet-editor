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
 * ✦ AI → Rewrite question… (k-0687, user u-5gxb): the questions the scope reaches, MC or long,
 * go to a dialog that asks how (Change the focus, with what to focus on, or Reword), runs, and
 * shows each rewritten question beside its original with Accept / Try again / Keep original.
 * Nothing is written from here. A whole-paper scope offers it greyed with the reason: it is a
 * per-question tool, reached from the question itself (its ✦ AI chip, right-click) or a
 * selection.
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
    return count > 0 ? { count, unit: assistMessages().unitQuestions(count) } : null;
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
