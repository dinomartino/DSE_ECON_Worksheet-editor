import { create } from 'zustand';
import { aiErrorInfo, unresolvedErrorInfo } from '@/ai/errors';
import type { AiErrorInfo } from '@/ai/types';
import { buildPayload, recreateJob } from '@/diagramRecreate/prompt';
import { recreateDiagram, type RecreateDeps } from '@/diagramRecreate/run';
import { acceptRecreation, pictureContext, picturesIn, restorePicture, stampOf, type PictureContext } from '@/diagramRecreate/target';
import type { RecreateOutcome } from '@/diagramRecreate/types';
import type { CreditJob } from '@/ai/credits';
import { serializeWorksheet } from '@/model/migrations';
import type { Side } from '@/model/textSlots';
import type { LanguageMode, Worksheet } from '@/model/types';
import { readAiStatus } from '@/settings/aiSettings';
import { useWorksheetStore } from '@/store/worksheetStore';
import { screenPicture, type Screened } from '@/diagramRecreate/screen';
import { pagePictureOf } from './pagePictures';

/**
 * The one ✦ Recreate as diagram run at a time (k-0670), shared by its doors (the figure bar,
 * ⌘K, the ✦ AI menu): which picture, the call, the proposal beside the picture, and Accept
 * as one commit. Shown only in a develop build with the Question studio on: the doors check.
 */

type Drawn = Extract<RecreateOutcome, { kind: 'drawn' }>;

export type PageSent = 'sent' | 'gone' | 'none';

export type RecreateState =
  | { phase: 'idle' }
  | { phase: 'pick'; ids: string[] }
  | { phase: 'running'; blockId: string; context: PictureContext; job: CreditJob }
  /** `page`: the whole page went with the picture, was gone from this computer, or the picture never had one (k-0670b). */
  | { phase: 'proposal'; blockId: string; context: PictureContext; stamp: string; outcome: Drawn; newerFormat: boolean; page: PageSent }
  | { phase: 'notDrawn'; context: PictureContext; outcome: Extract<RecreateOutcome, { kind: 'notDrawable' | 'empty' }> }
  /** Plainly not a diagram (k-0670c, `screen.ts`): nothing sent; "Try anyway" sends it. */
  | { phase: 'screened'; blockId: string; context: PictureContext; reason: Screened }
  | { phase: 'noVision' }
  | { phase: 'error'; blockId: string; context: PictureContext; error: AiErrorInfo }
  | { phase: 'stale' }
  | { phase: 'gone' };

/** What the store needs from the app: the AI client (the studio's door, `createRunDeps`). Swapped in tests. */
export interface RecreateEnv {
  resolve(): Promise<{ ok: true; deps: RecreateDeps } | { ok: false; error: AiErrorInfo }>;
  /** The page a picture was cut from (`pagePictures.ts`, k-0670b); absent or undefined: sent alone. */
  page?(key: string): Promise<string | undefined>;
}

export const liveRecreateEnv: RecreateEnv = {
  page: (key) => pagePictureOf(key),
  async resolve() {
    const provider = readAiStatus().provider;
    try {
      const { createRunDeps } = await import('@/translate/deps');
      const resolved = await createRunDeps({ glossary: false });
      if (!resolved.ok) return { ok: false, error: unresolvedErrorInfo(resolved) };
      return { ok: true, deps: { client: resolved.deps.client, preset: resolved.deps.preset } };
    } catch {
      return { ok: false, error: aiErrorInfo('notConfigured', provider) };
    }
  },
};

let env: RecreateEnv = liveRecreateEnv;
/** Test seam. */
export function setRecreateEnv(next: RecreateEnv | null): void {
  env = next ?? liveRecreateEnv;
}

interface Store {
  state: RecreateState;
  /** "Replace and edit": the diagram editor opens this block (EditorApp). */
  openCanvas: { blockId: string } | null;
  /** The picker over every picture in the paper (⌘K, ✦ AI); straight to the run when there is one. */
  pick(): void;
  start(blockId: string): void;
  /** Sends a screened picture regardless. */
  tryAnyway(): void;
  retry(): void;
  accept(edit?: boolean): void;
  discard(): void;
  canvasOpened(): void;
  /** The figure bar's Restore picture: one commit. */
  restore(diagramId: string): boolean;
}

export const sidesOf = (language: LanguageMode): Side[] => (language === 'zh' ? ['zh'] : language === 'en' ? ['en'] : ['en', 'zh']);

const paper = () => {
  const s = useWorksheetStore.getState();
  return { worksheet: s.worksheet, sides: sidesOf(s.mode.language), readOnly: s.readOnly };
};

/** The reading side for the question's words: English unless the paper is 中文 only. */
const sideOf = (sides: Side[]): Side => (sides.includes('en') ? 'en' : 'zh');

/** The estimate of one call for this picture. */
export function jobFor(context: PictureContext, sides: Side[]): CreditJob {
  const { block } = context;
  return recreateJob(
    buildPayload({
      sides,
      placement: context.placement,
      question: context.question,
      part: context.place.part,
      pictureWords: block.pictureWords ?? [],
      pictureLines: block.pictureLines,
      page: block.pagePicture,
    }),
  );
}

let controller: AbortController | null = null;
let runWorksheetId: string | null = null;

const writtenVersion = (ws: Worksheet) => Number(serializeWorksheet({ ...ws, schemaVersion: 1 }).schemaVersion);
/** The newest file version a released build reads (main's `CURRENT_SCHEMA_VERSION`). */
const RELEASED_READS = 3;

export const useRecreate = create<Store>((set, get) => {
  async function run(blockId: string, force = false): Promise<void> {
    const { worksheet, sides } = paper();
    const context = pictureContext(worksheet, blockId, sideOf(sides));
    const stamp = stampOf(worksheet, blockId);
    if (!context || !stamp) return set({ state: { phase: 'gone' } });
    // Plainly not a diagram: said before any credits are spent (k-0670c).
    const reason = force ? null : screenPicture(context.block);
    if (reason) return set({ state: { phase: 'screened', blockId, context, reason } });
    controller?.abort();
    const own = new AbortController();
    controller = own;
    runWorksheetId = worksheet.id;
    set({ state: { phase: 'running', blockId, context, job: jobFor(context, sides) } });
    const resolved = await env.resolve();
    const key = context.block.pagePicture;
    const page = key && env.page ? await env.page(key).catch(() => undefined) : undefined;
    if (own.signal.aborted || controller !== own) return;
    const outcome: RecreateOutcome = !resolved.ok
      ? { kind: 'error', error: resolved.error }
      : await recreateDiagram(
          {
            image: { dataUrl: context.block.src },
            pictureWords: context.block.pictureWords ?? [],
            ...(context.block.pictureLines ? { pictureLines: context.block.pictureLines } : {}),
            ...(page ? { page: { dataUrl: page } } : {}),
            question: context.question,
            ...(context.place.part ? { part: context.place.part } : {}),
            sides,
            placement: context.placement,
            widthPx: context.block.widthPx,
          },
          resolved.deps,
          own.signal,
        );
    if (own.signal.aborted || controller !== own) return;
    controller = null;
    const now = paper().worksheet;
    if (now.id !== runWorksheetId || stampOf(now, blockId) !== stamp) return set({ state: { phase: 'stale' } });
    switch (outcome.kind) {
      case 'error':
        return set({ state: { phase: 'error', blockId, context, error: outcome.error } });
      case 'noVision':
        return set({ state: { phase: 'noVision' } });
      case 'notDrawable':
      case 'empty':
        return set({ state: { phase: 'notDrawn', context, outcome } });
      case 'drawn': {
        const accepted = acceptRecreation(now, blockId, stamp, outcome.block);
        const raised = 'worksheet' in accepted ? writtenVersion(accepted.worksheet) : 0;
        const newerFormat = raised > writtenVersion(now) && raised > RELEASED_READS;
        return set({ state: { phase: 'proposal', blockId, context, stamp, outcome, newerFormat, page: page ? 'sent' : key ? 'gone' : 'none' } });
      }
    }
  }

  return {
    state: { phase: 'idle' },
    openCanvas: null,

    pick() {
      const { worksheet, readOnly } = paper();
      if (readOnly) return;
      const ids = picturesIn(worksheet).map((b) => b.id);
      if (ids.length === 1) return void run(ids[0]);
      set({ state: { phase: 'pick', ids } });
    },

    start(blockId) {
      if (paper().readOnly) return;
      void run(blockId);
    },

    tryAnyway() {
      const state = get().state;
      if (state.phase === 'screened') void run(state.blockId, true);
    },

    retry() {
      const state = get().state;
      if (state.phase === 'error') void run(state.blockId);
    },

    accept(edit = false) {
      const state = get().state;
      if (state.phase !== 'proposal') return;
      const store = useWorksheetStore.getState();
      const outcome = acceptRecreation(store.worksheet, state.blockId, state.stamp, state.outcome.block);
      if (store.worksheet.id !== runWorksheetId || 'stale' in outcome) return set({ state: { phase: 'stale' } });
      // One commit = one undo step.
      store.commit((draft) => {
        const done = acceptRecreation(draft, state.blockId, state.stamp, state.outcome.block);
        return 'worksheet' in done ? done.worksheet : draft;
      });
      set({ state: { phase: 'idle' }, openCanvas: edit ? { blockId: outcome.blockId } : null });
    },

    discard() {
      controller?.abort();
      controller = null;
      set({ state: { phase: 'idle' } });
    },

    canvasOpened() {
      set({ openCanvas: null });
    },

    restore(diagramId) {
      const store = useWorksheetStore.getState();
      if (store.readOnly) return false;
      const next = restorePicture(store.worksheet, diagramId);
      if (!next) return false;
      store.commit((draft) => restorePicture(draft, diagramId)?.worksheet ?? draft);
      return true;
    },
  };
});
