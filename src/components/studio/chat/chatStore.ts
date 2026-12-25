import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { aiErrorInfo } from '@/ai/errors';
import { groundingTally } from '@/ai/grounding';
import type { AiErrorInfo } from '@/ai/types';
import type { Side } from '@/model/textSlots';
import type { LanguageMode } from '@/model/types';
import { figureLang } from '@/questionStudio/figures';
import { asksNewFigures, onlyHowToWrite } from '@/questionStudio/sameQuestion';
import { lookupCode } from '@/syllabus';
import { STUDIO_GROUNDED_FEATURES, studioGrounding } from '@/questionStudio/grounding';
import type { PastPaperItem } from '@/pastpapers/pack';
import { notesClient } from '@/settings/grounding';
import { sidesOf, withReferences, type Compared, type RunInfo, type StudioEnv } from '@/questionStudio/session';
import { MAX_EXAMPLES, type Level, type LongReference, type Refinement, type SourceQuestion, type StudioDeps, type StudioDraft, type StudioOutcome, type StudioRequest } from '@/questionStudio/types';
import { referenceOfExample } from '@/questionChat/references';
import { putPicturesBack } from './chatPictures';
import type { ChatStorage, SaveReport } from './chatStorage';
import { type DrqChatDraft, drqsOf, drqShown, withDrqs, type AiTurn, type Chat, type ChatDraft, type ChatRef, type ChatSettings, type ChangeHow, type LongRef, type Note, type SavedPlan, type SavedThread, type Step, type Turn } from './chatTypes';
import { applyEvent, emptyLive } from '@/questionStudio/stream';
import { hasWarning } from '@/questionStudio/validate';
import { applyEdit, type DraftEdit } from '@/questionStudio/edit';
import { changeUnderReview, firstVersion, keepChange, showing, undoChange, undoEdit, withAiVersion, withEdit } from './versions';
import type { LiveState, SourceQuestion as Source, StudioEvent } from '@/questionStudio/types';
import type { KeyPick, PickOutcome, StudioEngine } from './engine';
import { longActions, longRefOfDraft, nextDraftNo, type LongActions, type SentRefs, type WriterContext } from './longChat';
import type { LongEngine } from './longEngine';
import { drqActions, refOfDrq, type DrqActions, type DrqPaper, type DrqStart } from './drqChat';
import type { DrqEngine } from './drqEngine';
import { briefsOf, decide, editable, readLocally, recentOf, type IntentKind, type LocalRead, type TurnIntent } from './intent';
import type { DraftBrief, TurnPart, TurnRead } from '@/questionStudio/understand';
import { spentClient } from '@/ai/spent';
import type { TraceInput, TraceSink } from '../review/recorder';
import { outcomeNote, requestNote } from '../review/summary';

/**
 * The chat studio's one store (k-0516): every chat, the open one, and the run in progress.
 * A request is: read the reference (if any) → the AI picks the key point (step 1, u-lm1c) →
 * write on it (step 2, streamed when the engine can) → checks. Once drafts exist, every
 * message is read with them (k-0535, `intent.ts`): edit one draft, several or all, one more
 * like a draft, a question about a draft, or new ones, from any wording. Clear words and the
 * composer's chip act at once; anything else is read by the AI in the same step-1 request;
 * when it cannot tell which draft, the reply asks (draft buttons) instead of guessing. An
 * edit is a new version of its card (undo = an older version), never a new card. Nothing
 * reaches a paper here: Add in the tray does that (`deliver.ts`).
 */

export interface RunState {
  chatId: string;
  turnId: string;
  /** What the running write has shown so far (streamed words, checked drafts, figures; not saved). */
  live: LiveState;
  /** The request the running write asked (the drafts shown while it streams are drawn with it). */
  request?: StudioRequest;
  /** How many drafts this run writes (the placeholders before words arrive). */
  count: number;
  /** The draft being changed, when one is. */
  target?: string;
}

/** A save that did not keep everything, as the notice tells it. */
export interface SaveProblem extends Required<Pick<SaveReport, 'problem'>>, Omit<SaveReport, 'problem'> {
  /** The teacher closed its notice. */
  seen?: boolean;
}

/** The chat's state, with the DRQ actions of `drqChat.ts` (k-1029; they do nothing without `deps.drq`). */
export interface ChatState extends DrqActions {
  chats: Chat[];
  activeId: string;
  run?: RunState;
  /** The picked bank questions as they print (with their diagram), by source id, for this session's compare view. */
  items: Record<string, PastPaperItem>;
  /**
   * The last save could not keep everything (k-0551): this computer's storage is full, or it
   * failed. Raised as a notice (`ChatSaveNotice`); cleared by the next save that keeps all.
   */
  saveProblem?: SaveProblem;

  /** The teacher closed the save notice: not raised again until the problem changes. */
  dismissSaveProblem(): void;
  newChat(): void;
  openChat(id: string): void;
  /**
   * The ✦ Write panel's paper (a worksheet id): its newest chat, else a new one for it. New
   * chats started from there (`newChat`) stay that paper's.
   */
  openPaper(paper: string): void;
  deleteChat(id: string): void;
  /** Every chat of this paper (k-0817); nothing while a run goes. The open chat becomes a blank one for the paper. */
  deletePaperChats(paper: string): void;
  /**
   * All chat history in this list (k-0817): every chat, the pictures they named, their review
   * records; a blank chat is left. Nothing while a run goes.
   */
  clearAll(): void;
  setSettings(patch: Partial<ChatSettings>): void;
  /** False when already there or `MAX_EXAMPLES` reached. */
  addReference(source: SourceQuestion, keyPoint?: string, item?: PastPaperItem): boolean;
  removeReference(id: string): void;
  /** Every reference chip leaves the box (k-0901: Go on a New plan; the run keeps what it was sent with). */
  clearReferences(): void;
  /** A long question to write like (k-0827); false when already there or 3 references are picked. Only with `deps.long`. */
  addLongReference: LongActions['addLongReference'];
  /** Another try at an LQ draft: a new version of its card (k-0827). */
  tryAgainLong: LongActions['tryAgainLong'];
  /**
   * The teacher's message. `draftId`: about that draft (the composer's chip). `asNew`: the
   * teacher took the composer's guess away: write new ones, no reading.
   */
  /** `quiet`: the words are already in the chat (a plan card's Go): add only the reply. */
  send(text: string, draftId?: string, opts?: { asNew?: boolean; quiet?: boolean }): Promise<void>;
  /** The answer to "Which draft do you mean?": a draft number, every draft offered, or new ones. */
  answerWhich(turnId: string, choice: number | 'all' | 'new'): Promise<void>;
  /** A quick change on one draft (the card's Harder / Easier / Another). */
  change(draftId: string, how: Exclude<ChangeHow, 'change'>): Promise<void>;
  /** The teacher changes the AI's pick (never required). Asks before rewriting existing drafts. */
  changePick(code: string): void;
  answerRewrite(turnId: string, answer: 'rewrite' | 'keep'): Promise<void>;
  setDraftState(draftId: string, state: 'open' | 'accepted' | 'rejected'): void;
  /** Back to an older version of a draft (the current one becomes the newest older one). */
  restoreVersion(draftId: string, index: number): void;
  /** Show this version of a draft (by its id, from the version list): Add, the page and the AI use it. Nothing renumbers (k-0530). */
  showVersion(draftId: string, versionId: string): void;
  /**
   * The teacher's own edit of the version shown (k-0530): no AI, no credits. The local checks
   * run again; on an AI version it makes a new 「你修改」 version, on their own it updates it.
   */
  editDraft(draftId: string, edit: DraftEdit): Promise<void>;
  /** Back to the version the shown edit came from. */
  undoEdit(draftId: string): void;
  /** An AI change's review (k-0964 C): Keep it (the review closes). */
  keepChange(draftId: string): void;
  /** Undo it: the version it changed is shown again (the change stays in the version list). */
  undoChange(draftId: string): void;
  /** Try again: the same ask, from the version it changed, as a new version. */
  tryChangeAgain(draftId: string): Promise<void>;
  delivered(draftIds: readonly string[], questions?: ReadonlyMap<string, string>): void;
  /** The version of an accepted DRQ its question holds now (k-1058): Put it in, and its ⌘Z. */
  setDrqInPaper(id: string, inPaper: { question: string; at: number }): void;
  /** Added drafts back to open (their question was undone in the paper: the ✦ Write panel). */
  undelivered(draftIds: readonly string[]): void;
  stop(): void;
  retry(turnId: string): Promise<void>;
  /** The error notice closed: the reply keeps its line, the notice is not raised again. */
  dismissError(turnId: string): void;
  /**
   * A closed question or rewrite thread kept in chat `chatId` (k-0876 step 1): a turn after that
   * many of its turns (after any thread already kept there), saved with the chat. `said` is the
   * words a build before k-0876 shows for it. Nothing when the chat is gone.
   */
  keepThread(chatId: string, after: number | undefined, thread: SavedThread, said: string): void;
  /**
   * A message the chat read before acting (k-0876 step 3): the teacher's words and a turn holding
   * the plan card or question back, in the open chat; `said` is its words for an older build.
   * Returns the turn's id (undefined when no chat is open).
   */
  addPlan(text: string, plan: SavedPlan, said: string): string | undefined;
  /**
   * A plan card's state, after Go, a choice, or the read's answer. `said`: its words for an older
   * build; `error`: the read failed (null clears it, for Try again).
   */
  setPlan(turnId: string, patch: Partial<SavedPlan>, opts?: { said?: string; error?: AiErrorInfo | null }): void;
  /**
   * A read plan's paper-chat part, run as read (k-0876 step 3): new questions (MC, or one LQ when
   * ⚙ says LQ), or drafts changed / one more like a draft, with no read of its own. `quiet`: the
   * words are already above the plan card.
   */
  runPlanned(job: PlannedJob, text: string, opts?: { quiet?: boolean }): Promise<void>;
}

/**
 * What `runPlanned` does: new questions (MC, or LQs one after another: the plan's type, whatever ⚙
 * is pinned to), these drafts changed (`another`: one more like the first), or an answer about
 * questions (`about`: them as the answer read sees them; `target`: the one asked about).
 */
export type PlannedJob =
  /** `level`: the plan's (k-0908, "for my weaker students"), this request only; absent = ⚙'s. MC only: an LQ's words carry it. */
  /** `likeLong`: "one more like Q3 (draft)" on an LQ draft (k-0901): that draft goes as the LQ to write like, under the plan's name for it. */
  | { kind: 'new'; qtype?: 'mc' | 'lq'; count?: number; level?: Level; likeLong?: { draftId: string; label: string } }
  /** A whole DRQ (k-1029): its plan first; the teacher's Write makes the rest. */
  | { kind: 'drq'; start?: Omit<DrqStart, 'text'>; likeLong?: { draftId: string; label: string } }
  /** `level`: with `another`, one more at the plan's level (k-0908). */
  /** `options`: the option letters (0 = A) the words or chips named, with `parts` (k-0964 C: the rest stays word for word). */
  | { kind: 'change'; draftIds: readonly string[]; how: ChangeHow | 'reword' | 'focus'; parts: readonly TurnPart[]; options?: readonly number[]; level?: Level }
  /**
   * `instead`: when the answer read says the words want a change (k-0964), the plan card to show
   * in the reply's place (waiting for Go) and its words; undefined keeps the reply (or `none`).
   */
  | { kind: 'answer'; about: readonly DraftBrief[]; target: number; none: string; instead?: (read: TurnRead) => { plan: SavedPlan; said: string } | undefined };

/** The most LQs one New plan writes, one after another (each is one whole request). */
export const MAX_PLANNED_LQS = 3;

export interface ChatDeps {
  env: StudioEnv;
  engine: StudioEngine;
  storage: ChatStorage;
  language: () => LanguageMode;
  /** Starting settings for a new chat (tests); the count defaults to 1. */
  initialSettings?: Partial<Pick<ChatSettings, 'count'>>;
  now?: () => Date;
  newId?: () => string;
  /** After every run that reached the provider (the Trial kit records the teacher's own requests). A throw is ignored. */
  onRun?: (info: RunInfo) => void;
  /**
   * The review record (k-0598, develop builds on the desktop only): every reply's decisions and
   * AI calls, kept on this computer for "Export for review". Absent or off = nothing recorded.
   */
  trace?: TraceSink;
  /**
   * Long questions (k-0827): with it, a chat whose ⚙ says LQ writes one whole long question per
   * message (`longChat.ts`). Absent (the full-screen studio): MC only, as before.
   */
  long?: LongEngine;
  /** Whole DRQs (k-1029, develop builds): the ✦ Write tab's only. Absent: none can be planned. */
  drq?: DrqEngine;
  /** An accepted DRQ's question in the open paper (k-1058). Absent: a DRQ on the paper isn't changed here. */
  drqPaper?: DrqPaper;
}

/** A DRQ off the paper again: a draft, with nothing left of the question it was. */
function offPaper({ inPaper: _was, ...d }: DrqChatDraft): DrqChatDraft {
  void _was;
  return { ...d, state: 'open', versions: d.versions.map(({ paper: _paper, ...v }) => (void _paper, v)) };
}

/** A message being read with the drafts (k-0535): the computer's read, and the chip's draft. */
interface Reading {
  local: LocalRead;
  chip?: number;
}

/** The refinement an edit asks for: Harder / Easier for a short difficulty-only message, else the teacher's words. */
export function refinementFor(intent: Pick<TurnIntent, 'how' | 'parts'>, text: string, options?: readonly number[]): Refinement {
  const words = text.trim();
  const cjk = words.match(/[\u3400-\u9fff]/g)?.length ?? 0;
  const latin = words.replace(/[\u3400-\u9fff]/g, ' ').split(/\s+/).filter(Boolean).length;
  const short = latin + Math.ceil(cjk / 3) <= 6;
  if (intent.how !== 'change' && (short || !words)) return { kind: intent.how };
  return { kind: 'change', text: words, ...(intent.parts.length ? { parts: intent.parts, ...(options?.length ? { options } : {}) } : {}) };
}

export function createChatStore(deps: ChatDeps): UseBoundStore<StoreApi<ChatState>> {
  const now = () => (deps.now ? deps.now() : new Date()).toISOString();
  let seq = 0;
  const newId = deps.newId ?? (() => `c${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`);

  const blank = (paper?: string): Chat => ({
    v: 1,
    id: newId(),
    createdAt: now(),
    updatedAt: now(),
    refs: [],
    turns: [],
    drafts: [],
    picks: [],
    settings: { count: 1, level: 'same', language: deps.language(), ...deps.initialSettings },
    lastText: '',
    ...(paper ? { paper } : {}),
  });

  const stored = deps.storage.load();
  const first = blank();

  return create<ChatState>((set, get) => {
    let controller: AbortController | undefined;
    const lastAction = new Map<string, () => Promise<void>>();
    /** A New plan's level for its reply (k-0908), by AI turn: that request only, Try again too; ⚙ is left as set. */
    const turnLevels = new Map<string, Level>();
    /**
     * A planned New run's references, by AI turn, as they were when it was sent (k-0908; every
     * chip, k-0901): they leave the box at Go, with the message, while this reply (and its Try
     * again) still writes like them. Other replies read the box as before.
     */
    const turnRefs = new Map<string, SentRefs>();
    const mineOf = (chat: Chat | undefined, turnId: string): ChatRef[] => turnRefs.get(turnId)?.refs ?? (chat?.refs ?? []).filter((r) => r.who === 'you');
    const longOf = (chat: Chat | undefined, turnId?: string): LongRef[] => (turnId ? turnRefs.get(turnId)?.longRefs : undefined) ?? chat?.longRefs ?? [];

    const active = (): Chat => get().chats.find((c) => c.id === get().activeId) ?? get().chats[0];
    /** What a save reported: a problem raised (kept closed if the teacher closed the same one), or cleared. */
    const reported = (report: SaveReport | undefined | void) => {
      if (!report) return;
      const was = get().saveProblem;
      if (!report.problem) {
        if (was) set({ saveProblem: undefined });
        return;
      }
      const same = was && was.problem === report.problem && was.left === report.left && was.of === report.of;
      if (!same) set({ saveProblem: { problem: report.problem, left: report.left, of: report.of, ...(was?.seen && was.problem === report.problem ? { seen: true } : {}) } });
    };
    const save = () => {
      try {
        const report = deps.storage.save(get().chats);
        if (report instanceof Promise) report.then(reported, () => reported({ problem: 'error', left: 0, of: 0 }));
        else reported(report);
      } catch {
        reported({ problem: 'error', left: 0, of: 0 });
      }
    };

    // The saved chats' pictures, read back from where they are kept (k-0551); a run waits for them.
    let pictures: ReadonlyMap<string, string> = new Map();
    const ready: Promise<void> = deps.storage.restore
      ? deps.storage
          .restore(stored)
          .then((found) => {
            pictures = found;
            if (found.size) set({ chats: get().chats.map((c) => putPicturesBack(c, found)) });
          })
          .catch(() => undefined)
      : Promise.resolve();
    /** Changes one chat (and saves). */
    const edit = (chatId: string, fn: (chat: Chat) => Chat) => {
      set({ chats: get().chats.map((c) => (c.id === chatId ? { ...fn(c), updatedAt: now() } : c)) });
      save();
    };
    const editTurn = (chatId: string, turnId: string, fn: (turn: AiTurn) => AiTurn) =>
      edit(chatId, (c) => ({ ...c, turns: c.turns.map((t) => (t.id === turnId && t.role === 'ai' ? fn(t) : t)) }));
    const setStep = (chatId: string, turnId: string, step: Step) =>
      editTurn(chatId, turnId, (t) => {
        const at = t.steps.findIndex((s) => s.kind === step.kind && (s.kind !== 'change' || step.kind !== 'change' || s.draftNo === step.draftNo));
        return { ...t, steps: at < 0 ? [...t.steps, step] : t.steps.map((s, i) => (i === at ? step : s)) };
      });
    const addNote = (chatId: string, turnId: string, note: Note) => editTurn(chatId, turnId, (t) => ({ ...t, notes: [...t.notes, note] }));
    const running = () => get().run !== undefined;

    /** A line in the reply's review record (k-0598). Never throws. */
    const trace = (chatId: string, turnId: string, event: TraceInput | (() => TraceInput)) => {
      try {
        if (deps.trace?.on()) deps.trace.event(chatId, turnId, typeof event === 'function' ? event() : event);
      } catch {
        // A record that cannot be kept never takes the run down.
      }
    };

    /**
     * Set while a plan card's Go runs its words (k-0876 step 3): the teacher's bubble is already
     * above the card, so the run adds only its reply.
     */
    let quietUser = false;
    const pushTurns = (chatId: string, ...turns: Turn[]) => {
      const shown = quietUser ? turns.filter((t) => t.role !== 'user') : turns;
      quietUser = false;
      edit(chatId, (c) => ({ ...c, turns: [...c.turns, ...shown] }));
    };

    /** The examples with their pictures read (the engine sends them to a provider that reads pictures). Never throws. */
    const withPictures = async (given: readonly Source[], sides: readonly Side[]): Promise<Source[]> => {
      await ready;
      const examples = putPicturesBack(given, pictures);
      if (!deps.env.figures || examples.length === 0) return [...examples];
      try {
        // A paper in Chinese only gets the Chinese pictures where a question has them (k-0544).
        return await deps.env.figures(examples, figureLang(sides));
      } catch {
        return [...examples];
      }
    };

    const aiTurn = (): AiTurn => ({ id: newId(), role: 'ai', steps: [], notes: [], draftIds: [] });

    /**
     * The teacher's long references, for MC questions too (u-hojd: mixed references; a chat's
     * `longRefs` are only filled where ⚙ offers LQ): each one's words with its parts, marks and
     * scheme, in both languages (the request keeps the paper's), and its key point as a hint.
     */
    const longRefsOf = (refs: readonly LongRef[]): LongReference[] =>
      refs.map((r) => ({ label: r.example.label, text: referenceOfExample(r.example, ['en', 'zh']).text, ...(r.keyPoint ? { keyPoint: r.keyPoint } : {}) }));
    /** What the user's turn and the reply's read step list: the references of both kinds. */
    const refLabels = (chat: Chat): string[] => [...chat.refs.filter((r) => r.who === 'you').map((r) => r.source.label), ...(chat.longRefs ?? []).map((r) => r.example.label)];

    /**
     * What a planned New run is sent with (k-0901): the box's chips of both kinds, and "one more
     * like Q3 (draft)" on an LQ draft as the first LQ the teacher picked (its shape and topic too).
     */
    const sentOf = (chat: Chat, likeLong?: { draftId: string; label: string }): SentRefs => {
      const refs = chat.refs.filter((r) => r.who === 'you');
      const box = chat.longRefs ?? [];
      const draft = likeLong ? chat.longDrafts?.find((d) => d.id === likeLong.draftId) : undefined;
      // A DRQ draft (k-1029): the version on show, as the whole question it is.
      const drq = likeLong && !draft ? drqsOf(chat).find((d) => d.id === likeLong.draftId) : undefined;
      const like = !likeLong ? undefined : draft ? longRefOfDraft(draft, likeLong.label) : drq && drqShown(drq) ? refOfDrq(drq, likeLong.label) : undefined;
      if (!like) return { refs, longRefs: [...box] };
      const longRefs = [like, ...box.filter((r) => r.example.id !== like.example.id)].slice(0, Math.max(1, MAX_EXAMPLES - refs.length));
      return { refs, longRefs, ...(draft?.topic ? { topic: draft.topic } : {}) };
    };
    /** The box's chips leave it (k-0901): what a run was sent with is in `turnRefs`. The studio's own picks stay. */
    const clearBox = (chatId: string) =>
      edit(chatId, (c) => {
        if (!c.refs.some((r) => r.who === 'you') && !(c.longRefs ?? []).length) return c;
        const { longRefs: _was, ...rest } = c;
        void _was;
        return { ...rest, refs: c.refs.filter((r) => r.who !== 'you') };
      });

    const requestFor = (chat: Chat, text: string, picks: KeyPick[], level: Level = chat.settings.level, sent?: SentRefs): StudioRequest => {
      const mine = (sent?.refs ?? chat.refs.filter((r) => r.who === 'you')).map((r) => r.source);
      const long = longRefsOf(sent?.longRefs ?? chat.longRefs ?? []);
      // u-e05m: "the same question, change the numbers": the reference itself with new figures, as
      // long as the words name nothing else or the pick stayed on the reference's own key point.
      const keyPoint = (sent?.refs ?? chat.refs).find((r) => r.who === 'you')?.keyPoint;
      const again = mine.length > 0 && asksNewFigures(text) && (onlyHowToWrite(text) || (keyPoint !== undefined && picks[0] !== undefined && picks[0].code === lookupCode(keyPoint)?.keyPoint.code));
      return {
        keyPoint: picks[0]?.code ?? '',
        ...(picks[1] ? { alsoKeyPoints: [picks[1].code] } : {}),
        points: [],
        examples: mine,
        ...(long.length ? { longReferences: long } : {}),
        strict: mine.length > 0,
        ...(again ? { newFigures: true } : {}),
        count: chat.settings.count,
        level,
        shape: 'any',
        sides: sidesOf(chat.settings.language),
        note: text,
        ...(chat.concept ? { concept: chat.concept } : {}),
      };
    };

    /** Resolve the provider; an error lands on the turn. */
    async function resolve(chatId: string, turnId: string, signal: AbortSignal): Promise<{ deps: StudioDeps; compared: Compared } | undefined> {
      const resolved = await deps.env.resolve();
      if (signal.aborted) return undefined;
      if (!resolved.ok) {
        trace(chatId, turnId, { t: 'info', text: 'no provider', error: { kind: resolved.error.kind, message: resolved.error.message } });
        editTurn(chatId, turnId, (t) => ({ ...t, error: resolved.error }));
        return undefined;
      }
      // Every call of the reply goes into its review record (k-0598), when recording.
      let client = resolved.deps.client;
      try {
        if (deps.trace?.on()) client = deps.trace.client(chatId, turnId, client, resolved.deps.preset.id);
      } catch {
        // Unrecorded, never broken.
      }
      client = spentOn(chatId, turnId, client);
      return { deps: { ...resolved.deps, client }, compared: resolved.compared };
    }

    /**
     * Notes grounding (k-0819, as Draft this question, k-0806/k-0812): only the drafting requests
     * (`studio.write`) carry `ask`, only where the account may ground and "Use my notes" is on;
     * the pick, solve and diagram requests go as before. Off or not offered: the client itself.
     */
    const withNotes = (ready: StudioDeps, ask: ReturnType<typeof studioGrounding>, seen: Parameters<typeof notesClient>[2]): StudioDeps => {
      const client = notesClient(ready.client, ask, seen, STUDIO_GROUNDED_FEATURES);
      return client === ready.client ? ready : { ...ready, client };
    };
    /** Each call's charge from Mentor's receipt added to the reply's `spent` (k-0876 step 4). */
    const spentOn = (chatId: string, turnId: string, client: Parameters<typeof spentClient>[0]) =>
      spentClient(client, (credits) => editTurn(chatId, turnId, (t) => ({ ...t, spent: (t.spent ?? 0) + credits })));
    /** The reply was written with this many of Mentor's note passages (the most any of its drafts used). */
    const noteGrounded = (chatId: string, turnId: string, passages: number) => {
      if (passages > 0) editTurn(chatId, turnId, (t) => ({ ...t, grounded: Math.max(t.grounded ?? 0, passages) }));
    };

    const record = (info: RunInfo) => {
      try {
        deps.onRun?.(info);
      } catch {
        // A record that cannot be kept never takes the run down.
      }
    };

    /** A finished reply: nothing left spinning. */
    const settle = (chatId: string, turnId: string) =>
      editTurn(chatId, turnId, (t) => ({ ...t, steps: t.steps.map((s) => (s.state === 'run' ? { ...s, state: 'done' } : s)) }));

    const failTurn = (chatId: string, turnId: string, error: AiErrorInfo) => {
      trace(chatId, turnId, { t: 'info', text: 'reply failed', error: { kind: error.kind, message: error.message, ...(error.detail ? { detail: error.detail } : {}) } });
      editTurn(chatId, turnId, (t) => ({ ...t, error, steps: t.steps.map((s) => (s.state === 'run' ? { ...s, state: 'fail' } : s)) }));
    };

    /** Runs `body` as the one run; settles the run state whatever happens. */
    async function exclusive(chatId: string, turnId: string, count: number, body: (signal: AbortSignal) => Promise<void>, target?: string) {
      if (running()) return;
      const mine = new AbortController();
      controller = mine;
      set({ run: { chatId, turnId, live: emptyLive(), count, ...(target ? { target } : {}) } });
      try {
        if (deps.trace?.on()) deps.trace.begin(chatId, turnId);
      } catch {
        // Unrecorded.
      }
      try {
        await body(mine.signal);
      } finally {
        if (controller === mine) controller = undefined;
        set({ run: undefined });
        try {
          deps.trace?.end(chatId, turnId);
        } catch {
          // Unrecorded.
        }
      }
    }

    const hooksFor = (chatId: string, turnId: string, count: number, signal: AbortSignal, change = false) => ({
      signal,
      progress: (done: number, total: number, stage: string) => {
        if (stage === 'solve') {
          setStep(chatId, turnId, { kind: 'write', state: 'done', count });
          setStep(chatId, turnId, { kind: 'check', state: 'run' });
        } else if (stage !== 'references' && !change) setStep(chatId, turnId, { kind: 'write', state: 'run', count, done, total });
      },
      onEvent: (event: StudioEvent) => {
        if (event.type === 'stage') trace(chatId, turnId, { t: 'stage', stage: event.stage });
        else if (event.type === 'write') trace(chatId, turnId, { t: 'stage', stage: 'write', mode: event.mode, attempt: event.attempt });
        else if (event.type === 'references') trace(chatId, turnId, { t: 'stage', stage: `references found: ${event.count}` });
        const run = get().run;
        if (!run || run.turnId !== turnId) return;
        if (event.type === 'stage' && event.stage === 'diagram') {
          // Figures are drawn before the check (k-0534): writing is done once they start.
          if (!change) setStep(chatId, turnId, { kind: 'write', state: 'done', count });
          setStep(chatId, turnId, { kind: 'diagram', state: 'run' });
        }
        set({ run: { ...run, live: applyEvent(run.live, event) } });
      },
    });

    /** Writes on the chat's picks; `replace` = the open drafts give way to the new ones (a rewrite). */
    async function writeOn(chatId: string, turnId: string, text: string, signal: AbortSignal, replace = false) {
      const chat = get().chats.find((c) => c.id === chatId);
      if (!chat) return;
      const asked = requestFor(chat, text, chat.picks, turnLevels.get(turnId), turnRefs.get(turnId));
      if (!asked.keyPoint) {
        addNote(chatId, turnId, { kind: 'noPick' });
        return;
      }
      const ready = await resolve(chatId, turnId, signal);
      if (!ready) return;
      let request = asked;
      if (asked.examples.length === 0) {
        setStep(chatId, turnId, { kind: 'refs', state: 'run', labels: [] });
        request = await withReferences(asked, deps.env, { signal });
        const auto = request.examples.filter((e) => e.auto);
        setStep(chatId, turnId, { kind: 'refs', state: 'done', labels: auto.map((e) => e.label) });
        // The real questions the studio chose show in the reference bar (the AI's, not the teacher's).
        edit(chatId, (c) => ({ ...c, refs: [...c.refs.filter((r) => r.who === 'you'), ...auto.map((source): ChatRef => ({ source, who: 'ai' }))] }));
      }
      if (signal.aborted) return;
      // The reference's pictures go with it (read now: they are never saved with the chat).
      request = { ...request, examples: await withPictures(request.examples, request.sides) };
      if (signal.aborted) return;
      const count = request.count;
      setStep(chatId, turnId, { kind: 'write', state: 'run', count });
      const run = get().run;
      if (run?.turnId === turnId) set({ run: { ...run, request } });
      const avoid = (get().chats.find((c) => c.id === chatId)?.drafts ?? []).filter((d) => d.state !== 'rejected').map((d) => d.entry.draft);
      trace(chatId, turnId, () => ({ t: 'request', kind: 'write', request: { ...requestNote(request), avoid: replace ? 0 : avoid.length } }));
      let outcome: StudioOutcome;
      const tally = groundingTally();
      try {
        outcome = await deps.engine.write(request, withNotes(ready.deps, studioGrounding(request), tally.seen), hooksFor(chatId, turnId, count, signal), replace ? [] : avoid);
      } catch {
        failTurn(chatId, turnId, aiErrorInfo('badOutput', ready.deps.preset.id));
        return;
      }
      record({ kind: 'write', request, outcome, compared: ready.compared });
      trace(chatId, turnId, () => outcomeNote('write', outcome));
      if (!outcome.ok) {
        if (outcome.error.kind === 'cancelled') {
          editTurn(chatId, turnId, (t) => ({ ...t, steps: t.steps.map((s) => (s.state === 'run' ? { ...s, state: 'fail' } : s)) }));
          addNote(chatId, turnId, { kind: 'stopped' });
        } else failTurn(chatId, turnId, outcome.error);
        return;
      }
      setStep(chatId, turnId, { kind: 'write', state: 'done', count });
      noteGrounded(chatId, turnId, tally.passages());
      setStep(chatId, turnId, { kind: 'check', state: outcome.timedOut ? 'fail' : 'done' });
      settle(chatId, turnId);
      edit(chatId, (c) => {
        const kept = replace ? c.drafts.filter((d) => d.state !== 'open') : c.drafts;
        let no = nextDraftNo(c) - 1;
        const fresh = outcome.drafts.map((draft): ChatDraft => ({ id: newId(), no: ++no, entry: { draft: firstVersion(draft, now()), request }, older: [], state: 'open', turnId }));
        return {
          ...c,
          drafts: [...kept, ...fresh],
          turns: c.turns.map((t) => (t.id === turnId && t.role === 'ai' ? { ...t, draftIds: fresh.map((d) => d.id) } : t)),
        };
      });
      const made = outcome.drafts;
      addNote(chatId, turnId, {
        kind: 'written',
        ok: made.filter((d) => d.status === 'ok').length,
        look: made.filter((d) => d.status === 'look' && !hasWarning(d)).length,
        // Warned drafts (a failed check): shown like the rest (k-0531). The saved field keeps its old name.
        failed: made.filter((d) => hasWarning(d)).length,
      });
      // The drafts stand; what stopped the rest is said under them, with Try again (k-1039).
      if (outcome.timedOut) failTurn(chatId, turnId, outcome.timedOut);
      // The teacher's reference has a form the studio cannot write yet (k-0544): say so, once.
      const gap = outcome.notes.find((n) => n.id === 'run.referenceShape')?.params;
      if (gap) addNote(chatId, turnId, { kind: 'refShape', pictures: Number(gap.pictures) || 0, optionPictures: Number(gap.optionPictures) || 0, optionTables: Number(gap.optionTables) || 0 });
    }

    /** Sets fields of the running run, when it is this turn's. */
    const patchRun = (turnId: string, patch: Partial<RunState>) => {
      const run = get().run;
      if (run?.turnId === turnId) set({ run: { ...run, ...patch } });
    };

    /** Step 1 then 2 of a new request, inside a reply: the AI picks the key point, then writes on it. */
    async function pickAndWrite(chatId: string, turnId: string, text: string, signal: AbortSignal) {
      const mine = mineOf(get().chats.find((c) => c.id === chatId), turnId);
      setStep(chatId, turnId, { kind: 'pick', state: 'run', picks: [], by: 'ai' });
      const ready = await resolve(chatId, turnId, signal);
      if (!ready) return;
      const tagged = Object.fromEntries(mine.filter((r) => r.keyPoint).map((r) => [r.source.id, r.keyPoint as string]));
      const chatNow = get().chats.find((c) => c.id === chatId);
      const current = (chatNow?.picks ?? []).map((p) => p.code);
      const currentConcept = chatNow?.concept;
      const picked = await deps.engine.pick(
        {
          text,
          examples: await withPictures(mine.map((r) => r.source), sidesOf(chatNow?.settings.language ?? 'en')),
          ...(longOf(chatNow, turnId).length ? { longReferences: longRefsOf(longOf(chatNow, turnId)) } : {}),
          tagged,
          ...(current.length ? { current } : {}),
          ...(currentConcept ? { currentConcept } : {}),
        },
        ready.deps,
        signal,
      );
      trace(chatId, turnId, () => ({ t: 'decision', what: 'pick', value: picked }));
      if (!picked.ok) {
        failTurn(chatId, turnId, picked.error);
        return;
      }
      await writeWith(chatId, turnId, text, picked, signal);
    }

    /** Step 2 with step 1's answer: keep the picks (or the chat's, for a follow-up), then write. */
    async function writeWith(chatId: string, turnId: string, text: string, picked: Extract<PickOutcome, { ok: true }>, signal: AbortSignal) {
      // Nothing to go on in a follow-up ("the same in Chinese"): the chat's key point stands.
      const picks = picked.picks.length ? picked.picks : get().chats.find((c) => c.id === chatId)?.picks ?? [];
      setStep(chatId, turnId, { kind: 'pick', state: 'done', picks, by: picked.local ? 'computer' : 'ai' });
      // The concept (k-0554) comes with a new pick; a follow-up with nothing to go on keeps the chat's.
      edit(chatId, (c) => {
        const concept = picked.picks.length ? picked.concept : c.concept;
        const { concept: _old, ...rest } = c;
        void _old;
        return { ...rest, picks, lastText: text, ...(concept ? { concept } : {}) };
      });
      if (!picks.length) {
        addNote(chatId, turnId, { kind: 'noPick' });
        return;
      }
      await writeOn(chatId, turnId, text, signal);
    }

    /**
     * A message once drafts exist (k-0535): the same step-1 request also reads what it wants
     * and which draft(s), then the reply edits, answers, asks which draft, or writes new ones.
     */
    async function readAndAct(chatId: string, turnId: string, text: string, reading: Reading, signal: AbortSignal) {
      const chat = get().chats.find((c) => c.id === chatId);
      if (!chat) return;
      const mine = chat.refs.filter((r) => r.who === 'you');
      // The draft is known (the chip): only an answer is wanted, no key point, no syllabus.
      const onlyRead = reading.chip !== undefined;
      setStep(chatId, turnId, { kind: 'understand', state: 'run' });
      trace(chatId, turnId, { t: 'decision', what: 'localRead', value: { ...reading.local, ...(reading.chip !== undefined ? { chip: reading.chip } : {}) } });
      const ready = await resolve(chatId, turnId, signal);
      if (!ready) return;
      // The pre-router (k-0567, u-5sy9): on Mentor credits Jev reads it first; an edit, one more
      // like a draft or an unclear one is done now, without the main model's read. Not when the
      // words already read as new questions: those need the main read anyway, and Jev's round
      // trip would only delay it (k-0567's run: +5 s on Mentor dev, nothing saved).
      if (!onlyRead && deps.engine.read && reading.local.kind !== 'new') {
        const route = await deps.engine.read({ text, drafts: briefsOf(chat), recent: recentOf(chat), localParts: reading.local.parts }, ready.deps, signal);
        if (signal.aborted) return;
        trace(chatId, turnId, { t: 'decision', what: 'route', value: route ?? 'no answer (read by the main model)' });
        if (route?.route === 'act') {
          const intent: TurnIntent = { kind: route.kind, drafts: route.drafts, how: route.how ?? reading.local.how, parts: route.parts ?? reading.local.parts };
          trace(chatId, turnId, { t: 'decision', what: 'intent', value: { ...intent, by: 'jev' } });
          setStep(chatId, turnId, { kind: 'understand', state: 'done', intent: intent.kind, drafts: intent.drafts, by: 'ai' });
          return act(chatId, turnId, intent, text, route.wanted, signal);
        }
      }
      const tagged = Object.fromEntries(mine.filter((r) => r.keyPoint).map((r) => [r.source.id, r.keyPoint as string]));
      const current = chat.picks.map((p) => p.code);
      const picked = await deps.engine.pick(
        {
          text,
          examples: onlyRead ? [] : await withPictures(mine.map((r) => r.source), sidesOf(chat.settings.language)),
          ...(!onlyRead && longOf(chat).length ? { longReferences: longRefsOf(longOf(chat)) } : {}),
          tagged,
          ...(current.length ? { current } : {}),
          ...(chat.concept ? { currentConcept: chat.concept } : {}),
          drafts: briefsOf(chat, reading.chip),
          recent: recentOf(chat),
          ...(reading.chip !== undefined ? { target: reading.chip } : {}),
          picks: !onlyRead,
        },
        ready.deps,
        signal,
      );
      trace(chatId, turnId, () => ({ t: 'decision', what: 'pick', value: picked }));
      if (!picked.ok) {
        failTurn(chatId, turnId, picked.error);
        return;
      }
      const intent = decide(reading.local, picked.turn);
      trace(chatId, turnId, { t: 'decision', what: 'intent', value: { ...intent, by: picked.turn ? 'ai' : 'computer' } });
      setStep(chatId, turnId, { kind: 'understand', state: 'done', intent: intent.kind, drafts: intent.drafts, by: picked.turn ? 'ai' : 'computer' });
      if (intent.kind !== 'new') return act(chatId, turnId, intent, text, reading.local.kind, signal);
      patchRun(turnId, { count: chat.settings.count });
      if (refLabels(chat).length) setStep(chatId, turnId, { kind: 'read', state: 'done', labels: refLabels(chat) });
      await writeWith(chatId, turnId, text, picked, signal);
    }

    /** What the read said, done in this reply: edit, one more like a draft, an answer, or a question back. */
    async function act(chatId: string, turnId: string, intent: TurnIntent, text: string, wanted: IntentKind, signal: AbortSignal) {
      const chat = get().chats.find((c) => c.id === chatId);
      if (!chat) return;
      let targets = intent.drafts.map((n) => chat.drafts.find((d) => d.no === n && editable(d))).filter((d): d is ChatDraft => d !== undefined);
      // One draft open: "which draft?" has one answer (k-0600: "help me regen the graph" asked it).
      // A change or one more like it goes ahead on it; a question still needs the AI's answer.
      const open = chat.drafts.filter(editable);
      if ((intent.kind === 'unsure' || targets.length === 0) && open.length === 1 && wanted !== 'ask' && intent.kind !== 'ask') {
        targets = open;
        intent = { ...intent, kind: wanted === 'another' ? 'another' : 'edit', drafts: [open[0].no] };
        trace(chatId, turnId, { t: 'decision', what: 'intent', value: { ...intent, by: 'computer', oneDraft: true } });
        setStep(chatId, turnId, { kind: 'understand', state: 'done', intent: intent.kind, drafts: intent.drafts, by: 'computer' });
      }
      if (intent.kind === 'unsure' || targets.length === 0) {
        const options = (intent.drafts.length ? intent.drafts : chat.drafts.filter(editable).map((d) => d.no)).filter((n) => chat.drafts.some((d) => d.no === n && editable(d)));
        const kind = wanted === 'ask' || wanted === 'another' ? wanted : 'edit';
        editTurn(chatId, turnId, (t) => ({ ...t, ask: { kind: 'which', text, wanted: kind, options, how: intent.how, parts: intent.parts } }));
        settle(chatId, turnId);
        return;
      }
      if (intent.kind === 'ask') {
        settle(chatId, turnId);
        if (intent.reply) addNote(chatId, turnId, { kind: 'reply', text: intent.reply, draftNo: targets[0].no });
        else addNote(chatId, turnId, { kind: 'noReply', draftNo: targets[0].no });
        editTurn(chatId, turnId, (t) => ({ ...t, draftIds: targets.map((d) => d.id) }));
        return;
      }
      if (intent.kind === 'another') return changeIn(chatId, turnId, [targets[0].id], { kind: 'another' }, signal);
      await changeIn(chatId, turnId, targets.map((d) => d.id), refinementFor(intent, text), signal);
    }

    /** Draft(s) changed (or one more like it) in this reply: each a new version of its own card, never a new card (but Another). */
    async function changeIn(chatId: string, turnId: string, ids: readonly string[], refinement: Refinement, signal: AbortSignal) {
      const how: ChangeHow = refinement.kind;
      const first = get().chats.find((c) => c.id === chatId)?.drafts.find((d) => d.id === ids[0]);
      if (!first) return;
      // A change stays on the draft's own key point (whatever the chat's pick is now).
      setStep(chatId, turnId, { kind: 'pick', state: 'done', picks: [{ code: first.entry.request.keyPoint, reason: '' }], by: 'draft' });
      const ready = await resolve(chatId, turnId, signal);
      if (!ready) return;
      const done: string[] = [];
      for (const draftId of ids) {
        if (signal.aborted) break;
        const chat = get().chats.find((c) => c.id === chatId);
        const target = chat?.drafts.find((d) => d.id === draftId);
        if (!chat || !target) continue;
        patchRun(turnId, { target: draftId, count: 1, live: emptyLive() });
        setStep(chatId, turnId, { kind: 'change', state: 'run', draftNo: target.no, how });
        // The current version is what changes (an older one the teacher picked back, too).
        const others = chat.drafts.filter((d) => d.id !== draftId && d.state !== 'rejected').map((d) => d.entry.draft);
        trace(chatId, turnId, () => ({ t: 'request', kind: 'refine', request: requestNote(target.entry.request), refinement, target: { no: target.no, id: target.entry.draft.id } }));
        let outcome: StudioOutcome;
        const tally = groundingTally();
        const ask = studioGrounding(target.entry.request, refinement.kind === 'change' ? refinement.text : '');
        try {
          outcome = await deps.engine.refine(target.entry.request, target.entry.draft, refinement, others, withNotes(ready.deps, ask, tally.seen), hooksFor(chatId, turnId, 1, signal, true));
        } catch {
          failTurn(chatId, turnId, aiErrorInfo('badOutput', ready.deps.preset.id));
          return;
        }
        record({ kind: 'refine', request: target.entry.request, outcome, compared: ready.compared });
        trace(chatId, turnId, () => outcomeNote('refine', outcome));
        if (!outcome.ok) {
          if (outcome.error.kind === 'cancelled') {
            editTurn(chatId, turnId, (t) => ({ ...t, steps: t.steps.map((s) => (s.state === 'run' ? { ...s, state: 'fail' } : s)) }));
            addNote(chatId, turnId, { kind: 'stopped' });
          } else failTurn(chatId, turnId, outcome.error);
          break;
        }
        const made = outcome.drafts[0];
        setStep(chatId, turnId, { kind: 'change', state: 'done', draftNo: target.no, how });
        noteGrounded(chatId, turnId, tally.passages());
        if (!made) continue;
        if (how === 'another') {
          let no = 0;
          let freshId = '';
          edit(chatId, (c) => {
            no = nextDraftNo(c);
            const fresh: ChatDraft = { id: newId(), no, entry: { draft: firstVersion(made, now(), 'another'), request: target.entry.request }, older: [], state: 'open', turnId };
            freshId = fresh.id;
            const at = c.drafts.findIndex((d) => d.id === draftId);
            return { ...c, drafts: [...c.drafts.slice(0, at + 1), fresh, ...c.drafts.slice(at + 1)] };
          });
          done.push(freshId);
          addNote(chatId, turnId, { kind: 'another', draftNo: no });
        } else {
          let version = 1;
          edit(chatId, (c) => ({
            ...c,
            drafts: c.drafts.map((d) => {
              if (d.id !== draftId) return d;
              // A new version on top of the one shown (k-0530: numbered once, never renumbered).
              // A change in words keeps what it asked (k-0964 C): the card's review, its Undo and Try again.
              const next = withAiVersion(d, made, how, refinement.kind === 'change' ? refinement.text : '', now(), refinement.kind === 'change' ? refinement : undefined);
              version = next.entry.draft.version ?? next.older.length + 1;
              // Changed: read it again, so it is open (not accepted) until the teacher says.
              return { ...next, state: 'open' };
            }),
          }));
          done.push(draftId);
          addNote(chatId, turnId, { kind: 'changed', draftNo: target.no, version });
          if (outcome.notes.some((n) => n.id === 'run.figureNotRedrawn')) addNote(chatId, turnId, { kind: 'figureKept', draftNo: target.no });
        }
        // The change stands; no other draft is asked for after a timeout (k-1039).
        if (outcome.timedOut) {
          failTurn(chatId, turnId, outcome.timedOut);
          break;
        }
      }
      settle(chatId, turnId);
      if (done.length) editTurn(chatId, turnId, (t) => ({ ...t, draftIds: done }));
    }

    /** A new message: its turns, then pick → write (no drafts yet, or "write new ones"), or read → act. */
    async function request(text: string, reading?: Reading, level?: Level, sent?: SentRefs) {
      const chat = active();
      const chatId = chat.id;
      const labels = sent ? [...sent.refs.map((r) => r.source.label), ...sent.longRefs.map((r) => r.example.label)] : refLabels(chat);
      const user: Turn = { id: newId(), role: 'user', text, refs: labels, ...(reading?.chip !== undefined ? { draftNo: reading.chip } : {}) };
      const ai = aiTurn();
      pushTurns(chatId, user, ai);
      if (level) turnLevels.set(ai.id, level);
      if (sent) turnRefs.set(ai.id, sent);
      lastAction.set(ai.id, () => request(text, reading, level, sent));
      // While the message is read nothing is drawn as new: the placeholders come once it says "new".
      await exclusive(chatId, ai.id, reading ? 0 : chat.settings.count, async (signal) => {
        // A message being read shows the reference only once it turns out to be a new request.
        if (labels.length && !reading) setStep(chatId, ai.id, { kind: 'read', state: 'done', labels });
        if (reading) await readAndAct(chatId, ai.id, text, reading, signal);
        else await pickAndWrite(chatId, ai.id, text, signal);
      });
    }

    /**
     * A plan's answer about the paper's questions (k-0876 step 4, DESIGN § 3 "Answer"): nothing
     * changes. The same answer read a draft's question gets (`picks: false`: no key point, no
     * syllabus), given the questions asked about as the read's "drafts" (state `added`, by their
     * page numbers). `none`: the words when no answer comes back.
     */
    async function answerAbout(text: string, about: readonly DraftBrief[], target: number, none: string, instead?: Extract<PlannedJob, { kind: 'answer' }>['instead']) {
      const chat = active();
      const chatId = chat.id;
      const user: Turn = { id: newId(), role: 'user', text, refs: [] };
      const ai = aiTurn();
      pushTurns(chatId, user, ai);
      lastAction.set(ai.id, () => answerAbout(text, about, target, none, instead));
      await exclusive(chatId, ai.id, 0, async (signal) => {
        // No read step: its words name drafts, and the plan card above already says what this is.
        const ready = await resolve(chatId, ai.id, signal);
        if (!ready) return;
        const picked = await deps.engine.pick({ text, examples: [], tagged: {}, drafts: [...about], recent: [], target, picks: false }, ready.deps, signal);
        if (signal.aborted) return;
        trace(chatId, ai.id, () => ({ t: 'decision', what: 'intent', value: { answer: picked.ok ? (picked.turn ?? null) : picked.error.kind, about: about.map((b) => b.no) } }));
        if (!picked.ok) {
          failTurn(chatId, ai.id, picked.error);
          return;
        }
        settle(chatId, ai.id);
        const reply = picked.turn?.intent === 'ask' ? picked.turn.reply : '';
        // The read says the words want a change, not an answer (k-0964): its plan card waits for
        // Go in the reply's place, never "No answer came back" and never a change unasked.
        const card = !reply && picked.turn ? instead?.(picked.turn) : undefined;
        if (card) {
          editTurn(chatId, ai.id, (t) => ({ ...t, plan: card.plan, notes: [{ kind: 'reply', text: card.said, draftNo: 0 }] }));
          return;
        }
        addNote(chatId, ai.id, { kind: 'reply', text: reply || none, draftNo: target });
      });
    }

    /** Send's own work (`send` sets the quiet flag around it). */
    async function sendNow(text: string, draftId?: string, opts?: { asNew?: boolean }): Promise<void> {
      const words = text.trim();
      const chat = active();
      // ⚙ says LQ (k-0827): one whole long question; a draft chip is about an MC draft and goes on below.
      if (long && chat.settings.kind === 'lq' && !draftId) return long.sendLong(words);
      const chip = draftId ? chat.drafts.find((d) => d.id === draftId && editable(d)) : undefined;
      if (!words) {
        // An empty message with a reference (of either kind, u-hojd): "N more like this".
        if (chip || (!chat.refs.some((r) => r.who === 'you') && !(chat.longRefs ?? []).length)) return;
        return request(words);
      }
      if (opts?.asNew || chat.drafts.length === 0) return request(words);
      const local = readLocally(words, briefsOf(chat), { ...(chip ? { chip: chip.no } : {}), recent: recentOf(chat) });
      // Clear: act now, no reading request.
      if (local.sure && (local.kind === 'edit' || local.kind === 'another')) {
        const ids = local.drafts.map((n) => chat.drafts.find((d) => d.no === n && editable(d))?.id).filter((id): id is string => id !== undefined);
        if (ids.length) return changeDrafts(local.kind === 'another' ? ids.slice(0, 1) : ids, local.kind === 'another' ? { kind: 'another' } : refinementFor(local, words), words);
      }
      // A clear question about one draft needs only the answer: asked as if the chip were set.
      const about = chip?.no ?? (local.sure && local.kind === 'ask' && local.drafts.length === 1 ? local.drafts[0] : undefined);
      return request(words, { local, ...(about !== undefined ? { chip: about } : {}) });
    }

    /** Draft(s) changed with no reading request (the card's buttons, the chip, clear words), as one exchange. */
    async function changeDrafts(draftIds: readonly string[], refinement: Refinement, said: string) {
      const chat = active();
      const chatId = chat.id;
      const targets = draftIds.map((id) => chat.drafts.find((d) => d.id === id)).filter((d): d is ChatDraft => d !== undefined);
      if (!targets.length) return;
      const how: ChangeHow = refinement.kind;
      const user: Turn = {
        id: newId(),
        role: 'user',
        text: said,
        refs: [],
        draftNo: targets[0].no,
        ...(targets.length > 1 ? { draftNos: targets.map((d) => d.no) } : {}),
        ...(said ? {} : { how }),
      };
      const ai = aiTurn();
      pushTurns(chatId, user, ai);
      lastAction.set(ai.id, () => changeDrafts(draftIds, refinement, said));
      await exclusive(
        chatId,
        ai.id,
        1,
        (signal) => {
          trace(chatId, ai.id, { t: 'decision', what: 'localRead', value: { acted: said ? 'clear words, read on this computer (no AI read)' : "the draft's own button", drafts: targets.map((d) => d.no), refinement } });
          return changeIn(chatId, ai.id, targets.map((d) => d.id), refinement, signal);
        },
        targets[0].id,
      );
    }

    const writer: WriterContext = {
      active,
      chat: (chatId) => get().chats.find((c) => c.id === chatId),
      edit,
      editTurn,
      setStep,
      addNote,
      pushTurns,
      aiTurn,
      newId,
      running,
      exclusive: (chatId, turnId, count, body) => exclusive(chatId, turnId, count, body),
      failTurn,
      settle,
      noteGrounded,
      traced: (chatId, turnId, client, provider) => {
        let traced = client;
        try {
          if (deps.trace?.on()) traced = deps.trace.client(chatId, turnId, client, provider);
        } catch {
          // Unrecorded, never broken.
        }
        return spentOn(chatId, turnId, traced);
      },
      remember: (turnId, again) => lastAction.set(turnId, again),
    };
    const long: LongActions | undefined = deps.long ? longActions({ ...writer, engine: deps.long }) : undefined;
    const drq: DrqActions | undefined = deps.drq ? drqActions({ ...writer, engine: deps.drq, paper: deps.drqPaper ?? (() => undefined) }) : undefined;
    /** Nothing in it yet: reused, never stacked. */
    const used = (c: Chat) => c.turns.length > 0 || c.refs.length > 0 || (c.longRefs?.length ?? 0) > 0;

    return {
      chats: [first, ...stored],
      activeId: first.id,
      run: undefined,
      items: {},

      dismissSaveProblem: () => {
        const was = get().saveProblem;
        if (was && !was.seen) set({ saveProblem: { ...was, seen: true } });
      },

      newChat: () => {
        const current = active();
        // An empty chat is reused, never stacked.
        if (current && !used(current)) return;
        const chat = blank(current?.paper);
        set({ chats: [chat, ...get().chats.filter(used)], activeId: chat.id });
      },
      openPaper: (paper) => {
        const current = active();
        if (current?.paper === paper) return;
        const kept = get().chats.filter(used);
        const newest = kept.filter((c) => c.paper === paper).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
        if (newest) {
          set({ chats: kept, activeId: newest.id });
          return;
        }
        const chat = blank(paper);
        set({ chats: [chat, ...kept], activeId: chat.id });
      },
      openChat: (id) => {
        if (get().chats.some((c) => c.id === id)) set({ activeId: id, chats: get().chats.filter((c) => c.id === id || used(c)) });
      },
      deleteChat: (id) => {
        // Its reply would be paid for and have nowhere to go.
        if (get().run?.chatId === id) controller?.abort();
        try {
          deps.trace?.forget(id);
        } catch {
          // Left behind: an export reads only the chats that exist.
        }
        const chats = get().chats.filter((c) => c.id !== id);
        if (chats.length === 0) chats.push(blank());
        set({ chats, activeId: get().activeId === id ? chats[0].id : get().activeId });
        save();
      },
      deletePaperChats: (paper) => {
        if (get().run) return;
        for (const c of get().chats.filter((each) => each.paper === paper)) {
          try {
            deps.trace?.forget(c.id);
          } catch {
            // Left behind: an export reads only the chats that exist.
          }
        }
        const kept = get().chats.filter((c) => c.paper !== paper);
        const chat = blank(paper);
        set({ chats: [chat, ...kept], activeId: chat.id });
        save();
      },
      clearAll: () => {
        if (get().run) return;
        for (const c of get().chats) {
          try {
            deps.trace?.forget(c.id);
          } catch {
            // Left behind: an export reads only the chats that exist.
          }
        }
        const chat = blank();
        pictures = new Map();
        set({ chats: [chat], activeId: chat.id, items: {}, saveProblem: undefined });
        void Promise.resolve(deps.storage.clear?.()).catch(() => undefined);
      },
      setSettings: (patch) => edit(active().id, (c) => ({ ...c, settings: { ...c.settings, ...patch } })),

      addReference: (source, keyPoint, item) => {
        const chat = active();
        const mine = chat.refs.filter((r) => r.who === 'you');
        // Both kinds share the limit (u-hojd: mixed references).
        if (mine.some((r) => r.source.id === source.id) || mine.length + (chat.longRefs ?? []).length >= MAX_EXAMPLES) return false;
        if (item) set({ items: { ...get().items, [source.id]: item } });
        edit(chat.id, (c) => ({ ...c, refs: [...c.refs.filter((r) => r.who === 'you'), { source, who: 'you', ...(keyPoint ? { keyPoint } : {}) }] }));
        return true;
      },
      removeReference: (id) =>
        edit(active().id, (c) => {
          const longRefs = (c.longRefs ?? []).filter((r) => r.example.id !== id);
          const { longRefs: _was, ...rest } = c;
          void _was;
          return { ...rest, refs: c.refs.filter((r) => r.source.id !== id), ...(longRefs.length ? { longRefs } : {}) };
        }),
      clearReferences: () => clearBox(active().id),
      addLongReference: (example, keyPoint) => long?.addLongReference(example, keyPoint) ?? false,
      tryAgainLong: async (draftId) => long?.tryAgainLong(draftId),
      planDrq: async (start, sent) => drq?.planDrq(start, sent),
      setDrqPlan: (id, plan) => drq?.setDrqPlan(id, plan),
      planDrqAgain: async (id) => drq?.planDrqAgain(id),
      compareDrq: (id, article, glossary) => drq?.compareDrq(id, article, glossary),
      writeDrq: async (id) => drq?.writeDrq(id),
      tryAgainDrq: async (id) => drq?.tryAgainDrq(id),
      changeDrq: async (id, text) => drq?.changeDrq(id, text),
      showDrqVersion: (id, at) => drq?.showDrqVersion(id, at),

      send: async (text, draftId, opts) => {
        if (running()) return;
        // Every path below pushes its turns before its first await: the flag is taken by that push.
        quietUser = opts?.quiet === true;
        try {
          return await sendNow(text, draftId, opts);
        } finally {
          quietUser = false;
        }
      },

      runPlanned: async (job, text, opts) => {
        if (running()) return;
        const words = text.trim();
        quietUser = opts?.quiet === true;
        try {
          if (job.kind === 'new') {
            const chat = active();
            const lq = long && (job.qtype ?? (chat.settings.kind === 'lq' ? 'lq' : 'mc')) === 'lq';
            // The references as sent (k-0908), every chip of the box (k-0901): Go takes them out of the box straight after (`clearReferences`).
            const sent = sentOf(chat, job.likeLong);
            if (!lq || !long) return await request(words, undefined, job.level, sent);
            // One whole LQ per request (k-0797): several are written one after another, each its own reply.
            const times = Math.min(MAX_PLANNED_LQS, Math.max(1, job.count ?? 1));
            for (let i = 0; i < times; i += 1) {
              // Another paper's chat is open now: the rest would be written, and charged, there.
              if (active().id !== chat.id) break;
              quietUser = opts?.quiet === true || i > 0;
              await long.sendLong(words, { ...sent, at: i });
              const last = [...active().turns].reverse().find((t): t is AiTurn => t.role === 'ai');
              if (!last || last.error || last.notes.some((n) => n.kind === 'stopped' || n.kind === 'longFailed')) break;
            }
            return;
          }
          if (job.kind === 'drq') return await drq?.planDrq({ ...job.start, text: words }, sentOf(active(), job.likeLong));
          if (job.kind === 'answer') return await answerAbout(words, job.about, job.target, job.none, job.instead);
          // LQ drafts (k-0906): changed by their own engine, one after another, a version each.
          const here = active().id;
          const longIds = job.draftIds.filter((id) => active().longDrafts?.some((d) => d.id === id));
          if (longIds.length && long && job.how !== 'another') {
            for (const [i, id] of longIds.entries()) {
              if (active().id !== here) break;
              quietUser = opts?.quiet === true || i > 0;
              await long.changeLong(id, words, job.how, job.parts);
              const last = [...active().turns].reverse().find((t): t is AiTurn => t.role === 'ai');
              if (!last || last.error || last.notes.some((n) => n.kind === 'stopped')) break;
            }
            return;
          }
          // DRQ drafts (k-1029): each changed in words, a version each.
          const drqIds = job.draftIds.filter((id) => drqsOf(active()).some((d) => d.id === id));
          if (drqIds.length && drq && job.how !== 'another') {
            for (const [i, id] of drqIds.entries()) {
              if (active().id !== here) break;
              quietUser = opts?.quiet === true || i > 0;
              await drq.changeDrq(id, words);
              const last = [...active().turns].reverse().find((t): t is AiTurn => t.role === 'ai');
              if (!last || last.error || last.notes.some((n) => n.kind === 'stopped')) break;
            }
            return;
          }
          const how = job.how === 'reword' || job.how === 'focus' ? 'change' : job.how;
          return await changeDrafts(job.draftIds, how === 'another' ? { kind: 'another', ...(job.level ? { level: job.level } : {}) } : refinementFor({ how, parts: [...job.parts] }, words, job.options), words);
        } finally {
          quietUser = false;
        }
      },

      addPlan: (text, plan, said) => {
        const chat = active();
        if (!chat) return undefined;
        const user: Turn = { id: newId(), role: 'user', text, refs: refLabels(chat) };
        const ai: AiTurn = { id: newId(), role: 'ai', steps: [], notes: [{ kind: 'reply', text: said, draftNo: 0 }], draftIds: [], plan };
        edit(chat.id, (c) => ({ ...c, turns: [...c.turns, user, ai] }));
        return ai.id;
      },

      setPlan: (turnId, patch, opts = {}) => {
        const chat = get().chats.find((c) => c.turns.some((t) => t.id === turnId));
        if (!chat) return;
        const { said, error } = opts;
        edit(chat.id, (c) => ({
          ...c,
          turns: c.turns.map((t) => {
            if (t.id !== turnId || t.role !== 'ai' || !t.plan) return t;
            const next: AiTurn = { ...t, plan: { ...t.plan, ...patch }, ...(said !== undefined ? { notes: [{ kind: 'reply' as const, text: said, draftNo: 0 }] } : {}) };
            if (error === null) delete next.error;
            else if (error) next.error = error;
            return next;
          }),
        }));
      },

      answerWhich: async (turnId, choice) => {
        const chat = active();
        const turn = chat.turns.find((t): t is AiTurn => t.id === turnId && t.role === 'ai');
        const ask = turn?.ask;
        if (!ask || ask.kind !== 'which' || ask.answer !== undefined || running()) return;
        editTurn(chat.id, turnId, (t) => (t.ask?.kind === 'which' ? { ...t, ask: { ...t.ask, answer: choice } } : t));
        const ai = aiTurn();
        pushTurns(chat.id, ai);
        lastAction.set(ai.id, async () => {
          editTurn(chat.id, turnId, (t) => (t.ask?.kind === 'which' ? { ...t, ask: { ...t.ask, answer: undefined } } : t));
          await get().answerWhich(turnId, choice);
        });
        if (choice === 'new') {
          await exclusive(chat.id, ai.id, chat.settings.count, (signal) => pickAndWrite(chat.id, ai.id, ask.text, signal));
          return;
        }
        const nos = choice === 'all' ? ask.options : [choice];
        const first = chat.drafts.find((d) => d.no === nos[0]);
        await exclusive(
          chat.id,
          ai.id,
          ask.wanted === 'ask' ? 0 : 1,
          async (signal) => {
            if (ask.wanted === 'ask') {
              const local: LocalRead = { kind: 'ask', drafts: [nos[0]], how: ask.how, parts: ask.parts, sure: true };
              await readAndAct(chat.id, ai.id, ask.text, { local, chip: nos[0] }, signal);
              return;
            }
            const intent: TurnIntent = { kind: ask.wanted === 'another' ? 'another' : 'edit', drafts: nos, how: ask.how, parts: ask.parts };
            await act(chat.id, ai.id, intent, ask.text, intent.kind, signal);
          },
          ask.wanted === 'ask' ? undefined : first?.id,
        );
      },

      change: async (draftId, how) => {
        const target = active().drafts.find((d) => d.id === draftId);
        if (!target || running()) return;
        // The words are what the chat log shows; the request is the code.
        await changeDrafts([draftId], { kind: how }, '');
      },

      changePick: (code) => {
        const chat = active();
        // The newest pick was an LQ's (k-0827): it is that draft's key point that changes.
        const lastPick = [...chat.turns].reverse().find((t): t is AiTurn => t.role === 'ai' && t.steps.some((s) => s.kind === 'pick' && s.state === 'done'));
        if (long && lastPick?.longIds?.length) return long.changeLongPick(lastPick.longIds[0], code);
        if (chat.picks[0]?.code === code) return;
        const pick: KeyPick = { code, reason: '' };
        const openDrafts = chat.drafts.some((d) => d.state === 'open');
        // The teacher's own key point: the AI's concept (k-0554) was read for another one.
        edit(chat.id, (c) => {
          const { concept: _old, ...rest } = c;
          void _old;
          return { ...rest, picks: [pick] };
        });
        const turn: AiTurn = { ...aiTurn(), notes: [{ kind: 'pickChanged', code }], ...(openDrafts ? { ask: { kind: 'rewrite', code } } : {}) };
        pushTurns(chat.id, turn);
      },

      answerRewrite: async (turnId, answer) => {
        const chat = active();
        const asked = chat.turns.find((t): t is AiTurn => t.id === turnId && t.role === 'ai')?.ask;
        editTurn(chat.id, turnId, (t) => (t.ask?.kind === 'rewrite' ? { ...t, ask: { ...t.ask, answer } } : t));
        if (answer === 'keep') return;
        if (asked?.kind === 'rewrite' && asked.long) return get().tryAgainLong(asked.long);
        const ai = aiTurn();
        pushTurns(chat.id, ai);
        lastAction.set(ai.id, () => get().answerRewrite(turnId, 'rewrite'));
        await exclusive(chat.id, ai.id, chat.settings.count, async (signal) => {
          setStep(chat.id, ai.id, { kind: 'pick', state: 'done', picks: chat.picks, by: 'you' });
          await writeOn(chat.id, ai.id, chat.lastText, signal, true);
        });
      },

      setDraftState: (draftId, state) =>
        edit(active().id, (c) => ({
          ...withDrqs(c, (d) => (d.id === draftId && d.state !== 'added' ? { ...d, state } : d)),
          drafts: c.drafts.map((d) => (d.id === draftId && d.state !== 'added' ? { ...d, state } : d)),
          ...(c.longDrafts ? { longDrafts: c.longDrafts.map((d) => (d.id === draftId && d.state !== 'added' ? { ...d, state } : d)) } : {}),
        })),

      restoreVersion: (draftId, index) =>
        edit(active().id, (c) => ({
          ...c,
          drafts: c.drafts.map((d) => (d.id === draftId && d.older[index] ? { ...showing(d, d.older[index].id), state: 'open' } : d)),
        })),

      showVersion: (draftId, versionId) =>
        edit(active().id, (c) => ({ ...c, drafts: c.drafts.map((d) => (d.id === draftId && d.state !== 'added' ? showing(d, versionId) : d)) })),

      editDraft: async (draftId, change) => {
        const chatId = active().id;
        const found = (await deps.env.localChecks?.().catch(() => undefined)) ?? { glossary: null, corpus: null };
        edit(chatId, (c) => ({
          ...c,
          drafts: c.drafts.map((d) => {
            if (d.id !== draftId || d.state === 'added') return d;
            const others = c.drafts.filter((o) => o.id !== draftId && o.state !== 'rejected').map((o) => o.entry.draft);
            const edited = applyEdit(d.entry.draft, change, d.entry.request, others, found, newId());
            return withEdit(d, edited, now());
          }),
        }));
      },

      undoEdit: (draftId) => edit(active().id, (c) => ({ ...c, drafts: c.drafts.map((d) => (d.id === draftId && d.state !== 'added' ? undoEdit(d) : d)) })),

      keepChange: (draftId) => edit(active().id, (c) => ({ ...c, drafts: c.drafts.map((d) => (d.id === draftId ? keepChange(d) : d)) })),

      undoChange: (draftId) => edit(active().id, (c) => ({ ...c, drafts: c.drafts.map((d) => (d.id === draftId && d.state !== 'added' ? { ...undoChange(d), state: 'open' } : d)) })),

      tryChangeAgain: async (draftId) => {
        const draft = active().drafts.find((d) => d.id === draftId);
        const review = draft && draft.state !== 'added' ? changeUnderReview(draft) : undefined;
        if (!review || running()) return;
        // From the version it changed, the same words again: a new version on top (this one stays in the list).
        edit(active().id, (c) => ({ ...c, drafts: c.drafts.map((d) => (d.id === draftId ? undoChange(d) : d)) }));
        await changeDrafts([draftId], review.ask, review.ask.kind === 'change' ? review.ask.text : '');
      },

      delivered: (ids, questions) => {
        const gone = new Set(ids);
        edit(active().id, (c) => ({
          ...withDrqs(c, (d) => (gone.has(d.id) ? { ...d, state: 'added', ...(questions?.has(d.id) ? { inPaper: { question: questions.get(d.id)!, at: d.at } } : {}) } : d)),
          drafts: c.drafts.map((d) => (gone.has(d.id) ? { ...d, state: 'added' } : d)),
          ...(c.longDrafts ? { longDrafts: c.longDrafts.map((d) => (gone.has(d.id) ? { ...d, state: 'added' as const } : d)) } : {}),
        }));
      },

      setDrqInPaper: (id, inPaper) => {
        const has = (c: Chat) => drqsOf(c).some((d) => d.id === id && d.state === 'added' && (d.inPaper?.at !== inPaper.at || d.inPaper.question !== inPaper.question));
        if (!get().chats.some(has)) return;
        set({ chats: get().chats.map((c) => (has(c) ? { ...withDrqs(c, (d) => (d.id === id ? { ...d, inPaper } : d)), updatedAt: now() } : c)) });
        save();
      },

      undelivered: (ids) => {
        const back = new Set(ids);
        // Any chat: the panel's paper chat may not be the open one by then.
        const reopen = <D extends { id: string; state: ChatDraft['state'] }>(d: D): D => (back.has(d.id) && d.state === 'added' ? { ...d, state: 'open' } : d);
        const has = (c: Chat) => [...c.drafts, ...(c.longDrafts ?? []), ...drqsOf(c)].some((d) => back.has(d.id) && d.state === 'added');
        set({ chats: get().chats.map((c) => (has(c) ? { ...withDrqs(c, (d) => (back.has(d.id) && d.state === 'added' ? offPaper(d) : d)), updatedAt: now(), drafts: c.drafts.map(reopen), ...(c.longDrafts ? { longDrafts: c.longDrafts.map(reopen) } : {}) } : c)) });
        save();
      },

      stop: () => controller?.abort(),

      dismissError: (turnId) => editTurn(active().id, turnId, (t) => ({ ...t, errorSeen: true })),

      keepThread: (chatId, after, thread, said) => {
        if (!get().chats.some((c) => c.id === chatId)) return;
        const turn: AiTurn = { id: newId(), role: 'ai', steps: [], notes: [{ kind: 'reply', text: said, draftNo: 0 }], draftIds: [], thread };
        edit(chatId, (c) => {
          let at = Math.min(Math.max(after ?? c.turns.length, 0), c.turns.length);
          // Threads kept at the same place before this one stay first: they closed first.
          while (at < c.turns.length && c.turns[at].role === 'ai' && (c.turns[at] as AiTurn).thread) at += 1;
          return { ...c, turns: [...c.turns.slice(0, at), turn, ...c.turns.slice(at)] };
        });
      },

      retry: async (turnId) => {
        const again = lastAction.get(turnId);
        if (!again || running()) return;
        edit(active().id, (c) => {
          const at = c.turns.findIndex((t) => t.id === turnId);
          const from = at > 0 && c.turns[at - 1].role === 'user' ? at - 1 : at;
          return { ...c, turns: at < 0 ? c.turns : [...c.turns.slice(0, from), ...c.turns.slice(at + 1)] };
        });
        await again();
      },
    };
  });
}

/** The draft as the engine knows it, for code that only needs that. */
export const studioDraftOf = (d: ChatDraft): StudioDraft => d.entry.draft;
