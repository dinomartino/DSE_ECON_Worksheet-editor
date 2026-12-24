import { drqBuild, drqPieces, drqQuestion, partsQuestion, type DrqBuildOptions, type DrqDraft } from '@/drqDraft';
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

// ---- some of its parts (step 5) ----

/** What a part says, both languages, for telling it from the others in another version. */
const said = (piece: ReturnType<typeof drqPieces>[number]['piece']): string => JSON.stringify('text' in piece ? [piece.text, piece.subParts.map((s) => s.text)] : [piece.lead, piece.options, piece.discuss]);

/**
 * Which part of the version before each part of `now` was; '' for a new one. A change rewrites only
 * what was asked, so a part that moved is word for word the same; the rest are taken by letter,
 * and the essay is always the essay.
 */
function partsBefore(before: DrqDraft, now: DrqDraft): string[] {
  const [was, is] = [drqPieces(before), drqPieces(now)];
  const moved = is.map(({ piece, letter }) => {
    if (piece === now.essay) return was.find((w) => w.piece === before.essay)!.letter;
    const same = was.filter((w) => w.piece !== before.essay && said(w.piece) === said(piece));
    return (same.find((w) => w.letter === letter) ?? same[0])?.letter;
  });
  return is.map(({ letter }, i) => moved[i] ?? (was.some((w) => w.letter === letter) && !moved.includes(letter) ? letter : ''));
}

/** Each part of version `at` by where it began ("c", or "c2" for a part version 2 added), in printed order. */
function partOrigins(d: Pick<DrqChatDraft, 'versions'>, at: number): string[] {
  const version = d.versions[at];
  const letters = drqPieces(version.draft).map((p) => p.letter);
  const from = version.from ?? at - 1;
  // A saved list can say anything: only an earlier version is read.
  const before = from < at ? d.versions[from] : undefined;
  if (!before) return letters;
  const origins = partOrigins(d, from);
  const was = drqPieces(before.draft).map((p) => p.letter);
  return partsBefore(before.draft, version.draft).map((l, i) => origins[was.indexOf(l)] ?? `${letters[i]}${at}`);
}

/** What the ticked parts' copies are known by: a question of its own beside the whole DRQ, the same one after a change moves its letters. */
export const drqPartsRoot = (d: DrqChatDraft, letters: readonly string[]): string => `${drqRoot(d)}-${originsOf(d, d.at, letters).sort().join('')}`;

const originsOf = (d: DrqChatDraft, at: number, letters: readonly string[]): string[] => {
  const all = drqPieces(d.versions[at].draft).map((p) => p.letter);
  return partOrigins(d, at).filter((_, i) => letters.includes(all[i]));
};

/** `letters`' parts of the version shown, with the Sources they need, as one question of the bank. Every part = the whole DRQ. */
export async function keepDrqParts(d: DrqChatDraft, letters: readonly string[], opts: DrqBuildOptions, io: BankIO = {}): Promise<DraftKept | undefined> {
  const shown = drqShown(d);
  if (!shown) return undefined;
  const taken = drqPieces(shown.draft).filter((p) => letters.includes(p.letter));
  if (!taken.length) return undefined;
  if (taken.length === drqPieces(shown.draft).length) return keepDrq(d, opts, io);
  const origins = originsOf(d, d.at, letters);
  const ours = new Set(
    d.versions.flatMap((v, at) => {
      const from = partOrigins(d, at);
      const same = drqPieces(v.draft).flatMap((p, i) => (origins.includes(from[i]) ? [p.letter] : []));
      return same.length === origins.length ? [true, false].map((answerSpace) => contentKey(partsQuestion(v.draft, same, { ...opts, answerSpace }))) : [];
    }),
  );
  return keepDraftInBank(partsQuestion(shown.draft, letters, opts), { root: drqPartsRoot(d, letters), ours }, io);
}
