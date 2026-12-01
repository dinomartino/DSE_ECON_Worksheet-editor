'use client';

import { useMemo } from 'react';
import { leavesForBlock, planForLeaf } from '@/diagramAnswer/target';
import { useMessages } from '@/i18n/language';
import { useStudioTrial } from '@/questionStudio/trial';
import { useWorksheetStore } from '@/store/worksheetStore';
import { leafOfTarget, useDrawAnswer } from './drawAnswerStore';
import { DRAW_ANSWER_MESSAGES } from './messages';

/**
 * The two doors to ✦ Draw the answer (k-0654, pick 1a). Both are drawn only where the
 * Question studio is shown (`useStudioTrial`: on in develop builds, off in release builds,
 * u-myrs), never in a read-only paper, and only where they can do something.
 */

/** The diagram editor's Draw panel, beside Draw answer: draws on the open diagram. */
export function DrawFromAnswerButton({ blockId, className }: { blockId: string; className: string }) {
  const on = useStudioTrial();
  const m = useMessages(DRAW_ANSWER_MESSAGES);
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const readOnly = useWorksheetStore((s) => s.readOnly);
  const found = useMemo(() => (on ? leavesForBlock(worksheet, blockId) : null), [on, worksheet, blockId]);
  // Not in the paper (a studio draft, the graphs editor) or inside an answer: no door.
  if (!on || readOnly || !found || ('refuse' in found && found.refuse !== 'noAnswer')) return null;
  const silent = 'refuse' in found;
  return (
    <button
      type="button"
      data-print-hide
      disabled={silent}
      title={silent ? m.noAnswer : m.drawFromAnswerTitle}
      onClick={() => useDrawAnswer.getState().startFromBlock(blockId)}
      className={className}
    >
      <span className="text-xs font-medium">{m.drawFromAnswer}</span>
    </button>
  );
}

type Target = { kind: string; questionId: string; partId?: string; subPartId?: string };

/** The right panel, on a part's answer: draws on the part's (or the question's) diagram. */
export function DrawOnDiagramButton({ target }: { target: { kind: string } | Target }) {
  if (!('questionId' in target)) return null;
  return <DrawOnDiagram kind={target.kind} questionId={target.questionId} partId={target.partId} subPartId={target.subPartId} />;
}

function DrawOnDiagram({ kind, questionId, partId, subPartId }: Target) {
  const on = useStudioTrial();
  const m = useMessages(DRAW_ANSWER_MESSAGES);
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const readOnly = useWorksheetStore((s) => s.readOnly);
  const ref = useMemo(() => leafOfTarget({ kind, questionId, partId, subPartId }), [kind, questionId, partId, subPartId]);
  const plan = useMemo(() => (on && ref ? planForLeaf(worksheet, ref, 'en') : null), [on, worksheet, ref]);
  if (!on || readOnly || !ref || !plan) return null;
  // Nothing to draw on, or nothing to draw from: no door. A part with its own answer
  // diagram keeps it, so the click can say why nothing is drawn (pick 3a).
  if (plan.kind === 'refuse' && plan.reason !== 'hasAnswerDiagram') return null;
  return (
    <button
      type="button"
      data-print-hide
      title={m.drawFromAnswerTitle}
      onClick={() => useDrawAnswer.getState().startFromLeaf(ref)}
      className="inline-flex h-7 items-center gap-1 self-start rounded-md border border-line bg-surface px-2 text-xs font-medium text-accent-ink hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      {m.drawOnDiagram}
    </button>
  );
}
