import { describe, expect, it } from 'vitest';
import { DSE_STYLE_MARKER } from '@/dseStyle';
import { createSectionElement } from '@/model/flow';
import { createMcqQuestion, createParagraphBlock } from '@/model/factories';
import { bi } from '@/model/text';
import { withTopicScope } from '@/model/topicScope';
import type { McqQuestion, Worksheet } from '@/model/types';
import { useWorksheetStore } from '@/store/worksheetStore';
import { openInStore, samplePaper } from '../testKit';
import type { ToolResult } from '../types';
import { checkQuestions } from './checkQuestions';
import { getQuestion } from './getQuestion';
import { getStyleGuide } from './getStyleGuide';
import { listTopics } from './listTopics';

type Out = Record<string, unknown> & { texts?: Array<Record<string, string>> };
const out = (r: ToolResult) => r.structuredContent as Out;

describe('get_question', () => {
  it('gives every text with its path, kind, role and both languages; the MC answer letter', async () => {
    const ws = samplePaper();
    const mc = ws.questions[0] as McqQuestion;
    mc.options = mc.options.map((o, i) => ({ ...o, text: bi(`Option ${'ABCD'[i]}`, `選項${'ABCD'[i]}`) }));
    mc.options[0] = { ...mc.options[0]!, text: { en: [{ text: 'a ' }, { text: 'lighthouse', bold: true }], zh: [{ text: '燈塔' }] } };
    mc.answerIndex = 2;
    const ctx = openInStore(ws);
    const result = out(await getQuestion.run({ number: 1 }, ctx));
    expect(result).toMatchObject({ number: 1, type: 'mcq', answer: 'C', topics: ['C'] });
    const stem = result.texts!.find((t) => t.kind === 'stem')!;
    expect(stem).toMatchObject({ role: 'print', en: 'Which of the following is a public good?', zh: '下列哪項是公共財品？' });
    expect(typeof stem.path).toBe('string');
    const optionA = result.texts!.find((t) => t.kind === 'option')!;
    expect(optionA.en).toBe('a **lighthouse**');
    expect(optionA.place).toMatch(/A/);
  });

  it('finds a question by id, and refuses a missing, ambiguous or absent reference', async () => {
    const ws = samplePaper();
    const extra = createMcqQuestion();
    extra.blocks = [createParagraphBlock(bi('Second section first question', '第二部分第一題'))];
    const section = createSectionElement(bi('Section B', '乙部'), true);
    const paper: Worksheet = {
      ...ws,
      questions: [...ws.questions, extra],
      layout: [...ws.layout, section],
      flow: [...ws.flow, { type: 'layout', id: section.id }, { type: 'question', id: extra.id }],
    };
    const ctx = openInStore(paper);
    expect(out(await getQuestion.run({ id: extra.id }, ctx)).number).toBe(1);
    const ambiguous = await getQuestion.run({ number: 1 }, ctx);
    expect(ambiguous.isError).toBe(true);
    expect(ambiguous.content[0]!.text).toMatch(/id/);
    expect((await getQuestion.run({ number: 9 }, ctx)).isError).toBe(true);
    expect((await getQuestion.run({}, ctx)).isError).toBe(true);
  });
});

describe('list_topics', () => {
  it('lists A-J and electives with key points, all in scope when the paper has no scope', async () => {
    const result = out(await listTopics.run({}, openInStore(samplePaper())));
    const topics = result.topics as Array<{ code: string; keyPoints: Array<{ code: string; inScope: boolean }> }>;
    expect(topics.map((t) => t.code)).toEqual(expect.arrayContaining(['A', 'C', 'J', 'EL1', 'EL2']));
    expect(topics.every((t) => t.keyPoints.every((k) => k.inScope))).toBe(true);
    expect(result.topicScope).toBe('all topics');
  });

  it('marks the key points outside the paper\'s topic scope', async () => {
    const result = out(await listTopics.run({}, openInStore(withTopicScope(samplePaper(), ['C']))));
    const topics = result.topics as Array<{ code: string; keyPoints: Array<{ inScope: boolean }> }>;
    expect(topics.find((t) => t.code === 'C')!.keyPoints.every((k) => k.inScope)).toBe(true);
    expect(topics.find((t) => t.code === 'A')!.keyPoints.some((k) => k.inScope)).toBe(false);
  });
});

describe('get_style_guide', () => {
  it('is the Paper 1 house style the studio writes with', async () => {
    const result = await getStyleGuide.run({}, openInStore(samplePaper()));
    expect(result.content[0]!.text.startsWith(DSE_STYLE_MARKER)).toBe(true);
  });
});

describe('check_questions', () => {
  it('reports house-style findings on an MC question and changes nothing', async () => {
    const ws = samplePaper();
    const mc = ws.questions[0] as McqQuestion;
    mc.blocks = [createParagraphBlock(bi("Which of the following isn't a public good", '下列哪項不是公共財品？'))];
    const ctx = openInStore(ws);
    const before = useWorksheetStore.getState().worksheet;
    const result = out(await checkQuestions.run({ numbers: [1] }, ctx));
    const q = (result.questions as Array<{ number: number; style: Array<{ rule: string; says: string }> }>)[0]!;
    expect(q.number).toBe(1);
    const rules = q.style.map((s) => s.rule);
    expect(rules).toEqual(expect.arrayContaining(['style.contraction', 'style.questionMark']));
    expect(q.style.every((s) => s.says.length > 5)).toBe(true);
    expect(useWorksheetStore.getState().worksheet).toBe(before);
  });

  it('reports an EDB term whose Chinese is not the glossary form', async () => {
    const ws = samplePaper();
    ws.questions[1]!.blocks = [createParagraphBlock(bi('Explain the opportunity cost of studying.', '解釋讀書的代價。'))];
    useWorksheetStore.getState().replaceWorksheet(ws);
    const ctx = openInStore(ws);
    useWorksheetStore.getState().setMode({ language: 'bilingual' });
    const result = out(await checkQuestions.run({ numbers: [2] }, ctx));
    const q = (result.questions as Array<{ terms: Array<{ term: string; expected: string }> }>)[0]!;
    expect(q.terms.some((t) => /opportunity cost/i.test(t.term) && t.expected.includes('機會成本'))).toBe(true);
  });

  it('refuses numbers that are not in the paper', async () => {
    expect((await checkQuestions.run({ numbers: [40] }, openInStore(samplePaper()))).isError).toBe(true);
  });
});
