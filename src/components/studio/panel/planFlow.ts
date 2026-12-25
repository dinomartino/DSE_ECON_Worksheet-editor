import { create } from 'zustand';
import { aiErrorInfo, unresolvedErrorInfo } from '@/ai/errors';
import { spentClient } from '@/ai/spent';
import { isAiError, type AiErrorInfo } from '@/ai/types';
import { useQuestionChat } from '@/components/questionChat/chatStore';
import { useRewrite } from '@/components/rewrite/rewriteStore';
import { aiLongAnswerSpace, recipeFor } from '@/generate/recipe';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import type { Side } from '@/i18n/catalogue';
import { drqPartsOf } from '@/model/drqParts';
import { contentWidth, pageSetupOf } from '@/model/page';
import type { Worksheet } from '@/model/types';
import { readAiStatus } from '@/settings/aiSettings';
import { useWorksheetStore } from '@/store/worksheetStore';
import { drqsOf, type AiTurn, type Chat, type SavedPlan } from '../chat/chatTypes';
import { PLAN_MESSAGES } from '../plan/plan.messages';
import { runnable, runPlan, runsInOpenThread } from '../plan/run';
import type { PaperItem, Plan, ReadContext, ReadDeps, Reader, ReadResult, Target } from '../plan/types';
import { planWords } from '../plan/words';
import { newKind, type NewKind } from '../plan/kinds';
import { paperList } from '../plan/paperList';
import { chipTarget, clearPick, sendDecision } from '../plan/pick';
import { reader } from '../plan/read';
import { ghostsOf, withGhosts } from './ghosts';
import { drqPlace } from './drqPaper';
import { activePaperChat, usePaperChat } from './paperChat';

/**
 * Read first (k-0876 step 3, DESIGN.md § 3; the contract is `plan/types.ts`, the split
 * `Outbox/k-0876/step3-interface.md`): every message of the ✦ Write tab is read before anything
 * is spent. The rules' plan, sure and on screen before Send, runs at once (decision 1a);
 * otherwise Send asks the reader (Jev, or the intent-only main read) and the reply is a plan card
 * with Go / Not that, or a question back. A suggestion the teacher clicks runs as before (1a).
 * With no reader set (`setPaperChatReader(undefined)`) the chat keeps its old send path.
 */

/** How the chat reaches the reader worker's engine (`plan/read.ts` + `plan/paperList.ts`). */
export interface PaperChatReader {
  reader: Reader;
  /** The paper's question list in one number space: the page as shown, drafts in place. */
  items: (shown: Worksheet, side: Side) => readonly PaperItem[];
  /** The client the read uses (tests give a fake); default: Settings' provider, no glossary, never grounded. */
  resolve?: () => Promise<{ ok: true; deps: ReadDeps } | { ok: false; error: AiErrorInfo }>;
}

interface PlanFlowState {
  hookup?: PaperChatReader;
  /** The plan turn being read now, and the way to stop it. */
  reading?: { turnId: string; controller: AbortController };
}

/** The reader worker's engine (k-0880), set from the start; tests set a fake one or none. */
export const usePlanFlow = create<PlanFlowState>(() => ({ hookup: { reader, items: paperList } }));

/** The reader the ✦ Write tab reads with; undefined = the old send path (no plan cards). */
export function setPaperChatReader(hookup: PaperChatReader | undefined): void {
  usePlanFlow.setState({ hookup });
}

const words = () => resolveMessages(PLAN_MESSAGES, uiLanguage());

/** The read's client: Settings' provider, no glossary, never grounded (the full-screen studio reads with it too, k-0905). */
export async function liveResolve(): Promise<{ ok: true; deps: ReadDeps } | { ok: false; error: AiErrorInfo }> {
  const provider = readAiStatus().provider;
  try {
    const { createRunDeps } = await import('@/translate/deps');
    const resolved = await createRunDeps({ glossary: false });
    if (!resolved.ok) return { ok: false, error: unresolvedErrorInfo(resolved) };
    const { client, preset } = resolved.deps;
    // Jev (`studio.read`) only on DSEcon Mentor credits: its client is the one that can decide.
    return { ok: true, deps: { client, preset, jev: typeof client.decide === 'function' } };
  } catch {
    return { ok: false, error: aiErrorInfo('notConfigured', provider) };
  }
}

/** The page as the teacher sees it: the paper with this chat's drafts in place. */
function shownPaper(chat: Chat): Worksheet {
  const { worksheet, insertAnchorId } = useWorksheetStore.getState();
  const answerSpace = aiLongAnswerSpace(worksheet);
  return withGhosts(worksheet, ghostsOf(chat, usePaperChat.getState().run, { answerSpace, contentWidthTwips: contentWidth(pageSetupOf(worksheet)) }), insertAnchorId);
}

const sameTarget = (a: Target, b: Target): boolean =>
  a.kind === b.kind && (a.kind === 'question' ? a.questionId === (b as typeof a).questionId : a.draftId === (b as Exclude<Target, { kind: 'question' }>).draftId);

/** The questions a plan works on, for the next message's focus. */
export function planTargets(plan: Plan): Target[] {
  switch (plan.kind) {
    case 'new':
      return plan.like ? [plan.like] : [];
    case 'change':
      return [plan.target];
    case 'rewrite':
    case 'explanation':
    case 'wording':
    case 'answer':
      return plan.targets;
  }
}

/** What the attached chips are now: the question chat's question, the rewrite run's, or Ask about this's draft. */
export interface Attached {
  questionIds?: readonly string[];
  draftId?: string;
}

/** The plan a turn ran: its own, or the reading the teacher chose instead. */
export const ranPlan = (p: SavedPlan): Plan | undefined => (p.state === 'went' ? p.plan : p.state === 'chosen' && p.chosenAt !== undefined ? p.others[p.chosenAt] : undefined);

/**
 * Everything the message is read with (the reader is given the context, it never builds it).
 * The focus is what the last plan worked on; after a New plan, the drafts it wrote.
 */
export function readContext(text: string, attached: Attached, chat: Chat = activePaperChat()): ReadContext | undefined {
  const hookup = usePlanFlow.getState().hookup;
  if (!hookup) return undefined;
  const { worksheet, mode, selectedQuestionId } = useWorksheetStore.getState();
  const side: Side = mode.language === 'zh' ? 'zh' : 'en';
  const items = hookup.items(shownPaper(chat), side);
  const byQuestion = (id: string) => items.find((i) => i.target.kind === 'question' && i.target.questionId === id)?.target;
  // A DRQ on the paper is the question it became (k-1058).
  const byDraft = (id: string) => items.find((i) => i.target.kind !== 'question' && i.target.draftId === id)?.target ?? byQuestion(questionOfDrq(chat, id) ?? '');
  const chips = [...(attached.questionIds ?? []).map(byQuestion), ...(attached.draftId ? [byDraft(attached.draftId)] : [])].filter((t): t is Target => t !== undefined);
  const selected = selectedQuestionId ? byQuestion(selectedQuestionId) : undefined;
  const recipe = recipeFor(worksheet);
  const anchor = useWorksheetStore.getState().insertAnchorId;
  const cursorItem = anchor ? items.find((i) => i.target.kind === 'question' && i.target.questionId === anchor) : undefined;
  return {
    text,
    attached: chips,
    ...(selected && !chips.some((c) => sameTarget(c, selected)) ? { selected } : {}),
    focus: focusOf(chat, items),
    refs: chat.refs.filter((r) => r.who === 'you').length + (chat.longRefs ?? []).length,
    ...(onlyDrqRefs(chat) ? { refsDrq: true } : {}),
    ...(kindOf(chat) ? { kind: kindOf(chat) } : {}),
    paper: recipe.paper === 'paper1' ? 'paper1' : 'other',
    cursorLq: cursorItem ? !cursorItem.mc : false,
    items,
  };
}

/** The question an accepted DRQ of `chat` is, in the open paper. */
function questionOfDrq(chat: Chat, id: string): string | undefined {
  const drq = drqsOf(chat).find((d) => d.id === id);
  return drq && drqPlace(drq, useWorksheetStore.getState().worksheet)?.question.id;
}

/**
 * MC or LQ as the read leans before the words say (decision 4a): ⚙'s pin, else (Auto) the
 * references' kind when they are all one kind. The words, a "like Q3" and Paper 1 still win in
 * the reader; with neither, the section at the cursor decides (`cursorLq`).
 */
function kindOf(chat: Chat): 'mc' | 'lq' | undefined {
  if (chat.settings.kind) return chat.settings.kind;
  const mc = chat.refs.some((r) => r.who === 'you');
  const lq = (chat.longRefs ?? []).length > 0;
  return mc === lq ? undefined : lq ? 'lq' : 'mc';
}

/** Every reference in the box is a whole DRQ: Sources and two parts or more (one part taken with its Source is an ordinary long question). */
function onlyDrqRefs(chat: Chat): boolean {
  const longs = chat.longRefs ?? [];
  return longs.length > 0 && !chat.refs.some((r) => r.who === 'you') && longs.every((r) => drqPartsOf(r.example.question).length > 0);
}

/** What the last plan worked on (or wrote), among `items`; the full-screen studio's too (k-0905). */
export function focusOf(chat: Chat, items: readonly PaperItem[]): Target[] {
  for (let i = chat.turns.length - 1; i >= 0; i--) {
    const turn = chat.turns[i];
    if (turn.role !== 'ai') continue;
    const ran = turn.plan ? ranPlan(turn.plan) : undefined;
    if (turn.plan && !ran) continue;
    if (ran && ran.kind !== 'new') return planTargets(ran);
    // A New plan, or a reply with no plan: the drafts it wrote, as the page numbers them.
    const wrote = [...turn.draftIds, ...(turn.longIds ?? []), ...(turn.drqId ? [turn.drqId] : [])];
    const drafts = items.filter((it) => it.target.kind !== 'question' && wrote.includes(it.target.draftId)).map((it) => it.target);
    if (drafts.length) return drafts;
    const became = turn.drqId ? questionOfDrq(chat, turn.drqId) : undefined;
    const onPaper = items.find((it) => it.target.kind === 'question' && it.target.questionId === became);
    if (onPaper) return [onPaper.target];
    if (ran) return planTargets(ran);
  }
  return [];
}

/**
 * The one MC question or draft a message would change now (k-0964 A): the one chip attached, else
 * the one the last plan worked on. The Now line names it; undefined when there is none or several.
 */
export function workingOn(attached: Attached, chat: Chat = activePaperChat()): Target | undefined {
  const ctx = readContext('', attached, chat);
  return ctx ? chipTarget(ctx, { sure: false, others: [] }) : undefined;
}

/** Whether a message goes through the reader (one is set); else the composer's own send path. */
export const readsFirst = (): boolean => usePlanFlow.getState().hookup !== undefined;

/**
 * Send, read first. A sure plan runs now (it was on screen before Send): in the open thread
 * when it is about that, else with its words in the chat. Otherwise the reader reads it and the
 * reply waits for Go. Returns false when nothing was sent (no reader, a run or read going).
 */
export function sendPlanned(text: string, attached: Attached): boolean {
  const flow = usePlanFlow.getState();
  const ctx = readContext(text.trim(), attached);
  if (!ctx || flow.reading || busyNow()) return false;
  const rules = flow.hookup!.reader.rules(ctx);
  // The chips' tap, or the rules' sure plan, decides before any read (k-0964 B, D).
  const decided = sendDecision(ctx, rules, runnable);
  clearPick();
  dropWaiting();
  if (decided?.go) {
    const plan = decided.plan;
    if (runsInOpenThread(plan)) {
      runPlan(plan, ctx.text);
      return true;
    }
    const turnId = addPlanTurn(ctx, { plan, others: decided.others, by: 'rules', state: 'went' });
    if (!turnId) return false;
    runPlan(plan, ctx.text, { quiet: true });
    return true;
  }
  // Sure, but not something Go can run here (an LQ draft to change, a tool not offered), or sure of
  // all but the part (k-0964 D): its card, with the other readings one tap away. Reading it again
  // would spend credits for the same answer.
  if (decided) return addPlanTurn(ctx, { plan: decided.plan, others: decided.others, by: 'rules', state: 'waiting' }) !== undefined;
  const turnId = addPlanTurn(ctx, { others: [], by: 'rules', state: 'reading' });
  if (!turnId) return false;
  void read(turnId, ctx);
  return true;
}

/**
 * "Not right?" under the box: another reading picked before Send, run now as the teacher chose
 * it (the turn records the rules' plan as not taken).
 */
export function sendAs(text: string, attached: Attached, plan: Plan, others: Plan[]): boolean {
  const flow = usePlanFlow.getState();
  const ctx = readContext(text.trim(), attached);
  if (!ctx || flow.reading || busyNow() || !runnable(plan)) return false;
  clearPick();
  dropWaiting();
  if (runsInOpenThread(plan)) {
    runPlan(plan, ctx.text);
    return true;
  }
  const turnId = addPlanTurn(ctx, { plan, others, by: 'rules', state: 'went' });
  if (!turnId) return false;
  runPlan(plan, ctx.text, { quiet: true });
  return true;
}

function addPlanTurn(ctx: ReadContext, plan: Omit<SavedPlan, 'text' | 'attached'>): string | undefined {
  const saved: SavedPlan = { text: ctx.text, attached: [...ctx.attached], ...plan };
  return usePaperChat.getState().addPlan(ctx.text, saved, saidFor(saved));
}

/** The words a build before k-0876 step 3 shows for a plan turn (its reply note). `m`: the full-screen studio names drafts its own way (k-0905). */
export function saidFor(p: SavedPlan, m: ReturnType<typeof words> = words()): string {
  const plan = p.state === 'chosen' && p.chosenAt !== undefined ? p.others[p.chosenAt] : p.plan;
  if (p.state === 'reading') return m.reading;
  if (!plan) return p.state === 'dropped' ? m.dropped : p.state === 'waiting' && p.others.length === 0 ? m.askNumber : m.askWhat;
  const sentence = planWords(plan, m);
  return p.state === 'went' || p.state === 'chosen' ? m.wentWhat(sentence) : p.state === 'dropped' ? m.droppedWhat(sentence) : sentence;
}

/** A plan still waiting for Go when a newer message comes: dropped (its card says so). */
function dropWaiting(): void {
  const chat = activePaperChat();
  for (const turn of chat.turns)
    if (turn.role === 'ai' && turn.plan && (turn.plan.state === 'waiting' || (turn.plan.state === 'reading' && usePlanFlow.getState().reading?.turnId !== turn.id))) {
      const plan: SavedPlan = { ...turn.plan, state: 'dropped' };
      usePaperChat.getState().setPlan(turn.id, { state: 'dropped' }, { said: saidFor(plan) });
    }
}

async function read(turnId: string, ctx: ReadContext): Promise<void> {
  const hookup = usePlanFlow.getState().hookup;
  if (!hookup) return;
  const controller = new AbortController();
  usePlanFlow.setState({ reading: { turnId, controller } });
  const store = usePaperChat.getState();
  try {
    const resolved = await (hookup.resolve ?? liveResolve)();
    if (controller.signal.aborted) return;
    if (!resolved.ok) {
      store.setPlan(turnId, { state: 'dropped' }, { error: resolved.error });
      return;
    }
    // What the read cost, from Mentor's receipts (k-0876 step 4): on the card under its words.
    let spent = 0;
    const counted = { ...resolved.deps, client: spentClient(resolved.deps.client, (credits) => (spent += credits)) };
    const result: ReadResult = await hookup.reader.read(ctx, counted, controller.signal);
    if (controller.signal.aborted) return;
    const paid = spent > 0 ? { readCredits: spent } : {};
    const patch: Partial<SavedPlan> = result.route === 'plan' ? { plan: result.plan, others: result.others, by: result.by, state: 'waiting', ...paid } : { others: result.choices, about: result.about, by: result.by, state: 'waiting', ...paid };
    // In whichever chat asked: another paper may have been opened while it was read, and the read is paid for.
    const current = usePaperChat
      .getState()
      .chats.flatMap((chat) => chat.turns)
      .find((t): t is AiTurn => t.id === turnId && t.role === 'ai');
    if (!current?.plan) return;
    const next = { ...current.plan, ...patch };
    store.setPlan(turnId, patch, { said: saidFor(next), error: null });
  } catch (error) {
    if (controller.signal.aborted) return;
    const info = isAiError(error) ? error.info : aiErrorInfo('badOutput', readAiStatus().provider);
    store.setPlan(turnId, { state: 'dropped' }, { error: info });
  } finally {
    if (usePlanFlow.getState().reading?.controller === controller) usePlanFlow.setState({ reading: undefined });
  }
}

/** Stop the read going now: its card is dropped, nothing was spent beyond the read. */
export function stopReading(): void {
  const reading = usePlanFlow.getState().reading;
  if (!reading) return;
  reading.controller.abort();
  usePlanFlow.setState({ reading: undefined });
  const turn = activePaperChat().turns.find((t): t is AiTurn => t.id === reading.turnId && t.role === 'ai');
  if (turn?.plan) usePaperChat.getState().setPlan(turn.id, { state: 'dropped' }, { said: saidFor({ ...turn.plan, state: 'dropped' }) });
}

/** Try again after a failed read: the same words and chips, read again. */
export function readAgain(turnId: string): void {
  const turn = activePaperChat().turns.find((t): t is AiTurn => t.id === turnId && t.role === 'ai');
  if (!turn?.plan || usePlanFlow.getState().reading || usePaperChat.getState().run) return;
  const ctx = readContext(turn.plan.text, {});
  if (!ctx) return;
  // The chips it was read with, as they were.
  const again: ReadContext = { ...ctx, attached: turn.plan.attached };
  dropWaiting();
  usePaperChat.getState().setPlan(turnId, { state: 'reading' }, { said: words().reading, error: null });
  void read(turnId, again);
}

/** Go on a plan card. */
export function goPlan(turnId: string): void {
  const turn = activePaperChat().turns.find((t): t is AiTurn => t.id === turnId && t.role === 'ai');
  const p = turn?.plan;
  if (!p?.plan || p.state !== 'waiting' || !runnable(p.plan) || busyNow()) return;
  usePaperChat.getState().setPlan(turnId, { state: 'went' }, { said: saidFor({ ...p, state: 'went' }) });
  runPlan(p.plan, p.text, { quiet: true });
}

/** A reading from "Not that ▾" or the question back's buttons: switched to and run. */
export function choosePlan(turnId: string, index: number): void {
  const turn = activePaperChat().turns.find((t): t is AiTurn => t.id === turnId && t.role === 'ai');
  const p = turn?.plan;
  const plan = p?.others[index];
  if (!p || !plan || p.state !== 'waiting' || !runnable(plan) || busyNow()) return;
  const next: SavedPlan = { ...p, state: 'chosen', chosenAt: index };
  usePaperChat.getState().setPlan(turnId, { state: 'chosen', chosenAt: index }, { said: saidFor(next) });
  runPlan(plan, p.text, { quiet: true });
}

/** A New plan's MC, LQ or DRQ flipped on its card before Go (decision 4a; k-1029); its words follow. */
export function setPlanKind(turnId: string, to: NewKind): void {
  const turn = activePaperChat().turns.find((t): t is AiTurn => t.id === turnId && t.role === 'ai');
  const p = turn?.plan;
  if (!p?.plan || p.plan.kind !== 'new' || p.state !== 'waiting' || newKind(p.plan) === to) return;
  const { marks, drq: _drq, ...rest } = p.plan;
  void _drq;
  // An LQ's marks are not a DRQ's total, nor the other way round.
  const keep = to === 'lq' && !p.plan.drq && marks ? { marks } : {};
  const plan: Plan = to === 'drq' ? { ...rest, qtype: 'lq', drq: true } : { ...rest, qtype: to, ...keep };
  usePaperChat.getState().setPlan(turnId, { plan }, { said: saidFor({ ...p, plan }) });
}

/** "Something else… (type it)": the card is dropped and the box is the teacher's again. */
export function dropPlan(turnId: string): void {
  const turn = activePaperChat().turns.find((t): t is AiTurn => t.id === turnId && t.role === 'ai');
  if (!turn?.plan || turn.plan.state !== 'waiting') return;
  usePaperChat.getState().setPlan(turnId, { state: 'dropped' }, { said: saidFor({ ...turn.plan, state: 'dropped' }) });
}

/** A run going anywhere in the ✦ Write tab (the paper chat, the question chat, a rewrite): Go waits. */
function busyNow(): boolean {
  if (usePaperChat.getState().run || usePlanFlow.getState().reading) return true;
  const q = useQuestionChat.getState().session;
  if (q?.turns.some((t) => t.who === 'ai' && t.status === 'working')) return true;
  const phase = useRewrite.getState().state.phase;
  return phase === 'running';
}

/**
 * Where the chat scrolls so a waiting plan card is on screen (k-1001): its end at the bottom of the
 * pane with the words above it, or its top when it is taller than the pane. The card is not always
 * the last thing in the chat: an open question chat, or the drafts, can sit under it.
 */
export function cardScrollTop(card: { top: number; height: number }, pane: number): number {
  const gap = 12;
  return Math.max(0, Math.min(card.top - gap, card.top + card.height + gap - pane));
}

/** The plan waiting for Go in the open chat, for the Now line and the credits row. */
export function waitingPlan(chat: Chat): { turnId: string; plan: SavedPlan } | undefined {
  for (let i = chat.turns.length - 1; i >= 0; i--) {
    const t = chat.turns[i];
    if (t.role === 'ai' && t.plan) return t.plan.state === 'waiting' || t.plan.state === 'reading' ? { turnId: t.id, plan: t.plan } : undefined;
  }
  return undefined;
}
