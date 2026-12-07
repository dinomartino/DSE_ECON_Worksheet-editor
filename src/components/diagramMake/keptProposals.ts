import { createIdbPictureStore, type PictureStore } from '@/components/studio/chat/chatPictures';
import type { Proposal, Skip } from '@/diagramMake/types';

/**
 * Proposals the teacher has not decided on yet, kept on this computer per paper (k-0764 plan
 * choice 4): closing the dialog or the paper by mistake does not throw away the credits a run
 * spent. They are kept outside the paper file (nothing saved in it changes, nothing to migrate):
 * IndexedDB `econ-make-diagrams`, one row per paper id, the same small store the imported pages
 * use (k-0670b). A question's proposals are kept `KEEP_DAYS` from the run that made them, then
 * dropped at the next load; a question with nothing left to decide is not kept at all.
 *
 * What comes back is only ever offered: every Accept checks that what a proposal was made from
 * is still in the paper, unchanged (`diagramMake/write.ts`), so a proposal from an older copy
 * of the paper is refused, never forced in.
 */
export const KEPT_DB = 'econ-make-diagrams';
export const KEEP_DAYS = 7;
const DAY = 86_400_000;

/** One question's run: its proposals, what the reading left alone, Accepts refused as stale, and when it ran. */
export interface QuestionRun {
  questionId: string;
  questionNo: number;
  proposals: Proposal[];
  skips: Skip[];
  stale: string[];
  madeAt: number;
}

export type Runs = Record<string, QuestionRun>;

interface KeptRow {
  v: 1;
  questions: Runs;
}

/** Still to decide: a proposal to accept or discard, or one a stop or an error left to make. */
export const undecided = (p: Proposal): boolean => p.state === 'ready' || p.state === 'notRun' || p.state === 'error';

/** What is worth keeping: questions with something undecided, a call in flight saved as not made yet. */
export function keepable(runs: Runs): Runs {
  const out: Runs = {};
  for (const [id, run] of Object.entries(runs)) {
    const proposals = run.proposals.map((p) => (p.state === 'waiting' || p.state === 'running' ? { ...p, state: 'notRun' as const } : p));
    if (proposals.some(undecided)) out[id] = { ...run, proposals };
  }
  return out;
}

const isRun = (x: unknown): x is QuestionRun => {
  const r = x as QuestionRun;
  return (
    typeof r === 'object' &&
    r !== null &&
    typeof r.questionId === 'string' &&
    typeof r.questionNo === 'number' &&
    typeof r.madeAt === 'number' &&
    Array.isArray(r.proposals) &&
    r.proposals.every((p) => typeof p === 'object' && p !== null && typeof p.job?.id === 'string' && typeof p.job?.kind === 'string' && typeof p.state === 'string') &&
    Array.isArray(r.skips) &&
    Array.isArray(r.stale)
  );
};

/** A kept row read back: unreadable rows and questions older than `KEEP_DAYS` are dropped, one by one. */
export function readKept(text: string | undefined, now: number): Runs {
  if (!text) return {};
  let row: KeptRow;
  try {
    row = JSON.parse(text) as KeptRow;
  } catch {
    return {};
  }
  if (!row || row.v !== 1 || typeof row.questions !== 'object' || row.questions === null) return {};
  const out: Runs = {};
  for (const [id, run] of Object.entries(row.questions)) {
    if (isRun(run) && run.questionId === id && now - run.madeAt < KEEP_DAYS * DAY) out[id] = run;
  }
  return out;
}

export interface KeptStore {
  load(worksheetId: string): Promise<Runs>;
  /** Keeps what is undecided (an empty row when nothing is); false when it could not be kept. */
  save(worksheetId: string, runs: Runs): Promise<boolean>;
}

/** The store over a picture store's rows (its `dataUrl` holds the JSON); a paper untouched for `KEEP_DAYS` is tidied at the first load. */
export function createKeptStore(rows: PictureStore, now: () => number = Date.now): KeptStore {
  let tidied = false;
  return {
    async load(worksheetId) {
      if (!tidied) {
        tidied = true;
        void rows.prune(new Set([worksheetId]), now() - KEEP_DAYS * DAY).catch(() => []);
      }
      const found = await rows.getAll([worksheetId]).catch(() => undefined);
      return readKept(found?.get(worksheetId), now());
    },
    async save(worksheetId, runs) {
      try {
        const row: KeptRow = { v: 1, questions: keepable(runs) };
        return await rows.putAll(new Map([[worksheetId, JSON.stringify(row)]]));
      } catch {
        return false;
      }
    },
  };
}

let shared: KeptStore | undefined;
export const keptStore = (): KeptStore => (shared ??= createKeptStore(createIdbPictureStore(globalThis.indexedDB, Date.now, KEPT_DB)));
