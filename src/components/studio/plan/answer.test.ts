import '@/registry';
import { describe, expect, it } from 'vitest';
import { createMcqQuestion, createParagraphBlock, createWorksheet } from '@/model/factories';
import type { BiText, McqQuestion } from '@/model/types';
import { useWorksheetStore } from '@/store/worksheetStore';
import { studioDraft } from '@/questionStudio/fixtures';
import type { ChatDraft, LongChatDraft } from '../chat/chatTypes';
import { answerAbout, answerJob, longBrief, paperBrief, planOfAnswerRead } from './answer';
import type { DraftBrief, TurnRead } from '@/questionStudio/understand';
import type { Target } from './types';

/**
 * An answer about questions, nothing changed (k-0876 step 4): the paper's own questions go to
 * the answer read a draft's question already gets, in the same shape, by their page numbers.
 */

const bi = (en: string): BiText => ({ en: en ? [{ text: en }] : [], zh: [] });

function paper() {
  const base = createMcqQuestion();
  const full: McqQuestion = {
    ...base,
    blocks: [createParagraphBlock(bi('Which of the following is a free good?'))],
    options: base.options.map((o, i) => ({ ...o, text: bi(['Air in a city', 'Bottled water', 'Rice', 'Land'][i]) })),
    answerIndex: 0,
    explanation: bi('Air has no cost of production.'),
  };
  const empty = createMcqQuestion();
  const ws = { ...createWorksheet(), questions: [full, empty] };
  useWorksheetStore.getState().replaceWorksheet(ws);
  useWorksheetStore.setState({ mode: { ...useWorksheetStore.getState().mode, language: 'en' } });
  return { full, empty };
}

const q = (id: string, number: string): Target => ({ kind: 'question', questionId: id, number });

const pt = (en: string, marks: number, alternatives: string[] = []) => ({ text: { en, zh: '' }, marks, alternatives: alternatives.map((a) => ({ en: a, zh: '' })) });
const rules = (points: ReturnType<typeof pt>[], r: Partial<{ heading: string; each: number; take: number; max: number }> = {}) => ({
  heading: { en: r.heading ?? '', zh: '' },
  each: r.each ?? 0,
  take: r.take ?? 0,
  max: r.max ?? 0,
  points,
});
/** An LQ draft of the chat: a stem with a table row, a one-mark part, a part with two sub-parts, a four-mark part. */
const lqDraft = (): LongChatDraft => ({
  id: 'L',
  no: 4,
  keyPoints: ['C.ped'],
  sides: ['en'],
  examples: [],
  older: [],
  notes: [],
  state: 'open',
  turnId: 't',
  draft: {
    stem: { en: 'The table shows bus fares.\n| Year | 2023 | 2024 |', zh: '' },
    parts: [
      { text: { en: 'State one function of price.', zh: '' }, marks: 1, scheme: { groups: [rules([pt('Rationing', 1, ['allocating goods'])])] }, subParts: [] },
      {
        text: { en: 'Refer to the table.', zh: '' },
        marks: 0,
        scheme: { groups: [] },
        subParts: [
          { text: { en: 'Calculate the change in the fare.', zh: '' }, marks: 2, scheme: { groups: [rules([pt('12 − 10 = 2', 1), pt('$2', 1)])] } },
          { text: { en: 'Give two reasons for the rise.', zh: '' }, marks: 2, scheme: { groups: [rules([pt('Higher fuel cost', 1), pt('Higher wages', 1), pt('Higher rent', 1)], { heading: 'Possible reasons:', take: 2, each: 1 })] } },
        ],
      },
      { text: { en: 'Explain the effect on rides.', zh: '' }, marks: 4, scheme: { groups: [rules([pt('Higher price → lower quantity demanded', 2), pt('Movement along the demand curve', 2)], { max: 4 })] }, subParts: [] },
    ],
  },
});

describe('the paper\'s questions as the answer read sees them', () => {
  it('its words, options and key letter by its page number; the one asked about with its key and explanation', () => {
    const { full } = paper();
    const brief = paperBrief(full.id, 3, true)!;
    expect(brief).toMatchObject({ no: 3, stem: 'Which of the following is a free good?', options: ['Air in a city', 'Bottled water', 'Rice', 'Land'], answer: 'A', state: 'added', table: false, diagram: false });
    expect(brief.explanation).toContain('Air has no cost of production.');
    expect(paperBrief(full.id, 3, false)!.explanation).toBeUndefined();
  });

  it('an empty question is told as empty; a question no longer on the paper is left out', () => {
    const { empty } = paper();
    expect(paperBrief(empty.id, 2, true)).toMatchObject({ no: 2, stem: '', options: [], answer: '' });
    expect(paperBrief('gone', 9, true)).toBeNull();
  });

  it('several questions: the first is the one asked about; a draft under its page number; an LQ draft too (k-0906)', () => {
    const { full } = paper();
    const draft: ChatDraft = { id: 'd1', no: 1, entry: { draft: studioDraft('x'), request: { keyPoint: 'C.ped' } }, older: [], state: 'open' } as unknown as ChatDraft;
    const read = answerAbout([q(full.id, '1'), { kind: 'draft', draftId: 'd1', number: '16' }, { kind: 'longDraft', draftId: 'L', number: '17' }], { drafts: [draft], longDrafts: [lqDraft()] })!;
    expect(read.target).toBe(1);
    expect(read.about.map((b) => b.no)).toEqual([1, 16, 17]);
    expect(read.about[1].explanation).toBeUndefined();
    expect(read.about[2]).toMatchObject({ no: 17, long: true, options: [] });
    expect(read.about[2].explanation).toBeUndefined();
    // An LQ draft no longer in the chat is left out.
    expect(answerAbout([{ kind: 'longDraft', draftId: 'gone', number: '17' }], { drafts: [], longDrafts: [lqDraft()] })).toBeNull();
  });

  it('an LQ draft as the answer read sees it (k-0906): its case, each part and sub-part with its marks, and its marking scheme with the rules', () => {
    const brief = longBrief(lqDraft(), 17, true);
    expect(brief).toMatchObject({ no: 17, long: true, statements: [], options: [], answer: '', table: true, diagram: false, state: 'open' });
    expect(brief.stem).toBe(
      ['The table shows bus fares.', '| Year | 2023 | 2024 |', '(a) State one function of price. (1 mark)', '(b) Refer to the table.', '  (i) Calculate the change in the fare. (2 marks)', '  (ii) Give two reasons for the rise. (2 marks)', '(c) Explain the effect on rides. (4 marks)'].join('\n'),
    );
    expect(brief.explanation).toBe(
      [
        'Marking scheme:',
        '(a) (1 mark)',
        '  - Rationing / allocating goods (1)',
        '(b)(i) (2 marks)',
        '  - 12 − 10 = 2 (1)',
        '  - $2 (1)',
        '(b)(ii) (2 marks)',
        '  Possible reasons: [any 2; 1@]',
        '  - Higher fuel cost',
        '  - Higher wages',
        '  - Higher rent',
        '(c) (4 marks)',
        '  [max: 4]',
        '  - Higher price → lower quantity demanded (2)',
        '  - Movement along the demand curve (2)',
      ].join('\n'),
    );
    expect(longBrief(lqDraft(), 17, false).explanation).toBeUndefined();
    // A one-part LQ is the task under the stem: no letter. 中文 papers read the 中文 words.
    const one = longBrief({ ...lqDraft(), sides: ['zh'], draft: { stem: { en: '', zh: '個案' }, parts: [{ text: { en: '', zh: '解釋。' }, marks: 3, scheme: { groups: [] }, subParts: [] }] } }, 2, true);
    expect(one.stem).toBe('個案\n解釋。 (3 marks)');
  });

  it('an answer about an LQ draft is priced with room for a longer reply', () => {
    paper();
    const lq = answerJob([{ kind: 'longDraft', draftId: 'L', number: '17' }], { drafts: [], longDrafts: [lqDraft()] }, 'what would a full answer look like?')!;
    expect(lq.feature).toBe('studio.pick');
    const { full } = paper();
    const mc = answerJob([q(full.id, '1')], { drafts: [] }, 'why A?')!;
    expect(lq.outputTokens).toBeGreaterThan(mc.outputTokens);
  });

  it('what it costs: the answer read as it would be sent, billed as studio.pick', () => {
    const { full } = paper();
    const job = answerJob([q(full.id, '1')], { drafts: [] }, 'why A?')!;
    expect(job.feature).toBe('studio.pick');
    expect(job.inputTokens).toBeGreaterThan(300);
    expect(job.outputTokens).toBeGreaterThan(0);
    expect(answerJob([q('gone', '1')], { drafts: [] })).toBeNull();
  });
});

describe('an answer read that says the words want a change (k-0964)', () => {
  // The 18 Dec export: "Help me to modify the option D text too…" about Q16, read as an answer;
  // the answer read said edit, options and explanation.
  const brief = (no: number, long = false): DraftBrief => ({ no, stem: 'Used plastic bottles…', statements: [], options: ['a', 'b', 'c', 'd'], answer: 'C', table: false, diagram: false, state: 'added', ...(long ? { long: true } : {}) });
  const read = (over: Partial<TurnRead>): TurnRead => ({ intent: 'edit', drafts: [16], how: 'change', parts: ['options', 'explanation'], reply: '', ...over });
  const q16 = q('ZjEfO6L49l', '16');

  it('an edit: a change of the question it names, with the read\'s parts and how', () => {
    expect(planOfAnswerRead([q16], [brief(16)], read({}))).toEqual({ kind: 'change', target: q16, how: 'change', parts: ['options', 'explanation'] });
    expect(planOfAnswerRead([q16], [brief(16)], read({ how: 'harder', parts: [] }))).toEqual({ kind: 'change', target: q16, how: 'harder', parts: [] });
  });

  it('of several asked about, the one the read names; a number it doesn\'t know, the first', () => {
    const q3 = q('a', '3');
    const q4 = q('b', '4');
    expect(planOfAnswerRead([q3, q4], [brief(3), brief(4)], read({ drafts: [4] }))).toMatchObject({ kind: 'change', target: q4 });
    expect(planOfAnswerRead([q3, q4], [brief(3), brief(4)], read({ drafts: [9] }))).toMatchObject({ kind: 'change', target: q3 });
  });

  it('one more like it: a new question like that one, LQ for an LQ draft', () => {
    expect(planOfAnswerRead([q16], [brief(16)], read({ intent: 'another' }))).toEqual({ kind: 'new', qtype: 'mc', count: 1, like: q16 });
    const lq: Target = { kind: 'longDraft', draftId: 'L1', number: '5' };
    expect(planOfAnswerRead([lq], [brief(5, true)], read({ intent: 'another', drafts: [5] }))).toMatchObject({ kind: 'new', qtype: 'lq', like: lq });
  });

  it('an answer, a read unsure or none: no plan (the reply, or "no answer", stands)', () => {
    expect(planOfAnswerRead([q16], [brief(16)], read({ intent: 'ask', reply: 'Because…' }))).toBeUndefined();
    expect(planOfAnswerRead([q16], [brief(16)], read({ intent: 'unsure' }))).toBeUndefined();
    expect(planOfAnswerRead([q16], [brief(16)], undefined)).toBeUndefined();
    expect(planOfAnswerRead([], [], read({}))).toBeUndefined();
  });
});
