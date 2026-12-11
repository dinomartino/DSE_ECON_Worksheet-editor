'use client';

import { openAi } from '@/assist/menuStore';
import { AI_MENU_WIDTH } from '@/components/ai/AiMenu';
import { useMessages } from '@/i18n/language';
import { REWRITE_MESSAGES } from './messages';

/**
 * The selected question's own door to the ✦ AI menu (k-0687): "✦ AI" at the top corner of its
 * box on the page, opening the same menu as the toolbar's ✦ AI, scoped to this question, with
 * Write with AI… highlighted (k-0827 step 5: it opens the ✦ Write chat on the question, to Draft
 * an empty one or Modify one with words; Draft / Modify this question were two rows before). Screen only (`data-print-hide`, absolute so nothing moves),
 * drawn only on a page being typed on in a build with AI (the caller checks). Its hit area is
 * larger than it looks, for a finger on the iPad and iPhone.
 *
 * `variant="panel"`: the same door in the question's panel header (Inspector), which keeps its
 * size when the page is zoomed far out (iPad Split View, iPhone: the sheet can draw at 19%).
 */
/** The row the chip highlights in the ✦ AI menu: Write with AI… (`assist/verbs/writeChat.ts`). */
export const CHIP_PRESELECT = 'write.chat';

export function QuestionAiChip({ questionId, shifted, variant = 'page' }: { questionId: string; shifted?: boolean; variant?: 'page' | 'panel' }) {
  const m = useMessages(REWRITE_MESSAGES);
  return (
    <button
      type="button"
      data-print-hide=""
      data-question-ai={questionId}
      title={m.chipTitle}
      aria-label={m.chipTitle}
      aria-haspopup="dialog"
      // The page keeps its selection; the click is the chip's, not the question's.
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        event.stopPropagation();
        const box = event.currentTarget.getBoundingClientRect();
        openAi({
          scope: { kind: 'questions', ids: [questionId] },
          anchor: { x: box.right - AI_MENU_WIDTH, y: box.bottom + 6 },
          preselect: CHIP_PRESELECT,
        });
      }}
      className={`${variant === 'panel' ? 'relative h-8 shrink-0 px-2.5 text-[12px]' : `absolute -top-3 ${shifted ? 'right-24' : 'right-1'} z-20 h-6 px-2 text-[11px]`} inline-flex cursor-pointer select-none items-center rounded-md border border-accent/40 bg-surface-raised font-sans font-semibold leading-none text-accent-ink shadow-sm transition-colors duration-100 before:absolute before:-inset-2.5 before:content-[''] hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent`}
    >
      {m.chip}
    </button>
  );
}
