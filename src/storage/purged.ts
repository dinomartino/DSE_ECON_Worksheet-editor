/**
 * Papers deleted forever on this computer, until sync has removed them from the shared copy too
 * (k-1109). Without this a paper binned and deleted forever before the next sync looks the same as
 * one whose file was lost, and sync brings a lost one back. Written only by a purge that worked
 * (`changes.ts`); saving a paper under the id again takes it out. Losing the list costs only that:
 * the paper comes back.
 */

export const PURGED_KEY = 'econ-worksheet-purged';
/** Far more than one sitting deletes; past it the oldest go. */
const MAX_PURGED = 500;

const storage = () => {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
};

function read(): string[] {
  try {
    const held = JSON.parse(storage()?.getItem(PURGED_KEY) ?? '[]') as unknown;
    return Array.isArray(held) ? held.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function write(ids: string[]): void {
  try {
    if (ids.length) storage()?.setItem(PURGED_KEY, JSON.stringify(ids.slice(-MAX_PURGED)));
    else storage()?.removeItem(PURGED_KEY);
  } catch {
    // Storage full or blocked: the paper may come back once, nothing worse.
  }
}

export const purgedPapers = {
  has: (id: string): boolean => read().includes(id),
  add(ids: readonly string[]): void {
    if (ids.length) write([...read().filter((id) => !ids.includes(id)), ...ids]);
  },
  forget(id: string): void {
    const ids = read();
    if (ids.includes(id)) write(ids.filter((held) => held !== id));
  },
  clear: (): void => write([]),
};
