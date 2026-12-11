'use client';

import { useRef } from 'react';
import { AI_MADE_MESSAGES } from '@/components/editor/AiMade.messages';
import { SparkleIcon } from '@/components/ui/icons';
import { useMessages } from '@/i18n/language';
import { TOP_MARK_CLASS, topMarkShown, topMarkStyle, useTopMarkRoom } from './topMark';

/**
 * The label on a question the Question studio wrote and nobody has checked (`Question.aiMade`,
 * decision 5, k-0499): outside its box on the page, just above the box's top-right corner, in the
 * row `QuestionTopMarks` places (k-0847, u-j63x: it sat on the box's top corner and touched the
 * first line); the ✦ AI chip sits outside that corner, to its right. Fit: `topMark.ts`. Screen
 * only: `data-print-hide`, in a row that takes no room (nothing moves, no page re-breaks), drawn
 * only on a page being typed on (never print preview, a measuring copy or a read-only file). A
 * click on it is the box's (it is the box's child), so it selects the question, whose Edit panel
 * holds the Checked button.
 */
export function AiMadeChip() {
  const m = useMessages(AI_MADE_MESSAGES);
  const ref = useRef<HTMLSpanElement>(null);
  const room = useTopMarkRoom(ref);
  return (
    <span
      ref={ref}
      data-print-hide=""
      data-testid="ai-made-chip"
      title={m.chipTitle}
      style={topMarkStyle(room)}
      className={`${TOP_MARK_CLASS} cursor-pointer font-sans bg-accent-soft text-accent-ink ring-1 ring-accent/30${topMarkShown(room) ? '' : ' invisible'}`}
    >
      <SparkleIcon size={8} />
      {m.chip}
    </span>
  );
}
