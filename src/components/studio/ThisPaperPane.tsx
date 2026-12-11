'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMessages } from '@/i18n/language';
import type { LanguageMode, Worksheet } from '@/model/types';
import { LongSheet } from './LongSheet';
import { mineLongReference, paperEntries, type PaperEntry, type RefKind } from './longReference';
import type { MineChoice, MineLongReference } from './MyQuestionsPane';
import { mineReference, type MineReference } from './myQuestions';
import { REFERENCE_PICKER_MESSAGES } from './picker.messages';
import { ReferenceSheet } from './ReferenceSheet';

/**
 * The reference picker's "This paper" side (k-0827, u-nv71): the open paper's own questions of
 * the chosen kind, numbered as they print, to write like ("one more like Q4"). A question being
 * changed in the chat is listed but can't be picked. Read-only, like My questions.
 */
export function ThisPaperPane({
  worksheet,
  exclude,
  kind,
  language,
  onChoice,
  onPick,
  onPickLong,
}: {
  worksheet: Worksheet;
  exclude?: ReadonlySet<string>;
  kind: RefKind;
  language: LanguageMode;
  onChoice: (choice: MineChoice | undefined) => void;
  onPick: (ref: MineReference) => void;
  onPickLong?: (ref: MineLongReference) => void;
}) {
  const m = useMessages(REFERENCE_PICKER_MESSAGES);
  const entries = useMemo(() => paperEntries(worksheet, kind, exclude), [worksheet, kind, exclude]);
  const [selected, setSelected] = useState<string | undefined>();
  const entry = entries.find((e) => e.questionId === selected && !e.excluded);

  const resolve = useMemo(
    () =>
      (e: PaperEntry): (() => void) | undefined => {
        if (kind === 'lq') {
          const ref = mineLongReference(worksheet, e.questionId, e.label);
          return ref && onPickLong ? () => onPickLong(ref) : undefined;
        }
        const ref = mineReference(worksheet, e.questionId, e.label, e.number);
        return ref ? () => onPick(ref) : undefined;
      },
    [kind, worksheet, onPick, onPickLong],
  );
  const preview = useMemo(() => {
    if (!entry) return undefined;
    if (kind === 'lq') {
      const ref = mineLongReference(worksheet, entry.questionId, entry.label);
      return ref ? <LongSheet example={ref.example} item={ref.item} doc={worksheet} language={language} /> : undefined;
    }
    const ref = mineReference(worksheet, entry.questionId, entry.label, entry.number);
    return ref ? <ReferenceSheet reference={ref.source} item={ref.item} doc={worksheet} language={language} /> : undefined;
  }, [entry, kind, worksheet, language]);

  useEffect(() => {
    const use = entry ? resolve(entry) : undefined;
    onChoice(entry && use ? { label: entry.label, use } : undefined);
  }, [entry, resolve, onChoice]);

  const excerpt = (e: PaperEntry) => (language === 'zh' ? e.excerpt.zh || e.excerpt.en : e.excerpt.en || e.excerpt.zh);

  return (
    <div className="flex min-h-0 flex-1 max-sm:flex-col" data-this-paper>
      <div className="scroll-slim flex w-[min(420px,40%)] min-h-0 shrink-0 flex-col overflow-y-auto border-r border-line p-3 max-sm:w-full max-sm:flex-1 max-sm:basis-0 max-sm:border-r-0" data-paper-list>
        <p className="mb-1 px-1 text-[12px] tabular-nums text-ink-subtle" role="status">
          {kind === 'lq' ? m.paperShownLong(entries.length) : m.paperShown(entries.length)}
        </p>
        {entries.length === 0 && <p className="px-1 text-[13px] leading-relaxed text-ink-muted">{kind === 'lq' ? m.paperNoneLong : m.paperNone}</p>}
        <ul className="flex flex-col gap-1.5">
          {entries.map((e) => {
            const on = selected === e.questionId;
            return (
              <li key={e.questionId}>
                <button
                  type="button"
                  aria-pressed={on}
                  aria-label={m.cardLabel(e.label)}
                  disabled={e.excluded}
                  data-paper-card={e.questionId}
                  onClick={() => setSelected(e.questionId)}
                  onDoubleClick={() => resolve(e)?.()}
                  className={`flex w-full min-w-0 cursor-pointer flex-col gap-1 rounded-lg border bg-surface px-3 py-2 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-55 pointer-coarse:min-h-11 ${
                    on ? 'border-accent ring-2 ring-accent/25' : 'border-line hover:border-line-strong'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-ink">{e.number ? m.questionNumber(e.number) : e.label}</span>
                    {kind === 'lq' && <span className="shrink-0 text-[11px] tabular-nums text-ink-subtle">{m.marksTotal(e.marks)}</span>}
                    {e.hasFigure && (
                      <span title={m.diagramTitle} className="shrink-0 rounded-full border border-line bg-surface-sunken px-2 py-0.5 text-[10.5px] text-ink-muted">
                        {m.diagram}
                      </span>
                    )}
                  </span>
                  <span className="line-clamp-2 text-[12.5px] leading-snug text-ink-muted">{excerpt(e) || m.noWords}</span>
                  {e.excluded && <span className="text-[11px] text-ink-subtle" data-paper-excluded>{m.beingChanged}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <div className={`scroll-slim min-h-0 min-w-0 flex-1 overflow-y-auto bg-desk p-4 max-sm:basis-0 max-sm:border-t max-sm:border-line max-sm:p-3 ${entry ? '' : 'max-sm:hidden'}`} data-paper-preview>
        {preview ?? <p className="text-[13px] text-ink-muted">{m.previewNone}</p>}
      </div>
    </div>
  );
}
