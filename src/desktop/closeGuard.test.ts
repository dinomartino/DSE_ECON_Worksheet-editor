/**
 * Save before closing, desktop (k-0831, u-bq08). Rust's half (holding the close, the 3 s ack
 * timeout, the ⌘Q menu item) is tested in `src-tauri/src/close_guard.rs`; here the page's half:
 * what it tells Rust, when it asks the teacher, and what Save / Don't Save / Cancel do.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorksheet } from '@/model/factories';
import type { Worksheet } from '@/model/types';
import { useUnsavedPapers } from '@/store/unsavedPapers';
import { useWorksheetStore } from '@/store/worksheetStore';
import {
  cancelClose,
  closeWithoutSaving,
  closingStore,
  saveAndClose,
  startCloseGuard,
  useCloseDialog,
  type CloseBridge,
  type GuardStore,
} from './closeGuard';

function fakeBridge() {
  let request: (() => void) | undefined;
  const calls: string[] = [];
  const bridge: CloseBridge = {
    setUnsaved: vi.fn(async (unsaved: boolean) => void calls.push(`unsaved ${unsaved}`)),
    ack: vi.fn(async () => void calls.push('ack')),
    answer: vi.fn(async (close: boolean) => void calls.push(close ? 'close' : 'stay')),
    onRequest: vi.fn(async (listener: () => void) => {
      request = listener;
      return () => (request = undefined);
    }),
  };
  return { bridge, calls, request: () => request?.(), listening: () => request !== undefined };
}

function fakeStore(dirty: boolean, name = 'Term 1 test') {
  let state = { dirty, readOnly: false, worksheet: { ...createWorksheet(), id: 'p1', name } as Worksheet };
  const listeners = new Set<(s: typeof state) => void>();
  const store: GuardStore = {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    setState: (patch) => {
      state = { ...state, ...patch };
      for (const listener of listeners) listener(state);
    },
  };
    // Tests change any field; the guard itself only ever sets dirty: false.
  const set = (patch: Partial<typeof state>) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener(state);
  };
  return { store, set };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

let stop: (() => void) | undefined;
afterEach(() => {
  stop?.();
  stop = undefined;
});

describe('close guard: what Rust is told', () => {
  it('says whether anything is unsaved at start and on every change, not on every edit', () => {
    const { bridge, calls } = fakeBridge();
    const s = fakeStore(false);
    stop = startCloseGuard(bridge, s.store);
    s.set({ dirty: true });
    s.set({ dirty: true, worksheet: { ...s.store.getState().worksheet, name: 'edited' } });
    s.set({ dirty: false });
    expect(calls).toEqual(['unsaved false', 'unsaved true', 'unsaved false']);
  });

  it('a read-only paper is never unsaved', () => {
    const { bridge, calls } = fakeBridge();
    const s = fakeStore(true);
    s.set({ readOnly: true });
    stop = startCloseGuard(bridge, s.store);
    expect(calls).toEqual(['unsaved false']);
  });

  it('says nothing is unsaved when it stops (the editor left), and stops listening', async () => {
    const f = fakeBridge();
    const s = fakeStore(true);
    stop = startCloseGuard(f.bridge, s.store);
    await tick();
    expect(f.listening()).toBe(true);
    stop();
    stop = undefined;
    expect(f.calls.at(-1)).toBe('unsaved false');
    expect(f.listening()).toBe(false);
  });
});

describe('close guard: a close request', () => {
  it('acknowledges at once and asks the teacher, naming the paper', async () => {
    const f = fakeBridge();
    stop = startCloseGuard(f.bridge, fakeStore(true, 'Mock Paper 1').store);
    await tick();
    f.request();
    expect(f.calls).toContain('ack');
    expect(useCloseDialog.getState()).toMatchObject({ step: 'asking', name: 'Mock Paper 1' });
    expect(f.calls).not.toContain('close');
  });

  it('closes without asking when the edits landed since Rust held the close', async () => {
    const f = fakeBridge();
    const s = fakeStore(true);
    stop = startCloseGuard(f.bridge, s.store);
    await tick();
    s.set({ dirty: false });
    f.request();
    expect(f.calls.slice(-2)).toEqual(['ack', 'close']);
    expect(useCloseDialog.getState().step).toBe('closed');
  });

  it('saved but not yet synced: closing sends it first, then closes, without asking', async () => {
    const f = fakeBridge();
    let waiting = false;
    let tell = () => {};
    let sent!: () => void;
    const sync = {
      waiting: () => waiting,
      subscribe: (listener: () => void) => ((tell = listener), () => {}),
      send: vi.fn(() => new Promise<void>((resolve) => (sent = resolve))),
    };
    stop = startCloseGuard(f.bridge, fakeStore(false).store, sync);
    await tick();
    waiting = true;
    tell();
    expect(f.calls.at(-1), 'Rust holds the close').toBe('unsaved true');
    f.request();
    await tick();
    expect(sync.send).toHaveBeenCalledTimes(1);
    expect(f.calls.at(-1)).toBe('ack');
    expect(useCloseDialog.getState().step).toBe('closed');
    sent();
    await tick();
    expect(f.calls.at(-1)).toBe('close');
  });

  it('a second request while asking keeps the one dialog', async () => {
    const f = fakeBridge();
    stop = startCloseGuard(f.bridge, fakeStore(true).store);
    await tick();
    f.request();
    useCloseDialog.setState({ step: 'failed' });
    f.request();
    expect(useCloseDialog.getState().step).toBe('failed');
  });
});

describe('close guard: Save / Don\'t Save / Cancel', () => {
  async function asking(dirty = true) {
    const f = fakeBridge();
    const s = fakeStore(dirty);
    stop = startCloseGuard(f.bridge, s.store);
    await tick();
    f.request();
    return { ...f, ...s };
  }

  it('Save waits for the write, then closes', async () => {
    const f = await asking();
    let land!: () => void;
    const saving = saveAndClose(() => new Promise<void>((resolve) => (land = resolve)));
    expect(useCloseDialog.getState().step).toBe('saving');
    await tick();
    expect(f.calls).not.toContain('close');
    land();
    await saving;
    expect(f.calls.at(-1)).toBe('close');
  });

  it('a failed save stays open and says so', async () => {
    const f = await asking();
    await saveAndClose(async () => Promise.reject(new Error('disk full')));
    expect(useCloseDialog.getState().step).toBe('failed');
    expect(f.calls).not.toContain('close');
  });

  it('a save slower than the cap stays open and says so', async () => {
    const f = await asking();
    await saveAndClose(() => new Promise<void>(() => {}), 20);
    expect(useCloseDialog.getState().step).toBe('failed');
    expect(f.calls).not.toContain('close');
  });

  it('Save can be tried again after a failure', async () => {
    const f = await asking();
    await saveAndClose(async () => Promise.reject(new Error('busy')));
    await saveAndClose(async () => {});
    expect(f.calls.at(-1)).toBe('close');
  });

  it('Don\'t Save marks the paper clean, so nothing writes it on the way out, and closes', async () => {
    const f = await asking();
    closeWithoutSaving();
    expect(f.store.getState().dirty).toBe(false);
    expect(f.calls.at(-1)).toBe('close');
  });

  it('Cancel stays open with the edits unsaved, and a later close asks again', async () => {
    const f = await asking();
    cancelClose();
    expect(useCloseDialog.getState().step).toBe('closed');
    expect(f.calls.at(-1)).toBe('stay');
    expect(f.store.getState().dirty).toBe(true);
    f.request();
    expect(useCloseDialog.getState().step).toBe('asking');
  });

  it('nothing answers twice while a save is writing', async () => {
    const f = await asking();
    const saving = saveAndClose(() => new Promise<void>((resolve) => setTimeout(resolve, 10)));
    cancelClose();
    closeWithoutSaving();
    await saving;
    expect(f.calls.filter((c) => c === 'close' || c === 'stay')).toEqual(['close']);
    expect(f.store.getState().dirty).toBe(true);
  });
});

describe('what closing asks about', () => {
  const initial = useWorksheetStore.getState();
  afterEach(() => {
    useWorksheetStore.setState(initial, true);
    useUnsavedPapers.setState({ papers: [] });
  });

  it('is the open paper only while the editor shows it, and any paper held because its save failed', () => {
    let open = true;
    const store = closingStore(() => open);
    useWorksheetStore.setState({ dirty: true, readOnly: false });
    expect(store.getState().dirty).toBe(true);
    // Home: the store still holds the last paper, and an old copy of it must not be offered.
    open = false;
    expect(store.getState().dirty).toBe(false);

    const heard = vi.fn();
    const stop = store.subscribe(heard);
    const held = { ...createWorksheet(), name: 'Held' };
    useUnsavedPapers.setState({ papers: [held] });
    expect(heard).toHaveBeenLastCalledWith(expect.objectContaining({ dirty: true, worksheet: held }));
    store.setState({ dirty: false });
    expect(store.getState().dirty).toBe(false);
    stop();
  });

  it('Don’t Save drops only the paper it named, then asks about the next', async () => {
    const f = fakeBridge();
    const store = closingStore(() => true);
    useWorksheetStore.setState({ dirty: true, readOnly: false });
    const held = { ...createWorksheet(), name: 'Held' };
    useUnsavedPapers.setState({ papers: [held] });
    stop = startCloseGuard(f.bridge, store);
    await tick();
    f.request();
    closeWithoutSaving();
    expect(useUnsavedPapers.getState().papers).toEqual([held]);
    expect(useCloseDialog.getState()).toMatchObject({ step: 'asking', name: 'Held' });
    expect(f.calls).not.toContain('close');
    closeWithoutSaving();
    expect(useUnsavedPapers.getState().papers).toEqual([]);
    expect(f.calls.at(-1)).toBe('close');
  });
});

describe('typing while the last changes are sent', () => {
  it('is asked about before the app closes, with or without the dialog first', async () => {
    for (const first of ['clean', 'dirty'] as const) {
      const f = fakeBridge();
      const s = fakeStore(first === 'dirty');
      const sync = {
        waiting: () => true,
        subscribe: () => () => undefined,
        send: async () => s.set({ dirty: true, worksheet: { ...s.store.getState().worksheet, name: 'Typed meanwhile' } }),
      };
      const end = startCloseGuard(f.bridge, s.store, sync);
      await tick();
      f.request();
      if (first === 'dirty') await saveAndClose(async () => s.set({ dirty: false }));
      await tick();
      expect(useCloseDialog.getState()).toMatchObject({ step: 'asking', name: 'Typed meanwhile' });
      expect(f.calls).not.toContain('close');
      end();
    }
  });
});
