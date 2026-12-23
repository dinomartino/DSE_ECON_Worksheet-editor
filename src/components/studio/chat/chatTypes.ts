import type { AiErrorInfo } from '@/ai/types';
import type { BiDraft } from '@/generate/types';
import type { DrqDraft, DrqNote, DrqPlan } from '@/drqDraft/types';
import type { DraftNote, LqDraft, LqExample } from '@/lqDraft/types';
import type { OutlineItem } from '@/lqDraft/layoutEdit';
import type { Side } from '@/model/textSlots';
import type { LanguageMode } from '@/model/types';
import type { SheetDraft } from '@/questionStudio/session';
import type { Level, SourceQuestion, StudioDraft } from '@/questionStudio/types';
import type { TurnPart } from '@/questionStudio/understand';
import type { DrqPlace } from '../drq/drqEdit';
import type { KeyPick } from './engine';
import type { ChatTurn as QuestionThreadTurn, PanelBrief as QuestionThreadBrief } from '@/components/questionChat/chatStore';
import type { Plan, ReadBy, Target } from '../plan/types';
import type { ReviewEntry as RewriteThreadEntry, RewriteRequest as RewriteThreadRequest } from '@/components/rewrite/rewriteStore';

/**
 * The chat studio's data (k-0516). A chat is one conversation: the reference questions, what
 * the teacher asked, what the AI did (as steps, stored as codes so the words follow the
 * interface language), and the drafts it wrote. Chats are kept on this computer
 * (`chatStorage.ts`); nothing here is a worksheet until the teacher adds a draft.
 */

export const CHAT_COUNTS = [1, 3, 5] as const;
export type ChatCount = (typeof CHAT_COUNTS)[number];

/** MC questions or one long question (k-0827): what a new request writes. */
export type ChatKind = 'mc' | 'lq';

export interface ChatSettings {
  count: ChatCount;
  level: Level;
  /** The paper language the drafts are written in. */
  language: LanguageMode;
  /** What a new request writes (k-0827); absent = MC, as every chat saved before. */
  kind?: ChatKind;
  /** LQ: the total asked for; absent = Any (u-28of: the picked references' size, else what the request needs). */
  marks?: number;
  /** LQ: the number of parts asked for; absent = Any. */
  parts?: number;
  /** LQ: our LQ topic the teacher set (k-0840, `@lq:<key>`); absent = the AI picks it per request. */
  topic?: string;
}

/** A long question the teacher picked to write like (k-0827, u-nv71). */
export interface LongRef {
  example: LqExample;
  keyPoint?: string;
  who: 'you';
}

/**
 * A long question the chat wrote (k-0827: Draft an LQ moved into the chat): k-0797's draft,
 * with what it was written on, shown as a card and on the page where Accept puts it.
 */
export interface LongChatDraft {
  id: string;
  /** Numbered with the MC drafts ("Draft 4"), never renumbered. */
  no: number;
  /** What the AI was asked (the teacher's words, or their reference's question): Try again asks it again. */
  text?: string;
  draft: LqDraft;
  /** Older versions, oldest first (Try again or a change keeps them). */
  older: LqDraft[];
  notes: DraftNote[];
  /**
   * Our LQ topic it is on (k-0840, `@lq:<key>`): the AI's pick, ⚙, a reference's, or the teacher's
   * change. Absent on a draft written before k-0840: its `keyPoints` say what it is on.
   */
  topic?: string;
  /** The EDB key point(s) it is written on: its topic's (k-0840), else the AI's pick or the teacher's change. */
  keyPoints: string[];
  /** The total asked for; absent = Any. */
  marks?: number;
  /** The number of parts asked for; absent = Any. */
  parts?: number;
  sides: Side[];
  /**
   * The real long questions it was written like (their labels): the Past paper bank's only since
   * the k-0827 live run. A draft saved before that may list the teacher's own here too.
   */
  examples: string[];
  /** The teacher's own questions it was written like: their LQ (picked or found) and MC references (k-0827 live run). */
  own?: string[];
  /** The teacher changed the key point since: Try again finds real LQ on it again. */
  pickChanged?: true;
  state: DraftState;
  /** The reply that wrote it. */
  turnId: string;
}

/** One version of a written DRQ: with the plan it is on and what its checks found. */
export interface DrqVersion {
  draft: DrqDraft;
  notes: DrqNote[];
  plan: DrqPlan;
  /** The version it is a change of (k-1058): what "Undo this change" shows again. */
  from?: number;
  /**
   * A change to the DRQ on the paper: the version (`at`) the paper held, how it read there, the
   * teacher's own edits included, and where each piece was (`drqDraft/edit.ts:DrqCame`).
   */
  paper?: { at: number; base: DrqDraft; sources: string[]; parts: string[] };
}

/** A fact the teacher confirmed on the What happened card (k-1038), in our own words, and whose it is. */
export interface DrqNewsFact {
  text: string;
  outlet: string;
  /** YYYY-MM-DD, or ''. */
  date: string;
  /** From the teacher's own table, whose words anyone may use. */
  table?: true;
}

/**
 * A data-response question of the chat (k-1029, plan k-0830 Phase 2c): its plan, editable until
 * and after it is written, then the DRQ in every version. Kept on the reply that started it
 * (`AiTurn.drq`), not in a list of the chat's own: a released build rebuilds a chat's top level
 * from the fields it knows, and keeps its turns whole.
 */
export interface DrqChatDraft {
  id: string;
  /** Numbered with the MC and LQ drafts ("Draft 4"), never renumbered. */
  no: number;
  /** What the teacher asked: every write of it asks this. */
  text: string;
  /** Facts the teacher (or a news brief) gave, one a line. */
  brief?: string[];
  /** From the news (k-1038): the facts the teacher confirmed, and no figure may be made up. Never an article's text, link or picture: this is saved. */
  news?: DrqNewsFact[];
  /** Key points asked for; absent = the AI picks. */
  keyPoints?: string[];
  /** The total asked for; absent = 26–30, as the papers set. */
  marks?: number;
  sides: Side[];
  /** The plan as the teacher leaves it. */
  plan: DrqPlan;
  /** Oldest first; none while it is only planned. */
  versions: DrqVersion[];
  /** The version shown: the card, the page and Accept use it. */
  at: number;
  /** The whole real DRQs the shown version's writer was given, and the teacher's own. */
  examples: string[];
  own?: string[];
  state: DraftState;
  /** Accepted (k-1058): the question it became, and the version that question holds. */
  inPaper?: { question: string; at: number };
}

/** A reference question: picked by the teacher, or chosen by the studio as a style to follow. */
export interface ChatRef {
  source: SourceQuestion;
  /** The key point its bank tags name, if any. */
  keyPoint?: string;
  who: 'you' | 'ai';
}

/** One thing the AI did for a request, shown as a line in its reply. */
export type Step =
  | { kind: 'read'; state: StepState; labels: string[] }
  | { kind: 'pick'; state: StepState; picks: KeyPick[]; by: 'ai' | 'you' | 'computer' | 'draft' }
  /** `long`: real long questions found for an LQ (k-0827); absent = MC, as before. */
  | { kind: 'refs'; state: StepState; labels: string[]; long?: true; /** An LQ find's own-paper questions, apart from the real `labels`. */ own?: string[]; /** Whole DRQs (k-1029; always with `long`, which is what an older build shows). */ drq?: true }
  /** `long`: an LQ and its marking scheme (k-0827). */
  | { kind: 'write'; state: StepState; count: number; done?: number; total?: number; long?: true; /** A DRQ's plan, or the DRQ (k-1029; always with `long`). */ drq?: 'plan' | 'write' | 'change' }
  | { kind: 'check'; state: StepState }
  | { kind: 'diagram'; state: StepState }
  | { kind: 'change'; state: StepState; draftNo: number; how: ChangeHow }
  /** The message read with the drafts on the page (k-0535): what it wants, by the AI or the computer. */
  | { kind: 'understand'; state: StepState; intent?: 'new' | 'edit' | 'another' | 'ask' | 'unsure'; drafts?: number[]; by?: 'ai' | 'computer' };

export type StepState = 'run' | 'done' | 'fail';
export type ChangeHow = 'harder' | 'easier' | 'change' | 'another';

/** What the AI says after its steps, as codes (the words are the catalogue's). */
export type Note =
  | { kind: 'written'; ok: number; look: number; failed: number }
  /**
   * `layout` (k-0970): an LQ draft whose layout changed, before and after, leaf by leaf ('' = the
   * whole task under the stem). Absent = the layout is as it was (and on every older note).
   */
  | { kind: 'changed'; draftNo: number; version: number; layout?: { before: OutlineItem[]; after: OutlineItem[] }; /** A DRQ changed in words (k-1029): every place not word for word as it was. */ places?: DrqPlace[]; /** Of those, what the teacher's words did not name (k-1037): then `places` is what they did. */ also?: DrqPlace[] }
  /** A change to a draft's diagram that could not be drawn (k-0600): the figure is as it was. */
  | { kind: 'figureKept'; draftNo: number }
  | { kind: 'another'; draftNo: number }
  | { kind: 'stopped' }
  | { kind: 'noPick' }
  | { kind: 'pickChanged'; code: string }
  | { kind: 'kept' }
  /** The AI's answer to a question about a draft (k-0535): its own words, not the catalogue's. */
  | { kind: 'reply'; text: string; draftNo: number }
  /** A question about a draft that got no answer back. */
  | { kind: 'noReply'; draftNo: number }
  /** The teacher's reference has a form the studio cannot write yet (k-0544): its diagrams, option diagrams or option tables. */
  | { kind: 'refShape'; pictures: number; optionPictures: number; optionTables: number }
  /** An LQ is ready (k-0827): its draft number and how many notes to read first. */
  | { kind: 'longReady'; draftNo: number; notes: number; drq?: true }
  /** The AI's LQ could not be made into a question (k-0827): what was missing, in English. */
  | { kind: 'longFailed'; fails: string[]; /** The same in 中文, line for line (a DRQ's, k-1037). */ failsZh?: string[] };

export interface UserTurn {
  id: string;
  role: 'user';
  text: string;
  /** Labels of the references it was sent with. */
  refs: string[];
  /** The draft it was about ("Make draft 2 harder"). */
  draftNo?: number;
  /** All the drafts it was about, when more than one (k-0535). */
  draftNos?: number[];
  /** A quick change from the draft's buttons: the words are the catalogue's. */
  how?: ChangeHow;
}

export interface AiTurn {
  id: string;
  role: 'ai';
  steps: Step[];
  notes: Note[];
  /** Drafts this reply made or changed, by draft id. */
  draftIds: string[];
  /** Notes grounding (k-0819): how many of Mentor's note passages the reply was written with; absent = none (an older build ignores it). */
  grounded?: number;
  /**
   * What the reply actually cost (k-0876 step 4): credits from DSEcon Mentor's receipts, summed
   * over its calls. Absent on an own key (no receipts) and before step 4; an older build ignores it.
   */
  spent?: number;
  /** Long questions this reply wrote or changed (k-0827), by `LongChatDraft` id. */
  longIds?: string[];
  /** The DRQ this reply started (k-1029); an older build keeps it and shows the reply's words. */
  drq?: DrqChatDraft;
  /** The DRQ this reply planned, wrote or changed: its card sits under the newest one. */
  drqId?: string;
  error?: AiErrorInfo;
  /** The teacher closed the error's notice: it is not raised again. */
  errorSeen?: boolean;
  /**
   * A question back to the teacher: the key point changed while drafts exist (decision 3), or
   * (k-0535) which draft a message means, with a button per draft, all of them, or new ones.
   */
  ask?: RewriteAsk | WhichAsk;
  /**
   * A closed Draft / Modify this question or Rewrite selected questions thread, kept in the chat
   * where it opened (k-0876 step 1), so History reopens it. Such a turn has no steps; its one
   * `reply` note says in words what happened, which is all a build before k-0876 can show (that
   * build keeps the turn, this field included, when it saves the chat again).
   */
  thread?: SavedThread;
  /**
   * What the chat read in a message and would do (k-0876 step 3, DESIGN.md § 3): a plan card with
   * Go / Not that, or a question back with one button per reading. Kept like a thread: no steps,
   * a `reply` note in words for a build before k-0876, which keeps this field when it saves.
   */
  plan?: SavedPlan;
}

/** A plan card or a question back as the chat keeps it (k-0876 step 3). */
export interface SavedPlan {
  /** The words it was read from; Go runs them. */
  text: string;
  /** What was attached when it was read (the chips), so Go works on the same questions. */
  attached: Target[];
  /** The plan read; absent = a question back (`others` are its buttons). */
  plan?: Plan;
  others: Plan[];
  /** The questions a question back is unsure between. */
  about?: Target[];
  by: ReadBy;
  /**
   * - `reading`: Send is reading the message;
   * - `waiting`: the card waits for Go (or a choice);
   * - `went`: Go ran `plan`; `chosen`: the teacher picked `others[chosenAt]` instead;
   * - `dropped`: a newer message came first, or the read failed.
   */
  state: 'reading' | 'waiting' | 'went' | 'chosen' | 'dropped';
  chosenAt?: number;
  /** Credits the read itself cost, from Mentor's receipts (absent on an own key or for the rules). */
  readCredits?: number;
}

/** A closed question or rewrite thread as the chat keeps it (k-0876 step 1): plain data, nothing to run. */
export type SavedThread =
  | {
      kind: 'question';
      questionId: string;
      worksheetId: string;
      opened: 'draft' | 'modify';
      turns: QuestionThreadTurn[];
      brief?: QuestionThreadBrief;
    }
  | {
      kind: 'rewrite';
      paper: string;
      ids: string[];
      request: RewriteThreadRequest;
      entries?: RewriteThreadEntry[];
      error?: AiErrorInfo;
      /** What the run cost (Mentor's receipts) and the note passages it was written with (k-0876 step 4). */
      spent?: number;
      grounded?: number;
    };

export interface RewriteAsk {
  kind: 'rewrite';
  code: string;
  /** The LQ draft written on the old key point (k-0827); absent = the MC drafts. */
  long?: string;
  answer?: 'rewrite' | 'keep';
}

/** "Which draft do you mean?" (k-0535): the message, what it wanted, the drafts offered, and the answer once given. */
export interface WhichAsk {
  kind: 'which';
  text: string;
  wanted: 'edit' | 'another' | 'ask';
  options: number[];
  how: 'harder' | 'easier' | 'change';
  parts: TurnPart[];
  answer?: number | 'all' | 'new';
}

export type Turn = UserTurn | AiTurn;

export type DraftState = 'open' | 'accepted' | 'rejected' | 'added';

/** A draft on the paper: its current version, older versions, and what the teacher did with it. */
export interface ChatDraft {
  /** Stable across versions (the engine gives each version its own id). */
  id: string;
  /** "Draft 3": numbered in the order written, never renumbered. */
  no: number;
  entry: SheetDraft;
  /** Older versions, oldest first (v1 …); the current one is `entry.draft`. */
  older: StudioDraft[];
  state: DraftState;
  /** The reply that wrote it. */
  turnId: string;
}

export interface Chat {
  v: 1;
  id: string;
  createdAt: string;
  updatedAt: string;
  refs: ChatRef[];
  turns: Turn[];
  drafts: ChatDraft[];
  /** The key point(s) the drafts are written on: the AI's pick, or the teacher's change. */
  picks: KeyPick[];
  /** The exact idea the drafts test, as the AI's pick read it (k-0554); dropped when the teacher changes the key point. */
  concept?: BiDraft;
  settings: ChatSettings;
  /** The last request's words, so a rewrite asks the same thing on a new key point. */
  lastText: string;
  /** The paper it writes for (a worksheet id): a chat of the editor's ✦ Write panel. */
  paper?: string;
  /** Long questions picked to write like (k-0827); absent = none. */
  longRefs?: LongRef[];
  /** Long questions written (k-0827); absent = none. */
  longDrafts?: LongChatDraft[];
}

/** The chat's DRQs (k-1029), in the order started. */
export const drqsOf = (chat: Pick<Chat, 'turns'>): DrqChatDraft[] => chat.turns.flatMap((t) => (t.role === 'ai' && t.drq ? [t.drq] : []));

/** The version of a DRQ on show; undefined while it is only a plan. */
export const drqShown = (d: Pick<DrqChatDraft, 'versions' | 'at'>): DrqVersion | undefined => d.versions[d.at];

/** Every DRQ of the chat passed through `fn` (the same turns when it changes none). */
export function withDrqs<T extends Pick<Chat, 'turns'>>(chat: T, fn: (d: DrqChatDraft) => DrqChatDraft): T {
  let touched = false;
  const turns = chat.turns.map((t) => {
    if (t.role !== 'ai' || !t.drq) return t;
    const next = fn(t.drq);
    if (next === t.drq) return t;
    touched = true;
    return { ...t, drq: next };
  });
  return touched ? { ...chat, turns } : chat;
}

/** A chat's line in the Chats ▾ list. */
export interface ChatSummary {
  id: string;
  updatedAt: string;
  /** The first request's words, or the first reference's label. */
  title: string;
  like?: string;
  drafts: number;
  added: number;
  /** Questions of the paper a kept thread changed (k-0876): each accepted Draft / Modify or rewrite. */
  changed: number;
}

/** What a kept thread was about, in the teacher's own words when it has any, else its note (k-0876). */
const threadTitle = (turn: AiTurn): string => {
  const thread = turn.thread;
  if (!thread) return '';
  const said = thread.kind === 'question' ? thread.turns.map((t) => (t.who === 'teacher' ? t.text : '')).find((t) => t.trim()) : thread.request.focus;
  if (said?.trim()) return said.trim();
  const note = turn.notes.find((n) => n.kind === 'reply');
  return note?.kind === 'reply' ? note.text : '';
};

/** How many questions a kept thread changed in the paper. */
const threadChanged = (turn: AiTurn): number => {
  const thread = turn.thread;
  if (!thread) return 0;
  if (thread.kind === 'question') return thread.turns.some((t) => t.who === 'ai' && t.outcome === 'accepted') ? 1 : 0;
  return (thread.entries ?? []).filter((e) => e.status === 'accepted').length;
};

export const summaryOf = (chat: Chat): ChatSummary => {
  const first = chat.turns.find((t): t is UserTurn => t.role === 'user');
  const threads = chat.turns.filter((t): t is AiTurn => t.role === 'ai' && t.thread !== undefined);
  const drqs = drqsOf(chat).filter((d) => d.versions.length > 0);
  return {
    id: chat.id,
    updatedAt: chat.updatedAt,
    title: first?.text ?? threads.map(threadTitle).find(Boolean) ?? '',
    like: first?.refs[0] ?? chat.refs.find((r) => r.who === 'you')?.source.label,
    drafts: chat.drafts.length + (chat.longDrafts?.length ?? 0) + drqs.length,
    added: chat.drafts.filter((d) => d.state === 'added').length + (chat.longDrafts?.filter((d) => d.state === 'added').length ?? 0) + drqs.filter((d) => d.state === 'added').length,
    changed: threads.reduce((n, t) => n + threadChanged(t), 0),
  };
};
