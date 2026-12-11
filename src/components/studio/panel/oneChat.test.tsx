import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PRESETS } from '@/ai/providers';
import { createMcqQuestion, createParagraphBlock, createWorksheet } from '@/model/factories';
import type { BiText, McqQuestion, Worksheet } from '@/model/types';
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
const { activePaperChat, usePaperChat } = await import('./paperChat');
const { WritePanel } = await import('./WritePanel');
const { openRewrite, setRewriteEnv, useRewrite } = await import('@/components/rewrite/rewriteStore');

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
    // One composer: the question chip in place of "＋ New", and only one.
    expect(html).toContain(`data-question-target="${empty.id}"`);
    expect(html.match(/data-chat-composer/g)).toHaveLength(1);
    expect(html).not.toContain('New · ');
    // ✕: back to new questions in the same chat.
    useQuestionChat.getState().close();
    const after = panel();
    expect(after).toContain('New · ');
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

  it('the saved paper chat is unchanged by a question chat: its turns are never written into it', async () => {
    const { empty } = setup([MC_DRAFT]);
    withRequest('Two on elasticity');
    const before = JSON.stringify(activePaperChat());
    openQuestionChat(empty.id, 'draft');
    useQuestionChat.getState().setText('demand for rice');
    useQuestionChat.getState().send();
    await settle();
    await settle();
    useQuestionChat.getState().accept(useQuestionChat.getState().session!.turns.at(-1)!.id);
    useQuestionChat.getState().close();
    expect(JSON.stringify(activePaperChat())).toBe(before);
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
    expect(html).not.toContain('New · ');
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
    expect(html).toContain('New · ');
    // The run stays in the timeline, its buttons gone.
    expect(html).toContain('data-rewrite-thread');
    expect(html).not.toContain('data-rewrite-accept');
  });
});
