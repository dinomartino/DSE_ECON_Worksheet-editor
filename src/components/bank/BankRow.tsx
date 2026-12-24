'use client';

import { isPatternTag, parsePatternTag, tagText } from '@/model/patterns';
import { topicNamesFor } from '@/model/topics';
import { bankTopicDisplay as topicDisplay, bankTopicHeading as topicHeading, viewTagList } from '@/model/mcqView';
import { schemeFor, type TopicSchemeId } from '@/model/topicSchemes';
import type { KeyboardEvent, ReactNode } from 'react';
import type { BankRow as BankRowData, BankUse } from '@/library/types';
import { plain } from '@/model/text';
import type { LanguageMode } from '@/model/types';
import { getQuestionType } from '@/registry';
import { GripIcon } from '@/components/ui/icons';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import type { UiLanguage } from '@/settings/language';
import { paperLanguage } from '@/settings/paperLanguage';
import type { RowDragProps } from './bankDrag';
import { rowExcerpt } from './bankText';
import { BANK_ROW_MESSAGES } from './messages';

/**
 * One question-bank row, shared by the editor's 題庫 tab and the Question bank page.
 * Presentational: facts as quiet tabular text, no chips; the only colour is amber for
 * "used with this class". The caller owns every action: a drag, and Enter on the focused row.
 */
export interface BankRowProps {
  row: BankRowData;
  /** The paper's language: picks the excerpt side and flags a missing one. Default 'en'. */
  language?: LanguageMode;
  /** A leading slot (e.g. the bank page's checkbox). */
  leading?: ReactNode;
  /** Already in the open paper (matched by rootId): dimmed, and says where it is. */
  inPaper?: { number?: number };
  /** The most recent use with the paper's class (`usedWithClass`): amber meta text. */
  usedWithClass?: BankUse;
  /** Distinct versions of this question (`BankGroup.versions`); more than 1 shows "N versions". */
  versions?: number;
  onVersions?: () => void;
  /** Hide "source doc · Q n" (e.g. when the list is already filtered to one document). */
  hideSource?: boolean;
  /** The source document's name when another shares its title (`distinctDocLabels`); default its title. */
  docLabel?: string;
  /** An edited version shown beside another: how it differs (`versionDiff`). */
  differs?: string;
  /**
   * The parts that test the topic a list is filtered to (`slotsMatching`), when not every
   * part does: "(b) Market failure" leads the tag line. The row stays the whole question.
   */
  partsFor?: { labels: readonly string[]; topic: string };
  selected?: boolean;
  onSelect?: () => void;
  /** Drag the row onto the page (`useBankRowDrag`): a grip, and the grab cursor. */
  drag?: RowDragProps;
  /** This row's question is in hand. */
  dragging?: boolean;
  /** The keyboard path: the row takes focus, and Enter or Space runs this. */
  onActivate?: () => void;
  /** What the focused row does, for assistive tech ("Drag onto the page, or press Enter…"). */
  activateHint?: string;
  /** A list with one Tab stop passes -1 to every row but its current one. Default 0. */
  tabIndex?: 0 | -1;
  /**
   * A 題型 name in the meta line is a link: show the questions filed under it, the 題型 of
   * this row's kind (k-0651). Absent: plain text.
   */
  onPattern?: (topic: string, name: string, typeId: string) => void;
}

export function BankRow({
  row,
  language = 'en',
  leading,
  inPaper,
  usedWithClass,
  versions = 1,
  onVersions,
  hideSource,
  docLabel,
  differs,
  partsFor,
  selected = false,
  onSelect,
  drag,
  dragging = false,
  onActivate,
  activateHint,
  tabIndex = 0,
  onPattern,
}: BankRowProps) {
  const ui = uiLanguage();
  const m = resolveMessages(BANK_ROW_MESSAGES, ui);
  const excerpt = rowExcerpt(row, language);
  const missing = missingLanguageLabel(row, language, ui);
  // Topics on the tag line; each 題型 apart, named as one ("題型 PED and total revenue").
  // MCQ topics as the bank groups them (k-0569), then free tags.
  const tags = viewTagList(row.tags, schemeFor(row.typeId)).map((tag) => topicDisplay(tag, topicNamesFor(language), schemeFor(row.typeId))).join(' · ');
  const patterns = row.tags.flatMap((tag) => parsePatternTag(tag) ?? []);
  const excerptText = (
    <span className="line-clamp-2 text-xs leading-snug text-ink" title={excerpt}>
      {excerpt || <span className="text-ink-subtle">{m.untitled}</span>}
    </span>
  );
  return (
    <div
      data-bank-row={row.questionId}
      {...drag}
      {...(onActivate
        ? {
            role: 'group',
            tabIndex,
            'aria-label': excerpt || m.untitled,
            ...(activateHint ? { 'aria-description': activateHint } : {}),
            onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
              // Only the row itself: Enter on its versions button is that button's.
              if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
              event.preventDefault();
              onActivate();
            },
          }
        : {})}
      className={`group relative flex items-start gap-2.5 border-b border-line py-2.5 pl-5 pr-3.5 transition-[background-color,box-shadow] duration-150 ease-out-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${
        selected || dragging ? 'bg-surface-hover' : 'hover:bg-surface-hover'
      } ${drag ? 'cursor-grab select-none active:cursor-grabbing' : ''} ${dragging ? 'opacity-60' : ''}`}
    >
      {drag && (
        <span
          aria-hidden
          title={m.dragOnto}
          className="pointer-events-none absolute left-1 top-[11px] text-ink-subtle transition-colors duration-150 ease-out-soft group-hover:text-accent-ink"
        >
          <GripIcon size={14} />
        </span>
      )}
      <span
        aria-hidden
        className={`absolute inset-y-1 left-0 w-0.5 rounded-full bg-accent transition-[opacity,scale] duration-150 ease-out-soft ${
          selected ? 'scale-y-100 opacity-100' : 'scale-y-50 opacity-0'
        }`}
      />
      {leading && <span className="shrink-0 pt-0.5">{leading}</span>}
      <div className={`min-w-0 flex-1 ${inPaper ? 'opacity-55' : ''}`}>
        {onSelect ? (
          <button
            type="button"
            onClick={onSelect}
            className="block w-full cursor-pointer text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1"
          >
            {excerptText}
          </button>
        ) : (
          // Not a disabled button: a disabled control swallows the press a drag starts from.
          <div className="block w-full text-left">{excerptText}</div>
        )}
        <div className="mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] tabular-nums text-ink-subtle">
          <span>{rowKindLabel(row, ui)}</span>
          <span>{marksLabel(row.marks, ui)}</span>
          {partsFor && partsFor.labels.length > 0 && (
            <span
              className="min-w-0 max-w-full truncate text-ink-muted"
              title={m.partsTest(partsFor.labels.join(m.partsJoin), partsFor.labels.length, topicHeading(partsFor.topic, topicNamesFor(language, 'wide')))}
            >
              {partsFor.labels.join(' ')} {topicDisplay(partsFor.topic, topicNamesFor(language))}
            </span>
          )}
          {tags && (
            <span className="min-w-0 max-w-full truncate" title={tagTitle(row.tags, language, schemeFor(row.typeId))}>
              {tags}
            </span>
          )}
          {patterns.map((ref) => (
            <span key={`${ref.topic}::${ref.name}`} className="min-w-0 max-w-full truncate text-ink-muted" data-row-pattern={ref.name}>
              {m.pattern}{' '}
              {onPattern ? (
                <button
                  type="button"
                  onClick={() => onPattern(ref.topic, ref.name, row.typeId)}
                  title={m.patternFilter(ref.name)}
                  className="cursor-pointer underline-offset-2 hover:text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {ref.name}
                </button>
              ) : (
                ref.name
              )}
            </span>
          ))}
          {row.hasDiagram && <span>{m.diagram}</span>}
          {row.adaptedFrom && (
            // An edited past-paper copy (k-0559): the bank row only, never the page or an export.
            <span className="min-w-0 max-w-full truncate text-ink-muted" title={m.adaptedFromTitle(row.adaptedFrom)} data-row-adapted-from={row.adaptedFrom}>
              {m.adaptedFrom(row.adaptedFrom)}
            </span>
          )}
          {differs && (
            <span className="min-w-0 max-w-full truncate text-ink-muted" title={differs}>
              {differs}
            </span>
          )}
          {missing && <span>{missing}</span>}
          {usedWithClass && <span className="text-warn-ink">{usedLabel(usedWithClass, ui)}</span>}
          {versions > 1 &&
            (onVersions ? (
              <button
                type="button"
                onClick={onVersions}
                className="cursor-pointer text-ink-muted underline-offset-2 hover:text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {m.versions(versions)}
              </button>
            ) : (
              <span>{m.versions(versions)}</span>
            ))}
        </div>
        {!hideSource && <SourceText title={docLabel ?? row.docTitle} number={row.number} className="mt-0.5 text-[11px] text-ink-subtle" />}
      </div>
      {inPaper && (
        <span className="shrink-0 pt-px text-xs text-ink-muted">
          {m.inPaper}{inPaper.number !== undefined ? ` · Q${inPaper.number}` : ''}
        </span>
      )}
    </div>
  );
}

/** "MCQ", "LQ": the registry's short label, never a branch on the id. */
export function typeLabel(typeId: string): string {
  const definition = getQuestionType(typeId);
  const summary = definition?.summary;
  const label =
    (summary?.short ?? summary?.label)?.en ?? (definition ? plain(definition.displayName.en) : undefined) ?? typeId;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** A row's kind: "DRQ · 5 parts" for a data-response question, else its type ("MCQ", "LQ"). */
export function rowKindLabel(row: Pick<BankRowData, 'typeId' | 'drqParts'>, lang: UiLanguage = uiLanguage()): string {
  return row.drqParts === undefined ? typeLabel(row.typeId) : resolveMessages(BANK_ROW_MESSAGES, lang).drq(row.drqParts);
}

export function marksLabel(marks: number, lang: UiLanguage = uiLanguage()): string {
  return resolveMessages(BANK_ROW_MESSAGES, lang).marks(marks);
}

/** "Mock 2025 · Q14"; a bank document's rows name the bank. */
export function sourceLabel(row: Pick<BankRowData, 'docTitle' | 'number'>): string {
  return row.number !== undefined ? `${row.docTitle} · Q${row.number}` : row.docTitle;
}

/**
 * Where a question lives, on one line: "Mock 2026 Paper 1 · Q4". A long title is cut; the
 * question number never is, and the whole reads in the tooltip.
 */
export function SourceText({
  title,
  number,
  className = '',
  children,
}: {
  title: string;
  number?: number;
  className?: string;
  /** Quiet words after the number (e.g. " · bank"). */
  children?: ReactNode;
}) {
  const full = sourceLabel({ docTitle: title, number });
  return (
    <span className={`flex min-w-0 ${className}`} title={full}>
      <span className="min-w-0 truncate">{title}</span>
      {number !== undefined && <span className="shrink-0 whitespace-pre">{` · Q${number}`}</span>}
      {children}
    </span>
  );
}

/**
 * A row's topics in full, for the tooltip behind a cut-off tag line: "C · Law of demand", both
 * names in a bilingual view; in the list the question's type reads (`scheme`, k-0841).
 */
export function tagTitle(tags: readonly string[], view: LanguageMode = paperLanguage(), scheme: TopicSchemeId = 'mcq'): string {
  return [...viewTagList(tags, scheme), ...tags.filter(isPatternTag)]
    .map((tag) => (isPatternTag(tag) ? `題型 ${tagText(tag)}` : topicHeading(tag, topicNamesFor(view, 'wide'), scheme)))
    .join('\n');
}

/** "中文 only" / "English only" when the paper prints a language the question lacks. */
export function missingLanguageLabel(
  row: Pick<BankRowData, 'languages'>,
  language: LanguageMode,
  lang: UiLanguage = uiLanguage(),
): string | undefined {
  const m = resolveMessages(BANK_ROW_MESSAGES, lang);
  const hasEn = row.languages.includes('en');
  const hasZh = row.languages.includes('zh');
  if (!hasEn && !hasZh) return undefined;
  if (!hasEn && language !== 'zh') return m.chineseOnly;
  if (!hasZh && language !== 'en') return m.englishOnly;
  return undefined;
}

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const MONTH_ZH = new Intl.DateTimeFormat('zh-HK', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** "Mar 2026" ("2026年3月") for a use date; empty when it will not parse. */
function monthOf(use: Pick<BankUse, 'usedOn'>, lang: UiLanguage): string {
  const when = Date.parse(use.usedOn);
  if (Number.isNaN(when)) return '';
  return (lang === 'zh-HK' ? MONTH_ZH : MONTH).format(when);
}

/** "Used with 5A, 5B · Mar 2026". */
export function usedLabel(use: BankUse, lang: UiLanguage = uiLanguage()): string {
  return resolveMessages(BANK_ROW_MESSAGES, lang).usedWith(use.classes?.join(', ') ?? '', monthOf(use, lang));
}

/** Who sat a paper and when: "5A, 5B · Mar 2026"; a paper naming no class says so. */
export function sittingLabel(use: BankUse, lang: UiLanguage = uiLanguage()): string {
  const month = monthOf(use, lang);
  return `${use.classes?.join(', ') || resolveMessages(BANK_ROW_MESSAGES, lang).noClass}${month ? ` · ${month}` : ''}`;
}
