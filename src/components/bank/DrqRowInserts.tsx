'use client';

import { useState } from 'react';
import { DrqInserts } from '@/components/drq/PartsToTake';
import type { BankRow } from '@/library/types';
import type { DrqPart } from '@/model/drqParts';
import { useOwningDocument } from './page/useOwningDocument';

/**
 * Under a DRQ's row in the 題庫 tab (u-055m): the whole of it, or the parts ticked, into the open
 * paper. The question is read from its document only once a part is ticked, to say which Sources
 * come with it.
 */
export function DrqRowInserts({ row, parts, held, disabled, onInsert }: { row: BankRow; parts: readonly DrqPart[]; held: readonly string[]; disabled: boolean; onInsert: (keys: string[] | undefined) => void }) {
  const [asked, setAsked] = useState(false);
  const { worksheet } = useOwningDocument(asked ? row : undefined);
  return (
    <DrqInserts
      parts={parts}
      question={worksheet?.questions.find((q) => q.id === row.questionId)}
      held={held}
      disabled={disabled}
      onTicked={() => setAsked(true)}
      onInsert={onInsert}
      // Part of its row (k-1148): over the line under the row, in step with its words.
      className="relative -mt-px border-b border-line bg-surface pb-2.5 pl-5 pr-3.5"
    />
  );
}
