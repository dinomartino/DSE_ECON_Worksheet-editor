import { afterEach, describe, expect, it } from 'vitest';
import { createWorksheet } from '@/model/factories';
import type { Worksheet } from '@/model/types';
import { useWorksheetStore } from '@/store/worksheetStore';
import { takeUnsaved, useUnsavedPapers, writeUnsavedPapers } from '@/store/unsavedPapers';
import { emitStoreChange } from '@/storage/changes';
import { clearSavedDocuments, flushBeforeLeaving, leaveCrashed, openDocument } from './EditorHost';

const initial = useWorksheetStore.getState();
afterEach(() => {
  useWorksheetStore.setState(initial, true);
  useUnsavedPapers.setState({ papers: [] });
});

const edit = (name: string) => useWorksheetStore.getState().updateWorksheet({ name });

describe('leaving the editor flushes the open document', () => {
  it('saves the value on screen and leaves the store clean', async () => {
    useWorksheetStore.getState().replaceWorksheet(createWorksheet());
    edit('Quiz');
    const saved: Worksheet[] = [];
    await flushBeforeLeaving(async (w) => void saved.push(w));
    expect(saved.map((w) => w.name)).toEqual(['Quiz']);
    expect(useWorksheetStore.getState().dirty).toBe(false);
  });

  it('saves again when typing lands during the write', async () => {
    useWorksheetStore.getState().replaceWorksheet(createWorksheet());
    edit('Qu');
    const saved: (string | undefined)[] = [];
    await flushBeforeLeaving(async (w) => {
      saved.push(w.name);
      if (saved.length === 1) edit('Quiz');
    });
    expect(saved).toEqual(['Qu', 'Quiz']);
    expect(useWorksheetStore.getState().dirty).toBe(false);
  });

  it('never marks a document swapped in during the write clean before its own save', async () => {
    useWorksheetStore.getState().replaceWorksheet(createWorksheet());
    edit('Outgoing');
    const saved: (string | undefined)[] = [];
    await flushBeforeLeaving(async (w) => {
      saved.push(w.name);
      if (saved.length > 1) return;
      useWorksheetStore.getState().replaceWorksheet(createWorksheet());
      edit('Incoming, edited');
    });
    expect(saved).toEqual(['Outgoing', 'Incoming, edited']);
    expect(useWorksheetStore.getState().dirty).toBe(false);
  });

  it('rejects on a failed write and keeps the edits dirty', async () => {
    useWorksheetStore.getState().replaceWorksheet(createWorksheet());
    edit('Quiz');
    await expect(flushBeforeLeaving(() => Promise.reject(new Error('disk full')))).rejects.toThrow('disk full');
    expect(useWorksheetStore.getState().dirty).toBe(true);
  });
});

describe('Clear saved documents leaves without saving', () => {
  /** A store with only what the clear and a leave touch. */
  const memoryStore = () => {
    const docs = new Map<string, Worksheet>();
    return {
      docs,
      save: async (w: Worksheet) => void docs.set(w.id, w),
      clear: async () => docs.clear(),
    };
  };

  it('a dirty open document does not survive the clear', async () => {
    const store = memoryStore();
    useWorksheetStore.getState().replaceWorksheet(createWorksheet());
    await store.save(useWorksheetStore.getState().worksheet);
    edit('Unsaved edit');

    await clearSavedDocuments(store.clear);
    // Anything that flushes afterwards (a leave, a due autosave) finds nothing to write.
    await flushBeforeLeaving(store.save);
    expect(store.docs.size).toBe(0);
  });

  it('keeps the edits dirty when the clear fails', async () => {
    useWorksheetStore.getState().replaceWorksheet(createWorksheet());
    edit('Quiz');
    await expect(clearSavedDocuments(() => Promise.reject(new Error('locked')))).rejects.toThrow('locked');
    expect(useWorksheetStore.getState().dirty).toBe(true);
  });
});

describe('opening another paper when the open one cannot be saved', () => {
  /** A disk that refuses the ids in `refused`. */
  const disk = () => {
    const docs = new Map<string, Worksheet>();
    const refused = new Set<string>();
    const store = {
      load: async (id: string) => docs.get(id),
      save: async (w: Worksheet) => {
        if (refused.has(w.id)) throw new Error('disk full');
        docs.set(w.id, w);
      },
    };
    return { docs, refused, store };
  };

  it('holds its edits, writes them later, and gives them back when it is opened again', async () => {
    const { docs, refused, store } = disk();
    const first = createWorksheet();
    await store.save(first);
    useWorksheetStore.getState().replaceWorksheet(first);
    edit('Typed and not saved');
    refused.add(first.id);

    const second = createWorksheet();
    await openDocument(second, true, () => undefined, store).catch(() => undefined);
    expect(useWorksheetStore.getState().worksheet.id).toBe(second.id);
    expect(docs.get(first.id)?.name).toBeUndefined();
    expect(useUnsavedPapers.getState().papers.map((w) => w.name)).toEqual(['Typed and not saved']);

    // Still refused: it stays held.
    await expect(writeUnsavedPapers(store.save)).rejects.toThrow('disk full');
    expect(useUnsavedPapers.getState().papers).toHaveLength(1);

    // The stored, older copy is what the list hands over; the held edits are what opens.
    await openDocument(first, true, () => undefined, store).catch(() => undefined);
    expect(useWorksheetStore.getState().worksheet.name).toBe('Typed and not saved');
    expect(useWorksheetStore.getState().dirty).toBe(true);
    expect(takeUnsaved(first.id)).toBeUndefined();

    refused.clear();
    await flushBeforeLeaving(store.save);
    expect(docs.get(first.id)?.name).toBe('Typed and not saved');
  });

  it('writes a held paper once the disk takes it again', async () => {
    const { docs, refused, store } = disk();
    const first = { ...createWorksheet(), name: 'Held' };
    refused.add(first.id);
    useUnsavedPapers.setState({ papers: [first] });
    refused.clear();
    await writeUnsavedPapers(store.save);
    expect(docs.get(first.id)?.name).toBe('Held');
    expect(useUnsavedPapers.getState().papers).toEqual([]);
  });

  it('leaves a new paper unsaved, so it is tried again, when its first save fails', async () => {
    const { refused, store } = disk();
    const paper = createWorksheet();
    refused.add(paper.id);
    await expect(openDocument(paper, false, () => undefined, store)).rejects.toThrow('disk full');
    expect(useWorksheetStore.getState().dirty).toBe(true);
  });
});

describe('a held paper is only written over the version it was made from', () => {
  const hold = (name: string) => {
    const paper = { ...createWorksheet(), name };
    useUnsavedPapers.setState({ papers: [paper] });
    return paper;
  };
  const held = () => useUnsavedPapers.getState().papers;

  it('another write of the stored paper makes the held one a paper of its own', async () => {
    const paper = hold('Quiz');
    emitStoreChange({ docId: paper.id, kind: 'saved' }, { ...paper, name: 'Renamed' });
    expect(held()).toHaveLength(1);
    expect(held()[0].id).not.toBe(paper.id);
    expect(held()[0].name).toBe('Quiz (unsaved changes)');
  });

  it('its own write is not another one', async () => {
    const paper = hold('Quiz');
    const saved: string[] = [];
    await writeUnsavedPapers(async (w) => {
      saved.push(w.id);
      emitStoreChange({ docId: w.id, kind: 'saved' }, w);
    });
    expect(saved).toEqual([paper.id]);
    expect(held()).toEqual([]);
  });

  it('goes when its paper is trashed, and when everything is cleared', () => {
    emitStoreChange({ docId: hold('Quiz').id, kind: 'trashed' });
    expect(held()).toEqual([]);
    hold('Quiz');
    emitStoreChange({ kind: 'cleared' });
    expect(held()).toEqual([]);
  });
});

describe('leaving a paper that cannot be shown', () => {
  it('never saves unsaved edits over the stored paper: they become a copy', async () => {
    const paper = { ...createWorksheet(), name: 'Quiz' };
    useWorksheetStore.getState().replaceWorksheet(paper);
    edit('Quiz 2');
    const saved: Worksheet[] = [];
    expect(await leaveCrashed(async (w) => void saved.push(w))).toBe('Quiz 2');
    expect(saved.map((w) => [w.id === paper.id, w.name])).toEqual([[false, 'Quiz 2 (unsaved changes)']]);
    expect(useWorksheetStore.getState().dirty).toBe(false);
  });

  it('writes nothing with nothing unsaved, and holds the copy when the write fails', async () => {
    useWorksheetStore.getState().replaceWorksheet(createWorksheet());
    expect(await leaveCrashed(() => Promise.reject(new Error('no write expected')))).toBeUndefined();
    edit('Quiz');
    await leaveCrashed(() => Promise.reject(new Error('disk full')));
    expect(useUnsavedPapers.getState().papers.map((w) => w.name)).toEqual(['Quiz (unsaved changes)']);
  });
});
