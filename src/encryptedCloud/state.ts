import { isDesktop } from '@/platform';
import { syncBaseFile } from '@/storage/fileStore';
import type { BaseFile } from '@/sync/persistentBase';
import type { IndexState } from '@/vault/index';

/**
 * What this computer remembers about the vault's index (esv1 § 8.5, § 8.7), kept beside the sync
 * base of the same source. **The two live and die together** (§ 8.7): no index state means the next
 * run is a first sync with no base (keep both, never trash), so `source.ts` clears the base whenever
 * this loads empty; and the state is written (awaited) before the base moves past it, never after.
 * A file this build can't read is no state, never a guess.
 */

/** An index object this computer sealed and sent for `revision` (esv1 § 8.3 step 4). */
export type SealedCommit = NonNullable<IndexState['pending']>;

export interface KeptState {
  state: IndexState;
  /**
   * Commits sent before `state.pending` whose answer never came (k-1089). Any one of them may be the
   * index Mentor took, or still takes, so each is remembered until an accepted index passes its
   * revision. Beside `state`, not in it: 1.0.1 reads the file and leaves this out.
   */
  unanswered?: SealedCommit[];
  /**
   * This computer held every paper of the accepted list at this revision (esv1 § 8.7): what lets
   * Re-publish speak for that list. Absent, or not the accepted revision: not known. Beside `state`
   * for the same reason as `unanswered`.
   */
  whole?: number;
  /** When an index was last accepted, by this computer's clock (ms); null before the first. */
  acceptedAt: number | null;
}

export interface VaultStateStore {
  load(): Promise<KeptState | null>;
  save(kept: KeptState): Promise<void>;
  /** Throws if it stays: a forgotten state must really be gone. */
  clear(): Promise<void>;
}

const FORMAT = 1;
const HEX32 = /^[0-9a-f]{32}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

function readCommit(value: unknown): SealedCommit | null {
  const p = value as Record<string, unknown> | null | undefined;
  if (!p || !isCount(p.revision) || typeof p.sha256 !== 'string' || !HEX64.test(p.sha256)) return null;
  return { revision: p.revision, sha256: p.sha256 };
}

/** The stored shape → state, or null for anything off. */
export function readIndexState(value: unknown): IndexState | null {
  if (typeof value !== 'object' || value === null) return null;
  const s = value as Record<string, unknown>;
  if (typeof s.deviceId !== 'string' || !HEX32.test(s.deviceId)) return null;
  if (!isCount(s.revision) || !isCount(s.lastGeneration) || !isCount(s.myLastCommit) || !isCount(s.minGeneration)) return null;
  if (s.minGeneration < 1) return null;
  if (s.sha256 !== null && (typeof s.sha256 !== 'string' || !HEX64.test(s.sha256))) return null;
  if ((s.sha256 === null) !== (s.revision === 0)) return null;
  let pending: IndexState['pending'] = null;
  if (s.pending !== null) {
    pending = readCommit(s.pending);
    if (!pending) return null;
  }
  if (typeof s.maxSeen !== 'object' || s.maxSeen === null || Array.isArray(s.maxSeen)) return null;
  const maxSeen: Record<string, number> = {};
  for (const [id, rev] of Object.entries(s.maxSeen as Record<string, unknown>)) {
    if (!HEX32.test(id) || typeof rev !== 'number' || !Number.isSafeInteger(rev) || rev < -1) return null;
    maxSeen[id] = rev;
  }
  return {
    deviceId: s.deviceId,
    revision: s.revision,
    sha256: s.sha256 as string | null,
    lastGeneration: s.lastGeneration,
    myLastCommit: s.myLastCommit,
    pending,
    maxSeen,
    minGeneration: s.minGeneration,
  };
}

export function parseStateFile(sourceId: string, text: string | undefined): KeptState | null {
  if (text === undefined) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const file = parsed as { format?: unknown; sourceId?: unknown; state?: unknown; acceptedAt?: unknown; unanswered?: unknown; whole?: unknown } | null;
  if (file?.format !== FORMAT || file.sourceId !== sourceId) return null;
  const state = readIndexState(file.state);
  if (!state) return null;
  const acceptedAt = isCount(file.acceptedAt) ? file.acceptedAt : null;
  const unanswered = (Array.isArray(file.unanswered) ? file.unanswered : []).map(readCommit).filter((c) => c !== null);
  const whole = isCount(file.whole) ? { whole: file.whole } : {};
  return { state, acceptedAt, ...(unanswered.length ? { unanswered } : {}), ...whole };
}

export function serializeStateFile(sourceId: string, kept: KeptState): string {
  const unanswered = kept.unanswered?.length ? { unanswered: kept.unanswered } : {};
  return JSON.stringify({ format: FORMAT, sourceId, state: kept.state, acceptedAt: kept.acceptedAt, ...unanswered, ...(kept.whole === undefined ? {} : { whole: kept.whole }) });
}

/** Desktop: one file per source under `$APPDATA/sync`, written whole and at once (no coalescing). */
export function fileStateStore(sourceId: string, file: BaseFile): VaultStateStore {
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => undefined);
    return next;
  };
  return {
    load: () => serial(async () => parseStateFile(sourceId, await file.read().catch(() => undefined))),
    save: (kept) => serial(() => file.write(serializeStateFile(sourceId, kept))),
    clear: () => serial(() => file.remove()),
  };
}

export function memoryStateStore(initial: KeptState | null = null): VaultStateStore & { peek(): KeptState | null } {
  let kept = initial ? structuredClone(initial) : null;
  return {
    peek: () => (kept ? structuredClone(kept) : null),
    load: async () => (kept ? structuredClone(kept) : null),
    save: async (next) => {
      kept = structuredClone(next);
    },
    clear: async () => {
      kept = null;
    },
  };
}

const stores = new Map<string, VaultStateStore>();

/** The app's store for a vault source: a file on desktop, one instance per source (desktop only). */
export function createStateStore(sourceId: string): VaultStateStore {
  if (!isDesktop()) return memoryStateStore();
  let store = stores.get(sourceId);
  if (!store) {
    store = fileStateStore(sourceId, syncBaseFile(`vault-index:${sourceId}`));
    stores.set(sourceId, store);
  }
  return store;
}
