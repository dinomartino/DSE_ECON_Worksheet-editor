import { useWritePanel } from '@/components/studio/panel/writePanelState';
import { STUDIO_DOOR_MESSAGES } from '@/components/rewrite/messages';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import { studioTrialOn } from '@/questionStudio/trial';
import { useWorksheetStore } from '@/store/worksheetStore';
import { registerVerb } from '../registry';
import { dismissOpenedBar } from '../runStore';
import type { AiVerb, VerbOutcome } from '../types';

/**
 * ✦ AI → Write new questions… (k-0687): the Question studio's ✦ Write tab, listed in the one
 * ✦ AI menu so every AI tool on the paper is found in one place. It only opens the tab (the
 * chat there asks what to write); offered where the tab is: the studio shown (a develop
 * build), not in the Marking scheme view.
 */
const words = () => resolveMessages(STUDIO_DOOR_MESSAGES, uiLanguage());

export const studioVerb: AiVerb = {
  id: 'create.studio',
  group: 'create',
  order: 1,
  needsKey: true,
  label: () => words().verbLabel,
  available: () => (studioTrialOn() && useWorksheetStore.getState().documentView !== 'answerKey' ? {} : null),
  sendsLine: () => words().verbSends,
  async run(): Promise<VerbOutcome> {
    useWritePanel.getState().requestOpen();
    dismissOpenedBar('create.studio');
    return { kind: 'nothing', summary: words().verbOpened };
  },
};

registerVerb(studioVerb);
