'use client';

import { useDeferredValue, useEffect, useState, type ReactNode } from 'react';
import { formatCredits } from '@/components/settings/sections/aiSection/MentorAccountCard';
import { useMessages, useUiLanguage } from '@/i18n/language';
import type { LanguageMode } from '@/model/types';
import { useAiStatus } from '@/settings/aiSettings';
import { useWorksheetStore } from '@/store/worksheetStore';
import { STUDIO_CHAT_MESSAGES } from '../chat/chat.messages';
import { useCreditsAbout } from '../chat/ComposerFrame';
import { readContext, sendAs, usePlanFlow, waitingPlan, type Attached } from '../panel/planFlow';
import { usePaperChat } from '../panel/paperChat';
import { planJob } from './cost';
import { emptyNow, type StudioScope } from './PlanCard';
import { PLAN_MESSAGES } from './plan.messages';
import { PlanChips } from './PlanChips';
import { chipsOf, clearPick, pickedPlan, usePick } from './pick';
import { runnable as paperRunnable } from './run';
import type { Plan, ReadContext, RulesRead } from './types';
import { draftNamed, notYetWords, planWords } from './words';

/**
 * The plan line on the credits row (k-0876 step 3, DESIGN.md § 4, mock 3), read on this computer
 * as the teacher types: "Nothing is spent until you send." for an empty box; the plan and its
 * cost when the rules are sure ("→ Make Q2 harder · about 7", with "Not right?" listing the
 * other readings before anything is sent); "I'll read this first · under 1" when they are not;
 * "Go spends about 84." while a plan card waits. Undefined when no reader is set (the old path).
 */
export function usePlanLine(text: string, attached: Attached, language: LanguageMode, onSent: () => void): ReactNode | undefined {
  const hookup = usePlanFlow((s) => s.hookup);
  const reading = usePlanFlow((s) => s.reading);
  const chats = usePaperChat((s) => s.chats);
  const activeId = usePaperChat((s) => s.activeId);
  // The page (its questions, the cursor, the selection) is read from the store: subscribe so a change reads again.
  useWorksheetStore((s) => s.worksheet);
  useWorksheetStore((s) => s.insertAnchorId);
  useWorksheetStore((s) => s.selectedQuestionId);
  const words = useDeferredValue(text.trim());
  const chat = chats.find((c) => c.id === activeId);
  // Read on every render (the rules are free and instant): the words, the chips and the page as they are now.
  const ctx = hookup && chat && words ? readContext(words, attached, chat) : undefined;
  const read = hookup && ctx ? { rules: hookup.reader.rules(ctx), ctx } : undefined;
  if (!hookup || !chat) return undefined;
  const waiting = waitingPlan(chat);
  return (
    <PlanLine
      read={read}
      waiting={waiting?.plan.plan}
      asking={waiting !== undefined && !waiting.plan.plan && waiting.plan.state === 'waiting'}
      reading={reading !== undefined}
      empty={!text.trim()}
      language={language}
      sendAs={(plan, others) => (read ? sendAs(read.ctx.text, attached, plan, others) : false)}
      onSent={onSent}
    />
  );
}

/**
 * The line itself, for either chat: the ✦ Write tab's (`usePlanLine`) or the full-screen studio's
 * (k-0905, `studio`: its drafts named "draft 2", its own runnable plans and answer prices).
 * `sendAs`: "Not right?" → another reading sent now; true when it went.
 */
export function PlanLine({
  read,
  waiting,
  asking,
  reading,
  empty,
  language,
  sendAs,
  onSent,
  studio,
}: {
  read: { rules: RulesRead; ctx: ReadContext } | undefined;
  waiting: Plan | undefined;
  asking: boolean;
  reading: boolean;
  empty: boolean;
  language: LanguageMode;
  sendAs: (plan: Plan, others: Plan[]) => boolean;
  onSent: () => void;
  studio?: StudioScope;
}) {
  const words = useMessages(PLAN_MESSAGES);
  const m = studio ? draftNamed(words) : words;
  const runnable = studio?.runnable ?? paperRunnable;
  const chat = studio?.chat;
  const c = useMessages(STUDIO_CHAT_MESSAGES);
  const lang = useUiLanguage();
  const status = useAiStatus();
  const [open, setOpen] = useState(false);
  // The chips' tap (k-0964 B): kept until the box empties or the message goes.
  usePick((s) => s.pick);
  useEffect(() => {
    if (empty) clearPick();
  }, [empty]);
  const chips = read ? chipsOf(read.ctx, read.rules) : undefined;
  const picked = read ? pickedPlan(read.ctx, read.rules) : undefined;
  const chosen = picked?.plan ?? (read?.rules.sure ? read.rules.plan : undefined);
  const sure = chosen && runnable(chosen) ? chosen : undefined;
  const hookup = usePlanFlow((s) => s.hookup);
  // Sure, but not something this build runs: Send shows the card saying why, without a read (step 4).
  const notYet = chosen && !runnable(chosen) ? chosen : undefined;
  // Sure of the question, not of the part (k-0964 D): Send shows the card, nothing is read.
  const confirm = !chosen && read?.rules.confirm ? read.rules.plan : undefined;
  const readJob = read && !sure && !notYet && !confirm && hookup ? hookup.reader.readJob(read.ctx, { jev: status.provider === 'mentor' }) : null;
  const planCredits = useCreditsAbout(sure ? planJob(sure, { language, ...(chat ? { chat } : {}) }) : waiting && empty ? planJob(waiting, { language, ...(chat ? { chat } : {}) }) : null);
  const readCredits = useCreditsAbout(readJob);
  const others = (picked ? picked.others : (read?.rules.others ?? [])).filter(runnable);
  const cls = 'min-w-0 text-[11.5px] leading-snug text-ink-muted';

  if (empty || !read) {
    if (reading) return null;
    if (waiting && planCredits !== null)
      return (
        <span className={cls} data-plan-line="waiting">
          {m.lineGo(formatCredits(planCredits, lang))}
        </span>
      );
    if (waiting || asking)
      return (
        <span className={cls} data-plan-line="waiting">
          {m.lineWaiting}
        </span>
      );
    return (
      <span className={cls} data-plan-line="empty">
        {m.lineEmpty}
      </span>
    );
  }
  // The chips sit on a row of their own above the line (`order-first basis-full` in the status row).
  const chipRow = chips ? <PlanChips target={chips.target} pick={chips.pick} tapped={chips.tapped} /> : null;
  if (notYet)
    return (
      <>
        {chipRow}
        <span className={cls} data-plan-line="notyet">
          <span className="font-medium text-ink">{m.lineSure(planWords(notYet, m, emptyNow))}</span> · {notYetWords(notYet, m)}
        </span>
      </>
    );
  if (confirm)
    return (
      <>
        {chipRow}
        <span className={cls} data-plan-line="confirm">
          {m.lineConfirm(planWords(confirm, m, emptyNow))}
        </span>
      </>
    );
  // An "MC" that may be marginal cost (k-1137): Send asks which, and reads nothing.
  if (!sure && read.rules.askKind)
    return (
      <>
        {chipRow}
        <span className={cls} data-plan-line="kind">
          {m.lineAskKind}
        </span>
      </>
    );
  if (!sure)
    return (
      <>
        {chipRow}
        <span className={cls} data-plan-line="read">
          {/* A cost shows on Mentor credits only, where the quick read (Jev) is priced; when it is unsure the main read follows (about 5, k-0880's live run). */}
          {readCredits === null ? m.lineRead : m.lineReadJev(formatCredits(Math.max(1, Math.ceil(readCredits)), lang))}
        </span>
      </>
    );
  return (
    <>
      {chipRow}
      <span className="relative inline-flex min-w-0 flex-wrap items-center gap-x-1.5 text-[11.5px] leading-snug" data-plan-line="sure">
        <span className="min-w-0 font-medium text-ink" data-plan-line-sentence>
          {m.lineSure(planWords(sure, m, emptyNow))}
        </span>
        {planCredits !== null && <span className="text-ink-muted">· {c.suggestionCost(formatCredits(planCredits, lang))}</span>}
        {others.length > 0 && (
          <button type="button" aria-expanded={open} title={m.lineNotRightTitle} onClick={() => setOpen((v) => !v)} className="cursor-pointer rounded px-1 text-accent-ink underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" data-plan-not-right>
            {m.lineNotRight}
          </button>
        )}
        {open && others.length > 0 && (
          <span role="menu" aria-label={m.notThatTitle} className="absolute bottom-full right-0 z-20 mb-1 flex w-[min(320px,80vw)] flex-col rounded-lg border border-line bg-surface p-1 shadow-lg" data-plan-line-others>
            {others.map((other, i) => (
              <button
                key={i}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  if (sendAs(other, [sure, ...others.filter((o) => o !== other)])) onSent();
                }}
                className="w-full cursor-pointer rounded-md px-2 py-1.5 text-left text-[12.5px] text-ink hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                data-plan-line-choice={i}
              >
                {planWords(other, m, emptyNow)}
              </button>
            ))}
          </span>
        )}
      </span>
    </>
  );
}
