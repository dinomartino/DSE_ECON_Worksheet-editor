'use client';

import { useMessages } from '@/i18n/language';
import { topicHeading, topicNamesFor } from '@/model/topics';
import { outsideScope, questionTopicCodes } from '@/model/topicScope';
import type { Question } from '@/model/types';
import { useViewLanguage } from '@/settings/paperLanguage';
import { useWorksheetStore } from '@/store/worksheetStore';
import { TOPIC_SCOPE_MESSAGES } from './messages';

/**
 * Under a question's Topics row (k-0689): a quiet line when it is tagged with a topic outside
 * the paper's scope. Nothing is blocked or changed; a paper on all topics never shows it.
 */
export function OutsideScopeNote({ question }: { question: Question }) {
  const m = useMessages(TOPIC_SCOPE_MESSAGES);
  const scope = useWorksheetStore((s) => s.worksheet.topicScope);
  const names = topicNamesFor(useViewLanguage(), 'wide');
  const outside = outsideScope(scope, questionTopicCodes(question));
  if (outside.length === 0) return null;
  return (
    <p data-outside-scope className="mt-1.5 rounded-md bg-surface-2/70 px-2 py-1 text-[11.5px] leading-snug text-ink-muted">
      {m.outsideNote(outside.map((code) => topicHeading(code, names)).join(', '))}
    </p>
  );
}
