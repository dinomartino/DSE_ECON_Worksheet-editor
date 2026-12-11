'use client';

import { PastPaperSheet } from '@/components/pastpapers/PastPaperSheet';
import { useMessages } from '@/i18n/language';
import type { LqExample } from '@/lqDraft/types';
import { createWorksheet } from '@/model/factories';
import type { LanguageMode, Worksheet } from '@/model/types';
import type { PastPaperItem } from '@/pastpapers/pack';
import { longItemOf } from './longReference';
import { REFERENCE_PICKER_MESSAGES } from './picker.messages';

const FRAME = createWorksheet();

/**
 * A long-question reference as the teacher reads it (k-0827): its name and total, the question
 * drawn as it prints, and its marking scheme (the AI reads the scheme too). The long-question
 * counterpart of `ReferenceSheet`.
 */
export function LongSheet({ example, item, doc, language }: { example: LqExample; item?: PastPaperItem; doc?: Worksheet; language: LanguageMode }) {
  const m = useMessages(REFERENCE_PICKER_MESSAGES);
  return (
    <article className="overflow-hidden rounded-xl border border-line bg-surface shadow-sm" data-reference-sheet={example.id} data-reference-long>
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-ink">{example.label}</span>
        <span className="shrink-0 rounded-md bg-surface-sunken px-2 py-0.5 text-[11.5px] font-medium text-ink">{m.marksTotal(example.marks)}</span>
      </header>
      <div className="bg-white px-2 pt-1">
        <PastPaperSheet item={item ?? longItemOf(example)} doc={doc ?? FRAME} language={language} compact scheme />
      </div>
    </article>
  );
}
