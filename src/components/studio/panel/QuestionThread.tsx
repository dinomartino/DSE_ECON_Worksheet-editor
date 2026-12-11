'use client';

import { SparkleIcon } from '@/components/ui/icons';
import { useMessages } from '@/i18n/language';
import { chatQuestionNow, type AiTurn, type ChatSession } from '@/components/questionChat/chatStore';
import { Turn } from '@/components/questionChat/ChatTurns';
import { QUESTION_CHAT_MESSAGES } from '@/components/questionChat/messages';
import { useWorksheetStore } from '@/store/worksheetStore';

/**
 * One question's part of the ✦ Write chat's timeline (k-0827 step 3: Draft this question u-cq0j
 * and Modify this question k-0808, once a pane of their own): a divider naming the question and
 * what was done to it, what the AI will and will not change (while it is the target), then its
 * turns with their proposal cards. A closed one (`current` false) stays on screen without any
 * button: nothing in it can be accepted or run again.
 */
export function QuestionThread({ session, current }: { session: ChatSession; current: boolean }) {
  const m = useMessages(QUESTION_CHAT_MESSAGES);
  // Re-read on every edit: the label follows the question's number.
  useWorksheetStore((s) => s.worksheet);
  const live = chatQuestionNow(session.questionId);
  // A question deleted since: the label it had when the AI read it.
  const read = session.turns.find((t): t is AiTurn => t.who === 'ai' && t.question !== undefined);
  const where = live?.where ?? read?.question?.where ?? '';
  const drafting = session.opened === 'draft';
  return (
    <section
      className="flex flex-col gap-3"
      aria-label={drafting ? m.targetDraft(where) : m.targetModify(where)}
      data-print-hide
      data-question-segment={session.questionId}
      data-question-chat={current ? session.questionId : undefined}
      data-question-draft={current && drafting ? session.questionId : undefined}
    >
      <div className="flex items-center gap-2 text-[11.5px] font-medium text-ink-subtle" data-question-divider>
        <span aria-hidden className="h-px flex-1 bg-line" />
        <span className="min-w-0 truncate">
          ✦ {drafting ? m.targetDraft(where) : m.targetModify(where)}
          {live && ` · ${live.mc ? m.kindMc : m.kindLq}`}
        </span>
        <span aria-hidden className="h-px flex-1 bg-line" />
      </div>
      {current && (
        <div className="flex items-start gap-2 rounded-lg bg-surface-sunken px-3 py-2.5 text-[12.5px] leading-snug text-ink-muted" data-chat-intro>
          <SparkleIcon size={13} className="mt-0.5 shrink-0 text-accent" />
          {drafting ? (
            <span>
              {m.introDraft}
              {(live?.printedChars ?? 0) > 0 && <span className="mt-1 block">{m.introDraftReplaces}</span>}
            </span>
          ) : (
            <span>
              {m.introModify}
              <span className="mt-1 block">{m.introModifyKeeps}</span>
            </span>
          )}
        </div>
      )}
      {session.turns.map((turn) => (
        <Turn key={turn.id} turn={turn} m={m} past={!current} />
      ))}
    </section>
  );
}
