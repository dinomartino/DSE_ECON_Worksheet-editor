import { stimuliServing } from '@/library/stimuli';
import type { LqExample } from '@/lqDraft/types';
import { questionMarks } from '@/model/marks';
import { computeNumbering } from '@/model/numbering';
import { plain } from '@/model/text';
import type { Question, StructuredQuestion, Worksheet } from '@/model/types';
import { sourceKey, type PastPaperItem } from '@/pastpapers/pack';
import { blocksText } from '@/questionStudio/source';
import type { SourceQuestion } from '@/questionStudio/types';
import { mineLabel, mineSourceId } from './myQuestions';
import { keyPointOfTags } from './studioView';
import { topicOfBankId, topicOfTags } from '@/lqDraft/topic';

/**
 * References of either kind (k-0827, u-nv71): the reference picker gives a multiple-choice
 * question as the studio's `SourceQuestion`, and a long question as the `LqExample` k-0797's
 * long-question writer reads (its words, parts, marks and marking scheme). A list of the
 * teacher's references holds both; the two are told apart by shape (`isLongRef`).
 */
export type BriefRef = SourceQuestion | LqExample;

/** MC or long questions: which kind the picker lists. */
export type RefKind = 'mc' | 'lq';

export const isLongRef = (ref: BriefRef): ref is LqExample => 'question' in ref;

/** The `typeId` a kind's questions carry in the 題庫 index and on the paper. */
export const typeIdOf = (kind: RefKind) => (kind === 'lq' ? 'structured' : 'mcq');

/** A long question's key point: its own tags first, else its first part that has one. */
export function longKeyPoint(question: StructuredQuestion): string | undefined {
  const own = keyPointOfTags(question.tags);
  if (own) return own;
  for (const part of question.parts) {
    const code = keyPointOfTags(part.tags);
    if (code) return code;
  }
  return undefined;
}

/** A long question's LQ topic (k-0840): its bank topic file when that is one of ours, else its tags', else none. */
function topicField(topicId: string, question: StructuredQuestion): { topic?: string } {
  const topic = topicOfBankId(topicId) ?? topicOfTags([...(question.tags ?? []), ...question.parts.flatMap((p) => p.tags ?? [])]);
  return topic ? { topic } : {};
}

/** A Past paper bank long question as a reference: the same id the long-question finder gives it (`sourceKey`), so it is never sent twice. */
export function longReferenceOf(item: PastPaperItem, label: string): { example: LqExample; keyPoint?: string } | undefined {
  const question = item.question;
  if (question.type !== 'structured') return undefined;
  return {
    // k-0840: the bank's topic file is our LQ topic; else what its tags say (k-0841's view).
    example: { id: sourceKey(item.source), from: 'bank', label, question, marks: item.marks ?? questionMarks(question), ...topicField(item.topicId, question) },
    keyPoint: longKeyPoint(question),
  };
}

/** A long question as a past-paper item, so the badge and the picker preview draw it as it prints. */
export function longItemOf(example: LqExample, docId = ''): PastPaperItem {
  return {
    topicId: '',
    docId,
    question: example.question,
    source: { exam: 'other', tag: '' },
    provenance: { en: example.label, zh: example.label },
    excerpt: { en: '', zh: '' },
    searchText: '',
    marks: example.marks,
  };
}

/**
 * One of the teacher's own long questions (a saved paper, 題庫 or the open paper) as a
 * reference, read from its document; never changed (the example holds a copy). Undefined when
 * the question is gone or is not a long question. A teacher's own pick is used even when the
 * AI made it: the "never an unchecked AI draft" rule is the finder's, for questions it chooses.
 */
export function mineLongReference(worksheet: Worksheet, questionId: string, label: string): { example: LqExample; keyPoint?: string; item: PastPaperItem } | undefined {
  const found = worksheet.questions.find((q) => q.id === questionId);
  if (!found || found.type !== 'structured') return undefined;
  const question = structuredClone(found);
  const example: LqExample = { id: mineSourceId(worksheet.id, questionId), from: 'mine', label, question, marks: questionMarks(question) };
  const stimulus = stimuliServing(worksheet).get(questionId);
  return { example, keyPoint: longKeyPoint(question), item: { ...longItemOf(example, worksheet.id), ...(stimulus ? { stimulus: structuredClone(stimulus) } : {}) } };
}

/** The name a paper goes by in a reference label: its list name, else its printed title. */
export function paperName(worksheet: Pick<Worksheet, 'name' | 'title'>): string {
  return worksheet.name?.trim() || plain(worksheet.title.en).trim() || plain(worksheet.title.zh).trim();
}

/** One question of the open paper the "This paper" side lists. */
export interface PaperEntry {
  questionId: string;
  number?: number;
  label: string;
  /** Its first words, in each language. */
  excerpt: { en: string; zh: string };
  marks: number;
  hasFigure: boolean;
  /** Being changed in this chat: shown, but it can't be its own reference. */
  excluded: boolean;
}

const firstWords = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 160);

/** The open paper's questions of one kind, in paper order, numbered as they print. */
export function paperEntries(worksheet: Worksheet, kind: RefKind, exclude: ReadonlySet<string> = new Set()): PaperEntry[] {
  const numbering = computeNumbering(worksheet);
  const name = paperName(worksheet);
  const out: PaperEntry[] = [];
  for (const { question, number } of numbering.questions) {
    if ((question as Question).type !== typeIdOf(kind)) continue;
    const words = blocksText(question.blocks ?? []);
    out.push({
      questionId: question.id,
      number,
      label: mineLabel(name, number),
      excerpt: { en: firstWords(words.text.en), zh: firstWords(words.text.zh) },
      marks: questionMarks(question),
      hasFigure: words.figure,
      excluded: exclude.has(question.id),
    });
  }
  return out;
}
