/**
 * Who may write this computer's library now (k-1022): the app reading a paper and writing what the
 * open writes (`hold`), or a sync run putting a version it has already fetched into the store
 * (`turn`). Never both, and neither waits for the network: a run fetches first, then asks for its
 * turn, and re-reads the paper inside it. So an open waits at most for one local write.
 *
 * - Holds may overlap and nest (an open inside an open): only a turn excludes them.
 * - A hold goes before any turn still waiting, so opening is never behind a run's queue.
 * - With no turn under way `hold` starts `work` at once, in the same tick.
 */
export interface LocalGate {
  hold<T>(work: () => Promise<T>): Promise<T>;
  /** Never inside another turn: it would wait for itself. */
  turn<T>(work: () => Promise<T>): Promise<T>;
}

export function createLocalGate(): LocalGate {
  let holds = 0;
  /** Settles (never rejects) when the turn under way ends. */
  let current: Promise<void> | undefined;
  let waiting: (() => void)[] = [];
  return {
    async hold(work) {
      holds += 1;
      try {
        if (current) await current;
        return await work();
      } finally {
        holds -= 1;
        if (holds === 0) {
          const go = waiting;
          waiting = [];
          for (const next of go) next();
        }
      }
    },
    async turn(work) {
      while (holds > 0 || current) await (current ?? new Promise<void>((resolve) => waiting.push(resolve)));
      let ended = () => {};
      current = new Promise<void>((resolve) => (ended = resolve));
      try {
        return await work();
      } finally {
        current = undefined;
        ended();
      }
    },
  };
}
