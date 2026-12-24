import { cameByLetter, draftOfPaper, looksLikeDrq, putInPaper, stillThatDrq, type DrqBuildOptions, type DrqDraft } from '@/drqDraft';
import type { StructuredQuestion, Worksheet } from '@/model/types';
import { drqShown, type DrqChatDraft } from '../chat/chatTypes';
import { namedParts } from '../drq/keepDrq';

/**
 * A DRQ of the ✦ Write chat that is on the paper (k-1058, u-7r1o): which question it is, what it
 * reads there now, and the shown version put into it. Pure; the chat store asks through a port,
 * the card and the routing directly.
 */
export interface DrqPlace {
  question: StructuredQuestion;
  /** The version the paper holds, the teacher's own edits on top. */
  at: number;
}

/**
 * Where an accepted DRQ is in `worksheet`, or undefined when it is gone from it. One accepted before
 * the chat kept its question's id is known by its Sources (develop builds before k-1058).
 */
export function drqPlace(d: DrqChatDraft, worksheet: Pick<Worksheet, 'questions'>): DrqPlace | undefined {
  if (d.state !== 'added') return undefined;
  const at = d.inPaper?.at ?? d.at;
  const version = d.versions[at];
  if (!version) return undefined;
  const found = worksheet.questions.filter((q): q is StructuredQuestion => q.type === 'structured' && (d.inPaper ? q.id === d.inPaper.question : looksLikeDrq(q, version.draft)));
  return found.length === 1 ? { question: found[0], at } : undefined;
}

/** The DRQ as the paper reads; null when its Sources or parts were added or taken out by hand. */
export const readFromPaper = (d: DrqChatDraft, place: DrqPlace): DrqDraft | null => draftOfPaper(place.question, d.versions[place.at].draft);

/** Whether a change in words can still be put into the question. */
export const changeable = (d: DrqChatDraft, place: DrqPlace): boolean => stillThatDrq(place.question, d.versions[place.at].draft);

/** The version on the card is not the one in the paper. */
export const waitsForPaper = (d: DrqChatDraft, place: DrqPlace): boolean => d.at !== place.at;

/** The question with the shown version in it, and what the teacher typed that it writes over. */
export function putIn(d: DrqChatDraft, place: DrqPlace, opts: DrqBuildOptions): { question: StructuredQuestion; lost: string[] } | null {
  const shown = drqShown(d);
  if (!shown) return null;
  const put = (base: DrqDraft, came: Parameters<typeof putInPaper>[2]['came']) => {
    const made = putInPaper(place.question, shown.draft, { base, came }, opts);
    return made && { ...made, question: namedParts(d, made.question) };
  };
  // Made from what the paper held; any other version goes by its letters.
  if (shown.paper?.at === place.at) return put(shown.paper.base, shown.paper);
  const base = readFromPaper(d, place);
  return base && put(base, cameByLetter(base, shown.draft));
}

