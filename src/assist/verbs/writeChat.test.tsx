import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMcqQuestion, createParagraphBlock, createPart, createStructuredQuestion, createWorksheet } from '@/model/factories';
import { createWorksheetFrom } from '@/model/newWorksheet';
import type { BiText, McqQuestion, StructuredQuestion, Worksheet } from '@/model/types';
import { STUDIO_TRIAL_SETTINGS } from '@/questionStudio/trial';
import { appSettings } from '@/settings/store';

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
vi.mock('@/components/studio/panel/quickVerbs', (importOriginal) => liveStore(importOriginal, 'useQuickRun' as never));

const { useWorksheetStore } = await import('@/store/worksheetStore');
const { useQuestionChat } = await import('@/components/questionChat/chatStore');
const { usePaperChat, activePaperChat } = await import('@/components/studio/panel/paperChat');
const { useWritePanel } = await import('@/components/studio/panel/writePanelState');
const { useRewrite } = await import('@/components/rewrite/rewriteStore');
const { useQuickRun, runQuickVerb, quickVerbJob } = await import('@/components/studio/panel/quickVerbs');
const { WritePanel } = await import('@/components/studio/panel/WritePanel');
await import('./index');
const { writeChatVerb } = await import('./writeChat');
const { polishVerb } = await import('./polish');
const { makeRegenerateExplanationVerb } = await import('./regenerateExplanation');
const { registerVerb, verbById } = await import('../registry');
const { resetAiRunForTest, useAiRun } = await import('../runStore');
const { setPausedForTest } = await import('../paused');
const { menuGroups, highlighted } = await import('@/components/ai/aiMenuModel');
const { buildCommands } = await import('@/components/editor/commands');
const { CHIP_PRESELECT } = await import('@/components/rewrite/QuestionAiChip');
import type { VerbContext } from '../types';

/**
 * ✦ AI → Write with AI… (k-0827 step 5, u-ilht "1a"): one ✦ AI menu row in place of Write new
 * questions, Draft / Modify this question, Draft an LQ and Rewrite selected questions. It only
 * opens the ✦ Write chat with what is selected as the target. ⌘K still finds Draft, Modify and
 * Draft an LQ by name. Regenerate explanation and Improve wording are quick buttons in the chat
 * (u-ilht "2a"), running their own tools on the chat's question(s).
 */

const bi = (en: string): BiText => ({ en: en ? [{ text: en }] : [], zh: [] });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function paper(): { ws: Worksheet; full: McqQuestion; other: McqQuestion; empty: McqQuestion; lq: StructuredQuestion } {
  const base = createMcqQuestion();
  const mcWith = (stem: string, words: string[]): McqQuestion => ({
    ...createMcqQuestion(),
    blocks: [createParagraphBlock(bi(stem))],
    options: base.options.map((o, i) => ({ ...o, text: bi(words[i]) })),
    answerIndex: 0,
    explanation: bi('Air is not scarce.'),
  });
  const full = mcWith('Which is a free good?', ['Air', 'Water', 'Rice', 'Land']);
  const other = mcWith('Which is a public good?', ['A lighthouse', 'Rice', 'A car', 'A phone']);
  const empty = createMcqQuestion();
  const lq: StructuredQuestion = {
    ...createStructuredQuestion(),
    blocks: [createParagraphBlock(bi('The government imposes a rent ceiling.'))],
    parts: [{ ...createPart(), blocks: [createParagraphBlock(bi('Explain why a shortage arises.'))], answer: bi('Quantity demanded exceeds quantity supplied.'), marks: 2 }],
  };
  return { ws: { ...createWorksheet(), questions: [full, other, empty, lq] }, full, other, empty, lq };
}

function load(ws: Worksheet) {
  useWorksheetStore.getState().replaceWorksheet(ws);
  useWorksheetStore.setState({ readOnly: false, selectedQuestionId: undefined, documentView: 'paper', mode: { ...useWorksheetStore.getState().mode, language: 'en', version: 'teacher' } });
  usePaperChat.getState().deletePaperChats(ws.id);
  usePaperChat.getState().openPaper(ws.id);
}

const ctx = (scope: VerbContext['scope']): VerbContext => {
  const s = useWorksheetStore.getState();
  return { worksheet: s.worksheet, mode: s.mode, scope, scopeLabel: '' };
};
const qs = (...ids: string[]): VerbContext['scope'] => ({ kind: 'questions', ids });
const writeRows = (scope: VerbContext['scope']) =>
  (menuGroups(ctx(scope)).find((g) => g.group === 'write')?.rows ?? []).map((r) => [r.verb.id, r.runnable, r.availability.count ?? null]);
const panel = () => renderToStaticMarkup(<WritePanel />);
const commandIds = () => buildCommands({ worksheet: useWorksheetStore.getState().worksheet, readOnly: false, labelFor: () => undefined }).map((c) => c.id);
const command = (id: string) => buildCommands({ worksheet: useWorksheetStore.getState().worksheet, readOnly: false, labelFor: () => undefined }).find((c) => c.id === id)!;

beforeEach(() => {
  resetAiRunForTest();
  useQuickRun.setState({ runs: 0, armed: undefined });
});
afterEach(() => {
  useRewrite.getState().close();
  useRewrite.setState({ past: [], focus: '', mode: 'focus' });
  useQuestionChat.getState().close();
  useQuestionChat.setState({ past: [] });
  appSettings.reset(STUDIO_TRIAL_SETTINGS);
  setPausedForTest(null);
  registerVerb(polishVerb);
  registerVerb(makeRegenerateExplanationVerb());
  resetAiRunForTest();
});

describe('one ✦ AI menu row (k-0827 step 5)', () => {
  it('Write with AI… is the Write group\'s only row on the whole paper, one question and several (with a count); the five rows it replaces are gone', () => {
    const { ws, full, other, empty, lq } = paper();
    load(ws);
    expect(writeChatVerb.group).toBe('write');
    expect(writeChatVerb.label(ctx({ kind: 'paper' }))).toBe('Write with AI…');
    expect(writeRows({ kind: 'paper' })).toEqual([['write.chat', true, null]]);
    expect(writeRows(qs(full.id))).toEqual([['write.chat', true, null]]);
    expect(writeRows(qs(empty.id))).toEqual([['write.chat', true, null]]);
    expect(writeRows(qs(lq.id))).toEqual([['write.chat', true, null]]);
    expect(writeRows(qs(full.id, other.id))).toEqual([['write.chat', true, 2]]);
    for (const gone of ['create.studio', 'create.lqDraft', 'write.draft', 'write.modify', 'write.rewrite']) expect(verbById(gone)).toBeUndefined();
    expect(menuGroups(ctx(qs(full.id))).some((g) => g.group === 'create' && g.rows.some((r) => r.verb.id.startsWith('create.l')))).toBe(false);
  });

  it('Regenerate explanation is off the menu but still runs (its doors are the chat\'s button and ⌘K)', () => {
    const { ws, full } = paper();
    load(ws);
    const regen = verbById('write.explanation')!;
    expect(regen.menu).toBe(false);
    expect(regen.available(ctx(qs(full.id)))).toEqual({});
    expect(menuGroups(ctx(qs(full.id))).flatMap((g) => g.rows.map((r) => r.verb.id))).not.toContain('write.explanation');
  });

  it('new questions only where the ✦ Write tab is: not with the studio hidden, not in the Marking scheme view; a question still opens it', () => {
    const { ws, full } = paper();
    load(ws);
    appSettings.write(STUDIO_TRIAL_SETTINGS, { on: false });
    expect(writeChatVerb.available(ctx({ kind: 'paper' }))).toBeNull();
    expect(writeChatVerb.available(ctx(qs(full.id)))).toEqual({});
    appSettings.reset(STUDIO_TRIAL_SETTINGS);
    useWorksheetStore.setState({ documentView: 'answerKey' });
    expect(writeChatVerb.available(ctx({ kind: 'paper' }))).toBeNull();
  });

  it('says what it opens and what one request would cost; the question\'s ✦ AI chip highlights it', () => {
    const { ws, full, other, empty } = paper();
    load(ws);
    expect(writeChatVerb.sendsLine!(ctx({ kind: 'paper' }), 'DSEcon Mentor')).toBe('Opens the ✦ Write chat for new questions; nothing goes to DSEcon Mentor until you send');
    expect(writeChatVerb.sendsLine!(ctx(qs(full.id)), 'DSEcon Mentor')).toBe('Opens the ✦ Write chat on Question 1; nothing goes to DSEcon Mentor until you send');
    expect(writeChatVerb.sendsLine!(ctx(qs(full.id, other.id)), 'DSEcon Mentor')).toBe('Opens the ✦ Write chat on these 2 questions; nothing goes to DSEcon Mentor until you send');
    expect(writeChatVerb.estimate!(ctx({ kind: 'paper' }))).toBeNull();
    expect(writeChatVerb.estimate!(ctx(qs(full.id)))).toMatchObject({ feature: 'rewrite' });
    expect(writeChatVerb.estimate!(ctx(qs(empty.id)))).not.toBeNull();
    expect(writeChatVerb.estimate!(ctx(qs(full.id, other.id)))).toMatchObject({ feature: 'rewrite' });
    expect(CHIP_PRESELECT).toBe(writeChatVerb.id);
    expect(highlighted(menuGroups(ctx(qs(full.id))), undefined, CHIP_PRESELECT)).toBe('write.chat');
  });
});

describe('it only opens the ✦ Write chat, with what is selected as the target', () => {
  const run = async (scope: VerbContext['scope']) => {
    await useAiRun.getState().startVerb('write.chat', undefined, scope);
    await settle();
  };

  it('one empty question → Draft it; one with words → Modify it; several → Rewrite them; nothing is sent and its bar goes', async () => {
    const { ws, full, other, empty } = paper();
    load(ws);
    await run(qs(empty.id));
    expect(useQuestionChat.getState().session).toMatchObject({ questionId: empty.id, opened: 'draft', turns: [] });
    expect(useAiRun.getState().phase).toEqual({ kind: 'idle' });
    await run(qs(full.id));
    expect(useQuestionChat.getState().session).toMatchObject({ questionId: full.id, opened: 'modify', turns: [] });
    await run(qs(full.id, other.id));
    expect(useRewrite.getState().state).toEqual({ phase: 'ask', ids: [full.id, other.id] });
    expect(useQuestionChat.getState().session).toBeNull();
    expect(useAiRun.getState().phase).toEqual({ kind: 'idle' });
  });

  it('the whole paper → ＋ New questions: the tab opens and a question or rewrite target gives way', async () => {
    const { ws, full, other } = paper();
    load(ws);
    await run(qs(full.id));
    const asked = useWritePanel.getState().openRequest;
    await run({ kind: 'paper' });
    expect(useQuestionChat.getState().session).toBeNull();
    expect(useWritePanel.getState().openRequest).toBe(asked + 1);
    expect(panel()).toContain('data-paper-composer');
    await run(qs(full.id, other.id));
    await run({ kind: 'paper' });
    expect(useRewrite.getState().state.phase).toBe('idle');
    expect(panel()).toContain('data-paper-composer');
  });
});

describe('⌘K (k-0827 step 5)', () => {
  it('finds Write with AI…, Draft, Modify, Draft an LQ and Regenerate explanation by name', () => {
    const { ws, full, empty } = paper();
    load(ws);
    expect(commandIds()).toEqual(expect.arrayContaining(['more:writeChat', 'more:lqDraft']));
    useWorksheetStore.setState({ selectedQuestionId: full.id });
    expect(commandIds()).toEqual(expect.arrayContaining(['more:writeChat', 'more:draft', 'more:modify', 'more:regenerateExplanation', 'more:lqDraft']));
    useWorksheetStore.setState({ selectedQuestionId: empty.id });
    expect(commandIds()).toContain('more:draft');
    expect(commandIds()).not.toContain('more:modify');
    expect(commandIds()).not.toContain('more:regenerateExplanation');
    expect(commandIds()).not.toContain('more:rewrite');
  });

  it('Draft an LQ… opens the chat on LQ, not on Paper 1 (MC only) or the Marking scheme view', async () => {
    const { ws } = paper();
    load(ws);
    command('more:lqDraft').run();
    await settle();
    await settle();
    expect(activePaperChat()).toMatchObject({ paper: ws.id, settings: { kind: 'lq' } });
    useWorksheetStore.setState({ documentView: 'answerKey' });
    expect(commandIds()).not.toContain('more:lqDraft');
    load(createWorksheetFrom({ documentType: 'paper1' }));
    expect(commandIds()).not.toContain('more:lqDraft');
  });

  it('Write with AI… opens the chat on the selection', () => {
    const { ws, full } = paper();
    load(ws);
    useWorksheetStore.setState({ selectedQuestionId: full.id });
    command('more:writeChat').run();
    expect(useQuestionChat.getState().session).toMatchObject({ questionId: full.id, opened: 'modify' });
  });

  it('Regenerate explanation opens the chat on the question with New explanation armed and its cost shown: nothing sent until it is pressed', () => {
    const { ws, full } = paper();
    load(ws);
    useWorksheetStore.setState({ selectedQuestionId: full.id });
    command('more:regenerateExplanation').run();
    expect(useQuestionChat.getState().session).toMatchObject({ questionId: full.id, opened: 'modify' });
    expect(useQuickRun.getState().armed).toEqual({ verbId: 'write.explanation', questionId: full.id });
    expect(useAiRun.getState().phase).toEqual({ kind: 'idle' });
    expect(quickVerbJob('write.explanation', [full.id])).toMatchObject({ feature: 'answers' });
    expect(panel()).toMatch(/<button[^>]*data-quick="explanation"[^>]*data-quick-armed=""/);
    // Typing a message instead lets the armed button go (the cost line is the message's again); so does closing the chat.
    useQuestionChat.getState().setText('shorter');
    expect(useQuickRun.getState().armed).toBeUndefined();
    command('more:regenerateExplanation').run();
    expect(useQuickRun.getState().armed).toBeDefined();
    useQuestionChat.getState().close();
    expect(useQuickRun.getState().armed).toBeUndefined();
  });
});

describe('quick buttons in the chat (k-0827 step 5, u-ilht "2a")', () => {
  /** Stands in for a verb, keeping its availability: records the scope it ran on. */
  function spy(id: 'write.explanation' | 'check.wording') {
    const real = verbById(id)!;
    const scopes: VerbContext['scope'][] = [];
    registerVerb({ ...real, run: async (c) => (scopes.push(c.scope), { kind: 'nothing', summary: 'ran' }) });
    return scopes;
  }

  it('one MC question with an explanation: New explanation and Improve wording beside Reword; a long question gets neither, an empty one no quick row', () => {
    const { ws, full, lq, empty } = paper();
    load(ws);
    useQuestionChat.getState().open(full.id, 'modify');
    let html = panel();
    expect(html).toContain('data-quick="reword"');
    expect(html).toContain('data-quick="explanation"');
    expect(html).toContain('data-quick="wording"');
    expect(html.indexOf('data-quick="easier"')).toBeLessThan(html.indexOf('data-quick="explanation"'));
    useQuestionChat.getState().open(lq.id, 'modify');
    html = panel();
    expect(html).toContain('data-quick="reword"');
    expect(html).not.toContain('data-quick="explanation"');
    expect(html).not.toContain('data-quick="wording"');
    useQuestionChat.getState().open(empty.id, 'draft');
    expect(panel()).not.toContain('data-quick-actions');
  });

  it('several questions: New explanation and Improve wording beside Reword (k-0901: several MC are one request since k-0907)', () => {
    const { ws, full, other } = paper();
    load(ws);
    useRewrite.getState().open([full.id, other.id]);
    const html = panel();
    expect(html).toContain('data-quick="reword"');
    expect(html).toContain('data-quick="explanation"');
    expect(html).toContain('data-quick="wording"');
    expect(html.indexOf('data-quick="reword"')).toBeLessThan(html.indexOf('data-quick="explanation"'));
  });

  it('each runs its own tool at once on the chat\'s question(s), not the page\'s selection; the floating panel is told to step aside', async () => {
    const { ws, full, other } = paper();
    load(ws);
    useWorksheetStore.setState({ selectedQuestionId: other.id });
    const explained = spy('write.explanation');
    runQuickVerb('write.explanation', [full.id]);
    await settle();
    expect(explained).toEqual([{ kind: 'questions', ids: [full.id] }]);
    expect(useQuickRun.getState().runs).toBe(1);
    useAiRun.getState().dismiss();
    const worded = spy('check.wording');
    runQuickVerb('check.wording', [full.id, other.id]);
    await settle();
    expect(worded).toEqual([{ kind: 'questions', ids: [full.id, other.id] }]);
    expect(useQuickRun.getState().runs).toBe(2);
  });

  it('hidden where its tool would not run: paused, read-only', () => {
    const { ws, full } = paper();
    load(ws);
    useQuestionChat.getState().open(full.id, 'modify');
    setPausedForTest(['check.wording']);
    expect(panel()).not.toContain('data-quick="wording"');
    expect(panel()).toContain('data-quick="explanation"');
    setPausedForTest(null);
    const scopes = spy('check.wording');
    useWorksheetStore.setState({ readOnly: true });
    runQuickVerb('check.wording', [full.id]);
    expect(scopes).toEqual([]);
    expect(useQuickRun.getState().runs).toBe(0);
  });
});
