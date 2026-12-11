import { lean, pictureLine, redactSecrets } from '@/components/studio/review/redact';
import { describeSystem } from '@/feedback/feedback';
import { answerColourOf } from '@/model/answerColour';
import { CURRENT_SCHEMA_VERSION } from '@/model/migrations';
import type { Worksheet } from '@/model/types';
import { worksheetTitle } from '@/storage/document';
import type { useWorksheetStore } from '@/store/worksheetStore';

type WorksheetState = ReturnType<typeof useWorksheetStore.getState>;

/**
 * What Export for troubleshooting (u-tu9w) takes from the running editor: the open worksheet
 * (pictures by fingerprint, `scrubDocument`), the state a person sees but never saves (the
 * view, the selection, open panels), the settings that change how a page draws, the app
 * build and the device. Pure, apart from `liveEnvironment` / `liveDom` / `liveSettings`,
 * which read the window and are only called from the button.
 */

const DATA_URL = /^data:[a-z]+\/[a-z0-9.+-]+[;,]/i;

/**
 * The document fit for the export: every picture (any `data:` URL) named by its fingerprint
 * and size, never its bytes; key-shaped text scrubbed. Unlike `lean`, no field is dropped by
 * its name (a worksheet's own `key` fields are content).
 */
export function scrubDocument<T = unknown>(value: unknown, depth = 0): T {
  if (typeof value === 'string') return (DATA_URL.test(value) ? pictureLine(value) : redactSecrets(value)) as T;
  if (value === null || typeof value !== 'object') return (typeof value === 'function' ? undefined : value) as T;
  if (depth > 60) return '[too deep]' as T;
  if (Array.isArray(value)) return value.map((each) => scrubDocument(each, depth + 1)) as T;
  const out: Record<string, unknown> = {};
  for (const [k, each] of Object.entries(value)) {
    const kept = scrubDocument(each, depth + 1);
    if (kept !== undefined) out[k] = kept;
  }
  return out as T;
}

/** Count of pictures the scrub named (each `[picture …]` line). */
export const picturesIn = (scrubbed: unknown): number => (JSON.stringify(scrubbed ?? null).match(/\[picture [^\]]+\]/g) ?? []).length;

export interface EditorState {
  worksheetId: string;
  title?: string;
  schemaVersion: number;
  currentSchemaVersion: number;
  readOnly: boolean;
  dirty: boolean;
  lastSavedAt?: string;
  view: { mode: unknown; documentView: string; printPreview: boolean };
  selection: Record<string, unknown>;
  history: { undo: number; redo: number };
  counts: { questions: number; layout: number; flow: number };
  /** The worksheet's own settings that change how it draws (every top-level field but the content lists). */
  rendering: Record<string, unknown>;
}

/** Content, not settings: the lists, and the words of the title and instructions (in `worksheet.json`). */
const CONTENT = new Set(['questions', 'layout', 'flow', 'title', 'instructions', 'name']);

/** The selection as ids, with the selected question's place in the list (1-based). */
function selectionOf(state: WorksheetState): Record<string, unknown> {
  const index = state.selectedQuestionId ? state.worksheet.questions.findIndex((q) => q.id === state.selectedQuestionId) : -1;
  return lean({
    selectedQuestionId: state.selectedQuestionId,
    selectedQuestionIndex: index >= 0 ? index + 1 : undefined,
    selectedQuestionType: index >= 0 ? state.worksheet.questions[index].type : undefined,
    selectedElementId: state.selectedElementId,
    selectedTargetKey: state.selectedTargetKey,
    selectedFlowIds: state.selectedFlowIds,
    insertAnchorId: state.insertAnchorId,
    activeCell: state.activeCell,
    cellSelection: state.cellSelection,
    dragQuestionId: state.dragQuestionId,
  });
}

export function editorStateOf(state: WorksheetState): EditorState {
  const ws: Worksheet = state.worksheet;
  const rendering: Record<string, unknown> = { answerColourResolved: `#${answerColourOf(ws)}` };
  for (const [k, v] of Object.entries(ws)) if (!CONTENT.has(k) && k !== 'id' && k !== 'schemaVersion') rendering[k] = scrubDocument(v);
  return {
    worksheetId: ws.id,
    title: worksheetTitle(ws),
    schemaVersion: ws.schemaVersion,
    currentSchemaVersion: CURRENT_SCHEMA_VERSION,
    readOnly: state.readOnly,
    dirty: state.dirty,
    lastSavedAt: state.lastSavedAt,
    view: { mode: lean(state.mode), documentView: state.documentView, printPreview: state.printPreview },
    selection: selectionOf(state),
    history: { undo: state.past.length, redo: state.future.length },
    counts: { questions: ws.questions.length, layout: ws.layout.length, flow: ws.flow.length },
    rendering,
  };
}

export interface Environment {
  app: string;
  version: string;
  build: string;
  channel: 'develop' | 'release';
  platform: 'desktop' | 'web';
  system: string;
  userAgent: string;
  window: { width: number; height: number; devicePixelRatio: number };
  screen?: { width: number; height: number };
  uiLanguage: string;
  paperLanguage?: string;
  timeZone?: string;
}

/** The build's commit, stamped by `next.config.ts` (`NEXT_PUBLIC_BUILD_SHA`); empty in tests. */
export const BUILD_SHA: string = process.env.NEXT_PUBLIC_BUILD_SHA ?? '';

export function liveEnvironment(input: { version: string; release: boolean; desktop: boolean; uiLanguage: string; paperLanguage?: string }): Environment {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const w = typeof window === 'undefined' ? undefined : window;
  let timeZone: string | undefined;
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    timeZone = undefined;
  }
  return {
    app: 'Econ Worksheet editor',
    version: input.version,
    build: BUILD_SHA || 'unknown',
    channel: input.release ? 'release' : 'develop',
    platform: input.desktop ? 'desktop' : 'web',
    system: describeSystem(ua),
    userAgent: ua,
    window: { width: w?.innerWidth ?? 0, height: w?.innerHeight ?? 0, devicePixelRatio: w?.devicePixelRatio ?? 1 },
    ...(w?.screen ? { screen: { width: w.screen.width, height: w.screen.height } } : {}),
    uiLanguage: input.uiLanguage,
    ...(input.paperLanguage ? { paperLanguage: input.paperLanguage } : {}),
    ...(timeZone ? { timeZone } : {}),
  };
}

/** A short name for an element: tag, role, label and its `data-*` attribute names. */
export function describeElement(el: Element | null | undefined): string | undefined {
  if (!el || el === el.ownerDocument?.body) return undefined;
  const parts = [el.tagName.toLowerCase()];
  const role = el.getAttribute('role');
  if (role) parts.push(`role=${role}`);
  const label = el.getAttribute('aria-label') ?? el.getAttribute('title');
  if (label) parts.push(`"${label.slice(0, 60)}"`);
  const data = Array.from(el.attributes)
    .filter((a) => a.name.startsWith('data-'))
    .map((a) => (a.value && a.value.length <= 40 ? `${a.name}=${a.value}` : a.name));
  if (data.length) parts.push(data.slice(0, 8).join(' '));
  return parts.join(' ');
}

export interface DomFacts {
  /** Dialogs open now, by their label (not the export's own). */
  dialogs: string[];
  focused?: string;
  /** Rendered paper pages on screen. */
  pages: number;
  /** `--answer-colour` as the first paper page computes it. */
  paperAnswerColour?: string;
  /** The element under the selection mark, if one is marked. */
  selected?: string;
  scroll: { x: number; y: number };
}

export function liveDom(doc: Document | undefined = typeof document === 'undefined' ? undefined : document): DomFacts | undefined {
  if (!doc) return undefined;
  try {
    // Not the export's own dialog.
    const dialogs = Array.from(doc.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open]'))
      .filter((d) => !d.querySelector('[data-dev-report]'))
      .map(
      (d) => d.getAttribute('aria-label') ?? doc.getElementById(d.getAttribute('aria-labelledby') ?? '')?.textContent?.trim() ?? describeElement(d) ?? 'dialog',
    );
    const paper = doc.querySelector('.paper');
    const colour = paper && doc.defaultView ? doc.defaultView.getComputedStyle(paper).getPropertyValue('--answer-colour').trim() : '';
    const selected = doc.querySelector('[data-selected="true"], [aria-selected="true"][data-flow-id], [data-active="true"]');
    return {
      dialogs: dialogs.map((d) => d.slice(0, 80)),
      focused: describeElement(doc.activeElement),
      pages: doc.querySelectorAll('.paper').length,
      ...(colour ? { paperAnswerColour: colour } : {}),
      ...(selected ? { selected: describeElement(selected) } : {}),
      scroll: { x: Math.round(doc.defaultView?.scrollX ?? 0), y: Math.round(doc.defaultView?.scrollY ?? 0) },
    };
  } catch {
    return undefined;
  }
}

/** This computer's app settings that change what a page shows: never a key, a sign-in or the bank cart. */
const SETTING_KEYS = /^econgen\.(settings\.[A-Za-z]+|rulerOpen|startView|bankRailHidden|bankLevel)$/;

export function liveSettings(store: Pick<Storage, 'length' | 'key' | 'getItem'> | undefined = typeof window === 'undefined' ? undefined : window.localStorage): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!store) return out;
  try {
    for (let i = 0; i < store.length; i += 1) {
      const name = store.key(i);
      if (!name || !SETTING_KEYS.test(name)) continue;
      const raw = store.getItem(name);
      let value: unknown = raw;
      try {
        value = raw === null ? null : JSON.parse(raw);
      } catch {
        value = raw;
      }
      // `lean` drops key-, token- and secret-named fields and scrubs key-shaped text.
      out[name.slice('econgen.'.length)] = lean(value);
    }
  } catch {
    // A storage that cannot be read is left out.
  }
  return out;
}
