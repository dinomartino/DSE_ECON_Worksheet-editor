'use client';

import { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui';
import type { PendingCode } from '@/encryptedCloud/manage';
import { chooseSavePath, isDesktop, PDF_FILTERS, printPage, savePdf } from '@/platform';
import { CARD, INPUT, LINE, NoticeLine, type M } from './cloudParts';
import { typeBackFlow, type Notice } from './cloudFlows';
import {
  mountRecoverySheet,
  printRecoverySheet,
  RECOVERY_PDF_PAGE,
  RECOVERY_PRINT_CLASS,
  RECOVERY_PRINT_CSS,
  recoverySheetLines,
  saveRecoverySheetPdf,
  type SheetPdfDeps,
} from './recoveryPrint';

/** The page's side of the sheet's print and PDF (`recoveryPrint.ts` holds the steps). */
function sheetDeps(code: string, m: M): SheetPdfDeps {
  const lines = recoverySheetLines(code, { title: m.sheetPageTitle, what: m.sheetWhat, keep: m.sheetKeep });
  return {
    mount: () => mountRecoverySheet(document, lines, RECOVERY_PRINT_CSS, RECOVERY_PRINT_CLASS),
    settle: async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await document.fonts?.ready;
    },
    print: printPage,
    listen: (type, handler) => {
      window.addEventListener(type, handler, { capture: true });
      return () => window.removeEventListener(type, handler, { capture: true });
    },
    choosePath: () => chooseSavePath(`${m.sheetPdfFile}.pdf`, PDF_FILTERS),
    savePdf: (path) => savePdf(path, RECOVERY_PDF_PAGE),
  };
}

/**
 * The recovery sheet (k-0858; PLAN § 4 setting up, step 3): the backup code in its seven groups, what
 * it is for, Print first, then Save as PDF and Copy with the warning, and the type-back of two groups
 * with the code hidden. Used by setup, "Print a new backup code" and the key change. `saves`: the
 * code is saved only once typed back (a new code); false when Mentor already holds it (the key
 * change), where the type-back is only a check.
 */
export function RecoverySheet({
  pending,
  m,
  saves,
  onSaved,
  onSkip,
  required = false,
}: {
  pending: PendingCode;
  m: M;
  saves: boolean;
  /** Typed back and (for a new code) saved. */
  onSaved(): void;
  /** Leave without a code (not offered while `required`). */
  onSkip?: () => void;
  /** Setup (u-3ray): the code must be made and typed back before setup is done; no way to skip, and why. */
  required?: boolean;
}) {
  const groups = pending.code.split('-');
  const [a, b] = pending.askGroups;
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [note, setNote] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);
  const idA = useId();
  const idB = useId();
  // A note about printing or copying clears itself; the type-back's stays until the next try.
  useEffect(() => {
    if (note?.tone !== 'ok' || checked) return;
    const timer = setTimeout(() => setNote(null), 4000);
    return () => clearTimeout(timer);
  }, [note, checked]);

  const print = () => {
    printRecoverySheet(sheetDeps(pending.code, m)).catch(() => setNote({ tone: 'problem', text: m.sheetPrintFailed }));
  };
  // Desktop: the file is written straight away, no print panel (k-0917). Web: the print panel's Save as PDF.
  const pdf = () => {
    const deps = sheetDeps(pending.code, m);
    const done = isDesktop()
      ? saveRecoverySheetPdf(deps).then((out) => {
          if ('saved' in out) setNote({ tone: 'ok', text: m.sheetPdfSaved(out.saved.split(/[\\/]/).pop() ?? out.saved) });
          else if ('printed' in out) setNote({ tone: 'ok', text: m.sheetPdfHint });
        })
      : printRecoverySheet(deps).then(() => setNote({ tone: 'ok', text: m.sheetPdfHint }));
    done.catch(() => setNote({ tone: 'problem', text: m.sheetPrintFailed }));
  };
  const copy = () => {
    navigator.clipboard.writeText(pending.code).then(
      () => setNote({ tone: 'ok', text: m.sheetCopied }),
      () => setNote({ tone: 'problem', text: m.sheetCopyFailed }),
    );
  };
  const check = async () => {
    setBusy(true);
    const out = await typeBackFlow(pending, m, [first, second], saves);
    setBusy(false);
    if (out.kind === 'saved') {
      setChecked(true);
      setNote({ tone: 'ok', text: saves ? m.sheetSaved : m.sheetChecked });
      onSaved();
    } else setNote(out.notice);
  };

  return (
    <div className={CARD}>
      <h3 className="text-[13px] font-semibold text-ink">{m.sheetTitle}</h3>
      <p className={LINE}>{m.sheetWhat}</p>
      {required && <p className="rounded-lg bg-warn-soft/70 px-2.5 py-2 text-[12px] leading-snug text-warn-ink">{m.sheetRequiredWhy}</p>}
      <ol
        aria-label={m.sheetTitle}
        className="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-lg border border-line bg-surface px-3 py-3 font-mono text-[18px] font-semibold tracking-[0.12em] text-ink sm:grid-cols-4"
      >
        {groups.map((group, index) => (
          <li key={index} className="flex min-w-0 flex-col">
            <span className="font-sans text-[10px] font-normal uppercase tracking-normal text-ink-subtle">{m.sheetGroup(index + 1)}</span>
            {group}
          </li>
        ))}
      </ol>
      <p className={LINE}>{m.sheetKeep}</p>
      <p className="rounded-lg bg-warn-soft/70 px-2.5 py-2 text-[12px] leading-snug text-warn-ink">{m.sheetWarning}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" size="md" className="max-sm:min-h-[44px]" onClick={print}>
          {m.sheetPrint}
        </Button>
        <Button size="md" className="max-sm:min-h-[44px]" onClick={pdf}>
          {m.sheetPdf}
        </Button>
        <Button size="md" className="max-sm:min-h-[44px]" onClick={copy}>
          {m.sheetCopy}
        </Button>
      </div>
      {!checked && (
        <form
          className="space-y-2 border-t border-line pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (first && second && !busy) void check();
          }}
        >
          <p className="text-[12px] font-medium text-ink">{m.sheetTypeBack}</p>
          <div className="flex flex-wrap gap-3">
            {[
              { id: idA, group: a, value: first, set: setFirst },
              { id: idB, group: b, value: second, set: setSecond },
            ].map((field) => (
              <div key={field.id} className="space-y-1">
                <label htmlFor={field.id} className="block text-[12px] text-ink">
                  {m.sheetGroupLabel(field.group + 1)}
                </label>
                <input
                  id={field.id}
                  type="password"
                  value={field.value}
                  autoComplete="off"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={8}
                  onChange={(event) => field.set(event.target.value)}
                  className={`${INPUT} w-28 font-mono`}
                />
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" variant="primary" disabled={!first || !second || busy} className="max-sm:min-h-[44px]">
              {saves ? m.sheetSave : m.sheetCheck}
            </Button>
            {onSkip && !required && (
              <Button variant="subtle" disabled={busy} onClick={onSkip} className="max-sm:min-h-[44px]">
                {m.sheetSkip}
              </Button>
            )}
          </div>
        </form>
      )}
      {note && <NoticeLine notice={note} />}
    </div>
  );
}
