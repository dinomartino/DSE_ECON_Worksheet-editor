/**
 * Leaving the page saves the paper (k-0831). Before this, closing a tab within autosave's
 * 1.2 s pause lost the edits silently; the browser proof is `Outbox/k-0831` (save-close
 * harness). Here: which events write, that the web write is stored before the event
 * returns, and that the browser's leave prompt shows while anything is unsaved (u-bq08).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWorksheet } from '@/model/factories';
import type { Worksheet } from '@/model/types';
import { LocalStorageWorksheetStore, stringifyWorksheet } from '@/storage';
import { useWorksheetStore } from '@/store/worksheetStore';
import { attachSaveOnLeave, writeUnsaved, type LeaveStore } from './saveOnLeave';

/** A window or document: an EventTarget that counts its listeners per type. */
class Target extends EventTarget {
  visibilityState: DocumentVisibilityState = 'visible';
  readonly counts = new Map<string, number>();
  override addEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: AddEventListenerOptions | boolean) {
    this.counts.set(type, (this.counts.get(type) ?? 0) + 1);
    super.addEventListener(type, listener, options);
  }
  override removeEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: EventListenerOptions | boolean) {
    this.counts.set(type, (this.counts.get(type) ?? 0) - 1);
    super.removeEventListener(type, listener, options);
  }
}

/** A tiny store with the editor store's leaving surface. */
function fakeStore(initial: { dirty: boolean; readOnly?: boolean }) {
  let state = {
    dirty: initial.dirty,
    readOnly: initial.readOnly ?? false,
    worksheet: { ...createWorksheet(), id: 'p1' } as Worksheet,
    forSave: (worksheet: Worksheet) => worksheet,
    markSaved: () => set({ dirty: false }),
  };
  const listeners = new Set<(s: typeof state) => void>();
  function set(patch: Partial<typeof state>) {
    state = { ...state, ...patch };
    for (const listener of listeners) listener(state);
  }
  const store: LeaveStore = {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return { store, set, get: () => state };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function hide(doc: Target) {
  doc.visibilityState = 'hidden';
  doc.dispatchEvent(new Event('visibilitychange'));
}

function beforeUnload(win: Target): Event {
  const event = new Event('beforeunload', { cancelable: true });
  win.dispatchEvent(event);
  return event;
}

describe('saveOnLeave: hidden or closed writes the unsaved paper', () => {
  let win: Target;
  let doc: Target;
  beforeEach(() => {
    win = new Target();
    doc = new Target();
  });

  it('writes on visibilitychange → hidden, then marks it saved', async () => {
    const { store, get } = fakeStore({ dirty: true });
    const save = vi.fn(async () => {});
    attachSaveOnLeave(win, doc, { store, save });
    hide(doc);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(get().worksheet);
    await flush();
    expect(get().dirty).toBe(false);
  });

  it('does not write when the page becomes visible', () => {
    const { store } = fakeStore({ dirty: true });
    const save = vi.fn(async () => {});
    attachSaveOnLeave(win, doc, { store, save });
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(save).not.toHaveBeenCalled();
  });

  it('writes on pagehide', () => {
    const { store } = fakeStore({ dirty: true });
    const save = vi.fn(async () => {});
    attachSaveOnLeave(win, doc, { store, save });
    win.dispatchEvent(new Event('pagehide'));
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('writes nothing when nothing is unsaved, or the paper is read-only', () => {
    const save = vi.fn(async () => {});
    attachSaveOnLeave(win, doc, { store: fakeStore({ dirty: false }).store, save });
    attachSaveOnLeave(win, doc, { store: fakeStore({ dirty: true, readOnly: true }).store, save });
    hide(doc);
    win.dispatchEvent(new Event('pagehide'));
    expect(save).not.toHaveBeenCalled();
  });

  it('a failed write leaves the paper unsaved', async () => {
    const { store, get } = fakeStore({ dirty: true });
    attachSaveOnLeave(win, doc, { store, save: async () => Promise.reject(new Error('QuotaExceededError')) });
    win.dispatchEvent(new Event('pagehide'));
    await flush();
    expect(get().dirty).toBe(true);
  });

  it('an edit made during the write stays unsaved', async () => {
    const { store, set, get } = fakeStore({ dirty: true });
    let land!: () => void;
    const save = vi.fn(() => new Promise<void>((resolve) => (land = resolve)));
    attachSaveOnLeave(win, doc, { store, save });
    hide(doc);
    set({ worksheet: { ...get().worksheet, name: 'edited meanwhile' } });
    land();
    await flush();
    expect(get().dirty).toBe(true);
  });

  it('stops listening once detached', () => {
    const { store } = fakeStore({ dirty: true });
    const save = vi.fn(async () => {});
    const detach = attachSaveOnLeave(win, doc, { store, save, prompt: true });
    detach();
    hide(doc);
    win.dispatchEvent(new Event('pagehide'));
    expect(beforeUnload(win).defaultPrevented).toBe(false);
    expect(save).not.toHaveBeenCalled();
    expect([...win.counts.values(), ...doc.counts.values()].every((n) => n === 0)).toBe(true);
  });
});

describe('saveOnLeave: the web prompt before leaving', () => {
  let win: Target;
  let doc: Target;
  beforeEach(() => {
    win = new Target();
    doc = new Target();
  });

  it('listens for beforeunload only while something is unsaved', () => {
    const { store, set } = fakeStore({ dirty: false });
    attachSaveOnLeave(win, doc, { store, save: async () => {}, prompt: true });
    expect(win.counts.get('beforeunload') ?? 0).toBe(0);
    set({ dirty: true });
    expect(win.counts.get('beforeunload')).toBe(1);
    set({ dirty: true });
    expect(win.counts.get('beforeunload')).toBe(1);
    set({ dirty: false });
    expect(win.counts.get('beforeunload')).toBe(0);
  });

  it('writes, then asks before leaving whenever the paper has unsaved edits (u-bq08: like Word)', () => {
    const { store } = fakeStore({ dirty: true });
    const save = vi.fn(async () => {});
    attachSaveOnLeave(win, doc, { store, save, prompt: true });
    const event = beforeUnload(win);
    expect(save).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('asks when the write fails too (a full browser store)', () => {
    const { store } = fakeStore({ dirty: true });
    attachSaveOnLeave(win, doc, { store, save: async () => Promise.reject(new Error('full')), prompt: true });
    expect(beforeUnload(win).defaultPrevented).toBe(true);
  });

  it('does not ask once everything is saved', async () => {
    const { store } = fakeStore({ dirty: true });
    attachSaveOnLeave(win, doc, { store, save: async () => {}, prompt: true });
    win.dispatchEvent(new Event('pagehide'));
    await flush();
    expect(beforeUnload(win).defaultPrevented).toBe(false);
  });

  it('never warns without prompt (desktop)', () => {
    const { store } = fakeStore({ dirty: true });
    attachSaveOnLeave(win, doc, { store, save: async () => {} });
    expect(win.counts.get('beforeunload') ?? 0).toBe(0);
    expect(beforeUnload(win).defaultPrevented).toBe(false);
  });
});

/** A `localStorage` under node that can be made full. */
function memoryStorage() {
  const map = new Map<string, string>();
  const state = { full: false };
  const storage = {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (state.full) throw new DOMException('quota', 'QuotaExceededError');
      map.set(k, String(v));
    },
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  } as Storage;
  return { storage, state };
}

describe('saveOnLeave with the real editor store and the web store', () => {
  const initial = useWorksheetStore.getState();
  afterEach(() => useWorksheetStore.setState(initial, true));

  function setUp() {
    const { storage, state } = memoryStorage();
    const local = new LocalStorageWorksheetStore(Date.now, () => storage);
    const paper = { ...createWorksheet(), id: 'leave-1', name: 'Unsaved' };
    useWorksheetStore.setState({ worksheet: paper, dirty: true, readOnly: false });
    const win = new Target();
    const doc = new Target();
    attachSaveOnLeave(win, doc, {
      save: (worksheet) => local.save(worksheet),
      prompt: true,
    });
    return { storage, state, win, doc };
  }

  it('the paper is in localStorage before pagehide returns, with its origin id, then clean', async () => {
    const { storage, win } = setUp();
    win.dispatchEvent(new Event('pagehide'));
    // No await: a page being closed runs no later task.
    const written = useWorksheetStore.getState().worksheet;
    expect(written.originId).toBeDefined();
    expect(storage.getItem('econ-worksheet:leave-1')).toBe(stringifyWorksheet(written));
    await flush();
    expect(useWorksheetStore.getState().dirty).toBe(false);
    expect(JSON.parse(storage.getItem('econ-worksheet-index') ?? '[]').map((r: { id: string }) => r.id)).toEqual(['leave-1']);
  });

  it('beforeunload saves and asks; with the store full it asks and stays unsaved', async () => {
    const ok = setUp();
    expect(beforeUnload(ok.win).defaultPrevented).toBe(true);
    expect(ok.storage.getItem('econ-worksheet:leave-1')).not.toBeNull();
    await flush();
    useWorksheetStore.setState(initial, true);

    const full = setUp();
    full.state.full = true;
    expect(beforeUnload(full.win).defaultPrevented).toBe(true);
    await flush();
    expect(full.storage.getItem('econ-worksheet:leave-1')).toBeNull();
    expect(useWorksheetStore.getState().dirty).toBe(true);
  });
});

describe('writeUnsaved', () => {
  it('returns the value it writes, or undefined when there is nothing to write', () => {
    const dirty = fakeStore({ dirty: true });
    expect(writeUnsaved(dirty.store, async () => {})).toBe(dirty.get().worksheet);
    expect(writeUnsaved(fakeStore({ dirty: false }).store, async () => {})).toBeUndefined();
  });
});
