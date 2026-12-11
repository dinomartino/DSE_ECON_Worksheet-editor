import { redactSecrets } from '@/components/studio/review/redact';

/**
 * The editor's dev action log (u-tu9w): a short, capped list of what just happened while the
 * app runs (store actions by name, ⌘K commands, menu picks, errors and warnings, failed
 * exports), kept in memory only, for Export for troubleshooting (`exportDevReport.ts`).
 * Develop builds only (`available.ts`); nothing records until `installDevLog` runs.
 *
 * Every call here swallows its own failure: a log must never throw into the app.
 */

export type LogKind = 'action' | 'command' | 'menu' | 'error' | 'warning' | 'notice' | 'export' | 'info';

export interface LogEntry {
  /** Milliseconds since the log started. */
  t: number;
  /** Wall-clock time of the entry (its last repeat when `count` > 1). */
  at: string;
  kind: LogKind;
  /** The action, command id, menu label or error source. */
  name: string;
  /** A short, scrubbed summary: the action's arguments, an error's message and stack. */
  detail?: string;
  /** The same thing again within `REPEAT_MS` (typing, dragging): one line, counted. */
  count?: number;
}

export const LOG_CAP = 300;
/** Consecutive repeats of one name closer than this fold into one line. */
export const REPEAT_MS = 2000;
const DETAIL_MAX = 240;
const ERROR_DETAIL_MAX = 1500;

export interface ActionLog {
  push(kind: LogKind, name: string, detail?: string): void;
  list(): LogEntry[];
  clear(): void;
  readonly startedAt: string;
}

export function createActionLog({ cap = LOG_CAP, now = () => Date.now() }: { cap?: number; now?: () => number } = {}): ActionLog {
  const start = now();
  let entries: LogEntry[] = [];
  return {
    startedAt: new Date(start).toISOString(),
    push(kind, name, detail) {
      try {
        const at = now();
        const max = kind === 'error' || kind === 'warning' || kind === 'export' ? ERROR_DETAIL_MAX : DETAIL_MAX;
        const text = detail === undefined ? undefined : clip(redactSecrets(detail), max);
        const last = entries[entries.length - 1];
        const lastAt = last ? Date.parse(last.at) : NaN;
        // An action repeated (each keystroke, each drag step) folds into one counted line.
        if (last && last.kind === kind && last.name === name && kind === 'action' && at - lastAt < REPEAT_MS) {
          last.count = (last.count ?? 1) + 1;
          last.at = new Date(at).toISOString();
          if (text !== undefined) last.detail = text;
          return;
        }
        entries.push({ t: at - start, at: new Date(at).toISOString(), kind, name, ...(text !== undefined ? { detail: text } : {}) });
        if (entries.length > cap) entries = entries.slice(entries.length - cap);
      } catch {
        // Never into the app.
      }
    },
    list: () => entries.map((e) => ({ ...e })),
    clear: () => {
      entries = [];
    },
  };
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** One value as a short line: strings cut, objects by their first small fields, pictures named. */
export function summarise(value: unknown, depth = 0): string {
  try {
    if (value === undefined) return 'undefined';
    if (value === null || typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (typeof value === 'string') {
      if (value.startsWith('data:')) return `[data ${Math.round(value.length / 1024)} KB]`;
      return JSON.stringify(clip(value, depth === 0 ? 48 : 24));
    }
    if (typeof value === 'function') return 'ƒ';
    if (value instanceof Error) return `${value.name}: ${clip(value.message, 120)}`;
    if (Array.isArray(value)) {
      if (depth > 0 || value.length > 3) return `[${value.length}]`;
      return `[${value.map((v) => summarise(v, depth + 1)).join(', ')}]`;
    }
    if (typeof value === 'object') {
      if (depth > 1) return '{…}';
      const keys = Object.keys(value);
      const shown = keys.slice(0, 6).map((k) => `${k}: ${summarise((value as Record<string, unknown>)[k], depth + 1)}`);
      return `{${shown.join(', ')}${keys.length > 6 ? `, +${keys.length - 6}` : ''}}`;
    }
    return typeof value;
  } catch {
    return '?';
  }
}

export const summariseArgs = (args: readonly unknown[]) => args.map((a) => summarise(a)).join(', ');

/** An error (or anything thrown) as message + the first lines of its stack. */
export function describeError(cause: unknown): string {
  try {
    if (cause instanceof Error) {
      const stack = (cause.stack ?? '').split('\n').slice(0, 8).join('\n');
      return stack.includes(cause.message) ? stack : `${cause.name}: ${cause.message}\n${stack}`;
    }
    if (typeof cause === 'string') return cause;
    return summarise(cause);
  } catch {
    return '?';
  }
}

/** The app's one log, made on first use (never at load: the static build prerenders modules). */
let shared: ActionLog | undefined;
let recording = false;
export const devLog = (): ActionLog => (shared ??= createActionLog());

/** Turned on by `installDevLog`; until then `recordDev` does nothing. */
export function setRecording(on: boolean): void {
  recording = on;
}

export const isRecording = () => recording;

/** Add a line, when the log is on (a develop build that installed it). Never throws. */
export function recordDev(kind: LogKind, name: string, detail?: unknown): void {
  if (!recording) return;
  try {
    devLog().push(kind, name, detail === undefined ? undefined : typeof detail === 'string' ? detail : kind === 'error' ? describeError(detail) : summarise(detail));
  } catch {
    // Never into the app.
  }
}
