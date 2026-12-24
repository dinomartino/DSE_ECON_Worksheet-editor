/**
 * The file list must keep showing documents saved by the published build.
 *
 * A worksheet has two halves in storage: the document itself under
 * `econ-worksheet:<id>`, and an entry in the `econ-worksheet-index` array that the start
 * screen reads. They fail independently, and the index is the more dangerous one — a
 * document whose summary is missing or unreadable is **intact but unreachable**, because
 * the start screen is the only way in (§ the start screen). The teacher sees an empty
 * file list and concludes the work is gone.
 *
 * The storage keys are written as literals here on purpose. They are not exported, and
 * they are not an implementation detail to be kept in sync with the module — they are
 * the published contract with every browser that already has data under them. If a
 * change to the module makes these literals wrong, that change orphans real documents,
 * and this test is where it must fail.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import bankIndexCorpus from '@/test/corpus/bank-v0.6.0-index.json';
import { LocalStorageWorksheetStore } from '.';
import { usableSummaries } from './summaries';
import { cardMarks, DEFAULT_QUERY, visibleSummaries } from '@/components/start/dashboard';
import { worksheetMarks } from '@/model/marks';

const INDEX_KEY = 'econ-worksheet-index';
const PREFIX = 'econ-worksheet:';

function fakeStorage(): Storage {
  const map = new Map<string, string>();
  const storage = {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, String(v)),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  };
  return new Proxy(storage as unknown as Storage, {
    ownKeys: () => [...map.keys()],
    getOwnPropertyDescriptor: (_t, p) =>
      map.has(String(p))
        ? { configurable: true, enumerable: true, value: map.get(String(p)) }
        : undefined,
    get: (target, p) => (p in target ? (target as never)[p] : (map.get(String(p)) as never)),
  });
}

let storage: Storage;

beforeEach(() => {
  storage = fakeStorage();
  vi.stubGlobal('window', { localStorage: storage });
});

const store = () => new LocalStorageWorksheetStore();

/**
 * An index entry exactly as an early published build wrote it: id, title, updatedAt and
 * nothing else. `questionCount` and `hasCover` came later and are optional for this
 * reason — a list that hid these rows would look like the documents had been lost.
 */
const LEGACY_ENTRY = {
  id: 'legacy-doc',
  title: 'S4 Economics Worksheet',
  updatedAt: '2026-01-15T09:00:00.000Z',
};

/** A minimal schema-v1 document, as saved beside that entry. */
const LEGACY_DOC = {
  schemaVersion: 1,
  id: 'legacy-doc',
  title: { en: [{ text: 'S4 Economics Worksheet' }], zh: [] },
};

describe('an index written by the published build still lists every document', () => {
  it('shows a legacy entry that predates questionCount and hasCover', async () => {
    storage.setItem(INDEX_KEY, JSON.stringify([LEGACY_ENTRY]));

    const listed = await store().list();

    expect(listed).toHaveLength(1);
    expect(listed[0].id).toBe('legacy-doc');
    expect(listed[0].title).toBe('S4 Economics Worksheet');
    // Absent, not defaulted to a wrong number: the count is unknown, and inventing 0
    // would tell the teacher an authored worksheet is empty.
    expect(listed[0].questionCount).toBeUndefined();
    expect(listed[0].hasCover).toBeUndefined();
  });

  it('opens the document a legacy entry names', async () => {
    storage.setItem(INDEX_KEY, JSON.stringify([LEGACY_ENTRY]));
    storage.setItem(PREFIX + 'legacy-doc', JSON.stringify(LEGACY_DOC));

    // Listing is only half the promise — the row has to actually open.
    const loaded = await store().load('legacy-doc');
    expect(loaded).toBeDefined();
    expect(loaded?.id).toBe('legacy-doc');
  });

  it('keeps a legacy entry listed after another document is saved', async () => {
    storage.setItem(INDEX_KEY, JSON.stringify([LEGACY_ENTRY]));
    storage.setItem(PREFIX + 'legacy-doc', JSON.stringify(LEGACY_DOC));

    const fresh = await store().load('legacy-doc');
    expect(fresh).toBeDefined();
    await store().save({ ...fresh!, id: 'new-doc', updatedAt: '2026-02-01T00:00:00.000Z' });

    // Writing the index must merge, never replace: a save that rewrote the array from
    // what this build knows about would silently evict every older document.
    const ids = (await store().list()).map((entry) => entry.id);
    expect(ids).toContain('legacy-doc');
    expect(ids).toContain('new-doc');
  });

  it('preserves unknown fields a newer build wrote into an entry', async () => {
    // The mirror of `__unknown` for documents: an older build must not evict data it
    // does not understand when it rewrites the index.
    storage.setItem(
      INDEX_KEY,
      JSON.stringify([{ ...LEGACY_ENTRY, starred: true, folderId: 'term-1' }]),
    );
    storage.setItem(PREFIX + 'legacy-doc', JSON.stringify(LEGACY_DOC));

    const listed = await store().list();
    const entry = listed[0] as unknown as Record<string, unknown>;

    expect(entry.starred).toBe(true);
    expect(entry.folderId).toBe('term-1');
  });
});

describe('a damaged index does not read as "all your work is gone"', () => {
  it('still opens a document whose index entry is missing entirely', async () => {
    // The index and the document fail independently. A document with no summary is
    // unreachable from the list, but `load` must still find it — that is what makes
    // recovery possible at all.
    storage.setItem(INDEX_KEY, JSON.stringify([]));
    storage.setItem(PREFIX + 'orphan-doc', JSON.stringify({ ...LEGACY_DOC, id: 'orphan-doc' }));

    const loaded = await store().load('orphan-doc');
    expect(loaded?.id).toBe('orphan-doc');
  });

  it('does not lose every row to one malformed entry', async () => {
    // `list()` casts the parsed array without validating each entry, and sorts on
    // `updatedAt`. A single entry missing that field throws inside the sort, and the
    // catch returns [] — one bad row hiding every good one.
    storage.setItem(
      INDEX_KEY,
      JSON.stringify([LEGACY_ENTRY, { id: 'broken' }, { ...LEGACY_ENTRY, id: 'second' }]),
    );

    const listed = await store().list();
    const ids = listed.map((entry) => entry.id);

    expect(ids).toContain('legacy-doc');
    expect(ids).toContain('second');
  });

  it.each([5, null, true, { at: 1 }, undefined])('does not lose every row to one whose date is %j', async (updatedAt) => {
    // Comparing a date that is not text threw inside the sort, so the list read as empty and
    // the next save wrote an index holding that one paper.
    storage.setItem(
      INDEX_KEY,
      JSON.stringify([LEGACY_ENTRY, { ...LEGACY_ENTRY, id: 'odd', updatedAt }, { ...LEGACY_ENTRY, id: 'second' }]),
    );
    storage.setItem(PREFIX + 'legacy-doc', JSON.stringify(LEGACY_DOC));

    const listed = await store().list();
    expect(listed.map((entry) => entry.id)).toEqual(['legacy-doc', 'second', 'odd']);
    // Every screen that lists papers sorts them again by date, so none is given a row without one.
    expect(listed.every((entry) => typeof entry.updatedAt === 'string')).toBe(true);

    const fresh = await store().load('legacy-doc');
    await store().save({ ...fresh!, id: 'new-doc', updatedAt: '2026-02-01T00:00:00.000Z' });
    expect((await store().list()).map((entry) => entry.id)).toEqual(['new-doc', 'legacy-doc', 'second', 'odd']);
  });
});

/**
 * Folders are a third key beside the two halves, and it must never be able to hide
 * either: a legacy index lists in full whatever the folders key holds — nothing, good
 * data, junk, or assignments naming folders that are gone.
 */
describe('folders never cost a legacy document its place in the list', () => {
  const FOLDERS_KEY = 'econ-worksheet-folders';
  const SECOND = { id: 'second', title: 'Mock Paper 1', updatedAt: '2026-01-10T00:00:00.000Z' };

  const everyone = async () => {
    const listed = await store().list();
    const folders = await store().readFolders();
    return {
      all: visibleSummaries(listed, DEFAULT_QUERY, { folderId: undefined, folders }).map((e) => e.id),
      folders,
    };
  };

  beforeEach(() => {
    storage.setItem(INDEX_KEY, JSON.stringify([LEGACY_ENTRY, SECOND]));
  });

  it('with no folders key at all — every published build until now', async () => {
    const { all, folders } = await everyone();
    expect(all).toEqual(['legacy-doc', 'second']);
    expect(folders).toEqual({ folders: [], assignments: {} });
  });

  it('with a folders key filing one of them', async () => {
    storage.setItem(
      FOLDERS_KEY,
      JSON.stringify({
        format: 1,
        folders: [{ id: 'f1', name: 'Mocks' }],
        assignments: { second: 'f1' },
      }),
    );
    const { all, folders } = await everyone();
    expect(all).toEqual(['legacy-doc', 'second']);
    const inFolder = visibleSummaries(await store().list(), DEFAULT_QUERY, {
      folderId: 'f1',
      folders,
    });
    expect(inFolder.map((e) => e.id)).toEqual(['second']);
  });

  it('with a folders key that is junk, or names folders that are gone', async () => {
    for (const raw of ['{', '[]', 'null', JSON.stringify({ folders: 'x', assignments: 'y' })]) {
      storage.setItem(FOLDERS_KEY, raw);
      expect((await everyone()).all).toEqual(['legacy-doc', 'second']);
    }
    storage.setItem(
      FOLDERS_KEY,
      JSON.stringify({ folders: [], assignments: { 'legacy-doc': 'deleted', second: 'deleted' } }),
    );
    expect((await everyone()).all).toEqual(['legacy-doc', 'second']);
  });

  it('filing never writes to the index or the documents', async () => {
    storage.setItem(PREFIX + 'legacy-doc', JSON.stringify(LEGACY_DOC));
    const index = storage.getItem(INDEX_KEY);
    const docBefore = storage.getItem(PREFIX + 'legacy-doc');
    await store().writeFolders({
      folders: [{ id: 'f1', name: 'Mocks' }],
      assignments: { 'legacy-doc': 'f1' },
    });
    expect(storage.getItem(INDEX_KEY)).toBe(index);
    expect(storage.getItem(PREFIX + 'legacy-doc')).toBe(docBefore);
    expect(FOLDERS_KEY.startsWith(PREFIX)).toBe(false);
  });
});

describe('the optional `kind` on an index row', () => {
  it('lists rows without it, and writes it only for banks', async () => {
    storage.setItem(INDEX_KEY, JSON.stringify([LEGACY_ENTRY]));
    storage.setItem(PREFIX + 'legacy-doc', JSON.stringify(LEGACY_DOC));
    const paper = (await store().load('legacy-doc'))!;
    await store().save({ ...paper, id: 'paper-2' });
    await store().save({ ...paper, id: 'bank-1', kind: 'bank' });

    const rows = await store().list();
    expect(rows.map((r) => r.id).sort()).toEqual(['bank-1', 'legacy-doc', 'paper-2']);
    expect(rows.find((r) => r.id === 'legacy-doc')?.kind).toBeUndefined();
    expect(rows.find((r) => r.id === 'paper-2')).not.toHaveProperty('kind');
    expect(rows.find((r) => r.id === 'bank-1')?.kind).toBe('bank');
  });

  it('passes a later build’s kind through untouched', async () => {
    storage.setItem(PREFIX + 'legacy-doc', JSON.stringify(LEGACY_DOC));
    const paper = (await store().load('legacy-doc'))!;
    await store().save({ ...paper, id: 'notes-1', kind: 'notes' } as unknown as typeof paper);
    expect((await store().list()).find((r) => r.id === 'notes-1')?.kind).toBe('notes');
  });
});

/**
 * v0.5.0's `summarize` writes no `kind`, so a bank it saved (or its desktop build
 * re-indexed) has a row that reads as a paper. This build reads that row's kind from the
 * document once and writes it back.
 */
describe('a bank whose index row v0.5.0 wrote', () => {
  // Exactly the row v0.5.0 writes: no `kind`, no `indexRev`.
  const V050_BANK_ROW = {
    id: 'bank-1',
    title: 'Question bank',
    updatedAt: '2026-09-20T00:00:00.000Z',
    questionCount: 0,
    hasCover: false,
  };
  const BANK_DOC = { ...LEGACY_DOC, id: 'bank-1', kind: 'bank', title: { en: [{ text: 'Question bank' }], zh: [] } };

  beforeEach(() => {
    storage.setItem(
      INDEX_KEY,
      JSON.stringify([V050_BANK_ROW, { id: 'broken' }, LEGACY_ENTRY, { ...LEGACY_ENTRY, id: 'gone' }]),
    );
    storage.setItem(PREFIX + 'bank-1', JSON.stringify(BANK_DOC));
    storage.setItem(PREFIX + 'legacy-doc', JSON.stringify(LEGACY_DOC));
  });

  it('lists as a bank, not a paper, beside a v1 row and a damaged one', async () => {
    const listed = await store().list();
    expect(listed.map((row) => row.id).sort()).toEqual(['bank-1', 'gone', 'legacy-doc']);
    expect(listed.find((row) => row.id === 'bank-1')?.kind).toBe('bank');
    expect(visibleSummaries(listed, { ...DEFAULT_QUERY, kind: 'worksheet' }).map((row) => row.id)).not.toContain(
      'bank-1',
    );
    // The v1 paper keeps everything it had (no count invented) and stays a paper.
    const paper = listed.find((row) => row.id === 'legacy-doc')!;
    expect(paper).not.toHaveProperty('kind');
    expect(paper.questionCount).toBeUndefined();
    expect(paper.title).toBe(LEGACY_ENTRY.title);
  });

  it('writes the repair back once, and leaves the damaged row and a missing document’s row alone', async () => {
    await store().list();
    const raw = JSON.parse(storage.getItem(INDEX_KEY)!) as Record<string, unknown>[];
    expect(raw).toHaveLength(4);
    expect(raw[0]).toEqual({ ...V050_BANK_ROW, kind: 'bank', indexRev: 3 });
    expect(raw[1]).toEqual({ id: 'broken' });
    expect(raw[2]).toEqual({ ...LEGACY_ENTRY, indexRev: 3 });
    // Its document is not there to ask: the row stays as it was, still listed.
    expect(raw[3]).toEqual({ ...LEGACY_ENTRY, id: 'gone' });

    // Not read from the document again: the row now says so itself.
    storage.setItem(PREFIX + 'bank-1', '{ not json');
    expect((await store().list()).find((row) => row.id === 'bank-1')?.kind).toBe('bank');
  });

  it('keeps the row of a document that will not load, unrepaired', async () => {
    storage.setItem(PREFIX + 'bank-1', '{ not json');
    const listed = await store().list();
    expect(listed.map((row) => row.id).sort()).toEqual(['bank-1', 'gone', 'legacy-doc']);
    expect(listed.find((row) => row.id === 'bank-1')).not.toHaveProperty('kind');
  });

  it('a row written by this build is trusted, and a later build’s kind comes through', async () => {
    storage.setItem(INDEX_KEY, JSON.stringify([{ ...LEGACY_ENTRY, indexRev: 3 }, { ...V050_BANK_ROW, id: 'notes-1' }]));
    storage.setItem(PREFIX + 'legacy-doc', JSON.stringify({ ...LEGACY_DOC, kind: 'bank' }));
    storage.setItem(PREFIX + 'notes-1', JSON.stringify({ ...LEGACY_DOC, id: 'notes-1', kind: 'notes' }));
    const listed = await store().list();
    expect(listed.find((row) => row.id === 'legacy-doc')).not.toHaveProperty('kind');
    expect(listed.find((row) => row.id === 'notes-1')?.kind).toBe('notes');
  });

  it('a save here writes the revised row', async () => {
    const bank = (await store().load('bank-1'))!;
    await store().save({ ...bank, updatedAt: '2026-10-01T00:00:00.000Z' });
    const raw = JSON.parse(storage.getItem(INDEX_KEY)!) as Record<string, unknown>[];
    expect(raw[0]).toMatchObject({ id: 'bank-1', kind: 'bank', indexRev: 3 });
  });
});

describe('a document written at schema 2 (answer layer or key layout)', () => {
  const V2_ENTRY = { id: 'v2-doc', title: 'Mock with answers', updatedAt: '2026-10-03T00:00:00.000Z', questionCount: 1 };
  const V2_DOC = { ...LEGACY_DOC, schemaVersion: 2, id: 'v2-doc', answerKeyLayout: { preset: 'suggested' } };

  it('lists beside a v1 row and a damaged one, opens editable, and saves back at 2', async () => {
    storage.setItem(INDEX_KEY, JSON.stringify([LEGACY_ENTRY, { id: 'broken' }, V2_ENTRY]));
    storage.setItem(PREFIX + 'legacy-doc', JSON.stringify(LEGACY_DOC));
    storage.setItem(PREFIX + 'v2-doc', JSON.stringify(V2_DOC));

    expect((await store().list()).map((entry) => entry.id).sort()).toEqual(['legacy-doc', 'v2-doc']);
    const loaded = (await store().load('v2-doc'))!;
    expect(loaded.answerKeyLayout).toEqual({ preset: 'suggested' });
    // Not newer than this build: the save is allowed, and the mark is kept.
    await store().save(loaded);
    expect(JSON.parse(storage.getItem(PREFIX + 'v2-doc')!).schemaVersion).toBe(2);

    // A v1 document saved here stays at 1.
    await store().save((await store().load('legacy-doc'))!);
    expect(JSON.parse(storage.getItem(PREFIX + 'legacy-doc')!).schemaVersion).toBe(1);
  });
});

/**
 * The frozen v0.6.0 corpus: the index rows (`kind`, `indexRev` 2) and both documents as
 * the release stored them (`scripts/emit-bank-v0.6.0-corpus.test.ts`). Never regenerated.
 */
describe('the index v0.6.0 wrote, beside its paper and bank', () => {
  const ROWS = bankIndexCorpus['econ-worksheet-index'];
  const RAW_INDEX = JSON.stringify(ROWS);

  beforeEach(() => {
    storage.setItem(INDEX_KEY, RAW_INDEX);
    for (const name of ['paper', 'bank']) {
      const raw = readFileSync(`src/test/corpus/bank-v0.6.0-${name}.json`, 'utf8');
      storage.setItem(PREFIX + `bank-v060-${name}`, raw.trimEnd());
    }
  });

  it('lists every row with every field it was written with, revised once for sets', async () => {
    expect(ROWS).toHaveLength(2);
    expect(usableSummaries(ROWS)).toHaveLength(2);
    const listed = await store().list();
    // indexRev 2 says the rows record kind, not sets (k-0299): each is read from its document
    // once and revised to 3. Neither is an exam paper or in a set, so nothing else is added.
    expect(listed).toEqual(ROWS.map((row) => ({ ...row, indexRev: 3 })));
    expect(listed.find((row) => row.id === 'bank-v060-bank')?.kind).toBe('bank');
    expect(listed.find((row) => row.id === 'bank-v060-paper')).not.toHaveProperty('kind');
    const revised = storage.getItem(INDEX_KEY);
    expect(JSON.parse(revised!)).toEqual(ROWS.map((row) => ({ ...row, indexRev: 3 })));
    // Revised once: the next list rewrites nothing.
    await store().list();
    expect(storage.getItem(INDEX_KEY)).toBe(revised);
    expect(visibleSummaries(listed, { ...DEFAULT_QUERY, kind: 'worksheet' }).map((row) => row.id)).toEqual([
      'bank-v060-paper',
    ]);
  });

  it('opens the document each row names, holding the questions it counts', async () => {
    for (const row of ROWS) {
      const loaded = await store().load(row.id);
      expect(loaded?.id).toBe(row.id);
      expect(loaded?.questions).toHaveLength(row.questionCount);
    }
  });

  it('a save here keeps both rows and every field of the saved one', async () => {
    const paper = (await store().load('bank-v060-paper'))!;
    await store().save(paper);
    const raw = JSON.parse(storage.getItem(INDEX_KEY)!) as Record<string, unknown>[];
    expect(raw.map((row) => row.id)).toEqual(['bank-v060-paper', 'bank-v060-bank']);
    // The saved row is this build's: every field it had, at revision 3.
    expect(raw[0]).toMatchObject({ ...ROWS.find((row) => row.id === 'bank-v060-paper')!, indexRev: 3 });
    // The other row is as written, revised to 3 by the list the save makes (nothing added).
    expect(raw[1]).toEqual({ ...ROWS.find((row) => row.id === 'bank-v060-bank'), indexRev: 3 });
  });
});

/**
 * F4: rows now record `totalMarks`, derived at save. Every row written before has none;
 * it is read as "not known" (no figure on the card) and is never backfilled on read, so
 * listing still rewrites nothing. The next save of that document records it.
 */
describe('an index row written before totalMarks', () => {
  const ROWS = bankIndexCorpus['econ-worksheet-index'];

  beforeEach(() => {
    storage.setItem(INDEX_KEY, JSON.stringify(ROWS));
    for (const name of ['paper', 'bank']) {
      const raw = readFileSync(`src/test/corpus/bank-v0.6.0-${name}.json`, 'utf8');
      storage.setItem(PREFIX + `bank-v060-${name}`, raw.trimEnd());
    }
  });

  it('lists with no marks shown, and gets them on its next save', async () => {
    const listed = await store().list();
    expect(listed.map(cardMarks)).toEqual([undefined, undefined]);

    const paper = (await store().load('bank-v060-paper'))!;
    await store().save(paper);
    const saved = (await store().list()).find((row) => row.id === 'bank-v060-paper')!;
    expect(saved.totalMarks).toBe(worksheetMarks(paper));
    expect(cardMarks(saved)).toBe(worksheetMarks(paper) || undefined);
    // The bank beside it is untouched, and a bank never shows a paper total.
    expect((await store().list()).find((row) => row.id === 'bank-v060-bank')).not.toHaveProperty('totalMarks');
  });

  it('a row with an unreadable totalMarks is still listed, with no figure', async () => {
    storage.setItem(
      INDEX_KEY,
      JSON.stringify([{ ...LEGACY_ENTRY, totalMarks: 'lots' }, { ...LEGACY_ENTRY, id: 'other', totalMarks: -3 }]),
    );
    const listed = await store().list();
    expect(listed.map((row) => row.id).sort()).toEqual(['legacy-doc', 'other']);
    expect(listed.map(cardMarks)).toEqual([undefined, undefined]);
  });
});
