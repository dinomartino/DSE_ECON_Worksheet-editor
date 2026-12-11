'use client';

import { MakeReviewMark } from '@/components/diagramMake/MakeReviewMark';
import { AiMadeChip } from './AiMadeChip';
import { TOP_MARK_ROW_CLASS } from './topMark';

/**
 * A question's top labels on the page (k-0847, u-j63x): one row outside its box, just above the
 * top edge at the right, the "✦ n diagrams to review" mark (`review`: the page offers it, the mark
 * itself says whether there is anything to review) then the "AI-made" label at the corner. The ✦ AI
 * chip sits outside the corner, to the right of the row (k-0838). Placement and fit: `topMark.ts`.
 * Screen only (`data-print-hide`), absolute so it takes no room.
 */
export function QuestionTopMarks({ questionId, aiMade, review }: { questionId: string; aiMade: boolean; review: boolean }) {
  return (
    <div data-print-hide="" data-question-top-marks={questionId} className={TOP_MARK_ROW_CLASS}>
      {review && <MakeReviewMark questionId={questionId} />}
      {aiMade && <AiMadeChip />}
    </div>
  );
}
