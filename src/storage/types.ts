import type { Worksheet } from '@/model/types';
import type { FolderState } from './folders';

/**
 * Storage (§6). Deliberately an interface so a server-backed store can slot in
 * later without touching the editor. Two implementations ship: browser localStorage
 * and, on desktop, files under the app data directory.
 */

export interface WorksheetSummary {
  id: string;
  title: string;
  updatedAt: string;
  /**
   * How much is in the document, for the file list.
   *
   * Stored in the index rather than derived on demand: the list shows every saved
   * document at once, and deriving these would mean parsing and migrating every
   * worksheet in storage on every visit to the start screen — the one screen that has
   * to be instant, since it is what the app opens on.
   *
   * Optional because an index written by an earlier build has neither, and a file list
   * that refuses to show those documents would look like the work had been lost.
   */
  questionCount?: number;
  hasCover?: boolean;
  /**
   * The paper's total marks as `worksheetMarks` derives it (only the best n of an "answer
   * any n" section), recorded at save beside `questionCount` for the same reason. A cache,
   * never a source of truth: the document's own marks are, and every save rewrites it.
   * Absent on a row an earlier build wrote (shown as nothing until that document is next
   * saved) or when the derivation failed; read it through `cardMarks` (dashboard.ts).
   */
  totalMarks?: number;
  /**
   * `Worksheet.kind` as stored: 'bank' for a question bank, or a later build's kind passed
   * through. Absent = a paper; read it as `=== 'bank'`.
   */
  kind?: 'bank' | (string & {});
  /**
   * The paper's set (`Worksheet.paperSet`, k-0299) as the document stores it: written from
   * row revision 3. Read it through `summarySet` (`storage/paperSets.ts`): the index is
   * validated per row, and an older build passes the field through untouched.
   */
  set?: { id: string; name: string };
  /**
   * Which exam paper this is (`setRoleOf`): only Paper 1s and Paper 2s may join a set.
   * Absent = not an exam paper (or a row before revision 3, repaired on the next list).
   */
  paper?: 'paper1' | 'paper2' | (string & {});
  /**
   * The row's revision (§ INDEX_ROW_REV in summaries.ts). Absent on a row v0.5.0 or
   * earlier wrote: that row's missing `kind` is read from the document, once.
   */
  indexRev?: number;
}

/** A Trash row: the summary the document had when it was deleted, plus when. */
export interface TrashedSummary extends WorksheetSummary {
  /** ISO time it was moved to Trash; it is purged `TRASH_RETENTION_DAYS` later. */
  deletedAt: string;
}

/**
 * What `adopt` must find stored for the id first: `{ place, hash }` (the content hash the sync
 * engine computes, `sha256(stringifyWorksheet(…))`, of the live or the trashed document), or
 * `null` for nothing at all.
 */
export type AdoptExpect = { place: 'live' | 'trash'; hash: string } | null;

/** `strict`: reject when the library cannot be read, instead of answering an empty list. */
export interface ListOptions {
  strict?: boolean;
}

export interface WorksheetStore {
  list(options?: ListOptions): Promise<WorksheetSummary[]>;
  /**
   * `undefined` means nothing is stored under the id. A document that is there but would not
   * read or parse rejects: a caller that drops, deletes or replaces what is missing must never
   * do it to one of those.
   */
  load(id: string): Promise<Worksheet | undefined>;
  save(worksheet: Worksheet): Promise<void>;
  /**
   * Write a document the sync engine downloaded: `save`, except it may replace a newer
   * build's document — but never with an older schema (§ `adoptRefused`, which throws
   * `NewerDocumentError`). Announced with `origin: 'sync'`. With `expect`, the stored state
   * is checked first, with no other write of this store in between: anything else and
   * nothing is written, resolving `'changed'`.
   */
  adopt(worksheet: Worksheet, expect?: AdoptExpect): Promise<void | 'changed'>;
  /** A trashed document's content (`load` reads only live ones on desktop). Rejects as `load` does. */
  loadTrashed(id: string): Promise<Worksheet | undefined>;
  /** Give a saved document a new name, without opening it. Never touches its title. */
  rename(id: string, name: string): Promise<void>;
  /** Delete for good, bypassing Trash. Also drops a row naming a document that is gone. */
  remove(id: string): Promise<void>;
  /** Move to Trash: out of `list()`, into `listTrash()`, restorable until purged. */
  trash(id: string): Promise<void>;
  /**
   * Trashed documents, most recently deleted first. Purges anything past the retention
   * window on the way out — lazily, so no timer has to be running when it expires.
   */
  listTrash(options?: ListOptions): Promise<TrashedSummary[]>;
  /**
   * Back into `list()`. Resolves to the id it is live under — a fresh one if that id is
   * live again already (never overwritten) — or `undefined` if nothing was there.
   */
  restore(id: string): Promise<string | undefined>;
  /** Delete one trashed document for good. Never touches a live document. */
  purge(id: string): Promise<void>;
  emptyTrash(): Promise<void>;
  /**
   * The dashboard's folders and which document is in which (§ folders.ts). Never
   * throws: anything unreadable is "no folders", so every document shows at root. `strict`
   * rejects when there are folders and they could not be read: a change is worked out from what
   * is stored, so one failed read would otherwise write back an empty list.
   */
  readFolders(options?: { strict?: boolean }): Promise<FolderState>;
  writeFolders(state: FolderState): Promise<void>;
  /**
   * Forget every saved document.
   *
   * Distinct from `remove` per id because the editor reopens the most recently saved
   * worksheet on load, so "start completely fresh" is a statement about the *store*,
   * not about one document — deleting them one at a time would need the caller to
   * enumerate what it is trying to forget. Takes Trash, folders, 題型 and saved graphs with it. A save
   * already writing when it starts must not land after it.
   */
  clear(): Promise<void>;
}
