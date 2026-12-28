import { create } from 'zustand';
import { aiErrorInfo, unresolvedErrorInfo } from '@/ai/errors';
import { groundingTally } from '@/ai/grounding';
import { isAiError, type AiErrorInfo } from '@/ai/types';
import { PAPER_NAME } from '@/generate/prompt';
import { aiLongAnswerSpace, recipeFor } from '@/generate/recipe';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import { draftSize } from '@/lqDraft/size';
import type { MarksTarget } from '@/lqDraft/examples';
import type { LqExample } from '@/lqDraft/types';
import { questionMarks } from '@/model/marks';
import type { ContentBlock, OutputMode, Question, StructuredQuestion, Worksheet } from '@/model/types';
import { keyPointOfTags } from '@/components/studio/studioView';
import { isLongRef, type BriefRef } from '@/components/studio/longReference';
import { notesClient } from '@/settings/grounding';
import { spentClient } from '@/ai/spent';
import { lookupCode } from '@/syllabus';
import type { RewriteMode } from '@/rewrite/types';
import {
  applyDraft,
  applyModify,
  baselineOf,
  chatGrounding,
  draftOnce,
  modifyOnce,
  quickOnce,
  readChatQuestion,
  readQuickQuestion,
  type ChatAsk,
  type ChatScope,
  type ChatDeps,
  type ChatExchange,
  type ChatMode,
  type ChatProposal,
  type ChatQuestion,
  type ChatResult,
  type DraftBrief,
  type DraftSetting,
  type LayoutProposal,
  referenceOfExample,
  referenceOfSource,
} from '@/questionChat';
import { readAiStatus } from '@/settings/aiSettings';
import { answerWritesFit, readQuestionAnswer, type AnswerMode } from '@/answers/propose';
import { applyAnswerWrites } from '@/answers/apply';
import { answerOnce, asksAboutLongAnswer, asksForAnswer, refinesAnswer } from '@/questionChat/answer';
import { applyLayout, applyQuestionLayout, questionOutline, readQuestionLayout, type LayoutRefusal } from '@/questionChat/layout';
import { readSplit, splitBlocked, splitOnce, type SplitAsk } from '@/questionChat/split';
import { plain as plainText } from '@/model/text';
import { useAppDialogs } from '@/store/appDialogs';
import { useWorksheetStore } from '@/store/worksheetStore';
import { QUESTION_CHAT_MESSAGES } from './messages';

/**
 * The one question chat at a time (u-x2xl), shared by its doors (the ✦ AI menu's Draft this
 * question / Modify this question rows, from a question's ✦ AI chip, the toolbar, ⌘J, ⌘K).
 * Both live in the editor's ✦ Write tab (Draft u-cq0j, Modify k-0808). Every reply is a
 * proposal for the same question; only the newest can be accepted, and a new message refines
 * it. Accept is one commit with Undo; nothing is written without it. After an accept the chat
 * goes on as Modify, on the question as it now stands. Modify's quick actions (Change the focus,
 * Reword: Rewrite question's modes, k-0808) go through the same `ask`, notes grounding and all.
 */

export type Outcome = 'open' | 'accepted' | 'discarded' | 'stale' | 'replaced';

export interface TeacherTurn {
  id: string;
  who: 'teacher';
  /** '' = Draft pressed with an empty box: written from the ✦ Write tab's settings alone (u-cq0j), or Reword. */
  text: string;
  /** Sent by a quick action (k-0808): the bubble names it. */
  quick?: RewriteMode;
}

export interface AiTurn {
  id: string;
  who: 'ai';
  /** Which request answered: Draft writes it whole, Modify edits it. */
  mode: ChatMode;
  /** The teacher's message it answers (Try again sends it again). */
  ask: ChatAsk;
  status: 'working' | 'done' | 'stopped' | 'error';
  result?: ChatResult;
  error?: AiErrorInfo;
  /** The question is no longer on the paper (deleted, or another paper opened). */
  gone?: true;
  /** A proposal's fate; absent until it is one. */
  outcome?: Outcome;
  /** The question as stored when it was sent: Accept writes only while it still reads so. */
  baseline?: string;
  /** The question as Modify read it then: the card shows its texts beside the changes. */
  question?: ChatQuestion;
  undo?: { run(): void; live(): boolean };
  /** The questions it was asked to follow: the teacher's references, then real long questions found for them. */
  followed?: string[];
  /** Notes grounding (k-0806): how many of Mentor's note passages the reply was written with; absent = none. */
  grounded?: number;
  /** What the reply actually cost (k-0876 step 4): credits from Mentor's receipts; absent on an own key. */
  spent?: number;
}

export type ChatTurn = TeacherTurn | AiTurn;

/**
 * Draft this question's settings in the ✦ Write tab (u-cq0j): prefilled from the question and
 * the paper (`briefFor`), every one editable, none required; sent with each draft request.
 */
export interface PanelBrief {
  /** The EDB key point (a code like 'C3') from the question's tags or kept by the teacher; absent = the AI reads it. No picker (u-lm1c). */
  keyPoint?: string;
  level: DraftBrief['level'];
  /** MC only. */
  form: DraftBrief['form'];
  /** LQ: the total, exactly; absent = the paper's usual. */
  marks?: number;
  /** LQ: how many parts; absent = the AI's choice. */
  parts?: number;
  /** The teacher's references (Past papers · My questions · This paper), MC or LQ (k-0827, u-nv71), in the order picked. */
  refs: BriefRef[];
  /** LQ with a key point: real long questions on it (the bank's and the teacher's own, k-0797) are sent as examples. */
  examples: boolean;
}

/** References a draft request takes (each is a whole question of words). */
export const MAX_REFS = 3;

export interface ChatSession {
  questionId: string;
  worksheetId: string;
  /** The row it was opened from (Write the answer is asked for in a chat, never opened as one). */
  opened: Exclude<ChatMode, 'answer' | 'layout'>;
  turns: ChatTurn[];
  /** Draft this question's settings (u-cq0j). Absent = Modify (k-0808: in the same tab, with its quick actions). */
  brief?: PanelBrief;
  /**
   * Where it sits in the ✦ Write chat's one timeline (k-0827 step 3): the paper chat shown when it
   * opened, after that many of its turns. Absent = at the end (no paper chat, a test).
   */
  anchor?: { chatId: string; after: number };
  /** When it opened, against the rewrite threads at the same place (`nextStamp`). */
  stamp?: number;
}

/** Order of the ✦ Write chat's question and rewrite threads that open at the same place in the timeline (k-0827). */
let stampSeq = 0;
export const nextStamp = (): number => (stampSeq += 1);

/** A question chat that was closed (k-0827 step 3): kept on screen in the timeline, never acted on again. In memory only. */
export interface PastSession extends ChatSession {
  key: string;
}

/** How many closed question chats the timeline keeps on screen. */
export const MAX_PAST = 12;

/** Where a new question or rewrite thread sits in the ✦ Write chat (registered by `studio/panel/paperChat.ts`). */
let anchorOf: (worksheetId: string) => ChatSession['anchor'] = () => undefined;
export function setSessionAnchor(next: ((worksheetId: string) => ChatSession['anchor']) | null): void {
  anchorOf = next ?? (() => undefined);
}
/** Who takes Modify on a question of its own (a DRQ the ✦ Write chat wrote, k-1058): true = it is theirs, nothing opens here. */
let modifyDoor: (questionId: string) => boolean = () => false;
export function setModifyDoor(next: ((questionId: string) => boolean) | null): void {
  modifyDoor = next ?? (() => false);
}
/** The place in the ✦ Write chat's timeline a thread opened now takes (k-0827). */
export const timelineAnchor = (worksheetId: string): ChatSession['anchor'] => anchorOf(worksheetId);

/**
 * A closed chat as the timeline keeps it: nothing in it can be accepted or run again (its
 * proposal waiting is set aside as discarded, a reply still writing as stopped, Undo dropped).
 */
export function pastOf(session: ChatSession, key: string): PastSession {
  const turns = session.turns.map((t): ChatTurn => {
    if (t.who !== 'ai') return t;
    const rest: AiTurn = { ...t };
    delete rest.undo;
    if (rest.status === 'working') return { ...rest, status: 'stopped' };
    return rest.outcome === 'open' || rest.outcome === 'stale' ? { ...rest, outcome: 'discarded' } : rest;
  });
  return { ...session, turns, key };
}

/**
 * A closed chat's turns as the ✦ Write chat saves them (k-0971): Write the answer's card goes as
 * its summary and what it proposed (no plan, no stale guards), a reply every build can show; a
 * layout card (k-0970) as its summary and the layout before and after.
 */
export function savedTurns(turns: readonly ChatTurn[]): ChatTurn[] {
  return turns.map((t) => {
    if (t.who !== 'ai' || t.result?.kind !== 'proposal') return t;
    if (t.result.proposal.kind === 'layout') {
      // A layout card (k-0970): its summary and the layout before and after, never the whole question.
      const { before, after, summary } = t.result.proposal;
      return { ...t, mode: 'modify', result: { kind: 'unchanged', summary, layout: { before, after } } };
    }
    if (t.result.proposal.kind !== 'answer') return t;
    const { answers, kept, keyCheck, summary, mode } = t.result.proposal;
    return { ...t, result: { kind: 'unchanged', summary, answered: { answers, kept, mode, ...(keyCheck ? { keyCheck } : {}) } } };
  });
}

/** What the store needs from the app: the AI client and the glossary, and real long questions to follow. Swapped in tests. */
export interface QuestionChatEnv {
  resolve(): Promise<{ ok: true; deps: ChatDeps } | { ok: false; error: AiErrorInfo }>;
  /** Real long questions on these key points (k-0797's finder: the Past paper bank's and the teacher's own), never `exclude`. */
  examples?(keyPoints: string[], marks: MarksTarget, opts: { signal: AbortSignal; exclude: ReadonlySet<string> }): Promise<LqExample[]>;
}

export const liveQuestionChatEnv: QuestionChatEnv = {
  async resolve() {
    const provider = readAiStatus().provider;
    try {
      const { createRunDeps } = await import('@/translate/deps');
      const resolved = await createRunDeps();
      if (!resolved.ok) return { ok: false, error: unresolvedErrorInfo(resolved) };
      const { client, preset, glossary } = resolved.deps;
      return { ok: true, deps: { client, preset, glossary } };
    } catch {
      return { ok: false, error: aiErrorInfo('notConfigured', provider) };
    }
  },
  async examples(keyPoints, marks, opts) {
    const [{ findExamples }, { liveLongEnv }] = await Promise.all([import('@/lqDraft'), import('@/components/studio/chat/longEngine')]);
    return findExamples({ bank: liveLongEnv.bank, own: liveLongEnv.own }, keyPoints, marks, opts);
  },
};

let env: QuestionChatEnv = liveQuestionChatEnv;
/** Test seam. */
export function setQuestionChatEnv(next: QuestionChatEnv | null): void {
  env = next ?? liveQuestionChatEnv;
}

const words = () => resolveMessages(QUESTION_CHAT_MESSAGES, uiLanguage());

/** The selected question as the paper holds it now, labelled in the interface language. */
export function chatQuestionNow(questionId: string): ChatQuestion | null {
  const { worksheet, mode } = useWorksheetStore.getState();
  return readChatQuestion(worksheet, questionId, mode.language, words().questionN);
}

/** The paper's kind, for a draft's register and a long question's usual marks. */
export function draftSetting(ws: Worksheet): DraftSetting & { answerSpace: boolean } {
  const recipe = recipeFor(ws);
  return { paper: PAPER_NAME[recipe.paper], ...(recipe.structured ? { marks: recipe.marks } : {}), answerSpace: aiLongAnswerSpace(ws) };
}

/** The key point a question's tags name: the question's own, else its parts' (a long question tags per part). */
function keyPointOf(question: Question): string | undefined {
  const own = keyPointOfTags(question.tags);
  if (own || question.type !== 'structured') return own;
  for (const part of question.parts) {
    const code = keyPointOfTags(part.tags);
    if (code) return code;
  }
  return undefined;
}

const hasWords = (blocks: Question['blocks'] | undefined) => (blocks ?? []).some((b) => b.kind !== 'paragraph' || b.text.en.length > 0 || b.text.zh.length > 0);

/**
 * Draft this question's settings as the question and paper already say them (u-cq0j): its key
 * point from its tags; MC: combination when it has statements; LQ: its marks and the parts it
 * has once they hold something. The rest is left to the teacher or the AI.
 */
export function briefFor(question: Question): PanelBrief {
  const brief: PanelBrief = { level: 'same', form: 'any', refs: [], examples: true };
  const keyPoint = keyPointOf(question);
  if (keyPoint) brief.keyPoint = keyPoint;
  if (question.type === 'mcq') {
    if (question.statements?.length) brief.form = 'combination';
  } else if (question.type === 'structured') {
    const marks = questionMarks(question);
    if (marks > 0) brief.marks = marks;
    const used = question.parts.filter((p) => (p.marks ?? 0) > 0 || hasWords(p.blocks)).length;
    if (used > 0) brief.parts = used;
  }
  return brief;
}

/** "C3 · Price elasticity of demand" in the paper's first language, for the request. */
export function keyPointLine(code: string, side: 'en' | 'zh'): string {
  const hit = lookupCode(code);
  const name = hit ? (hit.point ?? hit.keyPoint) : undefined;
  const words = name ? name[side] || name.en : '';
  return words ? `${code} · ${words}` : code;
}

const proposalOf = (turn: ChatTurn | undefined): ChatProposal | undefined =>
  turn?.who === 'ai' && turn.result?.kind === 'proposal' ? turn.result.proposal : undefined;

/**
 * Whether a waiting proposal can still be written as it is (k-0808 after k-0809): the same test
 * Accept makes, on the paper as it stands. Draft: the question is exactly as when it was sent.
 * Modify: every text, mark and key it changes still reads as it did (edits elsewhere are fine).
 * False once another tool or an edit changed what it would write over, so the card can say so
 * and offer Re-run / Discard instead of an Accept that would be refused.
 */
export function proposalFits(turn: AiTurn): boolean {
  const proposal = proposalOf(turn);
  if (!proposal) return false;
  const { worksheet } = useWorksheetStore.getState();
  if (proposal.kind === 'draft') {
    const live = worksheet.questions.find((q) => q.id === proposal.questionId);
    return live !== undefined && baselineOf(live) === (turn.baseline ?? '');
  }
  // Write the answer (k-0971): every part it fills is still as empty as when it was written.
  if (proposal.kind === 'answer') return answerWritesFit(worksheet, proposal.worksheetId, proposal.writes);
  if (proposal.kind === 'layout') return applyLayout(worksheet, proposal, turn.baseline ?? '').applied;
  return applyModify(worksheet, proposal).applied;
}

/** The newest proposal still waiting for Accept or Discard, if any. */
export function pendingTurn(session: ChatSession): AiTurn | undefined {
  for (let i = session.turns.length - 1; i >= 0; i -= 1) {
    const turn = session.turns[i];
    if (turn.who === 'ai' && turn.outcome === 'open' && proposalOf(turn)) return turn;
  }
  return undefined;
}

/** The answer card waiting's mode (a follow-up refines it the same way); `write` otherwise. */
export function answerModeOf(turn: AiTurn | undefined): AnswerMode {
  const proposal = proposalOf(turn);
  return proposal?.kind === 'answer' ? proposal.mode : 'write';
}

/**
 * Whether a message goes to the answer engine, and how (k-0971, u-ud5k): its button, or words
 * asking for the answers the question lacks, write them; on a long question, words about its
 * answer or marking scheme change them (the scheme's layout included), unless a part's scheme
 * holds what the chat can't (levels, EC, figures: Modify then); a follow-up to the answer card
 * waiting refines it. Never over an answer the question has without the teacher asking.
 */
export function answerRoute(ws: Worksheet, questionId: string, mode: Pick<OutputMode, 'language'>, ask: ChatAsk, mc: boolean, previous: ChatProposal | undefined): AnswerMode | null {
  if (ask.quick) return null;
  const read = readQuestionAnswer(ws, questionId, mode);
  const lacks = (read?.plan.targets.size ?? 0) > 0;
  if (ask.answer === true) return lacks ? 'write' : null;
  if (previous?.kind === 'answer' && refinesAnswer(ask.scope, ask.message, mc)) return previous.mode === 'write' && !lacks ? null : previous.mode;
  const writes = lacks && asksForAnswer(ask, mc);
  if (mc) return writes ? 'write' : null;
  if (!writes && !asksAboutLongAnswer(ask)) return null;
  if (read && read.answered > 0 && read.locked.length === 0) return 'change';
  return writes ? 'write' : null;
}

/** What the next message asks for: refine the waiting proposal, or edit what is there now. */
export function nextMode(session: ChatSession, question: ChatQuestion | null): Exclude<ChatMode, 'layout'> {
  // While a reply is being written, what it is (Write the answer, k-0971, is asked for, never opened).
  const working = session.turns.find((t): t is AiTurn => t.who === 'ai' && t.status === 'working');
  if (working?.mode === 'answer') return 'answer';
  const pending = proposalOf(pendingTurn(session));
  // A layout card waiting (k-0970): a message that is no layout step edits the question as it is.
  if (pending) return pending.kind === 'layout' ? 'modify' : pending.kind;
  const accepted = session.turns.some((t) => t.who === 'ai' && t.outcome === 'accepted');
  const mode = accepted ? 'modify' : session.opened;
  // Nothing to modify yet (an empty question, or one emptied since): write it.
  return mode === 'modify' && !question?.rewrite ? 'draft' : mode;
}

/** The exchanges so far, for the next message's context: the teacher's words and the AI's account. */
export function historyOf(turns: readonly ChatTurn[]): ChatExchange[] {
  const zh = uiLanguage() !== 'en';
  const out: ChatExchange[] = [];
  for (let i = 0; i < turns.length; i += 1) {
    const turn = turns[i];
    const next = turns[i + 1];
    if (turn.who !== 'teacher' || next?.who !== 'ai' || next.status !== 'done' || !next.result || next.result.kind === 'failed') continue;
    const summary = next.result.kind === 'proposal' ? next.result.proposal.summary : next.result.summary;
    const said = zh ? summary.zh || summary.en : summary.en || summary.zh;
    // A quick action's bubble has no words of its own (Reword) or only the new focus: say which it was.
    const teacher = turn.quick === 'reword' ? 'Reword it: same meaning, numbers and answer.' : turn.quick === 'focus' ? `Change the focus: ${turn.text}` : turn.text;
    out.push({ teacher, ai: said });
  }
  return out;
}

/**
 * Whether Modify's quick actions are on offer (k-0808): the question has words and the next
 * message would edit them (not while a Draft proposal waits: that one is refined or accepted first).
 */
export function quickReady(session: ChatSession, question: ChatQuestion | null): boolean {
  return question?.rewrite != null && nextMode(session, question) === 'modify';
}

/** Whether an empty box may be sent: Draft in the ✦ Write tab writes from its settings alone. */
export function sendsEmpty(session: ChatSession, question: ChatQuestion | null): boolean {
  return session.brief !== undefined && nextMode(session, question) === 'draft';
}

interface Store {
  session: ChatSession | null;
  /** Closed question chats with turns, oldest first (k-0827 step 3): the timeline still shows them. */
  past: PastSession[];
  /** The composer's text, kept while the chat is open. */
  text: string;
  /** Bumped each time the chat opens: the sidebar turns to its ✦ Write tab (u-cq0j, k-0808). */
  paneOpens: number;
  /** Change the focus is waiting for what to test instead (k-0808): the box asks for it, Send runs it. */
  quick: 'focus' | null;
  open(questionId: string, mode: Exclude<ChatMode, 'answer' | 'layout'>, brief?: PanelBrief): void;
  /** Changes Draft's settings (u-cq0j); the next request takes them. */
  setBrief(patch: Partial<PanelBrief>): void;
  /** Adds a reference (none twice, at most `MAX_REFS`); false when it is full. */
  addRef(source: BriefRef): boolean;
  removeRef(id: string): void;
  setText(text: string): void;
  /** Sends the composer's text (Change the focus's words, while it waits for them); `words`: a quick button's (Harder, Easier), the box left as it is. */
  send(words?: string, opts?: { scope?: ChatScope }): void;
  /** Change the focus (k-0808): the box asks what to test instead; null leaves it. */
  setQuick(quick: 'focus' | null): void;
  /** Reword (k-0808): sent at once, same meaning, numbers and answer. */
  reword(): void;
  /** Write the answer (k-0971): sent at once, the answers the question lacks as one card. */
  writeAnswer(): void;
  /** Sends that turn's message again (a failed or stopped reply; a stale proposal, or one the question moved on from: Re-run on the current question). */
  retry(turnId: string): void;
  stop(): void;
  accept(turnId: string): void;
  discard(turnId: string): void;
  undo(turnId: string): void;
  close(): void;
}

/** u-28of: with ⚙'s total or parts on Any, the size of the long questions the teacher picked (never the finder's). */
function sizeOfPicked(panel: PanelBrief, longRefs: readonly LqExample[]): Pick<DraftBrief, 'size'> {
  if (!longRefs.length || (panel.marks && panel.parts)) return {};
  const { marks, parts } = draftSize('', {}, longRefs);
  const size = { ...(marks && !panel.marks ? { marks } : {}), ...(parts && !panel.parts ? { parts } : {}) };
  return Object.keys(size).length ? { size } : {};
}

/**
 * The settings as the request takes them: the key point named, the references as words, and
 * for a long question with a key point, real long questions on it (k-0797's finder; none when
 * the bank cannot be read). Never this question itself.
 */
async function briefToSend(panel: PanelBrief, question: ChatQuestion, ws: Worksheet, signal: AbortSignal): Promise<{ brief: DraftBrief; followed: string[] }> {
  const sides = question.paperSides;
  const picked = panel.refs.slice(0, MAX_REFS);
  const references = picked.map((ref) => (isLongRef(ref) ? referenceOfExample(ref, sides) : referenceOfSource(ref, sides)));
  const followed = picked.map((ref) => ref.label);
  if (!question.mc && panel.examples && panel.keyPoint && env.examples) {
    try {
      // A long question the teacher picked is not found again.
      const exclude = new Set([`mine:${ws.id}/${question.questionId}`, ...picked.filter(isLongRef).map((ref) => ref.id)]);
      const found = await env.examples([panel.keyPoint], panel.marks ?? sizeOfPicked(panel, picked.filter(isLongRef)).size?.marks, { signal, exclude });
      for (const example of found) {
        references.push(referenceOfExample(example, sides));
        followed.push(example.label);
      }
    } catch {
      // The bank or the library could not be read: the draft goes without them.
    }
  }
  const brief: DraftBrief = {
    level: panel.level,
    form: question.mc ? panel.form : 'any',
    references: references.filter((r) => Object.keys(r.text).length > 0),
    ...(panel.keyPoint ? { keyPoint: keyPointLine(panel.keyPoint, sides[0] ?? 'en') } : {}),
    ...(!question.mc && panel.marks ? { marks: panel.marks } : {}),
    ...(!question.mc && panel.parts ? { parts: panel.parts } : {}),
    ...(!question.mc ? sizeOfPicked(panel, picked.filter(isLongRef)) : {}),
  };
  return { brief, followed };
}

/** Every answer at once or none (k-0971): a part answered meanwhile makes the card stale, never half-written. */
function acceptAnswer(ws: Worksheet, proposal: Extract<ChatProposal, { kind: 'answer' }>): { worksheet: Worksheet; applied: boolean } {
  if (!answerWritesFit(ws, proposal.worksheetId, proposal.writes)) return { worksheet: ws, applied: false };
  return { worksheet: applyAnswerWrites(ws, proposal.writes).worksheet, applied: true };
}

/**
 * A long question's marking scheme is written in the style of real ones on its key point (the
 * Past paper bank's HKEAA schemes and the teacher's own, k-0797's finder); none for an MC, an
 * untagged question, or when the bank can't be read.
 */
async function answerExamples(question: Question, ws: Worksheet, signal: AbortSignal): Promise<LqExample[]> {
  const keyPoint = question.type === 'structured' ? keyPointOf(question) : undefined;
  if (!keyPoint || !env.examples) return [];
  try {
    const marks = questionMarks(question);
    return await env.examples([keyPoint], marks > 0 ? marks : undefined, { signal, exclude: new Set([`mine:${ws.id}/${question.id}`]) });
  } catch {
    return [];
  }
}

/** A layout card (k-0970): the question as Accept writes it, its layout now and after. */
function layoutProposal(live: StructuredQuestion, next: StructuredQuestion, summary: { en: string; zh: string }, more: { split?: SplitAsk; wrote?: LayoutProposal['wrote']; schemeOff?: string[] } = {}): LayoutProposal {
  return {
    kind: 'layout',
    questionId: live.id,
    next,
    before: questionOutline(live),
    after: questionOutline(next),
    summary,
    ...(more.wrote?.length ? { wrote: more.wrote } : {}),
    ...(more.schemeOff?.length ? { schemeOff: more.schemeOff } : {}),
  };
}

/** A split's new places and their words, to read on the card. */
function wroteOf(q: StructuredQuestion, split: SplitAsk, sides: readonly ('en' | 'zh')[]): LayoutProposal['wrote'] {
  const text = (blocks: readonly ContentBlock[]) => ({
    en: sides.includes('en') ? blocks.flatMap((b) => (b.kind === 'paragraph' ? [plainText(b.text.en)] : [])).join(' ').trim() : '',
    zh: sides.includes('zh') ? blocks.flatMap((b) => (b.kind === 'paragraph' ? [plainText(b.text.zh)] : [])).join('').trim() : '',
  });
  const letter = (i: number) => String.fromCharCode(97 + i);
  const roman = ['i', 'ii', 'iii', 'iv'];
  const part = q.parts[split.ref.part];
  if (split.ref.sub !== undefined) return part.subParts!.slice(split.ref.sub, split.ref.sub + split.count).map((s, i) => ({ label: `(${letter(split.ref.part)})(${roman[split.ref.sub! + i]})`, text: text(s.blocks) }));
  if (split.into === 'subParts') {
    const lead = text(part.blocks);
    const subs = (part.subParts ?? []).map((s, i) => ({ label: `(${letter(split.ref.part)})(${roman[i]})`, text: text(s.blocks) }));
    return lead.en || lead.zh ? [{ label: `(${letter(split.ref.part)})`, text: lead }, ...subs] : subs;
  }
  return q.parts.slice(split.ref.part, split.ref.part + split.count).map((p, i) => ({ label: `(${letter(split.ref.part + i)})`, text: text(p.blocks) }));
}

/** Why a layout step cannot be made exactly (k-0970), in the catalogue's words. */
function refusalWords(w: ReturnType<typeof words>, why: LayoutRefusal | 'scheme' | 'size' | 'shared'): string {
  const by: Record<LayoutRefusal, string> = {
    shared: w.layoutCannotShared,
    scheme: w.layoutCannotScheme,
    answer: w.layoutCannotAnswer,
    leadIn: w.layoutCannotLeadIn,
    size: w.layoutCannotSize,
    group: w.layoutCannotGroup,
    cross: w.layoutCannotCross,
  };
  return by[why];
}

const wordsIn = (language: 'en' | 'zh') => resolveMessages(QUESTION_CHAT_MESSAGES, language === 'zh' ? 'zh-HK' : 'en');

let controller: AbortController | null = null;
let seq = 0;
const nextId = () => `t${(seq += 1)}`;

export const useQuestionChat = create<Store>((set, get) => {
  const paper = () => useWorksheetStore.getState();

  const patchTurn = (id: string, next: Partial<AiTurn>) =>
    set((s) => (s.session ? { session: { ...s.session, turns: s.session.turns.map((t) => (t.id === id && t.who === 'ai' ? { ...t, ...next } : t)) } } : s));

  /**
   * Undoes the commit just made, only while it is still the latest: judged by the history (as
   * Rewrite question does), so any later edit, Undo or Redo retires it.
   */
  const undoOfLatest = () => {
    const after = paper();
    const depth = after.past.length;
    const id = after.worksheet.id;
    // The length alone says nothing once the history is full (its oldest step drops as one is
    // added), so the step on top must still be this one. A save's restamp keeps its questions.
    const top = after.past.at(-1)?.questions;
    const live = () => {
      const now = useWorksheetStore.getState();
      return now.worksheet.id === id && now.past.length === depth && now.past.at(-1)?.questions === top && now.future.length === 0;
    };
    return { live, run: () => void (live() && useWorksheetStore.getState().undo()) };
  };

  async function ask(ask: ChatAsk): Promise<void> {
    let s = get().session;
    if (!s) return;
    // A waiting proposal the question has moved on from is not refined: the new reply starts from the question as it is.
    const waiting = pendingTurn(s);
    if (waiting && !proposalFits(waiting)) {
      patchTurn(waiting.id, { outcome: 'replaced' });
      s = get().session;
      if (!s) return;
    }
    const question = chatQuestionNow(s.questionId);
    const turnId = nextId();
    const live = paper().worksheet.questions.find((q) => q.id === s.questionId);
    if (!question || !live) {
      set({ session: { ...s, turns: [...s.turns, { id: turnId, who: 'ai', mode: s.opened, ask, status: 'error', gone: true }] } });
      return;
    }
    const pending = pendingTurn(s);
    const previous = proposalOf(pending);
    // A long question's layout (k-0970, u-uepu): made here, no AI, shown before and after; a split is the AI's to word.
    const layoutBase = live.type !== 'structured' ? undefined : previous?.kind === 'layout' ? previous.next : live;
    if (!ask.quick && !ask.answer && live.type === 'structured' && layoutTurn(s, turnId, ask, live, question, previous, pending)) return;
    const split = !ask.quick && !ask.answer && layoutBase ? readSplit(ask.message, layoutBase) : undefined;
    // A quick action edits what is there (k-0808); it is offered only while the next message would.
    // Write the answer (k-0971): its button, a request for the answers the question lacks, or a
    // follow-up to the answer card waiting; never over an answer the question has.
    const answerMode = answerRoute(paper().worksheet, s.questionId, paper().mode, ask, question.mc, previous);
    const next = nextMode(s, question);
    const mode: ChatMode = ask.quick ? 'modify' : split ? 'layout' : answerMode ? 'answer' : next === 'answer' ? 'modify' : next;
    const turn: AiTurn = { id: turnId, who: 'ai', mode, ask, status: 'working', baseline: baselineOf(live), question };
    set({ session: { ...s, turns: [...s.turns, turn] } });
    controller?.abort();
    const own = new AbortController();
    controller = own;
    const resolved = await env.resolve();
    if (own.signal.aborted || controller !== own) return;
    if (!resolved.ok) {
      controller = null;
      return patchTurn(turnId, { status: 'error', error: resolved.error });
    }
    let result: ChatResult;
    // What the reply cost, from Mentor's receipts (k-0876 step 4): on the turn as it ends.
    let spent = 0;
    const counted = spentClient(resolved.deps.client, (credits) => {
      spent += credits;
    });
    const withSpent = <P extends Partial<AiTurn>>(patch: P): P => (spent > 0 ? { ...patch, spent } : patch);
    // Notes grounding (k-0806): only where the account may and "Use my notes" is on (k-0812); else the client is unchanged.
    const tally = groundingTally();
    const grounded = (keyPoint?: string) => {
      const line = keyPoint ? keyPointLine(keyPoint, question.paperSides[0] ?? 'en') : undefined;
      const search = chatGrounding(mode === 'modify' && question.rewrite ? 'modify' : 'draft', ask, question, keyPoint ? { code: keyPoint, line } : undefined);
      return { ...resolved.deps, client: notesClient(counted, search, tally.seen) };
    };
    try {
      if (split && layoutBase && live.type === 'structured') {
        const both = (pick: (w: ReturnType<typeof words>) => string) => ({ en: pick(wordsIn('en')), zh: pick(wordsIn('zh')) });
        const made = await splitOnce(layoutBase, split, ask, question.paperSides, { ...resolved.deps, client: counted }, own.signal);
        result = made ? { kind: 'proposal', proposal: layoutProposal(live, made.question, both((w) => w.layoutSplitSummary(question.where)), { split, wrote: wroteOf(made.question, split, question.paperSides), schemeOff: made.schemeOff }) } : { kind: 'failed' };
      } else if (mode === 'answer' && answerMode) {
        const ws = paper().worksheet;
        const examples = await answerExamples(live, ws, own.signal);
        if (examples.length) patchTurn(turnId, { followed: examples.map((e) => e.label) });
        const both = (pick: (w: ReturnType<typeof words>) => string) => ({ en: pick(wordsIn('en')), zh: pick(wordsIn('zh')) });
        result = await answerOnce(ws, s.questionId, paper().mode.language, ask, { ...resolved.deps, client: counted }, own.signal, {
          mode: answerMode,
          examples,
          ...(previous?.kind === 'answer' && previous.mode === answerMode ? { previous } : {}),
          summary: ({ mc, scheme, change }) =>
            both((w) => (change ? (scheme ? w.answerSummaryChangeScheme : w.answerSummaryChange) : mc ? w.answerSummaryMc : scheme ? w.answerSummaryScheme : w.answerSummary)),
          hasAnswer: both((w) => w.answerHasAll),
          noChange: both((w) => w.answerNoChange),
        });
      } else if (ask.quick) {
        // Rewrite question's engine on this one question, through the same grounded client.
        const quick = readQuickQuestion(paper().worksheet, s.questionId, words().questionN);
        result = quick ? await quickOnce(quick, ask.quick, ask, grounded(keyPointOf(live)), own.signal, previous?.kind === 'modify' ? previous : undefined) : { kind: 'failed' };
      } else if (mode === 'modify' && question.rewrite) {
        result = await modifyOnce(question.rewrite, ask, grounded(keyPointOf(live)), own.signal, previous?.kind === 'modify' ? previous : undefined);
      } else {
        const ws = paper().worksheet;
        const brief = s.brief ? await briefToSend(s.brief, question, ws, own.signal) : undefined;
        if (brief?.followed.length) patchTurn(turnId, { followed: brief.followed });
        const setting = { ...draftSetting(ws), ...(brief ? { brief: brief.brief } : {}) };
        result = await draftOnce(question, ask, setting, grounded(s.brief ? s.brief.keyPoint : keyPointOf(live)), own.signal, previous?.kind === 'draft' ? previous.draft : undefined);
      }
    } catch (error) {
      if (controller !== own) return;
      controller = null;
      if (own.signal.aborted || (isAiError(error) && error.info.kind === 'cancelled')) return patchTurn(turnId, withSpent({ status: 'stopped' }));
      return patchTurn(turnId, withSpent({ status: 'error', error: isAiError(error) ? error.info : aiErrorInfo('badOutput', resolved.deps.preset.id) }));
    }
    if (controller !== own) return;
    controller = null;
    if (own.signal.aborted) return patchTurn(turnId, withSpent({ status: 'stopped' }));
    // A new proposal takes the waiting one's place: only the newest is ever accepted.
    if (result.kind === 'proposal' && pending?.outcome === 'open') patchTurn(pending.id, { outcome: 'replaced' });
    const passages = tally.passages();
    patchTurn(turnId, withSpent({ status: 'done' as const, result, ...(result.kind === 'proposal' ? { outcome: 'open' as const } : {}), ...(passages > 0 && result.kind !== 'failed' ? { grounded: passages } : {}) }));
  }

  /**
   * A layout step the words ask for and nothing else (k-0970): the card, or why it cannot be made
   * exactly. A follow-up while a layout card waits is made on top of it. False: not a layout
   * step this makes (Modify or the writer answers it, as before).
   */
  function layoutTurn(s: ChatSession, turnId: string, ask: ChatAsk, live: StructuredQuestion, question: ChatQuestion, previous: ChatProposal | undefined, pending: AiTurn | undefined): boolean {
    const base = previous?.kind === 'layout' ? previous.next : live;
    const step = readQuestionLayout(ask.message, base);
    if (!step) {
      // A split that cannot be asked for exactly (too many places, a scheme with levels): said here, no request.
      const split = readSplit(ask.message, base);
      const blocked = split && splitBlocked(base, split);
      if (!blocked) return false;
      const both = (pick: (w: ReturnType<typeof words>) => string) => ({ en: pick(wordsIn('en')), zh: pick(wordsIn('zh')) });
      const turn: AiTurn = { id: turnId, who: 'ai', mode: 'layout', ask, status: 'done', result: { kind: 'unchanged', summary: both((w) => refusalWords(w, blocked)) }, baseline: baselineOf(live), question };
      const now = get().session;
      if (now) set({ session: { ...now, turns: [...now.turns, turn] } });
      return true;
    }
    const made = applyQuestionLayout(base, step);
    const both = (pick: (w: ReturnType<typeof words>) => string) => ({ en: pick(wordsIn('en')), zh: pick(wordsIn('zh')) });
    let result: ChatResult;
    if (!made) result = { kind: 'unchanged', summary: both((w) => w.layoutSame(question.where)) };
    else if (!made.ok) result = { kind: 'unchanged', summary: both((w) => refusalWords(w, made.why)) };
    else {
      result = { kind: 'proposal', proposal: layoutProposal(live, made.question, both((w) => w.layoutSummary(question.where))) };
      if (pending?.outcome === 'open') patchTurn(pending.id, { outcome: 'replaced' });
    }
    const turn: AiTurn = { id: turnId, who: 'ai', mode: 'layout', ask, status: 'done', result, baseline: baselineOf(live), question, ...(result.kind === 'proposal' ? { outcome: 'open' as const } : {}) };
    const now = get().session;
    if (now) set({ session: { ...now, turns: [...now.turns, turn] } });
    return true;
  }

  const busy = () => get().session?.turns.some((t) => t.who === 'ai' && t.status === 'working') ?? false;

  /** The open chat into the timeline's past, when anything was said in it. */
  let pastSeq = 0;
  const archived = (): PastSession[] => {
    const { session, past } = get();
    if (!session || session.turns.length === 0) return past;
    pastSeq += 1;
    return [...past, pastOf(session, `p${pastSeq}`)].slice(-MAX_PAST);
  };

  return {
    session: null,
    past: [],
    text: '',
    paneOpens: 0,
    quick: null,

    open(questionId, mode, brief) {
      const store = paper();
      if (store.readOnly || !store.worksheet.questions.some((q) => q.id === questionId)) return;
      controller?.abort();
      controller = null;
      const anchor = anchorOf(store.worksheet.id);
      const past = archived();
      set((st) => ({
        past,
        session: { questionId, worksheetId: store.worksheet.id, opened: mode, turns: [], stamp: nextStamp(), ...(brief ? { brief } : {}), ...(anchor ? { anchor } : {}) },
        text: '',
        quick: null,
        paneOpens: st.paneOpens + 1,
      }));
    },

    setText: (text) => set({ text }),

    setBrief(patch) {
      set((st) => (st.session?.brief ? { session: { ...st.session, brief: { ...st.session.brief, ...patch } } } : st));
    },

    addRef(source) {
      const brief = get().session?.brief;
      if (!brief) return false;
      if (brief.refs.some((r) => r.id === source.id)) return true;
      if (brief.refs.length >= MAX_REFS) return false;
      get().setBrief({ refs: [...brief.refs, source] });
      return true;
    },

    removeRef(id) {
      const brief = get().session?.brief;
      if (brief) get().setBrief({ refs: brief.refs.filter((r) => r.id !== id) });
    },

    send(words, opts) {
      const s = get().session;
      if (!s || busy()) return;
      if (words !== undefined) {
        // A quick button's words (Harder, Easier): a message like any other, what is in the box stays.
        if (!words.trim() || !quickReady(s, chatQuestionNow(s.questionId))) return;
        set({ session: { ...s, turns: [...s.turns, { id: nextId(), who: 'teacher', text: words.trim() }] }, quick: null });
        void ask({ message: words.trim(), history: historyOf(s.turns) });
        return;
      }
      const text = get().text.trim();
      if (get().quick === 'focus') {
        // Change the focus needs to know what to test instead.
        if (!text || !quickReady(s, chatQuestionNow(s.questionId))) return;
        set({ session: { ...s, turns: [...s.turns, { id: nextId(), who: 'teacher', text, quick: 'focus' }] }, text: '', quick: null });
        void ask({ message: text, history: historyOf(s.turns), quick: 'focus' });
        return;
      }
      if (!text && !sendsEmpty(s, chatQuestionNow(s.questionId))) return;
      const history = historyOf(s.turns);
      set({ session: { ...s, turns: [...s.turns, { id: nextId(), who: 'teacher', text }] }, text: '' });
      // The parts picked on the target chips (k-0964 B): the reply is cut to them.
      void ask({ message: text, history, ...(opts?.scope ? { scope: opts.scope } : {}) });
    },

    setQuick(quick) {
      set({ quick });
    },

    writeAnswer() {
      const s = get().session;
      if (!s || busy()) return;
      const text = words().askAnswer;
      set({ session: { ...s, turns: [...s.turns, { id: nextId(), who: 'teacher', text }] }, quick: null });
      void ask({ message: '', history: historyOf(s.turns), answer: true });
    },

    reword() {
      const s = get().session;
      if (!s || busy() || !quickReady(s, chatQuestionNow(s.questionId))) return;
      set({ session: { ...s, turns: [...s.turns, { id: nextId(), who: 'teacher', text: '', quick: 'reword' }] }, quick: null });
      void ask({ message: '', history: historyOf(s.turns), quick: 'reword' });
    },

    retry(turnId) {
      const s = get().session;
      if (!s || busy()) return;
      const turn = s.turns.find((t): t is AiTurn => t.id === turnId && t.who === 'ai');
      if (!turn) return;
      // Re-run on the current question: a stale proposal, or one the question has moved on from, gives way to the new reply.
      if (turn.outcome === 'stale' || (turn.outcome === 'open' && proposalOf(turn) && !proposalFits(turn))) patchTurn(turnId, { outcome: 'replaced' });
      void ask(turn.ask);
    },

    stop() {
      controller?.abort();
      const s = get().session;
      const working = s?.turns.find((t): t is AiTurn => t.who === 'ai' && t.status === 'working');
      if (working) patchTurn(working.id, { status: 'stopped' });
      controller = null;
    },

    accept(turnId) {
      const s = get().session;
      if (!s) return;
      const turn = s.turns.find((t): t is AiTurn => t.id === turnId && t.who === 'ai');
      const proposal = proposalOf(turn);
      if (!turn || !proposal || turn.outcome !== 'open') return;
      const store = paper();
      if (store.readOnly || store.worksheet.id !== s.worksheetId) return patchTurn(turnId, { outcome: 'stale' });
      const result =
        proposal.kind === 'draft'
          ? applyDraft(store.worksheet, proposal, turn.baseline ?? '', { answerSpace: draftSetting(store.worksheet).answerSpace })
          : proposal.kind === 'answer'
            ? acceptAnswer(store.worksheet, proposal)
            : proposal.kind === 'layout'
              ? applyLayout(store.worksheet, proposal, turn.baseline ?? '')
              : applyModify(store.worksheet, proposal);
      if (!result.applied) return patchTurn(turnId, { outcome: 'stale' });
      store.commit(() => result.worksheet);
      // Answers print in the teacher version: show it, as Write answers does.
      if (proposal.kind === 'answer' && store.mode.version !== 'teacher') store.setMode({ version: 'teacher' });
      const undo = undoOfLatest();
      patchTurn(turnId, { outcome: 'accepted', undo });
      const where = turn.question?.where ?? '';
      useAppDialogs.getState().notify(words().acceptedNotice(where), { label: words().undo, ...undo });
    },

    discard(turnId) {
      const turn = get().session?.turns.find((t): t is AiTurn => t.id === turnId && t.who === 'ai');
      if (turn?.outcome === 'open' || turn?.outcome === 'stale') patchTurn(turnId, { outcome: 'discarded' });
    },

    undo(turnId) {
      const turn = get().session?.turns.find((t): t is AiTurn => t.id === turnId && t.who === 'ai');
      if (!turn || turn.outcome !== 'accepted' || !turn.undo?.live()) return;
      turn.undo.run();
      // The question reads as it did when this was proposed: it can be accepted again, and a
      // later proposal (made on the accepted version) no longer fits.
      set((st) => {
        if (!st.session) return st;
        const at = st.session.turns.findIndex((t) => t.id === turnId);
        const turns = st.session.turns.map((t, i): ChatTurn => {
          if (t.who !== 'ai') return t;
          if (t.id === turnId) return { ...t, outcome: 'open', undo: undefined };
          return i > at && t.outcome === 'open' ? { ...t, outcome: 'stale' } : t;
        });
        return { session: { ...st.session, turns } };
      });
    },

    close() {
      controller?.abort();
      controller = null;
      set({ past: archived(), session: null, text: '', quick: null });
    },
  };
});

/**
 * What every door calls: the chat for this question (the store reads the paper itself), in the
 * editor's ✦ Write tab. Draft comes with its settings filled in from the question (u-cq0j);
 * Modify with its quick actions (k-0808).
 */
export function openQuestionChat(questionId: string, mode: Exclude<ChatMode, 'answer' | 'layout'>): void {
  if (mode === 'modify') {
    if (!modifyDoor(questionId)) useQuestionChat.getState().open(questionId, mode);
    return;
  }
  const question = useWorksheetStore.getState().worksheet.questions.find((q) => q.id === questionId);
  if (!question) return;
  useQuestionChat.getState().open(questionId, 'draft', briefFor(question));
}

/** The question chat in the ✦ Write tab, Draft or Modify, for the paper open now (k-0808). */
export function paneSessionFor(session: ChatSession | null, worksheetId: string): ChatSession | null {
  return session && session.worksheetId === worksheetId ? session : null;
}

/** The closed question chats of this paper, for the ✦ Write chat's timeline (k-0827 step 3). */
export function pastFor(past: readonly PastSession[], worksheetId: string): PastSession[] {
  return past.filter((p) => p.worksheetId === worksheetId);
}
