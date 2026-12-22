import type { Scheduler } from './scheduler';

/**
 * Holding sync's local writes around a read and the write it leads to (`Scheduler.holdWrites`).
 * Opening a document reads it, then writes it back; a download landing between the two would be
 * written over, and the next run would upload the old version. A run in flight goes on meanwhile
 * and never holds up `work` for the network (k-1022): what it has fetched waits for `work`, then
 * the document is read again. Without sync (the web, no folder, not loaded yet): just `work`.
 * Static and Tauri-free: `EditorHost` registers the scheduler once it has loaded sync.
 */

type Pausable = Pick<Scheduler, 'holdWrites'>;

let current: () => Pausable | undefined = () => undefined;

export function setSyncPause(get: (() => Pausable | undefined) | undefined): void {
  current = get ?? (() => undefined);
}

export function whileSyncPaused<T>(work: () => Promise<T>): Promise<T> {
  const scheduler = current();
  return scheduler ? scheduler.holdWrites(work) : work();
}

/** Documents whose unsaved edits left the editor and are not written yet, and how many writes. */
const leaving = new Map<string, number>();

/**
 * Runs `work`, which writes the unsaved edits of `id`, a document no longer in the editor. Until it
 * settles sync treats `id` as it did while open and unsaved (`openEditor.ts:isBusy`): a download of
 * it recorded in between would make those edits look newer than the version they never saw.
 */
export async function whileLeaving<T>(id: string, work: () => Promise<T>): Promise<T> {
  leaving.set(id, (leaving.get(id) ?? 0) + 1);
  try {
    return await work();
  } finally {
    const left = (leaving.get(id) ?? 1) - 1;
    if (left > 0) leaving.set(id, left);
    else leaving.delete(id);
  }
}

export const isLeaving = (id: string): boolean => leaving.has(id);
