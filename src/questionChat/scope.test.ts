import '@/registry';
import { describe, expect, it } from 'vitest';
import { PRESETS } from '@/ai/providers';
import { createMcqQuestion, createParagraphBlock, createWorksheet } from '@/model/factories';
import { plain } from '@/model/text';
import type { BiText, McqQuestion, Worksheet } from '@/model/types';
import { scriptedClient } from '@/translate/testKit';
import { applyModify, modifyOnce, readChatQuestion, type ChatAsk, type ModifyProposal } from '.';
import { cuts, scoped } from './scope';

/**
 * Modify cut to the parts the teacher picked on the target chips (k-0964 B, the 18 Dec export:
 * "change option D only" came back with the stem and option A changed too). The model's reply is
 * cut on this computer; what it changed outside the parts is named, never applied.
 */

const bi = (en: string): BiText => ({ en: en ? [{ text: en }] : [], zh: [] });
const paperOf = (...questions: Worksheet['questions']): Worksheet => ({ ...createWorksheet(), questions });

function bottle(): McqQuestion {
  const base = createMcqQuestion();
  const options = ['Used plastic bottles collected for recycling.', 'Air in a classroom.', 'Sea water.', 'Sunlight.'];
  return {
    ...base,
    blocks: [createParagraphBlock(bi('Which of the following is an economic good?'))],
    options: base.options.map((o, i) => ({ ...o, text: bi(options[i]) })),
    answerIndex: 0,
    explanation: bi('People pay a cost to collect the bottles.'),
  };
}

/** The model changed everything: the stem, option A, option D, the explanation, and moved the key. */
const EVERYTHING = {
  fields: [
    { id: 'stem1', en: 'Which of the following is a free good?', zh: '' },
    { id: 'A', en: 'Used plastic bottles, discarded free of charge.', zh: '' },
    { id: 'D', en: 'A producer good used to make bottles.', zh: '' },
    { id: 'k1', en: 'D is a producer good, not a free good.', zh: '' },
  ],
  answer: 'B',
  marks: [],
  summary: { en: 'Changed the stem, A, D and the explanation.', zh: '' },
};

async function run(scope: ChatAsk['scope'], reply: object = EVERYTHING) {
  const q = bottle();
  const ws = paperOf(q);
  const cq = readChatQuestion(ws, q.id, 'en')!;
  const client = scriptedClient([JSON.stringify(reply)]);
  const deps = { client, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null };
  const result = await modifyOnce(cq.rewrite!, { message: 'change option D into a producer good', history: [], ...(scope ? { scope } : {}) }, deps, new AbortController().signal);
  return { ws, q, result, client };
}

describe('Modify cut to the parts picked', () => {
  it('no parts picked, or numbers / language / a figure / a table: nothing is cut', async () => {
    const { result } = await run(undefined);
    expect((result as { proposal: ModifyProposal }).proposal.changes.map((c) => c.key)).toEqual(['stem1', 'A', 'D', 'k1']);
    expect(cuts({ parts: [] })).toBe(false);
    for (const part of ['numbers', 'language', 'diagram', 'table'] as const) expect(cuts({ parts: ['options', part] }), part).toBe(false);
  });

  it('option D only: D, and the explanation and key that may follow it; the stem and option A are left as they were, and named', async () => {
    const { ws, q, result } = await run({ parts: ['options'], options: [3] });
    const proposal = (result as { proposal: ModifyProposal }).proposal;
    expect(proposal.changes.map((c) => c.key)).toEqual(['D', 'k1']);
    expect(proposal.answer).toEqual({ from: 'A', to: 'B' });
    expect(proposal.outside).toEqual([
      { kind: 'stem', label: 'Stem' },
      { kind: 'option', label: 'A' },
    ]);
    const now = applyModify(ws, proposal).worksheet.questions[0] as McqQuestion;
    expect(plain((now.blocks[0] as { text: BiText }).text.en)).toBe('Which of the following is an economic good?');
    expect(plain(now.options[0].text.en)).toBe(plain(q.options[0].text.en));
    expect(plain(now.options[3].text.en)).toBe('A producer good used to make bottles.');
  });

  it('the explanation only: the key stays where it was', async () => {
    const { result } = await run({ parts: ['explanation'] });
    const proposal = (result as { proposal: ModifyProposal }).proposal;
    expect(proposal.changes.map((c) => c.key)).toEqual(['k1']);
    expect(proposal.answer).toBeUndefined();
    expect(proposal.outside?.map((o) => o.label)).toEqual(['Stem', 'A', 'D', '']);
  });

  it('everything it changed outside the parts: nothing changes, and it says why', async () => {
    const onlyStem = { ...EVERYTHING, fields: [EVERYTHING.fields[0]], answer: 'A' };
    const { result } = await run({ parts: ['options'], options: [3] }, onlyStem);
    expect(result).toMatchObject({ kind: 'unchanged', outside: true });
  });

  it('a proposal inside the parts is untouched', async () => {
    const onlyD = { ...EVERYTHING, fields: [EVERYTHING.fields[2]], answer: 'A' };
    const { result } = await run({ parts: ['options'], options: [3] }, onlyD);
    const proposal = (result as { proposal: ModifyProposal }).proposal;
    expect(proposal.changes.map((c) => c.key)).toEqual(['D']);
    expect(proposal.outside).toBeUndefined();
    expect(scoped(proposal, { parts: ['options'], options: [3] })).toBe(proposal);
  });
});
