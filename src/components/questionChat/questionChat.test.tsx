import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PRESETS } from '@/ai/providers';
import { createMcqQuestion, createParagraphBlock, createPart, createStructuredQuestion, createWorksheet } from '@/model/factories';
import { plain } from '@/model/text';
import type { BiText, McqQuestion, StructuredQuestion, Worksheet } from '@/model/types';
import { DRAFT_MARKER, MODIFY_MARKER } from '@/questionChat';
import { scriptedClient } from '@/translate/testKit';
import { QUESTION_CHAT_MESSAGES } from './messages';

// A server render reads zustand's initial state; read the live ones so setState shows.
vi.mock('@/store/worksheetStore', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/store/worksheetStore')>();
  const store = real.useWorksheetStore;
  const live = <T,>(select: (s: ReturnType<typeof store.getState>) => T): T => select(store.getState());
  return { ...real, useWorksheetStore: Object.assign(live, store) };
});
vi.mock('@/components/questionChat/chatStore', async (importOriginal) => {
  const real = await importOriginal<typeof import('./chatStore')>();
  const store = real.useQuestionChat;
  const live = <T,>(select: (s: ReturnType<typeof store.getState>) => T): T => select(store.getState());
  return { ...real, useQuestionChat: Object.assign(live, store) };
});

const { useWorksheetStore } = await import('@/store/worksheetStore');
const { setQuestionChatEnv, useQuestionChat, openQuestionChat, draftSessionFor, MAX_REFS } = await import('./chatStore');
const { QuestionChatDialog } = await import('./QuestionChatDialog');
const { DraftPane } = await import('./DraftPane');
const { draftVerb, modifyVerb, chipPreselect } = await import('@/assist/verbs/questionChat');
const { buildCommands } = await import('@/components/editor/commands');
const { menuGroups } = await import('@/components/ai/aiMenuModel');

/**
 * ✦ Draft / Modify this question's doors and chat (u-x2xl, u-qjry), with scripted AI replies:
 * offered on one question, nothing written before Accept, Accept as one undo step on the same
 * question (never a new one), a follow-up refining the waiting proposal, the chat going on as
 * Modify after an accept, a question edited since never overwritten.
 */

const EN = QUESTION_CHAT_MESSAGES;
const bi = (en: string): BiText => ({ en: en ? [{ text: en }] : [], zh: [] });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const ctxFor = (ws: Worksheet, scope: unknown) => ({ worksheet: ws, mode: { language: 'en', version: 'teacher' }, scope, scopeLabel: '' }) as never;

function mc(stem: string, options: string[]): McqQuestion {
  const base = createMcqQuestion();
  return { ...base, blocks: [createParagraphBlock(bi(stem))], options: base.options.map((o, i) => ({ ...o, text: bi(options[i] ?? '') })), answerIndex: 0 };
}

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
  const empty = createMcqQuestion();
  const full = mc('Which is a free good?', ['Air', 'Water', 'Rice', 'Land']);
  const ws: Worksheet = { ...createWorksheet(), questions: [full, empty] };
  useWorksheetStore.getState().replaceWorksheet(ws);
  useWorksheetStore.setState({ mode: { ...useWorksheetStore.getState().mode, language: 'en' } });
  const client = scriptedClient(replies);
  setQuestionChatEnv({ resolve: async () => ({ ok: true, deps: { client, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null } }) });
  return { ws, empty, full, client };
}

async function say(text: string) {
  useQuestionChat.getState().setText(text);
  useQuestionChat.getState().send();
  await settle();
  await settle();
}

/** The ✦ Write tab's Draft pane for the open draft session, rendered. */
function renderPane(): string {
  const session = draftSessionFor(useQuestionChat.getState().session, useWorksheetStore.getState().worksheet.id);
  if (!session?.brief) return '';
  return renderToStaticMarkup(<DraftPane session={{ ...session, brief: session.brief }} />);
}

const aiTurns = () => (useQuestionChat.getState().session?.turns ?? []).filter((t) => t.who === 'ai');
const lastAi = () => aiTurns().at(-1)!;
const question = (id: string) => useWorksheetStore.getState().worksheet.questions.find((q) => q.id === id)!;

afterEach(() => {
  setQuestionChatEnv(null);
  useQuestionChat.getState().close();
});

describe('where it is offered', () => {
  it('two Write rows on one question: Modify greyed on an empty one, both greyed on several, absent on the whole paper', () => {
    const { ws, empty, full } = setup([]);
    expect([draftVerb.id, modifyVerb.id, draftVerb.group]).toEqual(['write.draft', 'write.modify', 'write']);
    expect(draftVerb.available(ctxFor(ws, { kind: 'questions', ids: [empty.id] }))).toEqual({});
    expect(modifyVerb.available(ctxFor(ws, { kind: 'questions', ids: [empty.id] }))).toEqual({ disabledReason: EN.modifyEmpty.en });
    expect(modifyVerb.available(ctxFor(ws, { kind: 'questions', ids: [full.id] }))).toEqual({});
    expect(draftVerb.available(ctxFor(ws, { kind: 'questions', ids: [full.id, empty.id] }))).toEqual({ disabledReason: EN.pickOne.en });
    expect(draftVerb.available(ctxFor(ws, { kind: 'paper' }))).toBeNull();
    const rows = menuGroups(ctxFor(ws, { kind: 'questions', ids: [full.id] })).find((g) => g.group === 'write')!.rows.map((r) => r.verb.id);
    expect(rows).toEqual(['write.rewrite', 'write.draft', 'write.modify']);
  });

  it('the chip highlights Draft on an empty question, and ⌘K offers both for the selected one', () => {
    const { ws, empty, full } = setup([]);
    expect(chipPreselect(ws, empty.id)).toBe('write.draft');
    expect(chipPreselect(ws, full.id)).toBe('write.rewrite');
    const ids = () => buildCommands({ worksheet: ws, readOnly: false, labelFor: () => undefined }).map((c) => c.id);
    useWorksheetStore.setState({ selectedQuestionId: empty.id });
    expect(ids()).toContain('more:draft');
    expect(ids()).not.toContain('more:modify');
    useWorksheetStore.setState({ selectedQuestionId: full.id });
    expect(ids()).toEqual(expect.arrayContaining(['more:draft', 'more:modify']));
  });
});

describe('the chat', () => {
  it('Draft: a proposal first, nothing written; Accept writes this question in place as one undo step', async () => {
    const { empty, client } = setup([MC_DRAFT]);
    const before = useWorksheetStore.getState().worksheet;
    openQuestionChat(empty.id, 'draft');
    await say('A question on demand for rice');
    expect(client.requests[0].system).toContain(DRAFT_MARKER);
    expect(lastAi()).toMatchObject({ status: 'done', outcome: 'open', mode: 'draft' });
    expect(useWorksheetStore.getState().worksheet).toBe(before);

    // Draft lives in the ✦ Write tab (u-cq0j): no dialog over the paper, the proposal in the pane.
    expect(renderToStaticMarkup(<QuestionChatDialog />)).toBe('');
    const html = renderPane();
    expect(html).toContain('data-print-hide');
    expect(html).toContain('data-proposal="draft"');
    expect(html).toContain('data-chat-accept');
    expect(html).toContain('A rise in income.');

    const past = useWorksheetStore.getState().past.length;
    useQuestionChat.getState().accept(lastAi().id);
    const ws = useWorksheetStore.getState().worksheet;
    expect(ws.questions).toHaveLength(2);
    expect(ws.questions[1].id).toBe(empty.id);
    expect(plain((question(empty.id) as McqQuestion).options[0].text.en)).toBe('A rise in income.');
    expect(useWorksheetStore.getState().past.length).toBe(past + 1);
    expect(lastAi().outcome).toBe('accepted');

    useQuestionChat.getState().undo(lastAi().id);
    expect(question(empty.id)).toEqual(empty);
    expect(lastAi().outcome).toBe('open');
  });

  it('a follow-up refines the waiting proposal, and after Accept the chat goes on as Modify', async () => {
    const { empty, client } = setup([
      MC_DRAFT,
      MC_DRAFT.replace('A rise in income.', 'A rise in household income.'),
      JSON.stringify({ fields: [{ id: 'stem1', en: 'Which of the following will most likely raise the demand for rice?', zh: '' }], answer: 'A', marks: [], summary: { en: 'Reworded the stem.', zh: '' } }),
    ]);
    openQuestionChat(empty.id, 'draft');
    await say('demand for rice');
    const first = lastAi();
    await say('say household income');
    expect(JSON.parse(client.requests[1].turns[0].content)).toMatchObject({ history: [{ teacher: 'demand for rice', you: 'Wrote a demand question.' }], draft: { answer: 0 } });
    expect(aiTurns().find((t) => t.id === first.id)?.outcome).toBe('replaced');
    useQuestionChat.getState().accept(lastAi().id);
    expect(plain((question(empty.id) as McqQuestion).options[0].text.en)).toBe('A rise in household income.');

    await say('add "most likely"');
    expect(client.requests[2].system).toContain(MODIFY_MARKER);
    expect(lastAi()).toMatchObject({ mode: 'modify', outcome: 'open' });
    useQuestionChat.getState().accept(lastAi().id);
    const stem = (question(empty.id) as McqQuestion).blocks[0];
    expect(stem.kind === 'paragraph' && plain(stem.text.en)).toBe('Which of the following will most likely raise the demand for rice?');
  });

  it('Modify on a long question shows changed marks and writes them on Accept', async () => {
    const lq: StructuredQuestion = {
      ...createStructuredQuestion(),
      blocks: [createParagraphBlock(bi('A rent ceiling is set.'))],
      parts: [{ ...createPart(), blocks: [createParagraphBlock(bi('Explain the shortage.'))], marks: 2 }],
    };
    setup([JSON.stringify({ fields: [], answer: '', marks: [{ id: 'm1', marks: 4 }], summary: { en: 'Now 4 marks.', zh: '' } })]);
    useWorksheetStore.getState().replaceWorksheet({ ...createWorksheet(), questions: [lq] });
    openQuestionChat(lq.id, 'modify');
    await say('make (a) 4 marks');
    const html = renderToStaticMarkup(<QuestionChatDialog />);
    expect(html).toContain('data-mark-change="m1"');
    expect(html).toContain('4 marks');
    useQuestionChat.getState().accept(lastAi().id);
    expect((question(lq.id) as StructuredQuestion).parts[0].marks).toBe(4);
  });

  it('never overwrites a question edited since the proposal; Discard writes nothing', async () => {
    const { full } = setup([JSON.stringify({ fields: [{ id: 'A', en: 'Sunlight', zh: '' }], answer: 'A', marks: [], summary: { en: 'Changed A.', zh: '' } })]);
    openQuestionChat(full.id, 'modify');
    await say('change option A');
    useWorksheetStore.getState().commit((ws) => ({ ...ws, questions: ws.questions.map((q) => (q.id === full.id && q.type === 'mcq' ? { ...q, options: q.options.map((o, i) => (i === 0 ? { ...o, text: bi('Oxygen') } : o)) } : q)) }));
    const edited = useWorksheetStore.getState().worksheet;
    useQuestionChat.getState().accept(lastAi().id);
    expect(useWorksheetStore.getState().worksheet).toBe(edited);
    expect(lastAi().outcome).toBe('stale');

    await say('change option A');
    useQuestionChat.getState().discard(lastAi().id);
    expect(lastAi().outcome).toBe('discarded');
    expect(useWorksheetStore.getState().worksheet).toBe(edited);
  });

  it('opens nothing in a read-only document', () => {
    const { empty } = setup([]);
    useWorksheetStore.setState({ readOnly: true });
    openQuestionChat(empty.id, 'draft');
    expect(useQuestionChat.getState().session).toBeNull();
    useWorksheetStore.setState({ readOnly: false });
  });
});

describe('Draft this question in the ✦ Write tab (u-cq0j)', () => {
  const ref = (id: string) => ({
    id,
    label: `DSE2019/P1/Q${id}`,
    stem: { en: 'Which of the following raises the demand for pork?', zh: '' },
    statements: [],
    options: [{ en: 'A', zh: '' }, { en: 'B', zh: '' }, { en: 'C', zh: '' }, { en: 'D', zh: '' }],
    answerIndex: 1,
    hasFigure: false,
  });

  it('opens with no dialog, the settings filled in from the question, and asks the sidebar for its tab', () => {
    const { empty } = setup([]);
    const opens = useQuestionChat.getState().draftOpens;
    useWorksheetStore.getState().commit((ws) => ({
      ...ws,
      questions: ws.questions.map((q) => (q.id === empty.id && q.type === 'mcq' ? { ...q, tags: ['C.ped'], statements: [bi('One'), bi('Two')] } : q)),
    }));
    openQuestionChat(empty.id, 'draft');
    const session = useQuestionChat.getState().session!;
    expect(session.brief).toEqual({ keyPoint: 'C.ped', level: 'same', form: 'combination', refs: [], examples: true });
    expect(useQuestionChat.getState().draftOpens).toBe(opens + 1);
    expect(renderToStaticMarkup(<QuestionChatDialog />)).toBe('');
    const html = renderPane();
    expect(html).toContain('data-draft-settings');
    expect(html).toContain('data-draft-keypoint="C.ped"');
    expect(html).toContain('data-draft-setting="form"');
    expect(html).not.toContain('data-draft-setting="marks"');
    expect(html).toContain('data-draft-add-ref');
  });

  it('Draft with an empty box writes from the settings: key point, level, form and references go with the request', async () => {
    const { empty, client } = setup([MC_DRAFT]);
    useWorksheetStore.getState().commit((ws) => ({ ...ws, questions: ws.questions.map((q) => (q.id === empty.id ? { ...q, tags: ['C.ped'] } : q)) }));
    openQuestionChat(empty.id, 'draft');
    useQuestionChat.getState().setBrief({ level: 'harder', form: 'plain' });
    expect(useQuestionChat.getState().addRef(ref('12') as never)).toBe(true);
    await say('');
    const sent = JSON.parse(client.requests[0].turns[0].content);
    expect(sent.message).toBe('');
    expect(sent.brief).toMatchObject({ keyPoint: expect.stringMatching(/^C\.ped · \S/), level: 'harder', form: 'plain', references: [{ label: 'DSE2019/P1/Q12', en: expect.stringContaining('Key: B') }] });
    expect(lastAi()).toMatchObject({ mode: 'draft', outcome: 'open', followed: ['DSE2019/P1/Q12'] });
    expect(renderPane()).toContain(EN.fromSettings.en);
    useQuestionChat.getState().accept(lastAi().id);
    expect(question(empty.id).id).toBe(empty.id);
    expect(plain((question(empty.id) as McqQuestion).options[0].text.en)).toBe('A rise in income.');
    // After an accept the next message modifies: an empty box no longer sends.
    useQuestionChat.getState().setText('');
    useQuestionChat.getState().send();
    expect(client.requests).toHaveLength(1);
  });

  it('references: none twice, at most three, each removable', () => {
    const { empty } = setup([]);
    openQuestionChat(empty.id, 'draft');
    const store = useQuestionChat.getState();
    expect(store.addRef(ref('1') as never)).toBe(true);
    expect(store.addRef(ref('1') as never)).toBe(true);
    expect(store.addRef(ref('2') as never)).toBe(true);
    expect(store.addRef(ref('3') as never)).toBe(true);
    expect(store.addRef(ref('4') as never)).toBe(false);
    expect(useQuestionChat.getState().session!.brief!.refs.map((r) => r.id)).toEqual(['1', '2', '3']);
    expect(MAX_REFS).toBe(3);
    store.removeRef('2');
    expect(useQuestionChat.getState().session!.brief!.refs.map((r) => r.id)).toEqual(['1', '3']);
  });

  it('a long question: its marks and parts are the settings, and real long questions on its key point go as examples, never itself', async () => {
    const lq: StructuredQuestion = {
      ...createStructuredQuestion(),
      tags: ['C.intervention'],
      blocks: [createParagraphBlock(bi('A rent ceiling is set.'))],
      parts: [
        { ...createPart(), blocks: [createParagraphBlock(bi('Explain the shortage.'))], marks: 3 },
        { ...createPart(), blocks: [createParagraphBlock(bi('Explain ONE effect.'))], marks: 4 },
      ],
    };
    const LQ_DRAFT = JSON.stringify({
      stem: { en: 'A rent ceiling is set below the equilibrium rent.', zh: '' },
      statements: [],
      options: [],
      answer: 0,
      explanation: { en: '', zh: '' },
      parts: [
        { stem: { en: 'Explain why a shortage arises.', zh: '' }, marks: 3, answer: { en: 'Qd > Qs.', zh: '' }, points: [{ text: { en: 'Qd rises', zh: '' }, marks: 1 }, { text: { en: 'Qs falls', zh: '' }, marks: 2 }] },
        { stem: { en: 'Explain ONE effect on landlords.', zh: '' }, marks: 5, answer: { en: 'Lower income.', zh: '' }, points: [{ text: { en: 'Income falls', zh: '' }, marks: 5 }] },
      ],
      summary: { en: 'Wrote it.', zh: '' },
    });
    const { client } = setup([LQ_DRAFT]);
    useWorksheetStore.getState().replaceWorksheet({ ...createWorksheet(), questions: [lq] });
    const asked: unknown[] = [];
    const example = {
      id: 'DSE2016/P2/Q9',
      from: 'bank',
      label: 'DSE2016/P2/Q9',
      marks: 6,
      question: { ...createStructuredQuestion(), blocks: [createParagraphBlock(bi('Rent control in a city.'))], parts: [{ ...createPart(), blocks: [createParagraphBlock(bi('Explain ONE problem.'))], marks: 6 }] },
    };
    setQuestionChatEnv({
      resolve: async () => ({ ok: true, deps: { client, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null } }),
      examples: async (keyPoints, marks, opts) => {
        asked.push({ keyPoints, marks, exclude: [...opts.exclude] });
        return [example as never];
      },
    });
    openQuestionChat(lq.id, 'draft');
    expect(useQuestionChat.getState().session!.brief).toMatchObject({ keyPoint: 'C.intervention', marks: 7, parts: 2, examples: true });
    const html = renderPane();
    expect(html).toContain('data-draft-setting="marks"');
    expect(html).toContain('data-draft-setting="parts"');
    expect(html).toContain('data-draft-examples');
    useQuestionChat.getState().setBrief({ marks: 8 });
    await say('');
    await settle();
    const ws = useWorksheetStore.getState().worksheet;
    expect(asked).toEqual([{ keyPoints: ['C.intervention'], marks: 8, exclude: [`mine:${ws.id}/${lq.id}`] }]);
    const sent = JSON.parse(client.requests[0].turns[0].content);
    expect(sent.marks).toBeUndefined();
    expect(sent.brief).toMatchObject({ marks: 8, parts: 2, references: [{ label: 'DSE2016/P2/Q9', en: expect.stringContaining('Rent control') }] });
    expect(lastAi()).toMatchObject({ outcome: 'open', followed: ['DSE2016/P2/Q9'] });
    useQuestionChat.getState().accept(lastAi().id);
    expect((question(lq.id) as StructuredQuestion).parts.map((p) => p.marks)).toEqual([3, 5]);

    // Turned off: no examples are looked for.
    openQuestionChat(lq.id, 'draft');
    useQuestionChat.getState().setBrief({ examples: false });
    expect(asked).toHaveLength(1);
  });

  it('Modify this question still opens its own dialog, with no settings', () => {
    const { full } = setup([]);
    openQuestionChat(full.id, 'modify');
    expect(useQuestionChat.getState().session!.brief).toBeUndefined();
    expect(renderToStaticMarkup(<QuestionChatDialog />)).toContain('data-question-chat');
    expect(renderPane()).toBe('');
  });
});

describe('notes grounding (k-0806)', () => {
  const MODIFY = JSON.stringify({ fields: [], answer: '', marks: [], summary: { en: 'No change needed.', zh: '' } });
  function grounded(text: string, receipt?: { status: 'used' | 'off'; passages: number }) {
    const client = scriptedClient([() => ({ text, finish: 'stop' as const, dialect: 'openai-jsonSchema' as const, model: 'fake', ms: 1, ...(receipt ? { grounding: receipt } : {}) })]);
    setQuestionChatEnv({ resolve: async () => ({ ok: true, deps: { client, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null } }) });
    return client;
  }

  it('Draft: the message and the key point go as the search; a receipt with passages shows "Grounded in your notes (N)"', async () => {
    const { empty } = setup([]);
    const tagged = { ...empty, tags: ['C.ped'] };
    useWorksheetStore.getState().replaceWorksheet({ ...useWorksheetStore.getState().worksheet, questions: [question(useWorksheetStore.getState().worksheet.questions[0].id), tagged] });
    const client = grounded(MC_DRAFT, { status: 'used', passages: 3 });
    openQuestionChat(tagged.id, 'draft');
    await say('A question on elasticity');
    expect(client.requests[0].grounding?.query).toContain('A question on elasticity');
    expect(client.requests[0].grounding?.keyPoints).toEqual(['C.ped']);
    expect(lastAi()).toMatchObject({ status: 'done', grounded: 3 });
    expect(renderPane()).toContain(EN.groundedInNotes.en(3));
  });

  it('Modify: the message and the question as it stands go as the search', async () => {
    const { full } = setup([]);
    const client = grounded(MODIFY, { status: 'used', passages: 2 });
    openQuestionChat(full.id, 'modify');
    await say('Make it harder');
    const query = client.requests[0].grounding?.query ?? '';
    expect(query).toContain('Make it harder');
    expect(query).toContain('Which is a free good?');
  });

  it('no receipt, or one that ran without notes: no line, the turn exactly as before', async () => {
    for (const receipt of [undefined, { status: 'off' as const, passages: 0 }]) {
      const { empty } = setup([]);
      grounded(MC_DRAFT, receipt);
      openQuestionChat(empty.id, 'draft');
      await say('A question on demand for rice');
      expect(lastAi().grounded).toBeUndefined();
      expect(renderPane()).not.toContain('data-grounded');
      useQuestionChat.getState().close();
    }
  });
});
