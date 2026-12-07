import { MAKE_MESSAGES } from '@/components/diagramMake/messages';
import { makeOn, triageFor, triagePaper, useMakeDiagrams } from '@/components/diagramMake/makeStore';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import { registerVerb } from '../registry';
import { dismissOpenedBar } from '../runStore';
import type { AiVerb, VerbContext, VerbOutcome } from '../types';

/**
 * ✦ AI → Make diagrams for this question (k-0764): one question (its ✦ AI chip, or a selection
 * of one) opens the dialog that reads it, makes its diagrams and shows each as a proposal; nothing
 * is written from here. The count and the estimate come from the free reading, before any call.
 * Develop builds with the Question studio on, as Recreate (`makeOn`).
 */
const words = () => resolveMessages(MAKE_MESSAGES, uiLanguage());

/** The one question the scope reaches, or null (the whole paper, several questions, a text). */
function questionOf(ctx: VerbContext): string | null {
  if (ctx.scope.kind === 'questions' && ctx.scope.ids.length === 1) return ctx.scope.ids[0];
  if (ctx.scope.kind === 'block' && ctx.scope.questionId) return ctx.scope.questionId;
  return null;
}

const read = (ctx: VerbContext) => {
  const id = questionOf(ctx);
  return id ? triageFor(ctx.worksheet, id, ctx.mode.language) : null;
};

export const makeDiagramsVerb: AiVerb = {
  id: 'diagram.make',
  group: 'create',
  order: 35,
  needsKey: true,
  label: () => words().verbLabel,
  available(ctx) {
    if (!makeOn()) return null;
    const id = questionOf(ctx);
    if (!id) return ctx.worksheet.questions.length ? { disabledReason: words().verbPickFirst } : null;
    const got = read(ctx);
    if (!got) return null;
    return got.triage.jobs.length ? { count: got.triage.jobs.length, unit: words().verbUnit } : { disabledReason: words().verbNothing };
  },
  sendsLine: (_ctx, providerLabel) => words().verbSends(providerLabel),
  estimate: (ctx) => read(ctx)?.job ?? null,
  async run(ctx): Promise<VerbOutcome> {
    const id = questionOf(ctx);
    if (id) useMakeDiagrams.getState().start(id);
    dismissOpenedBar('diagram.make');
    return { kind: 'nothing', summary: words().verbOpened };
  },
};

registerVerb(makeDiagramsVerb);

/**
 * ✦ AI → Make diagrams for the whole paper (k-0764 step 2): the paper's ✦ AI menu (and ⌘K) opens
 * the confirm list, where the teacher unticks questions and sees the total before anything is
 * sent. The count is every diagram the free reading found, over every question.
 */
export const makePaperDiagramsVerb: AiVerb = {
  id: 'diagram.makePaper',
  group: 'create',
  order: 36,
  needsKey: true,
  label: () => words().paperVerbLabel,
  available(ctx) {
    if (!makeOn() || ctx.scope.kind !== 'paper' || !ctx.worksheet.questions.length) return null;
    const { jobs } = triagePaper(ctx.worksheet, ctx.mode.language);
    return jobs ? { count: jobs, unit: words().verbUnit } : { disabledReason: words().paperVerbNothing };
  },
  sendsLine: (_ctx, providerLabel) => words().paperSends(providerLabel),
  estimate: (ctx) => (ctx.scope.kind === 'paper' ? triagePaper(ctx.worksheet, ctx.mode.language).job : null),
  async run(): Promise<VerbOutcome> {
    useMakeDiagrams.getState().startPaper();
    dismissOpenedBar('diagram.makePaper');
    return { kind: 'nothing', summary: words().verbOpened };
  },
};

registerVerb(makePaperDiagramsVerb);
