import { useNoticeStore, type Notice } from '@/store/notices';
import { useWorksheetStore } from '@/store/worksheetStore';
import { describeError, devLog, recordDev, setRecording, summariseArgs } from './log';

/**
 * Start the dev action log (u-tu9w), once, in a develop build only (the caller checks
 * `devReportAvailable`). It listens, and changes nothing the app does:
 *
 * - every worksheet-store action, by name with a short summary of its arguments; only the
 *   outermost call is a line (an action that calls `commit` is one line, not two);
 * - errors: `window` error and unhandled rejection, `console.error` / `console.warn`;
 * - every notice the app raises (its tone and words: a failed export says so here).
 *
 * ⌘K commands, menu picks and failed exports add their own lines through `recordDev`.
 * Returns the undo (for tests).
 */

/** Store members that only read, or run on every render: not actions a person took. */
const NOT_ACTIONS = new Set(['canUndo', 'canRedo', 'forSave', 'ensureOrigin']);

let uninstall: (() => void) | undefined;

export function installDevLog(): () => void {
  if (uninstall) return uninstall;
  const undo: Array<() => void> = [];
  try {
    devLog();
    setRecording(true);
    undo.push(() => setRecording(false));
    undo.push(wrapStoreActions());
    undo.push(listenForErrors());
    undo.push(watchNotices());
    recordDev('info', 'log started');
  } catch {
    // A log that cannot start is no log; the app goes on.
  }
  uninstall = () => {
    for (const each of undo.reverse()) {
      try {
        each();
      } catch {
        // Never into the app.
      }
    }
    uninstall = undefined;
  };
  return uninstall;
}

function wrapStoreActions(): () => void {
  const state = useWorksheetStore.getState() as unknown as Record<string, unknown>;
  const originals: Record<string, unknown> = {};
  const wrapped: Record<string, unknown> = {};
  let depth = 0;
  for (const [name, value] of Object.entries(state)) {
    if (typeof value !== 'function' || NOT_ACTIONS.has(name)) continue;
    const original = value as (...args: unknown[]) => unknown;
    originals[name] = original;
    wrapped[name] = (...args: unknown[]) => {
      if (depth === 0) recordDev('action', name, safeArgs(args));
      depth += 1;
      try {
        return original(...args);
      } catch (cause) {
        if (depth === 1) recordDev('error', `action ${name}`, cause);
        throw cause;
      } finally {
        depth -= 1;
      }
    };
  }
  useWorksheetStore.setState(wrapped);
  return () => {
    // Put back only what is still ours: something set since keeps its own.
    const now = useWorksheetStore.getState() as unknown as Record<string, unknown>;
    const back: Record<string, unknown> = {};
    for (const [name, fn] of Object.entries(wrapped)) if (now[name] === fn) back[name] = originals[name];
    useWorksheetStore.setState(back);
  };
}

const safeArgs = (args: readonly unknown[]) => {
  try {
    return summariseArgs(args);
  } catch {
    return '?';
  }
};

function listenForErrors(): () => void {
  const win = typeof window === 'undefined' || typeof window.addEventListener !== 'function' ? undefined : window;
  const onError = (event: ErrorEvent) => recordDev('error', 'window', event.error ?? event.message);
  const onRejection = (event: PromiseRejectionEvent) => recordDev('error', 'unhandled rejection', event.reason);
  win?.addEventListener('error', onError);
  win?.addEventListener('unhandledrejection', onRejection);

  const { error, warn } = console;
  let inside = false;
  const tap =
    (kind: 'error' | 'warning', original: (...args: unknown[]) => void) =>
    (...args: unknown[]) => {
      if (!inside) {
        inside = true;
        try {
          recordDev(kind, `console.${kind === 'error' ? 'error' : 'warn'}`, args.map((a) => (typeof a === 'string' ? a : describeError(a))).join(' '));
        } finally {
          inside = false;
        }
      }
      original.apply(console, args);
    };
  const tappedError = tap('error', error);
  const tappedWarn = tap('warning', warn);
  console.error = tappedError;
  console.warn = tappedWarn;
  return () => {
    win?.removeEventListener('error', onError);
    win?.removeEventListener('unhandledrejection', onRejection);
    if (console.error === tappedError) console.error = error;
    if (console.warn === tappedWarn) console.warn = warn;
  };
}

function watchNotices(): () => void {
  const seen = new Map<string, number>();
  const line = (n: Notice) => `${n.tone}: ${n.title ? `${n.title} — ` : ''}${n.body}${n.details?.length ? ` (${n.details.join('; ')})` : ''}`;
  for (const n of useNoticeStore.getState().notices) seen.set(n.id, n.rev);
  return useNoticeStore.subscribe((state) => {
    for (const n of state.notices) {
      if (seen.get(n.id) === n.rev) continue;
      seen.set(n.id, n.rev);
      recordDev('notice', n.id, line(n));
    }
  });
}
