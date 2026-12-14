'use client';

import { useState } from 'react';
import type { CreditJob } from '@/ai/credits';
import { formatCredits } from '@/components/settings/sections/aiSection/MentorAccountCard';
import { localizedErrorMessage } from '@/components/ai/errorCopy';
import { chatQuestionNow } from '@/components/questionChat/chatStore';
import { useMessages, useUiLanguage } from '@/i18n/language';
import type { LanguageMode } from '@/model/types';
import { STUDIO_CHAT_MESSAGES } from '../chat/chat.messages';
import type { AiTurn } from '../chat/chatTypes';
import { useCreditsAbout } from '../chat/ComposerFrame';
import { planJob } from './cost';
import { PLAN_MESSAGES } from './plan.messages';
import { runnable } from './run';
import type { Plan, Target } from './types';
import { listWords, planWords, targetWords } from './words';

/** Whether a paper question has no words yet (a change to it drafts it). */
export const emptyNow = (t: Target): boolean => t.kind === 'question' && chatQuestionNow(t.questionId)?.rewrite === null;

/** "about 84" on Mentor credits; nothing on an own key (its cost is the provider's). */
function useCost(job: CreditJob | null): string | undefined {
  const lang = useUiLanguage();
  const credits = useCreditsAbout(job);
  return credits === null ? undefined : formatCredits(credits, lang);
}

export interface PlanCardProps {
  turn: AiTurn;
  /** The paper language the drafts are written in (prices a bilingual draft). */
  language: LanguageMode;
  /** Where new questions go ("after Q4"), for a New plan's details. */
  where: string;
  /** This card's read is going now (a reload leaves an old "reading" card stopped). */
  reading: boolean;
  /** A run or read is going: Go and the choices wait. */
  busy: boolean;
  onGo: () => void;
  onChoose: (index: number) => void;
  /** "Something else…": the card is dropped, the box is the teacher's. */
  onSomethingElse: () => void;
  onStop: () => void;
  onReadAgain: () => void;
}

/**
 * A message the chat read before acting (k-0876 step 3, DESIGN.md § 3, mocks 2 and 5): a plan
 * card (what it will do in one sentence, its details, Go · about N, Not that ▾ with the other
 * readings and their costs) or a question back (one button per reading). After Go it stays as
 * one line saying what was done; a newer message or a failed read leaves it "Not done".
 */
export function PlanCard({ turn, language, where, reading, busy, onGo, onChoose, onSomethingElse, onStop, onReadAgain }: PlanCardProps) {
  const m = useMessages(PLAN_MESSAGES);
  const c = useMessages(STUDIO_CHAT_MESSAGES);
  const [open, setOpen] = useState(false);
  const p = turn.plan;
  const plan = p?.plan;
  const goCost = useCost(plan ? planJob(plan, { language }) : null);
  if (!p) return null;
  const say = (x: Plan) => planWords(x, m, emptyNow);
  const head = (
    <div className="mb-1 flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--color-ai,#6a4fd8)]" aria-hidden>
      ✦ {c.studio}
    </div>
  );

  if (p.state === 'reading' && reading)
    return (
      <div className="self-stretch text-[13px]" data-chat-ai data-plan-card data-plan-state="reading" aria-busy>
        {head}
        <div className="flex items-center gap-2 text-[12.5px] text-ink-muted" role="status">
          <span aria-hidden className="inline-block h-2.5 w-2.5 shrink-0 animate-spin rounded-full border-[1.5px] border-[var(--color-accent)] border-t-transparent" />
          <span className="min-w-0 flex-1">{m.reading}</span>
          <button type="button" onClick={onStop} className="shrink-0 cursor-pointer rounded-md px-2 py-0.5 text-[12px] text-ink-muted hover:bg-surface-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" data-plan-stop>
            {m.stopReading}
          </button>
        </div>
      </div>
    );

  const ran = p.state === 'went' ? p.plan : p.state === 'chosen' && p.chosenAt !== undefined ? p.others[p.chosenAt] : undefined;
  if (ran)
    return (
      <div className="self-stretch text-[12.5px] text-ink-muted" data-chat-ai data-plan-card data-plan-state={p.state}>
        <span aria-hidden className="mr-1.5 font-bold text-ok">✓</span>
        {p.state === 'chosen' ? m.switched(say(ran)) : m.wentWhat(say(ran))}
      </div>
    );

  if (p.state !== 'waiting')
    return (
      <div className="self-stretch text-[12.5px]" data-chat-ai data-plan-card data-plan-state="dropped">
        <p className="text-ink-subtle">{plan ? m.droppedWhat(say(plan)) : m.dropped}</p>
        {turn.error && (
          // The chat's own error line (`ChatTurns`): words, then Try again; never a banner (notices.test.ts).
          <p className="mt-1.5 text-[12.5px] text-danger-ink" data-chat-error data-plan-error>
            {localizedErrorMessage(turn.error)}
            <button type="button" disabled={busy} onClick={onReadAgain} className="ml-2 cursor-pointer text-accent underline underline-offset-2 hover:text-accent-hover disabled:cursor-not-allowed disabled:opacity-50" data-plan-retry>
              {m.tryAgain}
            </button>
          </p>
        )}
      </div>
    );

  // A question back: one button per reading, each with its cost; it cost only the read.
  if (!plan)
    return (
      <div className="self-stretch text-[13px]" data-chat-ai data-plan-card data-plan-state="ask">
        {head}
        <div className="rounded-xl border border-accent/30 bg-accent-soft/40 px-3 py-2.5" data-plan-ask>
          <p className="font-semibold text-ink">{p.others.length === 0 ? m.askNumber : p.about?.length ? m.askAbout(listWords(p.about.map((t) => targetWords(t, m)), m)) : m.askWhat}</p>
          <ul className={p.others.length ? 'mt-2 flex flex-col gap-1' : 'hidden'}>
            {p.others.map((other, i) => (
              <li key={i}>
                <Choice plan={other} label={say(other)} language={language} disabled={busy || !runnable(other)} onPick={() => onChoose(i)} attr={{ 'data-plan-choice': String(i) }} />
              </li>
            ))}
          </ul>
          {p.others.length > 0 && <p className="mt-2 text-[11.5px] text-ink-subtle">{m.askNothing}</p>}
        </div>
      </div>
    );

  const details = detailsOf(plan, where);
  const can = runnable(plan);
  return (
    <div className="self-stretch text-[13px]" data-chat-ai data-plan-card data-plan-state="waiting" data-plan-kind={plan.kind}>
      {head}
      <div className="rounded-xl border border-accent/30 bg-accent-soft/40 px-3 py-2.5">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-accent-ink">{m.cardTitle}</p>
        <p className="mt-0.5 text-[14px] font-semibold leading-snug text-ink" data-plan-sentence>
          {say(plan)}
        </p>
        {details.length > 0 && (
          <p className="mt-1 text-[12px] leading-snug text-ink-muted" data-plan-details>
            {details.join(' · ')}
          </p>
        )}
        {!can && <p className="mt-1 text-[12px] text-warn-ink">{m.notYet}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy || !can}
            onClick={onGo}
            className="cursor-pointer rounded-lg bg-cta px-3 py-1.5 text-[12.5px] font-semibold text-on-cta hover:bg-cta-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-40"
            data-plan-go
          >
            {goCost === undefined ? m.go : m.goCost(goCost)}
          </button>
          <button
            type="button"
            aria-expanded={open}
            title={m.notThatTitle}
            onClick={() => setOpen((v) => !v)}
            className="cursor-pointer rounded-lg border border-line bg-surface px-3 py-1.5 text-[12.5px] text-ink hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            data-plan-not-that
          >
            {m.notThat} <span aria-hidden>{open ? '▴' : '▾'}</span>
          </button>
        </div>
        {open && (
          <ul className="mt-2 flex flex-col gap-1 border-t border-line pt-2" aria-label={m.notThatTitle} data-plan-others>
            {p.others.map((other, i) => (
              <li key={i}>
                <Choice plan={other} label={say(other)} language={language} disabled={busy || !runnable(other)} onPick={() => onChoose(i)} attr={{ 'data-plan-choice': String(i) }} />
              </li>
            ))}
            <li>
              <button type="button" onClick={onSomethingElse} className="w-full cursor-pointer rounded-md px-2 py-1.5 text-left text-[12.5px] text-ink-muted hover:bg-surface-hover hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" data-plan-else>
                {m.somethingElse}
              </button>
            </li>
          </ul>
        )}
      </div>
    </div>
  );
}

/** One reading as a button, with its cost ("~9"). */
function Choice({ plan, label, language, disabled, onPick, attr }: { plan: Plan; label: string; language: LanguageMode; disabled: boolean; onPick: () => void; attr: Record<string, string> }) {
  const c = useMessages(STUDIO_CHAT_MESSAGES);
  const cost = useCost(planJob(plan, { language }));
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onPick}
      className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] text-ink hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
      {...attr}
    >
      <span className="min-w-0 flex-1">{label}</span>
      {cost !== undefined && <span className="shrink-0 text-[11.5px] text-ink-subtle">{c.suggestionCost(cost)}</span>}
    </button>
  );
}

/** A plan's details under its sentence: where New questions go (clicking the page moves it). Step 4 adds notes. */
function detailsOf(plan: Plan, where: string): string[] {
  return plan.kind === 'new' && where ? [where] : [];
}
