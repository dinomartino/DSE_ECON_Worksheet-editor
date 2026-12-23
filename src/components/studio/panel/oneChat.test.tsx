import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PRESETS } from '@/ai/providers';
import { createMcqQuestion, createParagraphBlock, createWorksheet } from '@/model/factories';
import type { BiText, McqQuestion, Worksheet } from '@/model/types';
import type { AiTurn } from '../chat/chatTypes';
import { scriptedClient } from '@/translate/testKit';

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

const { useWorksheetStore } = await import('@/store/worksheetStore');
const { openQuestionChat, setQuestionChatEnv, useQuestionChat } = await import('@/components/questionChat/chatStore');
const { activePaperChat, startNewChat, usePaperChat } = await import('./paperChat');
const { WritePanel } = await import('./WritePanel');
const { useWritePanel } = await import('./writePanelState');
const { readChat } = await import('../chat/chatStorage');
const { summaryOf } = await import('../chat/chatTypes');
const { WRITE_PANEL_MESSAGES: W } = await import('./panel.messages');
const { nowOf } = await import('./nowLine');
const { resolveMessages } = await import('@/i18n/catalogue');
const { openRewrite, setRewriteEnv, useRewrite } = await import('@/components/rewrite/rewriteStore');
const { draftFollowUps } = await import('./WritePanel');
const { STUDIO_CHAT_MESSAGES } = await import('../chat/chat.messages');
const { PLAN_MESSAGES } = await import('../plan/plan.messages');
const { studioDraft } = await import('@/questionStudio/fixtures');

/**
 * One ✦ Write chat (k-0827 step 3, u-3s85): Draft / Modify this question are no longer a pane of
 * their own in the tab. The tab is always the paper's chat; a question is the composer's target,
 * and its turns sit in the same timeline after the paper chat's turns as they were when it
 * opened, a closed one where it was. The saved paper chat is unchanged by them (in memory only,
 * as the pane's were): an old build reads what this one saves exactly as before.
 */

const bi = (en: string): BiText => ({ en: en ? [{ text: en }] : [], zh: [] });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const MC_DRAFT = JSON.stringify({
  stem: { en: 'Which of the following will raise the demand for rice?', zh: '' },
  statements: [],
  options: [{ en: 'A rise in income.', zh: '' }, { en: 'A fall in the price of rice.', zh: '' }, { en: 'A rise in the cost of rice.', zh: '' }, { en: 'A subsidy to farmers.', zh: '' }],
  answer: 0,
  explanation: { en: 'Rice is a normal good.', zh: '' },
  parts: [],
  summary: { en: 'Wrote a demand question.', zh: '擬寫了需求題。' },
});

function setup(replies: string[]) {
  const base = createMcqQuestion();
  const full: McqQuestion = { ...base, blocks: [createParagraphBlock(bi('Which is a free good?'))], options: base.options.map((o, i) => ({ ...o, text: bi(['Air', 'Water', 'Rice', 'Land'][i]) })) };
  const empty = createMcqQuestion();
  const ws: Worksheet = { ...createWorksheet(), questions: [full, empty] };
  useWorksheetStore.getState().replaceWorksheet(ws);
  useWorksheetStore.setState({ readOnly: false, selectedQuestionId: undefined, mode: { ...useWorksheetStore.getState().mode, language: 'en' } });
  const client = scriptedClient(replies);
  setQuestionChatEnv({ resolve: async () => ({ ok: true, deps: { client, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null } }) });
  usePaperChat.getState().deletePaperChats(ws.id);
  usePaperChat.getState().openPaper(ws.id);
  useQuestionChat.setState({ session: null, past: [], text: '', quick: null });
  return { ws, full, empty, client };
}

/** The paper chat with one request already in it ("Two on elasticity"). */
function withRequest(text: string) {
  const chat = activePaperChat();
  usePaperChat.setState((s) => ({ chats: s.chats.map((c) => (c.id === chat.id ? { ...c, turns: [...c.turns, { id: `u${c.turns.length}`, role: 'user' as const, text, refs: [] }] } : c)) }));
}

const panel = () => renderToStaticMarkup(<WritePanel />);


afterEach(() => {
  setRewriteEnv(null);
  useRewrite.getState().close();
  useRewrite.setState({ past: [], focus: '', mode: 'focus' });
  setQuestionChatEnv(null);
  useQuestionChat.getState().close();
  useQuestionChat.setState({ past: [] });
});

describe('one ✦ Write chat (k-0827 step 3)', () => {
  it('Draft this question opens the same chat: the paper\'s where bar and timeline, the question as the first chip, no separate pane', () => {
    const { empty } = setup([]);
    withRequest('Two on elasticity');
    openQuestionChat(empty.id, 'draft');
    const html = panel();
    expect(html).toContain('data-write-panel');
    expect(html).toContain('data-write-where');
    expect(html).toContain('drafting Question 2');
    // The paper chat's own request is still on screen, the question's part after it.
    expect(html.indexOf('Two on elasticity')).toBeGreaterThan(-1);
    expect(html.indexOf(`data-question-segment="${empty.id}"`)).toBeGreaterThan(html.indexOf('Two on elasticity'));
    expect(html).toContain(`data-question-draft="${empty.id}"`);
    // One composer: the question's, in place of the paper chat's, and only one.
    expect(html).toContain(`data-question-target="${empty.id}"`);
    expect(html.match(/data-chat-composer/g)).toHaveLength(1);
    expect(html).not.toContain('data-paper-composer');
    // ✕: back to new questions in the same chat.
    useQuestionChat.getState().close();
    const after = panel();
    expect(after).toContain('data-paper-composer');
    expect(after).not.toContain('data-question-target');
  });

  it('one timeline: a question chat sits after the paper chat\'s turns as they were when it opened, and stays there once closed', async () => {
    const { empty, full } = setup([MC_DRAFT]);
    withRequest('First request');
    openQuestionChat(empty.id, 'draft');
    expect(useQuestionChat.getState().session!.anchor).toEqual({ chatId: activePaperChat().id, after: 1 });
    useQuestionChat.getState().setText('demand for rice');
    useQuestionChat.getState().send();
    await settle();
    await settle();
    useQuestionChat.getState().close();
    withRequest('Second request');
    openQuestionChat(full.id, 'modify');
    const html = panel();
    const at = (needle: string) => html.indexOf(needle);
    expect(at('First request')).toBeLessThan(at(`data-question-segment="${empty.id}"`));
    expect(at(`data-question-segment="${empty.id}"`)).toBeLessThan(at('Second request'));
    expect(at('Second request')).toBeLessThan(at(`data-question-segment="${full.id}"`));
    // The closed one is history: no Accept left in it; the open one is the target.
    expect(html).toContain('demand for rice');
    expect(html).not.toContain('data-chat-accept');
    expect(html).toContain(`data-question-chat="${full.id}"`);
    expect(html).not.toContain(`data-question-chat="${empty.id}"`);
  });

  it('an empty paper chat with a question open shows the question, not the new-question opener', () => {
    const { full } = setup([]);
    expect(panel()).toContain('data-write-opener');
    openQuestionChat(full.id, 'modify');
    const html = panel();
    expect(html).not.toContain('data-write-opener');
    expect(html).toContain('data-chat-intro');
    expect(html).toContain('data-quick="reword"');
  });

  it('a closed question chat is kept in the saved chat where it opened (k-0876): the turns before it unchanged, words for an older build, reopened after a reload', async () => {
    const { empty } = setup([MC_DRAFT]);
    withRequest('Two on elasticity');
    const before = activePaperChat().turns;
    openQuestionChat(empty.id, 'draft');
    useQuestionChat.getState().setText('demand for rice');
    useQuestionChat.getState().send();
    await settle();
    await settle();
    useQuestionChat.getState().accept(useQuestionChat.getState().session!.turns.at(-1)!.id);
    useQuestionChat.getState().close();
    const chat = activePaperChat();
    expect(chat.turns.slice(0, 1)).toEqual(before);
    expect(chat.turns).toHaveLength(2);
    const kept = chat.turns[1] as AiTurn;
    expect(kept).toMatchObject({ role: 'ai', steps: [], draftIds: [], thread: { kind: 'question', questionId: empty.id, opened: 'draft' } });
    // What a build before k-0876 shows for it: its one note, in words.
    expect(kept.notes).toEqual([{ kind: 'reply', text: 'Question 2: changed', draftNo: 0 }]);
    // The saved list holds it, and reading it back gives the same thread (nothing of the session's Undo).
    const saved = readChat(JSON.parse(JSON.stringify(chat)))!;
    expect(saved.turns[1]).toEqual(kept);
    expect(JSON.stringify(saved)).not.toContain('"undo"');
    // In memory nothing is left to reopen it from: the panel draws it from the chat.
    useQuestionChat.setState({ past: [] });
    const html = panel();
    expect(html).toContain(`data-question-segment="${empty.id}"`);
    expect(html).toContain('demand for rice');
    expect(html).not.toContain('data-chat-accept');
    expect(html).not.toContain('Question 2: changed');
    expect(summaryOf(chat)).toMatchObject({ title: 'Two on elasticity', changed: 1 });
  });

  it('a chat with only a question chat in it gets a title, New chat, and History; New chat files it and starts blank (k-0876)', async () => {
    const { empty } = setup([MC_DRAFT]);
    let html = panel();
    // A blank chat: New chat is offered but greyed; History says there is nothing else yet.
    expect(html).toMatch(/disabled=""[^>]*data-write-new-chat/);
    expect(html).toContain('data-write-past-chats');
    expect(html).toContain('data-write-close');
    expect(html).toContain(`data-chat-now="idle"`);
    expect(html).toContain(W.nowIdle.en);
    openQuestionChat(empty.id, 'draft');
    useQuestionChat.getState().setText('make it about water');
    useQuestionChat.getState().send();
    await settle();
    await settle();
    html = panel();
    expect(html).toContain('data-chat-now="wait"');
    expect(html).toContain(W.nowProposal.en('Question 2'));
    expect(html).not.toMatch(/disabled=""[^>]*data-write-new-chat/);
    const first = activePaperChat().id;
    // New chat: the open question goes into this chat first, then a blank chat for the paper.
    startNewChat();
    expect(useQuestionChat.getState().session).toBeNull();
    const old = usePaperChat.getState().chats.find((c) => c.id === first)!;
    expect(old.turns).toHaveLength(1);
    expect(summaryOf(old).title).toBe('make it about water');
    expect(activePaperChat().id).not.toBe(first);
    expect(activePaperChat().turns).toHaveLength(0);
    expect(panel()).toContain(W.nowIdle.en);
  });

  it('the Now line says in words what runs or waits, a read first, rewrite, then a question, new questions, a waiting plan, drafts; Stop names what it stops', () => {
    const m = resolveMessages(W, 'en');
    const base = { drafts: 0, used: false };
    expect(nowOf(base, m)).toEqual({ tone: 'idle', text: m.nowIdle });
    expect(nowOf({ ...base, used: true }, m)).toEqual({ tone: 'done', text: m.nowDone });
    expect(nowOf({ ...base, drafts: 2 }, m)).toEqual({ tone: 'wait', text: m.nowDrafts(2) });
    expect(nowOf({ ...base, used: true, drqPutIn: '2' }, m)).toEqual({ tone: 'wait', text: m.nowDrqPutIn('2') });
    expect(nowOf({ ...base, drafts: 2, writing: { long: true } }, m)).toEqual({ tone: 'run', text: m.nowWritingLong, stop: 'paper' });
    const q = { where: 'Question 3', mode: 'modify' as const, working: true, waiting: false };
    expect(nowOf({ ...base, writing: { long: false }, question: q }, m)).toEqual({ tone: 'run', text: m.whereModifying('Question 3'), stop: 'question' });
    expect(nowOf({ ...base, question: { ...q, working: false, waiting: true } }, m)).toEqual({ tone: 'wait', text: m.nowProposal('Question 3') });
    expect(nowOf({ ...base, question: q, rewrite: { phase: 'running', count: 3, waiting: 0 } }, m)).toEqual({ tone: 'run', text: m.whereRewriting(3), stop: 'rewrite' });
    expect(nowOf({ ...base, rewrite: { phase: 'review', count: 3, waiting: 1 } }, m)).toEqual({ tone: 'wait', text: m.nowRewriteReview(1) });
    expect(nowOf({ ...base, rewrite: { phase: 'review', count: 3, waiting: 0 } }, m)).toEqual({ tone: 'done', text: m.nowDone });
    expect(resolveMessages(W, 'zh-HK').nowIdle).not.toBe(m.nowIdle);
    // k-0876 step 3: a message being read comes first; a plan waiting for Go after anything running.
    expect(nowOf({ ...base, question: q, plan: { reading: true } }, m)).toEqual({ tone: 'run', text: m.nowReading, stop: 'read' });
    expect(nowOf({ ...base, drafts: 2, plan: { reading: false, sentence: 'Write 1 new MC' } }, m)).toEqual({ tone: 'wait', text: m.nowPlan('Write 1 new MC') });
    expect(nowOf({ ...base, plan: { reading: false } }, m)).toEqual({ tone: 'wait', text: m.nowAsk });
    expect(nowOf({ ...base, question: q, plan: { reading: false, sentence: 'x' } }, m)).toEqual({ tone: 'run', text: m.whereModifying('Question 3'), stop: 'question' });
  });

  it('✕ Close asks the sidebar to put the chat away and leaves the chat as it is', () => {
    setup([]);
    withRequest('Two on elasticity');
    const chat = activePaperChat();
    const before = useWritePanel.getState().closeRequest;
    useWritePanel.getState().requestClose();
    expect(useWritePanel.getState().closeRequest).toBe(before + 1);
    expect(activePaperChat()).toBe(chat);
  });

  it('Rewrite selected questions opens the same chat: the questions as chips, one card each after the paper chat\'s turns, Accept all; ✕ back to ＋ New', async () => {
    const { full, empty } = setup([]);
    // Two questions with words to rewrite.
    useWorksheetStore.getState().commit((ws) => ({ ...ws, questions: ws.questions.map((q) => (q.id === empty.id && q.type === 'mcq' ? { ...q, blocks: [createParagraphBlock(bi('Which is a public good?'))] } : q)) }));
    const reply = (en: string) => JSON.stringify({ fields: [{ id: 'stem1', en, zh: '' }], answer: 'A', keyFits: 'yes', keyWhy: { en: '', zh: '' }, summary: { en: 'Reworded.', zh: '' } });
    const client = scriptedClient([reply('Which of these is a free good?'), reply('Which of these is a public good?')]);
    setRewriteEnv({ resolve: async () => ({ ok: true, deps: { client, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null } }) });
    withRequest('Two on elasticity');
    openRewrite([full.id, empty.id]);
    let html = panel();
    expect(html).toContain('rewriting 2 questions');
    expect(html).toContain(`data-rewrite-target="${full.id},${empty.id}"`);
    expect(html.match(/data-chat-composer/g)).toHaveLength(1);
    expect(html).not.toContain('data-paper-composer');
    expect(html.indexOf('data-rewrite-thread')).toBeGreaterThan(html.indexOf('Two on elasticity'));
    useRewrite.getState().reword();
    await settle();
    html = panel();
    expect(html.match(/data-rewrite-entry=/g)).toHaveLength(2);
    expect(html).toContain('data-rewrite-accept-all');
    const history = useWorksheetStore.getState().past.length;
    useRewrite.getState().acceptAll();
    expect(useWorksheetStore.getState().past.length).toBe(history + 1);
    useRewrite.getState().close();
    html = panel();
    expect(html).toContain('data-paper-composer');
    // The run stays in the timeline, its buttons gone.
    expect(html).toContain('data-rewrite-thread');
    expect(html).not.toContain('data-rewrite-accept');
  });
});

describe('one composer for every door (k-0876 step 2)', () => {
  /** The parts of the one frame, once each: what a composer must show whatever is attached. */
  const frame = (html: string) => ({
    composers: html.split('data-chat-composer').length - 1,
    box: html.split('data-chat-input').length - 1,
    send: html.split('data-chat-send').length - 1,
    credits: html.split('data-chat-ai-status').length - 1,
  });
  const one = { composers: 1, box: 1, send: 1, credits: 1 };
  const chipOf = (html: string) => html.match(/<span[^>]*data-chat-target[^>]*>([\s\S]*?)<\/span>/)?.[1] ?? '';

  it('nothing attached, one question, or several: the same frame, and a door only attaches what it opened on', () => {
    const { ws, full, empty } = setup([]);
    expect(frame(panel())).toEqual(one);

    // Modify this question: the chip says the question is attached, not what will be done to it.
    openQuestionChat(full.id, 'modify');
    let html = panel();
    expect(frame(html)).toEqual(one);
    expect(chipOf(html)).toContain(W.attached.en('Question 1'));
    expect(html).toContain('data-target-mode="modify"');
    // What it offers sits above the box with the composer's other suggestions.
    expect(html).toMatch(/data-quick-actions[\s\S]*data-quick="reword"[\s\S]*data-chat-input/);

    // Draft this question: the same chip, ⚙ and ＋ Reference for its settings, no suggestions.
    useQuestionChat.getState().close();
    openQuestionChat(empty.id, 'draft');
    html = panel();
    expect(frame(html)).toEqual(one);
    expect(chipOf(html)).toContain(W.attached.en('Question 2'));
    expect(html).toContain('data-draft-add-ref');
    expect(html).toContain('data-chat-settings');
    expect(html).not.toContain('data-quick-actions');

    // Rewrite selected questions: each one a chip after "Attached:", one ✕ for all of them.
    useQuestionChat.getState().close();
    const second: McqQuestion = { ...full, id: `${full.id}-2` };
    useWorksheetStore.getState().replaceWorksheet({ ...ws, questions: [full, second, empty] });
    openRewrite([full.id, second.id]);
    html = panel();
    expect(frame(html)).toEqual(one);
    expect(html).toContain(W.attachedMany.en);
    expect(html).toContain(`data-rewrite-chip="${full.id}"`);
    expect(html).toContain(`data-rewrite-chip="${second.id}"`);
    expect(html.split('data-rewrite-close').length - 1).toBe(1);
    useRewrite.getState().close();
  });

  it('中文: the attached chip in the interface language', () => {
    const zh = resolveMessages(W, 'zh-HK');
    expect(zh.attached('第 3 題')).toBe('已附上第 3 題');
    expect(zh.attachedMany).toBe('已附上：');
    expect(zh.detach('第 3 題')).toContain('移除第 3 題');
  });
});

describe('drafts by the number they print as (k-0905)', () => {
  const C = resolveMessages(STUDIO_CHAT_MESSAGES, 'en');
  const P = resolveMessages(PLAN_MESSAGES, 'en');
  const Wen = resolveMessages(W, 'en');
  const request = { keyPoint: 'C.ped', points: [], examples: [], strict: false, count: 1, level: 'same', shape: 'any', sides: ['en'], note: '' } as const;

  /** The paper chat with one open draft (its own "Draft 1"), written by its first reply. */
  function withDraft() {
    const chat = activePaperChat();
    const draft = { id: 'dr1', no: 1, entry: { draft: studioDraft('s-dr1'), request }, older: [], state: 'open' as const, turnId: 'a1' };
    const turns = [
      { id: 'u1', role: 'user' as const, text: 'One on elasticity', refs: [] },
      { id: 'a1', role: 'ai' as const, steps: [], notes: [], draftIds: [draft.id] },
    ];
    usePaperChat.setState((s) => ({ chats: s.chats.map((c) => (c.id === chat.id ? { ...c, turns, drafts: [draft] } : c)) }));
    useWritePanel.setState({ open: true });
    return draft;
  }

  afterEach(() => useWritePanel.setState({ open: false }));

  it('the suggestions and the jump button name the draft by the page ("Q3"), not "Draft 1"', () => {
    setup([]);
    withDraft();
    // Two questions on the paper, the draft drawn after them: it would print as 3.
    const html = panel();
    expect(html).toContain(P.harder(P.q('3')));
    expect(html).toContain(Wen.anotherLikeQ(P.q('3')));
    expect(html).toContain(`→ ${P.q('3')}`);
    expect(html).not.toContain(C.sugHarder(1));
    expect(html).not.toContain(`→ ${C.jump(1)}`);
  });

  it('a follow-up runs on that draft as it says, its words the teacher’s bubble; nothing reads them back', async () => {
    setup([]);
    const draft = withDraft();
    const runs: Array<{ job: unknown; text: string; quiet?: boolean }> = [];
    const saved = usePaperChat.getState().runPlanned;
    usePaperChat.setState({ runPlanned: async (job, text, opts) => void runs.push({ job, text, quiet: opts?.quiet }) });
    let cleared = 0;
    try {
      const [harder, another] = draftFollowUps(draft, '3', { chat: C, plan: P, panel: Wen }, () => (cleared += 1));
      if (typeof harder === 'string' || typeof another === 'string') throw new Error('a page number makes follow-ups that run themselves');
      harder.onPick();
      another.onPick();
      expect(runs).toEqual([
        { job: { kind: 'change', draftIds: [draft.id], how: 'harder', parts: [] }, text: P.harder(P.q('3')), quiet: undefined },
        { job: { kind: 'change', draftIds: [draft.id], how: 'another', parts: [] }, text: Wen.anotherLikeQ(P.q('3')), quiet: undefined },
      ]);
      expect(cleared).toBe(2);
    } finally {
      usePaperChat.setState({ runPlanned: saved });
    }
  });

  it('no number on the page: the chat’s own "draft 1" words, sent as before; 中文 too', () => {
    const draft = { id: 'x', no: 1 };
    expect(draftFollowUps(draft, undefined, { chat: C, plan: P, panel: Wen }, () => {})).toEqual([C.sugHarder(1), C.userAnother(1)]);
    const zh = { chat: resolveMessages(STUDIO_CHAT_MESSAGES, 'zh-HK'), plan: resolveMessages(PLAN_MESSAGES, 'zh-HK'), panel: resolveMessages(W, 'zh-HK') };
    expect(draftFollowUps(draft, '5', zh, () => {}).map((s) => (typeof s === 'string' ? s : s.label))).toEqual(['把第 5 題改難', '仿照第 5 題再擬一題']);
  });
});
