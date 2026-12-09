import { useAiRun } from '@/assist/runStore';
import { useQuestionChat } from '@/components/questionChat/chatStore';
import { useLqDraft } from '@/components/lqDraft/lqDraftStore';
import { useRewrite } from '@/components/rewrite/rewriteStore';

/**
 * One AI review at a time (k-0809, u-z9sw). The ✦ menu's rows go through `useAiRun.startVerb`,
 * so a second AI tool opened there replaces the bar's review; ⌘K and a pane's own links open
 * Draft / Modify this question, Rewrite question and Draft an LQ straight from their stores, which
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
    useLqDraft.subscribe((s, prev) => {
      if (s.state !== prev.state && s.state.phase === 'ask' && prev.state.phase === 'idle') end();
    }),
  ];
  return () => offs.forEach((off) => off());
}
