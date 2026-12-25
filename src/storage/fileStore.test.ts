/**
 * The desktop store must behave exactly like the localStorage one — a rule that
 * survived the move to files, or a teacher's list changes shape when they open the
 * desktop build. Plus the one thing files can do that `localStorage` cannot: rebuild a
 * lost index by reading the documents themselves.
 *
 * The filesystem is faked in memory, keyed by path, so nothing here touches a disk and
 * `@tauri-apps/plugin-fs` is never really loaded.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorksheet } from '@/model/factories';
import { CURRENT_SCHEMA_VERSION } from '@/model/migrations';
import { NewerDocumentError, parseWorksheet, stringifyWorksheet } from './document';
import { sha256 } from '@/sync/hash';
import { createFolder, EMPTY_FOLDERS, folderOf, moveToFolder, updateFolders } from './folders';

const files = new Map<string, string>();
const dirs = new Set<string>();
/** Paths whose every call fails, as an IPC or disk error would. */
const failing = new Set<string>();
/** Files that are there but will not read: an I/O error, a file another program holds. */
const failingReads = new Set<string>();
/** Paths whose writes (`writeTextFile`, `rename` to or from them) fail: a full disk, a held file. */
const failingWrites = new Set<string>();
/** Targets a `rename` onto is refused (Windows, a file held open); writes to them still work. */
const refusedRenames = new Set<string>();
/** Every write and rename, in order (k-0831: a paper's file is written whole or not at all). */
const writeLog: string[] = [];

vi.mock('@tauri-apps/plugin-fs', () => ({
  BaseDirectory: { AppData: 13 },
  exists: async (path: string) => {
    if (failing.has(path)) throw new Error(`EIO ${path}`);
    return (
    files.has(path) ||
    dirs.has(path) ||
    [...files.keys()].some((key) => key.startsWith(`${path}/`))
    );
  },
  mkdir: async (path: string) => {
    dirs.add(path);
  },
  readTextFile: async (path: string) => {
    if (failingReads.has(path)) throw new Error(`EIO ${path}`);
    const value = files.get(path);
    if (value === undefined) throw new Error(`ENOENT ${path}`);
    return value;
  },
  writeTextFile: async (path: string, contents: string) => {
    if (failingWrites.has(path)) throw new Error(`ENOSPC ${path}`);
    writeLog.push(`write ${path}`);
    files.set(path, contents);
  },
  writeFile: async (path: string, bytes: Uint8Array) => {
    files.set(path, new TextDecoder().decode(bytes));
  },
  remove: async (path: string) => {
    if (!files.delete(path)) throw new Error(`ENOENT ${path}`);
  },
  rename: async (from: string, to: string) => {
    if (failingWrites.has(from) || failingWrites.has(to) || refusedRenames.has(to)) throw new Error(`EBUSY ${to}`);
    writeLog.push(`rename ${from} ${to}`);
    const value = files.get(from);
    if (value === undefined) throw new Error(`ENOENT ${from}`);
    files.set(to, value);
    files.delete(from);
  },
  // Subdirectories are listed too, as the real plugin does — `trash/` must be skipped.
  readDir: async (path: string) => {
    const names = new Map<string, boolean>();
    for (const key of [...files.keys(), ...dirs]) {
      if (!key.startsWith(`${path}/`)) continue;
      const rest = key.slice(path.length + 1);
      const [head] = rest.split('/');
      names.set(head, rest.includes('/') || dirs.has(`${path}/${head}`));
    }
    return [...names].map(([name, isDirectory]) => ({ name, isFile: !isDirectory, isDirectory }));
  },
}));

const { FileWorksheetStore } = await import('./fileStore');

const DIR = 'worksheets';
const INDEX = `${DIR}/index.json`;
const doc = (id: string) => `${DIR}/${id}.worksheet.json`;

const TRASH_INDEX = `${DIR}/trash/index.json`;
const trashed = (id: string) => `${DIR}/trash/${id}.worksheet.json`;
const DAY = 86_400_000;

function worksheet(id: string, updatedAt: string) {
  return { ...createWorksheet(), id, name: `Doc ${id}`, updatedAt };
}

beforeEach(() => {
  files.clear();
  dirs.clear();
  failing.clear();
  failingReads.clear();
  failingWrites.clear();
  refusedRenames.clear();
  writeLog.length = 0;
});

describe('FileWorksheetStore', () => {
  it('saves a document as a file and indexes it', async () => {
    const store = new FileWorksheetStore();
    await store.save(worksheet('a', '2024-01-01T00:00:00.000Z'));

    expect(files.has(doc('a'))).toBe(true);
    const index = JSON.parse(files.get(INDEX)!);
    expect(index).toHaveLength(1);
    expect(index[0].id).toBe('a');
  });

  it('lists newest first and round-trips a load', async () => {
    const store = new FileWorksheetStore();
    await store.save(worksheet('old', '2024-01-01T00:00:00.000Z'));
    await store.save(worksheet('new', '2025-01-01T00:00:00.000Z'));

    expect((await store.list()).map((entry) => entry.id)).toEqual(['new', 'old']);
    expect((await store.load('old'))?.id).toBe('old');
    expect(await store.load('missing')).toBeUndefined();
  });

  it('puts the freshly saved summary first', async () => {
    const store = new FileWorksheetStore();
    await store.save(worksheet('a', '2024-01-01T00:00:00.000Z'));
    await store.save(worksheet('b', '2025-01-01T00:00:00.000Z'));
    await store.save(worksheet('a', '2024-01-01T00:00:00.000Z'));

    const index = JSON.parse(files.get(INDEX)!);
    expect(index.map((entry: { id: string }) => entry.id)).toEqual(['a', 'b']);
  });

  it('renames the document, never its printed title', async () => {
    const store = new FileWorksheetStore();
    const original = worksheet('a', '2024-01-01T00:00:00.000Z');
    await store.save(original);
    await store.rename('a', 'Term 2 paper');

    const saved = await store.load('a');
    expect(saved?.name).toBe('Term 2 paper');
    expect(saved?.title).toEqual(original.title);
  });

  it('removes the file and its index row', async () => {
    const store = new FileWorksheetStore();
    await store.save(worksheet('a', '2024-01-01T00:00:00.000Z'));
    await store.save(worksheet('b', '2025-01-01T00:00:00.000Z'));
    await store.remove('a');

    expect(files.has(doc('a'))).toBe(false);
    expect((await store.list()).map((entry) => entry.id)).toEqual(['b']);
  });

  it('clears only the worksheets directory', async () => {
    files.set('window-state.json', '{}');
    const store = new FileWorksheetStore();
    await store.save(worksheet('a', '2024-01-01T00:00:00.000Z'));
    await store.clear();

    expect(await store.list()).toEqual([]);
    expect(files.has('window-state.json')).toBe(true);
  });

  it('a save still writing when clear() starts cannot land after it', async () => {
    const store = new FileWorksheetStore();
    await store.save(worksheet('a', '2024-01-01T00:00:00.000Z'));
    const autosave = store.save(worksheet('b', '2024-01-02T00:00:00.000Z'));
    await store.clear();
    await autosave;

    expect([...files.keys()].filter((path) => path.startsWith(`${DIR}/`))).toEqual([]);
    expect(await store.list()).toEqual([]);
  });

  it('keeps the good rows when one index entry is malformed', async () => {
    files.set(
      INDEX,
      JSON.stringify([
        { id: 'a', title: 'Fine', updatedAt: '2024-01-01T00:00:00.000Z' },
        { title: 'No id' },
        { id: 'c', title: 'Undated' },
      ]),
    );
    const store = new FileWorksheetStore();
    // The undated row sorts last but is still shown.
    expect((await store.list()).map((entry) => entry.id)).toEqual(['a', 'c']);
  });

  it('lists a paper whose file is here but whose index row is not, once per start', async () => {
    await new FileWorksheetStore().save(worksheet('a', '2024-01-01T00:00:00.000Z'));
    await new FileWorksheetStore().save(worksheet('b', '2024-02-01T00:00:00.000Z'));
    files.set(INDEX, JSON.stringify(JSON.parse(files.get(INDEX)!).filter((row: { id: string }) => row.id !== 'a')));
    files.set(`${DIR}/broken.worksheet.json`, '{"id": "bro');
    expect((await new FileWorksheetStore().list()).map((row) => row.id).sort()).toEqual(['a', 'b']);
    expect(JSON.parse(files.get(INDEX)!)).toHaveLength(2);
    expect(files.has(`${DIR}/broken.worksheet.json`)).toBe(true);
  });

  it('rebuilds a missing index by scanning the directory', async () => {
    files.set(doc('a'), stringifyWorksheet(worksheet('a', '2024-01-01T00:00:00.000Z')));
    files.set(doc('b'), stringifyWorksheet(worksheet('b', '2025-01-01T00:00:00.000Z')));

    const store = new FileWorksheetStore();
    expect((await store.list()).map((entry) => entry.id)).toEqual(['b', 'a']);
    // And it is written back, so the next visit is a plain read.
    expect(JSON.parse(files.get(INDEX)!)).toHaveLength(2);
  });

  it('skips an unreadable document while rebuilding', async () => {
    files.set(doc('a'), stringifyWorksheet(worksheet('a', '2024-01-01T00:00:00.000Z')));
    files.set(doc('broken'), 'not json');

    const store = new FileWorksheetStore();
    expect((await store.list()).map((entry) => entry.id)).toEqual(['a']);
  });

  it.each(['first', 'zlast'])('lists and saves with a paper whose date is not text, wherever its file sorts (%s)', async (odd) => {
    // One such file made every rebuild throw, so nothing was listed and no save was recorded.
    files.set(doc(odd), JSON.stringify({ ...worksheet(odd, '2024-01-01T00:00:00.000Z'), updatedAt: 5 }));
    files.set(doc('m'), stringifyWorksheet(worksheet('m', '2024-01-01T00:00:00.000Z')));
    files.set(doc('n'), stringifyWorksheet(worksheet('n', '2025-01-01T00:00:00.000Z')));
    // The index a build before this one left behind.
    files.set(INDEX, JSON.stringify([{ id: odd, title: 'Odd', updatedAt: 5, indexRev: 3 }, { id: 'm', title: 'M', updatedAt: '2024-01-01T00:00:00.000Z', indexRev: 3 }]));

    const store = new FileWorksheetStore();
    // 'n' has a file and no row: found again too (`withUnlisted`).
    expect((await store.list()).map((entry) => entry.id)).toEqual(['n', 'm', odd]);
    await store.save(worksheet('n', '2025-02-01T00:00:00.000Z'));
    expect((await store.list()).map((entry) => entry.id)).toEqual(['n', 'm', odd]);

    files.delete(INDEX);
    expect((await new FileWorksheetStore().list()).map((entry) => entry.id)).toEqual(['n', 'm', odd]);
  });

  it('rebuilds when the index file is corrupt', async () => {
    files.set(INDEX, '{ broken');
    files.set(doc('a'), stringifyWorksheet(worksheet('a', '2024-01-01T00:00:00.000Z')));

    const store = new FileWorksheetStore();
    expect((await store.list()).map((entry) => entry.id)).toEqual(['a']);
  });

  it('a bank whose row v0.5.0 wrote or rebuilt (no kind) lists as a bank, repaired once', async () => {
    const bank = { ...worksheet('bank', '2026-09-20T00:00:00.000Z'), kind: 'bank' as const };
    files.set(doc('bank'), stringifyWorksheet(bank));
    files.set(doc('a'), stringifyWorksheet(worksheet('a', '2024-01-01T00:00:00.000Z')));
    // As v0.5.0's summarize writes them, beside a damaged row and one whose file is gone.
    const v050 = (id: string, updatedAt: string) => ({
      id,
      title: `Doc ${id}`,
      updatedAt,
      questionCount: 0,
      hasCover: false,
    });
    files.set(
      INDEX,
      JSON.stringify([
        v050('bank', bank.updatedAt),
        { title: 'No id' },
        v050('a', '2024-01-01T00:00:00.000Z'),
        v050('gone', '2023-01-01T00:00:00.000Z'),
      ]),
    );

    const store = new FileWorksheetStore();
    const listed = await store.list();
    expect(listed.map((entry) => entry.id)).toEqual(['bank', 'a', 'gone']);
    expect(listed[0].kind).toBe('bank');
    expect(listed[1]).not.toHaveProperty('kind');

    const raw = JSON.parse(files.get(INDEX)!);
    expect(raw).toEqual([
      { ...v050('bank', bank.updatedAt), kind: 'bank', indexRev: 3 },
      { title: 'No id' },
      { ...v050('a', '2024-01-01T00:00:00.000Z'), indexRev: 3 },
      v050('gone', '2023-01-01T00:00:00.000Z'),
    ]);
    // Once: the row now says so itself, so the document is not asked again.
    files.set(doc('bank'), 'not json');
    expect((await store.list())[0].kind).toBe('bank');
  });
});

describe('FileWorksheetStore: a paper that is there but will not read', () => {
  const text = () => stringifyWorksheet(worksheet('a', '2026-09-01T00:00:00.000Z'));
  async function listed(contents: string) {
    const store = new FileWorksheetStore();
    await store.save(worksheet('a', '2026-09-01T00:00:00.000Z'));
    files.set(doc('a'), contents);
    return store;
  }

  it('is never answered as missing: load rejects, and only a file that is gone is undefined', async () => {
    const store = await listed(text());
    failingReads.add(doc('a'));
    await expect(store.load('a')).rejects.toThrow('EIO');
    // It read badly once: the next read is the paper again.
    failingReads.clear();
    expect((await store.load('a'))?.name).toBe('Doc a');
    files.set(doc('a'), text().slice(0, 40));
    await expect(store.load('a')).rejects.toThrow();
    files.delete(doc('a'));
    expect(await store.load('a')).toBeUndefined();
  });

  it('in Trash, the same: loadTrashed rejects, so sync never reads it as deleted for good', async () => {
    const store = await listed(text());
    await store.trash('a');
    failingReads.add(trashed('a'));
    await expect(store.loadTrashed('a')).rejects.toThrow('EIO');
    failingReads.clear();
    files.delete(trashed('a'));
    expect(await store.loadTrashed('a')).toBeUndefined();
  });

  it('keeps its row and its file through a list and a refused rename', async () => {
    const store = await listed('{ cut off');
    await expect(store.rename('a', 'New name')).rejects.toThrow();
    expect((await store.list()).map((entry) => entry.id)).toEqual(['a']);
    expect(files.get(doc('a'))).toBe('{ cut off');
  });

  it('can still be moved to Trash as it is, listed or not, and comes back the same', async () => {
    const store = await listed('{ cut off');
    await store.trash('a');
    expect(files.get(trashed('a'))).toBe('{ cut off');
    expect(await store.restore('a')).toBe('a');
    expect(files.get(doc('a'))).toBe('{ cut off');
    // Its index row lost too: the file still moves, never deleted.
    files.set(INDEX, '[]');
    await store.trash('a');
    expect(files.get(trashed('a'))).toBe('{ cut off');
    expect((await store.listTrash()).map((row) => row.id)).toEqual(['a']);
  });
});

describe('FileWorksheetStore Trash', () => {
  let clock = Date.parse('2026-09-01T00:00:00.000Z');
  const store = () => new FileWorksheetStore(() => clock);
  beforeEach(() => {
    clock = Date.parse('2026-09-01T00:00:00.000Z');
  });

  it('moves the file into trash/ and round-trips a restore', async () => {
    await store().save(worksheet('a', '2024-01-01T00:00:00.000Z'));
    await store().save(worksheet('b', '2025-01-01T00:00:00.000Z'));
    await store().trash('a');

    expect(files.has(doc('a'))).toBe(false);
    expect(files.has(trashed('a'))).toBe(true);
    expect((await store().list()).map((e) => e.id)).toEqual(['b']);
    expect(await store().listTrash()).toEqual([
      expect.objectContaining({ id: 'a', title: 'Doc a', deletedAt: '2026-09-01T00:00:00.000Z' }),
    ]);

    expect(await store().restore('a')).toBe('a');
    expect(files.has(doc('a'))).toBe(true);
    expect(files.has(trashed('a'))).toBe(false);
    expect((await store().list()).map((e) => e.id)).toEqual(['b', 'a']);
    expect(await store().listTrash()).toEqual([]);
  });

  it('a lost index is never rebuilt with trashed documents in it', async () => {
    await store().save(worksheet('a', '2024-01-01T00:00:00.000Z'));
    await store().save(worksheet('b', '2025-01-01T00:00:00.000Z'));
    await store().trash('a');
    files.delete(INDEX);

    expect((await store().list()).map((e) => e.id)).toEqual(['b']);
  });

  it('a lost Trash index is rebuilt from the files, with a fresh window', async () => {
    await store().save(worksheet('a', '2024-01-01T00:00:00.000Z'));
    await store().trash('a');
    files.delete(TRASH_INDEX);
    clock += 10 * DAY;

    expect(await store().listTrash()).toEqual([
      expect.objectContaining({ id: 'a', deletedAt: new Date(clock).toISOString() }),
    ]);
  });

  it('purges after 30 days, lazily', async () => {
    await store().save(worksheet('a', '2024-01-01T00:00:00.000Z'));
    await store().trash('a');
    clock += 29 * DAY;
    expect(await store().listTrash()).toHaveLength(1);
    clock += DAY;
    expect(await store().listTrash()).toEqual([]);
    expect(files.has(trashed('a'))).toBe(false);
  });

  it('keeps the good rows when one Trash row is malformed', async () => {
    await store().save(worksheet('a', '2024-01-01T00:00:00.000Z'));
    await store().trash('a');
    const rows = JSON.parse(files.get(TRASH_INDEX)!);
    files.set(TRASH_INDEX, JSON.stringify([{ title: 'no id' }, null, ...rows]));

    expect((await store().listTrash()).map((r) => r.id)).toEqual(['a']);
  });

  it('restores beside a live document of the same id, never over it', async () => {
    await store().save(worksheet('a', '2024-01-01T00:00:00.000Z'));
    await store().trash('a');
    // An older build re-imported the same file meanwhile.
    await store().save({ ...worksheet('a', '2025-01-01T00:00:00.000Z'), name: 'Live one' });

    const id = await store().restore('a');
    expect(id).not.toBe('a');
    expect((await store().load('a'))?.name).toBe('Live one');
    expect((await store().load(id!))?.name).toBe('Doc a');
    expect(await store().listTrash()).toEqual([]);
  });

  it('purge, Empty Trash and clear() remove trashed files; remove() leaves them', async () => {
    await store().save(worksheet('a', '2024-01-01T00:00:00.000Z'));
    await store().save(worksheet('b', '2024-01-01T00:00:00.000Z'));
    await store().save(worksheet('c', '2024-01-01T00:00:00.000Z'));
    await store().trash('a');
    await store().trash('b');
    await store().remove('a');
    expect(files.has(trashed('a'))).toBe(true);

    await store().purge('a');
    expect(files.has(trashed('a'))).toBe(false);
    expect((await store().listTrash()).map((r) => r.id)).toEqual(['b']);

    await store().emptyTrash();
    expect(files.has(trashed('b'))).toBe(false);
    expect(await store().listTrash()).toEqual([]);

    await store().trash('c');
    await store().clear();
    expect([...files.keys()].filter((key) => key.startsWith(`${DIR}/`))).toEqual([]);
  });

  it('an older build clearing worksheets/ leaves trash/ alone', async () => {
    await store().save(worksheet('a', '2024-01-01T00:00:00.000Z'));
    await store().trash('a');
    // What v0.2 clear() removes: top-level *.worksheet.json and index.json only.
    for (const key of [...files.keys()]) {
      const rest = key.slice(DIR.length + 1);
      if (!rest.includes('/') && (rest.endsWith('.worksheet.json') || rest === 'index.json')) {
        files.delete(key);
      }
    }
    expect((await store().listTrash()).map((r) => r.id)).toEqual(['a']);
  });
});

describe('FileWorksheetStore folders', () => {
  let clock = Date.parse('2026-09-01T00:00:00.000Z');
  const store = () => new FileWorksheetStore(() => clock);
  const FOLDERS = `${DIR}/folders.json`;
  const file = (s: InstanceType<typeof FileWorksheetStore>, ids: string[]) =>
    updateFolders(s, (state) => moveToFolder(createFolder(state, 'Mocks', 'f1'), ids, 'f1'));
  beforeEach(() => {
    clock = Date.parse('2026-09-01T00:00:00.000Z');
  });

  it('lives in folders.json beside index.json, and is never read as a document', async () => {
    await store().save(worksheet('a', '2024-01-01T00:00:00.000Z'));
    await file(store(), ['a']);
    expect(JSON.parse(files.get(FOLDERS)!)).toMatchObject({ assignments: { a: 'f1' } });

    // A lost index is rebuilt by scanning: folders.json must not become a row.
    files.delete(INDEX);
    expect((await store().list()).map((e) => e.id)).toEqual(['a']);
    expect(folderOf(await store().readFolders(), 'a')?.name).toBe('Mocks');
  });

  it('a malformed folders.json lists every document and reads as no folders', async () => {
    await store().save(worksheet('a', '2024-01-01T00:00:00.000Z'));
    await store().save(worksheet('b', '2025-01-01T00:00:00.000Z'));
    files.set(FOLDERS, '[[[');
    expect((await store().list()).map((e) => e.id)).toEqual(['b', 'a']);
    expect(await store().readFolders()).toEqual({ folders: [], assignments: {} });
  });

  it('one failed read of folders.json never writes back an empty one', async () => {
    await store().save(worksheet('a', '2024-01-01T00:00:00.000Z'));
    await file(store(), ['a']);
    const stored = files.get(FOLDERS);
    failingReads.add(FOLDERS);
    await expect(file(store(), ['a'])).rejects.toThrow();
    // Only looking still shows every paper, unfiled.
    expect(await store().readFolders()).toEqual({ folders: [], assignments: {} });
    failingReads.clear();
    expect(files.get(FOLDERS)).toBe(stored);
  });

  it('Trash keeps the folder; Restore, even as a copy, comes back into it', async () => {
    await store().save(worksheet('a', '2024-01-01T00:00:00.000Z'));
    await store().save(worksheet('b', '2024-01-01T00:00:00.000Z'));
    await file(store(), ['a', 'b']);
    await store().trash('a');
    expect(await store().restore('a')).toBe('a');
    expect(folderOf(await store().readFolders(), 'a')?.id).toBe('f1');

    await store().trash('b');
    await store().save({ ...worksheet('b', '2025-01-01T00:00:00.000Z'), name: 'Live one' });
    const copy = await store().restore('b');
    expect(copy).not.toBe('b');
    expect(folderOf(await store().readFolders(), copy!)?.id).toBe('f1');
  });

  it('deleting for good forgets the folder; remove() keeps it while a trashed copy exists', async () => {
    for (const id of ['p', 'e', 'x', 't', 'keep']) {
      await store().save(worksheet(id, '2024-01-01T00:00:00.000Z'));
    }
    await file(store(), ['p', 'e', 'x', 't', 'keep']);
    await store().trash('p');
    await store().purge('p');
    await store().trash('x');
    clock += 31 * DAY;
    await store().listTrash();
    await store().trash('e');
    await store().emptyTrash();
    // Same id live and trashed (an older build re-imported it): deleting the live one
    // leaves the trashed copy its folder.
    await store().trash('t');
    await store().save(worksheet('t', '2025-01-01T00:00:00.000Z'));
    await store().remove('t');

    expect((await store().readFolders()).assignments).toEqual({ t: 'f1', keep: 'f1' });
  });

  it('clear() removes folders.json; an older build’s clear() leaves it, harmlessly', async () => {
    await store().save(worksheet('a', '2024-01-01T00:00:00.000Z'));
    await file(store(), ['a']);
    // What v0.2/v0.3 clear() removes: top-level *.worksheet.json and index.json only.
    for (const key of [...files.keys()]) {
      const rest = key.slice(DIR.length + 1);
      if (!rest.includes('/') && (rest.endsWith('.worksheet.json') || rest === 'index.json')) {
        files.delete(key);
      }
    }
    expect(await store().list()).toEqual([]);
    expect(files.has(FOLDERS)).toBe(true);

    await store().clear();
    expect(files.has(FOLDERS)).toBe(false);
  });
});

describe('FileWorksheetStore and a newer build’s document', () => {
  it('never overwrites it, but lists it and still writes one under a new id', async () => {
    const store = new FileWorksheetStore();
    const newer = { ...worksheet('n', '2027-01-01T00:00:00.000Z'), schemaVersion: CURRENT_SCHEMA_VERSION + 1 };
    const bytes = JSON.stringify({ ...newer, futureTopLevel: true });
    files.set(doc('n'), bytes);
    files.set(INDEX, JSON.stringify([{ id: 'n', title: 'Doc n', updatedAt: newer.updatedAt }]));

    const loaded = (await store.load('n'))!;
    await expect(store.save({ ...loaded, name: 'Edited' })).rejects.toBeInstanceOf(NewerDocumentError);
    await expect(store.rename('n', 'Renamed')).rejects.toBeInstanceOf(NewerDocumentError);
    expect(files.get(doc('n'))).toBe(bytes);
    expect((await store.list()).map((row) => row.id)).toEqual(['n']);

    await store.save({ ...loaded, id: 'imported' });
    expect(files.get(doc('imported'))).toContain('futureTopLevel');
  });
});

describe('FileWorksheetStore under concurrent writes', () => {
  const at = '2024-01-01T00:00:00.000Z';
  const hashOf = (id: string) => sha256(stringifyWorksheet(parseWorksheet(files.get(doc(id))!)));

  it('keeps every index row when saves, a sync adopt, a trash, a restore and a rename overlap', async () => {
    const store = new FileWorksheetStore();
    for (const id of ['t', 'r', 'k']) await store.save(worksheet(id, at));
    await store.trash('r');
    // The teacher's first save of a new paper, while sync adopts and trashes.
    await Promise.all([
      store.save(worksheet('new', at)),
      store.adopt(worksheet('synced', at)),
      store.trash('t'),
      store.restore('r'),
      store.rename('k', 'Renamed'),
      store.writeFolders(moveToFolder(createFolder(EMPTY_FOLDERS, 'Unit 1', 'f1'), ['k'], 'f1')),
    ]);
    expect((await store.list()).map((row) => row.id).sort()).toEqual(['k', 'new', 'r', 'synced']);
    expect((await store.listTrash()).map((row) => row.id)).toEqual(['t']);
    expect((await store.load('k'))?.name).toBe('Renamed');
  });

  it('adopt with an expectation writes only over what was expected, else answers changed', async () => {
    const store = new FileWorksheetStore();
    await store.save(worksheet('a', at));
    const expected = { place: 'live' as const, hash: hashOf('a') };
    // A save lands first, though the engine read the document before it.
    const saved = store.save({ ...worksheet('a', at), name: 'Saved meanwhile' });
    expect(await store.adopt({ ...worksheet('a', at), name: 'Downloaded' }, expected)).toBe('changed');
    await saved;
    expect((await store.load('a'))?.name).toBe('Saved meanwhile');
    expect(await store.adopt({ ...worksheet('a', at), name: 'Downloaded' }, { place: 'live', hash: hashOf('a') })).toBeUndefined();
    expect((await store.load('a'))?.name).toBe('Downloaded');
    // Nothing expected: a document there, live or trashed, is a change.
    expect(await store.adopt(worksheet('a', at), null)).toBe('changed');
    await store.trash('a');
    expect(await store.adopt(worksheet('a', at), null)).toBe('changed');
    expect(await store.adopt(worksheet('b', at), null)).toBeUndefined();
  });

  it('a listing that fails is an error with strict, never an empty library written back', async () => {
    const store = new FileWorksheetStore();
    await store.save(worksheet('a', at));
    await store.save(worksheet('b', at));
    const index = files.get(INDEX);
    failing.add(INDEX);
    expect(await store.list()).toEqual([]);
    await expect(store.list({ strict: true })).rejects.toThrow('EIO');
    // A save then fails rather than write an index holding only itself.
    await expect(store.save(worksheet('c', at))).rejects.toThrow('EIO');
    failing.clear();
    expect(files.get(INDEX)).toBe(index);
    await store.trash('a');
    failing.add(TRASH_INDEX);
    await expect(store.listTrash({ strict: true })).rejects.toThrow('EIO');
    expect(await store.listTrash()).toEqual([]);
  });
});

describe('FileWorksheetStore: a paper is written whole or not at all (k-0831)', () => {
  const temp = (id: string) => `${doc(id)}.tmp`;

  it('writes the paper beside its file, then renames it over, leaving no temp file', async () => {
    const store = new FileWorksheetStore();
    const paper = worksheet('a', '2024-01-01T00:00:00.000Z');
    await store.save(paper);
    expect(writeLog.filter((line) => line.includes('a.worksheet'))).toEqual([
      `write ${temp('a')}`,
      `rename ${temp('a')} ${doc('a')}`,
    ]);
    expect(files.get(doc('a'))).toBe(stringifyWorksheet(paper));
    expect(files.has(temp('a'))).toBe(false);
  });

  it('a failed write leaves the saved paper whole and the save rejected', async () => {
    const store = new FileWorksheetStore();
    const first = worksheet('a', '2024-01-01T00:00:00.000Z');
    await store.save(first);
    failingWrites.add(temp('a'));
    await expect(store.save({ ...first, name: 'Edited' })).rejects.toThrow();
    expect(files.get(doc('a'))).toBe(stringifyWorksheet(first));
    expect((await store.load('a'))?.name).toBe(first.name);
  });

  it('a refused rename writes in place, as before, and removes the temp file', async () => {
    const store = new FileWorksheetStore();
    await store.save(worksheet('a', '2024-01-01T00:00:00.000Z'));
    refusedRenames.add(doc('a'));
    const edited = { ...worksheet('a', '2024-01-01T00:00:00.000Z'), name: 'Edited' };
    await store.save(edited);
    expect(files.get(doc('a'))).toBe(stringifyWorksheet(edited));
    expect(files.has(temp('a'))).toBe(false);
    expect((await store.list())[0].id).toBe('a');
  });

  it('a temp file left by a crash is never listed, and Clear removes it', async () => {
    const store = new FileWorksheetStore();
    const paper = worksheet('a', '2024-01-01T00:00:00.000Z');
    await store.save(paper);
    files.set(temp('b'), stringifyWorksheet(worksheet('b', '2024-01-01T00:00:00.000Z')));
    files.delete(INDEX);
    expect((await store.list()).map((row) => row.id)).toEqual(['a']);
    await store.clear();
    expect(files.has(temp('b'))).toBe(false);
    expect(files.has(doc('a'))).toBe(false);
  });
});

