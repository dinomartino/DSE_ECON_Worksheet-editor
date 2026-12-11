'use client';

import { useMemo, useState } from 'react';
import { Field } from '@/components/ui/Dialog';
import { useMessages } from '@/i18n/language';
import { computeNumbering } from '@/model/numbering';
import { parentCode, topicDisplay, topicHeading, topicNamesFor, type TopicNames } from '@/model/topics';
import { scopeTagReport, topicScopeOf, withTopicScope, type ScopeTagReport } from '@/model/topicScope';
import { useViewLanguage } from '@/settings/paperLanguage';
import { useWorksheetStore } from '@/store/worksheetStore';
import { TOPIC_SCOPE_MESSAGES } from './messages';
import { isNothingPicked, TopicScopeField } from './TopicScopeField';

/**
 * Document setup → Paper plan → Topics (k-0689; its own tab since k-0760): the paper's topic scope, and what the
 * questions' own tags say against it (no AI, so it works in every build): how many of the
 * scope's sub-topics are tagged, which are not yet, and which questions are tagged outside.
 * One commit per change, so Undo takes a pick back.
 */
export function TopicScopeSetting() {
  const m = useMessages(TOPIC_SCOPE_MESSAGES);
  const worksheet = useWorksheetStore((s) => s.worksheet);
  const readOnly = useWorksheetStore((s) => s.readOnly);
  const commit = useWorksheetStore((s) => s.commit);
  const names = topicNamesFor(useViewLanguage(), 'wide');
  const scope = topicScopeOf(worksheet);
  const report = useMemo(
    () => scopeTagReport(worksheet, computeNumbering(worksheet).questions.map(({ question, number }) => ({ question, number }))),
    [worksheet],
  );
  return (
    <Field label={m.label} hint={m.hint}>
      <div data-topic-scope-setting className="space-y-2">
        {readOnly ? (
          <p className="text-[13px] text-ink">{scope?.join(', ') ?? m.all}</p>
        ) : (
          <TopicScopeField
            value={scope}
            // Nothing ticked (`[]`, k-0766) commits nothing: the paper keeps its last scope
            // until the teacher picks one, so Clear all then a tick is one Undo step.
            onChange={(next) => {
              if (!isNothingPicked(next)) commit((draft) => withTopicScope(draft, next), 'topic-scope');
            }}
          />
        )}
        {report && <TagCounts report={report} names={names} />}
      </div>
    </Field>
  );
}

/** The counts by the tags, the gaps grouped by topic behind a toggle. */
export function TagCounts({ report, names }: { report: ScopeTagReport; names: TopicNames }) {
  const m = useMessages(TOPIC_SCOPE_MESSAGES);
  const [open, setOpen] = useState(false);
  const byTopic = new Map<string, string[]>();
  for (const code of report.untagged) {
    const topic = parentCode(code) ?? code;
    byTopic.set(topic, [...(byTopic.get(topic) ?? []), code]);
  }
  return (
    <div data-scope-counts className="rounded-lg bg-surface-2/60 px-2.5 py-2 text-[12px] leading-snug text-ink-muted">
      <p data-scope-tagged>{m.tagged(report.tagged.length, report.inScope.length)}</p>
      {report.untagged.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className="mt-1 cursor-pointer font-medium text-accent-ink underline decoration-current/40 underline-offset-4 hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:py-1.5"
          >
            {m.notYet} ({report.untagged.length})
          </button>
          {open && (
            <ul data-scope-untagged className="mt-1 space-y-0.5">
              {[...byTopic].map(([topic, codes]) => (
                <li key={topic}>
                  <span className="font-semibold text-ink">{topic}</span>{' '}
                  {codes.map((code) => topicDisplay(code, names)).join(' · ')}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {report.outside.length > 0 && (
        <p data-scope-outside className="mt-1 text-warn-ink">
          {m.outsideCount(report.outside.length)}:{' '}
          {report.outside.map((q) => `${m.questionAt(q.number)} (${q.codes.map((c) => topicHeading(c, names)).join(', ')})`).join('; ')}
        </p>
      )}
    </div>
  );
}
