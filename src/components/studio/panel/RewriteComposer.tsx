'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AiStatusChip } from '@/components/ai/AiStatusChip';
import { CreditEstimate } from '@/components/ai/CreditEstimate';
import { CloseIcon } from '@/components/ui/icons';
import { isImeKeydown } from '@/components/ui/ime';
import { useMessages } from '@/i18n/language';
import { useWorksheetStore } from '@/store/worksheetStore';
import { REWRITE_MESSAGES } from '@/components/rewrite/messages';
import { jobFor, questionsFor, useRewrite } from '@/components/rewrite/rewriteStore';
import { boxCap } from '../chat/Composer';
import { QuickVerbButtons } from './QuickVerbButtons';

/** What the box holds at most (a focus is a line or two; the engine's prompt takes it whole). */
const MAX_CHARS = 1200;

const chipBase = 'inline-flex min-w-0 max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] pointer-coarse:min-h-11';

/**
 * The ✦ Write chat's composer while several questions are the target (k-0827 step 4; ✦ Rewrite
 * selected questions' dialog before): the same layout as for new questions and for one question.
 * The first chips are the questions (one ✕ gives the chat back to ＋ New questions); Reword and
 * Improve wording (the Check, on these questions: k-0827 step 5) sit above the box, sent at once; what is typed is Change the focus (what they should test
 * instead, a few words at least). Send runs it on every one of them; a new request after a
 * review runs again, the last run kept above. While it runs, Send is Stop.
 */
export function RewriteComposer({ ids }: { ids: string[] }) {
  const m = useMessages(REWRITE_MESSAGES);
  const focus = useRewrite((s) => s.focus);
  const phase = useRewrite((s) => s.state.phase);
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const store = useRewrite.getState();
  const questions = useMemo(() => questionsFor(worksheet, ids), [worksheet, ids]);
  const running = phase === 'running';
  const short = focus.trim().length < 3;
  const canSend = !running && questions.length > 0 && !short;
  const send = () => {
    if (!canSend) return;
    store.setMode('focus');
    store.run();
  };

  const box = useRef<HTMLTextAreaElement>(null);
  // Every door opens with the caret in the box.
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
  }, [ids]);
  const [cap, setCap] = useState(256);
  useEffect(() => {
    const view = window.visualViewport;
    const read = () => setCap(boxCap());
    read();
    view?.addEventListener('resize', read);
    window.addEventListener('resize', read);
    return () => {
      view?.removeEventListener('resize', read);
      window.removeEventListener('resize', read);
    };
  }, []);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    const full = el.scrollHeight;
    el.style.height = `${Math.min(full, cap)}px`;
    el.style.overflowY = full > cap ? 'auto' : 'hidden';
  }, [focus, cap]);

  const pill =
    'inline-flex shrink-0 cursor-pointer items-center whitespace-nowrap rounded-full border border-line bg-surface px-2.5 py-0.5 text-[12px] text-ink-muted hover:border-accent/50 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:min-h-11 pointer-coarse:px-3';

  return (
    <div className="relative shrink-0 border-t border-line bg-surface px-3 pb-3 pt-2.5" data-chat-composer data-rewrite-composer={ids.join(',')}>
      <div role="group" aria-label={m.modeLabel} className="scroll-slim -mx-3 mb-2 flex gap-1.5 overflow-x-auto px-3 sm:flex-wrap sm:overflow-visible" data-quick-actions>
        <button type="button" className={pill} disabled={running || questions.length === 0} onClick={() => store.reword()} title={m.rewordHelp} data-quick="reword">
          ✦ {m.reword}
        </button>
        <QuickVerbButtons ids={ids} verbs={['check.wording']} pill={pill} disabled={running} />
      </div>
      <div className="mb-1.5 flex min-w-0 flex-wrap items-center gap-1.5" data-chat-target data-rewrite-target={ids.join(',')}>
        <span className="text-[11.5px] font-medium text-accent-ink">✦ {m.target}</span>
        {questions.map((q) => (
          <span key={q.questionId} className={`${chipBase} border border-accent/40 bg-accent-soft font-medium text-accent-ink`} data-rewrite-chip={q.questionId}>
            <span className="truncate">{q.where}</span>
          </span>
        ))}
        <button
          type="button"
          onClick={() => store.close()}
          aria-label={m.targetClose}
          title={m.targetClose}
          className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded px-1 text-accent-ink/70 hover:text-accent-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          data-rewrite-close
        >
          <CloseIcon size={11} className="mx-auto" />
        </button>
      </div>
      <div className="rounded-xl border border-line-strong bg-surface px-2.5 pb-1.5 pt-2 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/25">
        <textarea
          ref={box}
          value={focus}
          rows={2}
          maxLength={MAX_CHARS}
          aria-label={m.focusLabel}
          placeholder={m.placeholder}
          onChange={(event) => store.setFocus(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !isImeKeydown(event.nativeEvent)) {
              event.preventDefault();
              send();
            }
          }}
          // 16 px on a phone: iOS zooms the page into any smaller field it focuses.
          className="block min-h-[40px] w-full resize-none overflow-y-hidden overscroll-contain bg-transparent text-[16px] leading-relaxed text-ink outline-none placeholder:text-ink-subtle sm:text-[13px]"
          data-chat-input
        />
        {short && focus.trim().length > 0 && (
          <p className="mt-1 text-[12px] leading-snug text-warn-ink" role="status" data-rewrite-short>
            {m.focusShort}
          </p>
        )}
        <div className="mt-1 flex items-center gap-1">
          <span className="min-w-0 flex-1 truncate text-[12px] text-ink-subtle">{m.focus}</span>
          {running ? (
            <button type="button" onClick={store.stop} aria-label={m.stop} title={m.stop} className="h-8 w-8 shrink-0 cursor-pointer rounded-lg bg-danger text-[13px] text-white hover:opacity-90 pointer-coarse:h-11 pointer-coarse:w-11" data-chat-stop>
              ■
            </button>
          ) : (
            <button
              type="button"
              onClick={send}
              disabled={!canSend}
              aria-label={m.focus}
              title={m.focus}
              className="h-8 w-8 shrink-0 cursor-pointer rounded-lg bg-cta text-[15px] text-on-cta hover:bg-cta-hover disabled:cursor-not-allowed disabled:opacity-40 pointer-coarse:h-11 pointer-coarse:w-11"
              data-chat-send
            >
              ↑
            </button>
          )}
        </div>
      </div>
      {!running && (
        <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1" data-chat-ai-status>
          <AiStatusChip />
          <CreditEstimate job={jobFor(questions)} showLeft={false} className="!inline" />
        </div>
      )}
    </div>
  );
}
