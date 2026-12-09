import { LQ_DRAFT_MESSAGES } from '@/components/lqDraft/messages';
import { openLqDraft } from '@/components/lqDraft/lqDraftStore';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import { lqDraftJob } from '@/lqDraft';
import { paperKind } from '@/model/documentShape';
import { useWorksheetStore } from '@/store/worksheetStore';
import { registerVerb } from '../registry';
import { dismissOpenedBar } from '../runStore';
import type { AiVerb, VerbOutcome } from '../types';

/**
 * ✦ AI → Draft an LQ… (k-0797, user u-bbhy / u-qjry): opens a dialog that asks what the
 * question should test, then the AI picks the key point, reads real long questions on it (the
 * Past paper bank's and the teacher's own) and writes a whole one with its marking scheme. The
 * teacher sees it as it prints and adds it; nothing is written from here. On any scope: it
 * makes a new question, after the selected one (the insert anchor). Greyed on Paper 1 (MC
 * only, § A document offers only what its own paper can contain) and on the Marking scheme
 * view. Own-key AI only, like every ✦ verb: a release build hides it (`assist/paused.ts`).
 */
const words = () => resolveMessages(LQ_DRAFT_MESSAGES, uiLanguage());

export const lqDraftVerb: AiVerb = {
  id: 'create.lqDraft',
  group: 'create',
  order: 2,
  needsKey: true,
  label: () => words().verbLabel,
  available(ctx) {
    if (useWorksheetStore.getState().documentView === 'answerKey') return null;
    return paperKind(ctx.worksheet) === 'paper1' ? { disabledReason: words().verbNotHere } : {};
  },
  sendsLine: (_ctx, providerLabel) => words().verbSends(providerLabel),
  estimate: (ctx) => lqDraftJob(ctx.mode.language === 'bilingual' ? 2 : 1),
  async run(): Promise<VerbOutcome> {
    openLqDraft();
    dismissOpenedBar('create.lqDraft');
    return { kind: 'nothing', summary: words().verbOpened };
  },
};

registerVerb(lqDraftVerb);
