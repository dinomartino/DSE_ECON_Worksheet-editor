import { create } from 'zustand';
import { HOST_MESSAGES } from '@/app/messages';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import { newId } from '@/model/factories';
import type { Worksheet } from '@/model/types';
import { onStoreChange } from '@/storage/changes';
import { worksheetTitle } from '@/storage/document';

/**
 * Papers that left the editor with edits the computer would not take (a full disk, a locked
 * file): opening another paper swaps the editor at once, and the write that follows can fail.
 * Each is held here, by value, until it is written or opened again, and closing the app counts
 * it as unsaved. Nothing here survives the app.
 *
 * A held paper was made from the stored version of that moment, so it is only written over that one:
 * sync leaves the paper alone while it is held (`src/sync/openEditor.ts`), and when anything else
 * writes it (a rename, a tag from the question bank) the held one becomes a paper of its own. Trashed
 * or cleared, its held edits go with it.
 */
export const useUnsavedPapers = create<{ papers: readonly Worksheet[] }>(() => ({ papers: [] }));

const without = (id: string) => useUnsavedPapers.getState().papers.filter((paper) => paper.id !== id);

export function keepUnsaved(paper: Worksheet): void {
  useUnsavedPapers.setState({ papers: [...without(paper.id), paper] });
}

/** The held copy of a paper about to be opened: it goes back to the editor, and out of here. */
export function takeUnsaved(id: string): Worksheet | undefined {
  const paper = useUnsavedPapers.getState().papers.find((held) => held.id === id);
  if (paper) useUnsavedPapers.setState({ papers: without(id) });
  return paper;
}

/** Papers `writeUnsavedPapers` is writing: that save is the held copy's own. */
const writing = new Set<string>();

onStoreChange((change) => {
  const { papers } = useUnsavedPapers.getState();
  if (papers.length === 0) return;
  if (change.kind === 'cleared') return useUnsavedPapers.setState({ papers: [] });
  const held = papers.find((paper) => paper.id === change.docId);
  if (!held || writing.has(held.id)) return;
  if (change.kind === 'trashed' || change.kind === 'removed') return useUnsavedPapers.setState({ papers: without(held.id) });
  const m = resolveMessages(HOST_MESSAGES, uiLanguage());
  const own = { ...held, id: newId(), name: m.keptAsCopy(worksheetTitle(held)) };
  useUnsavedPapers.setState({ papers: papers.map((paper) => (paper === held ? own : paper)) });
});

/** Write every held paper; one that fails stays held, and the first failure is thrown at the end. */
export async function writeUnsavedPapers(save: (paper: Worksheet) => Promise<void>): Promise<void> {
  let failed: { error: unknown } | undefined;
  for (const paper of useUnsavedPapers.getState().papers) {
    writing.add(paper.id);
    try {
      await save(paper);
      // Opened, or kept again with later edits, during the write: that copy is not this one.
      const { papers } = useUnsavedPapers.getState();
      if (papers.includes(paper)) useUnsavedPapers.setState({ papers: papers.filter((held) => held !== paper) });
    } catch (error) {
      failed ??= { error };
    } finally {
      writing.delete(paper.id);
    }
  }
  if (failed) throw failed.error;
}
