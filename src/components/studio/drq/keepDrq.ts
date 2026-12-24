import { drqBuild, drqQuestion, partLetters, type DrqBuildOptions, type DrqDraft } from '@/drqDraft';
import { keepDraftInBank, type BankIO, type DraftKept } from '@/library/bankDocs';
import { contentKey } from '@/library/contentKey';
import { takeDrqParts } from '@/model/drqParts';
import { lookupCode } from '@/syllabus';
import type { Question, StructuredQuestion } from '@/model/types';
import type { QuestionBuild } from '@/store/worksheetStore';
import { drqShown, type DrqChatDraft } from '../chat/chatTypes';

/**
 * "Keep in my 題庫" on a DRQ's card (k-1078, user u-r59q): the version shown, as Accept would put
 * it in a paper, into the teacher's one bank. No paper is needed or changed.
 */

/** What a DRQ's copies are known by, in the bank and in the paper it is accepted into. */
export const drqRoot = (d: Pick<DrqChatDraft, 'id'>): string => `drq-${d.id}`;

/**
 * The version shown for a paper, known by its draft: the copy there and the one kept in 題庫 are one
 * question in 題庫. `parts` (their keys) takes those alone, with the Sources they need (u-055m).
 */
export function drqForPaper(d: DrqChatDraft, opts: DrqBuildOptions, parts?: readonly string[]): QuestionBuild | undefined {
  const shown = drqShown(d);
  if (!shown) return undefined;
  const build = drqBuild(shown.draft, opts);
  return { ...build, fill: (fresh) => takeDrqParts(known(d, build.fill(fresh) as StructuredQuestion), parts) };
}

/** The version shown as the question it becomes, its parts under the keys a paper and 題庫 know them by. */
export function drqAsQuestion(d: DrqChatDraft, opts: DrqBuildOptions): Question | undefined {
  const shown = drqShown(d);
  return shown && known(d, drqQuestion(shown.draft, opts));
}

/**
 * The question named as this draft's, and each part by where it began, with its own topic: so the
 * copy in 題庫, the one in a paper and a part taken from either (`model/drqParts.ts`) are told
 * alike, and "(c) is in this paper" holds after a change moved (c) to (b).
 */
function known(d: DrqChatDraft, question: StructuredQuestion): Question {
  const root = drqRoot(d);
  const { draft } = d.versions[d.at];
  const topics = [...draft.parts, draft.essay, ...draft.after].map((part) => lookupCode(part.keyPoint.trim())?.keyPoint.code);
  const origins = partOrigins(d, d.at);
  const everyTopic = topics.every((code) => code !== undefined);
  const { tags, ...rest } = question;
  return {
    ...rest,
    ...(tags && !everyTopic ? { tags } : {}),
    lineage: { rootId: root },
    parts: question.parts.map((part, i) => ({ ...part, rootId: `${root}/${origins[i]}`, ...(everyTopic ? { tags: [topics[i]!] } : {}) })),
  };
}

/** `question` with the version shown in it: a part the change added is named as `known` names it; the rest keep the name and topic they have. */
export function namedParts(d: DrqChatDraft, question: StructuredQuestion): StructuredQuestion {
  if (question.parts.every((part) => part.rootId)) return question;
  const { parts } = known(d, question) as StructuredQuestion;
  return { ...question, parts: question.parts.map((part, i) => (part.rootId ? part : parts[i])) };
}

// ---- which part is which, across versions ----

interface Piece {
  letter: string;
  essay: boolean;
  /** Both languages, for telling it from the others in another version. */
  said: string;
}

function piecesOf(draft: DrqDraft): Piece[] {
  const at = partLetters(draft);
  const piece = (p: DrqDraft['parts'][number], letter: string): Piece => ({ letter, essay: false, said: JSON.stringify([p.text, p.subParts.map((s) => s.text)]) });
  return [...draft.parts.map((p, i) => piece(p, at.before[i])), { letter: at.essay, essay: true, said: '' }, ...draft.after.map((p, i) => piece(p, at.after[i]))];
}

/**
 * Where each part of version `at` began ("c", or "c2" for a part version 2 added), in printed
 * order. A change rewrites only what was asked, so a part that moved is word for word the same;
 * the rest are taken by letter, and the essay is always the essay.
 */
function partOrigins(d: Pick<DrqChatDraft, 'versions'>, at: number): string[] {
  const is = piecesOf(d.versions[at].draft);
  const from = d.versions[at].from ?? at - 1;
  // A saved list can say anything: only an earlier version is read.
  if (!(from < at && d.versions[from])) return is.map((p) => p.letter);
  const was = piecesOf(d.versions[from].draft);
  const origins = partOrigins(d, from);
  const moved = is.map((p) => {
    const same = was.flatMap((w, i) => (p.essay ? w.essay : !w.essay && w.said === p.said) ? [i] : []);
    return same.find((i) => was[i].letter === p.letter) ?? same[0];
  });
  return is.map((p, i) => {
    const letter = was.findIndex((w) => w.letter === p.letter);
    const before = moved[i] ?? (letter >= 0 && !moved.includes(letter) ? letter : undefined);
    return before === undefined ? `${p.letter}${at}` : origins[before];
  });
}

export async function keepDrq(d: DrqChatDraft, opts: DrqBuildOptions, io: BankIO = {}): Promise<DraftKept | undefined> {
  const shown = drqShown(d);
  if (!shown) return undefined;
  // Every version, with and without answer lines: any of them in the bank is one we put there.
  const ours = new Set(d.versions.flatMap((v) => [true, false].map((answerSpace) => contentKey(drqQuestion(v.draft, { ...opts, answerSpace })))));
  return keepDraftInBank(known(d, drqQuestion(shown.draft, opts)), { root: drqRoot(d), ours }, io);
}
