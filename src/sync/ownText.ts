import { classifyKey, documentKey } from './keys';
import { conflictCopyOf } from './plan';
import { readLocalDoc } from './snapshot';
import type { CopyNamer, SyncStore } from './types';

/** This computer's version of a paper, ready to upload under `key`. */
export interface OwnText {
  key: string;
  text: string;
  /** The hash of what is held here, before it is named a copy. */
  hash: string;
}

/**
 * What this computer holds at `key`, for Re-publish (esv1 § 8.7): under its own key, or as the copy a
 * first sync's "keep both" would make of it. Null when it can't stand in for the paper: not here,
 * moved, unreadable, or written by a newer build.
 */
export async function readOwnText(store: SyncStore, namer: CopyNamer, key: string, asCopy: boolean, now = new Date()): Promise<OwnText | null> {
  const kind = classifyKey(key);
  if (kind?.stem === undefined) return null;
  const doc = await readLocalDoc(store, kind.stem).catch(() => undefined);
  if (!doc || doc.place !== kind.place || doc.content === 'unreadable' || doc.content.newer) return null;
  const { content } = doc;
  if (!asCopy) return { key, text: content.text, hash: content.hash };
  const copy = conflictCopyOf(doc.id, content, doc.place, { namer, now });
  return { key: documentKey(copy.id, copy.place), text: copy.text, hash: content.hash };
}
