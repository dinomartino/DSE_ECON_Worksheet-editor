import { create } from 'zustand';
import { isPaused } from '@/assist/paused';
import { verbById } from '@/assist/registry';
import { useAiRun } from '@/assist/runStore';
import { scopeLabel } from '@/assist/scope';
import type { VerbContext } from '@/assist/types';
import type { CreditJob } from '@/ai/credits';
import { openQuestionChat, useQuestionChat } from '@/components/questionChat/chatStore';
import { useWorksheetStore } from '@/store/worksheetStore';

/**
 * The ✦ Write chat's quick buttons that run a whole ✦ AI tool on the chat's question(s) (k-0827
 * step 5, u-ilht "2a"): **New explanation** (Regenerate explanation, `write.explanation`: one MC
 * with an explanation) and **Improve wording** (`check.wording`: the MC questions among them).
 * They are the same verbs as before, run through `useAiRun.startVerb` with the chat's questions
 * as the scope, so their cards, Accept / Accept all, credits and one-review-at-a-time rules are
 * unchanged: the cards sit by the page's text, as a paper-wide Improve wording's do. A button
 * shows only where its verb would run (not paused, offered and not greyed for that scope).
 *
 * Where the side panel floats over the page (Split View, iPhone) it steps aside as one starts,
 * so the bar and the cards are in sight: `useQuickRun.runs` is the event the editor follows.
 *
 * A door from outside the chat (⌘K, Balance answer key) opens the chat on the question with New
 * explanation `armed`: highlighted, its cost on the composer's cost line, one press to send. As
 * before (k-0801, k-0802), nothing is sent before the cost is on screen.
 */
export type QuickVerbId = 'write.explanation' | 'check.wording';

export interface QuickRunState {
  /** Bumped as a quick button starts its verb. */
  runs: number;
  /** The button a door opened the chat for, until it runs or the chat moves to another target. */
  armed?: { verbId: QuickVerbId; questionId: string };
}

export const useQuickRun = create<QuickRunState>(() => ({ runs: 0 }));

// An armed button is for the chat on its question: closing that chat, another target, or typing a
// message instead (the cost line is the message's again) lets it go.
useQuestionChat.subscribe((s) => {
  const armed = useQuickRun.getState().armed;
  if (armed && (s.session?.questionId !== armed.questionId || s.text.trim() !== '')) useQuickRun.setState({ armed: undefined });
});

function contextFor(ids: readonly string[]): VerbContext {
  const ws = useWorksheetStore.getState();
  const scope = { kind: 'questions' as const, ids: [...ids] };
  return { worksheet: ws.worksheet, mode: ws.mode, scope, scopeLabel: scopeLabel(ws.worksheet, scope) };
}

/** Whether the button for `verbId` shows for these questions: it would run (offered, not greyed). */
export function quickVerbOffered(verbId: QuickVerbId, ids: readonly string[]): boolean {
  const verb = isPaused(verbId) ? undefined : verbById(verbId);
  if (!verb || ids.length === 0 || useWorksheetStore.getState().readOnly) return false;
  const availability = verb.available(contextFor(ids));
  return availability !== null && availability.disabledReason === undefined;
}

/** Why the button for `verbId` is greyed for these questions ("Question 3: Set the answer first"), if it is. */
export function quickVerbWhyNot(verbId: QuickVerbId, ids: readonly string[]): string | undefined {
  const verb = isPaused(verbId) ? undefined : verbById(verbId);
  if (!verb || ids.length === 0) return undefined;
  return verb.available(contextFor(ids))?.disabledReason;
}

/** What one press would send, for the cost line. */
export function quickVerbJob(verbId: QuickVerbId, ids: readonly string[]): CreditJob | null {
  return verbById(verbId)?.estimate?.(contextFor(ids)) ?? null;
}

/** Runs the verb on these questions now (one press: nothing is asked first). */
export function runQuickVerb(verbId: QuickVerbId, ids: readonly string[]): void {
  if (!quickVerbOffered(verbId, ids)) return;
  useQuickRun.setState((s) => ({ runs: s.runs + 1, armed: undefined }));
  void useAiRun.getState().startVerb(verbId, undefined, { kind: 'questions', ids: [...ids] });
}

/**
 * ⌘K's and Balance answer key's Regenerate explanation (k-0801): the chat opens on the question,
 * as every writing door does, with New explanation armed (its cost shown; one press sends).
 */
export function regenerateExplanationIn(questionId: string): void {
  openQuestionChat(questionId, 'modify');
  useQuickRun.setState({ armed: { verbId: 'write.explanation', questionId } });
}
