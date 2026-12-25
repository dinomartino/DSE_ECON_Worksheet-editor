import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import { documentName } from '@/model/text';
import type { Worksheet } from '@/model/types';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import { isDesktop } from '@/platform';
import { dismiss, notify } from '@/store/notices';
import { useUnsavedPapers } from '@/store/unsavedPapers';
import { useWorksheetStore } from '@/store/worksheetStore';
import { SYNC_MESSAGES } from '@/sync/messages';
import { subscribeSyncView, syncView } from '@/sync/syncView';

/**
 * Save before closing, desktop (k-0831, user u-bq08: "make it like Word"). Closing the window
 * or ⌘Q with unsaved edits shows Save / Don't Save / Cancel (`SaveBeforeClose.tsx`); with
 * everything saved the app closes without a dialog.
 *
 * Rust holds the close (`src-tauri/src/close_guard.rs`, which also explains why ⌘Q needs our own
 * menu item on macOS). This side:
 * - tells Rust whether the paper has unsaved edits, on every change of `dirty`, so Rust lets a
 *   close go through at once when nothing is unsaved, even if this page is stuck;
 * - answers each `econ://close-requested`: acknowledges at once (else Rust closes after 3 s),
 *   then closes if the edits landed meanwhile, or asks the teacher;
 * - Save waits for the write (`flushBeforeLeaving`), at most `SAVE_CAP_MS`; a failed or slow
 *   save keeps the app open and says so. Don't Save marks the paper clean first, so the save on
 *   hiding the window (`saveOnLeave.ts`) doesn't write the edits the teacher chose to drop.
 *
 * Tauri is loaded with `import()` inside `tauriCloseBridge` only: a static import would put it
 * in the web bundle.
 */

/** What the page and Rust say to each other (faked in tests). */
export interface CloseBridge {
  setUnsaved(unsaved: boolean): Promise<void>;
  ack(): Promise<void>;
  /** `true`: the app ends (Save landed, or Don't Save). `false`: Cancel, it stays open. */
  answer(close: boolean): Promise<void>;
  /** Each close or quit request Rust held. Resolves to the unsubscribe. */
  onRequest(listener: () => void): Promise<() => void>;
}

export const CLOSE_EVENT = 'econ://close-requested';

/** The longest Save waits for the write before saying it couldn't save. */
export const SAVE_CAP_MS = 10_000;

export async function tauriCloseBridge(): Promise<CloseBridge> {
  const { invoke } = await import('@tauri-apps/api/core');
  const { listen } = await import('@tauri-apps/api/event');
  return {
    setUnsaved: (unsaved) => invoke('close_guard_set', { unsaved }),
    ack: () => invoke('close_guard_ack'),
    answer: (close) => invoke('close_guard_answer', { close }),
    onRequest: (listener) => listen(CLOSE_EVENT, () => listener()),
  };
}

export type CloseStep = 'closed' | 'asking' | 'saving' | 'failed';

/** The dialog's state; `name` is the paper's name, `undefined` for an unnamed one. */
export const useCloseDialog = create<{ step: CloseStep; name?: string }>(() => ({ step: 'closed' }));

/** What the guard reads of the editor's store. */
interface GuardState {
  dirty: boolean;
  readOnly: boolean;
  worksheet: Worksheet;
}
export interface GuardStore {
  getState(): GuardState;
  subscribe(listener: (state: GuardState) => void): () => void;
  setState(patch: { dirty: false }): void;
}

/**
 * What closing the app could lose: the open paper's unsaved edits, only while the editor shows
 * it (the store keeps the last paper after going home, and asking about that one wrote an old copy
 * over a newer), and any paper held because its save failed (`unsavedPapers.ts`).
 */
export function closingStore(isEditorOpen: () => boolean): GuardStore {
  const getState = (): GuardState => {
    const { dirty, readOnly, worksheet } = useWorksheetStore.getState();
    if (dirty && !readOnly && isEditorOpen()) return { dirty, readOnly, worksheet };
    const [held] = useUnsavedPapers.getState().papers;
    return held ? { dirty: true, readOnly: false, worksheet: held } : { dirty: false, readOnly, worksheet };
  };
  return {
    getState,
    subscribe: (listener) => {
      const tell = () => listener(getState());
      const stops = [useWorksheetStore.subscribe(tell), useUnsavedPapers.subscribe(tell)];
      return () => stops.forEach((stop) => stop());
    },
    // Only the paper `getState` names: the next one, if any, is asked about in turn.
    setState: (patch) => {
      const named = getState().worksheet;
      if (useWorksheetStore.getState().worksheet === named) useWorksheetStore.setState(patch);
      else useUnsavedPapers.setState({ papers: useUnsavedPapers.getState().papers.filter((paper) => paper !== named) });
    },
  };
}

/** The longest closing waits for the last changes to reach the shared copy. They are saved here either way. */
export const SEND_CAP_MS = 4000;

/** Sync's side of closing: whether something saved here still waits to be sent, and sending it. */
export interface PendingSync {
  waiting(): boolean;
  subscribe(listener: () => void): () => void;
  send(): Promise<void>;
}

/** The app's: `syncView.unsent`; the controller is loaded already whenever that is true. */
export function appPendingSync(): PendingSync {
  return {
    waiting: () => syncView().unsent === true,
    subscribe: subscribeSyncView,
    async send() {
      const text = resolveMessages(SYNC_MESSAGES, uiLanguage());
      const note = setTimeout(() => notify({ id: 'sync-sending-last', tone: 'info', body: text.sendingLast }), 300);
      try {
        await (await import('@/sync/librarySync')).sendPendingSync(SEND_CAP_MS);
      } finally {
        clearTimeout(note);
        dismiss('sync-sending-last');
      }
    },
  };
}

const NOTHING_PENDING: PendingSync = { waiting: () => false, subscribe: () => () => undefined, send: async () => undefined };

let active: { bridge: CloseBridge; store: GuardStore; sync: PendingSync } | undefined;

const unsaved = (state: GuardState) => state.dirty && !state.readOnly;

/** Follow the store and answer Rust until the returned function is called. */
export function startCloseGuard(bridge: CloseBridge, store: GuardStore = useWorksheetStore, sync: PendingSync = NOTHING_PENDING): () => void {
  active = { bridge, store, sync };
  // Rust holds a close for either: edits not saved, or saved ones on their way to the shared copy.
  let told = unsaved(store.getState()) || sync.waiting();
  void bridge.setUnsaved(told).catch(() => undefined);
  const tell = () => {
    const now = unsaved(store.getState()) || sync.waiting();
    if (now === told) return;
    told = now;
    void bridge.setUnsaved(now).catch(() => undefined);
  };
  const stops = [store.subscribe(tell), sync.subscribe(tell)];

  let stopListening: (() => void) | undefined;
  let stopped = false;
  const ask = () => useCloseDialog.setState({ step: 'asking', name: documentName(store.getState().worksheet) });
  void bridge
    .onRequest(() => {
      void bridge.ack().catch(() => undefined);
      if (!unsaved(store.getState())) {
        // The window can still be typed in while the last changes are sent: asked about like any other edit.
        if (sync.waiting())
          void sendLast(sync)
            .then(() => {
              if (!unsaved(store.getState())) return bridge.answer(true);
              if (useCloseDialog.getState().step === 'closed') ask();
            })
            .catch(() => undefined);
        else void bridge.answer(true).catch(() => undefined);
        return;
      }
      // A second ⌘Q while the dialog is open: it is already asking.
      if (useCloseDialog.getState().step !== 'closed') return;
      ask();
    })
    .then((stop) => {
      if (stopped) stop();
      else stopListening = stop;
    })
    .catch(() => undefined);

  return () => {
    stopped = true;
    stops.forEach((stop) => stop());
    stopListening?.();
    if (active?.bridge === bridge) active = undefined;
    useCloseDialog.setState({ step: 'closed', name: undefined });
    void bridge.setUnsaved(false).catch(() => undefined);
  };
}

function withCap<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('save took too long')), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** What is saved goes to the shared copy first, for a few seconds at most; closing never depends on it. */
async function sendLast(sync: PendingSync): Promise<void> {
  if (!sync.waiting()) return;
  await withCap(sync.send(), SEND_CAP_MS + 500).catch(() => undefined);
}

/** Save: write the paper (waiting, capped), then close. A failed or slow write stays open. */
export async function saveAndClose(flush: () => Promise<void>, capMs = SAVE_CAP_MS): Promise<void> {
  const current = active;
  if (!current || useCloseDialog.getState().step === 'saving') return;
  useCloseDialog.setState({ step: 'saving' });
  try {
    await withCap(flush(), capMs);
  } catch {
    useCloseDialog.setState({ step: 'failed' });
    return;
  }
  const written = current.store.getState().worksheet;
  await sendLast(current.sync);
  // Edited while the last changes were sent.
  const now = current.store.getState();
  if (now.worksheet !== written && unsaved(now)) {
    useCloseDialog.setState({ step: 'asking', name: documentName(now.worksheet) });
    return;
  }
  await current.bridge.answer(true).catch(() => useCloseDialog.setState({ step: 'failed' }));
}

/** Don't Save: drop the unsaved edits (marked clean, so nothing writes them on the way out) and close. */
export function closeWithoutSaving(): void {
  const current = active;
  if (!current || useCloseDialog.getState().step === 'saving') return;
  current.store.setState({ dirty: false });
  const next = current.store.getState();
  if (unsaved(next)) {
    useCloseDialog.setState({ step: 'asking', name: documentName(next.worksheet) });
    return;
  }
  void current.bridge.answer(true).catch(() => undefined);
}

/** Cancel (or Esc): stay in the app, edits as they were. */
export function cancelClose(): void {
  const current = active;
  if (!current || useCloseDialog.getState().step === 'saving') return;
  useCloseDialog.setState({ step: 'closed', name: undefined });
  void current.bridge.answer(false).catch(() => undefined);
}

/** Start the guard in the desktop app (`EditorHost`); nothing on the web. */
export function useCloseGuard(isEditorOpen: () => boolean): void {
  // The latest one, so the guard is not restarted by a render.
  const isOpen = useRef(isEditorOpen);
  useEffect(() => {
    if (!isDesktop()) return;
    let stop: (() => void) | undefined;
    let left = false;
    void tauriCloseBridge()
      .then((bridge) => {
        if (!left) stop = startCloseGuard(bridge, closingStore(() => isOpen.current()), appPendingSync());
      })
      .catch(() => undefined);
    return () => {
      left = true;
      stop?.();
    };
  }, []);
}
