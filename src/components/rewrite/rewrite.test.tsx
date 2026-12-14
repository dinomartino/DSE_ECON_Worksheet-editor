import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiErrorInfo } from '@/ai/errors';
import { PRESETS } from '@/ai/providers';
import { createMcqQuestion, createParagraphBlock, createPart, createStructuredQuestion, createWorksheet } from '@/model/factories';
import { plain } from '@/model/text';
import { collectTexts } from '@/model/textWalk';
import type { BiText, McqQuestion, StructuredQuestion, Worksheet } from '@/model/types';
import { scriptedClient } from '@/translate/testKit';
import { REWRITE_MESSAGES } from './messages';

// A server render reads zustand's initial state; read the live ones so setState shows.
vi.mock('@/store/worksheetStore', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/store/worksheetStore')>();
  const store = real.useWorksheetStore;
  const live = <T,>(select: (s: ReturnType<typeof store.getState>) => T): T => select(store.getState());
  return { ...real, useWorksheetStore: Object.assign(live, store) };
});
vi.mock('@/components/rewrite/rewriteStore', async (importOriginal) => {
  const real = await importOriginal<typeof import('./rewriteStore')>();
  const store = real.useRewrite;
  const live = <T,>(select: (s: ReturnType<typeof store.getState>) => T): T => select(store.getState());
  return { ...real, useRewrite: Object.assign(live, store) };
});

const { useWorksheetStore } = await import('@/store/worksheetStore');
const { useAppDialogs } = await import('@/store/appDialogs');
const { setRewriteEnv, useRewrite, openRewrite } = await import('./rewriteStore');
const { RewriteThread } = await import('@/components/studio/panel/RewriteThread');
const { AttachedQuestions: RewriteComposer } = await import('@/components/studio/panel/AttachedComposer');
const { openQuestionChat, useQuestionChat } = await import('@/components/questionChat/chatStore');
const { QuestionAiChip } = await import('./QuestionAiChip');
const { buildCommands } = await import('@/components/editor/commands');

/**
 * ✦ Rewrite question's doors and dialog (k-0687), on invented questions with stubbed AI
 * replies: offered per question, greyed with its reason on the whole paper, nothing written
 * before Accept, Accept as one undo step, Keep original, Try again with the try not taken,
 * Accept all as one step, a question edited since never overwritten.
 */

const bi = (en: string, zh = ''): BiText => ({ en: en ? [{ text: en }] : [], zh: zh ? [{ text: zh }] : [] });
const EN = REWRITE_MESSAGES;

function mc(stem: string, options: string[]): McqQuestion {
  const base = createMcqQuestion();
  return {
    ...base,
    blocks: [{ ...createParagraphBlock(), text: bi(stem) }],
    options: options.map((text, i) => ({ ...base.options[i], text: bi(text) })),
    answerIndex: 0,
  };
}

function paper(): { ws: Worksheet; q1: McqQuestion; q2: StructuredQuestion } {
  const q1 = mc('Which of the following will raise the demand for rice?', ['A rise in income.', 'A fall in the price of rice.', 'A rise in the cost of rice.', 'A subsidy to rice farmers.']);
  const q2: StructuredQuestion = {
    ...createStructuredQuestion(),
    blocks: [{ ...createParagraphBlock(), text: bi('The government imposes a rent ceiling.') }],
    parts: [{ ...createPart(), blocks: [{ ...createParagraphBlock(), text: bi('Explain why a shortage arises.') }], answer: bi('Quantity demanded exceeds quantity supplied.'), marks: 2 }],
  };
  return { ws: { ...createWorksheet(), questions: [q1, q2] }, q1, q2 };
}

const reply = (fields: Array<{ id: string; en: string }>, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ fields: fields.map((f) => ({ zh: '', ...f })), answer: 'A', keyFits: 'yes', keyWhy: { en: '', zh: '' }, summary: { en: 'Now about supply.', zh: '改為考供應。' }, ...extra });

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The rewrite as the ✦ Write chat shows it (k-0827 step 4; the dialog before): its thread in the timeline and the composer. */
function renderChat(): string {
  const s = useRewrite.getState();
  if (s.state.phase === 'idle') return '';
  return renderToStaticMarkup(
    <>
      <RewriteThread run={{ current: true, ids: s.state.ids, state: s.state, request: s.request }} />
      <RewriteComposer ids={s.state.ids} />
    </>,
  );
}
const env = (replies: string[]) => {
  const client = scriptedClient(replies);
  setRewriteEnv({ resolve: async () => ({ ok: true, deps: { client, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null } }) });
  return client;
};
const textsOf = (ws: Worksheet, id: string) => collectTexts(ws).filter((s) => s.questionId === id).map((s) => plain(s.text.en));

afterEach(() => {
  setRewriteEnv(null);
  useRewrite.getState().close();
  useRewrite.setState({ mode: 'focus', focus: '', past: [] });
  useQuestionChat.getState().close();
});

describe('where it is offered', () => {
  it('is not in ⌘K for the one selected question (Modify is, k-0808), and the selected question carries its own ✦ AI chip', () => {
    const { ws, q1 } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    const ids = () => buildCommands({ worksheet: ws, readOnly: false, labelFor: () => undefined }).map((c) => c.id);
    useWorksheetStore.setState({ selectedQuestionId: q1.id });
    expect(ids()).not.toContain('more:rewrite');
    expect(ids()).toContain('more:modify');
    const chip = renderToStaticMarkup(<QuestionAiChip questionId={q1.id} />);
    expect(chip).toContain('data-print-hide=""');
    expect(chip).toContain(`data-question-ai="${q1.id}"`);
    expect(chip).toContain('✦ AI');
  });
});

describe('the dialog', () => {
  it('asks how first: Change the focus waits for what to focus on (the box), Reword runs at once (its button)', async () => {
    const { ws, q1 } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    // The door (Write with AI… on several, k-0827 step 5) only opens the chat: `openRewrite`.
    openRewrite([q1.id]);
    expect(useRewrite.getState().state).toEqual({ phase: 'ask', ids: [q1.id] });
    let html = renderChat();
    expect(html).toContain(EN.focus.en);
    expect(html).toContain(EN.reword.en);
    expect(html).toContain(EN.focusLabel.en);
    expect(html).toContain('Question 1 · MC · English');
    // k-0827 step 4: the chat's Send is Change the focus, greyed until it says what; Reword is its own button.
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-chat-send/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*data-quick="reword"/);
    useRewrite.getState().run();
    expect(useRewrite.getState().state.phase).toBe('ask');
    useRewrite.getState().setFocus('supply instead of demand');
    html = renderChat();
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*data-chat-send/);
  });

  it('shows the original and the rewrite side by side; nothing changes until Accept, which is one undo step', async () => {
    const { ws, q1 } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    const client = env([reply([{ id: 'stem1', en: 'Which of the following will raise the supply of rice?' }, { id: 'C', en: 'A fall in the cost of rice.' }])]);
    useRewrite.getState().open([q1.id]);
    useRewrite.getState().setFocus('supply instead of demand');
    useRewrite.getState().run();
    expect(useRewrite.getState().state.phase).toBe('running');
    await settle();
    expect(useRewrite.getState().state.phase).toBe('review');
    expect(client.requests[0].feature).toBe('rewrite');
    expect(JSON.parse(client.requests[0].turns[0].content)).toMatchObject({ task: 'focus', focus: 'supply instead of demand' });
    expect(useWorksheetStore.getState().worksheet).toBe(ws);

    const html = renderChat();
    expect(html).toContain(EN.original.en);
    expect(html).toContain(EN.rewritten.en);
    expect(html).toContain('Now about supply.');
    expect(html).toMatch(/<del data-diff-op="del"[^>]*>demand for <\/del>/);
    expect(html).toMatch(/<ins data-diff-op="ins"[^>]*>supply of <\/ins>/);
    expect(html).toContain(`>${EN.accept.en}</button>`);
    expect(html).toContain(`>${EN.tryAgain.en}</button>`);
    expect(html).toContain(`>${EN.keepOriginal.en}</button>`);
    // In the ✦ Write sidebar (k-0827 step 4) the two versions stack: the original first.
    expect(html).toContain('data-testid="rewrite-columns"');
    expect(html.indexOf('data-column="before"')).toBeLessThan(html.indexOf('data-column="after"'));

    const history = useWorksheetStore.getState().past.length;
    useRewrite.getState().accept(q1.id);
    const after = useWorksheetStore.getState();
    expect(after.past.length).toBe(history + 1);
    expect(textsOf(after.worksheet, q1.id)).toContain('Which of the following will raise the supply of rice?');
    expect(textsOf(after.worksheet, q1.id)).toContain('A fall in the cost of rice.');
    expect(useAppDialogs.getState().notice?.message ?? '').toContain('Question 1');
    const accepted = useRewrite.getState().state;
    expect(accepted.phase === 'review' && accepted.entries[0].status).toBe('accepted');
    expect(renderChat()).toContain(`>${EN.undo.en}</button>`);

    useRewrite.getState().undo(q1.id);
    expect(useWorksheetStore.getState().worksheet.questions[0]).toEqual(ws.questions[0]);
    const reopened = useRewrite.getState().state;
    expect(reopened.phase === 'review' && reopened.entries[0].status).toBe('open');
  });

  it('a run asks Mentor\'s notes with the focus and the questions (k-0876 step 4), and says what it cost under its cards', async () => {
    const { ws, q1 } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    const text = reply([{ id: 'stem1', en: 'Which of the following will raise the supply of rice?' }]);
    const client = scriptedClient([{ text, finish: 'stop', dialect: 'openai-jsonSchema', model: 'fake', ms: 1, charged: 2.5 }]);
    setRewriteEnv({ resolve: async () => ({ ok: true, deps: { client, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null } }) });
    openRewrite([q1.id]);
    useRewrite.getState().setFocus('supply instead of demand');
    useRewrite.getState().run();
    await settle();
    const state = useRewrite.getState().state;
    expect(state.phase === 'review' && state.spent).toBe(2.5);
    // "Use my notes" is on by default: the request carries what to search the notes with.
    expect(client.requests[0].grounding?.query).toContain('supply instead of demand');
    expect(client.requests[0].grounding?.query).toContain('raise the demand for rice');
    const html = renderChat();
    expect(html).toContain('data-rewrite-footer');
    expect(html).toContain('Used 2.5 credits');
  });

  it('Keep original writes nothing; Try again sends the try not taken and replaces the proposal', async () => {
    const { ws, q1 } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    const client = env([reply([{ id: 'A', en: 'A rise in household income.' }]), reply([{ id: 'A', en: 'Higher incomes.' }])]);
    useRewrite.getState().setMode('reword');
    useRewrite.getState().open([q1.id]);
    useRewrite.getState().run();
    await settle();
    useRewrite.getState().retry(q1.id);
    await settle();
    expect(JSON.parse(client.requests[1].turns[0].content).previous).toEqual([{ id: 'A', en: 'A rise in household income.' }]);
    let state = useRewrite.getState().state;
    if (state.phase !== 'review' || state.entries[0].result.kind !== 'proposal') throw new Error('no proposal');
    expect(plain(state.entries[0].result.proposal.changes[0].after.en)).toBe('Higher incomes.');

    useRewrite.getState().keep(q1.id);
    state = useRewrite.getState().state;
    expect(state.phase === 'review' && state.entries[0].status).toBe('kept');
    expect(useWorksheetStore.getState().worksheet).toBe(ws);
  });

  it('flags a long question whose answer no longer fits, and never writes over a question edited since', async () => {
    const { ws, q2 } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    env([reply([{ id: 'p1', en: 'Explain why a surplus arises.' }], { keyFits: 'no', keyWhy: { en: 'The answer explains a shortage.', zh: '' } })]);
    useRewrite.getState().open([q2.id]);
    useRewrite.getState().setFocus('a price floor');
    useRewrite.getState().run();
    await settle();
    const html = renderChat();
    expect(html).toContain('data-warning="answer"');
    expect(html).toContain('The answer or marking scheme may no longer fit: The answer explains a shortage.');
    expect(html).toContain('LQ');

    // The teacher edits (a) after the run: Accept writes nothing and says so.
    useWorksheetStore.getState().commit((draft) => ({
      ...draft,
      questions: draft.questions.map((q) =>
        q.id === q2.id && q.type === 'structured' ? { ...q, parts: q.parts.map((p) => ({ ...p, blocks: [{ ...p.blocks[0], text: bi('Explain the shortage.') }] as typeof p.blocks })) } : q,
      ),
    }));
    const edited = useWorksheetStore.getState().worksheet;
    useRewrite.getState().accept(q2.id);
    expect(useWorksheetStore.getState().worksheet).toBe(edited);
    const state = useRewrite.getState().state;
    expect(state.phase === 'review' && state.entries[0].status).toBe('stale');
    expect(renderChat()).toContain(EN.stale.en);
  });

  it('Accept all writes every open question in one undo step', async () => {
    const { ws, q1, q2 } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    env([reply([{ id: 'A', en: 'Higher incomes.' }]), reply([{ id: 'p1', en: 'Explain the shortage.' }])]);
    useRewrite.getState().setMode('reword');
    useRewrite.getState().open([q1.id, q2.id]);
    useRewrite.getState().run();
    await settle();
    expect(renderChat()).toContain(EN.acceptAll.en(2));
    const history = useWorksheetStore.getState().past.length;
    useRewrite.getState().acceptAll();
    const after = useWorksheetStore.getState();
    expect(after.past.length).toBe(history + 1);
    expect(textsOf(after.worksheet, q1.id)).toContain('Higher incomes.');
    expect(textsOf(after.worksheet, q2.id)).toContain('Explain the shortage.');
    expect(useAppDialogs.getState().notice?.message).toBe(EN.acceptedMany.en(2));
  });

  it('after an error, Try again (the error\'s retry) sends the same Change the focus request though the box was cleared (k-0827 step 4)', async () => {
    const { ws, q1 } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    setRewriteEnv({ resolve: async () => ({ ok: false, error: aiErrorInfo('notConfigured', 'gemini') }) });
    useRewrite.getState().open([q1.id]);
    useRewrite.getState().setFocus('supply instead of demand');
    useRewrite.getState().run();
    await settle();
    expect(useRewrite.getState()).toMatchObject({ focus: '', state: { phase: 'error' } });
    const client = env([reply([{ id: 'A', en: 'Higher incomes.' }])]);
    useRewrite.getState().run();
    await settle();
    expect(JSON.parse(client.requests[0].turns[0].content)).toMatchObject({ task: 'focus', focus: 'supply instead of demand' });
    expect(useRewrite.getState().state.phase).toBe('review');
  });

  it('says a setup problem plainly and keeps the request for after it is fixed', async () => {
    const { ws, q1 } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    setRewriteEnv({ resolve: async () => ({ ok: false, error: aiErrorInfo('notConfigured', 'gemini') }) });
    useRewrite.getState().setMode('reword');
    useRewrite.getState().open([q1.id]);
    useRewrite.getState().run();
    await settle();
    expect(useRewrite.getState().state.phase).toBe('error');
    expect(renderChat()).toContain('role="alert"');
    // Fixed, the error's Try again (`run()`, RewriteThread) sends the same request on the same questions.
    expect(useRewrite.getState().mode).toBe('reword');
    const client = env([reply([{ id: 'stem1', en: 'Which of the following will raise the supply of rice?' }])]);
    useRewrite.getState().run();
    await settle();
    expect(useRewrite.getState().state).toMatchObject({ phase: 'review', ids: [q1.id] });
    expect(JSON.parse(client.requests[0].turns[0].content)).toMatchObject({ task: 'reword' });
  });
});

describe('in the ✦ Write chat (k-0827 step 4)', () => {
  it('opens as the chat\'s target: the questions as chips, the sidebar asked for its tab, a Draft / Modify that was open given way', () => {
    const { ws, q1, q2 } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    useWorksheetStore.setState({ readOnly: false });
    openQuestionChat(q1.id, 'modify');
    const opens = useRewrite.getState().opens;
    openRewrite([q1.id, q2.id]);
    expect(useQuestionChat.getState().session).toBeNull();
    expect(useRewrite.getState()).toMatchObject({ opens: opens + 1, paper: ws.id, state: { phase: 'ask', ids: [q1.id, q2.id] } });
    const html = renderChat();
    expect(html).toContain(`data-rewrite-target="${q1.id},${q2.id}"`);
    expect(html).toContain(`data-rewrite-chip="${q1.id}"`);
    expect(html).toContain(`data-rewrite-chip="${q2.id}"`);
    expect(html).toContain('data-rewrite-close');
    expect(html).toContain('data-rewrite-intro');
    // And the other way: a question's Draft / Modify ends the rewrite.
    openQuestionChat(q2.id, 'modify');
    expect(useRewrite.getState().state.phase).toBe('idle');
  });

  it('the request is the teacher\'s turn; a new one after the review runs again, the last run kept above without buttons', async () => {
    const { ws, q1, q2 } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    const client = env([reply([{ id: 'A', en: 'Higher incomes.' }]), reply([{ id: 'p1', en: 'Explain the shortage.' }]), reply([{ id: 'A', en: 'More income.' }]), reply([{ id: 'p1', en: 'Why a shortage?' }])]);
    openRewrite([q1.id, q2.id]);
    useRewrite.getState().setFocus('supply instead of demand');
    useRewrite.getState().run();
    expect(useRewrite.getState().focus).toBe('');
    await settle();
    let html = renderChat();
    expect(html).toContain('data-rewrite-request="focus"');
    expect(html).toContain(EN.askedFocus.en('supply instead of demand'));
    expect(html).toContain('data-rewrite-accept-all');
    useRewrite.getState().accept(q1.id);
    // Reword now: the first run goes into the past, and both questions are asked again.
    useRewrite.getState().reword();
    await settle();
    expect(client.requests).toHaveLength(4);
    expect(JSON.parse(client.requests[2].turns[0].content)).toMatchObject({ task: 'reword' });
    const [past] = useRewrite.getState().past;
    expect(past).toMatchObject({ ids: [q1.id, q2.id], request: { mode: 'focus', focus: 'supply instead of demand' }, paper: ws.id });
    expect(past.entries!.map((e) => e.status)).toEqual(['accepted', 'open']);
    expect(past.entries!.every((e) => e.undo === undefined)).toBe(true);
    html = renderToStaticMarkup(<RewriteThread run={{ current: false, ids: past.ids, request: past.request, entries: past.entries }} />);
    expect(html).toContain('Higher incomes.');
    expect(html).not.toContain('data-rewrite-accept');
    expect(html).not.toContain('data-rewrite-again');
    expect(html).not.toContain('data-rewrite-keep');
    html = renderChat();
    expect(html).toContain('data-rewrite-request="reword"');
    expect(html).toContain('More income.');
    // ✕ ends it; the run answered stays in the past too.
    useRewrite.getState().close();
    expect(useRewrite.getState().state.phase).toBe('idle');
    expect(useRewrite.getState().past).toHaveLength(2);
  });
});

describe('hidden outside develop builds (k-0666 rule)', () => {
  // Every test file sees the own-key switch on (`src/test/ownKeyAiOn.ts`); `platform/ownKeyAi.test.ts`
  // pins the switch itself to the build channel. Here: these verbs sit behind it, like every ✦ AI verb.
  it('is paused when the own-key ✦ AI is off (a release build, a build made from main)', async () => {
    vi.resetModules();
    vi.doMock('@/platform/ownKeyAi', () => ({ OWN_KEY_AI_ENABLED: false }));
    const off = await import('@/assist/paused');
    // Write with AI… (k-0827 step 5) is the one door to the chat's rewrite now.
    expect(off.isPaused('write.chat')).toBe(true);
    vi.doUnmock('@/platform/ownKeyAi');
    vi.resetModules();
    vi.doMock('@/platform/ownKeyAi', () => ({ OWN_KEY_AI_ENABLED: true }));
    const on = await import('@/assist/paused');
    expect(on.isPaused('write.chat')).toBe(false);
    vi.doUnmock('@/platform/ownKeyAi');
  });
});
