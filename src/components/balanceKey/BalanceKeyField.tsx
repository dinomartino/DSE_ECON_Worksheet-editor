'use client';

import { useMemo } from 'react';
import { keyTally } from '@/balanceKey/plan';
import { Button } from '@/components/ui';
import { Field } from '@/components/ui/Dialog';
import { useMessages } from '@/i18n/language';
import { useWorksheetStore } from '@/store/worksheetStore';
import { useBalanceKey } from './balanceStore';
import { spreadText } from './BalanceKeyDialog';
import { BALANCE_KEY_MESSAGES } from './messages';

/**
 * Setup → Worksheet → Answer key spread (k-0802): how often each letter is the answer now,
 * and the door to Balance answer key. Beside Option layout for all MC questions and
 * Versions, the paper's other actions on MC options. Absent on a paper with no keyed MC.
 */
export function BalanceKeyField() {
  const m = useMessages(BALANCE_KEY_MESSAGES);
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const readOnly = useWorksheetStore((s) => s.readOnly);
  const tally = useMemo(() => keyTally(worksheet), [worksheet]);
  if (tally.total === 0) return null;
  return (
    <Field label={m.fieldLabel} hint={m.fieldHint}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="font-sans text-[12px] tabular-nums text-ink-muted" aria-live="polite" data-testid="balance-spread">
          {m.now(spreadText(tally.counts))}
        </p>
        <Button size="sm" disabled={readOnly} title={m.openTitle} onClick={() => useBalanceKey.getState().openDialog()} data-testid="balance-open">
          {m.open}
        </Button>
      </div>
    </Field>
  );
}
