'use client';

import { sectionRuns } from '@/model/marks';
import { chromeLabel, summarizePaper, type Measure, type TargetStatus } from '@/model/paperSummary';
import type { Worksheet } from '@/model/types';
import { useMessages, useUiLanguage } from '@/i18n/language';
import { PAPER_CHECK_MESSAGES } from './shell.messages';

/** Short of a target is an unfinished paper, not a mistake: only going over takes the warning tone. */
const FILL: Record<TargetStatus, string> = { under: 'bg-ink-subtle', met: 'bg-ok', over: 'bg-warn-ink' };
const TEXT: Record<TargetStatus, string> = { under: 'text-ink', met: 'text-ok', over: 'text-warn-ink' };

/** One measure against its target: a name, a thin bar and "12 / 44 marks". Nothing without a target. */
function ProgressRow({ label, measure, unit, note }: { label?: string; measure: Measure; unit?: string; note?: string }) {
  const { actual, target, status } = measure;
  if (target === undefined || !status) return null;
  return (
    <div data-target-progress={status} className="flex items-center gap-2 text-[11px] text-ink-muted">
      {label && <span className="w-24 shrink-0 truncate" title={label}>{label}</span>}
      <span aria-hidden className="h-[3px] w-24 shrink-0 overflow-hidden rounded-full bg-line">
        <span className={`block h-full rounded-full ${FILL[status]}`} style={{ width: `${Math.min(100, (actual / target) * 100)}%` }} />
      </span>
      <span className="whitespace-nowrap tabular-nums">
        <span className={TEXT[status]}>{actual}</span> / {target}
        {unit && ` ${unit}`}
        {note && <span className="text-ink-subtle"> {note}</span>}
      </span>
    </div>
  );
}

/** "(any 1 of 2)" for a section that leaves questions out of its marks. */
const useAnyOf = (worksheet: Worksheet) => {
  const m = useMessages(PAPER_CHECK_MESSAGES);
  const runs = sectionRuns(worksheet);
  return (sectionId: string) => {
    const run = runs.find((entry) => entry.sectionId === sectionId);
    return run?.answerCount !== undefined ? m.sectionAnyOf(run.answerCount, run.questions.length) : undefined;
  };
};

/** Setup's view of the target: every section that has one, then the paper's own. */
export function TargetProgress({ worksheet }: { worksheet: Worksheet }) {
  const m = useMessages(PAPER_CHECK_MESSAGES);
  const zh = useUiLanguage() === 'zh-HK';
  const anyOf = useAnyOf(worksheet);
  const summary = summarizePaper(worksheet);
  const targeted = [...summary.sections.map((s) => s.marks), ...summary.counts, summary.marks, summary.minutes].some((x) => x.target !== undefined);
  if (!targeted) return null;
  return (
    <div className="space-y-1" role="group" aria-label={m.progress}>
      {summary.sections.map((section) => (
        <ProgressRow key={section.sectionId} label={zh ? section.label.zh : section.label.en} measure={section.marks} unit={m.marksUnit} note={anyOf(section.sectionId)} />
      ))}
      {summary.counts.map((count) => (
        <ProgressRow key={count.typeId} label={chromeLabel(count.short ?? count.label, zh)} measure={count} unit={m.questionsUnit} />
      ))}
      <ProgressRow label={m.wholePaper} measure={summary.marks} unit={m.marksUnit} />
      <ProgressRow label={m.estimatedTime} measure={summary.minutes} unit={m.minutesUnit} />
      {summary.sections.length > 0 && <p className="text-[11px] leading-relaxed text-ink-subtle">{m.sectionTargetWhere}</p>}
    </div>
  );
}

/** One section's marks against its target, under the field that sets it. */
export function SectionProgress({ worksheet, sectionId }: { worksheet: Worksheet; sectionId: string }) {
  const m = useMessages(PAPER_CHECK_MESSAGES);
  const anyOf = useAnyOf(worksheet);
  const section = summarizePaper(worksheet).sections.find((entry) => entry.sectionId === sectionId);
  return section ? <ProgressRow measure={section.marks} unit={m.marksUnit} note={anyOf(sectionId)} /> : null;
}
