import { rootIdOf } from '@/model/lineage';
import { parsePatternTag } from '@/model/patterns';
import {
  collapseTagState,
  effectiveSlotTags,
  findSlot,
  isTopicalTag,
  normalizeTagState,
  sameTagState,
  stateFor,
  tagStateOf,
  withTagState,
  type SlotRef,
  type SlotState,
  type TagState,
} from '@/model/tagSlots';
import { addViewCode, codeInScheme, removeViewCode, withViewCodes, writeCodeIn } from '@/model/mcqView';
import { schemeFor, type TopicSchemeId } from '@/model/topicSchemes';
import type { Question, Worksheet } from '@/model/types';
import { liveIds, writableDocument, type CopySkip } from './sameCopies';
import { stateOfRow, tagTime } from './sharedTags';
import type { BankRow, BankSlot } from './types';
import type { WorksheetStore } from '@/storage/types';

/**
 * Topic edits written into the documents that own the questions: one truth per question
 * (C6). An edit applies to the question's shared state (`sharedState`, what the bank and
 * the Topic row show) and every copy it may write adopts the result, under one `tagsAt`
 * stamp, so the change is the newest and wins over any copy it could not reach. Hidden
 * and trashed documents are not in the index and keep their own; a document from a newer
 * build is reported, not written. Either way their older stamp loses.
 *
 * Two writers, each safe for its own reason:
 * - **The bank screen** writes any copy. No editor is mounted there (`EditorHost` renders
 *   the start screen *instead of* `EditorApp`, and leaving the editor awaits
 *   `flushBeforeLeaving`), so no in-memory copy can be saved over the write.
 * - **The editor's Topic row** (`src/components/editor/topicSync.ts`) changes the open
 *   copy through the store (one undo) and writes only the *other* documents here, never
 *   the open one, whose autosave would otherwise race this write.
 *
 * A stale copy adopts the shared state only when a tag write reaches its question (lazy):
 * opening or viewing a document never rewrites it (§ question-library.md, "One tag set").
 *
 * **Edits.** A `TagEdit` changes one list; a `StateEdit` changes a whole tag state (the
 * question's list and every part's, `model/tagSlots.ts`). A plain `TagEdit` given to a
 * write means the whole question (`wholeQuestion`): on a question tagged per part, every
 * part gets it. `atSlot` edits one part, found in each copy by its key.
 *
 * **Lists (k-0841).** Every edit is told which topic list the question reads in (`scheme`,
 * `topicSchemes.ts:schemeFor` of its type: MC the MCQ topics, a long question the LQ
 * topics): `retagQuestion` passes it from the question, a draft (`applyDraft`) from its row.
 * So one edit applied to MC and long questions together (bulk Set topic) writes each in its
 * own list, an other list's topic taken as its namesake or merge (`mcqView.ts:writeCodeIn`).
 */

/** A question's new tags, from its current ones, in the list its type reads (MCQ when not said). */
export type TagEdit = (tags: readonly string[], scheme?: TopicSchemeId) => string[];

const STATE_EDIT: unique symbol = Symbol('StateEdit');

/** A question's new tag state, from its current one (normalized: `normalizeTagState`). Made by the lifters below. */
export type StateEdit = ((state: TagState, scheme?: TopicSchemeId) => TagState) & { readonly [STATE_EDIT]: true };

/** A function over whole states, marked as one. */
export const stateEdit = (fn: (state: TagState, scheme?: TopicSchemeId) => TagState): StateEdit =>
  Object.assign(fn, { [STATE_EDIT]: true as const });

export const isStateEdit = (edit: TagEdit | StateEdit): edit is StateEdit => STATE_EDIT in edit;

/** Any edit as a state edit: a list edit means the whole question. */
export const asStateEdit = (edit: TagEdit | StateEdit): StateEdit => (isStateEdit(edit) ? edit : wholeQuestion(edit));

const withOwnList = (slot: SlotState, own: readonly string[]): SlotState => {
  if (own.length > 0) return { ...slot, own: [...own] };
  const next = { ...slot };
  delete next.own;
  return next;
};

const topical = (tags: readonly string[]) => tags.filter(isTopicalTag);
const free = (tags: readonly string[]) => tags.filter((tag) => !isTopicalTag(tag));

/**
 * The edit on every list the question holds: its own and every part's own list, a list
 * no leaf inherits included. Parts without a list keep inheriting. For edits that only
 * rename or take away (`removeTopics`, `renamePatternEdit`, `removePatternEdit`).
 */
export const everywhere = (edit: TagEdit): StateEdit =>
  stateEdit((state, scheme) => ({
    tags: edit(state.tags, scheme),
    slots: state.slots.map((slot) => (slot.own ? withOwnList(slot, edit(slot.own, scheme)) : slot)),
  }));

/**
 * The edit on the whole question. Without slots: its list, as ever. With slots: free tags
 * stay on the question (the edit's free tags there); every part's list becomes the edit of
 * its topics (so "tag the whole question" tags every part, then parts are refined); a
 * sub-part with its own list has it edited, one without keeps inheriting. What every list
 * edit given to a write means (`asStateEdit`): `addTopics`, `replaceTopics`,
 * `bulkTopicEdit`, `setPatternsEdit`, tag as you go.
 */
export function wholeQuestion(edit: TagEdit): StateEdit {
  return stateEdit((state, scheme) => {
    if (state.slots.length === 0) return { tags: edit(state.tags, scheme), slots: [] };
    const effective = effectiveSlotTags(state);
    return {
      tags: free(edit(state.tags, scheme)),
      slots: state.slots.map((slot) => {
        if (slot.parent === undefined) return withOwnList(slot, topical(edit(effective.get(slot.key) ?? [], scheme)));
        return slot.own ? withOwnList(slot, topical(edit(slot.own, scheme))) : slot;
      }),
    };
  });
}

/**
 * The edit on one part or sub-part: its topics in (its own, else what it inherits), its own
 * list out (topic codes and 題型 only). Found in each copy by key, else by position in a
 * copy of the same shape (`findSlot`); a copy without it is left as it is.
 */
export function atSlot(ref: SlotRef, edit: TagEdit): StateEdit {
  return stateEdit((state, scheme) => {
    const slot = findSlot(state.slots, ref);
    if (!slot) return state;
    const own = topical(edit(effectiveSlotTags(state).get(slot.key) ?? [], scheme));
    return { ...state, slots: state.slots.map((entry) => (entry === slot ? withOwnList(entry, own) : entry)) };
  });
}

/** The slot's own list removed: a sub-part takes its part's topics again ("Same as (a)"). */
export function inheritAtSlot(ref: SlotRef): StateEdit {
  return stateEdit((state) => {
    const slot = findSlot(state.slots, ref);
    if (!slot?.own) return state;
    return { ...state, slots: state.slots.map((entry) => (entry === slot ? withOwnList(entry, []) : entry)) };
  });
}

/** The edit on the question's free tags only (topic codes and 題型 are left where they are). */
export function freeTags(edit: TagEdit): StateEdit {
  return stateEdit((state, scheme) => ({ ...state, tags: [...topical(state.tags), ...free(edit(free(state.tags), scheme))] }));
}

/** Each edit on the result of the one before. */
export const thenState = (...edits: readonly (TagEdit | StateEdit)[]): StateEdit =>
  stateEdit((state, scheme) => edits.reduce((acc, edit) => asStateEdit(edit)(acc, scheme), state));

/** Codes of either list as the question's own list writes them (`writeCodeIn`), each once. */
const inList = (codes: readonly string[], scheme: TopicSchemeId | undefined) => [...new Set(codes.flatMap((code) => writeCodeIn(code, scheme)))];

/**
 * Replace the topics, keep free tags (in their place, after the topics). Topics are read
 * and written through the question's list view (k-0569, k-0841, `model/mcqView.ts:withViewCodes`):
 * a list topic keeps or gains the EDB codes it stands for (and its `@mcq:` / `@lq:` tag where
 * those do not say it); a section or an EDB code stays itself. A 題型 stays only while its
 * sub-topic does.
 */
export const replaceTopics =
  (codes: readonly string[]): TagEdit =>
  (tags, scheme) =>
    unique(withViewCodes(tags, inList(codes, scheme), scheme));

/** Add topics (view codes, or EDB codes) to whatever is there. */
export const addTopics =
  (codes: readonly string[]): TagEdit =>
  (tags, scheme) =>
    unique(inList(codes, scheme).reduce<string[]>((acc, code) => addViewCode(acc, code, scheme), [...tags]));

/** Take topics off, with their 題型 (a list topic with the EDB codes only it needed); keep everything else. */
export const removeTopics =
  (codes: readonly string[]): TagEdit =>
  (tags, scheme) =>
    unique(removeCodesIn(codes, scheme).reduce<string[]>((acc, code) => removeViewCode(acc, code, scheme), [...tags]));

/** Codes to take off, in the question's list: an other list's topic as its namesake only (never a merge's codes). */
const removeCodesIn = (codes: readonly string[], scheme: TopicSchemeId | undefined) => [...new Set(codes.map((code) => codeInScheme(code, scheme)))];

/** Take these exact tags off (and the 題型 hanging on any of them), reading nothing: an Undo of what one save added. */
export const withoutTags =
  (tags: readonly string[]): TagEdit =>
  (list) =>
    list.filter((tag) => !tags.includes(tag) && !(parsePatternTag(tag) && tags.includes(parsePatternTag(tag)!.topic)));

/**
 * Bulk "Set topic": add the ticked topics, take them off, or make them the only ones. On
 * a question tagged per part it applies to every part (`wholeQuestion`, the user's call).
 */
export type BulkTopicMode = 'add' | 'remove' | 'replace';

export function bulkTopicEdit(mode: BulkTopicMode, codes: readonly string[]): TagEdit {
  if (mode === 'remove') return removeTopics(codes);
  if (mode === 'replace') return replaceTopics(codes);
  return addTopics(codes);
}

/** Trimmed, blanks and repeats dropped. A non-string tag is not ours to read: kept as it is. */
function unique(tags: readonly string[]): string[] {
  const kept = tags.map((tag) => (typeof tag === 'string' ? tag.trim() : tag)).filter((tag) => tag !== '');
  return [...new Set(kept)];
}

const sameSet = (a: readonly string[], b: readonly string[]) => new Set(a).size === new Set(b).size && a.every((tag) => b.includes(tag));

/**
 * One copy's topic change, carried to a set: it ends holding every tag the edited copy now
 * holds, minus what the edit took off, plus whatever else it already had. A set already
 * holding that, in any order, is returned as it is.
 */
export function matchEdit(before: readonly string[], after: readonly string[]): TagEdit {
  const removed = new Set(before.filter((tag) => !after.includes(tag)));
  return (tags) => {
    const next = unique([...after, ...tags.filter((tag) => !removed.has(tag))]);
    return sameSet(next, tags) ? [...tags] : next;
  };
}

/**
 * Only the change from `before` to `after`: what was added goes on, what was taken off comes
 * off, anything else a list holds stays. Unlike `matchEdit`, it never copies the rest of
 * `after` in, so applied to every part (`wholeQuestion`) it does not give one part's topics
 * to another.
 */
export function changeEdit(before: readonly string[], after: readonly string[]): TagEdit {
  const removed = new Set(before.filter((tag) => !after.includes(tag)));
  const added = after.filter((tag) => !before.includes(tag));
  return (tags) => unique([...tags.filter((tag) => !removed.has(tag)), ...added]);
}

/** A question's identity across copies, keyed as the index keys it (`BankRow.rootId`). */
export const rootOf = (question: Pick<Question, 'id' | 'lineage'>): string => rootIdOf(question);

/**
 * One question with `edit` applied, stamped `now` when it changed: the same object when it
 * did not. The edit reads the state normalized (`normalizeTagState`: older whole-question
 * topics moved onto the parts), so the first write moves them down in the same save, and
 * writes it collapsed (`collapseTagState`). Nothing else in the question changes.
 *
 * With `shared` (the question's shared state as its bank row or the Topic row showed it),
 * the edit applies to that and the copy adopts the result. It is stamped when its lists
 * change, and also when the edit changed the shared state though this copy already held
 * the result: the stamp is what makes the change outrank a copy the write could not reach.
 */
export function retagQuestion<Q extends Question>(question: Q, edit: TagEdit | StateEdit, now: string, shared?: TagState): Q {
  const own = collapseTagState(normalizeTagState(tagStateOf(question)));
  const before = shared ? collapseTagState(normalizeTagState(stateFor(tagStateOf(question), shared))) : own;
  const after = collapseTagState(asStateEdit(edit)(before, schemeFor(question.type)));
  const decided = shared !== undefined && !sameTagState(after, before);
  if (!decided && sameTagState(after, own)) return question;
  const { tagsAt: _old, ...rest } = withTagState(question, after);
  void _old;
  // Stamped on removal too: the newest stamp is the question's state (`sharedState`).
  return { ...rest, tagsAt: now } as Q;
}

/**
 * The document with `edit` applied to the listed questions' tags and nothing else: every
 * other question keeps its object, every other field its value. An empty list removes its
 * key rather than storing `[]`. A changed question's `tagsAt` is stamped `now`. Returns the
 * same object when nothing changes; `updatedAt` moves only when something did.
 *
 * With `shared` (question id -> its shared state, what the teacher saw), the edit applies to
 * that state and the question adopts the result (`retagQuestion`).
 */
export function withQuestionTags(
  worksheet: Worksheet,
  questionIds: readonly string[],
  edit: TagEdit | StateEdit,
  now = new Date().toISOString(),
  shared?: ReadonlyMap<string, TagState>,
): Worksheet {
  const targets = new Set(questionIds);
  let changed = false;
  const questions = worksheet.questions.map((question) => {
    if (!targets.has(question.id)) return question;
    const next = retagQuestion(question, edit, now, shared?.get(question.id));
    if (next !== question) changed = true;
    return next;
  });
  return changed ? { ...worksheet, questions, updatedAt: now } : worksheet;
}

export interface TagWrite {
  docId: string;
  questionId: string;
  /** The question's shared state as its bank row shows it (`stateOfRow`): the edit applies to this. */
  shared?: TagState;
  /**
   * The stamp of `shared` (the published row's `tagsAt`). A copy stamped later was tagged
   * after the row was read (another tab, say): its own tags are the newer truth, so the
   * edit applies to them instead.
   */
  sharedAt?: string;
}

type WriteRow = Pick<BankRow, 'rootId' | 'docId' | 'questionId'> & {
  tagsAt?: string;
  tags?: readonly string[];
  slots?: readonly BankSlot[];
  ownTags?: readonly string[];
};

/**
 * One write per copy of each listed question: every row of the index whose `rootId` is
 * one of `rootIds`, in index order, each (document, question) once. A row carrying `tags`
 * (a published row: the shared state) passes its state on as `shared`.
 */
export function copyWrites(rows: readonly WriteRow[], rootIds: Iterable<string>): TagWrite[] {
  const roots = new Set(rootIds);
  const seen = new Set<string>();
  const out: TagWrite[] = [];
  for (const row of rows) {
    const key = `${row.docId}\u0000${row.questionId}`;
    if (!roots.has(row.rootId) || seen.has(key)) continue;
    seen.add(key);
    out.push({
      docId: row.docId,
      questionId: row.questionId,
      ...(row.tags ? { shared: stateOfRow({ tags: row.tags, slots: row.slots, ownTags: row.ownTags }) } : {}),
      ...(row.tags && row.tagsAt !== undefined ? { sharedAt: row.tagsAt } : {}),
    });
  }
  return out;
}

/** Every indexed copy of `question` in a document other than `openDocId` (`copyWrites`). */
export function otherCopyWrites(
  rows: readonly WriteRow[],
  question: Pick<Question, 'id' | 'lineage'>,
  openDocId: string,
): TagWrite[] {
  return copyWrites(
    rows.filter((row) => row.docId !== openDocId),
    [rootOf(question)],
  );
}

export interface WriteReport {
  /** Documents saved. */
  saved: string[];
  /** Documents left as they were, and why. */
  failed: { docId: string; reason: string }[];
}

/** One question a tag write changed: the question as it was and as it was saved. */
export interface TagChange {
  docId: string;
  questionId: string;
  before: Question;
  after: Question;
}

/**
 * Apply `edit` to each listed question (to its `shared` state when the write carries one):
 * one load and one save per owning document, so a bulk "Set topic" over 40 questions in 3
 * papers is 3 writes, every copy under the one stamp `now`. A document in Trash, hidden
 * from the bank, or from a newer build is never written, even from a stale row; each is
 * reported (`writableDocument`, the check ✦ Fill uses).
 */
export async function writeTags(
  store: Pick<WorksheetStore, 'list' | 'load' | 'save'>,
  writes: readonly TagWrite[],
  edit: TagEdit | StateEdit,
  /** Checked just before each document is read: true leaves it alone, unreported. */
  skip: (docId: string) => boolean = () => false,
  now = new Date().toISOString(),
  /** Each question changed, once its document is saved (what an undo needs: `swapTags`). */
  onChange?: (change: TagChange) => void,
): Promise<WriteReport> {
  const byDoc = new Map<string, string[]>();
  const shared = new Map<string, Map<string, TagWrite>>();
  for (const write of writes) {
    byDoc.set(write.docId, [...(byDoc.get(write.docId) ?? []), write.questionId]);
    if (!write.shared) continue;
    const bases = shared.get(write.docId) ?? new Map<string, TagWrite>();
    bases.set(write.questionId, write);
    shared.set(write.docId, bases);
  }
  const report: WriteReport = { saved: [], failed: [] };
  if (byDoc.size === 0) return report;
  let live: ReadonlySet<string>;
  try {
    live = await liveIds(store);
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : 'it could not be saved';
    return { saved: [], failed: [...byDoc.keys()].filter((docId) => !skip(docId)).map((docId) => ({ docId, reason })) };
  }
  for (const [docId, questionIds] of byDoc) {
    if (skip(docId)) continue;
    try {
      const worksheet = await writableDocument(store, docId, live);
      if (!('id' in worksheet)) {
        report.failed.push({ docId, reason: worksheet.reason });
        continue;
      }
      const written = await saveRevised(store, worksheet, live, (doc) =>
        withQuestionTags(doc, questionIds, edit, now, currentBases(doc, shared.get(docId))),
      );
      if (written === undefined) continue;
      if ('reason' in written) {
        report.failed.push(written);
        continue;
      }
      report.saved.push(docId);
      if (!onChange) continue;
      written.after.questions.forEach((after, index) => {
        const before = written.before.questions[index];
        if (after !== before) onChange({ docId, questionId: after.id, before, after });
      });
    } catch (cause) {
      report.failed.push({ docId, reason: cause instanceof Error ? cause.message : 'it could not be saved' });
    }
  }
  return report;
}

/**
 * Each write's shared state, except where the copy in `worksheet` was stamped after it
 * (`TagWrite.sharedAt`): that copy's own tags are newer than what the bank showed.
 */
function currentBases(worksheet: Worksheet, writes: ReadonlyMap<string, TagWrite> | undefined): ReadonlyMap<string, TagState> | undefined {
  if (!writes) return undefined;
  const bases = new Map<string, TagState>();
  for (const [questionId, write] of writes) {
    if (!write.shared) continue;
    const own = tagTime(worksheet.questions.find((question) => question.id === questionId)?.tagsAt);
    const basis = tagTime(write.sharedAt);
    if (own !== undefined && (basis === undefined || own > basis)) continue;
    bases.set(questionId, write.shared);
  }
  return bases;
}

/** The same saved revision: nothing has written the document between the two reads. */
const sameRevision = (a: Worksheet, b: Worksheet) => a === b || (a.updatedAt === b.updatedAt && JSON.stringify(a) === JSON.stringify(b));

/** How many times a write is recomputed over a document another window keeps saving. */
const REVISION_TRIES = 3;

/** Why a write gave up: the document was saved elsewhere on every try. */
export const REVISION_BUSY = 'it kept changing in another window';

/**
 * Read, change, save, with a revision check (S4): just before saving, the document is
 * read again, and if another tab or window saved it since, the change is recomputed on
 * that newer revision, so a tag write never puts back what the other save replaced.
 * `undefined` when the change changes nothing; a skip when the document stopped being
 * writable (or kept changing) meanwhile.
 */
async function saveRevised(
  store: Pick<WorksheetStore, 'load' | 'save'>,
  loaded: Worksheet,
  live: ReadonlySet<string>,
  change: (worksheet: Worksheet) => Worksheet,
): Promise<{ before: Worksheet; after: Worksheet } | CopySkip | undefined> {
  let base = loaded;
  for (let attempt = 0; attempt < REVISION_TRIES; attempt += 1) {
    const next = change(base);
    if (next === base) return undefined;
    const fresh = await writableDocument(store, base.id, live);
    if (!('id' in fresh)) return fresh;
    if (sameRevision(fresh, base)) {
      await store.save(next);
      return { before: base, after: next };
    }
    base = fresh;
  }
  return { docId: loaded.id, reason: REVISION_BUSY };
}

/** A question's tag lists and their stamp: what a tag write changes and nothing else. */
const sameTagsAndStamp = (a: Question, b: Question) => a.tagsAt === b.tagsAt && sameTagState(tagStateOf(a), tagStateOf(b));

/** `question` holding `source`'s tags and stamp; everything else stays as `question` has it. */
function withTagsOf<Q extends Question>(question: Q, source: Question): Q {
  const { tagsAt: _old, ...rest } = withTagState(question, tagStateOf(source));
  void _old;
  return (source.tagsAt === undefined ? rest : { ...rest, tagsAt: source.tagsAt }) as Q;
}

/**
 * Tag writes stepped back (`direction: 'undo'`, each copy to `before`) or forward again
 * (`'redo'`, to `after`). A copy moves only while its tags and stamp are still exactly
 * what the step left it (a revision check): one tagged since, by the bank screen or another
 * tab, keeps its newer tags and is reported. Only tags and `tagsAt` move; content edited
 * meanwhile stays. One load and one save per document; Trash, hidden and newer-build
 * documents are left alone (`writableDocument`).
 */
export async function swapTags(
  store: Pick<WorksheetStore, 'list' | 'load' | 'save'>,
  changes: readonly TagChange[],
  direction: 'undo' | 'redo',
  skip: (docId: string) => boolean = () => false,
  now = new Date().toISOString(),
): Promise<WriteReport> {
  const report: WriteReport = { saved: [], failed: [] };
  const byDoc = new Map<string, TagChange[]>();
  for (const change of changes) byDoc.set(change.docId, [...(byDoc.get(change.docId) ?? []), change]);
  if (byDoc.size === 0) return report;
  let live: ReadonlySet<string>;
  try {
    live = await liveIds(store);
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : 'it could not be saved';
    return { saved: [], failed: [...byDoc.keys()].filter((docId) => !skip(docId)).map((docId) => ({ docId, reason })) };
  }
  for (const [docId, list] of byDoc) {
    if (skip(docId)) continue;
    try {
      const worksheet = await writableDocument(store, docId, live);
      if (!('id' in worksheet)) {
        report.failed.push({ docId, reason: worksheet.reason });
        continue;
      }
      let stale = false;
      const written = await saveRevised(store, worksheet, live, (doc) => {
        let changed = false;
        stale = false;
        const questions = doc.questions.map((question) => {
          const change = list.find((entry) => entry.questionId === question.id);
          if (!change) return question;
          const [from, to] = direction === 'undo' ? [change.after, change.before] : [change.before, change.after];
          if (!sameTagsAndStamp(question, from)) {
            stale = true;
            return question;
          }
          changed = true;
          return withTagsOf(question, to);
        });
        return changed ? { ...doc, questions, updatedAt: now } : doc;
      });
      if (written && 'reason' in written) report.failed.push(written);
      else if (written) report.saved.push(docId);
      else if (stale) report.failed.push({ docId, reason: SWAP_STALE });
    } catch (cause) {
      report.failed.push({ docId, reason: cause instanceof Error ? cause.message : 'it could not be saved' });
    }
  }
  return report;
}

/**
 * `worksheet` with every question whose copy in `saved` (the same document as another tab
 * or window saved it) carries a later `tagsAt` taking those tags and that stamp. Only
 * tags move: the open editor keeps its own content and its unsaved edits, and its next
 * autosave carries the newer tags instead of saving the older ones over them (S4). The
 * same object when nothing is newer.
 */
export function adoptNewerTags(worksheet: Worksheet, saved: Worksheet): Worksheet {
  if (saved.id !== worksheet.id) return worksheet;
  const byId = new Map(saved.questions.map((question) => [question.id, question]));
  let changed = false;
  const questions = worksheet.questions.map((question) => {
    const there = byId.get(question.id);
    const theirs = tagTime(there?.tagsAt);
    if (!there || theirs === undefined) return question;
    const ours = tagTime(question.tagsAt);
    if (ours !== undefined && ours >= theirs) return question;
    changed = true;
    return withTagsOf(question, there);
  });
  return changed ? { ...worksheet, questions } : worksheet;
}

/** Why `swapTags` left a copy: its topics changed after the step being undone or redone. */
export const SWAP_STALE = 'its topics changed since';
