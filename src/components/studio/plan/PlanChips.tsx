'use client';

import { useMessages } from '@/i18n/language';
import { PLAN_MESSAGES } from './plan.messages';
import { OPTION_COUNT, setPick, tap, type ChipPart, type Pick } from './pick';
import type { Target } from './types';

/**
 * The target chips under the box (k-0964 B, PROPOSAL.md mock 1): what the message touches on the
 * one MC question in view. Lit = what Send would change; a tap changes it, and Send then runs what
 * is lit with no read. Chrome only: never printed (`data-print-hide`).
 */
export function PlanChips({ target, pick, tapped }: { target: Target; pick: Pick | undefined; tapped: boolean }) {
  const m = useMessages(PLAN_MESSAGES);
  const change = pick?.mode === 'change';
  const lit = (part: ChipPart) => change && pick.parts.includes(part);
  const press = (chip: Parameters<typeof tap>[1]) => setPick(target, tap(pick, chip));
  const chip = (on: boolean, narrow = false) =>
    `inline-flex h-6 cursor-pointer items-center rounded-full border ${narrow ? 'px-1.5' : 'px-2'} text-[11.5px] leading-none transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:h-8 ${
      on ? 'border-accent bg-accent-soft font-medium text-accent-ink' : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink'
    }`;
  const parts: Array<[ChipPart, string]> = [
    ['stem', m.chipStem],
    ['options', m.chipOptions],
    ['answer', m.chipKey],
    ['explanation', m.chipExplanation],
  ];
  return (
    <div role="group" aria-label={m.chipsLabel} title={tapped ? m.chipsTapped : undefined} className="order-first flex basis-full flex-wrap items-center gap-1" data-print-hide data-plan-chips={tapped ? 'tapped' : 'read'}>
      {parts.map(([part, label]) =>
        part === 'options' ? (
          <span key={part} className="inline-flex items-center gap-0.5">
            <button type="button" aria-pressed={lit(part)} onClick={() => press(part)} className={chip(lit(part))} data-plan-chip={part}>
              {label}
            </button>
            {Array.from({ length: OPTION_COUNT }, (_, i) => {
              const letter = String.fromCharCode(65 + i);
              const on = lit('options') && pick!.options.includes(i);
              return (
                <button key={letter} type="button" aria-pressed={on} aria-label={m.chipOptionTitle(letter)} title={m.chipOptionTitle(letter)} onClick={() => press({ option: i })} className={chip(on, true)} data-plan-chip-option={letter}>
                  {letter}
                </button>
              );
            })}
          </span>
        ) : (
          <button key={part} type="button" aria-pressed={lit(part)} onClick={() => press(part)} className={chip(lit(part))} data-plan-chip={part}>
            {label}
          </button>
        ),
      )}
      <button type="button" aria-pressed={change && pick.parts.length === 0} onClick={() => press('whole')} className={chip(change && pick.parts.length === 0)} data-plan-chip="whole">
        {m.chipWhole}
      </button>
      <span aria-hidden className="mx-0.5 h-4 w-px bg-line" />
      <button type="button" aria-pressed={pick?.mode === 'new'} onClick={() => press('new')} className={chip(pick?.mode === 'new')} data-plan-chip="new">
        {m.chipNew}
      </button>
      <button type="button" aria-pressed={pick?.mode === 'ask'} onClick={() => press('ask')} className={chip(pick?.mode === 'ask')} data-plan-chip="ask">
        {m.chipAsk}
      </button>
    </div>
  );
}
