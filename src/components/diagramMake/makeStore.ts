import { create } from 'zustand';
import { aiErrorInfo } from '@/ai/errors';
import { addJobs, type CreditJob } from '@/ai/credits';
import type { AiErrorInfo, AiFeature } from '@/ai/types';
import { RECREATE_AVAILABLE } from '@/diagramRecreate/available';
import { triageEstimate } from '@/diagramMake/estimate';
import { runJobs, type JobGroup, type MakeDeps } from '@/diagramMake/run';
import { sideOf, triageQuestion } from '@/diagramMake/triage';
import type { Proposal, Skip, Triage } from '@/diagramMake/types';
import { needsBase, writeProposal } from '@/diagramMake/write';
import { newId } from '@/model/factories';
import type { Side } from '@/model/textSlots';
import type { LanguageMode, Worksheet } from '@/model/types';
import { studioTrialOn } from '@/questionStudio/trial';
import { readAiStatus } from '@/settings/aiSettings';
import { useWorksheetStore } from '@/store/worksheetStore';
import { pagePictureOf } from '@/components/diagramRecreate/pagePictures';
import { keptStore, undecided, type KeptStore, type QuestionRun, type Runs } from './keptProposals';

/**
 * ✦ Make diagrams (k-0764): for one question (step 1) or the whole paper (step 2). The open
 * paper's proposals live here per question (`runs`), kept on this computer for 7 days outside
 * the file (`keptProposals.ts`); one run at a time (`batch`); the dialog shows one question or
 * the whole paper (`view`). Every Accept is one commit (one ⌘Z); a drawing that goes on an
 * earlier proposal is accepted with it, and discarded with it. Develop builds with the Question
 * studio on only (as Recreate and Draw from the answer): the doors check `makeOn()`.
 */

/** Where the doors show: Recreate's flag (develop builds) and the Question studio switch. */
export const makeOn = (): boolean => RECREATE_AVAILABLE && studioTrialOn();

/** The one-question view, as step 1 had it (the question dialog and its tests read this). */
export type MakeState =
  | { phase: 'idle' }
  | {
      phase: 'run';
      questionId: string;
      questionNo: number;
      running: boolean;
      proposals: Proposal[];
      skips: Skip[];
      /** The error that stopped the run (no credits, no key); Continue runs what is left. */
      fatal?: AiErrorInfo;
      job: CreditJob | null;
      /** Proposals whose Accept was refused: the paper changed under them. */
      stale: string[];
    };

/** The run in progress or last run: its questions, its jobs (for the progress line), its estimate and what stopped it. */
export interface Batch {
  scope: 'question' | 'paper';
  questionIds: string[];
  jobIds: string[];
  running: boolean;
  fatal?: AiErrorInfo;
  job: CreditJob | null;
}

/** A row of the whole paper's confirm list: a question with something to make. */
export interface ConfirmRow {
  questionId: string;
  questionNo: number;
  counts: Record<JobGroup, number>;
  job: CreditJob | null;
  ticked: boolean;
  /** Proposals from an earlier run still to decide: unticked at first, so nothing is paid for twice. */
  kept: number;
}

export interface Confirm {
  rows: ConfirmRow[];
  /** Questions the reading left alone, with why (nothing is sent for them). */
  skipped: { questionId: string; questionNo: number; skips: Skip[] }[];
  /** Questions in the paper. */
  total: number;
}

export type MakeView = null | { kind: 'question'; questionId: string } | { kind: 'paper'; step: 'confirm' | 'run' };

/** What the store needs from the app: the AI client (the studio's door, `createRunDeps`). Swapped in tests. */
export interface MakeEnv {
  resolve(): Promise<{ ok: true; deps: MakeDeps } | { ok: false; error: AiErrorInfo }>;
}

export const liveMakeEnv: MakeEnv = {
  async resolve() {
    const provider = readAiStatus().provider;
    try {
      const { createRunDeps } = await import('@/translate/deps');
      const resolved = await createRunDeps({ glossary: false });
      if (!resolved.ok) return { ok: false, error: aiErrorInfo('notConfigured', resolved.provider) };
      return { ok: true, deps: { client: resolved.deps.client, preset: resolved.deps.preset, page: (key) => pagePictureOf(key) } };
    } catch {
      return { ok: false, error: aiErrorInfo('notConfigured', provider) };
    }
  },
};

let env: MakeEnv = liveMakeEnv;
/** Test seam. */
export function setMakeEnv(next: MakeEnv | null): void {
  env = next ?? liveMakeEnv;
}

let kept: () => KeptStore = keptStore;
/** Test seam: where undecided proposals are kept. */
export function setKeptStore(next: KeptStore | null): void {
  kept = next ? () => next : keptStore;
}

export const sidesOf = (language: LanguageMode): Side[] => (language === 'zh' ? ['zh'] : language === 'en' ? ['en'] : ['en', 'zh']);

const paper = () => {
  const s = useWorksheetStore.getState();
  return { worksheet: s.worksheet, sides: sidesOf(s.mode.language), readOnly: s.readOnly };
};

/** The reading and the estimate for one question, for the doors (menu count, ⌘K). */
export function triageFor(worksheet: Worksheet, questionId: string, language: LanguageMode): { triage: Triage; job: CreditJob | null } | null {
  const sides = sidesOf(language);
  const triage = triageQuestion(worksheet, questionId, sides);
  return triage ? { triage, job: triageEstimate(worksheet, triage, sides) } : null;
}

/** The reading of every question, for the whole paper's door and its confirm list. */
export function triagePaper(worksheet: Worksheet, language: LanguageMode): { triages: Triage[]; job: CreditJob | null; jobs: number } {
  const sides = sidesOf(language);
  const triages = worksheet.questions.flatMap((q) => triageQuestion(worksheet, q.id, sides) ?? []);
  const warm = new Set<AiFeature>();
  const estimates = triages.flatMap((t) => triageEstimate(worksheet, t, sides, warm) ?? []);
  return { triages, job: estimates.length ? addJobs(...estimates) : null, jobs: triages.reduce((n, t) => n + t.jobs.length, 0) };
}

/** A question's jobs counted as the teacher reads them: pictures, missing figures, answer diagrams (a model diagram is one). */
const countGroups = (t: Triage): Record<JobGroup, number> => {
  const counts: Record<JobGroup, number> = { pictures: 0, figures: 0, answers: 0 };
  for (const job of t.jobs) counts[job.kind === 'recreate' ? 'pictures' : job.kind === 'figure' ? 'figures' : 'answers'] += 1;
  return counts;
};

interface Store {
  /** The paper these runs belong to. */
  worksheetId: string | null;
  runs: Runs;
  batch: Batch | null;
  view: MakeView;
  confirm: Confirm | null;
  /** The question view, derived (step 1's shape). */
  state: MakeState;
  /** "Accept and edit": the diagram editor opens this block (EditorApp). */
  openCanvas: { blockId: string } | null;
  /** The paper open now: its kept proposals come back (EditorApp, on open). */
  load(worksheetId: string): void;
  start(questionId: string): void;
  /** The whole paper: its confirm list first, nothing sent. */
  startPaper(): void;
  tick(questionId: string, on: boolean): void;
  /** Runs the ticked questions of the confirm list, grouped (`runOrder`). */
  runPaper(): void;
  /** Ends the run after the call in progress; finished proposals stay. */
  stop(): void;
  /** Runs what a stop or an error left in view (never a finished or accepted job). */
  continueRun(): void;
  accept(jobId: string, edit?: boolean): void;
  /** Every proposal in view with no problem (and whose base has none), in one commit. */
  acceptAll(): void;
  discard(jobId: string): void;
  /** Every proposal in view not decided yet. */
  discardRest(): void;
  openQuestion(questionId: string): void;
  backToPaper(): void;
  close(): void;
  canvasOpened(): void;
}

let controller: AbortController | null = null;

/** A run that is ended from outside (Close, another run) cannot report its last jobs: they are not made yet, so Continue finds them. */
function settleUnfinished(runs: Runs): Runs {
  const out: Runs = {};
  for (const [id, r] of Object.entries(runs)) {
    out[id] = r.proposals.some((p) => p.state === 'waiting' || p.state === 'running') ? { ...r, proposals: r.proposals.map((p) => (p.state === 'waiting' || p.state === 'running' ? { ...p, state: 'notRun' as const } : p)) } : r;
  }
  return out;
}
let saveTimer: ReturnType<typeof setTimeout> | null = null;

const open = (p: Proposal) => p.state === 'ready';
const clean = (p: Proposal) => open(p) && p.status === 'ok';

/** The question view (step 1's `state`) from the store. */
function derive(s: Pick<Store, 'runs' | 'batch' | 'view'>): MakeState {
  if (s.view?.kind !== 'question') return { phase: 'idle' };
  const run = s.runs[s.view.questionId];
  if (!run) return { phase: 'idle' };
  const inBatch = s.batch?.questionIds.includes(run.questionId) ?? false;
  return {
    phase: 'run',
    questionId: run.questionId,
    questionNo: run.questionNo,
    running: inBatch && (s.batch?.running ?? false),
    proposals: run.proposals,
    skips: run.skips,
    ...(inBatch && s.batch?.fatal ? { fatal: s.batch.fatal } : {}),
    job: inBatch ? (s.batch?.job ?? null) : null,
    stale: run.stale,
  };
}

/** The questions the view covers: one, or the last whole-paper run's. */
function inView(s: Pick<Store, 'view' | 'batch' | 'runs'>): string[] {
  if (s.view?.kind === 'question') return [s.view.questionId];
  if (s.view?.kind === 'paper' && s.batch?.scope === 'paper') return s.batch.questionIds.filter((id) => s.runs[id]);
  return [];
}

export const useMakeDiagrams = create<Store>((set, get) => {
  /** Every change goes through here: the question view follows, and what is undecided is kept. */
  const put = (partial: Partial<Store>, keep = true) => {
    const next = { ...get(), ...partial };
    set({ ...partial, state: derive(next) });
    if (keep) scheduleSave();
  };
  const scheduleSave = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      const { worksheetId, runs } = get();
      if (worksheetId) void kept().save(worksheetId, runs);
    }, 400);
  };
  const patchRun = (questionId: string, fn: (run: QuestionRun) => Partial<QuestionRun>) => {
    const run = get().runs[questionId];
    if (run) put({ runs: { ...get().runs, [questionId]: { ...run, ...fn(run) } } });
  };
  const allProposals = () => Object.values(get().runs).flatMap((r) => r.proposals);

  /** A different paper: its runs, not the last one's. */
  const ensurePaper = (worksheetId: string) => {
    if (get().worksheetId === worksheetId) return;
    controller?.abort();
    controller = null;
    put({ worksheetId, runs: {}, batch: null, view: null, confirm: null }, false);
  };

  async function run(questionIds: string[], scope: Batch['scope'], only?: Set<string>): Promise<void> {
    const { worksheet, sides, readOnly } = paper();
    if (readOnly) return;
    ensurePaper(worksheet.id);
    const triages = questionIds.flatMap((id) => triageQuestion(worksheet, id, sides) ?? []);
    if (!triages.length) {
      if (scope === 'question') put({ view: null });
      return;
    }
    if (controller) {
      controller.abort();
      put({ runs: settleUnfinished(get().runs) }, false);
    }
    const own = new AbortController();
    controller = own;
    const runs = { ...get().runs };
    const todo: Triage[] = [];
    const priorAll: Proposal[] = [];
    for (const t of triages) {
      const before = runs[t.questionId];
      const prior = before?.proposals ?? [];
      const jobs = only ? t.jobs.filter((j) => only.has(j.id)) : t.jobs;
      const keepers = prior.filter((p) => !jobs.some((j) => j.id === p.job.id));
      priorAll.push(...keepers);
      runs[t.questionId] = {
        questionId: t.questionId,
        questionNo: t.questionNo,
        proposals: order(t, [...keepers, ...jobs.map((job): Proposal => ({ job, state: 'waiting', findings: [] }))]),
        skips: t.skips,
        stale: before?.stale ?? [],
        madeAt: jobs.length ? Date.now() : (before?.madeAt ?? Date.now()),
      };
      todo.push({ ...t, jobs });
    }
    const jobIds = todo.flatMap((t) => t.jobs.map((j) => j.id));
    const warm = new Set<AiFeature>();
    const estimates = todo.flatMap((t) => triageEstimate(worksheet, t, sides, warm) ?? []);
    put({ runs, batch: { scope, questionIds: triages.map((t) => t.questionId), jobIds, running: jobIds.length > 0, job: estimates.length ? addJobs(...estimates) : null } });
    if (!jobIds.length) return;
    const resolved = await env.resolve();
    if (own.signal.aborted || controller !== own) return;
    const waitingToNotRun = () => {
      const next = { ...get().runs };
      for (const id of Object.keys(next)) next[id] = { ...next[id], proposals: next[id].proposals.map((p) => (p.state === 'waiting' ? { ...p, state: 'notRun' as const } : p)) };
      return next;
    };
    if (!resolved.ok) {
      const batch = get().batch;
      return put({ runs: waitingToNotRun(), batch: batch && { ...batch, running: false, fatal: resolved.error } });
    }
    const update = (p: Proposal) => {
      if (controller !== own) return;
      patchRun(p.job.questionId, (r) => ({ proposals: r.proposals.map((x) => (x.job.id === p.job.id ? p : x)) }));
    };
    const result = await runJobs(worksheet, todo, sides, resolved.deps, own.signal, update, priorAll);
    if (controller !== own) return;
    controller = null;
    const batch = get().batch;
    if (batch) put({ batch: { ...batch, running: false, fatal: result.fatal } });
  }

  /** Writes these proposals (bases first) in one commit; refused whole when any write is stale. */
  function write(ids: string[], editId?: string): void {
    const s = get();
    const store = useWorksheetStore.getState();
    if (store.readOnly || store.worksheet.id !== s.worksheetId) return;
    const side = sideOf(paper().sides);
    const byId = new Map(allProposals().map((p) => [p.job.id, p]));
    // A drawing on an earlier proposal brings it along when it is not in the paper yet.
    const wanted = new Set(ids);
    for (const id of ids) {
      const base = byId.get(id)?.dependsOn;
      if (base && byId.get(base)?.state === 'ready') wanted.add(base);
    }
    // Bases first: in run order within a question, and questions in paper order.
    const list = Object.values(s.runs)
      .sort((a, b) => a.questionNo - b.questionNo)
      .flatMap((r) => r.proposals)
      .filter((p) => wanted.has(p.job.id) && open(p));
    const copyIds = new Map(list.map((p) => [p.job.id, newId()]));
    const apply = (worksheet: Worksheet): { worksheet: Worksheet; blocks: Map<string, string> } | { stale: string[] } => {
      let ws = worksheet;
      const blocks = new Map<string, string>();
      const staleIds: string[] = [];
      for (const p of list) {
        const base = needsBase(p.write) ? byId.get(p.write.baseJobId) : undefined;
        const done = writeProposal(ws, p, side, base, copyIds.get(p.job.id));
        if ('stale' in done) staleIds.push(p.job.id);
        else {
          ws = done.worksheet;
          blocks.set(p.job.id, done.blockId);
        }
      }
      return staleIds.length ? { stale: staleIds } : { worksheet: ws, blocks };
    };
    const check = apply(store.worksheet);
    if ('stale' in check) {
      const runs = { ...s.runs };
      for (const id of check.stale) {
        const q = byId.get(id)?.job.questionId;
        if (q && runs[q]) runs[q] = { ...runs[q], stale: [...new Set([...runs[q].stale, id])] };
      }
      return put({ runs });
    }
    // One commit = one undo step.
    store.commit((draft) => {
      const done = apply(draft);
      return 'worksheet' in done ? done.worksheet : draft;
    });
    const accepted = new Set(list.map((p) => p.job.id));
    setStates(accepted, 'accepted');
    const editBlock = editId ? check.blocks.get(editId) : undefined;
    if (editBlock) set({ openCanvas: { blockId: editBlock } });
  }

  const setStates = (ids: ReadonlySet<string>, state: 'accepted' | 'discarded') => {
    const runs = { ...get().runs };
    for (const [qid, r] of Object.entries(runs)) {
      if (r.proposals.some((p) => ids.has(p.job.id))) runs[qid] = { ...r, proposals: r.proposals.map((p) => (ids.has(p.job.id) && p.state !== 'accepted' ? { ...p, state } : p)) };
    }
    put({ runs });
  };

  return {
    worksheetId: null,
    runs: {},
    batch: null,
    view: null,
    confirm: null,
    state: { phase: 'idle' },
    openCanvas: null,

    load(worksheetId) {
      if (get().worksheetId === worksheetId) return;
      ensurePaper(worksheetId);
      void kept()
        .load(worksheetId)
        .then((found) => {
          if (get().worksheetId !== worksheetId || !Object.keys(found).length) return;
          // A run started before the kept ones were read wins for its question.
          put({ runs: { ...found, ...get().runs } }, false);
        })
        .catch(() => {});
    },

    start(questionId) {
      if (paper().readOnly) return;
      get().load(paper().worksheet.id);
      put({ view: { kind: 'question', questionId }, confirm: null }, false);
      void run([questionId], 'question');
    },

    startPaper() {
      const { worksheet, readOnly } = paper();
      if (readOnly) return;
      get().load(worksheet.id);
      const { triages } = triagePaper(worksheet, useWorksheetStore.getState().mode.language);
      const sides = paper().sides;
      const runs = get().runs;
      // One run: each engine's first call is priced cold, the rest warm (estimate.ts), in paper order.
      const warm = new Set<AiFeature>();
      const rows: ConfirmRow[] = triages
        .filter((t) => t.jobs.length > 0)
        .map((t) => {
          const keptCount = (runs[t.questionId]?.proposals ?? []).filter(open).length;
          return { questionId: t.questionId, questionNo: t.questionNo, counts: countGroups(t), job: triageEstimate(worksheet, t, sides, warm), ticked: keptCount === 0, kept: keptCount };
        });
      const skipped = triages.filter((t) => !t.jobs.length && t.skips.length).map((t) => ({ questionId: t.questionId, questionNo: t.questionNo, skips: t.skips }));
      put({ view: { kind: 'paper', step: 'confirm' }, confirm: { rows, skipped, total: worksheet.questions.length } }, false);
    },

    tick(questionId, on) {
      const confirm = get().confirm;
      if (confirm) put({ confirm: { ...confirm, rows: confirm.rows.map((r) => (r.questionId === questionId ? { ...r, ticked: on } : r)) } }, false);
    },

    runPaper() {
      const confirm = get().confirm;
      const ids = confirm?.rows.filter((r) => r.ticked).map((r) => r.questionId) ?? [];
      if (!ids.length) return;
      put({ view: { kind: 'paper', step: 'run' } }, false);
      void run(ids, 'paper');
    },

    stop() {
      controller?.abort();
    },

    continueRun() {
      const s = get();
      if (s.batch?.running) return;
      const ids = inView(s);
      const left = ids.flatMap((id) => s.runs[id].proposals.filter((p) => p.state === 'notRun' || p.state === 'error').map((p) => p.job.id));
      if (!left.length) return;
      const scope = s.view?.kind === 'paper' ? 'paper' : 'question';
      const questions = ids.filter((id) => s.runs[id].proposals.some((p) => left.includes(p.job.id)));
      void run(scope === 'paper' ? ids : questions, scope, new Set(left));
    },

    accept(jobId, edit = false) {
      const p = allProposals().find((x) => x.job.id === jobId);
      if (!p || !open(p)) return;
      write([jobId], edit ? jobId : undefined);
    },

    acceptAll() {
      const s = get();
      const byId = new Map(allProposals().map((p) => [p.job.id, p]));
      const ids = inView(s)
        .flatMap((id) => s.runs[id].proposals)
        .filter((p) => clean(p) && (!p.dependsOn || clean(byId.get(p.dependsOn)!) || byId.get(p.dependsOn)?.state === 'accepted'))
        .map((p) => p.job.id);
      if (ids.length) write(ids);
    },

    discard(jobId) {
      // A drawing on this proposal goes with it.
      const gone = new Set([jobId, ...allProposals().filter((p) => p.dependsOn === jobId && p.state !== 'accepted').map((p) => p.job.id)]);
      setStates(gone, 'discarded');
    },

    discardRest() {
      const s = get();
      const ids = inView(s).flatMap((id) => s.runs[id].proposals.filter(undecided).map((p) => p.job.id));
      if (ids.length) setStates(new Set(ids), 'discarded');
    },

    openQuestion(questionId) {
      if (!get().runs[questionId]) return;
      put({ view: { kind: 'question', questionId } }, false);
    },

    backToPaper() {
      put({ view: { kind: 'paper', step: get().batch?.scope === 'paper' ? 'run' : 'confirm' } }, false);
    },

    close() {
      // What is undecided stays (7 days); a call in progress ends.
      const ended = controller !== null;
      controller?.abort();
      controller = null;
      const batch = get().batch;
      put({ view: null, confirm: null, ...(ended ? { runs: settleUnfinished(get().runs) } : {}), ...(batch?.running ? { batch: { ...batch, running: false } } : {}) });
    },

    canvasOpened() {
      set({ openCanvas: null });
    },
  };
});

/** Proposals in the triage's order of work (a continued run keeps its finished ones in place). */
function order(triage: Triage, proposals: Proposal[]): Proposal[] {
  const rank = new Map(triage.jobs.map((j, i) => [j.id, i]));
  return [...proposals].sort((a, b) => (rank.get(a.job.id) ?? 0) - (rank.get(b.job.id) ?? 0));
}

/** How many proposals of a question are waiting for the teacher (the on-page mark). */
export const toReview = (run: QuestionRun | undefined): number => (run ? run.proposals.filter(open).length : 0);
