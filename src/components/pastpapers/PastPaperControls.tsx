'use client';

import type { ReactNode } from 'react';
import { useMessages } from '@/i18n/language';
import { packName, sourceLabel, type PaperChoice } from '@/pastpapers/pack';
import type { LanguageMode } from '@/model/types';
import { useAppDialogs } from '@/store/appDialogs';
import { PAST_PAPER_MESSAGES } from './messages';
import { EXAMS, type BankKind, type BrowseFilters, type PastPaperBrowse } from './usePastPaperBrowse';

/** Small controls both views of the Past paper bank use. */

const chip = (active: boolean) =>
  `cursor-pointer rounded-full border px-2.5 py-1 text-[12px] leading-none transition-colors duration-150 ease-out-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
    active ? 'border-accent bg-accent-soft text-ink' : 'border-line bg-surface text-ink-muted hover:border-line-strong hover:text-ink'
  }`;

export function ExamChips({
  filters,
  onChange,
  wrap = true,
}: {
  filters: BrowseFilters;
  onChange: (next: BrowseFilters) => void;
  /** False in the screen's one-row filter bar (u-huv8): the chips never break onto a second row. */
  wrap?: boolean;
}) {
  const m = useMessages(PAST_PAPER_MESSAGES);
  return (
    <div role="group" aria-label={m.exam} className={`flex items-center gap-1.5 ${wrap ? 'flex-wrap' : 'shrink-0 flex-nowrap whitespace-nowrap'}`}>
      <button type="button" aria-pressed={filters.exams.length === 0} className={chip(filters.exams.length === 0)} onClick={() => onChange({ ...filters, exams: [] })}>
        {m.allExams}
      </button>
      {EXAMS.map((exam) => {
        const on = filters.exams.includes(exam);
        return (
          <button
            key={exam}
            type="button"
            aria-pressed={on}
            className={chip(on)}
            onClick={() => onChange({ ...filters, exams: on ? filters.exams.filter((e) => e !== exam) : [...filters.exams, exam] })}
          >
            {exam}
          </button>
        );
      })}
    </div>
  );
}

export function YearSelects({
  filters,
  years,
  onChange,
}: {
  filters: BrowseFilters;
  years: { from: number; to: number } | undefined;
  onChange: (next: BrowseFilters) => void;
}) {
  const m = useMessages(PAST_PAPER_MESSAGES);
  if (!years) return null;
  const list: number[] = [];
  for (let y = years.from; y <= years.to; y += 1) list.push(y);
  const select = 'h-7 rounded-md border border-line bg-surface px-1.5 text-[12px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
  const value = (y: number | undefined) => (y === undefined ? '' : String(y));
  const read = (v: string) => (v === '' ? undefined : Number(v));
  return (
    <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[12px] text-ink-muted">
      <span>{m.years}</span>
      <select aria-label={m.yearFrom} className={select} value={value(filters.from)} onChange={(e) => onChange({ ...filters, from: read(e.target.value) })}>
        <option value="">{m.anyYear}</option>
        {list.map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </select>
      <span aria-hidden>–</span>
      <select aria-label={m.yearTo} className={select} value={value(filters.to)} onChange={(e) => onChange({ ...filters, to: read(e.target.value) })}>
        <option value="">{m.anyYear}</option>
        {list.map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </select>
    </div>
  );
}

export function LanguageToggle({ value, onChange }: { value: LanguageMode; onChange: (next: LanguageMode) => void }) {
  const m = useMessages(PAST_PAPER_MESSAGES);
  const options: { id: LanguageMode; label: string }[] = [
    { id: 'en', label: 'EN' },
    { id: 'zh', label: '中文' },
  ];
  return (
    <div role="radiogroup" aria-label={m.paperLanguage} className="flex shrink-0 rounded-md border border-line p-0.5">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={value === option.id}
          onClick={() => onChange(option.id)}
          className={`cursor-pointer rounded px-2 py-0.5 text-[12px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
            value === option.id ? 'bg-surface-sunken font-medium text-ink' : 'text-ink-muted hover:text-ink'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** The bank's own states (off, loading, unavailable, an error): one line and, where it helps, a button. */
export function BankStateNote({ browse, children }: { browse: PastPaperBrowse; children?: ReactNode }) {
  const m = useMessages(PAST_PAPER_MESSAGES);
  const { bank } = browse;
  const button = 'mt-3 cursor-pointer rounded-lg border border-line bg-surface px-3 py-1.5 text-[12.5px] text-ink hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';
  if (!browse.base || bank.status === 'off') {
    return (
      <div className="m-7 max-w-md text-[13px] leading-relaxed text-ink-muted">
        <p>{m.off}</p>
        <button type="button" className={button} onClick={() => useAppDialogs.getState().openSettings({ section: 'pastPapers' })}>
          {m.turnOn}
        </button>
      </div>
    );
  }
  if (bank.status === 'disabled') return <p className="m-7 max-w-md text-[13px] leading-relaxed text-ink-muted">{m.disabled}</p>;
  if (bank.status === 'error') {
    return (
      <div className="m-7 max-w-md text-[13px] leading-relaxed text-ink-muted" role="alert">
        <p>{m.error(bank.reason ?? 'http')}</p>
        <button type="button" className={button} onClick={() => void bank.open(true)}>
          {m.retry}
        </button>
      </div>
    );
  }
  if (bank.status !== 'ready') return <p className="m-7 text-[13px] text-ink-muted" role="status">{m.loading}</p>;
  return <>{children}</>;
}

export function SearchGlyph() {
  return (
    <svg aria-hidden viewBox="0 0 16 16" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" fill="none" stroke="currentColor" strokeWidth="1.6">
      <circle cx="7" cy="7" r="4.5" />
      <path d="m10.5 10.5 3 3" strokeLinecap="round" />
    </svg>
  );
}

/** One paper of the bank (`DSE2016/P1`), every topic, in its question order (k-0444). */
export function PaperSelect({
  filters,
  papers,
  language,
  onChange,
}: {
  filters: BrowseFilters;
  papers: readonly PaperChoice[];
  /** The language the questions are shown in: paper names are paper words. */
  language: LanguageMode;
  onChange: (next: BrowseFilters) => void;
}) {
  const m = useMessages(PAST_PAPER_MESSAGES);
  if (papers.length === 0) return null;
  const name = (paper: PaperChoice) => packName(sourceLabel(paper.source, false), language);
  return (
    // The first thing to give way in the one-row filter bar (u-huv8): it shrinks before the title truncates.
    <label className="flex min-w-[6.5rem] shrink-[6] items-center gap-1.5 whitespace-nowrap text-[12px] text-ink-muted" data-pastpaper-paper-field>
      <span className="shrink-0">{m.paper}</span>
      <select
        value={filters.paper ?? ''}
        onChange={(e) => onChange({ ...filters, paper: e.target.value === '' ? undefined : e.target.value })}
        className="h-7 min-w-0 max-w-[220px] flex-1 rounded-md border border-line bg-surface px-1.5 text-[12px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        data-pastpaper-paper
      >
        <option value="">{m.allPapers}</option>
        {papers.map((paper) => (
          <option key={paper.key} value={paper.key}>
            {m.paperOption(name(paper), paper.questions)}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * The bank's MC / LQ switch (long questions, k-0738): beside By topic / By year, drawn only
 * when the list has long questions. ← → move between the two, as the view switch does.
 */
export function KindSwitch({ value, onChange, className = 'shrink-0 px-4 pt-2' }: { value: BankKind; onChange: (next: BankKind) => void; className?: string }) {
  const m = useMessages(PAST_PAPER_MESSAGES);
  const options: { id: BankKind; label: string }[] = [
    { id: 'mc', label: m.kindMc },
    { id: 'lq', label: m.kindLq },
  ];
  return (
    <div className={className}>
      <div
        role="radiogroup"
        aria-label={m.kindLabel}
        className="flex rounded-lg border border-line p-0.5"
        data-pastpaper-kind-switch
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
          event.preventDefault();
          const next = value === 'mc' ? 'lq' : 'mc';
          onChange(next);
          event.currentTarget.querySelector<HTMLElement>(`[data-pastpaper-kind="${next}"]`)?.focus();
        }}
      >
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={value === option.id}
            tabIndex={value === option.id ? 0 : -1}
            data-pastpaper-kind={option.id}
            onClick={() => onChange(option.id)}
            className={`flex-1 cursor-pointer rounded-md px-2 py-1 text-[12.5px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:py-2 ${
              value === option.id ? 'bg-surface-sunken font-medium text-ink' : 'text-ink-muted hover:text-ink'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Long questions of at most N marks (k-0738): N from the marks the questions carry. */
export function MarksSelect({
  filters,
  marks,
  onChange,
  className = '',
}: {
  filters: BrowseFilters;
  /** The distinct totals on offer, ascending. */
  marks: readonly number[];
  onChange: (next: BrowseFilters) => void;
  className?: string;
}) {
  const m = useMessages(PAST_PAPER_MESSAGES);
  if (marks.length < 2) return null;
  return (
    <label className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[12px] text-ink-muted ${className}`} data-pastpaper-marks-field>
      <span>{m.marksFilter}</span>
      <select
        value={filters.maxMarks ?? ''}
        onChange={(e) => onChange({ ...filters, maxMarks: e.target.value === '' ? undefined : Number(e.target.value) })}
        className="h-7 rounded-md border border-line bg-surface px-1.5 text-[12px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:h-9"
        data-pastpaper-marks
      >
        <option value="">{m.anyMarks}</option>
        {marks.slice(0, -1).map((n) => (
          <option key={n} value={n}>
            {m.upToMarks(n)}
          </option>
        ))}
      </select>
    </label>
  );
}
