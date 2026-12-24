import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { aiErrorInfo } from '@/ai/errors';
import { spentClient } from '@/ai/spent';
import { isAiError } from '@/ai/types';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import { readAiStatus } from '@/settings/aiSettings';
import type { TurnRead } from '@/questionStudio/understand';
import type { ChatState } from '../chat/chatStore';
import { CHAT_COUNTS, type AiTurn, type Chat, type SavedPlan } from '../chat/chatTypes';
import { briefsOf, editable } from '../chat/intent';
import { focusOf, liveResolve, saidFor, usePlanFlow } from '../panel/planFlow';
import { clearPick, sendDecision } from './pick';
import { answerAbout, planOfAnswerRead } from './answer';
import { START_CHARS, type ListedItem } from './paperList';
import type { StudioScope } from './PlanCard';
import { PLAN_MESSAGES } from './plan.messages';
import type { Plan, ReadContext, ReadResult, Target } from './types';
import { draftNamed } from './words';

/**
 * Read first in the full-screen Question studio (k-0905, `Outbox/k-0876/DESIGN.md` Decision 8):
 * the same message box and plan card as the ✦ Write tab (`panel/planFlow.ts`), but there is no
 * paper. So the reader is given only the studio's drafts, by their own "draft n" numbers, and new
 * questions are MC (the studio writes no LQ): only New plans and changes to its drafts apply. The
 * reader is the ✦ Write tab's (`usePlanFlow`'s hookup); a plan turn is saved in the chat exactly
 * as there (`SavedPlan` inside an AI turn), so a build before k-0905 shows its words.
 *
 * It mirrors `planFlow.ts` over a store passed in, not the paper chat (that module is bound to the
 * paper and the page); the two could share one core once the k-0905..k-0908 leftovers settle.
 */

type Store = UseBoundStore<StoreApi<ChatState>>;

const isDraft = (t: Target): t is Extract<Target, { kind: 'draft' }> => t.kind === 'draft';

/**
 * What Go can run in the studio: new MC (one more like a draft included), and a change, rewrite,
 * new explanation, Improve wording or answer on its own drafts. Never an LQ or a paper question.
 */
export function studioRunnable(plan: Plan): boolean {
  switch (plan.kind) {
    case 'new':
      return plan.qtype === 'mc' && (!plan.like || isDraft(plan.like));
    case 'change':
      return isDraft(plan.target);
    case 'rewrite':
    case 'explanation':
    case 'wording':
      return plan.targets.length > 0 && plan.targets.every(isDraft);
    case 'answer':
      return plan.targets.some(isDraft);
  }
}

/** The studio's drafts as the reader's list: by their "draft n" numbers, the ones added to a paper left out. */
export function studioItems(chat: Pick<Chat, 'drafts'>): ListedItem[] {
  return [...chat.drafts]
    .filter(editable)
    .sort((a, b) => a.no - b.no)
    .map((d) => {
      const brief = briefsOf({ drafts: [d] })[0];
      return {
        target: { kind: 'draft', draftId: d.id, number: String(d.no) },
        mc: true,
        empty: false,
        text: brief.stem.slice(0, START_CHARS),
        ...(brief.table ? { table: true } : {}),
        ...(brief.diagram ? { figure: true } : {}),
      };
    });
}

/** The words a plan turn is saved with: drafts named as the studio names them. */
const studioWords = () => draftNamed(resolveMessages(PLAN_MESSAGES, uiLanguage()));
const said = (p: SavedPlan): string => saidFor(p, studioWords());

export interface StudioPlans {
  /** The studio's reading going now, and the way to stop it. */
  useReading: UseBoundStore<StoreApi<{ reading?: { turnId: string; controller: AbortController } }>>;
  /** What the card and the line under the box need: runnable plans, the chat whose drafts an answer prices. */
  scope: (chat: Chat) => StudioScope;
  /** The message as the reader is given it; undefined with no reader set (the old send path). */
  readContext: (text: string, draftId: string | undefined, chat?: Chat) => ReadContext | undefined;
  /** Send, read first. False when nothing was sent (no reader, a run or a read going). */
  send: (text: string, draftId: string | undefined) => boolean;
  /** "Not right?": another reading, run now as the teacher chose it. */
  sendAs: (text: string, draftId: string | undefined, plan: Plan, others: Plan[]) => boolean;
  go: (turnId: string) => void;
  choose: (turnId: string, index: number) => void;
  drop: (turnId: string) => void;
  stop: () => void;
  readAgain: (turnId: string) => void;
  /** A plan run on the studio's store (Go, a sure plan on Send). */
  run: (plan: Plan, text: string, opts?: { quiet?: boolean }) => void;
}

/** The studio's read-first flow over its chat store (`live.ts:useChat`; a test's own store). */
export function createStudioPlans(store: Store): StudioPlans {
  const useReading = create<{ reading?: { turnId: string; controller: AbortController } }>(() => ({}));
  const active = (): Chat => {
    const s = store.getState();
    return s.chats.find((c) => c.id === s.activeId) ?? s.chats[0];
  };
  const turnOf = (turnId: string): AiTurn | undefined => {
    for (const chat of store.getState().chats) {
      const t = chat.turns.find((each): each is AiTurn => each.id === turnId && each.role === 'ai');
      if (t) return t;
    }
    return undefined;
  };
  const busy = () => store.getState().run !== undefined || useReading.getState().reading !== undefined;

  const readContext = (text: string, draftId: string | undefined, chat: Chat = active()): ReadContext | undefined => {
    if (!usePlanFlow.getState().hookup) return undefined;
    const items = studioItems(chat);
    const chip = draftId ? items.find((i) => isDraft(i.target) && i.target.draftId === draftId)?.target : undefined;
    return {
      text,
      attached: chip ? [chip] : [],
      focus: focusOf(chat, items),
      refs: chat.refs.filter((r) => r.who === 'you').length + (chat.longRefs ?? []).length,
      // The studio writes MC only, as Paper 1 does: a new plan is MC whatever the words say.
      kind: 'mc',
      paper: 'paper1',
      cursorLq: false,
      items,
    };
  };

  const run = (plan: Plan, text: string, opts: { quiet?: boolean } = {}): void => {
    if (!studioRunnable(plan)) return;
    const s = store.getState();
    const quiet = { quiet: opts.quiet === true };
    switch (plan.kind) {
      case 'new': {
        const count = CHAT_COUNTS.find((c) => c === plan.count);
        if (count) s.setSettings({ count });
        // The level the words asked for ("for my weaker students", k-0908), this request only.
        const level = plan.level === 'easier' || plan.level === 'harder' ? { level: plan.level } : {};
        if (plan.like && isDraft(plan.like)) return void s.runPlanned({ kind: 'change', draftIds: [plan.like.draftId], how: 'another', parts: [], ...level }, text, quiet);
        void s.runPlanned({ kind: 'new', qtype: 'mc', count: plan.count, ...level }, text, quiet);
        // The box's reference chips go with the message (k-0901): the run keeps what it was sent with.
        s.clearReferences();
        return;
      }
      case 'change':
        if (isDraft(plan.target)) void s.runPlanned({ kind: 'change', draftIds: [plan.target.draftId], how: plan.how, parts: plan.parts, ...(plan.options?.length ? { options: plan.options } : {}) }, text, quiet);
        return;
      case 'rewrite':
        return void s.runPlanned({ kind: 'change', draftIds: plan.targets.filter(isDraft).map((t) => t.draftId), how: plan.how, parts: plan.parts, ...(plan.options?.length ? { options: plan.options } : {}) }, text, quiet);
      case 'explanation':
      case 'wording':
        // A new version of each draft, its explanation (or its language) changed as the words say.
        return void s.runPlanned({ kind: 'change', draftIds: plan.targets.filter(isDraft).map((t) => t.draftId), how: 'change', parts: [plan.kind === 'explanation' ? 'explanation' : 'language'] }, text, quiet);
      case 'answer': {
        const drafts = plan.targets.filter(isDraft);
        const read = answerAbout(drafts, active());
        if (!read) return;
        const none = resolveMessages(PLAN_MESSAGES, uiLanguage()).noAnswer;
        // The read says it is a change after all (k-0964): that plan's card, waiting for Go.
        const instead = (turn: TurnRead) => {
          const next = planOfAnswerRead(drafts, read.about, turn);
          if (!next || !studioRunnable(next)) return undefined;
          const saved: SavedPlan = { text, attached: [...drafts], plan: next, others: [plan], by: 'main', state: 'waiting' };
          return { plan: saved, said: said(saved) };
        };
        return void s.runPlanned({ kind: 'answer', about: read.about, target: read.target, none, instead }, text, quiet);
      }
    }
  };

  const addPlanTurn = (ctx: ReadContext, plan: Omit<SavedPlan, 'text' | 'attached'>): string | undefined => {
    const saved: SavedPlan = { text: ctx.text, attached: [...ctx.attached], ...plan };
    return store.getState().addPlan(ctx.text, saved, said(saved));
  };

  /** A plan still waiting for Go when a newer message comes: dropped (its card says so). */
  const dropWaiting = (): void => {
    const reading = useReading.getState().reading?.turnId;
    for (const turn of active().turns)
      if (turn.role === 'ai' && turn.plan && (turn.plan.state === 'waiting' || (turn.plan.state === 'reading' && reading !== turn.id)))
        store.getState().setPlan(turn.id, { state: 'dropped' }, { said: said({ ...turn.plan, state: 'dropped' }) });
  };

  const read = async (turnId: string, ctx: ReadContext): Promise<void> => {
    const hookup = usePlanFlow.getState().hookup;
    if (!hookup) return;
    const controller = new AbortController();
    useReading.setState({ reading: { turnId, controller } });
    const s = store.getState();
    try {
      const resolved = await (hookup.resolve ?? liveResolve)();
      if (controller.signal.aborted) return;
      if (!resolved.ok) return s.setPlan(turnId, { state: 'dropped' }, { error: resolved.error });
      let spent = 0;
      const counted = { ...resolved.deps, client: spentClient(resolved.deps.client, (credits) => (spent += credits)) };
      const result: ReadResult = await hookup.reader.read(ctx, counted, controller.signal);
      if (controller.signal.aborted) return;
      const paid = spent > 0 ? { readCredits: spent } : {};
      const patch: Partial<SavedPlan> = result.route === 'plan' ? { plan: result.plan, others: result.others, by: result.by, state: 'waiting', ...paid } : { others: result.choices, about: result.about, by: result.by, state: 'waiting', ...paid };
      const current = turnOf(turnId);
      if (!current?.plan) return;
      s.setPlan(turnId, patch, { said: said({ ...current.plan, ...patch }), error: null });
    } catch (error) {
      if (controller.signal.aborted) return;
      s.setPlan(turnId, { state: 'dropped' }, { error: isAiError(error) ? error.info : aiErrorInfo('badOutput', readAiStatus().provider) });
    } finally {
      if (useReading.getState().reading?.controller === controller) useReading.setState({ reading: undefined });
    }
  };

  const waitingTurn = (turnId: string): (AiTurn & { plan: SavedPlan }) | undefined => {
    const turn = turnOf(turnId);
    return turn?.plan?.state === 'waiting' ? (turn as AiTurn & { plan: SavedPlan }) : undefined;
  };

  return {
    useReading,
    scope: (chat) => ({ runnable: studioRunnable, chat }),
    readContext,
    run,

    send(text, draftId) {
      const hookup = usePlanFlow.getState().hookup;
      const ctx = readContext(text.trim(), draftId);
      if (!hookup || !ctx || busy()) return false;
      const rules = hookup.reader.rules(ctx);
      // The chips' tap, or the rules' sure plan, decides before any read (k-0964 B, D).
      const decided = sendDecision(ctx, rules, studioRunnable);
      clearPick();
      dropWaiting();
      if (decided?.go) {
        if (!addPlanTurn(ctx, { plan: decided.plan, others: decided.others, by: 'rules', state: 'went' })) return false;
        run(decided.plan, ctx.text, { quiet: true });
        return true;
      }
      // Sure, but not one the studio runs, or sure of all but the part (D): its card, with no read (it would say the same).
      if (decided) return addPlanTurn(ctx, { plan: decided.plan, others: decided.others, by: 'rules', state: 'waiting' }) !== undefined;
      const turnId = addPlanTurn(ctx, { others: [], by: 'rules', state: 'reading' });
      if (!turnId) return false;
      void read(turnId, ctx);
      return true;
    },

    sendAs(text, draftId, plan, others) {
      const ctx = readContext(text.trim(), draftId);
      if (!ctx || busy() || !studioRunnable(plan)) return false;
      clearPick();
      dropWaiting();
      if (!addPlanTurn(ctx, { plan, others, by: 'rules', state: 'went' })) return false;
      run(plan, ctx.text, { quiet: true });
      return true;
    },

    go(turnId) {
      const turn = waitingTurn(turnId);
      const plan = turn?.plan.plan;
      if (!turn || !plan || !studioRunnable(plan) || busy()) return;
      store.getState().setPlan(turnId, { state: 'went' }, { said: said({ ...turn.plan, state: 'went' }) });
      run(plan, turn.plan.text, { quiet: true });
    },

    choose(turnId, index) {
      const turn = waitingTurn(turnId);
      const plan = turn?.plan.others[index];
      if (!turn || !plan || !studioRunnable(plan) || busy()) return;
      store.getState().setPlan(turnId, { state: 'chosen', chosenAt: index }, { said: said({ ...turn.plan, state: 'chosen', chosenAt: index }) });
      run(plan, turn.plan.text, { quiet: true });
    },

    drop(turnId) {
      const turn = waitingTurn(turnId);
      if (turn) store.getState().setPlan(turnId, { state: 'dropped' }, { said: said({ ...turn.plan, state: 'dropped' }) });
    },

    stop() {
      const reading = useReading.getState().reading;
      if (!reading) return;
      reading.controller.abort();
      useReading.setState({ reading: undefined });
      const turn = turnOf(reading.turnId);
      if (turn?.plan) store.getState().setPlan(turn.id, { state: 'dropped' }, { said: said({ ...turn.plan, state: 'dropped' }) });
    },

    readAgain(turnId) {
      const turn = turnOf(turnId);
      if (!turn?.plan || busy()) return;
      const ctx = readContext(turn.plan.text, undefined);
      if (!ctx) return;
      dropWaiting();
      store.getState().setPlan(turnId, { state: 'reading' }, { said: studioWords().reading, error: null });
      void read(turnId, { ...ctx, attached: turn.plan.attached });
    },
  };
}
