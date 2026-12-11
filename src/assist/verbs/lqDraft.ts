import { LONG_CHAT_MESSAGES } from '@/components/studio/chat/long.messages';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import { lqDraftJob } from '@/lqDraft/estimate';
import { paperKind } from '@/model/documentShape';
import { useWorksheetStore } from '@/store/worksheetStore';
import { registerVerb } from '../registry';
import { dismissOpenedBar } from '../runStore';
import type { AiVerb, VerbOutcome } from '../types';

/**
 * ✦ AI → Draft an LQ… (k-0797; k-0827: no dialog of its own): opens the ✦ Write tab's chat for
 * this paper with ⚙ set to LQ, where the teacher says what the question should test; the chat
 * picks the key point, reads real long questions on it and writes a whole one with its marking
 * scheme, shown as a card and a dashed draft on the page until Accept. On any scope: it makes a
 * new question, after the insert anchor. Greyed on Paper 1 (MC only, § A document offers only
 * what its own paper can contain) and on the Marking scheme view. Own-key AI only, like every ✦
 * verb: a release build hides it (`assist/paused.ts`).
 */
const words = () => resolveMessages(LONG_CHAT_MESSAGES, uiLanguage());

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
    // The chat's store loads with the tab: not at start-up with the menu.
    const { openLongChat } = await import('@/components/studio/panel/paperChat');
    openLongChat();
    dismissOpenedBar('create.lqDraft');
    return { kind: 'nothing', summary: words().verbOpened };
  },
};

registerVerb(lqDraftVerb);
