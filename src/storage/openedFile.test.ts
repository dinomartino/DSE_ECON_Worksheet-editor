import { describe, expect, it } from 'vitest';
import { createWorksheet } from '@/model/factories';
import { CURRENT_SCHEMA_VERSION } from '@/model/migrations';
import { bi } from '@/model/text';
import type { Worksheet } from '@/model/types';
import { memoryStorage } from '@/test/memoryStorage';
import { LocalStorageWorksheetStore } from '.';
import { parseWorksheet, stringifyWorksheet } from './document';
import { openedFile } from './openedFile';

/** Opening a worksheet file never replaces a paper that is here. */
const paper = (title: string, extra: Partial<Worksheet> = {}): Worksheet => ({
  ...createWorksheet(),
  id: 'p1',
  title: bi(title, ''),
  updatedAt: '2026-12-21T09:00:00.000Z',
  ...extra,
});
/** As it leaves the app and comes back: through the file. */
const asFile = (worksheet: Worksheet) => parseWorksheet(stringifyWorksheet(worksheet));
const makeId = () => 'copy-1';

function setup() {
  const storage = memoryStorage();
  return { storage, store: new LocalStorageWorksheetStore(Date.now, () => storage) };
}

describe('openedFile', () => {
  it('a paper that is not here opens as itself', async () => {
    const { store } = setup();
    const file = asFile(paper('Quiz'));
    expect(await openedFile(file, store, { makeId })).toEqual({ worksheet: file, as: 'new' });
  });

  it("Monday's file opened on Friday is a copy: the week's work stays as it is", async () => {
    const { store } = setup();
    const monday = paper('Quiz');
    await store.save(monday);
    const file = asFile(monday);
    const friday = paper('Quiz, finished', { updatedAt: '2026-12-25T09:00:00.000Z' });
    await store.save(friday);

    const opened = await openedFile(file, store, { makeId });
    expect(opened.as).toBe('copy');
    expect(opened.worksheet).toEqual({ ...file, id: 'copy-1', name: 'Quiz (from file)' });
    await store.save(opened.worksheet);
    expect(stringifyWorksheet((await store.load('p1'))!)).toBe(stringifyWorksheet(friday));
    expect((await store.list()).map((row) => row.id).sort()).toEqual(['copy-1', 'p1']);
  });

  it('a file that is the paper as saved opens the saved paper, no second copy', async () => {
    const { store } = setup();
    const saved = paper('Quiz');
    await store.save(saved);
    const opened = await openedFile(asFile(saved), store, { makeId });
    expect(opened.as).toBe('stored');
    expect(opened.worksheet.id).toBe('p1');
  });

  it('one in Trash, one whose row is lost and one that will not read are never written over', async () => {
    const { store, storage } = setup();
    const file = asFile(paper('Quiz'));
    await store.save(paper('Quiz, binned'));
    await store.trash('p1');
    expect((await openedFile(file, store, { makeId })).as).toBe('copy');
    await store.restore('p1');
    storage.setItem('econ-worksheet-index', '[]');
    expect((await openedFile(file, store, { makeId })).as).toBe('copy');
    storage.setItem('econ-worksheet:p1', '{ cut off');
    expect((await openedFile(file, store, { makeId })).as).toBe('copy');
  });

  it("a newer build's paper stored under the id is not replaced by an older file", async () => {
    const { store, storage } = setup();
    storage.setItem('econ-worksheet:p1', JSON.stringify({ ...paper('Quiz'), schemaVersion: CURRENT_SCHEMA_VERSION + 1, newField: 1 }));
    expect((await openedFile(asFile(paper('Quiz')), store, { makeId })).as).toBe('copy');
  });

  it('the copy is named in the interface language; the printed title is not touched', async () => {
    const { store } = setup();
    await store.save(paper('Quiz, edited'));
    const file = asFile(paper('Quiz', { name: '中四小測' }));
    const { worksheet } = await openedFile(file, store, { makeId, lang: 'zh-HK' });
    expect(worksheet.name).toBe('中四小測（來自檔案）');
    expect(worksheet.title).toEqual(file.title);
  });
});

describe('a file whose id this app could not have made', () => {
  it.each([undefined, 5, '', 'trash/p1', 'a:b', 'x'.repeat(300)])('opens with a new one (%s)', async (id) => {
    const { store } = setup();
    const file = { ...paper('Quiz'), id } as unknown as Worksheet;
    const opened = await openedFile(file, store, { makeId });
    expect(opened).toEqual({ worksheet: { ...file, id: 'copy-1' }, as: 'new' });
    await store.save(opened.worksheet);
    expect((await store.list()).map((row) => row.id)).toEqual(['copy-1']);
  });
});
