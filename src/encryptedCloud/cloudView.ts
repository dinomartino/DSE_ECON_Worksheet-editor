import { useSyncExternalStore } from 'react';

/**
 * What the Storage tab shows of Encrypted cloud beyond the sync status (`sync/syncView.ts`): whether
 * it is on here, and what the last accepted index holds. Written only by `controller.ts`; tiny and
 * Tauri-free, so the Settings pane can read it before the controller loads.
 */
export interface CloudView {
  /** Undefined until the controller has looked (never, in a release build or on the web). */
  on?: boolean;
  papers: number | null;
  computers: number | null;
  /** The last refusal code (`index_rollback`, …) while the cloud can't be trusted, else null. */
  refusal: string | null;
  /** That refusal is one Re-publish from this computer can end (esv1 § 8.7). */
  republish?: boolean;
}

const INITIAL: CloudView = { papers: null, computers: null, refusal: null };
let view: CloudView = INITIAL;
const listeners = new Set<() => void>();

export function cloudView(): CloudView {
  return view;
}

export function setCloudView(patch: Partial<CloudView>): void {
  const next = { ...view, ...patch };
  if ((Object.keys(next) as (keyof CloudView)[]).every((k) => next[k] === view[k])) return;
  view = next;
  for (const listener of [...listeners]) listener();
}

export function subscribeCloudView(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useCloudView(): CloudView {
  return useSyncExternalStore(subscribeCloudView, cloudView, () => INITIAL);
}

// Dev builds only (Next inlines NODE_ENV, so production drops it): screenshots of Settings → Storage
// with the cloud on (`scripts/cloud-storage-shot.mjs`) need no real vault or second computer.
if (process.env.NODE_ENV === 'development' && typeof window !== 'undefined') {
  Object.assign(window, { __econCloudView: { set: setCloudView } });
}

/** Test seam. */
export function resetCloudViewForTest(): void {
  view = INITIAL;
}
