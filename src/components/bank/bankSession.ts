import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { withRowTags } from '@/library/sharedTags';
import { planStimulusCopies, stimuliServing, type Stimulus } from '@/library/stimuli';
import type { BankRow } from '@/library/types';
import { takeDrqParts } from '@/model/drqParts';
import type { LayoutElement, Question, Worksheet } from '@/model/types';
import { worksheetStore, type WorksheetStore } from '@/storage';
import { useWorksheetStore } from '@/store/worksheetStore';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import type { UiLanguage } from '@/settings/language';
import { BANK_REVIEW_MESSAGES } from './messages';
import { outsidePaperNote } from './tabText';

/**
 * The editor side of the 題庫 tab: the request that opens it (the add rail, the empty
 * page), and the review of what was just inserted (the page highlight + the review bar).
 */

export interface BankReview {
  /** The open document the copies went into; another document ends the review. */
  worksheetId: string;
  questionIds: string[];
  index: number;
  summary: string;
  /** A type the paper does not normally take came in (`outsidePaperNote`): said, never refused. */
  note?: string;
  /** Reverts every insert of this review, only while the latest is still the latest edit. */
  undo: { run(): void; live(): boolean };
  /** Insert commits the review spans: consecutive inserts extend it (see `insertFromBank`). */
  commits: number;
  /** Where the teacher was inserting before the review's first insert. */
  anchorBefore?: string;
}

export interface BankSessionState {
  /** A counter, not a flag: every request opens the tab, even when it is already open. */
  openRequest: number;
  openBank(): void;
  review: BankReview | null;
  walk(step: 1 | -1): void;
  goTo(index: number): void;
  dismiss(): void;
  undo(): void;
}

export const useBankSession: UseBoundStore<StoreApi<BankSessionState>> = create<BankSessionState>((set, get) => ({
  openRequest: 0,
  openBank: () => set((state) => ({ openRequest: state.openRequest + 1 })),
  review: null,
  walk: (step) => {
    const review = get().review;
    if (!review || review.questionIds.length === 0) return;
    const count = review.questionIds.length;
    set({ review: { ...review, index: (review.index + step + count) % count } });
  },
  goTo: (index) => {
    const review = get().review;
    if (review && index >= 0 && index < review.questionIds.length) set({ review: { ...review, index } });
  },
  dismiss: () => set({ review: null }),
  undo: () => {
    const review = get().review;
    if (review?.undo.live()) review.undo.run();
    set({ review: null });
  },
}));

/** The review bar's line: how many copies the review holds. */
export const reviewSummary = (n: number, lang: UiLanguage = uiLanguage()) =>
  resolveMessages(BANK_REVIEW_MESSAGES, lang).added(n);

export interface InsertReport {
  /** Ids of the copies now in the paper, in order. */
  inserted: string[];
  /** Rows whose question was not found in its document (edited or deleted since the scan). */
  missing: BankRow[];
  /** Nothing was written: read-only, or the open document changed while loading. */
  refused?: 'readOnly' | 'otherDocument';
}

/** The questions behind some bank rows, read from their documents (never saved). */
export interface LoadedCopies {
  /** The open document when the read began; a commit into another is refused. */
  openId: string;
  /**
   * Each found question with the topic tags its row shows, the newest copy's (`withRowTags`),
   * and the shared stimulus serving it in its document, which goes in with it.
   */
  found: Array<{ question: Question; docId: string; stimulus?: Stimulus; order?: number }>;
  /** Rows whose question was not found in its document (edited or deleted since the scan). */
  missing: BankRow[];
}

/** Read each row's source document read-only, once per document. */
export async function loadBankCopies(
  rows: readonly BankRow[],
  source: Pick<WorksheetStore, 'load'> = worksheetStore,
): Promise<LoadedCopies> {
  const openId = useWorksheetStore.getState().worksheet.id;
  interface Read {
    questions: Map<string, Question>;
    stimuli: Map<string, Stimulus>;
    order: Map<string, number>;
  }
  const docs = new Map<string, Promise<Read | undefined>>();
  const questionsOf = (docId: string) => {
    let pending = docs.get(docId);
    if (!pending) {
      pending = source
        .load(docId)
        .then((doc): Read | undefined =>
          doc
            ? {
                questions: new Map(doc.questions.map((q) => [q.id, q])),
                stimuli: stimuliServing(doc),
                order: new Map(doc.flow.map((item, index) => [item.id, index])),
              }
            : undefined,
        )
        .catch(() => undefined);
      docs.set(docId, pending);
    }
    return pending;
  };

  const found: LoadedCopies['found'] = [];
  const missing: BankRow[] = [];
  for (const row of rows) {
    const read = await questionsOf(row.docId);
    const question = read?.questions.get(row.questionId);
    const stimulus = read?.stimuli.get(row.questionId);
    // The copy starts with every topic the bank shows for the question (`withRowTags`).
    if (question)
      found.push({
        question: withRowTags(question, row),
        docId: row.docId,
        ...(stimulus ? { stimulus, order: read?.order.get(row.questionId) } : {}),
      });
    else missing.push(row);
  }
  return { openId, found, missing };
}

/**
 * Copies of `rows`' questions into the open paper after the insert anchor: each source
 * document is loaded read-only (never saved), then **one** `insertQuestionCopies` call —
 * one commit, one ⌘Z — and the review starts on the copies.
 *
 * An insert straight after another (no edit between, the review still open) extends that
 * review rather than replacing it: ‹ › walks every copy, and Undo takes them all out.
 * `place.at` puts the copies at a flow gap instead (a drag from the tab, `bankDrag.tsx`);
 * `place.parts` takes only those parts of a DRQ, with the Sources they need (u-055m).
 */
export async function insertFromBank(
  rows: readonly BankRow[],
  summary: (count: number) => string = reviewSummary,
  source: Pick<WorksheetStore, 'load'> = worksheetStore,
  { parts, ...place }: { at?: number; parts?: readonly string[] } = {},
): Promise<InsertReport> {
  if (useWorksheetStore.getState().readOnly) return { inserted: [], missing: [], refused: 'readOnly' };
  const read = await loadBankCopies(rows, source);
  if (!parts) return commitBankCopies(read, { summary, ...place });
  return commitBankCopies({ ...read, found: read.found.map((entry) => ({ ...entry, question: takeDrqParts(entry.question, parts) })) }, { summary, ...place });
}

/** The synchronous half of `insertFromBank`: one commit of what `loadBankCopies` read. */
export function commitBankCopies(
  { openId, found: given, missing }: LoadedCopies,
  {
    summary = reviewSummary,
    at,
    leads,
    patch,
  }: {
    summary?: (count: number) => string;
    at?: number;
    /** Per found question, layout elements to print before its copy (the Past paper bank's stimuli, Arrange's topic headings). */
    leads?: readonly (LayoutElement | readonly LayoutElement[] | undefined)[];
    /** Paper-level fields written in the same commit as the copies (`insertQuestionCopies`). */
    patch?: Partial<Worksheet>;
  } = {},
): InsertReport {
  let found = given;
  const store = useWorksheetStore.getState();
  if (store.worksheet.id !== openId) return { inserted: [], missing, refused: 'otherDocument' };
  if (store.readOnly) return { inserted: [], missing, refused: 'readOnly' };
  if (!found.length) return { inserted: [], missing };
  // A question that shares a passage in its document brings the passage, once per group
  // (`library/stimuli.ts`); callers that planned their own (`leads`) are taken as they are.
  if (!leads && found.some((entry) => entry.stimulus)) {
    const plan = planStimulusCopies(found, new Set(), { keepRepeats: true });
    found = plan.entries;
    leads = plan.leads;
  }

  // Read before the commit: `live()` compares against the document as it is right now.
  const previous = useBankSession.getState().review;
  const extend = previous !== null && previous.worksheetId === store.worksheet.id && previous.undo.live();
  const anchorBefore = extend ? previous.anchorBefore : store.insertAnchorId;
  // Judged against the paper as it was: the copies themselves could change what it reads as.
  const note = outsidePaperNote(store.worksheet, found.map((entry) => entry.question.type)) ?? (extend ? previous.note : undefined);
  const inserted = store.insertQuestionCopies(
    found.map((entry) => entry.question),
    { fromDocId: found.map((entry) => entry.docId), ...(at !== undefined ? { at } : {}), ...(leads ? { leads } : {}), ...(patch ? { patch } : {}) },
  );
  if (!inserted.length) return { inserted, missing };
  const committed = useWorksheetStore.getState().worksheet;
  const live = () => useWorksheetStore.getState().worksheet === committed;
  const commits = extend ? previous.commits + 1 : 1;
  const questionIds = extend ? [...previous.questionIds, ...inserted] : inserted;
  useBankSession.setState({
    review: {
      worksheetId: committed.id,
      questionIds,
      index: extend ? previous.questionIds.length : 0,
      summary: summary(questionIds.length),
      ...(note ? { note } : {}),
      commits,
      ...(anchorBefore ? { anchorBefore } : {}),
      undo: {
        live,
        run: () => {
          if (!live()) return;
          const editor = useWorksheetStore.getState();
          // Each insert was its own commit with nothing between them (`extend` checked).
          for (let i = 0; i < commits; i++) editor.undo();
          // Back to where the teacher was inserting, not to the end.
          const after = useWorksheetStore.getState().worksheet;
          if (anchorBefore && [...after.questions, ...after.layout].some((item) => item.id === anchorBefore)) {
            editor.setInsertAnchor(anchorBefore);
          }
        },
      },
    },
  });
  return { inserted, missing };
}
