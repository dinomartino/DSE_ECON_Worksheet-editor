import { create } from 'zustand';
import { aiErrorInfo, unresolvedErrorInfo } from '@/ai/errors';
import type { AiErrorInfo } from '@/ai/types';
import { drawAndCheck } from '@/diagramAnswer/check';
import { drawAnswer, type DrawAnswerDeps, type DrawAnswerOutcome } from '@/diagramAnswer/run';
import {
  acceptProposal,
  findLeaf,
  leavesForBlock,
  planForBlock,
  planForLeaf,
  questionWords,
  stampOf,
  type LeafRef,
  type Plan,
} from '@/diagramAnswer/target';
import type { AnswerPiece, AnswerReply, DrawResult } from '@/diagramAnswer/types';
import { answerPieces, readingSide } from '@/diagramAnswer/words';
import { newId } from '@/model/factories';
import { serializeWorksheet } from '@/model/migrations';
import type { Side } from '@/model/textSlots';
import type { LanguageMode, Worksheet } from '@/model/types';
import { readAiStatus } from '@/settings/aiSettings';
import { useWorksheetStore } from '@/store/worksheetStore';

/**
 * The one ✦ Draw the answer run at a time (k-0654), shared by its two doors (the diagram
 * editor's Draw panel and the right panel's answer): which part and which diagram, the
 * call, the proposal and the teacher's ticks, and Accept as one commit. Shown only where
 * the Question studio is (`useStudioTrial`, develop builds): the doors check that.
 */

type ReadyPlan = Extract<Plan, { kind: 'ready' }>;
export type RefuseReason = Extract<Plan, { kind: 'refuse' }>['reason'];

export type DrawAnswerState =
  | { phase: 'idle' }
  | { phase: 'pickPart'; blockId: string; leaves: Array<{ ref: LeafRef; label: string }> }
  | { phase: 'pickDiagram'; ref: LeafRef; label: string; blockIds: string[] }
  | { phase: 'refused'; reason: RefuseReason }
  | { phase: 'running'; plan: ReadyPlan; label: string; credits?: undefined }
  | {
      phase: 'proposal';
      plan: ReadyPlan;
      label: string;
      stamp: string;
      pieces: AnswerPiece[];
      reply: AnswerReply;
      enabled: number[];
      result: DrawResult & { studentKept: boolean };
      sides: Side[];
      charged?: number;
      /** Accepting raises the paper's file version past the answer layer's (2): released builds would open it read-only. */
      newerFormat: boolean;
    }
  | { phase: 'empty'; reply: AnswerReply; pieces: AnswerPiece[] }
  | { phase: 'error'; error: AiErrorInfo; plan: ReadyPlan; label: string }
  | { phase: 'stale' };

/** What the store needs from the app: the AI client (the studio's door, `createRunDeps`). Swapped in tests. */
export interface DrawAnswerEnv {
  resolve(): Promise<{ ok: true; deps: DrawAnswerDeps } | { ok: false; error: AiErrorInfo }>;
}

export const liveDrawAnswerEnv: DrawAnswerEnv = {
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

let env: DrawAnswerEnv = liveDrawAnswerEnv;
/** Test seam. */
export function setDrawAnswerEnv(next: DrawAnswerEnv | null): void {
  env = next ?? liveDrawAnswerEnv;
}

interface Store {
  state: DrawAnswerState;
  /** "Accept and edit": the diagram editor opens this block with Draw answer on (EditorApp, DiagramCanvas). */
  openCanvas: { blockId: string } | null;
  startFromLeaf(ref: LeafRef): void;
  startFromBlock(blockId: string): void;
  pickPart(ref: LeafRef): void;
  pickDiagram(blockId: string): void;
  retry(): void;
  toggle(index: number): void;
  accept(edit?: boolean): void;
  discard(): void;
  canvasOpened(): void;
}

const sidesOf = (language: LanguageMode): Side[] => (language === 'zh' ? ['zh'] : language === 'en' ? ['en'] : ['en', 'zh']);

const paper = () => {
  const s = useWorksheetStore.getState();
  return { worksheet: s.worksheet, sides: sidesOf(s.mode.language), readOnly: s.readOnly };
};

function sideFor(worksheet: Worksheet, ref: LeafRef, sides: Side[]): Side {
  const found = findLeaf(worksheet, ref);
  return readingSide(sides, found ? [found.leaf.owner.answer] : []);
}

let controller: AbortController | null = null;
/** The worksheet a run was started on: a run never writes into another. */
let runWorksheetId: string | null = null;

const writtenVersion = (ws: Worksheet) => Number(serializeWorksheet({ ...ws, schemaVersion: 1 }).schemaVersion);

export const useDrawAnswer = create<Store>((set, get) => {
  function settle(plan: Plan, label: string): void {
    if (plan.kind === 'refuse') return set({ state: { phase: 'refused', reason: plan.reason } });
    if (plan.kind === 'pick') return set({ state: { phase: 'pickDiagram', ref: plan.leaf.ref, label: plan.leaf.label, blockIds: plan.blocks.map((b) => b.id) } });
    void run(plan, label);
  }

  async function run(plan: ReadyPlan, label: string): Promise<void> {
    const { worksheet, sides } = paper();
    const side = sideFor(worksheet, plan.leaf.ref, sides);
    const stamp = stampOf(worksheet, plan.leaf.ref, plan.block.id);
    const found = findLeaf(worksheet, plan.leaf.ref);
    if (!stamp || !found) return set({ state: { phase: 'refused', reason: 'gone' } });
    controller?.abort();
    const own = new AbortController();
    controller = own;
    runWorksheetId = worksheet.id;
    set({ state: { phase: 'running', plan, label } });
    const pieces = answerPieces(found.leaf.owner.answer, found.leaf.owner.scheme, side);
    const question = questionWords(found.question, found.leaf, side);
    const resolved = await env.resolve();
    if (own.signal.aborted || controller !== own) return;
    let outcome: DrawAnswerOutcome;
    if (!resolved.ok) outcome = { kind: 'error', error: resolved.error };
    else {
      outcome = await drawAnswer(
        { diagram: plan.base, question, pieces, sides, language: side, widthPx: plan.block.widthPx, mint: newId },
        resolved.deps,
        own.signal,
      );
    }
    if (own.signal.aborted || controller !== own) return;
    controller = null;
    const now = paper().worksheet;
    if (now.id !== runWorksheetId || stampOf(now, plan.leaf.ref, plan.block.id) !== stamp) return set({ state: { phase: 'stale' } });
    if (outcome.kind === 'error') return set({ state: { phase: 'error', error: outcome.error, plan, label } });
    if (outcome.reply.steps.length === 0) return set({ state: { phase: 'empty', reply: outcome.reply, pieces } });
    const enabled = outcome.reply.steps.map((_, i) => i);
    const result = outcome.result;
    const accepted = acceptProposal(now, plan, stamp, result.diagram);
    // Gaining a first answer layer (v2) is read by every release; only a raise past it (a copy
    // into an answer that holds more, v4) is worth a word.
    const raised = 'worksheet' in accepted ? writtenVersion(accepted.worksheet) : 0;
    const newerFormat = raised > writtenVersion(now) && raised > 2;
    set({
      state: { phase: 'proposal', plan, label, stamp, pieces, reply: outcome.reply, enabled, result, sides, newerFormat, ...(outcome.charged ? { charged: outcome.charged } : {}) },
    });
  }

  return {
    state: { phase: 'idle' },
    openCanvas: null,

    startFromLeaf(ref) {
      const { worksheet, sides, readOnly } = paper();
      if (readOnly) return;
      const found = findLeaf(worksheet, ref);
      settle(planForLeaf(worksheet, ref, sideFor(worksheet, ref, sides)), found?.leaf.label ?? '');
    },

    startFromBlock(blockId) {
      const { worksheet, sides, readOnly } = paper();
      if (readOnly) return;
      const found = leavesForBlock(worksheet, blockId);
      if ('refuse' in found) return set({ state: { phase: 'refused', reason: found.refuse } });
      if (found.leaves.length > 1) {
        return set({ state: { phase: 'pickPart', blockId, leaves: found.leaves.map((l) => ({ ref: l.ref, label: l.label })) } });
      }
      const [leaf] = found.leaves;
      settle(planForBlock(worksheet, blockId, leaf.ref, sideFor(worksheet, leaf.ref, sides)), leaf.label);
    },

    pickPart(ref) {
      const state = get().state;
      if (state.phase !== 'pickPart') return;
      const { worksheet, sides } = paper();
      const label = state.leaves.find((l) => l.ref.partId === ref.partId && l.ref.subPartId === ref.subPartId)?.label ?? '';
      settle(planForBlock(worksheet, state.blockId, ref, sideFor(worksheet, ref, sides)), label);
    },

    pickDiagram(blockId) {
      const state = get().state;
      if (state.phase !== 'pickDiagram') return;
      const { worksheet, sides } = paper();
      settle(planForLeaf(worksheet, state.ref, sideFor(worksheet, state.ref, sides), blockId), state.label);
    },

    retry() {
      const state = get().state;
      if (state.phase === 'error') void run(state.plan, state.label);
    },

    toggle(index) {
      const state = get().state;
      if (state.phase !== 'proposal') return;
      const enabled = state.enabled.includes(index) ? state.enabled.filter((i) => i !== index) : [...state.enabled, index].sort((a, b) => a - b);
      const result = drawAndCheck({
        diagram: state.plan.base,
        steps: state.reply.steps,
        pieces: state.pieces,
        sides: state.sides,
        mint: newId,
        widthPx: state.plan.block.widthPx,
        enabled: new Set(enabled),
      });
      set({ state: { ...state, enabled, result } });
    },

    accept(edit = false) {
      const state = get().state;
      if (state.phase !== 'proposal' || !state.result.studentKept) return;
      const store = useWorksheetStore.getState();
      const copyId = newId();
      const check = acceptProposal(store.worksheet, state.plan, state.stamp, state.result.diagram, copyId);
      if (store.worksheet.id !== runWorksheetId || !('worksheet' in check)) return set({ state: { phase: 'stale' } });
      const after = state.result.diagram;
      // One commit = one undo step.
      store.commit((draft) => {
        const done = acceptProposal(draft, state.plan, state.stamp, after, copyId);
        return 'worksheet' in done ? done.worksheet : draft;
      });
      set({ state: { phase: 'idle' }, openCanvas: edit ? { blockId: check.blockId } : null });
    },

    discard() {
      controller?.abort();
      controller = null;
      set({ state: { phase: 'idle' } });
    },

    canvasOpened() {
      set({ openCanvas: null });
    },
  };
});

/** The leaf a right-panel answer belongs to, from its edit target. */
export function leafOfTarget(target: { kind: string; questionId: string; partId?: string; subPartId?: string }): LeafRef | null {
  if (target.kind === 'questionAnswer') return { questionId: target.questionId };
  if (target.kind === 'partAnswer') return { questionId: target.questionId, partId: target.partId };
  if (target.kind === 'subPartAnswer') return { questionId: target.questionId, partId: target.partId, subPartId: target.subPartId };
  return null;
}
