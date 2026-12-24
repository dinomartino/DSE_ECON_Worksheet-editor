/**
 * The near-copy note's own words (`DraftNote.detail`, English, saved with the chat), written and
 * read in one place (k-1088): the card reads back which question the note names, so a teacher can
 * open it beside the draft. Read from the words, not a new field, so a draft saved before k-1088
 * opens its question too.
 */

/** `closest`: the near-copy check's id of the question (`questionStudio/corpus.ts`), when it has one. */
export const nearCopyDetail = (percent: number, closest?: string): string => `${percent}% the same words as ${closest ?? 'a real question'}`;

/** The share and the id a note names; undefined for words this build did not write. */
export function readNearCopy(detail: string): { percent: number; id: string } | undefined {
  const m = /^(\d+)% the same words as (.+)$/.exec(detail);
  return m ? { percent: Number(m[1]), id: m[2] } : undefined;
}
