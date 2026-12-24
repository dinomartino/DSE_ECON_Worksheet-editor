'use client';

import { useEffect, useMemo, useState } from 'react';
import { useSettings } from '@/settings/store';
import { PAST_PAPER_SETTINGS, sourceUrl, type PastPaperView } from '@/pastpapers/config';
import { listedTopics, usePastPaperBank, type TopicState } from '@/pastpapers/bank';
import { matchItem, packTopicId, papersOf, paperKey, sourceKey, yearSpan, type PastPaperItem, type SearchRow, type SourceInfo } from '@/pastpapers/pack';
import { compareByYear, isWholeQuestion, longByYear, onePerQuestion, sittingOfPaper, yearSelection } from '@/pastpapers/years';

/**
 * What both views of the Past paper bank share (the screen and the editor's 題庫 tab): the
 * list, the topic open, the filters and the items they leave. View state only, kept for the
 * session in sessionStorage; never document data.
 */

export type ExamFilter = SourceInfo['exam'];
export const EXAMS: readonly ExamFilter[] = ['HKCEE', 'HKALE', 'HKDSE'];

export interface BrowseFilters {
  words: string;
  exams: ExamFilter[];
  from?: number;
  to?: number;
  /** Search every topic, not just the open one (by the list's search index when it has one). */
  everywhere: boolean;
  /** One paper of every topic, in its question order (`paperKey`, `DSE2016/P1`). */
  paper?: string;
  /** Long questions only: at most this many marks (the ≤ marks filter). */
  maxMarks?: number;
}

/** MC questions or long questions (the list's `lq` block): the bank's MC / LQ switch. */
export type BankKind = 'mc' | 'lq';

/**
 * One question of what the filters leave: the loaded question when its topic is downloaded,
 * else (a search across the bank by the index) the index row to show until it is.
 */
export interface BrowseEntry {
  key: string;
  topicId: string;
  tag: string;
  item?: PastPaperItem;
  row?: SearchRow;
}

export const NO_FILTERS: BrowseFilters = { words: '', exams: [], everywhere: false };

const TOPIC_KEY = 'econ-pastpaper-topic';
const SITTING_KEY = 'econ-pastpaper-year';
const KIND_KEY = 'econ-pastpaper-kind';

function readSession(key: string): string | undefined {
  try {
    return globalThis.sessionStorage?.getItem(key) ?? undefined;
  } catch {
    return undefined;
  }
}

function keepSession(key: string, value: string) {
  try {
    globalThis.sessionStorage?.setItem(key, value);
  } catch {
    // Private mode: the choice is simply not remembered.
  }
}

/**
 * `reference`: the studio's reference picker. It has no Arrange (a bank last seen in Arrange
 * opens By topic there), and lists a whole DRQ's parts after it, as By topic files them.
 */
export function usePastPaperBrowse({ reference = false }: { reference?: boolean } = {}) {
  const [settings, setSettings] = useSettings(PAST_PAPER_SETTINGS);
  const base = sourceUrl(settings);
  const bank = usePastPaperBank();
  const [topicId, setTopicId] = useState<string | undefined>(() => readSession(TOPIC_KEY));
  const [sittingId, setSittingId] = useState<string | undefined>(() => readSession(SITTING_KEY));
  const [filters, setFilters] = useState<BrowseFilters>(NO_FILTERS);
  const [chosenKind, setChosenKind] = useState<BankKind>(() => (readSession(KIND_KEY) === 'lq' ? 'lq' : 'mc'));
  /** By topic or by year (k-0497): the last one chosen, remembered on this computer. */
  const view: PastPaperView = reference && settings.view === 'arrange' ? 'topic' : settings.view;
  const byYear = view === 'year';

  // Opened (again) whenever the source changes; once per source otherwise.
  useEffect(() => {
    void usePastPaperBank.getState().open();
  }, [base]);

  /**
   * MC or long questions: LQ only when the list has an `lq` block. By topic shows its excerpts;
   * By year every question (k-1083, u-lqct): a DRQ the bank also holds whole (`lq.whole`,
   * k-0830) whole, the others as their excerpts, a question's together. Arrange reads MC.
   */
  const lqBlock = bank.manifest?.lq;
  const lqListed = lqBlock !== undefined && view !== 'arrange';
  const kind: BankKind = lqListed && chosenKind === 'lq' ? 'lq' : 'mc';
  const longYears = kind === 'lq' && byYear;
  /** The questions By year shows whole, each in a file of its own. */
  const whole = longYears ? lqBlock?.whole : undefined;
  const manifestTopics = kind === 'lq' ? bank.manifest?.lq?.topics : bank.manifest?.topics;
  const topics = useMemo(() => manifestTopics ?? [], [manifestTopics]);
  const topic = topics.find((t) => t.id === topicId) ?? topics[0];

  useEffect(() => {
    if (!topic) return;
    keepSession(TOPIC_KEY, topic.id);
    // By year shows no topic: a year's questions download their topics as they are reached.
    // (Arrange lists the bank off the search index; the 題庫 tab reads it as By topic.)
    if (!byYear) void usePastPaperBank.getState().topic(topic.id);
  }, [topic, byYear]);

  const topicState: TopicState | undefined = topic ? bank.topics[topic.id] : undefined;
  const loadedTopics = useMemo(
    () => [...topics, ...(whole?.entries ?? [])].flatMap((t) => {
      const state = bank.topics[t.id];
      return state?.state === 'ready' ? [state.data] : [];
    }),
    [topics, whole, bank.topics],
  );

  const index = useMemo(() => {
    if (kind !== 'lq') return bank.manifest?.search;
    return longYears && lqBlock?.search ? longByYear(lqBlock.search, whole?.search ?? [], reference) : lqBlock?.search;
  }, [kind, bank.manifest, longYears, lqBlock, whole, reference]);
  const words = filters.words.trim();

  // A list with whole questions but no index of the others: the whole ones (a file each) are read to list them.
  const unlisted = index === undefined ? whole : undefined;
  useEffect(() => {
    for (const entry of unlisted?.entries ?? []) void usePastPaperBank.getState().topic(entry.id);
  }, [unlisted]);

  const loadedItems = useMemo(() => {
    const all = loadedTopics.flatMap((t) => t.items);
    return longYears ? longByYear(all.filter((item) => !isWholeQuestion(item)), all.filter(isWholeQuestion), reference) : all;
  }, [loadedTopics, longYears, reference]);
  const everything: readonly (SearchRow | PastPaperItem)[] = useMemo(() => (index && index.length > 0 ? index : loadedItems), [index, loadedItems]);
  const years = useMemo(() => yearSpan(everything), [everything]);
  const papers = useMemo(() => papersOf(everything), [everything]);
  /** The long questions' distinct totals, for the ≤ marks filter (none for MC). */
  const marksOnOffer = useMemo(
    () => (kind === 'lq' ? [...new Set(everything.flatMap((q) => (q.marks !== undefined ? [q.marks] : [])))].sort((a, b) => a - b) : []),
    [everything, kind],
  );

  /** A search of the whole bank, not the open topic or year. */
  const searchingAll = filters.everywhere && words !== '';
  // By year (k-0497): every paper under its exam and year, the open year, its questions' filter.
  // A year counts questions: a long question's excerpts are one.
  const counted = useMemo(() => (longYears ? onePerQuestion(everything) : everything), [everything, longYears]);
  const year = useMemo(() => yearSelection(counted, filters, sittingId, searchingAll), [counted, filters, sittingId, searchingAll]);
  const yearGroups = year.groups;
  const sitting = year.sitting;
  const yearPaper = byYear ? year.paper : undefined;

  useEffect(() => {
    if (byYear && sitting) keepSession(SITTING_KEY, sitting.key);
  }, [byYear, sitting]);

  /** The bank as a whole, not the open topic: a search of every topic, one paper, or (by year) a year. */
  const acrossBank = byYear || filters.paper !== undefined || searchingAll;
  const query = {
    ...(byYear ? year.query : { words: filters.words, exams: filters.exams, from: filters.from, to: filters.to, paper: filters.paper }),
    ...(kind === 'lq' && filters.maxMarks !== undefined ? { maxMarks: filters.maxMarks } : {}),
  };
  /** In question order: one paper, or (by year) exam, newest year, paper, number. */
  const ordered = byYear || filters.paper !== undefined;

  const itemByTag = useMemo(() => {
    const map = new Map<string, PastPaperItem>();
    for (const t of loadedTopics) for (const item of t.items) if (item.source.tag) map.set(`${item.topicId}|${sourceKey(item.source)}`, item);
    return map;
  }, [loadedTopics]);

  const pool: PastPaperItem[] = useMemo(() => {
    if (acrossBank) return loadedItems;
    return topicState?.state === 'ready' ? topicState.data.items : [];
  }, [acrossBank, loadedItems, topicState]);

  // Two excerpts of one long question keep the paper's part order.
  const byNumber = (a: { source: SourceInfo }, b: { source: SourceInfo }) =>
    (byYear ? compareByYear(a.source, b.source) : (a.source.number ?? 0) - (b.source.number ?? 0)) ||
    sourceKey(a.source).localeCompare(sourceKey(b.source));

  const entries: BrowseEntry[] = useMemo(() => {
    if (acrossBank && index) {
      const rows = index.filter((row) => matchItem(row, query));
      if (ordered) rows.sort(byNumber);
      return rows.map((row) => {
        const key = `${row.topicId}|${sourceKey(row.source)}`;
        const item = itemByTag.get(key);
        return { key, topicId: row.topicId, tag: row.source.tag, row, ...(item ? { item } : {}) };
      });
    }
    const items = pool.filter((item) => matchItem(item, query));
    if (ordered) items.sort(byNumber);
    return items.map((item) => ({ key: `${item.topicId}|${item.question.id}`, topicId: item.topicId, tag: item.source.tag, item }));
    // `query` is rebuilt from `filters` each render; `filters`, the view and the year are the real dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [acrossBank, index, pool, filters, itemByTag, byYear, year, kind]);

  const items = useMemo(() => entries.flatMap((entry) => (entry.item ? [entry.item] : [])), [entries]);
  /** How many the filters chose from: by year, the open year (or paper) unless the whole bank is searched. */
  const poolSize =
    byYear && !searchingAll
      ? (yearPaper ? sitting?.papers.find((p) => p.key === yearPaper)?.questions : sitting?.questions) ?? 0
      : longYears
        ? counted.length
        : acrossBank && index
          ? index.length
          : pool.length;
  /** How many questions the entries are: by year, a long question's excerpts count as one. */
  const shownCount = useMemo(() => (longYears ? new Set(entries.map((entry) => entry.tag)).size : entries.length), [entries, longYears]);

  // Every downloaded topic of both kinds: a pick stays a pick across the MC / LQ switch.
  const manifest = bank.manifest;
  const everyLoaded = useMemo(
    () => (manifest ? listedTopics(manifest) : []).flatMap((t) => {
      const state = bank.topics[t.id];
      return state?.state === 'ready' ? [state.data] : [];
    }),
    [manifest, bank.topics],
  );
  const docOf = useMemo(() => new Map(everyLoaded.map((t) => [t.entry.id, t.doc])), [everyLoaded]);
  const allLoaded = useMemo(() => loadedTopics.flatMap((t) => t.items), [loadedTopics]);
  const everyItem = useMemo(() => everyLoaded.flatMap((t) => t.items), [everyLoaded]);
  const filtered =
    words !== '' ||
    filters.exams.length > 0 ||
    filters.from !== undefined ||
    filters.to !== undefined ||
    filters.paper !== undefined ||
    (kind === 'lq' && filters.maxMarks !== undefined);

  return {
    bank,
    base,
    topics,
    topic,
    topicState,
    setTopic: (id: string) => setTopicId(id),
    /** MC or long questions, and whether this view of the list offers long questions at all (the switch is drawn only then). */
    kind,
    lqListed,
    /** By year's long questions: a question's excerpts together, a DRQ whole. */
    longYears,
    /** Every question of that list, whatever the filters. */
    longYearsTotal: longYears ? counted.length : undefined,
    /** To MC or LQ: the same topic when the other kind has it (`opportunity-cost` ↔ `lq:opportunity-cost`), else its first. */
    setKind: (next: BankKind) => {
      if (next === kind) return;
      setChosenKind(next);
      keepSession(KIND_KEY, next);
      const other = next === 'lq' ? bank.manifest?.lq?.topics : bank.manifest?.topics;
      const same = topic ? other?.find((t) => packTopicId(t) === packTopicId(topic)) : undefined;
      setTopicId(same?.id ?? other?.[0]?.id);
      // A paper or ≤ marks of the other kind would read as a filter that matches nothing.
      if (filters.paper !== undefined || filters.maxMarks !== undefined) setFilters({ ...filters, paper: undefined, maxMarks: undefined });
    },
    view,
    /**
     * By topic or by year. Going to By year opens the paper the Paper filter had chosen; going
     * back to By topic drops the year's paper, which would otherwise read as "one paper of every topic".
     */
    setView: (next: PastPaperView) => {
      if (next === view) return;
      setSettings({ view: next });
      if (next === 'year' && filters.paper !== undefined) setSittingId(sittingOfPaper(filters.paper));
      if (next !== 'year' && filters.paper !== undefined) setFilters({ ...filters, paper: undefined });
    },
    yearGroups,
    sitting,
    yearPaper,
    /** Open a year (and drop a paper of the last one). */
    setSitting: (key: string) => {
      setSittingId(key);
      if (filters.paper !== undefined && sittingOfPaper(filters.paper) !== key) setFilters({ ...filters, paper: undefined });
    },
    searchingAll,
    filters,
    setFilters,
    filtered,
    pool,
    poolSize,
    shownCount,
    entries,
    items,
    years,
    papers,
    marksOnOffer,
    docOf,
    /** The list has a search index: a search of every topic downloads only what it shows. */
    indexed: index !== undefined,
    acrossBank,
    loadedCount: loadedTopics.filter((t) => !isWholeQuestion({ topicId: t.entry.id })).length,
    /** Every item of every topic of this kind downloaded so far (Arrange reads it). */
    allLoaded,
    /** Every item downloaded so far, MC and LQ, for picks that span topics and the switch. */
    everyItem,
  };
}

export type PastPaperBrowse = ReturnType<typeof usePastPaperBrowse>;

/** A pick: the topic and question it names (one question, by id, in one topic file). */
export interface Pick {
  topicId: string;
  questionId: string;
  /** Of a whole question, only these parts (the paper's letters, `pastpapers/whole.ts`); absent = all of it. */
  parts?: readonly string[];
}

export const pickKey = (pick: Pick) => `${pick.topicId}|${pick.questionId}`;

export { paperKey };
