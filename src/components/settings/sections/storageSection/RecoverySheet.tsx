'use client';

import { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui';
import type { PendingCode } from '@/encryptedCloud/manage';
import { printPage } from '@/platform';
import { CARD, INPUT, LINE, NoticeLine, type M } from './cloudParts';
import { typeBackFlow, type Notice } from './cloudFlows';

/**
 * The recovery sheet (k-0858; PLAN § 4 setting up, step 3): the backup code in its seven groups, what
 * it is for, Print first, then Save as PDF and Copy with the warning, and the type-back of two groups
 * with the code hidden. Used by setup, "Print a new backup code" and the key change. `saves`: the
 * code is saved only once typed back (a new code); false when Mentor already holds it (the key
 * change), where the type-back is only a check.
 */

const PRINT_CLASS = 'econ-recovery-print';

/** A minimal print: a sheet laid over the page for the print dialog, then taken away again. Never the Settings dialog. */
export async function printSheet(code: string, m: M): Promise<void> {
  const style = document.createElement('style');
  style.textContent = `@media screen { .${PRINT_CLASS} { display: none; } }
@media print { body > *:not(.${PRINT_CLASS}) { display: none !important; } .${PRINT_CLASS} { display: block !important; padding: 24mm 18mm; color: #000; background: #fff; font-family: system-ui, sans-serif; } }`;
  const sheet = document.createElement('div');
  sheet.className = PRINT_CLASS;
  const title = document.createElement('h1');
  title.textContent = m.sheetPageTitle;
  title.style.cssText = 'font-size: 18pt; margin: 0 0 8mm;';
  const what = document.createElement('p');
  what.textContent = m.sheetWhat;
  what.style.cssText = 'font-size: 12pt; margin: 0 0 8mm;';
  const big = document.createElement('p');
  big.textContent = code;
  big.style.cssText = 'font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 20pt; letter-spacing: 0.08em; margin: 0 0 8mm;';
  const keep = document.createElement('p');
  keep.textContent = m.sheetKeep;
  keep.style.cssText = 'font-size: 11pt;';
  sheet.append(title, what, big, keep);
  document.head.append(style);
  document.body.append(sheet);
  try {
    await printPage();
  } finally {
    sheet.remove();
    style.remove();
  }
}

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

  const print = (hint: boolean) => {
    printSheet(pending.code, m).then(
      () => hint && setNote({ tone: 'ok', text: m.sheetPdfHint }),
      () => setNote({ tone: 'problem', text: m.sheetPrintFailed }),
    );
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
        <Button variant="primary" size="md" className="max-sm:min-h-[44px]" onClick={() => print(false)}>
          {m.sheetPrint}
        </Button>
        <Button size="md" className="max-sm:min-h-[44px]" onClick={() => print(true)}>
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
