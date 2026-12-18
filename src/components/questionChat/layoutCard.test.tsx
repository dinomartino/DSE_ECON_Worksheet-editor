import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PRESETS } from '@/ai/providers';
import { createParagraphBlock, createWorksheet } from '@/model/factories';
import type { MarkScheme } from '@/model/markSchemeTypes';
import type { BiText, StructuredQuestion, Worksheet } from '@/model/types';
import { MODIFY_MARKER } from '@/questionChat';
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

/**
 * k-0970 (u-uepu): "Q6: make it (a) and (b) only" on a long question already on the paper is a
 * layout card made on the computer (no AI request, so it works with no AI set up), showing the
 * layout now and after Accept; nothing changes until Accept, which is one commit with Undo.
 */

const EN = QUESTION_CHAT_MESSAGES;
const bi = (en: string): BiText => ({ en: en ? [{ text: en }] : [], zh: [] });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const scheme = (id: string, ...marks: number[]): MarkScheme => ({ routes: [{ id: `r${id}`, groups: [{ id: `g${id}`, points: marks.map((m, i) => ({ id: `${id}${i}`, text: bi(`point ${id}${i}`), marks: m })) }] }] });

/** The teacher's Q6 (u-5btv): an empty (a) over (i) Define 'legal entity' and (ii) an advantage and a disadvantage. */
function q6(): StructuredQuestion {
  return {
    id: 'Q6',
    type: 'structured',
    blocks: [createParagraphBlock(bi('Mr Chan plans to set up a limited company.'))],
    parts: [
      {
        id: 'PA',
        blocks: [createParagraphBlock()],
        subParts: [
          { id: 'S1', blocks: [createParagraphBlock(bi("Define 'legal entity'."))], marks: 2, scheme: scheme('d', 1, 1), answerSpace: 3 },
          { id: 'S2', blocks: [createParagraphBlock(bi('Explain ONE advantage and ONE disadvantage of a limited company.'))], marks: 4, scheme: scheme('e', 2, 2), answerSpace: 6 },
        ],
      },
    ],
  };
}

function setup(questions: StructuredQuestion[] = [q6()], replies: string[] = []) {
  const ws: Worksheet = { ...createWorksheet(), questions };
  useWorksheetStore.getState().replaceWorksheet(ws);
  useWorksheetStore.setState({ mode: { ...useWorksheetStore.getState().mode, language: 'en', version: 'student' } });
  const client = scriptedClient(replies);
  const resolve = vi.fn(async () => ({ ok: true as const, deps: { client, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null } }));
  setQuestionChatEnv({ resolve });
  return { client, resolve };
}

const send = async (text: string) => {
  useQuestionChat.getState().setText(text);
  useQuestionChat.getState().send();
  await settle();
  await settle();
};
const renderPane = (): string => {
  const session = paneSessionFor(useQuestionChat.getState().session, useWorksheetStore.getState().worksheet.id);
  return session ? renderToStaticMarkup(<QuestionThread session={session} current />) : '';
};
const lastAi = () => (useQuestionChat.getState().session?.turns ?? []).filter((t) => t.who === 'ai').at(-1)!;
const q = (id = 'Q6') => useWorksheetStore.getState().worksheet.questions.find((x) => x.id === id) as StructuredQuestion;
const shape = (question: StructuredQuestion) => question.parts.map((p) => (p.subParts?.length ? `${p.id}[${p.subParts.map((s) => s.id).join(',')}]` : `${p.id}:${p.marks}`));

afterEach(() => {
  setQuestionChatEnv(null);
  useQuestionChat.getState().close();
});

describe("a paper LQ's layout from the chat (k-0970)", () => {
  it('"Q6: make it (a) and (b) only": a before/after card, no AI; Accept writes it, one Undo', async () => {
    const { resolve } = setup();
    openQuestionChat('Q6', 'modify');
    const before = JSON.stringify(q());
    await send('Q6: make it (a) and (b) only');
    expect(resolve).not.toHaveBeenCalled();
    expect(lastAi()).toMatchObject({ mode: 'layout', status: 'done', outcome: 'open' });
    // Nothing changes until Accept.
    expect(JSON.stringify(q())).toBe(before);
    const html = renderPane();
    expect(html).toContain('data-proposal="layout"');
    expect(html).toContain(EN.proposalLayout.en);
    expect(html).toContain(EN.layoutNow.en(6));
    expect(html).toContain(EN.layoutAfter.en(6));
    expect(html).toContain('(a)(i) 2 marks');
    expect(html).toContain('(b) 4 marks');
    expect(html).toContain('data-chat-accept');

    const depth = useWorksheetStore.getState().past.length;
    useQuestionChat.getState().accept(lastAi().id);
    expect(shape(q())).toEqual(['S1:2', 'S2:4']);
    expect(q().parts.map((p) => p.answerSpace)).toEqual([3, 6]);
    expect(useWorksheetStore.getState().past.length).toBe(depth + 1);
    expect(lastAi().outcome).toBe('accepted');
    useQuestionChat.getState().undo(lastAi().id);
    expect(JSON.stringify(q())).toBe(before);
    expect(lastAi().outcome).toBe('open');
  });

  it('a follow-up while the card waits is made on top of it, the card showing the whole change', async () => {
    setup();
    openQuestionChat('Q6', 'modify');
    await send('make it (a) and (b) only');
    const first = lastAi();
    await send('swap (a) and (b)');
    expect(useQuestionChat.getState().session!.turns.find((t) => t.id === first.id)).toMatchObject({ outcome: 'replaced' });
    const card = lastAi();
    expect(card.result).toMatchObject({ kind: 'proposal', proposal: { kind: 'layout' } });
    const result = card.result!;
    const proposal = result.kind === 'proposal' && result.proposal.kind === 'layout' ? result.proposal : undefined;
    expect(proposal!.before.map((i) => i.label)).toEqual(['(a)(i)', '(a)(ii)']);
    expect(proposal!.after.map((i) => `${i.label} ${i.marks}`)).toEqual(['(a) 4', '(b) 2']);
    useQuestionChat.getState().accept(card.id);
    expect(shape(q())).toEqual(['S2:4', 'S1:2']);
  });

  it('an edit made meanwhile makes the card stale: no Accept, nothing written over', async () => {
    setup();
    openQuestionChat('Q6', 'modify');
    await send('make it (a) and (b) only');
    useWorksheetStore.getState().commit((ws) => ({ ...ws, questions: ws.questions.map((x) => (x.id === 'Q6' ? { ...x, blocks: [createParagraphBlock(bi('Edited.'))] } : x)) }));
    expect(renderPane()).toContain('data-proposal-changed');
    useQuestionChat.getState().accept(lastAi().id);
    expect(lastAi().outcome).toBe('stale');
    expect(q().parts[0].subParts).toHaveLength(2);
  });

  it('one that cannot be made exactly says why, and changes nothing', async () => {
    const shared = q6();
    shared.parts[0] = { ...shared.parts[0], marks: 6, subParts: shared.parts[0].subParts!.map((s) => ({ ...s, marks: undefined })) };
    const { resolve } = setup([shared]);
    openQuestionChat('Q6', 'modify');
    await send('make it (a) and (b) only');
    expect(resolve).not.toHaveBeenCalled();
    expect(lastAi().result).toEqual({ kind: 'unchanged', summary: { en: EN.layoutCannotShared.en, zh: EN.layoutCannotShared.zh } });
    expect(renderPane()).toContain(EN.layoutCannotShared.en);
  });

  it('new marks stay Modify\'s, as before: it changes the marking points\' marks too', async () => {
    const MODIFY = JSON.stringify({ fields: [], answer: '', marks: [], summary: { en: 'Changed the marks.', zh: '' } });
    const { client } = setup([q6()], [MODIFY]);
    openQuestionChat('Q6', 'modify');
    await send('(a)(i) 3 marks, (a)(ii) 3');
    expect(client.requests).toHaveLength(1);
    expect(client.requests[0].system).toContain(MODIFY_MARKER);
  });

  it('a kept thread saves the card as its summary and layout, never the whole question', async () => {
    setup();
    openQuestionChat('Q6', 'modify');
    await send('make it (a) and (b) only');
    useQuestionChat.getState().accept(lastAi().id);
    const saved = savedTurns(useQuestionChat.getState().session!.turns).filter((t) => t.who === 'ai');
    expect(saved[0]).toMatchObject({ mode: 'modify', outcome: 'accepted', result: { kind: 'unchanged', layout: { after: [{ label: '(a)' }, { label: '(b)' }] } } });
    expect(JSON.stringify(saved)).not.toContain('"next"');
  });

  it('"split (b) into (i) and (ii)": the AI words the new tasks (one request), the card shows them; Accept writes it', async () => {
    const q7: StructuredQuestion = {
      id: 'Q7',
      type: 'structured',
      blocks: [createParagraphBlock(bi('A rent ceiling is set.'))],
      parts: [
        { id: 'PA', blocks: [createParagraphBlock(bi('Draw a diagram.'))], marks: 3 },
        { id: 'PB', blocks: [createParagraphBlock(bi('Explain the shortage and ONE effect on landlords.'))], marks: 4, scheme: scheme('b', 2, 2), answerSpace: 8 },
      ],
    };
    const SPLIT = JSON.stringify({
      lead: { en: '', zh: '' },
      tasks: [
        { text: { en: 'Explain why a shortage arises.', zh: '' }, marks: 2, points: ['p1'], answer: { en: '', zh: '' } },
        { text: { en: 'Explain ONE effect on landlords.', zh: '' }, marks: 2, points: ['p2'], answer: { en: '', zh: '' } },
      ],
      summary: { en: 'Split (b).', zh: '' },
    });
    const { client } = setup([q7], [SPLIT]);
    openQuestionChat('Q7', 'modify');
    await send('Q7: split (b) into (i) and (ii)');
    expect(client.requests).toHaveLength(1);
    expect(lastAi()).toMatchObject({ mode: 'layout', outcome: 'open' });
    expect(q('Q7').parts[1].subParts).toBeUndefined();
    const html = renderPane();
    expect(html).toContain('data-layout-wrote');
    expect(html).toContain('Explain why a shortage arises.');
    expect(html).toContain('(b)(ii) 2 marks');
    useQuestionChat.getState().accept(lastAi().id);
    expect(q('Q7').parts[1].subParts!.map((x) => [x.marks, x.answerSpace])).toEqual([
      [2, 4],
      [2, 4],
    ]);
  });
});
