import { inTopicScope, topicCodesOf } from '@/model/topicScope';
import { topicOf } from '@/model/topics';
import { cleanClasses, dateOfUse } from '@/model/classes';
import { flowItemLabel } from '@/model/flow';
import { rootIdOf } from '@/model/lineage';
import { computeNumbering } from '@/model/numbering';
import { listQuestionTypes } from '@/registry';
import { samePatternName } from '@/model/patterns';
import { bankTopicHeading as topicHeading } from '@/model/mcqView';
import { distinctDocLabels } from './docLabels';
import type { Worksheet } from '@/model/types';
import { classRefs, type ClassRef } from './cohort';
import { groupRows } from './group';
import { listPatterns, patternUnder, rowHasPatternNameUnder } from './patterns';
import { searchRows } from './search';
import type { BankGroup, BankQuery, BankRow } from './types';

/**
 * The editor's 題庫 tab, as pure functions: its filters composed into a `BankQuery`, the
 * groups they admit, which of them the open paper already holds, and the anchor line.
 * The open document's own saved rows never enter: the live paper is what counts there.
 */

export type MarkBand = 'any' | '1' | '2-4' | '5-8' | '9+';

export const MARK_BANDS: ReadonlyArray<{ value: MarkBand; label: string; range?: BankQuery['marks'] }> = [
  { value: 'any', label: 'Any marks' },
  { value: '1', label: '1 mark', range: { min: 1, max: 1 } },
  { value: '2-4', label: '2–4 marks', range: { min: 2, max: 4 } },
  { value: '5-8', label: '5–8 marks', range: { min: 5, max: 8 } },
  { value: '9+', label: '9+ marks', range: { min: 9 } },
];

/** 'all' worksheets, only 'banks', or one document's id. */
export type FromFilter = 'all' | 'banks' | { docId: string };

export interface TabFilters {
  text: string;
  /** Topic code; '' = any. */
  topic: string;
  /** Registry type id; '' = any. */
  typeId: string;
  marks: MarkBand;
  /** Only honoured when the paper names classes. */
  notUsedWithClass: boolean;
  from: FromFilter;
  /**
   * One 題型 by name, under whatever sub-topics `topic` covers (any when no topic); '' = any.
   * Any type carrying the name matches, unless `typeId` narrows it.
   */
  pattern: string;
  /**
   * Only questions tagged inside the open paper's topic scope (k-0689, "This paper's
   * topics"); honoured only when the paper has one (`TabContext.scope`). Absent = off.
   */
  inScope?: boolean;
}

export const NO_FILTERS: TabFilters = { text: '', topic: '', typeId: '', marks: 'any', notUsedWithClass: false, from: 'all', pattern: '', inScope: false };

/** The 題型 filter in force: a name, under the Topic filter's sub-topics (any when no topic). */
const patternFilter = (filters: TabFilters) => filters.pattern;

/** What the open paper contributes: its id (left out of the bank) and its classes. */
export interface TabContext {
  openDocId: string;
  /** The open paper's classes on its use date (`paperClasses`); empty or absent = a draft. */
  classes?: readonly ClassRef[];
  /** The open paper's topic scope (`topicScopeOf`); absent = all topics. */
  scope?: readonly string[];
}

/** A row tagged with at least one known topic inside the scope; untagged rows are not. */
export function rowInScope(tags: readonly string[], scope: readonly string[]): boolean {
  return topicCodesOf(tags).some((code) => topicOf(code) !== undefined && inTopicScope(scope, code));
}

const scopeOn = (filters: TabFilters, ctx: TabContext): boolean => !!filters.inScope && !!ctx.scope && ctx.scope.length > 0;

/** The open paper's classes on its use date, cohorts derived. */
export function paperClasses(worksheet: Pick<Worksheet, 'classes' | 'satOn' | 'createdAt'>): ClassRef[] {
  return classRefs(cleanClasses(worksheet.classes), dateOfUse(worksheet));
}

/** Every row but the open document's own (its saved copy lags the live paper). */
export function bankRowsBesides(rows: readonly BankRow[], openDocId: string): BankRow[] {
  return rows.filter((row) => row.docId !== openDocId);
}

/** The filters as a `BankQuery` ('banks' is a kind, not a query field: see `visibleGroups`). */
export function tabQuery(filters: TabFilters, ctx: TabContext): BankQuery {
  const classes = ctx.classes ?? [];
  const range = MARK_BANDS.find((band) => band.value === filters.marks)?.range;
  return {
    ...(filters.text.trim() ? { text: filters.text } : {}),
    ...(filters.topic ? { topic: filters.topic } : {}),
    ...(filters.typeId ? { typeId: filters.typeId } : {}),
    ...(range ? { marks: range } : {}),
    ...(filters.notUsedWithClass && classes.length > 0 ? { notUsedWith: classes } : {}),
    ...(typeof filters.from === 'object' ? { fromDocId: filters.from.docId } : {}),
    excludeDocId: ctx.openDocId,
  };
}

export interface VisibleGroup {
  /** The whole group (every copy outside the open paper): versions and uses count all. */
  group: BankGroup;
  /** The copy to show and insert: the newest one the filters admit. */
  row: BankRow;
}

/**
 * The groups the filters admit, newest first. `rows` is the whole index: uses ("not used
 * with 5A", "Used with…") read every copy, while the row shown is the newest admitted one.
 */
export function visibleGroups(rows: readonly BankRow[], filters: TabFilters, ctx: TabContext): VisibleGroup[] {
  const base = bankRowsBesides(rows, ctx.openDocId);
  const admitted = new Set(
    searchRows(base, tabQuery(filters, ctx))
      .filter((row) => filters.from !== 'banks' || row.docKind === 'bank')
      .filter((row) => !patternFilter(filters) || rowHasPatternNameUnder(row, filters.topic, filters.pattern))
      .filter((row) => !scopeOn(filters, ctx) || rowInScope(row.tags, ctx.scope!))
      .map(rowKey),
  );
  return groupRows(base).flatMap((group) => {
    const row = group.rows.find((candidate) => admitted.has(rowKey(candidate)));
    return row ? [{ group, row }] : [];
  });
}

/** One row per distinct version (`contentKey`), newest first. */
export function versionRows(group: BankGroup): BankRow[] {
  const seen = new Set<string>();
  return group.rows.filter((row) => !seen.has(row.contentKey) && seen.add(row.contentKey));
}

export const rowKey = (row: Pick<BankRow, 'docId' | 'questionId'>): string => `${row.docId}\u0000${row.questionId}`;

/** The open paper's questions by `lineage.rootId ?? id` → where each one prints. */
export function paperRoots(worksheet: Worksheet): Map<string, { questionId: string; number?: number }> {
  const numbering = computeNumbering(worksheet);
  const out = new Map<string, { questionId: string; number?: number }>();
  for (const question of worksheet.questions) {
    const rootId = rootIdOf(question);
    if (out.has(rootId)) continue;
    const number = numbering.byQuestionId.get(question.id)?.number;
    out.set(rootId, { questionId: question.id, ...(number !== undefined ? { number } : {}) });
  }
  return out;
}

/** "Q4", a layout element's name, or undefined (= inserts at the end). */
export function anchorLabel(worksheet: Worksheet, anchorId: string | undefined): string | undefined {
  if (!anchorId) return undefined;
  const numbering = computeNumbering(worksheet);
  return flowItemLabel(worksheet, anchorId, (id) => numbering.byQuestionId.get(id)?.number);
}

/**
 * The documents the From picker offers: every other document with rows, newest first.
 * `title` tells two of one title apart (`distinctDocLabels`: "Quiz · 12 Mar 2026").
 */
export function fromDocuments(rows: readonly BankRow[], openDocId: string): Array<{ docId: string; title: string; kind: BankRow['docKind'] }> {
  const seen = new Map<string, { row: BankRow; at: string }>();
  for (const row of rows) {
    if (row.docId === openDocId || seen.has(row.docId)) continue;
    seen.set(row.docId, { row, at: row.docUpdatedAt });
  }
  const labels = distinctDocLabels([...seen.values()].map((entry) => entry.row));
  return [...seen.values()]
    .sort((a, b) => (a.at !== b.at ? (a.at < b.at ? 1 : -1) : a.row.docId < b.row.docId ? -1 : 1))
    .map(({ row }) => ({ docId: row.docId, title: labels.get(row.docId) ?? row.docTitle, kind: row.docKind }));
}

export type FilterKey = 'text' | 'topic' | 'typeId' | 'marks' | 'notUsedWithClass' | 'from' | 'pattern' | 'inScope';

/** Each filter's "off" value. A 題型 belongs to its sub-topic: clearing the topic clears it too. */
export function clearFilter(filters: TabFilters, key: FilterKey): TabFilters {
  return { ...filters, [key]: NO_FILTERS[key], ...(key === 'topic' ? { pattern: '' } : {}) };
}

export function activeFilters(filters: TabFilters, ctx: TabContext): FilterKey[] {
  const keys: FilterKey[] = [];
  if (filters.notUsedWithClass && (ctx.classes?.length ?? 0) > 0) keys.push('notUsedWithClass');
  if (filters.from !== 'all') keys.push('from');
  if (patternFilter(filters)) keys.push('pattern');
  if (filters.marks !== 'any') keys.push('marks');
  if (filters.typeId) keys.push('typeId');
  if (filters.topic) keys.push('topic');
  if (scopeOn(filters, ctx)) keys.push('inScope');
  if (filters.text.trim()) keys.push('text');
  return keys;
}

/**
 * When the filters admit nothing but the bank is not empty: the one filter to clear that
 * brings rows back (the most situational first), or undefined when no single one does.
 */
export function blockingFilter(rows: readonly BankRow[], filters: TabFilters, ctx: TabContext): FilterKey | undefined {
  return activeFilters(filters, ctx).find((key) => visibleGroups(rows, clearFilter(filters, key), ctx).length > 0);
}

/** A topic as the tab names it: "C · Price elasticity of demand" (`topicHeading`). */
export function topicName(code: string): string {
  return topicHeading(code);
}

/**
 * The 題型 the tab's 題型 select offers: those questions outside the open paper carry under
 * the Topic filter (an EDB sub-topic, a view code, or no topic: all), of `typeId` when set,
 * one choice per 題型, so per kind (k-0651: an MCQ and an LQ 題型 of one name are two
 * choices), MCQ first, then by name.
 */
export function tabPatternChoices(
  rows: readonly BankRow[],
  topic: string,
  typeId: string,
  openDocId: string,
): Array<{ name: string; typeId: string; count: number }> {
  // Every 題型 in use, under whatever sub-topics the Topic filter covers (k-0664: a view
  // code or no topic at all, not only an EDB sub-topic). One choice per kind and name.
  const out: Array<{ name: string; typeId: string; count: number }> = [];
  const items = listPatterns(bankRowsBesides(rows, openDocId), { patterns: [] }, typeId ? { typeId } : {});
  for (const item of items) {
    if (item.count === 0 || !patternUnder(item.topic, topic)) continue;
    const own = out.find((choice) => choice.typeId === item.typeId && samePatternName(choice.name, item.name));
    if (own) own.count = Math.max(own.count, item.count);
    else out.push({ name: item.name, typeId: item.typeId, count: item.count });
  }
  const kinds = listQuestionTypes().map((type) => type.id);
  const rank = (id: string) => (kinds.includes(id) ? kinds.indexOf(id) : kinds.length);
  return out.sort((a, b) => rank(a.typeId) - rank(b.typeId) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
}
