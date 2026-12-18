import '@/registry';
import { describe, expect, it } from 'vitest';
import { PRESETS } from '@/ai/providers';
import { DSE_STYLE_MARKER } from '@/dseStyle';
import { createImageBlock, createMcqQuestion, createParagraphBlock, createPart, createStructuredQuestion, createSubPart, createWorksheet } from '@/model/factories';
import { createMarkGroup, createMarkPoint, createMarkRoute } from '@/model/markScheme';
import type { MarkScheme } from '@/model/markSchemeTypes';
import { plain } from '@/model/text';
import type { BiText, McqQuestion, StructuredQuestion, Worksheet } from '@/model/types';
import { applyMarks, markChanges, marksOf } from '@/rewrite/marks';
import { scriptedClient } from '@/translate/testKit';
import { applyDraft, applyModify, baselineOf, draftOnce, DRAFT_MARKER, modifyOnce, MODIFY_MARKER, readChatQuestion, type ChatAsk, type DraftProposal, type ModifyProposal } from '.';

/**
 * ✦ Draft / Modify this question's engine (u-x2xl, u-qjry), on invented questions with scripted
 * AI replies: what a question reads as, the two requests, the checks a draft must pass, and
 * accepting in place (same id, same place, figures kept, guarded against later edits), for MC
 * and long questions, marks included.
 */

const bi = (en: string, zh = ''): BiText => ({ en: en ? [{ text: en }] : [], zh: zh ? [{ text: zh }] : [] });
const ask = (message: string, history: ChatAsk['history'] = []): ChatAsk => ({ message, history });
const deps = (replies: string[]) => {
  const client = scriptedClient(replies);
  return { client, deps: { client, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null } };
};
const setting = { paper: 'classroom worksheet', marks: { min: 3, max: 6 } };
const payload = (client: ReturnType<typeof scriptedClient>, i = 0) => JSON.parse(client.requests[i].turns[0].content);

function mc(stem: string, options: string[], explanation?: string): McqQuestion {
  const base = createMcqQuestion();
  return {
    ...base,
    blocks: [createParagraphBlock(bi(stem))],
    options: base.options.map((o, i) => ({ ...o, text: bi(options[i] ?? '') })),
    answerIndex: 0,
    ...(explanation ? { explanation: bi(explanation) } : {}),
  };
}

const scheme = (...marks: number[]): MarkScheme => ({
  routes: [{ ...createMarkRoute(), groups: [createMarkGroup(marks.map((n, i) => ({ ...createMarkPoint(n), text: bi(`Point ${i + 1}`) })))] }],
});

function lq(): StructuredQuestion {
  return {
    ...createStructuredQuestion(),
    blocks: [createParagraphBlock(bi('The government imposes a rent ceiling.'))],
    parts: [
      { ...createPart(), blocks: [createParagraphBlock(bi('Explain why a shortage arises.'))], marks: 2, answer: bi('Qd exceeds Qs.'), scheme: scheme(1, 1) },
      { ...createPart(), blocks: [createParagraphBlock(bi('Explain ONE effect on landlords.'))], marks: 2 },
    ],
  };
}

const paperOf = (...questions: Worksheet['questions']): Worksheet => ({ ...createWorksheet(), questions });

const MC_DRAFT = {
  stem: { en: 'Which of the following will raise the demand for rice?', zh: '' },
  statements: [],
  options: [{ en: 'A rise in income.', zh: '' }, { en: 'A fall in the price of rice.', zh: '' }, { en: 'A rise in the cost of rice.', zh: '' }, { en: 'A subsidy to farmers.', zh: '' }],
  answer: 0,
  explanation: { en: 'Rice is a normal good.', zh: '' },
  parts: [],
  summary: { en: 'Wrote a demand question.', zh: '擬寫了需求題。' },
};

describe('the question as a chat reads it', () => {
  it('an empty question has nothing to modify; a written one offers its key too', () => {
    const empty = createMcqQuestion();
    const full = mc('Which is a free good?', ['Air', 'Water', 'Rice', 'Land'], 'Air has no cost.');
    const ws = paperOf(empty, full);
    const a = readChatQuestion(ws, empty.id, 'en')!;
    expect(a).toMatchObject({ mc: true, where: 'Question 1', paperSides: ['en'], rewrite: null, printedChars: 0, figures: 0 });
    const b = readChatQuestion(ws, full.id, 'bilingual')!;
    expect(b.paperSides).toEqual(['en', 'zh']);
    expect(b.rewrite!.fields.map((f) => f.kind)).toEqual(['stem', 'option', 'option', 'option', 'option', 'key']);
    expect(b.rewrite!.fields.at(-1)).toMatchObject({ slotKind: 'explanation' });
    expect(b.rewrite!.key).toEqual([]);
    expect(readChatQuestion(ws, 'nope', 'en')).toBeNull();
  });
});

describe('Draft', () => {
  it('writes an MC question from the message, the paper’s languages and the teacher’s notes', async () => {
    const q = { ...createMcqQuestion(), blocks: [createParagraphBlock(bi('demand for rice'))] };
    const cq = readChatQuestion(paperOf(q), q.id, 'en')!;
    const { client, deps: d } = deps([JSON.stringify(MC_DRAFT)]);
    const result = await draftOnce(cq, ask('A question on demand shifters'), setting, d, new AbortController().signal);
    expect(result.kind).toBe('proposal');
    const req = client.requests[0];
    expect(req.system).toContain(DSE_STYLE_MARKER);
    expect(req.system).toContain(DRAFT_MARKER);
    expect(req.feature).toBe('rewrite');
    expect(payload(client)).toMatchObject({ task: 'draft', type: 'mc', languages: ['en'], message: 'A question on demand shifters', notes: [{ where: 'Stem', en: 'demand for rice' }] });
  });

  it('sends the ✦ Write tab’s settings as "brief", only what says something; none without them (u-cq0j)', async () => {
    const q = createMcqQuestion();
    const cq = readChatQuestion(paperOf(q), q.id, 'bilingual')!;
    const plainRun = deps([JSON.stringify(MC_DRAFT)]);
    await draftOnce(cq, ask('demand'), setting, plainRun.deps, new AbortController().signal);
    expect(payload(plainRun.client)).not.toHaveProperty('brief');

    const { client, deps: d } = deps([JSON.stringify(MC_DRAFT)]);
    const brief = { level: 'same' as const, form: 'any' as const, marks: 9, references: [{ label: 'DSE2019/P1/Q12', text: { en: 'Which…\nKey: B', zh: '下列…' } }] };
    await draftOnce(cq, ask(''), { ...setting, brief }, d, new AbortController().signal);
    // MC: no marks; "same" and "any" say nothing. A reference says its kind (u-hojd; none given = an MC).
    expect(payload(client).brief).toEqual({ references: [{ label: 'DSE2019/P1/Q12', kind: 'mc', en: 'Which…\nKey: B', zh: '下列…' }] });
    expect(payload(client).message).toBe('');
    expect(client.requests[0].system).toContain('"brief", when present');
  });

  it('mixed references (u-hojd): an MC and a long question go in their own shapes, each with its kind, and the rules say what the other kind is for', async () => {
    const q = createMcqQuestion();
    const cq = readChatQuestion(paperOf(q), q.id, 'bilingual')!;
    const { client, deps: d } = deps([JSON.stringify(MC_DRAFT)]);
    const references = [
      { label: 'DSE2019/P1/Q12', kind: 'mc' as const, text: { en: 'Which…\nA. x\nB. y\nKey: B' } },
      { label: 'DSE2018/P2/Q5', kind: 'lq' as const, text: { en: 'A tax on rice.\n(a) Explain … (2 marks)\nMarking scheme: …' } },
    ];
    await draftOnce(cq, ask(''), { ...setting, brief: { level: 'same', form: 'any', references } }, d, new AbortController().signal);
    expect(payload(client).brief.references).toEqual([
      { label: 'DSE2019/P1/Q12', kind: 'mc', en: 'Which…\nA. x\nB. y\nKey: B' },
      { label: 'DSE2018/P2/Q5', kind: 'lq', en: 'A tax on rice.\n(a) Explain … (2 marks)\nMarking scheme: …' },
    ]);
    expect(client.requests[0].system).toContain('one of the other kind (an MC for a long question, a long question for an MC) shows the idea, the context and the data to test, while this question keeps its own kind and shape');
  });

  describe('LQ size (u-28of)', () => {
    const short = {
      stem: { en: 'The government sets a maximum rent. Explain one effect on the quantity of flats rented.', zh: '' },
      statements: [],
      options: [],
      answer: 0,
      explanation: { en: '', zh: '' },
      parts: [{ stem: { en: 'Explain one effect.', zh: '' }, marks: 3, answer: { en: 'Shortage.', zh: '' }, points: [{ text: { en: 'Shortage', zh: '' }, marks: 3 }] }],
      summary: { en: 'Short.', zh: '短題。' },
    };
    const paper2 = { paper: 'HKDSE Economics Paper 2', marks: { min: 8, max: 12 } };

    it('a picked LQ of 2–3 marks sets the size when ⚙ is Any: the brief says "2–3" and one part, the paper\'s usual 8–12 is not sent, and a 3-mark draft is not flagged', async () => {
      const q = createStructuredQuestion();
      const cq = readChatQuestion(paperOf(q), q.id, 'en')!;
      const { client, deps: d } = deps([JSON.stringify(short)]);
      const references = [{ label: 'My mock · Q2', kind: 'lq' as const, marks: 2, parts: 1, text: { en: 'A tax on rice. Explain one effect. Marking scheme: …' } }];
      const brief = { level: 'same' as const, form: 'any' as const, references, size: { marks: { min: 2, max: 3 }, parts: { min: 1, max: 1 } } };
      await draftOnce(cq, ask(''), { ...paper2, brief }, d, new AbortController().signal);
      const sent = payload(client);
      expect(sent.marks).toBeUndefined();
      expect(sent.brief).toMatchObject({ marks: '2–3', parts: 1 });
      expect(sent.brief.references[0]).toMatchObject({ kind: 'lq', marks: 2, parts: 1 });
      expect(client.requests[0].system).toContain('Either may be a range such as "2–3": the size of the long questions the teacher picked');
    });

    it('typed words still win: the paper\'s usual range is sent only as a guide, and the rules say a short task needs fewer marks and parts', async () => {
      const q = createStructuredQuestion();
      const cq = readChatQuestion(paperOf(q), q.id, 'en')!;
      const { client, deps: d } = deps([JSON.stringify(short)]);
      await draftOnce(cq, ask('rent control, one part, 3 marks'), paper2, d, new AbortController().signal);
      expect(payload(client)).toMatchObject({ marks: '8–12', message: 'rent control, one part, 3 marks' });
      expect(client.requests[0].system).toContain('a guide only: a short task needs fewer marks and parts');
      expect(client.requests[0].system).toContain('Follow the teacher when they ask for other marks or another number of parts');
    });
  });

  it('asks again when a draft fails a hard check, and gives up after the second', async () => {
    const q = createMcqQuestion();
    const cq = readChatQuestion(paperOf(q), q.id, 'en')!;
    const three = JSON.stringify({ ...MC_DRAFT, options: MC_DRAFT.options.slice(0, 3) });
    const first = deps([three, JSON.stringify(MC_DRAFT)]);
    expect((await draftOnce(cq, ask('x'), setting, first.deps, new AbortController().signal)).kind).toBe('proposal');
    expect(first.client.requests).toHaveLength(2);
    const never = deps([three, three]);
    expect((await draftOnce(cq, ask('x'), setting, never.deps, new AbortController().signal)).kind).toBe('failed');
  });

  it('sends its last unaccepted version when the teacher refines it', async () => {
    const q = createMcqQuestion();
    const cq = readChatQuestion(paperOf(q), q.id, 'en')!;
    const first = await draftOnce(cq, ask('demand'), setting, deps([JSON.stringify(MC_DRAFT)]).deps, new AbortController().signal);
    const previous = first.kind === 'proposal' && first.proposal.kind === 'draft' ? first.proposal.draft : undefined;
    const { client, deps: d } = deps([JSON.stringify(MC_DRAFT)]);
    await draftOnce(cq, ask('make it harder', [{ teacher: 'demand', ai: 'Wrote a demand question.' }]), setting, d, new AbortController().signal, previous);
    expect(payload(client)).toMatchObject({ history: [{ teacher: 'demand', you: 'Wrote a demand question.' }], draft: { answer: 0 } });
  });

  it('accepting writes the same question in place: id, place and pictures kept, AI-made marked', async () => {
    const before = mc('', ['', '', '', '']);
    const picture = createImageBlock('data:image/png;base64,AA', 40, 40);
    const q: McqQuestion = { ...before, blocks: [...before.blocks, picture], tags: ['E1'] };
    const other = mc('Other', ['a', 'b', 'c', 'd']);
    const ws = paperOf(other, q);
    const cq = readChatQuestion(ws, q.id, 'en')!;
    expect(cq.figures).toBe(1);
    const result = await draftOnce(cq, ask('demand'), setting, deps([JSON.stringify({ ...MC_DRAFT, answer: 2 })]).deps, new AbortController().signal);
    const proposal = (result as { proposal: DraftProposal }).proposal;
    const out = applyDraft(ws, proposal, baselineOf(q), { answerSpace: false });
    expect(out.applied).toBe(true);
    expect(out.worksheet.questions.map((x) => x.id)).toEqual([other.id, q.id]);
    expect(out.worksheet.questions[0]).toBe(other);
    const now = out.worksheet.questions[1] as McqQuestion;
    expect(plain(now.blocks[0].kind === 'paragraph' ? now.blocks[0].text.en : [])).toBe(MC_DRAFT.stem.en);
    expect(now.blocks[1]).toBe(picture);
    expect(now.options.map((o) => o.id)).toEqual(q.options.map((o) => o.id));
    expect(now.options.map((o) => plain(o.text.en))).toEqual(MC_DRAFT.options.map((o) => o.en));
    expect(now).toMatchObject({ answerIndex: 2, tags: ['E1'], aiMade: true });
    expect(plain(now.explanation?.en)).toBe('Rice is a normal good.');
  });

  it('writes nothing when the question changed since it was sent', async () => {
    const q = createMcqQuestion();
    const ws = paperOf(q);
    const cq = readChatQuestion(ws, q.id, 'en')!;
    const result = await draftOnce(cq, ask('demand'), setting, deps([JSON.stringify(MC_DRAFT)]).deps, new AbortController().signal);
    const proposal = (result as { proposal: DraftProposal }).proposal;
    const edited = paperOf({ ...q, blocks: [createParagraphBlock(bi('typed meanwhile'))] });
    const out = applyDraft(edited, proposal, baselineOf(q), { answerSpace: false });
    expect(out).toEqual({ worksheet: edited, applied: false });
  });

  it('writes a long question: parts, marks, model answers and a marking scheme that adds up', async () => {
    const q = createStructuredQuestion();
    const ws = paperOf(q);
    const cq = readChatQuestion(ws, q.id, 'en')!;
    const reply = {
      stem: { en: 'Hong Kong sets a minimum wage.', zh: '' },
      statements: [],
      options: [],
      answer: 0,
      explanation: { en: '', zh: '' },
      parts: [
        { stem: { en: 'Draw a diagram showing its effect.', zh: '' }, marks: 3, answer: { en: 'Surplus of labour.', zh: '' }, points: [{ text: { en: 'Correct diagram', zh: '' }, marks: 2 }, { text: { en: 'Surplus shown', zh: '' }, marks: 1 }] },
        { stem: { en: 'Explain **ONE** effect on workers.', zh: '' }, marks: 2, answer: { en: 'Some lose jobs.', zh: '' }, points: [{ text: { en: 'Unemployment', zh: '' }, marks: 1 }] },
      ],
      summary: { en: 'Two parts.', zh: '兩個分題。' },
    };
    const { client, deps: d } = deps([JSON.stringify(reply)]);
    const result = await draftOnce(cq, ask('minimum wage, two parts'), setting, d, new AbortController().signal);
    expect(payload(client)).toMatchObject({ type: 'long', marks: '3–6' });
    expect(client.requests[0].system).not.toContain(DSE_STYLE_MARKER);
    const proposal = (result as { proposal: DraftProposal }).proposal;
    const out = applyDraft(ws, proposal, baselineOf(q), { answerSpace: true });
    const now = out.worksheet.questions[0] as StructuredQuestion;
    expect(now.id).toBe(q.id);
    expect(now.parts[0].id).toBe(q.parts[0].id);
    expect(now.parts.map((p) => p.marks)).toEqual([3, 2]);
    expect(now.parts[0].scheme?.routes[0].groups[0].points.map((p) => p.marks)).toEqual([2, 1]);
    // Points that do not add up to the part's marks are dropped, never printed wrong.
    expect(now.parts[1].scheme).toBeUndefined();
    expect(plain(now.parts[1].answer?.en)).toBe('Some lose jobs.');
    expect(now.parts[1].blocks[0].kind === 'paragraph' && now.parts[1].blocks[0].text.en.some((r) => r.bold && r.text === 'ONE')).toBe(true);
    expect(now.parts.map((p) => p.answerSpace)).toEqual([7, 5]);
  });
});

describe('Draft this question never overrides the teacher\'s answer lines (k-0972)', () => {
  const REPLY = {
    stem: { en: 'Mr Chan received a bonus of $100,000.', zh: '' },
    statements: [],
    options: [],
    answer: 0,
    explanation: { en: '', zh: '' },
    parts: [{ stem: { en: 'Explain ONE advantage of holding cash.', zh: '' }, marks: 4, answer: { en: 'Liquidity.', zh: '' }, points: [{ text: { en: 'Liquidity', zh: '' }, marks: 4 }] }],
    summary: { en: 'One part.', zh: '一個分題。' },
  };
  const redraft = async (q: StructuredQuestion) => {
    const ws = paperOf(q);
    const cq = readChatQuestion(ws, q.id, 'en')!;
    const result = await draftOnce(cq, ask('cash or shares'), setting, deps([JSON.stringify(REPLY)]).deps, new AbortController().signal);
    const out = applyDraft(ws, (result as { proposal: DraftProposal }).proposal, baselineOf(q), { answerSpace: true });
    return out.worksheet.questions[0] as StructuredQuestion;
  };

  it('a question with no parts: the lines it carried go to its new first part, not the marks default', async () => {
    const q: StructuredQuestion = { ...createStructuredQuestion(), parts: [], marks: 4, answerSpace: 11 };
    expect((await redraft(q)).parts.map((p) => p.answerSpace)).toEqual([11]);
  });

  it('a part keeps its own count; only a part with none gets the default from its marks', async () => {
    const counted: StructuredQuestion = { ...createStructuredQuestion(), parts: [{ ...createPart(), marks: 4, answerSpace: 3 }] };
    expect((await redraft(counted)).parts.map((p) => p.answerSpace)).toEqual([3]);
    const none: StructuredQuestion = { ...createStructuredQuestion(), parts: [{ ...createPart(), marks: 4 }] };
    expect((await redraft(none)).parts.map((p) => p.answerSpace)).toEqual([8]);
  });
});

describe('Modify', () => {
  it('changes texts as asked, the explanation too, and moves the MC key', async () => {
    const q = mc('Which will raise the demand for rice?', ['A rise in income.', 'A fall in price.', 'A rise in cost.', 'A subsidy.'], 'Rice is normal.');
    const ws = paperOf(q);
    const cq = readChatQuestion(ws, q.id, 'en')!;
    const reply = { fields: [{ id: 'B', en: 'A rise in the price of wheat.', zh: '' }, { id: 'k1', en: 'Wheat is a substitute.', zh: '' }], answer: 'B', marks: [], summary: { en: 'B is now the key.', zh: '' } };
    const { client, deps: d } = deps([JSON.stringify(reply)]);
    const result = await modifyOnce(cq.rewrite!, ask('make B the answer'), d, new AbortController().signal);
    expect(client.requests[0].system).toContain(MODIFY_MARKER);
    expect(payload(client).question.fields.at(-1)).toMatchObject({ id: 'k1', role: 'explanation' });
    const proposal = (result as { proposal: ModifyProposal }).proposal;
    expect(proposal.answer).toEqual({ from: 'A', to: 'B' });
    expect(proposal.changes.map((c) => c.key)).toEqual(['B', 'k1']);
    const out = applyModify(ws, proposal);
    const now = out.worksheet.questions[0] as McqQuestion;
    expect(out.applied).toBe(true);
    expect(now.answerIndex).toBe(1);
    expect(plain(now.options[1].text.en)).toBe('A rise in the price of wheat.');
    expect(plain(now.explanation?.en)).toBe('Wheat is a substitute.');
    expect(now.id).toBe(q.id);
  });

  it('says so, with nothing to accept, when the AI changes nothing', async () => {
    const q = mc('Stem', ['a', 'b', 'c', 'd']);
    const cq = readChatQuestion(paperOf(q), q.id, 'en')!;
    const reply = { fields: [], answer: 'A', marks: [], summary: { en: 'I cannot add a fifth option.', zh: '' } };
    const result = await modifyOnce(cq.rewrite!, ask('add option E'), deps([JSON.stringify(reply)]).deps, new AbortController().signal);
    expect(result).toEqual({ kind: 'unchanged', summary: { en: 'I cannot add a fifth option.', zh: '' } });
  });

  it('changes a long question’s marks: a part’s and its marking points’', async () => {
    const q = lq();
    const ws = paperOf(q);
    const cq = readChatQuestion(ws, q.id, 'en')!;
    const reply = {
      fields: [{ id: 'p1', en: 'Explain, with a diagram, why a shortage arises.', zh: '' }],
      answer: '',
      marks: [{ id: 'm1', marks: 4 }, { id: 'm2', marks: 2 }, { id: 'm3', marks: 2 }, { id: 'm9', marks: 5 }],
      summary: { en: 'Now 4 marks.', zh: '' },
    };
    const { client, deps: d } = deps([JSON.stringify(reply)]);
    const result = await modifyOnce(cq.rewrite!, ask('make (a) worth 4 marks with a diagram'), d, new AbortController().signal);
    expect(payload(client).question.marks).toEqual([
      { id: 'm1', of: 'part', where: '(a)', marks: 2 },
      { id: 'm2', of: 'point', where: '(a) marking point 1', marks: 1 },
      { id: 'm3', of: 'point', where: '(a) marking point 2', marks: 1 },
      { id: 'm4', of: 'part', where: '(b)', marks: 2 },
    ]);
    const proposal = (result as { proposal: ModifyProposal }).proposal;
    expect(proposal.marks.map((m) => [m.key, m.from, m.to])).toEqual([['m1', 2, 4], ['m2', 1, 2], ['m3', 1, 2]]);
    const out = applyModify(ws, proposal);
    const now = out.worksheet.questions[0] as StructuredQuestion;
    expect(now.parts[0].marks).toBe(4);
    expect(now.parts[0].scheme?.routes[0].groups[0].points.map((p) => p.marks)).toEqual([2, 2]);
    expect(plain(now.parts[0].blocks[0].kind === 'paragraph' ? now.parts[0].blocks[0].text.en : [])).toBe('Explain, with a diagram, why a shortage arises.');
    expect(now.parts[1]).toBe(q.parts[1]);
  });

  it('writes nothing at all when any part of the proposal changed since', async () => {
    const q = lq();
    const ws = paperOf(q);
    const cq = readChatQuestion(ws, q.id, 'en')!;
    const reply = { fields: [{ id: 'stem1', en: 'A new stem.', zh: '' }], answer: '', marks: [{ id: 'm1', marks: 3 }], summary: { en: '', zh: '' } };
    const proposal = ((await modifyOnce(cq.rewrite!, ask('x'), deps([JSON.stringify(reply)]).deps, new AbortController().signal)) as { proposal: ModifyProposal }).proposal;
    const edited = paperOf({ ...q, parts: [{ ...q.parts[0], marks: 5 }, q.parts[1]] });
    expect(applyModify(edited, proposal)).toEqual({ worksheet: edited, applied: false });
  });
});

describe('a long question’s marks (shared, rewrite/marks.ts)', () => {
  it('offers only stored marks: sub-parts labelled, n@ groups and unmarked points left alone', () => {
    const each: MarkScheme = { routes: [{ ...createMarkRoute(), groups: [{ ...createMarkGroup([createMarkPoint(1), createMarkPoint(1)]), each: 1 }] }] };
    const q: StructuredQuestion = {
      ...createStructuredQuestion(),
      parts: [
        { ...createPart(), marks: undefined, subParts: [{ ...createSubPart(), marks: 2, scheme: each }, { ...createSubPart(), marks: 3 }] },
        { ...createPart(), marks: 4, scheme: { routes: [{ ...createMarkRoute(), groups: [createMarkGroup([{ ...createMarkPoint(), marks: undefined }])] }] } },
      ],
    };
    expect(marksOf(q).map((s) => [s.key, s.of, s.where, s.marks])).toEqual([
      ['m1', 'subPart', '(a)(i)', 2],
      ['m2', 'subPart', '(a)(ii)', 3],
      ['m3', 'part', '(b)', 4],
    ]);
    expect(marksOf(createMcqQuestion())).toEqual([]);
    const changes = markChanges(marksOf(q), [{ id: 'M2', marks: 4 }, { id: 'm3', marks: 4 }, { id: 'm1', marks: 1.5 }, { id: 'm1', marks: -1 }]);
    expect(changes.map((c) => [c.key, c.to])).toEqual([['m2', 4]]);
    const ws = paperOf(q);
    const out = applyMarks(ws, q.id, changes);
    expect((out.worksheet.questions[0] as StructuredQuestion).parts[0].subParts?.[1].marks).toBe(4);
    expect(out.applied).toBe(1);
    expect(applyMarks(out.worksheet, q.id, changes)).toEqual({ worksheet: out.worksheet, applied: 0 });
  });
});
