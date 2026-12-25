import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PRESETS } from '@/ai/providers';
import { createImageBlock, createMcqQuestion, createParagraphBlock, createPart, createStructuredQuestion, createWorksheet } from '@/model/factories';
import { createWorksheetFrom } from '@/model/newWorksheet';
import { plain } from '@/model/text';
import type { BiText, McqQuestion, StructuredQuestion, Worksheet } from '@/model/types';
import { DRAFT_MARKER, MODIFY_MARKER } from '@/questionChat';
import { REWRITE_MARKER } from '@/rewrite';
import { NOTES_SETTINGS } from '@/settings/grounding';
import { appSettings } from '@/settings/store';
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
const { setQuestionChatEnv, useQuestionChat, openQuestionChat, paneSessionFor, chatQuestionNow, MAX_REFS, draftSetting } = await import('./chatStore');
const { QuestionThread } = await import('@/components/studio/panel/QuestionThread');
const { AttachedQuestion: QuestionComposer, QuestionSettings, showsDraftSettings } = await import('@/components/studio/panel/AttachedComposer');
const { buildCommands } = await import('@/components/editor/commands');

/**
 * ✦ Draft / Modify this question's doors and chat (u-x2xl, u-qjry), with scripted AI replies:
 * offered on one question, nothing written before Accept, Accept as one undo step on the same
 * question (never a new one), a follow-up refining the waiting proposal, the chat going on as
 * Modify after an accept, a question edited since never overwritten.
 */

const EN = QUESTION_CHAT_MESSAGES;
const bi = (en: string): BiText => ({ en: en ? [{ text: en }] : [], zh: [] });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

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

/**
 * The question as the ✦ Write chat's target (k-0827 step 3; the separate pane before): its part
 * of the timeline and the composer; `settings`: with ⚙ open (Draft's settings, where it offers them).
 */
function renderPane(opts: { settings?: boolean } = {}): string {
  const session = paneSessionFor(useQuestionChat.getState().session, useWorksheetStore.getState().worksheet.id);
  if (!session) return '';
  const now = chatQuestionNow(session.questionId);
  const settings = opts.settings && now && showsDraftSettings(session, now) ? <QuestionSettings brief={session.brief} mc={now.mc} language="en" /> : null;
  return renderToStaticMarkup(
    <>
      <QuestionThread session={session} current />
      {settings}
      <QuestionComposer session={session} selectedId={useWorksheetStore.getState().selectedQuestionId} onAddReference={() => {}} />
    </>,
  );
}

const aiTurns = () => (useQuestionChat.getState().session?.turns ?? []).filter((t) => t.who === 'ai');
const lastAi = () => aiTurns().at(-1)!;
const question = (id: string) => useWorksheetStore.getState().worksheet.questions.find((q) => q.id === id)!;

afterEach(() => {
  setQuestionChatEnv(null);
  useQuestionChat.getState().close();
});

describe('Draft this question: answer lines by default (k-0969)', () => {
  it('a long question drafted on a classroom worksheet gets lines from its marks, as on a booklet; a Paper 1 none', () => {
    expect(draftSetting(createWorksheetFrom({ documentType: 'classroom' })).answerSpace).toBe(true);
    expect(draftSetting(createWorksheetFrom({ documentType: 'lqMock' })).answerSpace).toBe(true);
    expect(draftSetting(createWorksheetFrom({ documentType: 'paper1' })).answerSpace).toBe(false);
  });
});

describe('where it is offered', () => {
  // The ✦ AI menu's Draft / Modify rows became Write with AI… (k-0827 step 5): `assist/verbs/writeChat.test.tsx`.
  it('⌘K offers Draft for the selected question, and Modify once it has words', () => {
    const { ws, empty, full } = setup([]);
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

    // Draft lives in the ✦ Write tab (u-cq0j): the proposal in the pane.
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

  it('Undo on the card never takes back a later edit, even once the history is full', async () => {
    const { empty } = setup([MC_DRAFT]);
    const edit = (name: string) => useWorksheetStore.getState().updateWorksheet({ name });
    for (let i = 0; i < 110; i += 1) edit(`n${i}`);
    openQuestionChat(empty.id, 'draft');
    await say('A question on demand for rice');
    useQuestionChat.getState().accept(lastAi().id);
    const depth = useWorksheetStore.getState().past.length;
    edit('typed after Accept');
    // Full: one step in, the oldest out, so the length says nothing.
    expect(useWorksheetStore.getState().past.length).toBe(depth);
    useQuestionChat.getState().undo(lastAi().id);
    expect(useWorksheetStore.getState().worksheet.name).toBe('typed after Accept');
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
    const html = renderPane();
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

  it('a proposal the question moved on from (another tool, an edit) says so: Re-run on the current question or Discard, no dead Accept (k-0808 after k-0809)', async () => {
    const changeA = JSON.stringify({ fields: [{ id: 'A', en: 'Sunlight', zh: '' }], answer: 'A', marks: [], summary: { en: 'Changed A.', zh: '' } });
    const { full, client } = setup([changeA, changeA, changeA]);
    openQuestionChat(full.id, 'modify');
    await say('change option A');
    const first = lastAi();
    expect(renderPane()).toContain('data-chat-accept');
    expect(renderPane()).not.toContain('data-proposal-changed');

    // Another tool rewrites option A while the proposal waits.
    const otherTool = (text: string) =>
      useWorksheetStore.getState().commit((ws) => ({ ...ws, questions: ws.questions.map((q) => (q.id === full.id && q.type === 'mcq' ? { ...q, options: q.options.map((o, i) => (i === 0 ? { ...o, text: bi(text) } : o)) } : q)) }));
    otherTool('Oxygen');
    let html = renderPane();
    expect(html).toContain('data-proposal-changed');
    expect(html).toContain(EN.rerun.en);
    expect(html).not.toContain('data-chat-accept');
    expect(first.outcome).toBe('open');

    // Re-run: the same message, on the question as it is now, not as a refinement of the old proposal.
    useQuestionChat.getState().retry(first.id);
    await settle();
    await settle();
    expect(aiTurns().find((t) => t.id === first.id)?.outcome).toBe('replaced');
    const rerun = JSON.parse(client.requests[1].turns[0].content);
    expect(rerun.draft).toBeUndefined();
    expect(JSON.stringify(rerun)).toContain('Oxygen');
    html = renderPane();
    expect(html).toContain('data-chat-accept');
    useQuestionChat.getState().accept(lastAi().id);
    expect(plain((question(full.id) as McqQuestion).options[0].text.en)).toBe('Sunlight');

    // Discard on one the question moved on from; a typed message never refines it either.
    useQuestionChat.getState().undo(lastAi().id);
    await say('change option A again');
    otherTool('Water vapour');
    expect(renderPane()).toContain('data-proposal-changed');
    const waiting = lastAi();
    useQuestionChat.getState().discard(waiting.id);
    expect(lastAi().outcome).toBe('discarded');
    expect(plain((question(full.id) as McqQuestion).options[0].text.en)).toBe('Water vapour');
  });

  it('a Draft proposal the question was filled in since: Re-run drafts afresh, no old draft sent', async () => {
    const { empty, client } = setup([MC_DRAFT, MC_DRAFT]);
    openQuestionChat(empty.id, 'draft');
    await say('demand for rice');
    useWorksheetStore.getState().commit((ws) => ({ ...ws, questions: ws.questions.map((q) => (q.id === empty.id ? { ...q, blocks: [createParagraphBlock(bi('Typed by hand.'))] } : q)) }));
    expect(renderPane()).toContain('data-proposal-changed');
    expect(renderPane()).not.toContain('data-chat-accept');
    // A typed follow-up starts from the question as it is: the old draft is not sent to refine.
    await say('make it harder');
    expect(JSON.parse(client.requests[1].turns[0].content).draft).toBeUndefined();
    expect(aiTurns()[0].outcome).toBe('replaced');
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
    const opens = useQuestionChat.getState().paneOpens;
    useWorksheetStore.getState().commit((ws) => ({
      ...ws,
      questions: ws.questions.map((q) => (q.id === empty.id && q.type === 'mcq' ? { ...q, tags: ['C.ped'], statements: [bi('One'), bi('Two')] } : q)),
    }));
    openQuestionChat(empty.id, 'draft');
    const session = useQuestionChat.getState().session!;
    expect(session.brief).toEqual({ keyPoint: 'C.ped', level: 'same', form: 'combination', refs: [], examples: true });
    expect(useQuestionChat.getState().paneOpens).toBe(opens + 1);
    // The settings are ⚙'s now (k-0827 step 3), with its one line in the composer.
    const html = renderPane({ settings: true });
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
    // The chip follows what the next message does (k-0827 step 3): Modify, once the draft is in.
    expect(renderPane()).toContain('data-target-mode="modify"');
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

  it('a picked long question (k-0827, u-nv71) is a reference too: sent first with its parts, counted in the three, never found again', async () => {
    const lq: StructuredQuestion = { ...createStructuredQuestion(), tags: ['C.intervention'], blocks: [createParagraphBlock(bi('A rent ceiling is set.'))], parts: [{ ...createPart(), blocks: [createParagraphBlock(bi('Explain the shortage.'))], marks: 4 }] };
    const { client } = setup(['not json']);
    useWorksheetStore.getState().replaceWorksheet({ ...createWorksheet(), questions: [lq] });
    const asked: string[][] = [];
    setQuestionChatEnv({
      resolve: async () => ({ ok: true, deps: { client, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null } }),
      examples: async (_keyPoints, _marks, opts) => {
        asked.push([...opts.exclude]);
        return [];
      },
    });
    openQuestionChat(lq.id, 'draft');
    const picked = { id: 'DSE2018/P2/Q3', from: 'bank', label: 'DSE 2018 Paper 2 Q3', marks: 6, question: { ...createStructuredQuestion(), blocks: [createParagraphBlock(bi('Minimum wage in Hong Kong.'))], parts: [{ ...createPart(), blocks: [createParagraphBlock(bi('Explain ONE effect on employment.'))], marks: 6 }] } };
    const store = useQuestionChat.getState();
    expect(store.addRef(picked as never)).toBe(true);
    expect(store.addRef(ref('1') as never)).toBe(true);
    expect(store.addRef(ref('2') as never)).toBe(true);
    expect(store.addRef(ref('3') as never)).toBe(false);
    expect(renderPane()).toContain('data-ref-long');
    await say('');
    await settle();
    const sent = JSON.parse(client.requests[0].turns[0].content);
    expect(sent.brief.references[0]).toMatchObject({ label: 'DSE 2018 Paper 2 Q3', en: expect.stringContaining('Explain ONE effect on employment.') });
    expect(sent.brief.references).toHaveLength(3);
    expect(asked[0]).toContain('DSE2018/P2/Q3');
  });

  it('LQ size (u-28of): with ⚙ on Any, the picked short LQs set the size ("2–3", one part) and the finder looks for that size', async () => {
    const lq: StructuredQuestion = { ...createStructuredQuestion(), tags: ['C.intervention'], parts: [] };
    const { client } = setup(['not json']);
    useWorksheetStore.getState().replaceWorksheet({ ...createWorksheet(), questions: [lq] });
    const asked: unknown[] = [];
    setQuestionChatEnv({
      resolve: async () => ({ ok: true, deps: { client, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null } }),
      examples: async (_keyPoints, marks) => {
        asked.push(marks);
        return [];
      },
    });
    openQuestionChat(lq.id, 'draft');
    const short = (n: number, marks: number) => ({ id: `mine:d/s${n}`, from: 'mine', label: `Short ${n}`, marks, question: { ...createStructuredQuestion(), blocks: [createParagraphBlock(bi(`Explain effect ${n}.`))], parts: [], marks } });
    const store = useQuestionChat.getState();
    store.setBrief({ keyPoint: 'C.intervention', marks: undefined, parts: undefined, examples: true });
    expect(store.addRef(short(1, 2) as never)).toBe(true);
    expect(useQuestionChat.getState().addRef(short(2, 3) as never)).toBe(true);
    await say('');
    await settle();
    const sent = JSON.parse(client.requests[0].turns[0].content);
    expect(sent.brief).toMatchObject({ marks: '2–3', parts: 1 });
    expect(sent.brief.references.map((r: { marks?: number; parts?: number }) => [r.marks, r.parts])).toEqual([[2, 1], [3, 1]]);
    expect(sent.marks).toBeUndefined();
    expect(asked).toEqual([{ min: 2, max: 3 }]);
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
    const html = renderPane({ settings: true });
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

  it('Modify this question opens in the ✦ Write tab too (k-0808): no settings, its quick actions instead', () => {
    const { full } = setup([]);
    const opens = useQuestionChat.getState().paneOpens;
    openQuestionChat(full.id, 'modify');
    expect(useQuestionChat.getState().session!.brief).toBeUndefined();
    expect(useQuestionChat.getState().paneOpens).toBe(opens + 1);
    const html = renderPane({ settings: true });
    expect(html).toContain(`data-question-chat="${full.id}"`);
    expect(html).not.toContain('data-draft-settings');
    expect(html).toContain('data-quick="focus"');
    expect(html).toContain('data-quick="reword"');
  });
});

describe('what a reply cost (k-0876 step 4)', () => {
  it('each call\'s charge from Mentor\'s receipt is on the reply and under it; an own key shows nothing', async () => {
    const { full } = setup([]);
    const MODIFY = JSON.stringify({ fields: [], answer: '', marks: [], summary: { en: 'No change needed.', zh: '' } });
    const client = scriptedClient([() => ({ text: MODIFY, finish: 'stop' as const, dialect: 'openai-jsonSchema' as const, model: 'fake', ms: 1, charged: 6.25 })]);
    setQuestionChatEnv({ resolve: async () => ({ ok: true, deps: { client, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null } }) });
    openQuestionChat(full.id, 'modify');
    await say('Make it harder');
    expect(lastAi()).toMatchObject({ status: 'done', spent: 6.25 });
    expect(renderPane()).toContain('Used 6.3 credits');
    const own = scriptedClient([MODIFY]);
    setQuestionChatEnv({ resolve: async () => ({ ok: true, deps: { client: own, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null } }) });
    await say('Make it easier');
    expect(lastAi().spent).toBeUndefined();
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

  it('"Use my notes" off (k-0812): Draft and Modify send no grounding, and no line shows', async () => {
    appSettings.write(NOTES_SETTINGS, { useMyNotes: false });
    try {
      const { empty, full } = setup([]);
      const draft = grounded(MC_DRAFT, { status: 'used', passages: 3 });
      openQuestionChat(empty.id, 'draft');
      await say('A question on elasticity');
      expect(draft.requests[0]).not.toHaveProperty('grounding');
      expect(lastAi().grounded).toBeUndefined();
      expect(renderPane()).not.toContain('data-grounded');
      useQuestionChat.getState().close();
      const modify = grounded(MODIFY, { status: 'used', passages: 2 });
      openQuestionChat(full.id, 'modify');
      await say('Make it harder');
      expect(modify.requests[0]).not.toHaveProperty('grounding');
      useQuestionChat.getState().close();
    } finally {
      appSettings.reset(NOTES_SETTINGS);
    }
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

describe("Modify's quick actions (k-0808): Rewrite question's two modes on this one question", () => {
  const rewriteReply = (fields: Array<{ id: string; en: string }>, extra: Record<string, unknown> = {}) =>
    JSON.stringify({ fields: fields.map((f) => ({ ...f, zh: '' })), answer: 'A', keyFits: 'none', keyWhy: { en: '', zh: '' }, summary: { en: 'Reworded it.', zh: '' }, ...extra });

  /** The free-good question with a picture under its stem and an explanation (sent read-only). */
  function withPicture(replies: string[]) {
    const env = setup(replies);
    const picture = createImageBlock('data:image/png;base64,AAAA', 40, 30);
    useWorksheetStore.getState().replaceWorksheet({
      ...env.ws,
      questions: env.ws.questions.map((q) => (q.id === env.full.id && q.type === 'mcq' ? { ...q, blocks: [...q.blocks, picture], explanation: bi('Air is not scarce.') } : q)),
    });
    return { ...env, picture };
  }

  it('Reword: sent at once through Rewrite\'s engine and the grounded client; warnings shown, nothing written before Accept, the key never moved; Accept + Undo', async () => {
    const { full, client, picture } = withPicture([
      rewriteReply([{ id: 'stem1', en: 'Which of the following 2 goods is a free good?' }], { answer: 'B', keyFits: 'no', keyWhy: { en: 'The explanation names air.', zh: '' } }),
    ]);
    openQuestionChat(full.id, 'modify');
    const before = useWorksheetStore.getState().worksheet;
    useQuestionChat.getState().reword();
    await settle();
    await settle();

    const request = client.requests[0];
    expect(request.system).toContain(REWRITE_MARKER);
    const payload = JSON.parse(request.turns[0].content);
    expect(payload.task).toBe('reword');
    expect(payload.question.key).toEqual([expect.objectContaining({ en: 'Air is not scarce.' })]);
    // Notes grounding (k-0806) goes with it: the question as it stands is the search.
    expect(request.grounding?.query).toContain('Which is a free good?');

    expect(lastAi()).toMatchObject({ status: 'done', outcome: 'open', mode: 'modify' });
    const turn = lastAi();
    const proposal = turn.result?.kind === 'proposal' ? turn.result.proposal : null;
    expect(proposal).toMatchObject({ kind: 'modify', quick: 'reword', marks: [] });
    expect(proposal?.kind === 'modify' && proposal.answer).toBeFalsy();
    expect(proposal?.kind === 'modify' && proposal.warnings.map((w) => w.code).sort()).toEqual(['answer', 'key', 'numbers']);
    expect(useWorksheetStore.getState().worksheet).toBe(before);

    const html = renderPane();
    expect(html).toContain('data-quick="reword"');
    expect(html).toContain('data-before-after="en"');
    expect(html).toContain('data-warning="key"');
    expect(html).toContain(EN.warnKey.en('A', 'B'));
    expect(html).toContain(EN.warnAnswer.en('The explanation names air.'));
    expect(html).toContain(EN.warnNumbers.en(EN.stem.en, '+2'));

    useQuestionChat.getState().accept(turn.id);
    const now = question(full.id) as McqQuestion;
    expect(now.blocks[0].kind === 'paragraph' && plain(now.blocks[0].text.en)).toBe('Which of the following 2 goods is a free good?');
    expect(now.blocks[1]).toEqual(picture);
    expect(now.answerIndex).toBe(0);
    expect(lastAi().outcome).toBe('accepted');
    useQuestionChat.getState().undo(lastAi().id);
    expect(useWorksheetStore.getState().worksheet.questions).toEqual(before.questions);
  });

  it('Change the focus: the box asks what to test instead and waits for it; leaving it goes back to a free request', async () => {
    const { full, client } = setup([rewriteReply([{ id: 'stem1', en: 'Which is a public good?' }], { summary: { en: 'Now on public goods.', zh: '' } })]);
    openQuestionChat(full.id, 'modify');
    useQuestionChat.getState().setQuick('focus');
    let html = renderPane();
    expect(html).toContain('data-quick-asking="focus"');
    expect(html).toContain(EN.focusLabel.en);
    expect(html).not.toContain('data-quick-actions');

    // Nothing to focus on yet: nothing is sent.
    useQuestionChat.getState().send();
    expect(client.requests).toHaveLength(0);

    useQuestionChat.getState().setQuick(null);
    expect(renderPane()).toContain('data-quick-actions');
    useQuestionChat.getState().setQuick('focus');
    await say('public goods instead of free goods');
    const payload = JSON.parse(client.requests[0].turns[0].content);
    expect(payload).toMatchObject({ task: 'focus', focus: 'public goods instead of free goods' });
    expect(client.requests[0].grounding?.query).toContain('public goods instead of free goods');
    expect(useQuestionChat.getState().quick).toBeNull();
    html = renderPane();
    expect(html).toContain('data-quick="focus"');
    expect(html).toContain('public goods instead of free goods');
    expect(lastAi().result).toMatchObject({ kind: 'proposal', proposal: { quick: 'focus' } });
  });

  it('pressing Reword again asks for a clearly different version, replacing the one waiting', async () => {
    const { full, client } = setup([rewriteReply([{ id: 'stem1', en: 'Which one is a free good?' }]), rewriteReply([{ id: 'stem1', en: 'Which of these is a free good?' }])]);
    openQuestionChat(full.id, 'modify');
    useQuestionChat.getState().reword();
    await settle();
    await settle();
    const first = lastAi();
    useQuestionChat.getState().reword();
    await settle();
    await settle();
    expect(JSON.parse(client.requests[1].turns[0].content).previous).toEqual([{ id: 'stem1', en: 'Which one is a free good?' }]);
    expect(aiTurns().find((t) => t.id === first.id)?.outcome).toBe('replaced');
  });

  it('a follow-up to a Reword is held to its number check, and history says it was a Reword', async () => {
    const { full, client } = setup([
      rewriteReply([{ id: 'stem1', en: 'Which one is a free good?' }]),
      JSON.stringify({ fields: [{ id: 'stem1', en: 'Which one of the 3 is a free good?', zh: '' }], answer: 'A', marks: [], summary: { en: 'Shorter.', zh: '' } }),
    ]);
    openQuestionChat(full.id, 'modify');
    useQuestionChat.getState().reword();
    await settle();
    await settle();
    await say('shorter please');
    expect(client.requests[1].system).toContain(MODIFY_MARKER);
    expect(JSON.parse(client.requests[1].turns[0].content).history[0].teacher).toMatch(/^Reword it/);
    const proposal = lastAi().result?.kind === 'proposal' ? lastAi().result : null;
    expect(proposal).toMatchObject({ proposal: { quick: 'reword', warnings: [expect.objectContaining({ code: 'numbers' })] } });
  });

  it('offered only while the next message edits words: not on an empty question, not while a Draft proposal waits', async () => {
    const { empty } = setup([MC_DRAFT]);
    openQuestionChat(empty.id, 'draft');
    expect(renderPane()).not.toContain('data-quick-actions');
    await say('demand for rice');
    expect(renderPane()).not.toContain('data-quick-actions');
    useQuestionChat.getState().reword();
    expect(aiTurns()).toHaveLength(1);
    // Accepted: the chat goes on as Modify, and the quick actions appear.
    useQuestionChat.getState().accept(lastAi().id);
    expect(renderPane()).toContain('data-quick-actions');
  });
});


describe('the question as the ✦ Write chat\'s target (k-0827 step 3)', () => {
  const MODIFY = JSON.stringify({ fields: [], answer: '', marks: [], summary: { en: 'No change needed.', zh: '' } });

  it('the composer\'s first chip is the question (Draft or Modify); its ✕ gives the chat back, the turns kept in the timeline without buttons', async () => {
    const { empty, client } = setup([MC_DRAFT]);
    openQuestionChat(empty.id, 'draft');
    let html = renderPane();
    expect(html).toContain(`data-question-target="${empty.id}"`);
    expect(html).toContain('data-target-mode="draft"');
    expect(html).toContain(EN.targetDraft.en('Question 2'));
    expect(html).toContain('data-draft-close');
    // ⚙'s one line: what Draft will use, none of it required.
    expect(html).toContain(`${EN.keyPointAiShort.en} · ${EN.levelSame.en}`);
    await say('demand for rice');
    expect(lastAi()).toMatchObject({ outcome: 'open' });
    useQuestionChat.getState().close();
    expect(useQuestionChat.getState().session).toBeNull();
    // Nothing written: the proposal is set aside, and the closed chat stays on screen.
    expect(plain((question(empty.id) as McqQuestion).options[0].text.en)).toBe('');
    const [past] = useQuestionChat.getState().past.slice(-1);
    expect(past).toMatchObject({ questionId: empty.id, opened: 'draft' });
    expect(past.turns.map((t) => (t.who === 'ai' ? t.outcome : t.text))).toEqual(['demand for rice', 'discarded']);
    html = renderToStaticMarkup(<QuestionThread session={past} current={false} />);
    expect(html).toContain('data-outcome="discarded"');
    expect(html).toContain('demand for rice');
    expect(html).not.toContain('data-chat-accept');
    expect(html).not.toContain('data-chat-discard');
    expect(html).not.toContain('data-chat-intro');
    expect(html).not.toContain('data-question-chat=');
    expect(client.requests).toHaveLength(1);
    // A chat closed with nothing said in it leaves nothing behind.
    const kept = useQuestionChat.getState().past.length;
    openQuestionChat(empty.id, 'draft');
    useQuestionChat.getState().close();
    expect(useQuestionChat.getState().past).toHaveLength(kept);
  });

  it('Modify offers Reword, Change the focus, Harder and Easier above the box; Harder sends its words as a Modify message and the box keeps what was typed', async () => {
    const { full, empty, client } = setup([MODIFY]);
    openQuestionChat(full.id, 'modify');
    const html = renderPane();
    expect(html).toContain(EN.targetModify.en('Question 1'));
    for (const quick of ['reword', 'focus', 'harder', 'easier']) expect(html).toContain(`data-quick="${quick}"`);
    // Modify takes no references or settings: those are Draft's.
    expect(html).not.toContain('data-draft-add-ref');
    expect(html).not.toContain('data-chat-settings');
    useQuestionChat.getState().setText('half typed');
    useQuestionChat.getState().send(EN.askHarder.en);
    await settle();
    await settle();
    expect(client.requests[0].system).toContain(MODIFY_MARKER);
    expect(JSON.parse(client.requests[0].turns[0].content).message).toBe(EN.askHarder.en);
    expect(useQuestionChat.getState().session!.turns[0]).toMatchObject({ who: 'teacher', text: EN.askHarder.en });
    expect(useQuestionChat.getState().text).toBe('half typed');
    // Not on an empty question: there is nothing to make harder yet.
    openQuestionChat(empty.id, 'draft');
    expect(renderPane()).not.toContain('data-quick-actions');
    useQuestionChat.getState().send(EN.askEasier.en);
    expect(client.requests).toHaveLength(1);
    expect(useQuestionChat.getState().session!.turns).toHaveLength(0);
  });

  it('another question selected on the page is a dashed chip, never swapped in quietly; its tap makes it the target', () => {
    const { full, empty } = setup([]);
    openQuestionChat(full.id, 'modify');
    useWorksheetStore.setState({ selectedQuestionId: empty.id });
    const html = renderPane();
    expect(html).toContain(`data-draft-other="${empty.id}"`);
    expect(html).toContain(EN.otherChip.en('Question 2'));
    expect(html).toContain(EN.draftThatOne.en('Question 2'));
    expect(useQuestionChat.getState().session!.questionId).toBe(full.id);
    // What the chip does: the empty one is drafted (it has no words to modify).
    openQuestionChat(empty.id, 'draft');
    expect(useQuestionChat.getState().session).toMatchObject({ questionId: empty.id, opened: 'draft' });
    expect(renderPane()).not.toContain('data-draft-other');
  });
});

describe('the parts picked and a proposal waiting (k-0964 B, I, the 18 Dec export)', () => {
  const STEM_AND_D = JSON.stringify({
    fields: [
      { id: 'stem1', en: 'Which is NOT a free good?', zh: '' },
      { id: 'D', en: 'A producer good.', zh: '' },
    ],
    answer: 'A',
    marks: [],
    summary: { en: 'Changed the stem and D.', zh: '' },
  });

  it('option D picked: the card shows D, and names the stem it left as it was; Accept writes D only', async () => {
    const { full } = setup([STEM_AND_D]);
    openQuestionChat(full.id, 'modify');
    useQuestionChat.getState().setText('change option D into a producer good');
    useQuestionChat.getState().send(undefined, { scope: { parts: ['options'], options: [3] } });
    await settle();
    await settle();
    const html = renderPane();
    expect(html).toContain('data-proposal-outside');
    expect(html).toContain(EN.outsideKept.en(EN.stem.en));
    useQuestionChat.getState().accept(lastAi().id);
    const now = question(full.id) as McqQuestion;
    expect(plain(now.options[3].text.en)).toBe('A producer good.');
    expect(now.blocks[0].kind === 'paragraph' && plain(now.blocks[0].text.en)).toBe('Which is a free good?');
  });

  it('a change still waiting is said where the teacher types, with Accept, so the same words aren\'t sent twice', async () => {
    const { full } = setup([STEM_AND_D]);
    openQuestionChat(full.id, 'modify');
    expect(renderPane()).not.toContain('data-proposal-waiting');
    await say('change option D into a producer good');
    const html = renderPane();
    expect(html).toContain('data-proposal-waiting');
    expect(html).toContain(EN.pendingLine.en(chatQuestionNow(full.id)!.where));
    expect(html).toContain('data-proposal-accept');
    expect(html).toContain('data-print-hide');
    useQuestionChat.getState().accept(lastAi().id);
    expect(lastAi().outcome).toBe('accepted');
    expect(renderPane()).not.toContain('data-proposal-waiting');
  });
});
