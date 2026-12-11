import type { BankRow } from '@/library/types';
import { viewCodesOf } from '@/model/mcqView';
import { topicOfBankId } from './topic';
import { leafCount, schemedLeaves } from './leaves';
import { questionMarks } from '@/model/marks';
import type { StructuredQuestion, Worksheet } from '@/model/types';
import { computeNumbering } from '@/model/numbering';
import type { PastPaperItem, SearchRow, TopicEntry } from '@/pastpapers/pack';
import { sourceKey, sourceLabel } from '@/pastpapers/pack';
import { MAX_BANK_EXAMPLES, MAX_MINE_EXAMPLES, type LqExample } from './types';
import { distance, type SizeRange } from './size';

/**
 * The model questions for a long-question draft (k-0797): real long questions on the key point,
 * so the AI writes in the HKDSE's own shape (command words, marks per part, scheme notation)
 * rather than its own idea of it. Two places, both read-only:
 *
 * - **the Past paper bank's long questions** (`manifest.lq`): rows in the draft's own LQ topic's
 *   file first (k-0840), then rows whose topic covers the key point, then its syllabus topic; close to the asked total; no pictures (the model reads words only, and
 *   writes no pictures); HKDSE before HKCEE; a whole question before an excerpt; at most one
 *   excerpt of a question; only an excerpt that has a marking scheme;
 * - **the teacher's own long questions** (u-qjry: "the AI can also learn from the own long
 *   question"): structured questions in their saved papers and 題庫 tagged with the key point
 *   (or its topic), with a scheme, newest use first, one per question; never one the AI made
 *   and the teacher has not yet checked.
 *
 * Nothing is ever written back: the bank's HKEAA schemes stay HKEAA's (docs/design/pastpaper-bank.md
 * § Long questions), and a draft is an original question, not a copy.
 */

/** What the finder needs of the Past paper bank (the app's store, or a fake). */
export interface LqBank {
  open(): Promise<void>;
  /** The list's long questions: their topics and search rows; undefined when the bank has none. */
  lq(): { topics: readonly TopicEntry[]; search?: readonly SearchRow[] } | undefined;
  /** A topic's questions (`lq:<id>`), or undefined when it could not be read. */
  items(topicId: string): Promise<PastPaperItem[] | undefined>;
}

/** A search's options: stop, rows already in the request, and the draft's LQ topic (k-0840, `@lq:<key>`). */
export interface FindOptions {
  signal?: AbortSignal;
  exclude?: ReadonlySet<string>;
  topic?: string;
}

/** What the finder needs of the teacher's own papers (the library index, or a fake). */
export interface OwnPapers {
  rows(): Promise<readonly BankRow[]>;
  load(docId: string): Promise<Worksheet | null | undefined>;
}

const section = (code: string) => code.split('.')[0] ?? code;

/** How well a list of topic codes fits the key points: the main one 3, the second 2, its topic 1, else 0. */
export function topicFit(codes: readonly string[] | undefined, keyPoints: readonly string[]): number {
  if (!codes?.length || !keyPoints.length) return 0;
  if (codes.includes(keyPoints[0])) return 3;
  if (keyPoints[1] && codes.includes(keyPoints[1])) return 2;
  const sections = new Set(keyPoints.map(section));
  return codes.some((code) => sections.has(section(code))) ? 1 : 0;
}

/** A row in the draft's own LQ topic (k-0840): above every key-point fit. */
export const TOPIC_FIT = 4;

/** How well the teacher's own question fits: in the draft's LQ topic (k-0841's view of its tags) 4, else by key point. */
export function ownFit(tags: readonly string[] | undefined, keyPoints: readonly string[], topic?: string): number {
  if (topic && viewCodesOf(tags, 'lq').includes(topic)) return TOPIC_FIT;
  return topicFit(tags, keyPoints);
}

/** The marks a search aims at: one total, a range (the teacher's references'), or none (Any). */
export type MarksTarget = number | SizeRange | undefined;
const rangeOfTarget = (marks: MarksTarget): SizeRange | undefined => (typeof marks === 'number' ? { min: marks, max: marks } : marks);

/**
 * A bank row's rank: topic first, then marks close to the target, no pictures, HKDSE, whole.
 * Higher is better. With no target (Any, u-28of) marks do not count: Any is not 10 marks.
 */
export function rowScore(row: SearchRow, fit: number, marks: MarksTarget): number {
  if (fit === 0) return 0;
  const target = rangeOfTarget(marks);
  const off = !target ? 0 : row.marks !== undefined ? distance(row.marks, target) : 6;
  return fit * 10 - off - (row.pictures > 0 ? 4 : 0) + (row.source.exam === 'HKDSE' ? 1.5 : 0) + (row.source.parts ? 0 : 1);
}

/** The bank rows worth loading, best first, one per question (by tag), at most `limit`. */
export function chooseBankRows(rows: readonly SearchRow[], topics: readonly TopicEntry[], keyPoints: readonly string[], marks: MarksTarget, limit: number, topic?: string): SearchRow[] {
  // k-0840: the draft's own LQ topic's file comes first (fit 4, over the key point's 3).
  const fitOf = new Map(topics.map((t) => [t.id, topic && topicOfBankId(t.id) === topic ? TOPIC_FIT : topicFit(t.syllabus, keyPoints)]));
  const scored = rows
    .map((row) => ({ row, score: rowScore(row, fitOf.get(row.topicId) ?? 0, marks) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || (b.row.source.year ?? 0) - (a.row.source.year ?? 0));
  const out: SearchRow[] = [];
  const tags = new Set<string>();
  for (const { row } of scored) {
    if (tags.has(row.source.tag)) continue;
    tags.add(row.source.tag);
    out.push(row);
    if (out.length >= limit) break;
  }
  return out;
}

/** A question worth showing as a model: long, with parts, and a marking scheme on at least half its leaves. */
export function usableModel(question: StructuredQuestion): boolean {
  const leaves = leafCount(question);
  return question.parts.length > 0 && leaves > 0 && schemedLeaves(question) * 2 >= leaves;
}

export async function bankExamples(bank: LqBank, keyPoints: readonly string[], marks: MarksTarget, opts: FindOptions = {}): Promise<LqExample[]> {
  try {
    await bank.open();
  } catch {
    return [];
  }
  const lq = bank.lq();
  if (!lq?.search?.length) return [];
  const rows = chooseBankRows(lq.search.filter((r) => !opts.exclude?.has(sourceKey(r.source))), lq.topics, keyPoints, marks, MAX_BANK_EXAMPLES * 3, opts.topic);
  const topicIds = [...new Set(rows.map((r) => r.topicId))];
  const loaded = new Map(await Promise.all(topicIds.map(async (id) => [id, await bank.items(id).catch(() => undefined)] as const)));
  const out: LqExample[] = [];
  for (const row of rows) {
    if (opts.signal?.aborted) return [];
    const key = sourceKey(row.source);
    const item = loaded.get(row.topicId)?.find((i) => sourceKey(i.source) === key);
    const question = item?.question;
    if (!question || question.type !== 'structured' || !usableModel(question)) continue;
    out.push({ id: key, from: 'bank', label: item.provenance.en || sourceLabel(item.source).en, question, marks: item.marks ?? questionMarks(question), ...(topicOfBankId(row.topicId) ? { topic: topicOfBankId(row.topicId) } : {}) });
    if (out.length >= MAX_BANK_EXAMPLES) break;
  }
  return out;
}

export const mineId = (docId: string, questionId: string) => `mine:${docId}/${questionId}`;

/** The teacher's own rows worth loading, best first, one per question (root), at most `limit`. */
export function chooseOwnRows(rows: readonly BankRow[], keyPoints: readonly string[], limit: number, exclude?: ReadonlySet<string>, topic?: string): BankRow[] {
  const scored = rows
    .filter((row) => row.typeId === 'structured' && row.marks > 0 && !exclude?.has(mineId(row.docId, row.questionId)))
    .map((row) => ({ row, fit: ownFit(row.tags, keyPoints, topic) }))
    .filter((entry) => entry.fit > 0)
    .sort((a, b) => b.fit - a.fit || b.row.usedOn.localeCompare(a.row.usedOn));
  const out: BankRow[] = [];
  const roots = new Set<string>();
  for (const { row } of scored) {
    if (roots.has(row.rootId)) continue;
    roots.add(row.rootId);
    out.push(row);
    if (out.length >= limit) break;
  }
  return out;
}

export async function ownExamples(own: OwnPapers, keyPoints: readonly string[], opts: FindOptions = {}): Promise<LqExample[]> {
  let rows: readonly BankRow[];
  try {
    rows = await own.rows();
  } catch {
    return [];
  }
  const chosen = chooseOwnRows(rows, keyPoints, MAX_MINE_EXAMPLES * 3, opts.exclude, opts.topic);
  const docs = new Map<string, Worksheet | null>();
  const out: LqExample[] = [];
  for (const row of chosen) {
    if (opts.signal?.aborted) return [];
    if (!docs.has(row.docId)) docs.set(row.docId, (await own.load(row.docId).catch(() => null)) ?? null);
    const doc = docs.get(row.docId);
    const question = doc?.questions.find((q) => q.id === row.questionId);
    // An unchecked AI draft is not a model of the teacher's own writing.
    if (!doc || !question || question.type !== 'structured' || question.aiMade || !usableModel(question)) continue;
    const number = computeNumbering(doc).byQuestionId.get(question.id)?.number;
    out.push({ id: mineId(doc.id, question.id), from: 'mine', label: `${row.docTitle || doc.name || ''}${number ? ` · Q${number}` : ''}`.trim(), question, marks: questionMarks(question) });
    if (out.length >= MAX_MINE_EXAMPLES) break;
  }
  return out;
}

/** Both kinds, the bank's first; either may come back empty (no bank, no own long questions). */
export async function findExamples(sources: { bank: LqBank; own: OwnPapers }, keyPoints: readonly string[], marks: MarksTarget, opts: FindOptions = {}): Promise<LqExample[]> {
  const [bank, mine] = await Promise.all([bankExamples(sources.bank, keyPoints, marks, opts), ownExamples(sources.own, keyPoints, opts)]);
  return [...bank, ...mine];
}
