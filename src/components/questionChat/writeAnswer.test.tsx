import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PRESETS } from '@/ai/providers';
import type { CompletionRequest } from '@/ai/types';
import { cannedChatItems, chatPayloadOf, type ChatReplyItem } from '@/answers/testKit';
import { createMcqQuestion, createParagraphBlock, createPart, createStructuredQuestion, createWorksheet } from '@/model/factories';
import { plain } from '@/model/text';
import type { BiText, McqQuestion, StructuredQuestion, Worksheet } from '@/model/types';
import { MODIFY_MARKER } from '@/questionChat';
import { asksAboutLongAnswer, asksForAnswer, namesOption, refinesAnswer } from '@/questionChat/answer';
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
const { setQuestionChatEnv, useQuestionChat, openQuestionChat, paneSessionFor, savedTurns } = await import('./chatStore');
const { QuestionThread } = await import('@/components/studio/panel/QuestionThread');
const { AttachedQuestion } = await import('@/components/studio/panel/AttachedComposer');

/**
 * Write the answer (k-0971, u-sz5w): a question with no answer gets one from the ✦ Write chat,
 * by its button or in words ("write the answer for Q3", read as a change to the answer), as a
 * card the teacher accepts. Nothing is written before Accept, and an answer the teacher has is
 * never written over.
 */

const EN = QUESTION_CHAT_MESSAGES;
const bi = (en: string): BiText => ({ en: en ? [{ text: en }] : [], zh: [] });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** The answer chat's canned reply (`answers/testKit.ts`), with keyCheck on an MC. */
const answerReply = (keyCheck = '', tweak: (item: ChatReplyItem) => ChatReplyItem = (i) => i) => (req: CompletionRequest) =>
  JSON.stringify({ items: cannedChatItems(chatPayloadOf(req), (i) => tweak({ ...i, keyCheck: i.rationales.length ? keyCheck : '' })) });

function lq(): StructuredQuestion {
  return {
    ...createStructuredQuestion(),
    id: 'LQ',
    blocks: [createParagraphBlock(bi('A rent ceiling is set below the equilibrium rent.'))],
    parts: [
      { ...createPart(), id: 'PA', blocks: [createParagraphBlock(bi('Explain why a shortage arises.'))], marks: 3 },
      { ...createPart(), id: 'PB', blocks: [createParagraphBlock(bi('Explain ONE effect on landlords.'))], marks: 2 },
    ],
  };
}

function mc(): McqQuestion {
  const base = createMcqQuestion();
  return { ...base, id: 'MC', blocks: [createParagraphBlock(bi('Which is a public good?'))], options: base.options.map((o, i) => ({ ...o, text: bi(['Bread', 'Street lighting', 'A bus ride', 'Petrol'][i]) })), answerIndex: 1 };
}

function setup(replies: Array<string | ((req: CompletionRequest) => string)>, questions = [lq(), mc()]) {
  const ws: Worksheet = { ...createWorksheet(), questions };
  useWorksheetStore.getState().replaceWorksheet(ws);
  useWorksheetStore.setState({ mode: { ...useWorksheetStore.getState().mode, language: 'en', version: 'student' } });
  const client = scriptedClient(replies);
  setQuestionChatEnv({ resolve: async () => ({ ok: true, deps: { client, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null } }) });
  return { client };
}

function renderPane(): string {
  const session = paneSessionFor(useQuestionChat.getState().session, useWorksheetStore.getState().worksheet.id);
  if (!session) return '';
  return renderToStaticMarkup(
    <>
      <QuestionThread session={session} current />
      <AttachedQuestion session={session} onAddReference={() => {}} />
    </>,
  );
}

const lastAi = () => (useQuestionChat.getState().session?.turns ?? []).filter((t) => t.who === 'ai').at(-1)!;
const question = <T,>(id: string) => useWorksheetStore.getState().worksheet.questions.find((q) => q.id === id) as T;
const sendScoped = async (text: string, parts: Array<'answer' | 'explanation' | 'options'>) => {
  useQuestionChat.getState().setText(text);
  useQuestionChat.getState().send(undefined, { scope: { parts } });
  await settle();
  await settle();
};

afterEach(() => {
  setQuestionChatEnv(null);
  useQuestionChat.getState().close();
});

describe('reading a request for the answer', () => {
  it('an option named by its letter is a key to move, never this; a leading article is not a letter', () => {
    expect(namesOption('make B the answer for Q1')).toBe(true);
    expect(namesOption('第1題答案係C')).toBe(true);
    expect(namesOption('write the answer for Q1')).toBe(false);
    expect(namesOption('A model answer for Q3, please')).toBe(false);
    expect(namesOption('Make A the answer')).toBe(true);
  });

  it('the answer or explanation named alone, or (no part named) words asking for one', () => {
    expect(asksForAnswer({ message: 'write the answer for Q3', scope: { parts: ['answer'] } }, false)).toBe(true);
    expect(asksForAnswer({ message: '幫第1題寫答案', scope: { parts: ['answer'] } }, true)).toBe(true);
    expect(asksForAnswer({ message: 'make B the answer', scope: { parts: ['answer'] } }, true)).toBe(false);
    expect(asksForAnswer({ message: 'change the stem and the answer', scope: { parts: ['stem', 'answer'] } }, false)).toBe(false);
    expect(asksForAnswer({ message: 'give Q3 a marking scheme' }, false)).toBe(true);
    expect(asksForAnswer({ message: '幫Q4寫評分準則' }, false)).toBe(true);
    expect(asksForAnswer({ message: 'make it harder' }, false)).toBe(false);
    expect(refinesAnswer(undefined, 'shorter, please', false)).toBe(true);
    expect(refinesAnswer({ parts: ['options'] }, 'change option C', true)).toBe(false);
  });
});

describe('Write the answer', () => {
  it('the button: offered on a question with no answer; a card first, nothing written; Accept writes it, shows the teacher version, one Undo', async () => {
    const { client } = setup([answerReply()]);
    openQuestionChat('LQ', 'modify');
    let html = renderPane();
    expect(html).toContain(`✦ ${EN.quickAnswer.en}`);
    useQuestionChat.getState().writeAnswer();
    await settle();
    await settle();
    expect(client.requests).toHaveLength(1);
    expect(client.requests[0].feature).toBe('answers');
    expect(lastAi()).toMatchObject({ mode: 'answer', outcome: 'open' });
    // Nothing written yet.
    expect(question<StructuredQuestion>('LQ').parts.every((p) => !p.answer && !p.scheme)).toBe(true);
    html = renderPane();
    expect(html).toContain('data-proposal="answer"');
    expect(html).toContain(EN.proposalAnswer.en);
    expect(html).toContain('Answer (a)');
    expect(html).toContain('data-answer-points="3"');
    expect(html).toContain(EN.answerAfterAccept.en);
    expect(html).toContain(EN.askAnswer.en);

    const depth = useWorksheetStore.getState().past.length;
    useQuestionChat.getState().accept(lastAi().id);
    const parts = question<StructuredQuestion>('LQ').parts;
    expect(parts.map((p) => plain(p.answer!.en))).toEqual(['Answer (a)', 'Answer (b)']);
    expect(useWorksheetStore.getState().mode.version).toBe('teacher');
    expect(useWorksheetStore.getState().past.length).toBe(depth + 1);
    // Every answer there now: the button goes.
    expect(renderPane()).not.toContain(`✦ ${EN.quickAnswer.en}`);
    useQuestionChat.getState().undo(lastAi().id);
    expect(question<StructuredQuestion>('LQ').parts.every((p) => !p.answer)).toBe(true);
  });

  it('in words: "write the answer for Q1" (the ✦ chat\'s change to the answer) writes the answer, not a Modify', async () => {
    const { client } = setup([answerReply()]);
    openQuestionChat('LQ', 'modify');
    await sendScoped('write the answer for Q1', ['answer']);
    expect(client.requests[0].system).not.toContain(MODIFY_MARKER);
    expect(JSON.parse(client.requests[0].turns[0].content).request).toBe('write the answer for Q1');
    expect(lastAi()).toMatchObject({ mode: 'answer', outcome: 'open' });
  });

  it('an MC: its explanation, the key kept; the AI reading another key says so on the card', async () => {
    setup([answerReply('C')]);
    openQuestionChat('MC', 'modify');
    await sendScoped('幫第2題寫答案', ['answer']);
    const html = renderPane();
    expect(html).toContain('data-answer-key-check="C"');
    expect(html).toContain(EN.answerKeyCheck.en('B', 'C'));
    useQuestionChat.getState().accept(lastAi().id);
    const q = question<McqQuestion>('MC');
    expect(plain(q.explanation!.en)).toBe('Why B.');
    expect(q.answerIndex).toBe(1);
  });

  it('"make B the answer" on an MC with no explanation is a key change for Modify', async () => {
    const MODIFY = JSON.stringify({ fields: [], answer: 'C', marks: [], summary: { en: 'Moved the key.', zh: '' } });
    const { client } = setup([MODIFY]);
    openQuestionChat('MC', 'modify');
    await sendScoped('make C the answer', ['answer']);
    expect(client.requests[0].system).toContain(MODIFY_MARKER);
  });

  it('never over an answer: a question with every answer gets no button, and a request about it only changes what the teacher asks, on a card; a part answered after the card makes it stale', async () => {
    const answered = lq();
    answered.parts = answered.parts.map((p) => ({ ...p, answer: bi('Mine.'), scheme: { routes: [{ id: 'r', groups: [{ id: 'g', points: [{ id: `p${p.id}`, text: bi('Mine'), marks: p.marks }] }] }] } }));
    // u-ud5k: a long question's answer is changed by the answer engine (its scheme's layout too); the reply changes nothing here.
    const first = setup([answerReply('', (i) => ({ ...i, change: false }))], [answered]);
    openQuestionChat('LQ', 'modify');
    expect(renderPane()).not.toContain(`✦ ${EN.quickAnswer.en}`);
    await sendScoped('write the answer for Q1', ['answer']);
    expect(first.client.requests[0].system).not.toContain(MODIFY_MARKER);
    expect(JSON.parse(first.client.requests[0].turns[0].content).mode).toBe('change');
    expect(lastAi()).toMatchObject({ mode: 'answer', status: 'done', result: { kind: 'unchanged', summary: { en: EN.answerNoChange.en } } });
    expect(question<StructuredQuestion>('LQ').parts.map((p) => plain(p.answer!.en))).toEqual(['Mine.', 'Mine.']);
    useQuestionChat.getState().close();

    setup([answerReply()]);
    openQuestionChat('LQ', 'modify');
    useQuestionChat.getState().writeAnswer();
    await settle();
    await settle();
    // The teacher types (a)'s answer meanwhile.
    useWorksheetStore.getState().commit((ws) => ({ ...ws, questions: ws.questions.map((q) => (q.id === 'LQ' ? { ...(q as StructuredQuestion), parts: (q as StructuredQuestion).parts.map((p, i) => (i === 0 ? { ...p, answer: bi('Typed by me.') } : p)) } : q)) }));
    expect(renderPane()).toContain('data-proposal-changed');
    useQuestionChat.getState().accept(lastAi().id);
    expect(lastAi().outcome).toBe('stale');
    const parts = question<StructuredQuestion>('LQ').parts;
    expect(plain(parts[0].answer!.en)).toBe('Typed by me.');
    expect(parts[1].answer).toBeUndefined();
  });

  it('a follow-up while the card waits refines it, with what it said', async () => {
    const { client } = setup([answerReply(), answerReply()]);
    openQuestionChat('LQ', 'modify');
    useQuestionChat.getState().writeAnswer();
    await settle();
    await settle();
    const first = lastAi();
    await sendScoped('make (a) shorter', []);
    expect(client.requests).toHaveLength(2);
    const items = JSON.parse(client.requests[1].turns[0].content).questions[0].items;
    expect(items[0].previous.answerEn).toBe('Answer (a)');
    expect(useQuestionChat.getState().session!.turns.find((t) => t.id === first.id)).toMatchObject({ outcome: 'replaced' });
    expect(lastAi()).toMatchObject({ mode: 'answer', outcome: 'open' });
  });

  it('a long question on a key point follows real HKEAA schemes on it, never itself', async () => {
    const tagged = { ...lq(), tags: ['C.intervention'] };
    const { client } = setup([answerReply()], [tagged]);
    const asked: unknown[] = [];
    const example = {
      id: 'DSE2016/P2/Q9',
      from: 'bank',
      label: 'DSE2016/P2/Q9',
      marks: 4,
      question: { ...createStructuredQuestion(), blocks: [createParagraphBlock(bi('Rent control in a city.'))], parts: [{ ...createPart(), blocks: [createParagraphBlock(bi('Explain ONE problem.'))], marks: 4, scheme: { routes: [{ id: 'r', groups: [{ id: 'g', points: [{ id: 'x', text: bi('Shortage arises'), marks: 2 }, { id: 'y', text: bi('Black market'), marks: 2 }] }] }] } }] },
    };
    setQuestionChatEnv({
      resolve: async () => ({ ok: true, deps: { client, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null } }),
      examples: async (keyPoints, marks, opts) => {
        asked.push({ keyPoints, marks, exclude: [...opts.exclude] });
        return [example as never];
      },
    });
    openQuestionChat('LQ', 'modify');
    useQuestionChat.getState().writeAnswer();
    await settle();
    await settle();
    await settle();
    const ws = useWorksheetStore.getState().worksheet;
    expect(asked).toEqual([{ keyPoints: ['C.intervention'], marks: 5, exclude: [`mine:${ws.id}/LQ`] }]);
    const sent = JSON.parse(client.requests[0].turns[0].content);
    expect(sent.examples).toEqual([{ source: 'DSE2016/P2/Q9', marks: 4, en: expect.stringContaining('Black market') }]);
    expect(lastAi()).toMatchObject({ followed: ['DSE2016/P2/Q9'] });
    expect(renderPane()).toContain(EN.answerFollowed.en('DSE2016/P2/Q9'));
  });

  it('kept in the timeline as a reply every build can show: the summary, and the card read only', async () => {
    setup([answerReply()]);
    openQuestionChat('LQ', 'modify');
    useQuestionChat.getState().writeAnswer();
    await settle();
    await settle();
    const saved = savedTurns(useQuestionChat.getState().session!.turns);
    const ai = saved.find((t) => t.who === 'ai')!;
    expect(ai.who === 'ai' && ai.result).toMatchObject({ kind: 'unchanged', summary: { en: EN.answerSummaryScheme.en }, answered: { kept: [] } });
    // JSON-safe: no plan, no stale guards.
    const json = JSON.parse(JSON.stringify(saved));
    const html = renderToStaticMarkup(<QuestionThread session={{ ...useQuestionChat.getState().session!, turns: json }} current={false} />);
    expect(html).toContain('data-answer-kept-card');
    expect(html).toContain('Answer (a)');
    expect(html).not.toContain('data-chat-accept');
  });
});

/** Q5 of the review export (u-ud5k) after Write the answer: (a) 2 marks, (b) 4 marks, flat schemes. */
function answeredLq(): StructuredQuestion {
  const flat = (id: string, points: Array<[string, number]>) => ({ routes: [{ id: `r${id}`, groups: [{ id: `g${id}`, points: points.map(([text, marks], i) => ({ id: `${id}${i}`, text: bi(text), marks })) }] }] });
  return {
    ...createStructuredQuestion(),
    id: 'Q5',
    blocks: [createParagraphBlock(bi('Mr. Lee and his business partner jointly operate a coffee shop as a private limited company.'))],
    parts: [
      { ...createPart(), id: 'PA', blocks: [createParagraphBlock(bi("Define 'legal entity'."))], marks: 2, answer: bi('A separate legal status.'), scheme: flat('a', [['Separate legal status', 1], ['Can sue and be sued', 1]]) },
      { ...createPart(), id: 'PB', blocks: [createParagraphBlock(bi('Give ONE advantage and ONE disadvantage of a private limited company instead of a partnership.'))], marks: 4, answer: bi('Advantage: limited liability. Disadvantage: complicated setup.'), scheme: flat('b', [['Advantage: limited liability', 2], ['Disadvantage: complicated setup', 2]]) },
    ],
  };
}

const pt = (en: string, marks: number) => ({ en, zh: '', marks, alternatives: [] as Array<{ en: string; zh: string }> });
const PROSE = 'One advantage is limited liability: the owners lose at most what they invested.\nOne disadvantage is a more complicated and costly setup.';
const grouped = (item: ChatReplyItem): ChatReplyItem =>
  item.key !== 'a2'
    ? { ...item, change: false }
    : {
        ...item,
        answerEn: PROSE,
        scheme: {
          routes: [{
            groups: [
              { heading: { en: 'Advantage:', zh: '' }, each: 0, take: 1, firstOnly: false, max: 2, points: [pt('Limited liability', 2), pt('Easier to raise capital', 2), { ...pt('Continuity', 2), alternatives: [{ en: 'Perpetual succession', zh: '' }] }] },
              { heading: { en: 'Disadvantage:', zh: '' }, each: 0, take: 1, firstOnly: false, max: 2, points: [pt('Complicated and costly setup', 2), pt('Accounts must be audited', 2)] },
            ],
          }],
        },
      };

describe('changing a long question\'s answer and its scheme\'s layout (u-ud5k)', () => {
  it('a request about a long question\'s answer or scheme, options and statements aside (a long question has none)', () => {
    expect(asksAboutLongAnswer({ message: 'Modify the answer of Part B.', scope: { parts: ['options', 'answer', 'explanation'] } })).toBe(true);
    expect(asksAboutLongAnswer({ message: 'make (b) any ONE of several advantages, max 2 each', scope: { parts: [] } })).toBe(true);
    expect(asksAboutLongAnswer({ message: 'make it harder', scope: { parts: [] } })).toBe(false);
    expect(asksAboutLongAnswer({ message: 'Give (b) a marking scheme with several possible answers' })).toBe(true);
    expect(asksAboutLongAnswer({ message: '(b) 的評分準則要有多個答案' })).toBe(true);
    expect(asksAboutLongAnswer({ message: 'change the stem', scope: { parts: ['stem', 'answer'] } })).toBe(false);
    expect(asksAboutLongAnswer({ message: 'swap option C', scope: { parts: ['options'] } })).toBe(false);
    expect(refinesAnswer({ parts: ['options', 'answer'] }, 'more options for (b)', false)).toBe(true);
  });

  it('the review export\'s request: a before-and-after card with the new groups; Accept replaces (b) only, in the teacher version; one Undo restores it', async () => {
    const { client } = setup([answerReply('', grouped)], [answeredLq()]);
    openQuestionChat('Q5', 'modify');
    // The teacher's own words in the export (dictated).
    await sendScoped(
      'Modify the answer of Part B. The explanation for limited liability should be the loss of the owner is confined to the amount of their initial investment in the company. And make the answer to be given a pawn. Yeah, with several different options, maximum at 2 marks for each. Yeah, so you should also give more possible answer to that.',
      ['options', 'answer', 'explanation'],
    );
    expect(client.requests).toHaveLength(1);
    expect(client.requests[0].system).not.toContain(MODIFY_MARKER);
    const sent = JSON.parse(client.requests[0].turns[0].content);
    expect(sent.mode).toBe('change');
    expect(sent.questions[0].items[1].current.scheme.routes[0].groups[0].points).toHaveLength(2);
    expect(lastAi()).toMatchObject({ mode: 'answer', outcome: 'open' });
    // Nothing changed yet.
    expect(plain(question<StructuredQuestion>('Q5').parts[1].answer!.en)).toBe('Advantage: limited liability. Disadvantage: complicated setup.');

    const html = renderPane();
    expect(html).toContain(EN.proposalAnswerChange.en);
    expect(html).toContain(EN.answerSummaryChangeScheme.en);
    expect(html).toContain('data-answer-before');
    expect(html).toContain('data-answer-before-after');
    expect(html).toContain('data-scheme-group="3"');
    expect(html).toContain('data-scheme-group="2"');
    expect(html).toContain('data-scheme-take="1"');
    expect(html).toContain('Any ONE of the following:');
    expect(html).toContain('max: 2');
    expect(html).toContain('Advantage:');
    expect(html).toContain('Perpetual succession');
    expect(html).toContain('data-scheme-alternative');
    expect(html).toContain('data-scheme-total="4"');
    expect(html).toContain(EN.answerAfterAcceptChange.en);
    // (a) was not changed: not on the card.
    expect(html).toContain('data-answer-preview="1"');

    const depth = useWorksheetStore.getState().past.length;
    useQuestionChat.getState().accept(lastAi().id);
    const [pa, pb] = question<StructuredQuestion>('Q5').parts;
    expect(plain(pa.answer!.en)).toBe('A separate legal status.');
    expect(plain(pb.answer!.en)).toBe(PROSE);
    expect(pb.scheme!.routes[0].groups.map((g) => [g.take, g.max, g.points.length])).toEqual([[1, 2, 3], [1, 2, 2]]);
    expect(useWorksheetStore.getState().mode.version).toBe('teacher');
    expect(useWorksheetStore.getState().past.length).toBe(depth + 1);
    useQuestionChat.getState().undo(lastAi().id);
    const back = question<StructuredQuestion>('Q5').parts[1];
    expect(plain(back.answer!.en)).toBe('Advantage: limited liability. Disadvantage: complicated setup.');
    expect(back.scheme!.routes[0].groups).toHaveLength(1);
  });

  it('a follow-up while the change card waits refines it: what the card said, and what the part has', async () => {
    const { client } = setup([answerReply('', grouped), answerReply('', grouped)], [answeredLq()]);
    openQuestionChat('Q5', 'modify');
    await sendScoped('Modify the answer of Part B: several options, max 2 each.', ['answer']);
    await sendScoped('Add one more disadvantage.', []);
    expect(client.requests).toHaveLength(2);
    const sent = JSON.parse(client.requests[1].turns[0].content);
    expect(sent.mode).toBe('change');
    expect(sent.questions[0].items[1].previous.scheme.routes[0].groups.map((g: { points: unknown[] }) => g.points.length)).toEqual([3, 2]);
    expect(sent.questions[0].items[1].current.scheme.routes[0].groups).toHaveLength(1);
  });

  it('a part whose scheme has levels goes to Modify, as before', async () => {
    const locked = answeredLq();
    locked.parts[1] = { ...locked.parts[1], scheme: { ...locked.parts[1].scheme!, levels: [{ id: 'L1', min: 1, max: 4, descriptor: bi('Clear') }] } };
    const MODIFY = JSON.stringify({ fields: [], answer: '', marks: [], summary: { en: 'No change needed.', zh: '' } });
    const { client } = setup([MODIFY], [locked]);
    openQuestionChat('Q5', 'modify');
    await sendScoped('Modify the answer of Part B.', ['answer']);
    expect(client.requests[0].system).toContain(MODIFY_MARKER);
  });

  it('an MC with its explanation: a change to it stays with Modify', async () => {
    const explained = { ...mc(), explanation: bi('Non-rival.') };
    const MODIFY = JSON.stringify({ fields: [], answer: '', marks: [], summary: { en: 'No change needed.', zh: '' } });
    const { client } = setup([MODIFY], [explained]);
    openQuestionChat('MC', 'modify');
    await sendScoped('make the explanation shorter', ['explanation']);
    expect(client.requests[0].system).toContain(MODIFY_MARKER);
  });
});
