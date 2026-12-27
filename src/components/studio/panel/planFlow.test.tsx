import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRESETS } from '@/ai/providers';
import { aiErrorInfo } from '@/ai/errors';
import { AiError } from '@/ai/types';
import { createMcqQuestion, createParagraphBlock, createWorksheet } from '@/model/factories';
import type { BiText, McqQuestion, Worksheet } from '@/model/types';
import { scriptedClient } from '@/translate/testKit';
import type { AiTurn, Chat, SavedPlan } from '../chat/chatTypes';
import type { TurnRead } from '@/questionStudio/understand';
import type { PaperItem, Plan, ReadContext, ReadResult, Reader, RulesRead, Target } from '../plan/types';

// A server render reads zustand's initial state; read the live ones so setState shows.
const liveStore = vi.hoisted(() => async <T extends object>(importOriginal: () => Promise<T>, key: keyof T) => {
  const real = await importOriginal();
  const store = real[key] as unknown as { getState(): unknown };
  const live = (select: (s: unknown) => unknown) => select(store.getState());
  return { ...real, [key]: Object.assign(live, store) };
});
vi.mock('@/store/worksheetStore', (importOriginal) => liveStore(importOriginal, 'useWorksheetStore' as never));
vi.mock('@/components/questionChat/chatStore', (importOriginal) => liveStore(importOriginal, 'useQuestionChat' as never));
vi.mock('@/components/studio/panel/paperChat', (importOriginal) => liveStore(importOriginal, 'usePaperChat' as never));
vi.mock('@/components/studio/panel/writePanelState', (importOriginal) => liveStore(importOriginal, 'useWritePanel' as never));
vi.mock('@/components/rewrite/rewriteStore', (importOriginal) => liveStore(importOriginal, 'useRewrite' as never));
vi.mock('@/components/studio/panel/planFlow', (importOriginal) => liveStore(importOriginal, 'usePlanFlow' as never));

const { useWorksheetStore } = await import('@/store/worksheetStore');
const { setQuestionChatEnv, useQuestionChat, openQuestionChat } = await import('@/components/questionChat/chatStore');
const { activePaperChat, usePaperChat } = await import('./paperChat');
const { WritePanel } = await import('./WritePanel');
const { cardScrollTop, choosePlan, dropPlan, goPlan, readAgain, readContext, readsFirst, sendPlanned, setPaperChatReader, setPlanKind, stopReading, usePlanFlow, waitingPlan } = await import('./planFlow');
const { usePlanLine } = await import('../plan/PlanLine');
const { PLAN_MESSAGES } = await import('../plan/plan.messages');
const { planWords } = await import('../plan/words');
const { clearPick, setPick, tap, usePick } = await import('../plan/pick');
const { WRITE_PANEL_MESSAGES } = await import('./panel.messages');
const { resolveMessages } = await import('@/i18n/catalogue');
const { readChat } = await import('../chat/chatStorage');
const { useRewrite } = await import('@/components/rewrite/rewriteStore');

/**
 * Read first (k-0876 step 3): the ✦ Write tab reads every message before it spends anything,
 * through the reader worker's engine (`plan/types.ts`'s `Reader`, a fake here: the chat's side is
 * tested against the contract only, never the reader's implementation).
 */

const P = resolveMessages(PLAN_MESSAGES, 'en');
const W = resolveMessages(WRITE_PANEL_MESSAGES, 'en');
const bi = (en: string): BiText => ({ en: en ? [{ text: en }] : [], zh: [] });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const q = (id: string, number: string): Target => ({ kind: 'question', questionId: id, number });
const NEW_ONE: Plan = { kind: 'new', qtype: 'mc', count: 1 };

function setup() {
  const base = createMcqQuestion();
  const full: McqQuestion = { ...base, blocks: [createParagraphBlock(bi('Which is a free good?'))], options: base.options.map((o, i) => ({ ...o, text: bi(['Air', 'Water', 'Rice', 'Land'][i]) })) };
  const second: McqQuestion = { ...createMcqQuestion(), blocks: [createParagraphBlock(bi('Which is a public good?'))] };
  const ws: Worksheet = { ...createWorksheet(), questions: [full, second] };
  useWorksheetStore.getState().replaceWorksheet(ws);
  useWorksheetStore.setState({ readOnly: false, selectedQuestionId: undefined, mode: { ...useWorksheetStore.getState().mode, language: 'en' } });
  usePaperChat.getState().deletePaperChats(ws.id);
  usePaperChat.getState().openPaper(ws.id);
  useQuestionChat.setState({ session: null, past: [], text: '', quick: null });
  // The paper chat's runs are the engines' own tests: here, only what Go asked of them.
  const runs: Array<{ job: unknown; text: string; quiet?: boolean }> = [];
  usePaperChat.setState({
    runPlanned: async (job, text, opts) => {
      runs.push({ job, text, quiet: opts?.quiet });
    },
  });
  return { ws, full, second, runs };
}

/** The paper list as the reader worker's `paperList` gives it: printed numbers, page order. */
const items = (shown: Worksheet): PaperItem[] => shown.questions.map((x, i) => ({ target: q(x.id, String(i + 1)), mc: true, empty: false, text: '' }));

interface Fake {
  rules?: (ctx: ReadContext) => RulesRead;
  read?: (ctx: ReadContext, signal: AbortSignal) => Promise<ReadResult>;
}
function hook(fake: Fake = {}) {
  const seen: { ctx: ReadContext[]; reads: number } = { ctx: [], reads: 0 };
  const reader: Reader = {
    rules: (ctx) => {
      seen.ctx.push(ctx);
      return fake.rules?.(ctx) ?? { sure: false, others: [] };
    },
    read: async (ctx, _deps, signal) => {
      seen.reads += 1;
      return fake.read ? fake.read(ctx, signal) : { route: 'ask', choices: [], about: [], by: 'jev' };
    },
    readJob: () => null,
  };
  setPaperChatReader({ reader, items, resolve: async () => ({ ok: true, deps: { client: {} as never, preset: PRESETS.mentor, jev: true } }) });
  return seen;
}

const aiTurns = (chat: Chat = activePaperChat()) => chat.turns.filter((t): t is AiTurn => t.role === 'ai');
const lastPlan = () => aiTurns().at(-1)!;

const savedRunPlanned = usePaperChat.getState().runPlanned;
beforeEach(() => {
  setPaperChatReader(undefined);
  usePlanFlow.setState({ reading: undefined });
});
afterEach(() => {
  setPaperChatReader(undefined);
  usePaperChat.setState({ runPlanned: savedRunPlanned });
  setQuestionChatEnv(null);
  useQuestionChat.getState().close();
  useQuestionChat.setState({ past: [] });
  useRewrite.getState().close();
  useRewrite.setState({ past: [] });
});

describe('read first: the hookup (k-0876 step 3)', () => {
  it('no reader set: the old send path, nothing read', () => {
    setup();
    expect(readsFirst()).toBe(false);
    expect(sendPlanned('make Q2 harder', {})).toBe(false);
    expect(activePaperChat().turns).toHaveLength(0);
  });

  it('a read that ends after another paper was opened still lands on its own card', async () => {
    const { ws } = setup();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    hook({ read: async () => (await held, { route: 'plan', plan: NEW_ONE, others: [], by: 'jev' }) });
    expect(sendPlanned('one more like it', {})).toBe(true);
    await settle();
    usePaperChat.getState().openPaper('another-paper');
    release();
    await settle();
    await settle();
    usePaperChat.getState().openPaper(ws.id);
    expect(waitingPlan(activePaperChat())?.plan?.state).toBe('waiting');
  });

  it('the context: the paper list, the chips, the page selection, the references, Paper 1 or not', () => {
    const { full, second } = setup();
    hook();
    useWorksheetStore.setState({ selectedQuestionId: second.id });
    const ctx = readContext('  harder  ', { questionIds: [full.id] })!;
    expect(ctx.items.map((i) => i.target)).toEqual([q(full.id, '1'), q(second.id, '2')]);
    expect(ctx.attached).toEqual([q(full.id, '1')]);
    expect(ctx.selected).toEqual(q(second.id, '2'));
    expect(ctx).toMatchObject({ text: '  harder  ', refs: 0, focus: [], paper: 'other', cursorLq: false });
    // The selected question is not a hint as well when it is attached.
    expect(readContext('x', { questionIds: [second.id] })!.selected).toBeUndefined();
  });
});

describe('read first: Send (k-0876 step 3)', () => {
  it('a sure plan runs at once: the words once in the chat, a done line, the paper chat runs it quietly; nothing is read', async () => {
    const { runs } = setup();
    const seen = hook({ rules: () => ({ sure: true, plan: NEW_ONE, others: [] }) });
    expect(sendPlanned('one more MC on elasticity', {})).toBe(true);
    await settle();
    const turns = activePaperChat().turns;
    expect(turns.map((t) => t.role)).toEqual(['user', 'ai']);
    expect(turns[0]).toMatchObject({ role: 'user', text: 'one more MC on elasticity' });
    expect(lastPlan().plan).toMatchObject({ state: 'went', by: 'rules', plan: NEW_ONE });
    expect(lastPlan().notes).toEqual([{ kind: 'reply', text: P.wentWhat(P.newMc(1)), draftNo: 0 }]);
    expect(runs).toEqual([{ job: { kind: 'new', qtype: 'mc', count: 1 }, text: 'one more MC on elasticity', quiet: true }]);
    expect(seen.reads).toBe(0);
  });

  it('not sure: reads first, then a plan card waits for Go; Go runs it, and the next message reads with what it worked on in focus', async () => {
    const { full, runs } = setup();
    const change: Plan = { kind: 'change', target: q(full.id, '1'), how: 'harder', parts: [] };
    const seen = hook({ read: async () => ({ route: 'plan', plan: NEW_ONE, others: [change], by: 'jev' }) });
    expect(sendPlanned('a pie-chart version', {})).toBe(true);
    expect(lastPlan().plan?.state).toBe('reading');
    expect(usePlanFlow.getState().reading?.turnId).toBe(lastPlan().id);
    await settle();
    expect(lastPlan().plan).toMatchObject({ state: 'waiting', plan: NEW_ONE, others: [change], by: 'jev' });
    expect((lastPlan().notes[0] as { text: string }).text).toBe(P.newMc(1));
    expect(usePlanFlow.getState().reading).toBeUndefined();
    expect(waitingPlan(activePaperChat())?.turnId).toBe(lastPlan().id);
    expect(runs).toHaveLength(0);
    goPlan(lastPlan().id);
    expect(lastPlan().plan?.state).toBe('went');
    expect(runs).toEqual([{ job: { kind: 'new', qtype: 'mc', count: 1 }, text: 'a pie-chart version', quiet: true }]);
    // Go twice runs once.
    goPlan(lastPlan().id);
    expect(runs).toHaveLength(1);
    expect(seen.reads).toBe(1);
    // A done New plan with no drafts yet puts nothing in focus; a change puts its question there.
    sendPlanned('next', {});
    expect(seen.ctx.at(-1)!.focus).toEqual([]);
  });

  it('Not that: another reading is chosen and run; Something else drops the card', async () => {
    const { full, runs } = setup();
    const draftChange: Plan = { kind: 'change', target: { kind: 'draft', draftId: 'd1', number: '3' }, how: 'easier', parts: [] };
    const seen = hook({ read: async () => ({ route: 'plan', plan: { kind: 'change', target: q(full.id, '1'), how: 'harder', parts: [] }, others: [draftChange], by: 'main' }) });
    sendPlanned('easier please', {});
    await settle();
    choosePlan(lastPlan().id, 0);
    expect(lastPlan().plan).toMatchObject({ state: 'chosen', chosenAt: 0 });
    expect((lastPlan().notes[0] as { text: string }).text).toBe(P.wentWhat(P.easier(P.qDraft('3'))));
    expect(runs).toEqual([{ job: { kind: 'change', draftIds: ['d1'], how: 'easier', parts: [] }, text: 'easier please', quiet: true }]);
    sendPlanned('again', {});
    // What the chosen reading worked on is the next message's focus.
    expect(seen.ctx.at(-1)!.focus).toEqual([draftChange.target]);
    await settle();
    dropPlan(lastPlan().id);
    expect(lastPlan().plan?.state).toBe('dropped');
  });

  it('a question back: one button per reading; a choice runs it; a newer message drops a card still waiting', async () => {
    const { full, runs } = setup();
    const choices: Plan[] = [
      { kind: 'change', target: q(full.id, '1'), how: 'change', parts: [] },
      { kind: 'new', qtype: 'mc', count: 1, like: q(full.id, '1') },
    ];
    hook({ read: async () => ({ route: 'ask', choices, about: [q(full.id, '1')], by: 'jev' }) });
    sendPlanned('Q1', {});
    await settle();
    expect(lastPlan().plan).toMatchObject({ state: 'waiting', others: choices, about: [q(full.id, '1')] });
    expect(lastPlan().plan?.plan).toBeUndefined();
    const first = lastPlan().id;
    sendPlanned('Q1 again', {});
    expect(aiTurns().find((t) => t.id === first)?.plan?.state).toBe('dropped');
    await settle();
    // What was in the box when the run was sent (the paper chat takes its references then).
    const sentWith: string[][] = [];
    const runPlanned = usePaperChat.getState().runPlanned;
    usePaperChat.setState({ runPlanned: async (job, text, opts) => (sentWith.push(activePaperChat().refs.map((r) => r.who)), runPlanned(job, text, opts)) });
    choosePlan(lastPlan().id, 1);
    expect(lastPlan().plan?.state).toBe('chosen');
    // "One more like Q1": Q1 added as a reference, then new questions; since k-0908 the chip leaves the box with the message.
    expect(sentWith).toEqual([['you']]);
    expect(activePaperChat().refs).toEqual([]);
    expect(runs.at(-1)).toEqual({ job: { kind: 'new', qtype: 'mc', count: 1 }, text: 'Q1 again', quiet: true });
  });

  it('k-0908: Go on "like Q1" for weaker students writes easier; the Q1 reference Go added leaves the box with the message, and since k-0901 one the teacher picked too', async () => {
    const { full, second, runs } = setup();
    const like: Plan = { kind: 'new', qtype: 'mc', count: 1, like: q(full.id, '1'), level: 'easier' };
    hook({ read: async () => ({ route: 'plan', plan: like, others: [], by: 'main' }) });
    sendPlanned('something for my weaker students, like Q1', {});
    await settle();
    expect((lastPlan().notes[0] as { text: string }).text).toBe(P.newMcLevelLike(1, P.levelEasier, P.q('1')));
    goPlan(lastPlan().id);
    expect(runs.at(-1)).toEqual({ job: { kind: 'new', qtype: 'mc', count: 1, level: 'easier' }, text: 'something for my weaker students, like Q1', quiet: true });
    // Gone at Go, with the message (the reply keeps what it was sent with: chatStore.test.ts).
    expect(activePaperChat().refs).toEqual([]);
    // The teacher's own reference to Q2 was there first: since k-0901 every chip goes with the message
    // (a past-paper reference such as HKDSE 2018 Q18 stayed in the box after Go).
    const { mineReference } = await import('../myQuestions');
    const ws = useWorksheetStore.getState().worksheet;
    const mine = mineReference(ws, second.id, 'Q2', 2)!;
    expect(usePaperChat.getState().addReference(mine.source, mine.keyPoint)).toBe(true);
    hook({ read: async () => ({ route: 'plan', plan: { kind: 'new', qtype: 'mc', count: 1, like: q(second.id, '2') }, others: [], by: 'main' }) });
    sendPlanned('one more like Q2, please', {});
    await settle();
    goPlan(lastPlan().id);
    await settle();
    expect(activePaperChat().refs).toEqual([]);
  });

  it('k-0908: Go on an easier one like a draft asks for one more like it at that level', async () => {
    const { runs } = setup();
    const d: Target = { kind: 'draft', draftId: 'd1', number: '3' };
    hook({ read: async () => ({ route: 'plan', plan: { kind: 'new', qtype: 'mc', count: 1, like: d, level: 'easier' }, others: [], by: 'main' }) });
    sendPlanned('an easier one like Q3 (draft)', {});
    await settle();
    goPlan(lastPlan().id);
    expect(runs.at(-1)).toEqual({ job: { kind: 'change', draftIds: ['d1'], how: 'another', parts: [], level: 'easier' }, text: 'an easier one like Q3 (draft)', quiet: true });
  });

  it('k-0908: an LQ "like Q1" run that fails: since k-0901 the box still empties at Go (Try again sends what the run was sent with: longChat.test.tsx k-0901)', async () => {
    const { full } = setup();
    usePaperChat.setState({
      runPlanned: async () => {
        // The reply failed: its AI turn carries the error.
        const chat = activePaperChat();
        const failed: AiTurn = { id: 'failed', role: 'ai', steps: [], notes: [], draftIds: [], error: aiErrorInfo('network', 'mentor') };
        usePaperChat.setState({ chats: usePaperChat.getState().chats.map((c) => (c.id === chat.id ? { ...c, turns: [...c.turns, failed] } : c)) });
      },
    });
    hook({ read: async () => ({ route: 'plan', plan: { kind: 'new', qtype: 'lq', count: 1, like: q(full.id, '1') }, others: [], by: 'main' }) });
    sendPlanned('one more like Q1', {});
    await settle();
    goPlan(lastPlan().id);
    await settle();
    expect(activePaperChat().refs).toEqual([]);
  });

  it('a read that fails: the card says so with the error and Try again; Try again reads the same words with the same chips', async () => {
    const { full } = setup();
    let fail = true;
    const seen = hook({
      read: async () => {
        if (fail) throw new AiError(aiErrorInfo('quota', 'mentor'));
        return { route: 'plan', plan: NEW_ONE, others: [], by: 'main' };
      },
    });
    sendPlanned('something', { questionIds: [full.id] });
    await settle();
    expect(lastPlan().plan?.state).toBe('dropped');
    expect(lastPlan().error?.kind).toBe('quota');
    fail = false;
    readAgain(lastPlan().id);
    expect(lastPlan().error).toBeUndefined();
    await settle();
    expect(lastPlan().plan).toMatchObject({ state: 'waiting', plan: NEW_ONE, attached: [q(full.id, '1')] });
    expect(seen.reads).toBe(2);
  });

  it('Stop while reading: the read is cut off and the card dropped; nothing more is spent', async () => {
    setup();
    let aborted = false;
    hook({
      read: (_ctx, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            aborted = true;
            reject(new DOMException('aborted', 'AbortError'));
          });
        }),
    });
    sendPlanned('hmm', {});
    await settle();
    stopReading();
    await settle();
    expect(aborted).toBe(true);
    expect(lastPlan().plan?.state).toBe('dropped');
    expect(lastPlan().error).toBeUndefined();
    expect(usePlanFlow.getState().reading).toBeUndefined();
  });

  it('a sure change of the question already open runs in its own thread, as before: no plan turn in the paper chat', async () => {
    const { full } = setup();
    const client = scriptedClient([]);
    setQuestionChatEnv({ resolve: async () => ({ ok: true, deps: { client, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null } }) });
    openQuestionChat(full.id, 'modify');
    hook({ rules: (ctx) => ({ sure: true, plan: { kind: 'change', target: ctx.attached[0], how: 'change', parts: [] }, others: [] }) });
    expect(sendPlanned('use a different good', { questionIds: [full.id] })).toBe(true);
    expect(activePaperChat().turns).toHaveLength(0);
    expect(useQuestionChat.getState().session?.turns[0]).toMatchObject({ who: 'teacher', text: 'use a different good' });
  });

  it('saved plan turns read back as written', async () => {
    setup();
    hook({ read: async () => ({ route: 'plan', plan: NEW_ONE, others: [], by: 'jev' }) });
    sendPlanned('pie chart', {});
    await settle();
    const chat = activePaperChat();
    expect(readChat(JSON.parse(JSON.stringify(chat)))?.turns).toEqual(chat.turns);
  });
});

describe('read first: on screen (k-0876 step 3)', () => {
  const panel = () => renderToStaticMarkup(<WritePanel />);

  it('no "＋ New · after Qn" chip; the credits row says nothing is spent until Send', () => {
    setup();
    hook();
    const html = panel();
    expect(html).not.toContain('data-chat-target');
    expect(html).toContain('data-plan-line="empty"');
    expect(html).toContain(P.lineEmpty);
  });

  it('a waiting plan card: the sentence, where it goes, Go and Not that; the Now line waits for you', async () => {
    setup();
    hook({ read: async () => ({ route: 'plan', plan: NEW_ONE, others: [{ kind: 'answer', targets: [] }], by: 'jev' }) });
    sendPlanned('pie chart', {});
    let html = panel();
    expect(html).toContain('data-plan-state="reading"');
    expect(html).toContain(W.nowReading);
    await settle();
    html = panel();
    expect(html).toContain('data-plan-state="waiting"');
    expect(html).toContain(P.newMc(1));
    expect(html).toContain('data-plan-details');
    expect(html).toContain('data-plan-go');
    expect(html).toContain('data-plan-not-that');
    expect(html).toContain(W.nowPlan(P.newMc(1)));
    expect(html).toContain(P.lineWaiting);
    goPlan(lastPlan().id);
    html = panel();
    expect(html).toContain('data-plan-state="went"');
    expect(html).toContain(P.wentWhat(P.newMc(1)));
  });

  it('a question back shows one button per reading, greyed where Go could not run it; a plan Go cannot run yet says so', async () => {
    const { full } = setup();
    hook({ read: async () => ({ route: 'ask', choices: [{ kind: 'explanation', targets: [q(full.id, '1')] }, { kind: 'answer', targets: [q(full.id, '1')] }], about: [q(full.id, '1')], by: 'jev' }) });
    sendPlanned('Q1', {});
    await settle();
    let html = panel();
    expect(html).toContain(P.askAbout(P.q('1')));
    expect(html.match(/data-plan-choice=/g)).toHaveLength(2);
    // Q1 has no explanation to regenerate (its ✦ AI tool isn't offered): greyed. Answering about it runs (step 4).
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-plan-choice="0"/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*data-plan-choice="1"/);
    // A change to an LQ draft (k-0906): its card waits for Go like an MC draft's, Go not greyed.
    hook({ read: async () => ({ route: 'plan', plan: { kind: 'change', target: { kind: 'longDraft', draftId: 'L1', number: '3' }, how: 'harder', parts: [] }, others: [], by: 'jev' }) });
    sendPlanned('make Q3 harder', {});
    await settle();
    html = panel();
    expect(html).toContain(P.harder(P.qDraft('3')));
    expect(html).not.toContain(P.notYet);
    expect(html).toMatch(/data-plan-go/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*data-plan-go/);
  });

  it('the plan line as the teacher types: the sure plan, or "I’ll read this first"', () => {
    const { full } = setup();
    hook({ rules: (ctx) => (ctx.text.includes('Q1') ? { sure: true, plan: { kind: 'change', target: q(full.id, '1'), how: 'harder', parts: [] }, others: [NEW_ONE] } : { sure: false, others: [] }) });
    const Probe = ({ text }: { text: string }) => <>{usePlanLine(text, {}, 'en', () => {})}</>;
    const sure = renderToStaticMarkup(<Probe text="make Q1 harder" />);
    expect(sure).toContain('data-plan-line="sure"');
    expect(sure).toContain(P.lineSure(P.harder(P.q('1'))));
    expect(sure).toContain('data-plan-not-right');
    const unsure = renderToStaticMarkup(<Probe text="a pie chart" />);
    expect(unsure).toContain('data-plan-line="read"');
    expect(unsure).toContain(P.lineRead);
    setPaperChatReader(undefined);
    expect(renderToStaticMarkup(<Probe text="make Q1 harder" />)).toBe('');
  });
});

describe('a waiting plan card is on screen (k-1001)', () => {
  const pane = 500;
  const inView = (card: { top: number; height: number }) => {
    const at = cardScrollTop(card, pane);
    return at <= card.top && card.top + card.height <= at + pane;
  };

  it('wherever it sits: first in a long chat with a proposal under it, in the middle, last', () => {
    // The Chinese follow-up of one-chat-verify step 10.5: the card at the top, the pane at the bottom (361).
    expect(cardScrollTop({ top: 63, height: 142 }, pane)).toBe(0);
    for (const top of [12, 63, 480, 1200]) expect(inView({ top, height: 142 }), String(top)).toBe(true);
    // Last in the chat: its end at the foot of the pane, the words before it above.
    expect(cardScrollTop({ top: 1200, height: 142 }, pane)).toBe(1200 + 142 + 12 - pane);
  });

  it('taller than the pane: from its top', () => {
    expect(cardScrollTop({ top: 300, height: 700 }, pane)).toBe(288);
  });
});

describe('the rest of the plans (k-0876 step 4)', () => {
  const panel = () => renderToStaticMarkup(<WritePanel />);

  it('⚙ New questions: Auto leaves MC or LQ to the read; a pin, or references all of one kind, lean it', async () => {
    setup();
    hook();
    expect(readContext('tariffs', {})!.kind).toBeUndefined();
    usePaperChat.getState().setSettings({ kind: 'lq' });
    expect(readContext('tariffs', {})!.kind).toBe('lq');
    usePaperChat.getState().setSettings({ kind: undefined });
    const { EXAMPLE } = await import('@/questionStudio/fixtures');
    usePaperChat.getState().addReference(EXAMPLE);
    expect(readContext('tariffs', {})!.kind).toBe('mc');
  });

  it('an empty box with only whole DRQs attached is read as one to plan (k-1092)', async () => {
    setup();
    hook();
    const { drqQuestion } = await import('@/drqDraft');
    const { ferryDraft } = await import('@/test/drqFixture');
    const { EXAMPLE } = await import('@/questionStudio/fixtures');
    const question = drqQuestion(ferryDraft(), { answerSpace: false });
    const ref = (id: string, q: typeof question) => ({ id, label: id, question: q, marks: 28, from: 'bank' as const });
    const store = () => usePaperChat.getState();
    expect(readContext('', {})).not.toHaveProperty('refsDrq');
    store().addLongReference(ref('whole', question));
    expect(readContext('', {})).toMatchObject({ refs: 1, kind: 'lq', refsDrq: true });
    // One part taken with its Source is an ordinary long question, and a mix is not only DRQs.
    store().addLongReference(ref('part', { ...question, parts: question.parts.slice(0, 1) }));
    expect(readContext('', {})).not.toHaveProperty('refsDrq');
    store().removeReference('part');
    expect(readContext('', {})).toMatchObject({ refsDrq: true });
    store().addReference(EXAMPLE);
    expect(readContext('', {})).not.toHaveProperty('refsDrq');
  });

  it('a New plan\'s MC or LQ is flipped on its card before Go; its words follow; Paper 1 has no switch', async () => {
    setup();
    hook({ read: async () => ({ route: 'plan', plan: { kind: 'new', qtype: 'mc', count: 2 }, others: [], by: 'jev' }) });
    sendPlanned('two on tariffs', {});
    await settle();
    let html = panel();
    expect(html).toContain('data-plan-kind-switch');
    expect(html).toMatch(/aria-pressed="true"[^>]*data-plan-kind-option="mc"/);
    setPlanKind(lastPlan().id, 'lq');
    expect(lastPlan().plan?.plan).toEqual({ kind: 'new', qtype: 'lq', count: 2 });
    expect(lastPlan().notes).toEqual([{ kind: 'reply', text: P.newLq(2), draftNo: 0 }]);
    html = panel();
    expect(html).toContain(P.newLq(2));
    // Two LQs are written one after another.
    expect(html).toContain(P.lqOneByOne);
    goPlan(lastPlan().id);
    // Not after Go.
    setPlanKind(lastPlan().id, 'mc');
    expect(lastPlan().plan?.plan).toMatchObject({ qtype: 'lq' });
  });

  it('DRQ is the switch\'s third choice (k-1029): one is planned at a time, and back to LQ drops it', async () => {
    const { runs } = setup();
    hook({ read: async () => ({ route: 'plan', plan: { kind: 'new', qtype: 'lq', count: 1, marks: 8 }, others: [], by: 'jev' }) });
    sendPlanned('one on tariffs', {});
    await settle();
    expect(panel()).toMatch(/aria-pressed="false"[^>]*data-plan-kind-option="drq"/);
    setPlanKind(lastPlan().id, 'drq');
    // An LQ's 8 marks are not a DRQ's total.
    expect(lastPlan().plan?.plan).toEqual({ kind: 'new', qtype: 'lq', count: 1, drq: true });
    const html = panel();
    expect(html).toMatch(/aria-pressed="true"[^>]*data-plan-kind-option="drq"/);
    expect(html).toContain(P.newDrq);
    expect(html).toContain(P.drqSteps);
    setPlanKind(lastPlan().id, 'lq');
    expect(lastPlan().plan?.plan).toEqual({ kind: 'new', qtype: 'lq', count: 1 });
    setPlanKind(lastPlan().id, 'drq');
    goPlan(lastPlan().id);
    expect(runs).toHaveLength(1);
    expect(runs[0].job).toMatchObject({ kind: 'drq' });
  });

  it('an answer whose read says it is a change (k-0964): the change waits on its card for Go, never "No answer came back", never run unasked', async () => {
    const { full, runs } = setup();
    const target = q(full.id, '1');
    // The 18 Dec export's words, planned as an answer about the question attached.
    hook({ rules: () => ({ sure: true, plan: { kind: 'answer', targets: [target] }, others: [] }) });
    expect(sendPlanned('Help me to modify the option D text too with a better discrtor explain of producer good.', {})).toBe(true);
    await settle();
    const job = runs.at(-1)!.job as { kind: string; instead?: (read: TurnRead) => { plan: SavedPlan; said: string } | undefined };
    expect(job.kind).toBe('answer');
    const card = job.instead!({ intent: 'edit', drafts: [1], how: 'change', parts: ['options'], reply: '' })!;
    const change: Plan = { kind: 'change', target, how: 'change', parts: ['options'] };
    expect(card.plan).toEqual({ text: 'Help me to modify the option D text too with a better discrtor explain of producer good.', attached: [target], plan: change, others: [{ kind: 'answer', targets: [target] }], by: 'main', state: 'waiting' });
    expect(card.said).toBe(planWords(change, P));
    // An answer is an answer.
    expect(job.instead!({ intent: 'ask', drafts: [1], how: 'change', parts: [], reply: 'Because…' })).toBeUndefined();
  });

  it('what the read cost, from Mentor\'s receipts, is kept on its card and shown under it', async () => {
    setup();
    const reader: Reader = {
      rules: () => ({ sure: false, others: [] }),
      read: async (_ctx, deps) => {
        await deps.client.decide!({} as never);
        return { route: 'plan', plan: NEW_ONE, others: [], by: 'jev' };
      },
      readJob: () => null,
    };
    const client = { decide: async () => ({ answers: {}, model: 'jev', fallback: false, ms: 1, charged: 0.052 }) } as never;
    setPaperChatReader({ reader, items, resolve: async () => ({ ok: true, deps: { client, preset: PRESETS.mentor, jev: true } }) });
    sendPlanned('a pie chart', {});
    await settle();
    expect(lastPlan().plan?.readCredits).toBe(0.052);
    expect(panel()).toContain(P.readCost('0.1'));
  });

  it('a sure plan Go cannot run here waits on its card with the other readings; nothing is read', async () => {
    const { full } = setup();
    // Q1 has no explanation to regenerate here (its ✦ AI tool isn't offered). Before k-0906 this was an LQ draft's change, which runs now.
    const notHere: Plan = { kind: 'explanation', targets: [q(full.id, '1')] };
    const seen = hook({ rules: () => ({ sure: true, plan: notHere, others: [{ kind: 'answer', targets: [q(full.id, '1')] }] }) });
    expect(sendPlanned('new explanation for Q1', {})).toBe(true);
    await settle();
    expect(seen.reads).toBe(0);
    expect(lastPlan().plan).toMatchObject({ state: 'waiting', by: 'rules', plan: notHere });
    expect(panel()).toContain(P.notYet);
    // The line under the box said so before Send, not "I'll read this first".
    const Probe = ({ text }: { text: string }) => <>{usePlanLine(text, {}, 'en', () => {})}</>;
    const line = renderToStaticMarkup(<Probe text="new explanation for Q1" />);
    expect(line).toContain('data-plan-line="notyet"');
    expect(line).toContain(P.notYet);
    expect(line).not.toContain(P.lineRead);
  });
});

describe('the target chips and the one-line confirm (k-0964 B, D, the 18 Dec export)', () => {
  const Probe = ({ text, attached = {} }: { text: string; attached?: { questionIds?: string[] } }) => <>{usePlanLine(text, attached, 'en', () => {})}</>;
  /** As the markup has it ("Q1&#x27;s"). */
  const html = (words: string) => words.replace(/'/g, '&#x27;');
  afterEach(() => clearPick());

  it('one MC in view: the chips under the box light what the rules read; an LQ or several questions keep the plain line', () => {
    const { full, second } = setup();
    hook({ rules: (ctx) => ({ sure: true, plan: { kind: 'change', target: ctx.attached[0] ?? q(full.id, '1'), how: 'change', parts: ['options'], options: [0, 3] }, others: [] }) });
    const line = renderToStaticMarkup(<Probe text="change option A and option D" attached={{ questionIds: [full.id] }} />);
    expect(line).toContain('data-plan-chips="read"');
    expect(line).toMatch(/aria-pressed="true"[^>]*data-plan-chip="options"/);
    expect(line).toMatch(/aria-pressed="true"[^>]*data-plan-chip-option="A"/);
    expect(line).toMatch(/aria-pressed="false"[^>]*data-plan-chip-option="B"/);
    expect(line).toMatch(/aria-pressed="true"[^>]*data-plan-chip-option="D"/);
    // The sentence names the letters.
    expect(line).toContain(html(P.lineSure(P.changeParts(P.q('1'), P.partOptionsSome('A, D')))));
    expect(line).toContain('data-print-hide');
    // Two questions: no one question to show parts of.
    hook({ rules: () => ({ sure: true, plan: { kind: 'rewrite', targets: [q(full.id, '1'), q(second.id, '2')], how: 'harder', parts: [] }, others: [] }) });
    expect(renderToStaticMarkup(<Probe text="make Q1 and Q2 harder" />)).not.toContain('data-plan-chips');
  });

  it('a tap decides: Send runs what is lit with no read, and Modify gets only those parts', async () => {
    const { full } = setup();
    const client = scriptedClient([]);
    setQuestionChatEnv({ resolve: async () => ({ ok: true, deps: { client, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null } }) });
    // The rules can't tell ("more on tariffs" with Q1 in view): nothing lit, the line would read first.
    const seen = hook({ rules: (ctx) => ({ sure: false, others: [{ kind: 'change', target: ctx.attached[0], how: 'change', parts: [] }, NEW_ONE] }) });
    const attached = { questionIds: [full.id] };
    const before = renderToStaticMarkup(<Probe text="more on tariffs" attached={attached} />);
    expect(before).toContain('data-plan-line="read"');
    expect(before).not.toMatch(/aria-pressed="true"/);
    // Tap Explanation: the line says the change, sure.
    setPick(q(full.id, '1'), tap(undefined, 'explanation'));
    const after = renderToStaticMarkup(<Probe text="more on tariffs" attached={attached} />);
    expect(after).toContain('data-plan-chips="tapped"');
    expect(after).toContain(html(P.lineSure(P.changeParts(P.q('1'), P.partExplanation))));
    expect(sendPlanned('more on tariffs', attached)).toBe(true);
    await settle();
    expect(seen.reads).toBe(0);
    expect(lastPlan().plan).toMatchObject({ state: 'went', by: 'rules', plan: { kind: 'change', parts: ['explanation'] } });
    const asked = useQuestionChat.getState().session?.turns.find((t) => t.who === 'ai');
    expect(asked && 'ask' in asked ? asked.ask.scope : undefined).toEqual({ parts: ['explanation'] });
    // The tap is used once.
    expect(usePick.getState().pick).toBeUndefined();
  });

  it('a tap is for its question only, and goes when the box empties', () => {
    const { full, second } = setup();
    hook({ rules: () => ({ sure: false, others: [] }) });
    setPick(q(second.id, '2'), tap(undefined, 'stem'));
    expect(renderToStaticMarkup(<Probe text="hmm" attached={{ questionIds: [full.id] }} />)).toContain('data-plan-chips="read"');
    expect(renderToStaticMarkup(<Probe text="hmm" attached={{ questionIds: [second.id] }} />)).toContain('data-plan-chips="tapped"');
  });

  it('"the explanation of option dot": a card to check the part first, read by nobody, the other parts one tap away', async () => {
    const { full } = setup();
    const optionD: Plan = { kind: 'change', target: q(full.id, '1'), how: 'change', parts: ['options'], options: [3] };
    const explanation: Plan = { kind: 'change', target: q(full.id, '1'), how: 'change', parts: ['explanation'] };
    const seen = hook({ rules: () => ({ sure: false, confirm: true, plan: optionD, others: [explanation] }) });
    const line = renderToStaticMarkup(<Probe text="rethink the explanation of the distracted option dot" attached={{ questionIds: [full.id] }} />);
    expect(line).toContain('data-plan-line="confirm"');
    expect(line).toContain(html(P.lineConfirm(P.changeParts(P.q('1'), P.partOptionsSome('D')))));
    expect(line).not.toContain(P.lineRead);
    expect(sendPlanned('rethink the explanation of the distracted option dot', { questionIds: [full.id] })).toBe(true);
    await settle();
    expect(seen.reads).toBe(0);
    expect(lastPlan().plan).toMatchObject({ state: 'waiting', by: 'rules', plan: optionD, others: [explanation] });
    // Not that ▾ → the explanation: that one runs.
    choosePlan(lastPlan().id, 0);
    expect(lastPlan().plan).toMatchObject({ state: 'chosen', chosenAt: 0 });
  });

  it('the Now line names the one question messages change, unless they say "new"', () => {
    const { full } = setup();
    hook({ rules: (ctx) => ({ sure: true, plan: { kind: 'change', target: ctx.attached[0] ?? q(full.id, '1'), how: 'harder', parts: [] }, others: [] }) });
    expect(sendPlanned('make Q1 harder', { questionIds: [full.id] })).toBe(true);
    useQuestionChat.getState().close();
    expect(renderToStaticMarkup(<WritePanel />)).toContain(W.nowOn(P.q('1')));
  });
});

describe('MC or long question can’t be told (k-1137)', () => {
  it('Send asks with nothing read or spent; the button pressed runs that type', async () => {
    const { runs } = setup();
    const { reader } = await import('../plan/read');
    setPaperChatReader({ reader, items, resolve: async () => ({ ok: true, deps: { client: { complete: () => Promise.reject(new Error('no call')) } as never, preset: PRESETS.mentor, jev: true } }) });
    const Probe = ({ text }: { text: string }) => <>{usePlanLine(text, {}, 'en', () => {})}</>;
    expect(renderToStaticMarkup(<Probe text="write something with MC" />)).toContain(P.lineAskKind);
    expect(sendPlanned('write something with MC', {})).toBe(true);
    await settle();
    await settle();
    expect(runs).toEqual([]);
    const card = lastPlan();
    expect(card.plan).toMatchObject({ state: 'waiting', others: [{ kind: 'new', qtype: 'mc' }, { kind: 'new', qtype: 'lq' }] });
    choosePlan(card.id, 1);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ job: { kind: 'new', qtype: 'lq', count: 1 }, text: 'write something with MC' });
  });

  it('a new long question on P = MC runs as an LQ at once', async () => {
    const { runs } = setup();
    const { reader } = await import('../plan/read');
    setPaperChatReader({ reader, items, resolve: async () => ({ ok: true, deps: { client: {} as never, preset: PRESETS.mentor, jev: true } }) });
    sendPlanned('Make a new long question, testing P = MC when both price and MC change', {});
    await settle();
    expect(runs[0]).toMatchObject({ job: { kind: 'new', qtype: 'lq' } });
  });
});
