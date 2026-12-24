import type { StoreApi } from 'zustand';
import { questionMarks } from '@/model/marks';
import { computeNumbering } from '@/model/numbering';
import type { LanguageMode, Worksheet } from '@/model/types';
import { usePastPaperBank, type PastPaperState } from '@/pastpapers/bank';
import { packName, sourceKey, sourceLabel, sourceOf, type SourceInfo } from '@/pastpapers/pack';
import { worksheetStore } from '@/storage';
import { mineLongReference, paperName } from './longReference';
import { mineLabel, mineReference } from './myQuestions';
import { findPastItem, isPrinted, openedBank, type MissingReason, type PrintedReference } from './referenceItem';

/**
 * The question a near-copy note names, found again and read as it prints (k-1088, u-1gbd): a
 * past-paper question from the bank, or one of the teacher's own from its saved paper. Read
 * only. The check knows a question by its id alone, not which sentences are close, so
 * nothing here marks any.
 */

/** Which question the check found: a past paper's source, or a question in one of the teacher's papers. */
export type SimilarQuestion = { from: 'bank'; source: SourceInfo } | { from: 'mine'; docId: string; questionId: string };

/** The near-copy check's id read back (`corpus.ts`: `DSE2015/P2/Q11`, or `doc/question`; an example's `mine:doc/question`). */
export function similarOf(id: string): SimilarQuestion | undefined {
  const source = sourceOf({ tags: [id] });
  if (source.exam !== 'other') return { from: 'bank', source };
  const own = /^(?:mine:)?([^/\s]+)\/(\S+)$/.exec(id);
  return own ? { from: 'mine', docId: own[1], questionId: own[2] } : undefined;
}

/** A past paper's name as its source line spells it, in the paper's language. */
export const pastName = (source: SourceInfo, language: LanguageMode): string => packName(sourceLabel(source), language);

/** One of the open paper's own questions by name; undefined when it is not there. */
export function nameInPaper(worksheet: Worksheet, questionId: string): string | undefined {
  if (!worksheet.questions.some((q) => q.id === questionId)) return undefined;
  return mineLabel(paperName(worksheet), computeNumbering(worksheet).byQuestionId.get(questionId)?.number);
}

export interface FoundSimilar {
  /** The question as it prints: one, or a long question's parts as the bank files them, in paper order. */
  sheets: PrintedReference[];
  /** Its total over the sheets; absent when not known (MC). */
  marks?: number;
  /** Some of its parts could not be read. */
  partial?: boolean;
}

export type SimilarLookup = FoundSimilar | { missing: MissingReason };
export const isFound = (x: SimilarLookup | undefined): x is FoundSimilar => x !== undefined && 'sheets' in x;

type Bank = Pick<StoreApi<PastPaperState>, 'getState' | 'subscribe'>;

/** A past-paper question: a long one whole when the bank holds it so, else every excerpt of it; else an MC question. */
async function findPast(bank: Bank, tag: string): Promise<SimilarLookup> {
  const state = await openedBank(bank);
  // `base`: a bank that was off from the start never leaves `idle`.
  if (!state.base || state.status === 'off' || state.status === 'disabled') return { missing: 'bankOff' };
  if (!state.manifest) return { missing: 'bankError' };
  const named = (rows: readonly { topicId: string; source: SourceInfo }[] | undefined) => (rows ?? []).filter((row) => row.source.tag === tag);
  const lq = state.manifest.lq;
  const whole = named(lq?.whole?.search);
  const rows = whole.length ? whole : named(lq?.search);
  if (!rows.length) {
    const mc = await findPastItem(bank, tag);
    return isPrinted(mc) ? { sheets: [mc] } : mc;
  }
  const topics = await Promise.all([...new Set(rows.map((row) => row.topicId))].map((id) => state.topic(id)));
  const sheets = topics.flatMap((topic) => (topic?.state === 'ready' ? topic.data.items.filter((item) => item.source.tag === tag).map((item) => ({ item, doc: topic.data.doc })) : []));
  const failed = topics.some((topic) => topic?.state !== 'ready');
  if (!sheets.length) return { missing: failed ? 'bankError' : 'notInBank' };
  sheets.sort((a, b) => sourceKey(a.item.source).localeCompare(sourceKey(b.item.source)));
  return { sheets, marks: sheets.reduce((sum, { item }) => sum + (item.marks ?? questionMarks(item.question)), 0), ...(failed ? { partial: true } : {}) };
}

/** One of the teacher's own, from the open paper as it is now, else from its saved document. */
async function findMine(docId: string, questionId: string, open: Worksheet): Promise<SimilarLookup> {
  const doc = open.id === docId ? open : await worksheetStore.load(docId);
  const long = doc ? mineLongReference(doc, questionId, '') : undefined;
  if (doc && long) return { sheets: [{ item: long.item, doc }], marks: long.example.marks };
  const mc = doc ? mineReference(doc, questionId, '') : undefined;
  return doc && mc ? { sheets: [{ item: mc.item, doc }] } : { missing: 'docGone' };
}

/** The question as it prints, or why it can't be shown. Never rejects. */
export function findSimilar(question: SimilarQuestion, open: Worksheet, bank: Bank = usePastPaperBank): Promise<SimilarLookup> {
  const job = question.from === 'bank' ? findPast(bank, question.source.tag) : findMine(question.docId, question.questionId, open);
  return job.catch((): SimilarLookup => ({ missing: question.from === 'bank' ? 'bankError' : 'docGone' }));
}
