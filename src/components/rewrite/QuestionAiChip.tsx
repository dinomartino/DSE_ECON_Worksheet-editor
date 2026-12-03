'use client';

import { openAi } from '@/assist/menuStore';
import { AI_MENU_WIDTH } from '@/components/ai/AiMenu';
import { useMessages } from '@/i18n/language';
import { REWRITE_MESSAGES } from './messages';

/**
 * The selected question's own door to the ✦ AI menu (k-0687): "✦ AI" at the top corner of its
 * box on the page, opening the same menu as the toolbar's ✦ AI, scoped to this question, with
 * Rewrite question… highlighted. Screen only (`data-print-hide`, absolute so nothing moves),
 * drawn only on a page being typed on in a build with AI (the caller checks). Its hit area is
 * larger than it looks, for a finger on the iPad and iPhone.
 */
export function QuestionAiChip({ questionId, shifted }: { questionId: string; shifted?: boolean }) {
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
          preselect: 'write.rewrite',
        });
      }}
      className={`absolute -top-3 ${shifted ? 'right-24' : 'right-1'} z-20 inline-flex h-6 cursor-pointer select-none items-center rounded-md border border-accent/40 bg-surface-raised px-2 font-sans text-[11px] font-semibold leading-none text-accent-ink shadow-sm transition-colors duration-100 before:absolute before:-inset-2.5 before:content-[''] hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent`}
    >
      {m.chip}
    </button>
  );
}
