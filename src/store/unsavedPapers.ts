import { create } from 'zustand';
import type { Worksheet } from '@/model/types';

/**
 * Papers that left the editor with edits the computer would not take (a full disk, a locked
 * file): opening another paper swaps the editor at once, and the write that follows can fail.
 * Each is held here, by value, until it is written or opened again, and closing the app counts
 * it as unsaved. Nothing here survives the app.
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

/** Write every held paper; one that fails stays held, and the first failure is thrown at the end. */
export async function writeUnsavedPapers(save: (paper: Worksheet) => Promise<void>): Promise<void> {
  let failed: { error: unknown } | undefined;
  for (const paper of useUnsavedPapers.getState().papers) {
    try {
      await save(paper);
      // Opened, or kept again with later edits, during the write: that copy is not this one.
      const { papers } = useUnsavedPapers.getState();
      if (papers.includes(paper)) useUnsavedPapers.setState({ papers: papers.filter((held) => held !== paper) });
    } catch (error) {
      failed ??= { error };
    }
  }
  if (failed) throw failed.error;
}
