'use client';

import { SparkleIcon } from '@/components/ui/icons';
import { useMessages } from '@/i18n/language';
import { useStudioTrial } from '@/questionStudio/trial';
import { RECREATE_AVAILABLE } from '@/diagramRecreate/available';
import { useWorksheetStore } from '@/store/worksheetStore';
import { MAKE_MESSAGES } from './messages';
import { toReview, useMakeDiagrams } from './makeStore';

/**
 * "✦ 2 diagrams to review" on a question that ✦ Make diagrams left proposals for (k-0764 step 2):
 * at the top-left corner of its box on the page, opening that question's cards. Screen only
 * (`data-print-hide`, absolute so nothing moves and no page re-breaks), drawn by the page only
 * where it is typed on (the caller checks), and gone while the question's dialog is open. It
 * reads the store itself, so the page's question boxes do not re-render as a run goes on.
 */
export function MakeReviewMark({ questionId }: { questionId: string }) {
  const trial = useStudioTrial();
  const worksheetId = useWorksheetStore((s) => s.worksheet.id);
  const count = useMakeDiagrams((s) => (s.worksheetId === worksheetId && !(s.view?.kind === 'question' && s.view.questionId === questionId) ? toReview(s.runs[questionId]) : 0));
  const m = useMessages(MAKE_MESSAGES);
  if (!RECREATE_AVAILABLE || !trial || count === 0) return null;
  return (
    <button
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
      className="absolute -top-3 left-6 z-20 inline-flex h-6 cursor-pointer select-none items-center gap-1 rounded-md border border-accent/40 bg-accent-soft px-2 font-sans text-[11px] font-semibold leading-none text-accent-ink shadow-sm transition-colors duration-100 before:absolute before:-inset-2.5 before:content-[''] hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      <SparkleIcon size={10} />
      {m.mark(count)}
    </button>
  );
}
