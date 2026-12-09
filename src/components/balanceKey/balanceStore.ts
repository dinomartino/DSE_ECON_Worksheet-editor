import { create } from 'zustand';
import { applyBalance, type BalancePlan } from '@/balanceKey/plan';
import type { Worksheet } from '@/model/types';
import { useWorksheetStore } from '@/store/worksheetStore';

/**
 * Balance answer key (k-0802): whether its dialog is open, and the one commit that writes a
 * previewed plan. Opened from Setup → Worksheet (Answer key spread) and ⌘K.
 */
export interface BalanceKeyState {
  open: boolean;
  openDialog(): void;
  close(): void;
}

export const useBalanceKey = create<BalanceKeyState>((set) => ({
  open: false,
  openDialog: () => set({ open: true }),
  close: () => set({ open: false }),
}));

export type ApplyResult =
  | { ok: true; committed: Worksheet }
  | { ok: false; reason: 'readOnly' | 'stale' | 'nothing' };

/**
 * Write `plan`, made from `plannedFrom`, as one commit (one ⌘Z). Refused when the questions
 * or their order changed since the preview, so what lands is exactly what was shown.
 */
export function applyPlan(plan: BalancePlan, plannedFrom: Worksheet): ApplyResult {
  const store = useWorksheetStore.getState();
  if (store.readOnly) return { ok: false, reason: 'readOnly' };
  // What the plan reads: the questions and their order (numbering). A save's origin-id stamp is not a change.
  if (store.worksheet.questions !== plannedFrom.questions || store.worksheet.flow !== plannedFrom.flow) {
    return { ok: false, reason: 'stale' };
  }
  if (plan.moves.length === 0) return { ok: false, reason: 'nothing' };
  store.commit((draft) => applyBalance(draft, plan));
  const committed = useWorksheetStore.getState().worksheet;
  return committed.questions === plannedFrom.questions ? { ok: false, reason: 'nothing' } : { ok: true, committed };
}

/**
 * Whether the paper still holds the commit `applyPlan` made: its questions, not the worksheet
 * object, since the first save stamps an origin id outside history (`forSave`, k-0558). An
 * Undo or a later edit to a question ends it.
 */
export const stillApplied = (committed: Worksheet, now: Worksheet): boolean => now.questions === committed.questions;
