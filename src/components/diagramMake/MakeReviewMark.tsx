'use client';

import { useRef } from 'react';
import { SparkleIcon } from '@/components/ui/icons';
import { TOP_MARK_CLASS, TOP_MARK_REACH_LEFT, topMarkShown, topMarkStyle, useTopMarkRoom } from '@/components/preview/topMark';
import { useMessages } from '@/i18n/language';
import { useStudioTrial } from '@/questionStudio/trial';
import { RECREATE_AVAILABLE } from '@/diagramRecreate/available';
import { useWorksheetStore } from '@/store/worksheetStore';
import { MAKE_MESSAGES } from './messages';
import { toReview, useMakeDiagrams } from './makeStore';

/**
 * "✦ 2 diagrams to review" on a question that ✦ Make diagrams left proposals for (k-0764 step 2):
 * outside its box on the page, just above the box's top edge at the right, left of the AI-made
 * label, in the row `QuestionTopMarks` places (k-0847, u-j63x: it sat on the box's top-left
 * corner over the first line and the number), opening that question's cards. Fit and touch
 * target: `components/preview/topMark.ts`. Screen only (`data-print-hide`, in a row that takes no
 * room, so nothing moves and no page re-breaks), drawn by the page only
 * where it is typed on (the caller checks), and gone while the question's dialog is open. It
 * reads the store itself, so the page's question boxes do not re-render as a run goes on.
 */
export function MakeReviewMark({ questionId }: { questionId: string }) {
  const trial = useStudioTrial();
  const worksheetId = useWorksheetStore((s) => s.worksheet.id);
  const count = useMakeDiagrams((s) => (s.worksheetId === worksheetId && !(s.view?.kind === 'question' && s.view.questionId === questionId) ? toReview(s.runs[questionId]) : 0));
  const m = useMessages(MAKE_MESSAGES);
  const ref = useRef<HTMLButtonElement>(null);
  const shown = RECREATE_AVAILABLE && trial && count > 0;
  const room = useTopMarkRoom(ref, shown);
  if (!RECREATE_AVAILABLE || !trial || count === 0) return null;
  return (
    <button
      ref={ref}
      type="button"
      data-print-hide=""
      data-testid="make-review-mark"
      data-question={questionId}
      title={m.markTitle}
      // The page keeps its selection; the click is the mark's, not the question's.
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        event.stopPropagation();
        useMakeDiagrams.getState().openQuestion(questionId);
      }}
      style={topMarkStyle(room)}
      className={`${TOP_MARK_CLASS} ${TOP_MARK_REACH_LEFT} cursor-pointer font-sans border border-accent/40 bg-accent-soft text-accent-ink shadow-sm transition-colors duration-100 hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent${topMarkShown(room) ? '' : ' invisible'}`}
    >
      <SparkleIcon size={8} />
      {m.mark(count)}
    </button>
  );
}
