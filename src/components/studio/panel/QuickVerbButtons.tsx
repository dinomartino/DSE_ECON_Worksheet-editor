'use client';

import { useAiRun } from '@/assist/runStore';
import { QUESTION_CHAT_MESSAGES } from '@/components/questionChat/messages';
import { useMessages } from '@/i18n/language';
import { useWorksheetStore } from '@/store/worksheetStore';
import { quickVerbOffered, runQuickVerb, useQuickRun, type QuickVerbId } from './quickVerbs';

/**
 * New explanation · Improve wording in the ✦ Write chat's quick row (k-0827 step 5), for the
 * composer's question(s): each runs its ✦ AI tool at once on them (`quickVerbs.ts`), shown only
 * where that tool would run. Greyed while any ✦ AI run is going. The one a door armed is ringed.
 */
export function QuickVerbButtons({ ids, verbs, pill, disabled }: { ids: readonly string[]; verbs: readonly QuickVerbId[]; pill: string; disabled?: boolean }) {
  const m = useMessages(QUESTION_CHAT_MESSAGES);
  // Subscribed so every edit re-reads what is offered (an explanation written, a question emptied).
  useWorksheetStore((s) => s.worksheet);
  useWorksheetStore((s) => s.readOnly);
  const running = useAiRun((s) => s.phase.kind === 'running');
  const armed = useQuickRun((s) => s.armed);
  const offered = verbs.filter((verb) => quickVerbOffered(verb, ids));
  return (
    <>
      {offered.map((verb) => {
        const ring = armed?.verbId === verb && ids.length === 1 && armed.questionId === ids[0];
        const label = verb === 'write.explanation' ? m.quickExplanation : m.quickWording;
        const help = verb === 'write.explanation' ? m.quickExplanationHelp : m.quickWordingHelp;
        return (
          <button
            key={verb}
            type="button"
            className={`${pill}${ring ? ' border-accent text-ink ring-2 ring-accent/40' : ''}`}
            disabled={disabled || running}
            onClick={() => runQuickVerb(verb, ids)}
            title={help}
            data-quick={verb === 'write.explanation' ? 'explanation' : 'wording'}
            {...(ring ? { 'data-quick-armed': '' } : {})}
          >
            ✦ {label}
          </button>
        );
      })}
    </>
  );
}
