import { roundMinutes, MINUTES_PER_MARK } from '@/model/paperSummary';
import { schemeFor, type TopicSchemeId } from '@/model/topicSchemes';
import { codeInScheme, hasViewTopic, VIEW_SECTIONS, viewCodesOf, viewOrder, viewSections, viewTagList, viewTopicOf } from '@/model/mcqView';
import { uiLanguage } from '@/i18n/language';
import { resolveMessages, type TextKey } from '@/i18n/catalogue';
import type { UiLanguage } from '@/settings/language';
import type { LanguageMode } from '@/model/types';
import { paperLanguage } from '@/settings/paperLanguage';
import { getQuestionType, listQuestionTypes } from '@/registry';
import { cohortLabel, schoolYearEnd, schoolYearLabel, type ClassTarget } from '@/library/cohort';
import { refsOf, rowUsedWith } from '@/library/history';
import { rowHasPattern, type PatternId } from '@/library/patterns';
import { searchRows } from '@/library/search';
import { parsePatternTag } from '@/model/patterns';
import type { BankGroup, BankLang, BankRow } from '@/library/types';
import type { WorksheetSummary } from '@/storage/types';
import { BANK_PAGE_MESSAGES as M } from './bankPage.messages';
import type { KeptTarget } from './bankReturn';
import { tagName, topicName, topicTitle } from './topicText';

const words = (lang: UiLanguage) => resolveMessages(M, lang);

/**
 * The Question bank screen's data half: coverage (the topic cards), filters, the
 * selection tray's sums and the Add-to target. Types reach it only through the registry.
 * Every count is of distinct questions (`rootId`), so a question copied into three
 * papers counts once, as the list shows it once.
 */

/**
 * A review's scope: every question, one topic (a view code of the teacher's MCQ topics,
 * `model/mcqView.ts`: a section, `@mcq:<key>`, or an EDB code still to be sorted), or those
 * with no topic.
 */
export type TopicPick = 'all' | 'untagged' | string;

/**
 * A row has a topic when any of its tags falls under a known code or MCQ topic (a later
 * build's 'C.new' counts under C); free tags do not count.
 */
export function hasTopic(row: Pick<BankRow, 'tags'> & Partial<Pick<BankRow, 'typeId'>>): boolean {
  return hasViewTopic(row.tags, schemeFor(row.typeId));
}

/** The sections a row falls under in the MCQ view ('C.ped' → 'C', 'A.circular-flow' → 'F'), each once. */
export function coarseCodes(row: Pick<BankRow, 'tags'> & Partial<Pick<BankRow, 'typeId'>>): string[] {
  return viewSections(row.tags, schemeFor(row.typeId));
}

export interface CoverageBar {
  code: string;
  /** Distinct questions per type id, in registry order. */
  byType: { typeId: string; count: number }[];
  total: number;
  /** Few enough to warrant the amber floor rule. */
  thin: boolean;
}

export interface Coverage {
  bars: CoverageBar[];
  /** The tallest bar's total: every bar is drawn to this one scale. */
  max: number;
  /** Distinct questions with no topic code. */
  untagged: number;
  /** Distinct questions under an EDB topic several MCQ topics share, none picked (k-0569). */
  toPick: number;
  /** Distinct questions in the bank. */
  total: number;
  /** Type ids present anywhere, in registry order (the legend). */
  typeIds: string[];
  /** Documents the rows come from: papers and bank documents. */
  papers: number;
  banks: number;
}

/** Thin: under a fifth of the tallest bar, and never above 3 questions as the floor. */
export function isThin(total: number, max: number): boolean {
  return max > 0 && total < Math.max(3, Math.round(max * 0.2));
}

/**
 * Height in px of a bar segment on the shared scale. The scale is the tallest topic bar
 * (untagged is not a bar, so it never flattens the rest); an empty topic is 0.
 */
export function barPx(count: number, max: number, full: number): number {
  return count > 0 && max > 0 ? Math.max(2, (count / max) * full) : 0;
}

/** A topic card's filled width, in % of its track, on the same scale: never under 2% when not empty. */
export function barPercent(count: number, max: number): number {
  return count > 0 && max > 0 ? Math.max(2, (count / max) * 100) : 0;
}

/** One bar per section (Mentor's A–J, then EL1, EL2), each question counted once per section it touches. */
export function coverage(rows: readonly BankRow[]): Coverage {
  const typeOrder = listQuestionTypes().map((type) => type.id);
  const byTopic = new Map<string, Map<string, Set<string>>>();
  const untagged = new Set<string>();
  const toPick = new Set<string>();
  const all = new Set<string>();
  const seenTypes = new Set<string>();
  const docs = new Map<string, BankRow['docKind']>();
  for (const row of rows) {
    docs.set(row.docId, row.docKind);
    all.add(row.rootId);
    seenTypes.add(row.typeId);
    const codes = coarseCodes(row);
    if (codes.length === 0) untagged.add(row.rootId);
    const scheme = schemeFor(row.typeId);
    if (viewCodesOf(row.tags, scheme).some((code) => viewTopicOf(code, scheme)?.kind === 'pick')) toPick.add(row.rootId);
    for (const code of codes) {
      const types = byTopic.get(code) ?? new Map<string, Set<string>>();
      byTopic.set(code, types);
      const roots = types.get(row.typeId) ?? new Set<string>();
      types.set(row.typeId, roots);
      roots.add(row.rootId);
    }
  }
  // A question tagged under a topic in one copy and untagged in another is tagged.
  for (const types of byTopic.values()) for (const roots of types.values()) for (const root of roots) untagged.delete(root);

  const ordered = [...typeOrder.filter((id) => seenTypes.has(id)), ...[...seenTypes].filter((id) => !typeOrder.includes(id)).sort()];
  const bars = VIEW_SECTIONS.map((topic) => {
    const types = byTopic.get(topic.code);
    const byType = ordered.map((typeId) => ({ typeId, count: types?.get(typeId)?.size ?? 0 }));
    const roots = new Set<string>();
    for (const set of types?.values() ?? []) for (const root of set) roots.add(root);
    return { code: topic.code, byType, total: roots.size, thin: false };
  });
  const max = Math.max(0, ...bars.map((bar) => bar.total));
  for (const bar of bars) bar.thin = isThin(bar.total, max);
  const kinds = [...docs.values()];
  return {
    bars,
    max,
    untagged: untagged.size,
    toPick: toPick.size,
    total: all.size,
    typeIds: ordered,
    papers: kinds.filter((kind) => kind === 'paper').length,
    banks: kinds.filter((kind) => kind === 'bank').length,
  };
}

/* ------------------------------------------------------------------------------------ */
/* Filters                                                                              */
/* ------------------------------------------------------------------------------------ */

export type MarksBand = 'any' | '1' | '2-4' | '5-8' | '9+';
export type Since = 'ever' | 'year' | '12m' | '6m';
export type SourceFilter = 'all' | 'paper' | 'bank';

export interface BankFilters {
  text: string;
  topic: TopicPick;
  typeId?: string;
  marks: MarksBand;
  /** Leave out questions used with these students (a cohort, or a class by name)… */
  notUsedWith?: ClassChoice;
  /** …on a paper sat since this point. */
  since: Since;
  source: SourceFilter;
  /** One 題型: its type and its name under its sub-topic. */
  pattern?: PatternId;
  /** Only questions some printed text of which lacks this language ("Missing 中文"). */
  missing?: BankLang;
  /** Only questions with a diagram or picture anywhere (`BankRow.hasDiagram`), or only those without. */
  diagram?: DiagramFilter;
  /**
   * The list's order within each heading; absent = newest first. Not a narrowing filter:
   * never counted on the Filter button, and Clear filters keeps it.
   */
  sort?: BankSort;
}

export type DiagramFilter = 'with' | 'without';

/** How the review list is ordered: newest use first (the default), fewest uses, oldest, most marks. */
export type BankSort = 'newest' | 'leastUsed' | 'oldest' | 'marks';

export const DEFAULT_FILTERS: BankFilters = { text: '', topic: 'all', marks: 'any', since: 'ever', source: 'all' };

export const SORT_CHOICES: { value: BankSort; label: TextKey<typeof M> }[] = [
  { value: 'newest', label: 'sortNewest' }, // i18n-ignore: catalogue key
  { value: 'leastUsed', label: 'sortLeastUsed' }, // i18n-ignore: catalogue key
  { value: 'oldest', label: 'sortOldest' }, // i18n-ignore: catalogue key
  { value: 'marks', label: 'sortMarks' }, // i18n-ignore: catalogue key
];

/** A sort's words in the interface language ("Least used first"). */
export function sortLabel(sort: BankSort, lang: UiLanguage = uiLanguage()): string {
  const choice = SORT_CHOICES.find((entry) => entry.value === sort) ?? SORT_CHOICES[0];
  return words(lang)[choice.label];
}

/** "Has a diagram" / "No diagram": the filter's words. */
export const diagramLabel = (diagram: DiagramFilter, lang: UiLanguage = uiLanguage()): string =>
  diagram === 'with' ? words(lang).withDiagram : words(lang).withoutDiagram;

/** Real uses of a question: papers holding a copy that name the classes that sat them. Drafts never count. */
export function useCount(group: Pick<BankGroup, 'usedIn'>): number {
  return group.usedIn.filter((use) => (use.classes?.length ?? 0) > 0).length;
}

/** The earliest use date of any copy (`usedOn`: sat, else made): when the question first appeared. */
function firstSeen(group: Pick<BankGroup, 'rows'>): string {
  let first = '';
  for (const row of group.rows) if (first === '' || row.usedOn < first) first = row.usedOn;
  return first;
}

/** The latest real use's date, '' when never used. */
function lastUsedOn(group: Pick<BankGroup, 'usedIn'>): string {
  return group.usedIn.find((use) => (use.classes?.length ?? 0) > 0)?.usedOn ?? '';
}

/**
 * Groups in the chosen order, ties kept in their incoming order (`groupRows`: newest
 * first), so every sort is deterministic. Uses and dates are read from `full` (each
 * question's every copy, unfiltered) when given: a filter that hides a paper's copy
 * must not make the question look unused or newer.
 *
 * - `leastUsed`: fewest real uses first; among equals, the one used longest ago first.
 * - `oldest`: the question's first appearance (any copy's use date), oldest first.
 * - `marks`: most marks first (the shown copy's total).
 */
export function sortGroups<G extends BankGroup>(
  groups: readonly G[],
  sort: BankSort | undefined,
  full?: ReadonlyMap<string, BankGroup>,
): G[] {
  if (!sort || sort === 'newest') return [...groups];
  const whole = (group: G): BankGroup => full?.get(group.rootId) ?? group;
  const keyed = groups.map((group, at) => ({ group, at, all: whole(group) }));
  const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const compare: (a: (typeof keyed)[number], b: (typeof keyed)[number]) => number =
    sort === 'leastUsed'
      ? (a, b) => useCount(a.all) - useCount(b.all) || byText(lastUsedOn(a.all), lastUsedOn(b.all))
      : sort === 'oldest'
        ? (a, b) => byText(firstSeen(a.all), firstSeen(b.all))
        : (a, b) => (b.group.rows[0]?.marks ?? 0) - (a.group.rows[0]?.marks ?? 0);
  return keyed.sort((a, b) => compare(a, b) || a.at - b.at).map((entry) => entry.group);
}

export const MARKS_BANDS: { value: MarksBand; label: TextKey<typeof M>; min?: number; max?: number }[] = [
  { value: 'any', label: 'marksAny' }, // i18n-ignore: catalogue key
  { value: '1', label: 'marks1', min: 1, max: 1 }, // i18n-ignore: catalogue key
  { value: '2-4', label: 'marks2_4', min: 2, max: 4 }, // i18n-ignore: catalogue key
  { value: '5-8', label: 'marks5_8', min: 5, max: 8 }, // i18n-ignore: catalogue key
  { value: '9+', label: 'marks9', min: 9 }, // i18n-ignore: catalogue key
];

export const SINCE_CHOICES: { value: Since; label: TextKey<typeof M> }[] = [
  { value: 'ever', label: 'sinceEver' }, // i18n-ignore: catalogue key
  { value: 'year', label: 'sinceYear' }, // i18n-ignore: catalogue key
  { value: '12m', label: 'since12m' }, // i18n-ignore: catalogue key
  { value: '6m', label: 'since6m' }, // i18n-ignore: catalogue key
];

/** A marks band's words in the interface language. */
export function marksBandLabel(band: { label: TextKey<typeof M> }, lang: UiLanguage = uiLanguage()): string {
  return words(lang)[band.label];
}

/** A "since" choice's words in the interface language. */
export function sinceLabel(choice: { label: TextKey<typeof M> }, lang: UiLanguage = uiLanguage()): string {
  return words(lang)[choice.label];
}

/** The first day (`YYYY-MM-DD`, local) a use date must reach; undefined = any time. School years start 1 Sep. */
export function sinceDate(since: Since, now: Date): string | undefined {
  if (since === 'ever') return undefined;
  if (since === 'year') return `${now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1}-09-01`;
  const back = new Date(now);
  back.setMonth(back.getMonth() - (since === '12m' ? 12 : 6));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${back.getFullYear()}-${pad(back.getMonth() + 1)}-${pad(back.getDate())}`;
}

/** One entry in the Class filter: a DSE cohort and the classes it has been, or a class with no form in its name. */
export interface ClassChoice {
  /** Stable across renders: `dse:2027` or `class:<key>`. */
  id: string;
  /** "DSE 2027", or the class as first spelled. */
  label: string;
  /** A cohort's classes by school year, "4A 24-25, 5A 5B 25-26"; absent for a plain class. */
  detail?: string;
  target: ClassTarget;
}

/**
 * The Class filter's words for one choice. `closed` fits the closed select (the chosen
 * option shows it); `open` is the whole story, for the open list; `note` repeats a
 * cohort's classes under the select, since the closed label leaves them out.
 */
export function classChoiceText(choice: ClassChoice, lang: UiLanguage = uiLanguage()): { closed: string; open: string; note?: string } {
  const m = words(lang);
  const closed = m.notUsedWith(choice.label);
  if (!choice.detail) return { closed, open: closed };
  return { closed, open: m.notUsedWithOpen(closed, choice.detail), note: m.sameStudents(choice.detail) };
}

/**
 * Whom papers were sat by: each DSE cohort (oldest first), then each class whose name has
 * no form number, by name. Drafts and banks name no one.
 */
export function classChoices(rows: readonly BankRow[]): ClassChoice[] {
  const cohorts = new Map<number, Map<string, { name: string; year: number }>>();
  const plain = new Map<string, string>();
  for (const row of rows) {
    if (row.docKind !== 'paper') continue;
    for (const ref of refsOf(row)) {
      if (ref.cohort === undefined) {
        if (!plain.has(ref.key)) plain.set(ref.key, ref.name);
        continue;
      }
      const year = schoolYearEnd(row.usedOn) ?? 0;
      const members = cohorts.get(ref.cohort) ?? new Map<string, { name: string; year: number }>();
      cohorts.set(ref.cohort, members);
      const member = `${year} ${ref.key}`;
      if (!members.has(member)) members.set(member, { name: ref.name, year });
    }
  }
  const byName = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
  const cohortChoices = [...cohorts]
    .sort(([a], [b]) => a - b)
    .map(([cohort, members]): ClassChoice => {
      const years = new Map<number, string[]>();
      for (const { name, year } of members.values()) years.set(year, [...(years.get(year) ?? []), name]);
      const detail = [...years]
        .sort(([a], [b]) => a - b)
        .map(([year, names]) => `${names.sort(byName).join(' ')} ${schoolYearLabel(year)}`)
        .join(', ');
      return { id: `dse:${cohort}`, label: cohortLabel(cohort), detail, target: { cohort } };
    });
  const plainChoices = [...plain]
    .sort(([, a], [, b]) => byName(a, b))
    .map(([key, name]): ClassChoice => ({ id: `class:${key}`, label: name, target: { key } }));
  return [...cohortChoices, ...plainChoices];
}

/** "Missing 中文" / "Missing English": the filter's words for a language. */
export const missingLabel = (side: BankLang, lang: UiLanguage = uiLanguage()): string =>
  side === 'zh' ? words(lang).missingZh : words(lang).missingEn;

/**
 * The sides a row's printed text lacks: over the Teacher paper when teacher text counts
 * (the preview shows Teacher, or AI Settings include it), else the Student paper's.
 */
export function missingSides(row: Pick<BankRow, 'missing' | 'missingTeacher'>, teacherText: boolean): BankLang[] {
  return (teacherText ? row.missingTeacher : row.missing) ?? [];
}

/**
 * The rows the page's filters admit. Text, topic, type and marks go through `searchRows`;
 * untagged, source, missing language, diagram and "not used with <class> since…" are this page's own.
 */
export function filterRows(
  rows: readonly BankRow[],
  filters: BankFilters,
  now = new Date(),
  opts: { teacherText?: boolean } = {},
): BankRow[] {
  const band = MARKS_BANDS.find((b) => b.value === filters.marks);
  const topic = filters.topic === 'all' || filters.topic === 'untagged' ? undefined : filters.topic;
  const matched = searchRows(rows, {
    text: filters.text,
    ...(topic ? { topic } : {}),
    ...(filters.typeId ? { typeId: filters.typeId } : {}),
    ...(band && band.value !== 'any' ? { marks: { min: band.min, max: band.max } } : {}),
  });
  const cutoff = sinceDate(filters.since, now);
  const target = filters.notUsedWith?.target;
  const used = target
    ? new Set(
        rows
          .filter((row) => rowUsedWith(row, [target]) && (cutoff === undefined || row.usedOn.slice(0, 10) >= cutoff))
          .map((row) => row.rootId),
      )
    : undefined;
  const tagged = filters.topic === 'untagged' ? new Set(rows.filter(hasTopic).map((row) => row.rootId)) : undefined;
  return matched.filter(
    (row) =>
      (!tagged || !tagged.has(row.rootId)) &&
      (filters.source === 'all' || row.docKind === filters.source) &&
      (!filters.pattern || rowHasPattern(row, filters.pattern)) &&
      (!filters.missing || missingSides(row, opts.teacherText ?? false).includes(filters.missing)) &&
      (!filters.diagram || row.hasDiagram === (filters.diagram === 'with')) &&
      (!used || !used.has(row.rootId)),
  );
}

/** One narrowing filter, named the way the empty state says it. */
export interface ActiveFilter {
  key: keyof BankFilters;
  label: string;
}

export function activeFilters(filters: BankFilters, lang: UiLanguage = uiLanguage(), view: LanguageMode = paperLanguage()): ActiveFilter[] {
  const m = words(lang);
  const active: ActiveFilter[] = [];
  if (filters.text.trim()) active.push({ key: 'text', label: m.quoted(filters.text.trim()) });
  if (filters.topic === 'untagged') active.push({ key: 'topic', label: m.filterUntagged });
  else if (filters.topic !== 'all') active.push({ key: 'topic', label: topicTitle(filters.topic, view) });
  if (filters.typeId) active.push({ key: 'typeId', label: typeName(filters.typeId) });
  if (filters.marks !== 'any') {
    const band = MARKS_BANDS.find((b) => b.value === filters.marks);
    active.push({ key: 'marks', label: band ? m[band.label] : '' });
  }
  if (filters.notUsedWith) {
    const choice = SINCE_CHOICES.find((s) => s.value === filters.since);
    active.push({ key: 'notUsedWith', label: m.filterNotUsed(filters.notUsedWith.label, filters.since === 'ever' || !choice ? '' : m[choice.label]) });
  }
  if (filters.source !== 'all') active.push({ key: 'source', label: filters.source === 'bank' ? m.fromBanks : m.fromWorksheets });
  if (filters.pattern) active.push({ key: 'pattern', label: m.filterPattern(filters.pattern.name) });
  if (filters.missing) active.push({ key: 'missing', label: missingLabel(filters.missing, lang) });
  if (filters.diagram) active.push({ key: 'diagram', label: diagramLabel(filters.diagram, lang) });
  return active;
}

/** Filters with one of them back at its default. */
export function clearFilter(filters: BankFilters, key: keyof BankFilters): BankFilters {
  if (key === 'notUsedWith') return { ...filters, notUsedWith: undefined, since: 'ever' };
  if (key === 'typeId') return { ...filters, typeId: undefined };
  if (key === 'pattern') return { ...filters, pattern: undefined };
  if (key === 'missing') return { ...filters, missing: undefined };
  if (key === 'diagram') return { ...filters, diagram: undefined };
  if (key === 'sort') return { ...filters, sort: undefined };
  return { ...filters, [key]: DEFAULT_FILTERS[key] };
}

/** The registry's short label ("MCQ", "LQ"); the plural reads fine unpluralised. */
export function typeName(typeId: string): string {
  const summary = getQuestionType(typeId)?.summary;
  const label = (summary?.short ?? summary?.label)?.en ?? typeId;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** Each distinct version of a group once (its newest copy), newest first. */
export function distinctVersions(group: BankGroup): BankRow[] {
  const seen = new Set<string>();
  return group.rows.filter((row) => {
    if (seen.has(row.contentKey)) return false;
    seen.add(row.contentKey);
    return true;
  });
}

/* ------------------------------------------------------------------------------------ */
/* Selection tray                                                                       */
/* ------------------------------------------------------------------------------------ */

export interface TraySummary {
  count: number;
  marks: number;
  /** Estimated working minutes at the classroom pace (`paperSummary.ts`). */
  minutes: number;
  /** View codes (MCQ topics, sections, codes to sort) by how many picked questions carry them, most first; ties by list order. */
  mix: { code: string; count: number }[];
}

/** One question's minutes, by the paper summary's rule: its type's per-item pace, else marks. */
export function rowMinutes(row: Pick<BankRow, 'typeId' | 'marks'>): number {
  return getQuestionType(row.typeId)?.summary?.minutesPerItem ?? row.marks * MINUTES_PER_MARK.classroom;
}

export function traySummary(rows: readonly Pick<BankRow, 'tags' | 'typeId' | 'marks'>[]): TraySummary {
  const mix = new Map<string, number>();
  for (const row of rows) {
    // A topic of both lists counts as one (`@lq:tax` with `@mcq:tax`); an LQ-only one keeps its own.
    const scheme = schemeFor(row.typeId);
    for (const code of new Set(viewCodesOf(row.tags, scheme).map((found) => codeInScheme(found, 'mcq')))) mix.set(code, (mix.get(code) ?? 0) + 1);
  }
  return {
    count: rows.length,
    marks: rows.reduce((sum, row) => sum + row.marks, 0),
    minutes: roundMinutes(rows.reduce((sum, row) => sum + rowMinutes(row), 0)),
    mix: [...mix]
      .map(([code, count]) => ({ code, count }))
      .sort((a, b) => b.count - a.count || viewOrder(a.code) - viewOrder(b.code)),
  };
}

/** "Price elasticity of demand ×3, Market intervention ×1"; the first three, then "+N more". */
export function mixLabel(mix: TraySummary['mix'], shown = 3, lang: UiLanguage = uiLanguage(), view: LanguageMode = paperLanguage()): string {
  const m = words(lang);
  const head = mix.slice(0, shown).map(({ code, count }) => `${topicName(code, view)} ×${count}`).join(m.sep);
  const rest = mix.length - shown;
  return rest > 0 ? m.mixMore(head, rest) : head;
}

/** The key a picked or focused row is held by; a question is unique within its document. */
export const rowKey = (row: Pick<BankRow, 'docId' | 'questionId'>) => `${row.docId}\u0000${row.questionId}`;

/* ------------------------------------------------------------------------------------ */
/* Targets                                                                              */
/* ------------------------------------------------------------------------------------ */

/**
 * Where "Add to …" puts the picks: the document open last in this session, if it is still
 * saved. Never a guess (the newest paper may be the wrong kind entirely): none opened, or a
 * bank (its rows say so), and there is no "Add to", only "New worksheet from these". A
 * paper open only to look (`kept`, the bank's "open in worksheet") leaves the target as
 * it was before.
 */
export function addTarget(
  summaries: readonly WorksheetSummary[],
  rows: readonly BankRow[],
  lastOpenId: string | undefined,
  kept?: KeptTarget | null,
): WorksheetSummary | undefined {
  const id = kept && kept.lookedAt === lastOpenId ? kept.targetId : lastOpenId;
  return paperTargets(summaries, rows).find((summary) => summary.id === id);
}

/** The documents "Add to" may name: every saved one but a bank (by its index row or its rows). */
export function paperTargets(summaries: readonly WorksheetSummary[], rows: readonly BankRow[]): WorksheetSummary[] {
  const banks = new Set(rows.filter((row) => row.docKind === 'bank').map((row) => row.docId));
  return summaries.filter((summary) => summary.kind !== 'bank' && !banks.has(summary.id));
}

/** The new documents the target picker offers, in its order: what the New worksheet form calls Classroom, Paper 1, Paper 2. */
export const NEW_TARGET_TYPES = ['classroom', 'paper1', 'lqMock'] as const;
export type NewTargetType = (typeof NEW_TARGET_TYPES)[number];

/** A choice in the picker: a document id, or `new:` and a type. Session state only, never stored in a document. */
const NEW_PREFIX = 'new:';
export const newTargetChoice = (type: NewTargetType) => `${NEW_PREFIX}${type}`;

/** Where the picks go: a saved paper, or a new document of a type. */
export type BankTarget = { kind: 'paper'; summary: WorksheetSummary } | { kind: 'new'; documentType: NewTargetType };

/** The default with no paper to add to: a new classroom worksheet, as "New worksheet from these" always made. */
export const NEW_WORKSHEET_TARGET: BankTarget = { kind: 'new', documentType: 'classroom' };

/**
 * The picker's choice as a target. A paper that is gone (trashed, removed) or became a bank
 * falls back to a new classroom worksheet, never to another paper.
 */
export function resolveTarget(
  choice: string | undefined,
  summaries: readonly WorksheetSummary[],
  rows: readonly BankRow[],
): BankTarget {
  if (choice?.startsWith(NEW_PREFIX)) {
    const type = NEW_TARGET_TYPES.find((t) => newTargetChoice(t) === choice);
    return type ? { kind: 'new', documentType: type } : NEW_WORKSHEET_TARGET;
  }
  const summary = choice === undefined ? undefined : paperTargets(summaries, rows).find((s) => s.id === choice);
  return summary ? { kind: 'paper', summary } : NEW_WORKSHEET_TARGET;
}

/**
 * The picker's starting choice: a new document chosen this visit while nothing else was
 * opened since (`kept`, as the picker records it), else `addTarget`'s paper. Undefined
 * when there is none yet (the screen keeps asking until the summaries load).
 */
export function initialTargetChoice(
  summaries: readonly WorksheetSummary[],
  rows: readonly BankRow[],
  lastOpenId: string | undefined,
  kept?: KeptTarget | null,
): string | undefined {
  const keptChoice = kept && kept.lookedAt === lastOpenId ? kept.targetId : undefined;
  if (keptChoice?.startsWith(NEW_PREFIX)) return keptChoice;
  return addTarget(summaries, rows, lastOpenId, kept)?.id;
}

/** The value a target has in the picker. */
export const targetChoiceOf = (target: BankTarget) => (target.kind === 'paper' ? target.summary.id : newTargetChoice(target.documentType));

/**
 * The questions already in the target paper, by `rootId` (any copy, edited or not), with
 * the first copy's printed number: the rail's "In this paper · Q4". Read from the index's
 * rows, so it needs no load; Add to re-checks against the saved paper.
 */
export function rootsInPaper(rows: readonly BankRow[], docId: string | undefined): Map<string, { number?: number }> {
  const out = new Map<string, { number?: number }>();
  if (docId === undefined) return out;
  for (const row of rows) {
    if (row.docId !== docId) continue;
    const seen = out.get(row.rootId);
    if (seen && (seen.number === undefined || (row.number ?? Infinity) >= seen.number)) continue;
    out.set(row.rootId, row.number !== undefined ? { number: row.number } : {});
  }
  return out;
}

/** "11 questions · 3 worksheets · 1 bank". */
export function bankCountLabel(coverage: Pick<Coverage, 'total' | 'papers' | 'banks'>, lang: UiLanguage = uiLanguage()): string {
  // A no-break space: a narrow column wraps between the parts, never inside "1 bank".
  const m = words(lang);
  return [m.countQuestions(coverage.total), m.countWorksheets(coverage.papers), ...(coverage.banks ? [m.countBanks(coverage.banks)] : [])].join(' · ');
}

/**
 * The preview's Topics lines: each MCQ topic (or section, or code still to sort) the tags
 * fall under, with its name, then the free tags as stored; 題型 are listed apart
 * (`patternLines`). EDB codes and `@mcq:` tags are read through the view, never listed raw.
 */
export function tagLines(
  tags: readonly string[],
  view: LanguageMode = paperLanguage(),
  scheme: TopicSchemeId = 'mcq',
): { code: string; name?: string }[] {
  const codes = new Set(viewCodesOf(tags, scheme));
  return viewTagList(tags, scheme).map((code) => (codes.has(code) ? { code, name: tagName(code, view) } : { code }));
}

/** A row's 題型 as the preview lists them: sub-topic code and name. */
export function patternLines(tags: readonly string[]): { topic: string; name: string }[] {
  return tags.flatMap((tag) => {
    const ref = parsePatternTag(tag);
    return ref ? [ref] : [];
  });
}
