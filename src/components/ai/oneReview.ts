import { useAiRun } from '@/assist/runStore';
import { useQuestionChat } from '@/components/questionChat/chatStore';
import { useRewrite } from '@/components/rewrite/rewriteStore';
import { useWritePanel } from '@/components/studio/panel/writePanelState';

/**
 * One AI review at a time (k-0809, u-z9sw). The ✦ menu's rows go through `useAiRun.startVerb`,
 * so a second AI tool opened there replaces the bar's review; ⌘K and a pane's own links open
 * Draft / Modify this question, Rewrite question and (since k-0827 step 5) Draft an LQ and Write
 * with AI on new questions (the ✦ Write tab's `openRequest`) straight from their stores, which
 * left the bar's review (and its page marks) under the new tool: two pending layers on one
 * question. This watches those stores, read only, and ends the bar's review when one opens.
 * Ending it writes nothing: what was accepted stays, what was not is let go (as Discard).
 * Mounted by `AiBar`; returns the unsubscribe.
 */
export function watchOtherAiTools(): () => void {
  const end = () => {
    if (useAiRun.getState().phase.kind === 'review') useAiRun.getState().dismiss();
  };
  const offs = [
    // `open` starts a fresh session (a new, empty turn list); settings and typing keep the list.
    useQuestionChat.subscribe((s, prev) => {
      const now = s.session;
      const was = prev.session;
      if (!now || now === was) return;
      if (!was || now.questionId !== was.questionId || now.worksheetId !== was.worksheetId || (now.turns !== was.turns && now.turns.length === 0)) end();
    }),
    useRewrite.subscribe((s, prev) => {
      if (s.state !== prev.state && s.state.phase === 'ask' && prev.state.phase === 'idle') end();
    }),
    useWritePanel.subscribe((s, prev) => {
      if (s.openRequest !== prev.openRequest) end();
    }),
  ];
  return () => offs.forEach((off) => off());
}
