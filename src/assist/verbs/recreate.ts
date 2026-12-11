import { RECREATE_MESSAGES } from '@/components/diagramRecreate/messages';
import { jobFor, sidesOf, useRecreate } from '@/components/diagramRecreate/recreateStore';
import { RECREATE_AVAILABLE } from '@/diagramRecreate/available';
import { pictureContext, picturesIn } from '@/diagramRecreate/target';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import { studioTrialOn } from '@/questionStudio/trial';
import { registerVerb } from '../registry';
import type { AiVerb, VerbContext, VerbOutcome } from '../types';

/**
 * ✦ AI → Recreate pictures as diagrams (k-0670): opens the picker of the paper's pictures;
 * the run, the proposal and Accept are the dialog's (`components/diagramRecreate`), so
 * nothing is written from here. Offered only where the figure bar's door is: a develop
 * build with the Question studio on, and a paper with pictures.
 */
const words = () => resolveMessages(RECREATE_MESSAGES, uiLanguage());

const offered = (ctx: VerbContext) => (RECREATE_AVAILABLE && studioTrialOn() ? picturesIn(ctx.worksheet) : []);

export const recreateVerb: AiVerb = {
  id: 'diagram.recreate',
  group: 'create',
  order: 40,
  needsKey: true,
  label: () => words().verbLabel,
  available: (ctx) => {
    const pictures = offered(ctx);
    return pictures.length ? { count: pictures.length, unit: words().verbUnit } : null;
  },
  sendsLine: (_ctx, providerLabel) => words().verbSends(providerLabel),
  // One picture: what a pick costs.
  estimate(ctx) {
    const first = offered(ctx)[0];
    const context = first && pictureContext(ctx.worksheet, first.id, 'en');
    return context ? jobFor(context, sidesOf(ctx.mode.language)) : null;
  },
  async run(): Promise<VerbOutcome> {
    useRecreate.getState().pick();
    return { kind: 'nothing', summary: words().verbOpened };
  },
};

registerVerb(recreateVerb);
