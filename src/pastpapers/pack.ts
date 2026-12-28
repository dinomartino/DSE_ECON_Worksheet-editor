import { rowsOf } from '@/library/indexer';
import { stimuliServing } from '@/library/stimuli';
import { migrate } from '@/model/migrations';
import { plain } from '@/model/text';
import { isTopicCode, stringTags } from '@/model/topics';
import { addViewCode, mcqCovers, viewCodesOf } from '@/model/mcqView';
import { questionTagSlots, tagStateOf, withTagState } from '@/model/tagSlots';
import { lqTag, lqTopic, mcqTag, mcqTopic } from '@/model/topicSchemes';
import type { MarkScheme } from '@/model/markSchemeTypes';
import type { BiText, ContentBlock, LanguageMode, LayoutElement, McqQuestion, Question, QuestionPart, StructuredQuestion, TableBlock, Worksheet } from '@/model/types';
import { questionMarks } from '@/model/marks';
import { getQuestionType } from '@/registry';
import { fitTableToContent, tableFitPlace, type TableFitPlace } from '@/model/tableFit';
import { DEFAULT_PAGE_METRICS, pageMetricsOf, type PageMetrics } from '@/render/ir';
import { PART_TOKEN, partsSuffix, shortSource } from '@/render/questionSource';

/**
 * Reading the Past paper bank's files (k-0443). The question bank pack is written by another
 * tool (the past-paper bank's exporter, outside this repo) and may still change, so
 * every reader here is tolerant: a field it does not know is ignored, a malformed entry
 * drops only itself, and nothing here throws on data.
 *
 * What the editor needs from the export (also in docs/design/pastpaper-bank.md):
 *  - `manifest.json`: `topics[]` with `id` and `file`; optional `title {en, zh}`,
 *    `questions`, `bytes`, `sha256`, `syllabusOrder`, `syllabus` (topic codes); optional
 *    `enabled` (false = off).
 *  - `topics/<id>.json`: an editor document the editor's own loader (`migrate`) opens;
 *    questions of a type this build does not know are left out and counted.
 *  - per question: a tag `CE2011/P2/Q8` (exam, year, paper, number) for the source filters,
 *    `provenance {en, zh}` for the source line, `lineage.rootId` stable across exports.
 *  - a shared stimulus: a `stimulus` layout element directly before its questions in `flow`.
 *  - optionally an `lq` block: long questions, listed apart so released builds never see them
 *    (docs/design/pastpaper-bank.md § Long questions).
 */

/**
 * The one format name a manifest may carry (`format`); none at all is the usual case (the
 * published bank names none). Any other name is some other JSON, refused. A later major
 * version is still read, tolerantly.
 */
export const PACK_FORMAT = 'question-bank-pack';

export interface TopicEntry {
  id: string;
  title: { en: string; zh: string };
  /** Position in the syllabus; the list's order. */
  order: number;
  /** Questions in the file, as the manifest says (before this build drops any). */
  questions?: number;
  bytes?: number;
  /** Lower-case hex; when present a download must match it to be kept. */
  sha256?: string;
  file: string;
  /**
   * The editor's topic codes the topic covers (`["C.ped", "C.pes"]`, `["G"]`; `model/topics.ts`),
   * the same codes the export stamps on its questions' tags: the picker groups topics under
   * their syllabus part by these (k-0446). Absent in an older export.
   */
  syllabus?: string[];
  /**
   * A long-question topic (the list's `lq` block). Its `id` here is `lq:` + the list's id, so
   * it never meets the MC topic of the same name in the picker, the store or a pick.
   */
  kind?: 'lq';
  /** A whole question's own file (`LqBlock.whole`), not a topic: which LQ topic each of its leaves is filed under. */
  whole?: Readonly<Record<string, string>>;
}

/** The prefix a whole question's entry carries in memory (`lqw:DSE2021/P2/Q12`): never a topic's. */
export const LQ_WHOLE_PREFIX = 'lqw:';

/** The prefix a long-question topic's id carries in memory (`TopicEntry.kind`). */
export const LQ_TOPIC_PREFIX = 'lq:';

/** A topic's id as the list writes it: `opportunity-cost` for both MC and `lq:opportunity-cost`. */
export const packTopicId = (entry: Pick<TopicEntry, 'id' | 'kind'>) =>
  entry.kind === 'lq' && entry.id.startsWith(LQ_TOPIC_PREFIX) ? entry.id.slice(LQ_TOPIC_PREFIX.length) : entry.id;

/**
 * The list's long questions (`lq`, docs/design/pastpaper-bank.md § Long questions). Absent
 * when the list has none, turns them off (`lq.enabled: false`) or is of a later `lq.version`.
 */
export interface LqBlock {
  version: number;
  topics: TopicEntry[];
  /** Excerpts, as the list says, else the topics' sum. */
  questions: number;
  /** One row per excerpt (`source` + `parts`); absent in a list without it. */
  search?: SearchRow[];
  /** Questions the bank also holds whole (k-0830), for By year; absent in a list without any. */
  whole?: WholeBlock;
}

/**
 * Whole questions (`lq.whole`): the data-response questions with every Source and part, one
 * file each, beside their excerpts. A build before k-0830 reads `lq.topics` and `lq.search`
 * only and never sees them.
 */
export interface WholeBlock {
  /** One per question, id `lqw:<tag>`: loaded, kept and dropped as a topic file is. */
  entries: TopicEntry[];
  /** One row per question, `topicId` its entry's id. */
  search: SearchRow[];
}

/** The `lq.whole` versions this reader understands; a later one is ignored, the excerpts kept. */
export const WHOLE_VERSION = 1;

/** The `lq` versions this reader understands; a later one is ignored and MC is kept. */
export const LQ_VERSION = 1;

export interface Manifest {
  enabled: boolean;
  version: number;
  topics: TopicEntry[];
  /** Total questions, as the manifest says, else the topics' sum. */
  questions: number;
  /**
   * The search index (`search` in the list, k-0444): one row per question of every topic, so
   * a search across the bank needs no topic downloaded. Absent in an older export, or one
   * of a later index version: the screen then offers to download every topic instead.
   */
  search?: SearchRow[];
  /** Long questions, beside MC; never mixed into `topics` or `search`. */
  lq?: LqBlock;
}

/** One question in the search index. */
export interface SearchRow {
  topicId: string;
  source: SourceInfo;
  /** Plain words of the question in reading order (its shared passage first), as exported. */
  en: string;
  zh: string;
  /** Pictures in the question and its passage (0 when the export says none). */
  pictures: number;
  /** Lower-cased: both languages, the source line in both languages and the tag. */
  searchText: string;
  /** A long-question excerpt's total marks, as the index says (`lq.search`). */
  marks?: number;
  /** A whole question's Sources, by letter (`['A', 'B', 'C']`). */
  sources?: string[];
}

/** The index versions this reader understands; a later one is ignored, not misread. */
export const SEARCH_VERSION = 1;

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown) => (typeof x === 'string' ? x : undefined);
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);

/**
 * A list's topic rows, MC (`topics`) or long questions (`lq.topics`, the same shape): entries
 * without an id or a file are dropped, duplicates keep the first, in syllabus order.
 */
function parseTopicRows(rows: readonly unknown[], kind?: 'lq'): TopicEntry[] {
  const seen = new Set<string>();
  const topics: TopicEntry[] = [];
  rows.forEach((entry, index) => {
    if (!isObject(entry)) return;
    const id = str(entry.id)?.trim();
    const file = str(entry.file)?.trim();
    if (!id || !file || seen.has(id)) return;
    seen.add(id);
    const title = isObject(entry.title) ? entry.title : {};
    const mcq = mcqTopic(id);
    const packEn = str(title.en) ?? str(entry.title);
    // One of the teacher's MCQ topics is named as the editor names it everywhere (k-0569,
    // Mentor's current wording), whatever an older export wrote. A long-question topic is
    // named by its pack first (the user's u-6yzr): the exporter renames it without an editor
    // change; the editor's name stands in only where the pack gives none.
    const pack = kind === 'lq';
    const filled = (x: string | undefined) => (x?.trim() ? x.trim() : undefined);
    const en = (pack ? filled(packEn) ?? mcq?.en : mcq?.en ?? packEn) ?? id;
    const zh = (pack ? filled(str(title.zh)) ?? mcq?.zh : mcq?.zh ?? str(title.zh)) ?? en;
    const sha = str(entry.sha256)?.toLowerCase();
    const codes = (Array.isArray(entry.syllabus) ? entry.syllabus : [entry.syllabus]).filter((code): code is string => isTopicCode(code));
    topics.push({
      id: kind === 'lq' ? LQ_TOPIC_PREFIX + id : id,
      file,
      title: { en, zh },
      order: num(entry.syllabusOrder) ?? index + 1,
      ...(num(entry.questions) !== undefined ? { questions: num(entry.questions) } : {}),
      ...(num(entry.bytes) !== undefined ? { bytes: num(entry.bytes) } : {}),
      ...(sha && /^[0-9a-f]{64}$/.test(sha) ? { sha256: sha } : {}),
      ...(codes.length > 0 ? { syllabus: [...new Set(codes)] } : {}),
      ...(kind ? { kind } : {}),
    });
  });
  return topics.sort((a, b) => a.order - b.order);
}

/** A manifest, or why not. Entries without an id or a file are dropped; duplicates keep the first. */
export function parseManifest(raw: unknown): Manifest | { error: 'format' } {
  if (!isObject(raw) || !Array.isArray(raw.topics)) return { error: 'format' };
  const format = str(raw.format);
  if (format !== undefined && format !== PACK_FORMAT) return { error: 'format' };
  const topics = parseTopicRows(raw.topics);
  const sum = topics.reduce((total, t) => total + (t.questions ?? 0), 0);
  const search = parseSearch(raw.search, topics);
  const lq = parseLq(raw.lq);
  return {
    enabled: raw.enabled !== false,
    version: num(raw.version) ?? 1,
    topics,
    questions: num(raw.questions) ?? sum,
    ...(search ? { search } : {}),
    ...(lq ? { lq } : {}),
  };
}

/**
 * The list's `lq` block: read as tolerantly as the rest, and dropped whole (MC untouched)
 * when it is off, of a later version, not a block, or names no topic this build can read.
 */
export function parseLq(raw: unknown): LqBlock | undefined {
  if (!isObject(raw) || !Array.isArray(raw.topics) || raw.enabled === false) return undefined;
  const version = num(raw.version) ?? 1;
  if (version > LQ_VERSION) return undefined;
  const topics = parseTopicRows(raw.topics, 'lq');
  if (topics.length === 0) return undefined;
  const search = parseSearch(raw.search, topics);
  const whole = parseWhole(raw.whole);
  return {
    version,
    topics,
    questions: num(raw.questions) ?? topics.reduce((total, t) => total + (t.questions ?? 0), 0),
    ...(search ? { search } : {}),
    ...(whole ? { whole } : {}),
  };
}

/**
 * The list's `lq.whole` block, tolerant like the rest: a row without a paper's tag or a file, or
 * of a kind this build does not know, is dropped; undefined when it is off, of a later version,
 * or holds nothing this build can read.
 */
export function parseWhole(raw: unknown): WholeBlock | undefined {
  if (!isObject(raw) || !Array.isArray(raw.questions) || raw.enabled === false) return undefined;
  if ((num(raw.version) ?? 1) > WHOLE_VERSION) return undefined;
  const entries: TopicEntry[] = [];
  const search: SearchRow[] = [];
  const seen = new Set<string>();
  raw.questions.forEach((row, index) => {
    if (!isObject(row) || row.kind !== 'drq') return;
    const tag = str(row.source)?.trim();
    const file = str(row.file)?.trim();
    const source = sourceOf({ tags: tag ? [tag] : [] });
    if (!tag || !file || source.exam === 'other' || seen.has(tag)) return;
    seen.add(tag);
    const id = LQ_WHOLE_PREFIX + tag;
    const sha = str(row.sha256)?.toLowerCase();
    const label = sourceLabel(source);
    const words = (x: unknown) => (str(x) ?? '').replace(/\s+/g, ' ').trim();
    const en = words(row.en);
    const zh = words(row.zh);
    const marks = num(row.marks);
    const sources = Array.isArray(row.sources) ? row.sources.filter((x): x is string => typeof x === 'string' && /^[A-Z]$/.test(x)) : [];
    entries.push({
      id,
      file,
      title: label,
      order: index + 1,
      questions: 1,
      ...(num(row.bytes) !== undefined ? { bytes: num(row.bytes) } : {}),
      ...(sha && /^[0-9a-f]{64}$/.test(sha) ? { sha256: sha } : {}),
      kind: 'lq',
      whole: isObject(row.topics) ? Object.fromEntries(Object.entries(row.topics).filter((pair): pair is [string, string] => typeof pair[1] === 'string')) : {},
    });
    search.push({
      topicId: id,
      source,
      en,
      zh,
      pictures: Math.max(0, Math.floor(num(row.pictures) ?? 0)),
      searchText: [en, zh, label.en, label.zh, tag].join(' ').toLowerCase(),
      ...(marks !== undefined && marks >= 0 ? { marks } : {}),
      ...(sources.length > 0 ? { sources } : {}),
    });
  });
  return entries.length > 0 ? { entries, search } : undefined;
}

/**
 * The list's `search` block (or `lq.search`), tolerant like the rest: a row naming no listed
 * topic or no source tag is dropped, a second row of one question keeps the first, missing
 * words read as none. A long-question row is known by its tag **and** its parts
 * (`sourceKey`: `DSE2014/P2/Q2(c)`), since one question's parts sit in several topics; a row
 * whose `parts` this build cannot read is dropped. Rows come out in the list's topic order,
 * each topic's in the order given.
 */
export function parseSearch(raw: unknown, topics: readonly TopicEntry[]): SearchRow[] | undefined {
  if (!isObject(raw) || !Array.isArray(raw.questions)) return undefined;
  const version = num(raw.version) ?? 1;
  if (version > SEARCH_VERSION) return undefined;
  const order = new Map(topics.map((t, i) => [packTopicId(t), i]));
  const idOf = new Map(topics.map((t) => [packTopicId(t), t.id]));
  const seen = new Set<string>();
  const rows: SearchRow[] = [];
  for (const entry of raw.questions) {
    if (!isObject(entry)) continue;
    const listed = str(entry.topic);
    const tag = str(entry.source)?.trim();
    if (!listed || !order.has(listed) || !tag) continue;
    const parts = entry.parts === undefined ? undefined : readPartList(entry.parts);
    if (parts === null) continue;
    const base = sourceOf({ tags: [tag] });
    if (base.exam === 'other') continue;
    const source: SourceInfo = parts ? { ...base, parts } : base;
    const key = sourceKey(source);
    if (seen.has(key)) continue;
    seen.add(key);
    const en = (str(entry.en) ?? '').replace(/\s+/g, ' ').trim();
    const zh = (str(entry.zh) ?? '').replace(/\s+/g, ' ').trim();
    const pictures = Math.max(0, Math.floor(num(entry.pictures) ?? 0));
    const marks = num(entry.marks);
    const label = sourceLabel(source);
    rows.push({
      topicId: idOf.get(listed)!,
      source,
      en,
      zh,
      pictures,
      searchText: [en, zh, label.en, label.zh, key].join(' ').toLowerCase(),
      ...(marks !== undefined && marks >= 0 ? { marks } : {}),
    });
  }
  const rank = new Map(topics.map((t, i) => [t.id, i]));
  rows.sort((a, b) => rank.get(a.topicId)! - rank.get(b.topicId)!);
  return rows;
}

/** An index row's `parts`: tokens (`c`, `c/ii`), none empty or repeated; `null` when unreadable, undefined when empty. */
function readPartList(raw: unknown): string[] | undefined | null {
  if (!Array.isArray(raw)) return null;
  const parts = raw.map((part) => (typeof part === 'string' ? part.trim() : ''));
  if (parts.some((part) => !PART_TOKEN.test(part)) || new Set(parts).size !== parts.length) return null;
  return parts.length > 0 ? parts : undefined;
}

const PAPER_EN = { HKCEE: 'HKCEE', HKALE: 'HKALE', HKDSE: 'HKDSE', other: '' } as const;
const PAPER_ZH = { HKCEE: '香港中學會考', HKALE: '香港高級程度會考', HKDSE: '香港中學文憑考試', other: '' } as const;
const ZH_NUMERALS = ['', '一', '二', '三', '四', '五'];

/** When a paper was set, as its source line spells it: "2016", "Sample Paper" / "樣本試卷". */
export function whenLabel(source: Pick<SourceInfo, 'year' | 'special'>): { en: string; zh: string } {
  if (source.special === 'SP') return { en: 'Sample Paper', zh: '樣本試卷' };
  if (source.special === 'SP2025') return { en: 'Sample Paper (2025)', zh: '樣本試卷（2025）' };
  if (source.special === 'PP') return { en: 'Practice Paper', zh: '練習卷' };
  const year = String(source.year ?? '');
  return { en: year, zh: year };
}

/** An exam year, as its source lines spell it: "HKDSE 2016" / "香港中學文憑考試 2016". */
export function sittingLabel(source: SourceInfo): { en: string; zh: string } {
  if (source.exam === 'other') return { en: source.tag, zh: source.tag };
  const when = whenLabel(source);
  return { en: `${PAPER_EN[source.exam]} ${when.en}`, zh: `${PAPER_ZH[source.exam]} ${when.zh}` };
}

/** A paper's own name, as its source line spells it: "Paper 1" / "卷一". */
export function paperLabel(source: Pick<SourceInfo, 'paper'>): { en: string; zh: string } {
  const paper = source.paper ?? 1;
  return { en: `Paper ${paper}`, zh: `卷${ZH_NUMERALS[paper] ?? paper}` };
}

/**
 * The paper a source names, as the export's own source lines spell it ("HKDSE 2016 Paper 1",
 * "香港中學文憑考試 2016 卷一"); with `number`, the question too ("… Q34", "… 第 34 題").
 * Printed text of the data, not interface wording.
 */
export function sourceLabel(source: SourceInfo, withNumber = true): { en: string; zh: string } {
  if (source.exam === 'other') return { en: source.tag, zh: source.tag };
  const when = whenLabel(source);
  const paper = paperLabel(source);
  const en = `${PAPER_EN[source.exam]} ${when.en} ${paper.en}`;
  const zh = `${PAPER_ZH[source.exam]} ${when.zh} ${paper.zh}`;
  if (!withNumber || source.number === undefined) return { en, zh };
  return { en: `${en} Q${source.number}${partsSuffix(source.parts)}`, zh: `${zh} 第 ${source.number}${partsSuffix(source.parts, '、')} 題` };
}

/**
 * The short source label (user u-rvgs, k-0556): the editor's own Short form of Show source
 * (u-z6ft, `render/questionSource.ts:shortSource`), "DSE2024/P1/Q38", "DSESP/P1/Q3",
 * "CE1990/P2/Q47", the same in English and 中文, so a row in the bank and the line printed
 * on a paper in Short read alike. A tag of no known exam is shown as it is.
 */
export function shortSourceLabel(source: SourceInfo): string {
  if (source.exam === 'other' || source.paper === undefined || source.number === undefined) return source.tag;
  const exam = source.exam === 'HKCEE' ? 'CE' : source.exam === 'HKALE' ? 'AL' : 'DSE';
  const when = source.special ?? (source.year !== undefined ? String(source.year) : undefined);
  if (when === undefined) return source.tag;
  return shortSource({ exam, when, paper: source.paper, number: source.number, ...(source.parts ? { parts: source.parts } : {}) }, 'short');
}

/**
 * A name from the pack ({en, zh}: a topic, a paper, a source) in the language the questions
 * are shown in, never the interface's: pack names are paper words, as curriculum names are
 * (`topicNamesFor`, SYSTEM_ARCHITECTURE § Curriculum names are paper-side). The other side
 * when this one is empty; `wide` gives both names for a bilingual view, `tight` English.
 */
export function packName(name: { en: string; zh: string }, view: LanguageMode, room: 'tight' | 'wide' = 'tight'): string {
  const en = name.en.trim();
  const zh = name.zh.trim();
  if (view === 'zh') return zh || en;
  if (view === 'bilingual' && room === 'wide' && en && zh && en !== zh) return `${en} ${zh}`;
  return en || zh;
}

/** The paper a source tag belongs to: `DSE2016/P1` of `DSE2016/P1/Q34`; '' without a tag. */
export const paperKey = (source: SourceInfo) => source.tag.replace(/\/Q\d+$/, '');

/** The exam year a source tag belongs to: `DSE2016` of `DSE2016/P1/Q34`, `DSESP`; '' without a tag. */
export const sittingKey = (source: SourceInfo) => source.tag.split('/')[0] ?? '';

/** Where a question comes from, read off its source tag (`CE2011/P2/Q8`). */
export interface SourceInfo {
  exam: 'HKCEE' | 'HKALE' | 'HKDSE' | 'other';
  /** 1991…; absent for a sample or practice paper. */
  year?: number;
  /**
   * `SP` sample paper, `PP` practice paper (HKDSE, both for the exam from 2012); `SP2025` the
   * Sample Paper (2025), for the exam from 2028: no exam year, so it has no `year` either.
   */
  special?: 'SP' | 'PP' | 'SP2025';
  paper?: number;
  number?: number;
  /** The tag itself, `CE2011/P2/Q8`; '' when there is none. */
  tag: string;
  /**
   * The parts a long-question excerpt takes, in the paper's letters (`['c']`, `['c/ii']`,
   * `['a', 'c']`); absent for a whole question and every MC question.
   */
  parts?: string[];
}

/**
 * What a question of the bank is known by: its tag, and for a long-question excerpt its
 * parts too (`DSE2014/P2/Q2(c)`), since the parts of one question sit in several topics.
 * An MC question's key is its tag, as before.
 */
export const sourceKey = (source: Pick<SourceInfo, 'tag' | 'parts'>) => source.tag + partsSuffix(source.parts, ',');

const EXCERPT_ID = /^pp-(?:CE|AL|DSE)(?:\d{4}|SP2025|SP|PP)_P\d+_Q\d+((?:_[a-z](?:[ivx]+)?)+)$/;

/**
 * The parts a long-question excerpt takes (docs/design/pastpaper-bank.md § Long questions):
 * read off its id's suffix (`pp-DSE2014_P2_Q2_c` → `['c']`, `…_Q5_cii` → `['c/ii']`,
 * `…_Q2_a_c` → `['a', 'c']`) and kept only when every one names a part or sub-part the
 * question holds by its root id (`pp:DSE2014/P2/Q2/c`). Undefined for a whole question, an
 * MC question, or an id of any other shape: nothing new is stored, it is all derived.
 */
export function excerptParts(question: Question): string[] | undefined {
  if (question.type !== 'structured') return undefined;
  const match = EXCERPT_ID.exec(typeof question.id === 'string' ? question.id : '');
  const root = question.lineage?.rootId;
  if (!match || typeof root !== 'string') return undefined;
  const parts = match[1].slice(1).split('_').map((token) => (token.length > 1 ? `${token[0]}/${token.slice(1)}` : token));
  const held = new Set<string>();
  for (const part of (question as StructuredQuestion).parts ?? []) {
    if (typeof part.rootId === 'string') held.add(part.rootId);
    for (const sub of part.subParts ?? []) if (typeof sub.rootId === 'string') held.add(sub.rootId);
  }
  return parts.every((part) => held.has(`${root}/${part}`)) ? parts : undefined;
}

const EXAMS = { CE: 'HKCEE', AL: 'HKALE', DSE: 'HKDSE' } as const;
const SOURCE_TAG = /^(CE|AL|DSE)(\d{4}|SP2025|SP|PP)\/P(\d+)\/Q(\d+)$/;

export function sourceOf(question: Pick<Question, 'tags'>): SourceInfo {
  const tags = Array.isArray(question.tags) ? question.tags : [];
  for (const tag of tags) {
    const match = typeof tag === 'string' ? SOURCE_TAG.exec(tag) : null;
    if (!match) continue;
    const [, exam, when, paper, number] = match;
    const special = when === 'SP' || when === 'PP' || when === 'SP2025' ? when : undefined;
    return {
      exam: EXAMS[exam as keyof typeof EXAMS],
      ...(special ? { special } : { year: Number(when) }),
      paper: Number(paper),
      number: Number(number),
      tag,
    };
  }
  return { exam: 'other', tag: '' };
}

/** One question of the bank, ready to show and copy. */
export interface PastPaperItem {
  topicId: string;
  /** The topic document's id: the copies' `lineage.fromDocId`. */
  docId: string;
  question: Question;
  /** A shared stimulus printed before this question in the paper (it serves the next `span`). */
  stimulus?: Extract<LayoutElement, { kind: 'stimulus' }>;
  source: SourceInfo;
  /** The source line, `HKCEE 2011 Paper 2 Q8` / `香港中學會考 2011 卷二 第 8 題`. */
  provenance: { en: string; zh: string };
  excerpt: { en: string; zh: string };
  /** Lower-cased words of the question (both languages), its source and tag. */
  searchText: string;
  /** Printed number in the topic file (preview only). */
  number?: number;
  /** A long question's total marks (`model/marks.ts`); absent for MC. */
  marks?: number;
}

export interface TopicData {
  entry: TopicEntry;
  /** The topic document as the editor's loader read it (read-only; never saved). */
  doc: Worksheet;
  items: PastPaperItem[];
  /** Questions left out: a type this build does not know. */
  skipped: number;
}

const sideText = (text: BiText | undefined) => ({ en: text ? plain(text.en).trim() : '', zh: text ? plain(text.zh).trim() : '' });

/**
 * A topic file → its questions, in the file's order, or undefined when it is not a document
 * at all. Read with the editor's own loader (`migrate`), so a file the editor would open is
 * read exactly as the editor would open it. The document is marked `bankHidden: false` and
 * `kind: 'bank'` in memory only.
 */
/**
 * A question of a bank topic that is one of the teacher's MCQ topics says so (k-0569): it
 * gains `@mcq:<topic id>` where its EDB codes alone do not name that topic
 * (`model/mcqView.ts:addViewCode`), so every copy taken out is filed exactly. In memory
 * only; `contentKey` ignores tags, so a copy still reads as the past paper's own.
 */
export function withMcqTopicTag<Q extends Question>(question: Q, topicId: string): Q {
  if (!mcqTopic(topicId) || questionTagSlots(question).length > 0) return question;
  const tags = stringTags(question.tags);
  const next = addViewCode(tags, mcqTag(topicId));
  return next.length === tags.length ? question : { ...question, tags: [...next, ...(Array.isArray(question.tags) ? question.tags.filter((tag) => typeof tag !== 'string') : [])] };
}

/**
 * A long question of a bank LQ topic says so (k-0841), as an MC question says its MCQ topic:
 * each list of topics it carries (a part's, else the question's) that its EDB codes alone do
 * not file under that LQ topic gains `@lq:<topic id>` (a Tax excerpt's 'I.fiscal' is shared
 * with Fiscal/Monetary Policies). Only a list whose codes the topic covers; in memory only, so
 * every copy taken out is filed exactly and the file is never changed.
 */
export function withLqTopicTag<Q extends Question>(question: Q, topicId: string): Q {
  const topic = lqTopic(topicId);
  if (!topic) return question;
  const code = lqTag(topic.key);
  const tagged = (list: string[]): string[] =>
    !viewCodesOf(list, 'lq').includes(code) && list.some((tag) => isTopicCode(tag) && mcqCovers(topic, tag, 'lq')) ? [...list, code] : list;
  const state = tagStateOf(question);
  const slots = state.slots.map((slot) => (slot.own ? { ...slot, own: tagged(slot.own) } : slot));
  const ownTagged = state.slots.some((slot, index) => slot.own !== slots[index].own);
  const tags = state.slots.length === 0 || !state.slots.some((slot) => slot.own) ? tagged(state.tags) : state.tags;
  if (!ownTagged && tags === state.tags) return question;
  return withTagState(question, { tags, slots });
}

/**
 * A whole question's parts say their LQ topics as its excerpts do (`withLqTopicTag`): each leaf
 * by its own topic, read off its root id (`pp:DSE2021/P2/Q12/c/ii` → `topics['c/ii']`).
 */
export function withWholeTopicTags<Q extends Question>(question: Q, topics: Readonly<Record<string, string>>): Q {
  const root = question.lineage?.rootId;
  if (question.type !== 'structured' || typeof root !== 'string') return question;
  const structured = question as unknown as StructuredQuestion;
  const leaf = <L extends { rootId?: string; tags?: string[] }>(owner: L): L => {
    const topic = owner.rootId?.startsWith(`${root}/`) ? lqTopic(topics[owner.rootId.slice(root.length + 1)] ?? '') : undefined;
    const tags = stringTags(owner.tags);
    if (!topic || viewCodesOf(tags, 'lq').includes(lqTag(topic.key)) || !tags.some((tag) => isTopicCode(tag) && mcqCovers(topic, tag, 'lq'))) return owner;
    return { ...owner, tags: [...tags, lqTag(topic.key)] };
  };
  const parts = (structured.parts ?? []).map((part) => {
    const own = leaf(part);
    return part.subParts?.length ? { ...own, subParts: part.subParts.map(leaf) } : own;
  });
  return { ...question, parts } as Q;
}

export function parseTopic(raw: unknown, entry: TopicEntry): TopicData | undefined {
  let doc: Worksheet;
  try {
    doc = migrate(raw);
  } catch {
    return undefined;
  }
  if (!Array.isArray(doc.questions)) return undefined;
  const known = doc.questions
    .filter((q) => q && typeof q.type === 'string' && getQuestionType(q.type))
    .map(withPictureGrid);
  // Sized for the narrower of the bank's page and a new paper's, as widths are shares of the
  // column: a table that fits there fits in any paper a teacher copies it into.
  const page = pageMetricsOf(doc);
  const metrics = { ...page, textWidth: Math.min(page.textWidth, DEFAULT_PAGE_METRICS.textWidth) };
  // A long question's topics are per part (`parts[].tags`): its LQ topic's `@lq:` tag goes there (k-0841).
  const fitted = known.map((question) => {
    const sized = withFittedTables(question, metrics);
    if (entry.whole) return withWholeTopicTags(sized, entry.whole);
    return entry.kind === 'lq' ? withLqTopicTag(sized, packTopicId(entry)) : withMcqTopicTag(sized, entry.id);
  });
  const skipped = doc.questions.length - known.length;
  doc = {
    ...doc,
    kind: 'bank',
    questions: fitted,
    bankHidden: undefined,
    layout: (doc.layout ?? []).map((element) => (element.kind === 'stimulus' ? withFittedStimulus(element, metrics) : element)),
  };
  doc = { ...doc, flow: (doc.flow ?? []).filter((item) => item.type !== 'question' || known.some((q) => q.id === item.id)) };

  // A stimulus whose first paragraph names the questions after it by their paper numbers
  // has that sentence lifted into its own wording (`liftStimulusLead`), in memory only.
  const questionById = new Map(fitted.map((q) => [q.id, q]));
  const lifted = new Map<string, LayoutElement>();
  doc.flow.forEach((item, index) => {
    const element = item.type === 'layout' ? (doc.layout ?? []).find((e) => e.id === item.id) : undefined;
    if (element?.kind !== 'stimulus') return;
    const following: SourceInfo[] = [];
    for (const next of doc.flow.slice(index + 1)) {
      if (next.type !== 'question') break;
      const question = questionById.get(next.id);
      if (question) following.push(sourceOf(question));
    }
    const better = liftStimulusLead(element, following);
    if (better !== element) lifted.set(element.id, better);
  });
  if (lifted.size > 0) doc = { ...doc, layout: doc.layout.map((element) => lifted.get(element.id) ?? element) };

  // Each stimulus serves the questions after it, up to its span (default 2) or the next stimulus.
  const stimulusOf = stimuliServing(doc);

  let rows: ReturnType<typeof rowsOf> = [];
  try {
    rows = rowsOf(doc);
  } catch {
    rows = [];
  }
  const rowOf = new Map(rows.map((row) => [row.questionId, row]));
  const items: PastPaperItem[] = fitted.map((question) => {
    const row = rowOf.get(question.id);
    const parts = excerptParts(question);
    const source: SourceInfo = parts ? { ...sourceOf(question), parts } : sourceOf(question);
    const provenance = sideText((question as { provenance?: BiText }).provenance);
    if (!provenance.en) provenance.en = source.tag;
    if (!provenance.zh) provenance.zh = provenance.en;
    const stimulus = stimulusOf.get(question.id);
    const stimulusWords = stimulus ? stimulus.blocks.flatMap((b) => ('text' in b && b.text ? [plain(b.text.en), plain(b.text.zh)] : [])) : [];
    return {
      topicId: entry.id,
      docId: doc.id,
      question,
      ...(stimulus ? { stimulus } : {}),
      source,
      provenance,
      excerpt: row?.excerpt ?? { en: '', zh: '' },
      searchText: [row?.searchText ?? '', provenance.en, provenance.zh, sourceKey(source), ...stimulusWords].join(' ').toLowerCase(),
      ...(row?.number !== undefined ? { number: row.number } : {}),
      ...(question.type === 'structured' ? { marks: questionMarks(question) } : {}),
    };
  });
  return { entry, doc, items, skipped };
}

/** Where a table sits, for sizing it: the text column, or half of it in a two-by-two option grid. */
const inColumn = (metrics: PageMetrics): TableFitPlace => tableFitPlace([], '', metrics);
const inOptionCell = (metrics: PageMetrics): TableFitPlace => tableFitPlace([{ type: 'mcq', optionLayout: 'columns2', options: [{ blocks: [{ id: 'x' }] }] }], 'x', metrics);

const fitBlocks = <B extends { kind: string }>(blocks: B[], place: TableFitPlace): B[] => {
  let changed = false;
  const out = blocks.map((block) => {
    if (block.kind !== 'table') return block;
    const next = fitTableToContent(block as unknown as TableBlock, place) as unknown as B;
    changed ||= next !== block;
    return next;
  });
  return changed ? out : blocks;
};

/**
 * The bank's tables sized to their words (`model/tableFit.ts`, user u-zhww): the export
 * leaves every table without a width, which the editor reads as the whole text column. Done
 * here, in memory, so the card, the copy a teacher takes and its `.docx` all carry the same
 * stored width; a table that has one (the export's, or a teacher's resize) is kept.
 */
export function withFittedTables(question: Question, metrics: PageMetrics): Question {
  if (question.type === 'structured') return withFittedLongTables(question as StructuredQuestion, metrics);
  const q = question as Question & { blocks?: ContentBlock[]; options?: McqQuestion['options'] };
  const blocks = Array.isArray(q.blocks) ? fitBlocks(q.blocks, inColumn(metrics)) : q.blocks;
  const grid = question.type === 'mcq' && (question as McqQuestion).optionLayout === 'columns2';
  const options = Array.isArray(q.options)
    ? q.options.map((option) => {
        if (!option.blocks?.length) return option;
        const fitted = fitBlocks(option.blocks, grid ? inOptionCell(metrics) : { ...inColumn(metrics), centre: false });
        return fitted === option.blocks ? option : { ...option, blocks: fitted };
      })
    : q.options;
  const optionsChanged = Array.isArray(q.options) && options!.some((option, i) => option !== q.options![i]);
  if (blocks === q.blocks && !optionsChanged) return question;
  return { ...q, ...(blocks ? { blocks } : {}), ...(optionsChanged ? { options } : {}) } as Question;
}

/** Some blocks with their tables sized, or the same array when none changed (absent stays absent). */
const fitList = <B extends { kind: string }>(blocks: B[] | undefined, place: TableFitPlace): B[] | undefined =>
  Array.isArray(blocks) ? fitBlocks(blocks, place) : blocks;

/** A marking scheme with the tables under its points sized (`MarkPoint.blocks`). */
function fitScheme(scheme: MarkScheme | undefined, place: TableFitPlace): MarkScheme | undefined {
  if (!scheme || !Array.isArray(scheme.routes)) return scheme;
  let changed = false;
  const routes = scheme.routes.map((route) => {
    if (!Array.isArray(route?.groups)) return route;
    let routeChanged = false;
    const groups = route.groups.map((group) => {
      if (!Array.isArray(group?.points)) return group;
      let groupChanged = false;
      const points = group.points.map((point) => {
        const blocks = fitList(point.blocks, place);
        if (blocks === point.blocks) return point;
        groupChanged = true;
        return { ...point, blocks };
      });
      if (!groupChanged) return group;
      routeChanged = true;
      return { ...group, points };
    });
    if (!routeChanged) return route;
    changed = true;
    return { ...route, groups };
  });
  return changed ? { ...scheme, routes } : scheme;
}

/**
 * A long question's tables sized as a stem's (§ 3.2 item 5 of the long-question design):
 * the stem, every part's lead-in, words, answer blocks and scheme, and the same of each
 * sub-part. Every one is sized for the text column, as the table bar's Fit to content sizes
 * a table of a part (`model/tableFit.ts:tableFitPlace`). A table that has a width is kept.
 */
function withFittedLongTables(question: StructuredQuestion, metrics: PageMetrics): Question {
  const place = inColumn(metrics);
  type Leaf = { blocks?: ContentBlock[]; blocksBefore?: ContentBlock[]; answerBlocks?: ContentBlock[]; scheme?: MarkScheme };
  const fitLeaf = <L extends Leaf>(leaf: L): L => {
    const blocks = fitList(leaf.blocks, place);
    const blocksBefore = fitList(leaf.blocksBefore, place);
    const answerBlocks = fitList(leaf.answerBlocks, place);
    const scheme = fitScheme(leaf.scheme, place);
    if (blocks === leaf.blocks && blocksBefore === leaf.blocksBefore && answerBlocks === leaf.answerBlocks && scheme === leaf.scheme) return leaf;
    return {
      ...leaf,
      ...(blocks !== leaf.blocks ? { blocks } : {}),
      ...(blocksBefore !== leaf.blocksBefore ? { blocksBefore } : {}),
      ...(answerBlocks !== leaf.answerBlocks ? { answerBlocks } : {}),
      ...(scheme !== leaf.scheme ? { scheme } : {}),
    };
  };
  const top = fitLeaf(question);
  let partsChanged = false;
  const parts = Array.isArray(question.parts)
    ? question.parts.map((part): QuestionPart => {
        const own = fitLeaf(part);
        const subParts = Array.isArray(part.subParts) ? part.subParts.map(fitLeaf) : part.subParts;
        const subChanged = Array.isArray(part.subParts) && subParts!.some((sub, i) => sub !== part.subParts![i]);
        if (own === part && !subChanged) return part;
        partsChanged = true;
        return { ...own, ...(subChanged ? { subParts } : {}) };
      })
    : question.parts;
  if (top === question && !partsChanged) return question;
  return { ...top, ...(partsChanged ? { parts } : {}) };
}

/** A passage's tables, sized as a stem's. */
function withFittedStimulus(element: Extract<LayoutElement, { kind: 'stimulus' }>, metrics: PageMetrics): LayoutElement {
  const blocks = fitBlocks(element.blocks, inColumn(metrics));
  return blocks === element.blocks ? element : { ...element, blocks };
}

/**
 * A question whose four options are pictures (or tables) prints them two by two, each letter
 * above its own figure (the MC panel's "2 per row", `optionLayout: 'columns2'`), as the
 * papers do. The export says so itself (docs/design/pastpaper-bank.md); one that does not
 * gets it here, in memory, so an older export prints right too. A layout the export set is
 * kept.
 */
export function withPictureGrid(question: Question): Question {
  if (question.type !== 'mcq') return question;
  const mcq = question as McqQuestion;
  if (mcq.optionLayout !== undefined || !Array.isArray(mcq.options) || mcq.options.length < 2) return question;
  const figure = (option: McqQuestion['options'][number]) =>
    (option.blocks ?? []).some((block) => block.kind === 'image' || block.kind === 'diagram' || block.kind === 'table');
  return mcq.options.every(figure) ? ({ ...mcq, optionLayout: 'columns2' } as Question) : question;
}

/** The filters a teacher sets on the bank: words, exam, years. All optional. */
export interface PastPaperQuery {
  words?: string;
  exams?: readonly SourceInfo['exam'][];
  /** Inclusive; a sample or practice paper counts as its exam's first year (2012 for HKDSE). */
  from?: number;
  to?: number;
  /** One paper only (`paperKey`, `DSE2016/P1`). */
  paper?: string;
  /** One exam year only, every paper of it (`sittingKey`, `DSE2016`, `DSESP`). */
  sitting?: string;
  /** Long questions of at most this many marks; a question whose marks are unknown is kept. */
  maxMarks?: number;
}

const yearOf = (source: SourceInfo) => source.year ?? (source.special === 'SP2025' ? 2025 : source.exam === 'HKDSE' ? 2012 : undefined);

/**
 * Every word must appear (in either language, the source line or the tag). Works on a
 * loaded question and on a search-index row alike: both carry a source and a search text.
 */
export function matchItem(item: Pick<PastPaperItem, 'source' | 'searchText' | 'marks'>, query: PastPaperQuery): boolean {
  if (query.exams && query.exams.length > 0 && !query.exams.includes(item.source.exam)) return false;
  const year = yearOf(item.source);
  if (query.from !== undefined && (year === undefined || year < query.from)) return false;
  if (query.to !== undefined && (year === undefined || year > query.to)) return false;
  if (query.paper !== undefined && paperKey(item.source) !== query.paper) return false;
  if (query.sitting !== undefined && sittingKey(item.source) !== query.sitting) return false;
  if (query.maxMarks !== undefined && item.marks !== undefined && item.marks > query.maxMarks) return false;
  const words = (query.words ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  return words.every((word) => item.searchText.includes(word));
}

/** The years some questions span, for the year filter. */
export function yearSpan(items: readonly Pick<PastPaperItem, 'source'>[]): { from: number; to: number } | undefined {
  const years = items.map((item) => yearOf(item.source)).filter((y): y is number => y !== undefined);
  return years.length ? { from: Math.min(...years), to: Math.max(...years) } : undefined;
}

export interface PaperChoice {
  /** `DSE2016/P1` (`paperKey`). */
  key: string;
  source: SourceInfo;
  /** Questions of it in the bank. */
  questions: number;
}

const EXAM_ORDER = { HKCEE: 0, HKALE: 1, HKDSE: 2, other: 3 } as const;

/** The papers some questions come from, for the paper filter: by exam, then year (sample and practice papers first), then paper. */
export function papersOf(items: readonly Pick<PastPaperItem, 'source'>[]): PaperChoice[] {
  const byKey = new Map<string, PaperChoice>();
  for (const { source } of items) {
    const key = paperKey(source);
    if (!key) continue;
    const known = byKey.get(key);
    if (known) known.questions += 1;
    else byKey.set(key, { key, source, questions: 1 });
  }
  const when = (s: SourceInfo) => (s.special ? ['SP', 'PP', 'SP2025'].indexOf(s.special) : s.year ?? 0);
  return [...byKey.values()].sort(
    (a, b) =>
      EXAM_ORDER[a.source.exam] - EXAM_ORDER[b.source.exam] ||
      when(a.source) - when(b.source) ||
      (a.source.paper ?? 0) - (b.source.paper ?? 0),
  );
}

type StimulusElement = Extract<LayoutElement, { kind: 'stimulus' }>;

const EN_RANGE = /^([\s\S]*?)\bquestions?\s+(?:no\.?\s*)?(\d+)\s*(?:,|and|&|to|-|–)\s*(\d+)([\s\S]*)$/i;
const ZH_RANGE = /^([\s\S]*?)第\s*(\d+)\s*(?:及|至|和|、|-|–)\s*(?:第\s*)?(\d+)\s*題([\s\S]*)$/;

/**
 * The export keeps a stimulus's lead sentence as printed in its paper ("Answer Questions 2
 * and 3 by referring to the following information:"), but the editor prints its own lead
 * with numbers it derives ("…Questions 5 and 6…": `prefix` + range + `suffix`). Left as is,
 * a copy would print both, the old numbers wrong. So, only when the stimulus's first block
 * is a plain paragraph that in **both** languages is exactly one such sentence naming the
 * paper numbers of the questions right after it, the sentence becomes the stimulus's
 * `prefix` and `suffix` (its wording kept word for word around the range) and `span` the
 * number of those questions. Anything else is left exactly as exported. Ideally the export
 * does this itself (docs/design/pastpaper-bank.md § What the editor needs).
 */
export function liftStimulusLead(stimulus: StimulusElement, following: readonly SourceInfo[]): StimulusElement {
  if (stimulus.prefix || stimulus.suffix) return stimulus;
  const [first, ...rest] = stimulus.blocks;
  if (!first || first.kind !== 'paragraph') return stimulus;
  const runs = (first as { text?: BiText }).text;
  if (!runs) return stimulus;
  const formatted = [...runs.en, ...runs.zh].some((run) => Object.keys(run).some((key) => key !== 'text'));
  if (formatted) return stimulus;
  const en = EN_RANGE.exec(plain(runs.en).trim());
  const zh = ZH_RANGE.exec(plain(runs.zh).trim());
  if (!en || !zh) return stimulus;
  const from = Number(en[2]);
  const to = Number(en[3]);
  if (Number(zh[2]) !== from || Number(zh[3]) !== to || to < from || to - from > 5) return stimulus;
  // The questions it names must be the ones that follow, in order, from one paper.
  const served = following.slice(0, to - from + 1);
  const samePaper = (a: SourceInfo, b: SourceInfo) => a.exam === b.exam && a.year === b.year && a.special === b.special && a.paper === b.paper;
  const fits =
    served.length === to - from + 1 && served.every((source, i) => source.number === from + i && samePaper(source, served[0]));
  if (!fits) return stimulus;
  const run = (text: string) => (text ? [{ text }] : []);
  return {
    ...stimulus,
    prefix: { en: run(en[1]), zh: run(zh[1]) },
    suffix: { en: run(en[4]), zh: run(zh[4]) },
    span: served.length,
    // A stimulus keeps one paragraph, as a new one has, so it stays clickable on the page.
    blocks: rest.length > 0 ? rest : [{ ...first, text: { en: [], zh: [] } }],
  };
}
