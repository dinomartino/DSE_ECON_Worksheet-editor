'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type UIEvent } from 'react';
import { UpdateBanner } from '@/components/editor/UpdateBanner';
import { AppSettingsHost } from '@/components/settings/AppSettingsHost';
import { NoticeLayer } from '@/components/ui/NoticeLayer';
import { startLightFallbackNotice } from '@/components/ai/lightFallbackNotice';
import { setBeforeRestart } from '@/desktop/updateStore';
import { useCloseGuard } from '@/desktop/closeGuard';
import { SaveBeforeClose } from '@/components/editor/SaveBeforeClose';
import { useBankReturn, useKeptTarget } from '@/components/bank/page/bankReturn';
import { StartScreen } from '@/components/start/StartScreen';
import type { LanguageMode, Worksheet } from '@/model/types';
import { isDesktop } from '@/platform';
import { guardStrayFileDrops } from '@/platform/fileDropGuard';
import { NewerDocumentError, stringifyWorksheet, updateFolders, worksheetStore, type WorksheetStore } from '@/storage';
import { moveToFolder } from '@/storage/folders';
import type { LibraryAccess } from '@/mcp/types';
import { setSyncPause, whileLeaving, whileSyncPaused } from '@/sync/syncPause';
import { ENCRYPTED_CLOUD_ENABLED } from '@/encryptedCloud/flag';
import { useWorksheetStore } from '@/store/worksheetStore';
import { MCP_ENABLED } from '@/mcp/flag';
import { settleAiRun } from '@/assist/runStore';
import { PaperCrashBoundary } from '@/components/editor/PaperCrashScreen';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage, useMessages } from '@/i18n/language';
import { newId } from '@/model/factories';
import { documentName } from '@/model/text';
import { dismiss, notify } from '@/store/notices';
import { keepUnsaved, takeUnsaved, useUnsavedPapers, writeUnsavedPapers } from '@/store/unsavedPapers';
import { HOST_MESSAGES } from './messages';

const HELD_NOTICE = 'paper-not-saved';
const STAY_NOTICE = 'paper-stays-open';

/**
 * Client-only host for the editor.
 *
 * The editor's initial state is a blank worksheet built by the factories, whose ids
 * come from `nanoid()` — so the server and the client each generate a *different*
 * document, React reports a hydration mismatch and then discards the server tree and
 * re-renders the entire editor. Seeding those ids to make the two agree would be the
 * wrong fix: this page has nothing worth server-rendering. It reads saved worksheets
 * from localStorage on mount, builds its .docx in the browser, and prints its PDF
 * through the browser's own engine.
 *
 * `ssr: false` therefore states the truth about the page rather than papering over a
 * symptom. It skips prerendering, not the static export target — no server runtime is
 * introduced, so the Vercel static deploy is unaffected.
 *
 * `ssr: false` is only legal from a Client Component in the App Router, which is why
 * this thin wrapper exists rather than the call living in `page.tsx`.
 */
const EditorApp = dynamic(
  () => import('@/components/EditorApp').then((m) => m.EditorApp),
  { ssr: false },
);

/**
 * Save the open document before the editor unmounts: autosave's 1.2s debounce dies with
 * `EditorApp`. By **value**, as `open` does, and awaited, so the start screen reads the
 * new summary. Only a value that was itself written is marked clean — typing, or a
 * document swapped in, during the write is saved in turn. Leaving clean means nothing
 * writes the document back if it is then trashed. Rejects on a failed write, so the
 * caller stays in the editor.
 */
export async function flushBeforeLeaving(save = (w: Worksheet) => worksheetStore.save(w)): Promise<void> {
  for (let state = useWorksheetStore.getState(); state.dirty; state = useWorksheetStore.getState()) {
    // With its origin id, as every editor save (k-0558).
    const written = state.forSave(state.worksheet);
    await save(written);
    if (useWorksheetStore.getState().worksheet === written) state.markSaved();
  }
}

/**
 * Leaving a paper that can't be shown. An edit may be what stopped the page, so unsaved edits never go
 * over the stored version, the last good one: they are saved as a paper of their own, or held when
 * that fails. Returns the paper's name when it made a copy.
 */
export async function leaveCrashed(save = (w: Worksheet) => worksheetStore.save(w)): Promise<string | undefined> {
  const { dirty, readOnly, worksheet, forSave } = useWorksheetStore.getState();
  if (!dirty || readOnly) return undefined;
  const m = resolveMessages(HOST_MESSAGES, uiLanguage());
  const name = documentName(worksheet) ?? m.keptUntitled;
  const copy = { ...forSave(worksheet), id: newId(), name: m.keptAsCopy(name) };
  useWorksheetStore.setState({ dirty: false });
  await save(copy).catch(() => keepUnsaved(copy));
  return name;
}

/** The store's `clear`; on desktop through sync, which forgets the folder's base first. */
async function clearStore(): Promise<void> {
  if (!isDesktop()) return worksheetStore.clear();
  const { clearSavedLibrary } = await import('@/sync/librarySync');
  return clearSavedLibrary(() => worksheetStore.clear());
}

/**
 * "Clear saved documents": the open document goes with the rest. Marked clean *before*
 * the clear, so neither a due autosave nor a flush writes it back; the caller then
 * leaves without `flushBeforeLeaving`. A failed clear restores `dirty`.
 */
export async function clearSavedDocuments(clear = clearStore): Promise<void> {
  const { dirty } = useWorksheetStore.getState();
  useWorksheetStore.setState({ dirty: false });
  try {
    await clear();
  } catch (error) {
    if (dirty) useWorksheetStore.setState({ dirty: true });
    throw error;
  }
}

/**
 * The writes an open makes, with sync held (`whileSyncPaused`): the outgoing document's unsaved
 * edits, by value, then the incoming document, so one created and left alone is in the list.
 * The incoming save is skipped when it is stored as it is (a saved document reopened), or when
 * it is stored and the editor no longer shows this value of it: sync took a newer version in
 * just before, or an edit began (autosave writes that). Writing it then would put the
 * old version back over the new, and the next run would upload it.
 */
export async function saveOnOpen(
  incoming: Worksheet,
  outgoing: Worksheet | undefined,
  store: Pick<WorksheetStore, 'load' | 'save'> = worksheetStore,
): Promise<void> {
  return whileSyncPaused(async () => {
    let failed: { error: unknown } | undefined;
    if (outgoing) {
      await store.save(outgoing).catch((error: unknown) => {
        failed = { error };
        // It is out of the editor already: held, and said, until it can be written.
        keepUnsaved(outgoing);
      });
    }
    const stored = await store.load(incoming.id).catch(() => undefined);
    const shown = useWorksheetStore.getState().worksheet;
    const current =
      !stored ||
      (stringifyWorksheet(stored) !== stringifyWorksheet(incoming) && (shown.id !== incoming.id || shown === incoming));
    if (current) {
      await store.save(incoming).catch((error: unknown) => {
        // A newer build's document already stored is shown read-only, never rewritten.
        if (error instanceof NewerDocumentError) return;
        // Still on screen and stored nowhere: unsaved, so autosave tries again and closing asks.
        if (useWorksheetStore.getState().worksheet === incoming) useWorksheetStore.setState({ dirty: true });
        throw error;
      });
    }
    if (failed) throw failed.error;
  });
}

/**
 * Swap `worksheet` into the editor and write what the open writes (`saveOnOpen`). `markOpen`
 * runs before the swap: from then on sync's guard treats it as the open document, so a
 * download of it is taken in rather than saved over (`src/sync/openEditor.ts`).
 */
export function openDocument(
  worksheet: Worksheet,
  editorShown: boolean,
  markOpen: () => void,
  store?: Pick<WorksheetStore, 'load' | 'save'>,
): Promise<void> {
  const outgoing = useWorksheetStore.getState();
  const unsaved = editorShown && outgoing.dirty ? outgoing.worksheet : undefined;
  const swap = () => {
    markOpen();
    outgoing.replaceWorksheet(worksheet);
    // Its last edits never reached the disk: they are what opens (`unsavedPapers.ts`).
    const held = takeUnsaved(worksheet.id);
    if (held) {
      outgoing.replaceWorksheet(held);
      useWorksheetStore.setState({ dirty: true });
      return saveOnOpen(held, unsaved, store);
    }
    return saveOnOpen(worksheet, unsaved, store);
  };
  // Its edits are out of the editor before they are written: sync still leaves that paper alone.
  return unsaved ? whileLeaving(unsaved.id, swap) : swap();
}

/**
 * Start screen or editor — the one place that decides which.
 *
 * The gate lives *outside* the editor rather than as an overlay inside it, because the
 * editor is expensive and its whole reason to exist is a document to work on: mounting
 * it behind the screen would run the paginator over a blank worksheet nobody asked for,
 * and — since the preview measures real boxes — would do it on every visit to the file
 * list.
 *
 * `chosen` is deliberately **session state, not a stored preference**. It answers "has
 * a document been picked in this tab", which is exactly the question, and it resets on
 * reload — so opening the app always starts at the list. The alternative, reopening the
 * most recently saved document automatically, is what this screen replaces: it made
 * every worksheet but the newest unreachable, and it meant the app decided what you
 * were working on before you did.
 *
 * Leaving the editor clears `chosen` too: the start screen is one home page, never a
 * detour with a way back to the document just left.
 */
const noSubscribe = () => () => {};

/**
 * The window's height. `100dvh` is the part a browser actually shows: in an iPhone's Safari tab
 * `100vh` is the height with the toolbars hidden, taller than the window while they show, so the
 * window scrolled by the difference (u-jngs). Elsewhere (the desktop app, the home-screen app,
 * the iPad) the two are equal. `100vh` stays for engines without `dvh` (macOS 12.0–12.2).
 */
const APP_HEIGHT = 'h-screen supports-[height:100dvh]:h-dvh';

/**
 * The shell is never scrolled, by anyone (k-0930). `overflow: hidden` still makes it a scroll
 * box that code can move: a `scrollIntoView({ block: 'center' })` on the page (`Preview.tsx`'s
 * selected question) scrolled it by the gap between the paper column's middle and the
 * window's whenever anything poked out below it, half the top bar went off the top, and no
 * trackpad could bring it back. `overflow: clip` (Safari 16+, every Chromium we ship) clips the
 * same without being a scroll box; on an older WebKit it stays `hidden`, and this puts it back.
 */
function keepShellUnscrolled(event: UIEvent<HTMLDivElement>) {
  const shell = event.currentTarget;
  if (shell.scrollTop !== 0 || shell.scrollLeft !== 0) shell.scrollTo(0, 0);
}

export function EditorHost() {
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  const [chosen, setChosen] = useState(false);

  // Sync's open-editor guard reads it outside React (`src/sync/openEditor.ts`).
  const editorOpen = useRef(false);
  const openRef = useRef<(worksheet: Worksheet, language?: LanguageMode) => Promise<void>>(async () => {});
  useEffect(() => {
    editorOpen.current = chosen;
  }, [chosen]);

  // A file dropped where nothing takes it must not navigate the window to the file; the
  // desktop shell no longer swallows it (`platform/fileDropGuard.ts`).
  useEffect(() => guardStrayFileDrops(), []);

  // Own Gemini key: Google refused Flash-Lite for a simple job, which ran on the chosen model (u-zso2).
  useEffect(() => startLightFallbackNotice(), []);

  // Library folder sync: desktop only, and only once a folder is chosen (`librarySync.ts`).
  useEffect(() => {
    if (!isDesktop()) return;
    let stop: (() => void) | undefined;
    let left = false;
    void import('@/sync/librarySync')
      .then(({ startLibrarySync, librarySync }) => {
        if (left) return;
        stop = startLibrarySync({
          isEditorOpen: () => editorOpen.current,
          // Encrypted cloud kept on this computer (develop builds only, k-0857; u-y26t: not in 1.0.0).
          // A release or main build also points the import at an empty stub (next.config.ts).
          ...(ENCRYPTED_CLOUD_ENABLED
            ? {
                cloud: () =>
                  import('@/encryptedCloud/controller').then(({ keptCloudTarget, scheduleCloudChecks }) => {
                    scheduleCloudChecks();
                    return keptCloudTarget();
                  }),
              }
            : {}),
        });
        setSyncPause(librarySync);
      })
      // No sync this session; the library itself is untouched.
      .catch(() => undefined);
    return () => {
      left = true;
      setSyncPause(undefined);
      stop?.();
    };
  }, []);

  // The teacher's own AI app (k-0759): desktop, develop builds, and only while its Settings
  // switch is on (`mcp/host.ts`). Tools act on the open paper, so they read `editorOpen`; the
  // home page's list, open and create reach them as `library` (u-i01z: the AI opens or makes
  // the paper itself, the way the teacher's click would, through `openRef`).
  useEffect(() => {
    if (!isDesktop() || !MCP_ENABLED) return;
    let stop: (() => void) | undefined;
    let left = false;
    const library: LibraryAccess = {
      list: async () => {
        const [rows, folders] = await Promise.all([worksheetStore.list(), worksheetStore.readFolders()]);
        return { rows, folders };
      },
      // Read and opened with sync held, as the home page's own open (`StartScreen.openSaved`).
      open: (id) =>
        whileSyncPaused(async () => {
          const loaded = await worksheetStore.load(id).catch(() => 'unreadable' as const);
          if (!loaded) return 'missing' as const;
          if (loaded === 'unreadable') return loaded;
          await openRef.current(loaded);
          return 'opened' as const;
        }),
      // As New worksheet does: filed first, a set's blank partner saved before the paper opens.
      create: async (paper, { partner, folderId, language }) => {
        if (folderId) {
          const ids = partner ? [paper.id, partner.id] : [paper.id];
          await updateFolders(worksheetStore, (state) => moveToFolder(state, ids, folderId)).catch(() => undefined);
        }
        if (partner) await worksheetStore.save(partner);
        await openRef.current(paper, language);
      },
    };
    void import('@/mcp/desktopHost')
      .then(({ startDesktopMcpHost }) => {
        if (left) return;
        stop = startDesktopMcpHost({ isEditorOpen: () => editorOpen.current, library });
      })
      .catch(() => undefined);
    return () => {
      left = true;
      stop?.();
    };
  }, []);

  // Everything closing or restarting would lose. A paper no longer in the editor is not written
  // again: what is stored may be newer than the copy the store still holds.
  const saveEverything = useCallback(async () => {
    if (editorOpen.current) await flushBeforeLeaving();
    await writeUnsavedPapers((paper) => worksheetStore.save(paper));
  }, []);

  // Desktop: closing or quitting with unsaved edits asks Save / Don't Save / Cancel (k-0831).
  useCloseGuard(() => editorOpen.current);

  // Restarting into an update kills the autosave debounce; write pending edits first.
  useEffect(
    () =>
      // As leaving does: what is typed during the write is written too, never marked saved unwritten.
      setBeforeRestart(() => saveEverything()),
    [saveEverything],
  );

  // A paper opened over one whose save failed: say so, with the way back to it.
  const m = useMessages(HOST_MESSAGES);
  const held = useUnsavedPapers((s) => s.papers);
  useEffect(() => {
    if (held.length === 0) {
      dismiss(HELD_NOTICE);
      return;
    }
    const paper = held[held.length - 1];
    const name = documentName(paper) ?? m.keptUntitled;
    notify({
      id: HELD_NOTICE,
      tone: 'error',
      body: m.keptUnsaved(name),
      dismissible: false,
      actions: [
        {
          label: m.keptRetry,
          primary: true,
          keepOpen: true,
          run: () =>
            void writeUnsavedPapers((w) => worksheetStore.save(w)).then(
              () => notify({ tone: 'success', body: m.keptSaved(name) }),
              () => undefined,
            ),
        },
        { label: m.keptOpen, keepOpen: true, run: () => void openRef.current(paper).catch(() => undefined) },
      ],
    });
  }, [held, m]);
  // "It stays open" is over once the paper is saved, or another one is on screen.
  useEffect(
    () =>
      useWorksheetStore.subscribe((now, before) => {
        if (before.dirty && !now.dirty) dismiss(STAY_NOTICE);
      }),
    [],
  );
  // Web: closing the tab would lose it (the desktop app asks through the close guard).
  useEffect(() => {
    if (held.length === 0 || isDesktop()) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [held]);

  const setMode = useWorksheetStore((s) => s.setMode);
  const openPaperId = useWorksheetStore((s) => s.worksheet.id);

  const cameFromBank = useBankReturn((s) => s.saved !== null);
  /** Before the editor goes: an AI run hands in what it has, then the paper is saved. False, and said, when it can't be: it stays open. */
  const leavePaper = async (): Promise<boolean> => {
    await settleAiRun();
    try {
      await flushBeforeLeaving();
      return true;
    } catch {
      const name = documentName(useWorksheetStore.getState().worksheet) ?? m.keptUntitled;
      notify({ id: STAY_NOTICE, tone: 'error', body: m.staysOpen(name) });
      return false;
    }
  };
  const leave = async () => {
    if (!(await leavePaper())) return;
    // Home the normal way forgets where the bank was.
    useBankReturn.getState().clear();
    setChosen(false);
  };
  const leaveCrashScreen = async () => {
    await settleAiRun().catch(() => undefined);
    const copied = await leaveCrashed();
    if (copied) notify({ tone: 'info', body: m.crashedCopy(copied) });
    useBankReturn.getState().clear();
    setChosen(false);
  };
  // Back to the question bank: same flush, and the bank reads where it left off.
  const backToBank = async () => {
    if (!(await leavePaper())) return;
    setChosen(false);
  };
  // The one leave that must not flush: the document on screen was just deleted.
  const clearAndLeave = async () => {
    await clearSavedDocuments();
    useBankReturn.getState().clear();
    setChosen(false);
  };

  const open = (worksheet: Worksheet, language?: LanguageMode): Promise<void> => {
    // Any open forgets the way back and the kept Add-to target; the bank's "open in
    // worksheet" sets both again after.
    useBankReturn.getState().clear();
    useKeptTarget.getState().forget();
    /*
     * Flush the outgoing document, for the reason above — but by **value**, not through
     * `store.save()`, which saves `getState().worksheet`: swapped by the time the write
     * runs, so the outgoing document would be skipped and the incoming one written twice.
     *
     * Then save the incoming document immediately, before a single edit:
     * `replaceWorksheet` marks the store clean and autosave only fires on `dirty`, so a
     * worksheet created and left alone was never written anywhere ("the app lost my
     * work", reachable in about four seconds). The list must never miss a document the
     * teacher has seen on screen. Both writes run with sync held (`saveOnOpen`).
     */
    // The ref, not `chosen`: an import notice's Open runs this from the editor through the
    // start screen's (stale) closure, and the outgoing edits must still be flushed.
    const written = openDocument(worksheet, editorOpen.current, () => {
      editorOpen.current = true;
    });
    // Only a new document (the form, or the 題庫's picks) reports a language; opening a
    // saved worksheet leaves the current view mode alone, since the document stores none.
    if (language) setMode({ language });
    setChosen(true);
    return written;
  };
  // The AI app's open (`library` above) always reaches the latest render's `open`.
  useEffect(() => {
    openRef.current = open;
  });

  // The start screen reads the platform and localStorage while rendering, which the
  // static prerender (a web build, no storage) cannot know — so it renders only on the
  // client. Hydrating it against the prerender made the desktop app rebuild the tree.
  // `data-app-booting` tells the launch splash the start screen is not up yet.
  if (!hydrated) return <div data-app-booting className={`${APP_HEIGHT} bg-desk`} />;

  // The shell fills the window and never scrolls; its panes do. Print keeps its old overflow.
  // `relative` makes it the containing block of every `absolute` element inside with no nearer
  // positioned ancestor (a screen-reader label, `sr-only`, in a long chat): otherwise its
  // `overflow: hidden` does not clip them, they keep their unscrolled place far below the window
  // and the window itself scrolls past the app (u-jngs). It is the window's box, so nothing
  // moves. Print keeps it static, as before. It clips without being a scroll box where the
  // engine can, and snaps back where it cannot (`keepShellUnscrolled`, k-0930).
  return (
    <div data-app-shell className={`relative flex ${APP_HEIGHT} flex-col overflow-hidden supports-[overflow:clip]:overflow-clip print:static print:overflow-visible`} onScroll={keepShellUnscrolled}>
      {/* Raises the desktop "update ready" notice; draws nothing itself. */}
      <UpdateBanner />
      {/* App Settings: the start screen and the editor both reach it. */}
      <AppSettingsHost />
      {/* Desktop: Save / Don't Save / Cancel on closing with unsaved edits; draws nothing otherwise. */}
      <SaveBeforeClose flush={saveEverything} />
      <div className="min-h-0 flex-1">
        {!chosen ? (
          <StartScreen onOpen={open} />
        ) : (
          <PaperCrashBoundary paperId={openPaperId} onHome={() => void leaveCrashScreen()}>
            <EditorApp onOpenFiles={() => void leave()} onBackToBank={cameFromBank ? () => void backToBank() : undefined} onClearAll={clearAndLeave} onOpenDocument={open} />
          </PaperCrashBoundary>
        )}
      </div>
      {/* The one app notice stack: start screen, 題庫, Graphs and the editor all share it. */}
      <NoticeLayer />
    </div>
  );
}
