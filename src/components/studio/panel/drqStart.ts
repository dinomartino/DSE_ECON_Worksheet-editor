import type { CreditJob } from '@/ai/credits';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import { paperKind } from '@/model/documentShape';
import { useWorksheetStore } from '@/store/worksheetStore';
import { DRQ_CHAT_MESSAGES } from '../chat/drq.messages';
import type { DrqStart } from '../chat/drqChat';
import { drqPlanJob } from '../drq/cost';
import { DRQ_CHAT } from '../drq/flag';
import { closeTargets, usePaperChat, useWritePanel } from './paperChat';

/**
 * The one way in for a DRQ that doesn't start as a typed message: a news brief (k-0830 Phase 3),
 * a menu row, a connected app. It opens the paper's ✦ Write chat and starts the plan there; the
 * teacher checks the plan and presses Write as with any other. It spends credits (the plan's
 * call), so call it only from the teacher's own press, with `drqStartJob`'s cost beside it.
 *
 * `text`: what the DRQ is for, in the teacher's words or the brief's headline (shown as their
 * message). `brief`: the facts, one a line, the teacher has read. `articles`: the articles
 * themselves ("Outlet, date" and text): then no figure may be made up, and no sentence copied.
 */
export function startDrqPlan(start: DrqStart): { ok: true } | { ok: false; reason: 'off' | 'paper1' | 'readOnly' | 'busy' | 'empty'; words: string } {
  const m = resolveMessages(DRQ_CHAT_MESSAGES, uiLanguage());
  const { worksheet, readOnly } = useWorksheetStore.getState();
  if (!DRQ_CHAT) return { ok: false, reason: 'off', words: m.startOff };
  if (!start.text.trim() && !start.brief?.some((b) => b.trim()) && !start.articles?.some((a) => a.text.trim())) return { ok: false, reason: 'empty', words: m.startEmpty };
  if (readOnly) return { ok: false, reason: 'readOnly', words: m.readOnly };
  if (paperKind(worksheet) === 'paper1') return { ok: false, reason: 'paper1', words: m.startPaper1 };
  if (usePaperChat.getState().run) return { ok: false, reason: 'busy', words: m.startBusy };
  closeTargets();
  usePaperChat.getState().openPaper(worksheet.id);
  useWritePanel.getState().requestOpen();
  void usePaperChat.getState().planDrq(start);
  return { ok: true };
}

/** What `startDrqPlan` spends: the plan alone, in the paper's languages. */
export const drqStartJob = (start: DrqStart): CreditJob =>
  drqPlanJob(useWorksheetStore.getState().mode.language === 'bilingual' ? 2 : 1, 2, (start.articles ?? []).reduce((n, a) => n + a.text.length, 0));
