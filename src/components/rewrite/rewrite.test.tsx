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
import { REWRITE_MESSAGES, STUDIO_DOOR_MESSAGES } from './messages';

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
const { setRewriteEnv, useRewrite } = await import('./rewriteStore');
const { RewriteDialog } = await import('./RewriteDialog');
const { QuestionAiChip } = await import('./QuestionAiChip');
const { rewriteVerb } = await import('@/assist/verbs/rewrite');
const { studioVerb } = await import('@/assist/verbs/studio');
const { buildCommands } = await import('@/components/editor/commands');
const { menuGroups } = await import('@/components/ai/aiMenuModel');
const { AiMenuPopover } = await import('@/components/ai/AiMenu');
const { useWritePanel } = await import('@/components/studio/panel/writePanelState');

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
const env = (replies: string[]) => {
  const client = scriptedClient(replies);
  setRewriteEnv({ resolve: async () => ({ ok: true, deps: { client, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null } }) });
  return client;
};
const ctxFor = (ws: Worksheet, scope: unknown) => ({ worksheet: ws, mode: { language: 'en', version: 'teacher' }, scope, scopeLabel: '' }) as never;
const textsOf = (ws: Worksheet, id: string) => collectTexts(ws).filter((s) => s.questionId === id).map((s) => plain(s.text.en));

afterEach(() => {
  setRewriteEnv(null);
  useRewrite.getState().close();
  useRewrite.setState({ mode: 'focus', focus: '' });
});

describe('where it is offered', () => {
  it('is a Write row for the several questions a scope reaches, left out for one (Modify has its modes), greyed with its reason on the whole paper', () => {
    const { ws, q1, q2 } = paper();
    expect(rewriteVerb.group).toBe('write');
    expect(rewriteVerb.label(ctxFor(ws, { kind: 'questions', ids: [q1.id, q2.id] }))).toBe('Rewrite selected questions…');
    expect(rewriteVerb.available(ctxFor(ws, { kind: 'questions', ids: [q1.id] }))).toBeNull();
    expect(rewriteVerb.available(ctxFor(ws, { kind: 'questions', ids: [q1.id, q2.id] }))).toMatchObject({ count: 2 });
    const optionPath = collectTexts(ws).find((s) => s.kind === 'option')!.path;
    expect(rewriteVerb.available(ctxFor(ws, { kind: 'paths', paths: [optionPath] }))).toBeNull();
    expect(rewriteVerb.available(ctxFor(ws, { kind: 'paper' }))).toEqual({ disabledReason: EN.verbPickFirst.en });
    expect(rewriteVerb.available(ctxFor(createWorksheet(), { kind: 'paper' }))).toBeNull();
  });

  it('says why a row is greyed on the row itself, for a touch screen with no tooltips', () => {
    const { ws } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    const groups = menuGroups(ctxFor(ws, { kind: 'paper' }));
    expect(groups.find((g) => g.group === 'write')?.rows.map((r) => [r.verb.id, r.runnable])).toEqual([['write.rewrite', false]]);
    const html = renderToStaticMarkup(<AiMenuPopover open={{ scope: { kind: 'paper' }, scopeLabel: 'Whole paper' }} />);
    expect(html).toContain(`<span data-reason="true" class="mt-0.5 block text-[11px] leading-snug text-ink-muted">${EN.verbPickFirst.en}</span>`);
  });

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

  it('lists the Question studio as Write new questions…, which opens the ✦ Write tab', async () => {
    expect(studioVerb.group).toBe('create');
    expect(studioVerb.label(ctxFor(createWorksheet(), { kind: 'paper' }))).toBe(STUDIO_DOOR_MESSAGES.verbLabel.en);
    const before = useWritePanel.getState().openRequest;
    await studioVerb.run(ctxFor(createWorksheet(), { kind: 'paper' }), { signal: new AbortController().signal, progress: () => {} });
    expect(useWritePanel.getState().openRequest).toBe(before + 1);
  });
});

describe('the dialog', () => {
  it('asks how first: Change the focus waits for what to focus on, Reword runs at once', async () => {
    const { ws, q1 } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    await rewriteVerb.run(ctxFor(ws, { kind: 'questions', ids: [q1.id] }), { signal: new AbortController().signal, progress: () => {} });
    expect(useRewrite.getState().state).toEqual({ phase: 'ask', ids: [q1.id] });
    let html = renderToStaticMarkup(<RewriteDialog />);
    expect(html).toContain(EN.focus.en);
    expect(html).toContain(EN.reword.en);
    expect(html).toContain(EN.focusLabel.en);
    expect(html).toContain('Question 1 · MC · English');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Rewrite<\/button>/);
    useRewrite.getState().run();
    expect(useRewrite.getState().state.phase).toBe('ask');
    useRewrite.getState().setMode('reword');
    html = renderToStaticMarkup(<RewriteDialog />);
    expect(html).not.toContain(EN.focusLabel.en);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Rewrite<\/button>/);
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

    const html = renderToStaticMarkup(<RewriteDialog />);
    expect(html).toContain(EN.original.en);
    expect(html).toContain(EN.rewritten.en);
    expect(html).toContain('Now about supply.');
    expect(html).toMatch(/<del data-diff-op="del"[^>]*>demand for <\/del>/);
    expect(html).toMatch(/<ins data-diff-op="ins"[^>]*>supply of <\/ins>/);
    expect(html).toContain(`>${EN.accept.en}</button>`);
    expect(html).toContain(`>${EN.tryAgain.en}</button>`);
    expect(html).toContain(`>${EN.keepOriginal.en}</button>`);
    expect(html).toContain('sm:grid-cols-2');

    const history = useWorksheetStore.getState().past.length;
    useRewrite.getState().accept(q1.id);
    const after = useWorksheetStore.getState();
    expect(after.past.length).toBe(history + 1);
    expect(textsOf(after.worksheet, q1.id)).toContain('Which of the following will raise the supply of rice?');
    expect(textsOf(after.worksheet, q1.id)).toContain('A fall in the cost of rice.');
    expect(useAppDialogs.getState().notice?.message ?? '').toContain('Question 1');
    const accepted = useRewrite.getState().state;
    expect(accepted.phase === 'review' && accepted.entries[0].status).toBe('accepted');
    expect(renderToStaticMarkup(<RewriteDialog />)).toContain(`>${EN.undo.en}</button>`);

    useRewrite.getState().undo(q1.id);
    expect(useWorksheetStore.getState().worksheet.questions[0]).toEqual(ws.questions[0]);
    const reopened = useRewrite.getState().state;
    expect(reopened.phase === 'review' && reopened.entries[0].status).toBe('open');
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
    const html = renderToStaticMarkup(<RewriteDialog />);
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
    expect(renderToStaticMarkup(<RewriteDialog />)).toContain(EN.stale.en);
  });

  it('Accept all writes every open question in one undo step', async () => {
    const { ws, q1, q2 } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    env([reply([{ id: 'A', en: 'Higher incomes.' }]), reply([{ id: 'p1', en: 'Explain the shortage.' }])]);
    useRewrite.getState().setMode('reword');
    useRewrite.getState().open([q1.id, q2.id]);
    useRewrite.getState().run();
    await settle();
    expect(renderToStaticMarkup(<RewriteDialog />)).toContain(EN.acceptAll.en(2));
    const history = useWorksheetStore.getState().past.length;
    useRewrite.getState().acceptAll();
    const after = useWorksheetStore.getState();
    expect(after.past.length).toBe(history + 1);
    expect(textsOf(after.worksheet, q1.id)).toContain('Higher incomes.');
    expect(textsOf(after.worksheet, q2.id)).toContain('Explain the shortage.');
    expect(useAppDialogs.getState().notice?.message).toBe(EN.acceptedMany.en(2));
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
    expect(renderToStaticMarkup(<RewriteDialog />)).toContain('role="alert"');
    useRewrite.getState().back();
    expect(useRewrite.getState().state).toEqual({ phase: 'ask', ids: [q1.id] });
    expect(useRewrite.getState().mode).toBe('reword');
  });
});

describe('hidden outside develop builds (k-0666 rule)', () => {
  // Every test file sees the own-key switch on (`src/test/ownKeyAiOn.ts`); `platform/ownKeyAi.test.ts`
  // pins the switch itself to the build channel. Here: these verbs sit behind it, like every ✦ AI verb.
  it('is paused when the own-key ✦ AI is off (a release build, a build made from main)', async () => {
    vi.resetModules();
    vi.doMock('@/platform/ownKeyAi', () => ({ OWN_KEY_AI_ENABLED: false }));
    const off = await import('@/assist/paused');
    expect(off.isPaused('write.rewrite')).toBe(true);
    expect(off.isPaused('create.studio')).toBe(true);
    vi.doUnmock('@/platform/ownKeyAi');
    vi.resetModules();
    vi.doMock('@/platform/ownKeyAi', () => ({ OWN_KEY_AI_ENABLED: true }));
    const on = await import('@/assist/paused');
    expect(on.isPaused('write.rewrite')).toBe(false);
    vi.doUnmock('@/platform/ownKeyAi');
  });
});
