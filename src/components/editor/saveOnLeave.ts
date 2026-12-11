import type { Worksheet } from '@/model/types';
import { worksheetStore } from '@/storage';
import { useWorksheetStore } from '@/store/worksheetStore';

/**
 * Leaving the page saves the paper (k-0831, audit `SAVE-AUDIT.md` fixes 1 and 4).
 *
 * Autosave waits for a 1.2 s pause in editing, and a closed tab never ran that timer: a
 * teacher who closed without ⌘S lost everything since the last pause, unwarned. Now:
 *
 * - **Hidden or closed** (`visibilitychange` → hidden, `pagehide`): unsaved edits are written
 *   at once, the same write as autosave and ⌘S. On the web that write is `localStorage`,
 *   synchronous, so it is stored before the page goes. This covers a tab switch, a closed
 *   tab or window, a quit browser, and an iPhone or iPad going home or to the app switcher
 *   (iOS shows no `beforeunload`, and may never wake a suspended page again). On desktop
 *   the write starts when the window is hidden; closing or quitting with unsaved edits asks
 *   Save / Don't Save / Cancel first (`src/desktop/closeGuard.ts`).
 * - **Web: the browser's leave prompt whenever the paper has unsaved edits** (user u-bq08: "make
 *   it like Word"). `beforeunload` still writes first, so choosing Leave keeps the edits too.
 *   Browsers show only their own generic words ("Leave site? Changes you made may not be
 *   saved.") with Leave / Cancel; a page can't name the paper or offer a Save button. The
 *   listener is attached only while something is unsaved: a `beforeunload` listener can keep
 *   a page out of the back/forward cache. The desktop app asks its own Save / Don't Save /
 *   Cancel instead (`src/desktop/closeGuard.ts`).
 *
 * The browser writes the text of the prompt; there is no string of ours to translate.
 */

/** What leaving reads of the editor's store (`useWorksheetStore`). */
interface LeaveState {
  dirty: boolean;
  readOnly: boolean;
  worksheet: Worksheet;
  forSave: (worksheet: Worksheet) => Worksheet;
  markSaved: () => void;
}

export interface LeaveStore {
  getState(): LeaveState;
  subscribe(listener: (state: LeaveState) => void): () => void;
}

export interface SaveOnLeaveOptions {
  /** The editor's store. */
  store?: LeaveStore;
  /** The write (the app's `worksheetStore`). */
  save?: (worksheet: Worksheet) => Promise<void>;
  /** The browser's leave prompt while the paper has unsaved edits (web). */
  prompt?: boolean;
}

/**
 * Start writing the open paper if it has unsaved edits, as autosave does: with its origin
 * id (k-0558), marked clean only if nothing changed during the write, a failed write left
 * unsaved (the status then says "Not saved yet"). Returns the value being written.
 */
export function writeUnsaved(
  store: LeaveStore = useWorksheetStore,
  save: (worksheet: Worksheet) => Promise<void> = (worksheet) => worksheetStore.save(worksheet),
): Worksheet | undefined {
  const state = store.getState();
  if (!state.dirty || state.readOnly) return undefined;
  const written = state.forSave(state.worksheet);
  save(written).then(
    () => {
      const now = store.getState();
      if (now.worksheet === written) now.markSaved();
    },
    () => undefined,
  );
  return written;
}

/** Listen on `win` and `doc` until the returned function is called. */
export function attachSaveOnLeave(
  win: Pick<Window, 'addEventListener' | 'removeEventListener'>,
  doc: Pick<Document, 'addEventListener' | 'removeEventListener' | 'visibilityState'>,
  {
    store = useWorksheetStore,
    save = (worksheet) => worksheetStore.save(worksheet),
    prompt = false,
  }: SaveOnLeaveOptions = {},
): () => void {
  const write = () => writeUnsaved(store, save);
  const onVisibility = () => {
    if (doc.visibilityState === 'hidden') write();
  };
  const onPageHide = () => void write();
  const onBeforeUnload = (event: BeforeUnloadEvent) => {
    if (!write()) return;
    event.preventDefault();
    // Chrome before 119 and older Safari show the prompt only for a set `returnValue`.
    event.returnValue = '';
  };

  doc.addEventListener('visibilitychange', onVisibility);
  win.addEventListener('pagehide', onPageHide);

  let warning = false;
  const follow = (dirty: boolean) => {
    if (dirty === warning) return;
    warning = dirty;
    if (dirty) win.addEventListener('beforeunload', onBeforeUnload);
    else win.removeEventListener('beforeunload', onBeforeUnload);
  };
  const unsubscribe = prompt ? store.subscribe((state) => follow(state.dirty && !state.readOnly)) : undefined;
  if (prompt) follow(store.getState().dirty && !store.getState().readOnly);

  return () => {
    doc.removeEventListener('visibilitychange', onVisibility);
    win.removeEventListener('pagehide', onPageHide);
    unsubscribe?.();
    follow(false);
  };
}
