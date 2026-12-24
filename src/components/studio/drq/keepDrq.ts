import { drqBuild, drqQuestion, type DrqBuildOptions } from '@/drqDraft';
import { keepDraftInBank, type BankIO, type DraftKept } from '@/library/bankDocs';
import { contentKey } from '@/library/contentKey';
import type { Question } from '@/model/types';
import type { QuestionBuild } from '@/store/worksheetStore';
import { drqShown, type DrqChatDraft } from '../chat/chatTypes';

/**
 * "Keep in my 題庫" on a DRQ's card (k-1078, user u-r59q): the version shown, as Accept would put
 * it in a paper, into the teacher's one bank. No paper is needed or changed.
 */

/** What a DRQ's copies are known by, in the bank and in the paper it is accepted into. */
export const drqRoot = (d: Pick<DrqChatDraft, 'id'>): string => `drq-${d.id}`;

/** The version shown for a paper, known by its draft: the copy there and the one kept in 題庫 are one question in 題庫. */
export function drqForPaper(d: DrqChatDraft, opts: DrqBuildOptions): QuestionBuild | undefined {
  const shown = drqShown(d);
  if (!shown) return undefined;
  const build = drqBuild(shown.draft, opts);
  return { ...build, fill: (fresh) => ({ ...build.fill(fresh), lineage: { rootId: drqRoot(d) } }) as Question };
}

export async function keepDrq(d: DrqChatDraft, opts: DrqBuildOptions, io: BankIO = {}): Promise<DraftKept | undefined> {
  const shown = drqShown(d);
  if (!shown) return undefined;
  // Every version, with and without answer lines: any of them in the bank is one we put there.
  const ours = new Set(d.versions.flatMap((v) => [true, false].map((answerSpace) => contentKey(drqQuestion(v.draft, { ...opts, answerSpace })))));
  return keepDraftInBank(drqQuestion(shown.draft, opts), { root: drqRoot(d), ours }, io);
}
