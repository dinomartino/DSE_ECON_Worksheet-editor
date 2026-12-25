import JSZip from 'jszip';
import { beforeEach, describe, expect, it } from 'vitest';
import { exportDocxBuffer } from '@/export/docx';
import { createParagraphBlock } from '@/model/factories';
import { clampAnswerLines } from '@/model/flow';
import { computeNumbering } from '@/model/numbering';
import { bi } from '@/model/text';
import { collectTexts } from '@/model/textWalk';
import { topicScopeOf } from '@/model/topicScope';
import type { McqQuestion, StructuredQuestion, Worksheet } from '@/model/types';
import { parseWorksheet, stringifyWorksheet } from '@/storage/document';
import { useWorksheetStore } from '@/store/worksheetStore';
import { LQ, MC, openInStore, samplePaper } from '../testKit';
import type { McpChange, ToolContext, ToolResult } from '../types';
import { addQuestions, MAX_QUESTION_CHARS, MAX_QUESTIONS } from './addQuestions';
import { editText } from './editText';
import { setTopicScope } from './setTopicScope';
import { setTopics } from './setTopics';

const out = (r: ToolResult) => r.structuredContent as Record<string, unknown>;
const store = () => useWorksheetStore.getState();
const saved = (ws: Worksheet) => stringifyWorksheet(ws);

function withChanges(ctx: ToolContext) {
  const changes: Array<{ change: McpChange; committed: Worksheet }> = [];
  return { ctx: { ...ctx, onChange: (change: McpChange, committed: Worksheet) => changes.push({ change, committed }) }, changes };
}

let ctx: ToolContext;
let changes: Array<{ change: McpChange; committed: Worksheet }>;
let original: Worksheet;

beforeEach(() => {
  ({ ctx, changes } = withChanges(openInStore(samplePaper())));
  useWorksheetStore.getState().setMode({ language: 'bilingual' });
  original = store().worksheet;
});

describe('add_questions', () => {
  it('adds an MC and a structured question after the last question, AI-made and tagged, as one undo step', async () => {
    const result = await addQuestions.run({ questions: [MC, LQ] }, ctx);
    expect(result.isError).toBeUndefined();
    const added = out(result).added as Array<{ id: string; number: number }>;
    expect(added.map((a) => a.number)).toEqual([3, 4]);
    const ws = store().worksheet;
    const mc = ws.questions.find((q) => q.id === added[0]!.id) as McqQuestion;
    expect(mc).toMatchObject({ type: 'mcq', answerIndex: 2, aiMade: true, tags: ['B'] });
    expect(mc.options.map((o) => o.text.en[0]?.text)).toEqual(['land', 'labour', 'money', 'capital']);
    expect(mc.blocks[0]).toMatchObject({ kind: 'paragraph' });
    const lq = ws.questions.find((q) => q.id === added[1]!.id) as StructuredQuestion;
    expect(lq.parts[0]).toMatchObject({ marks: 2 });
    expect(lq.aiMade).toBe(true);
    expect(changes).toHaveLength(1);
    expect(changes[0]!.change).toEqual({ kind: 'added', numbers: [3, 4] });
    expect(changes[0]!.committed).toBe(ws);

    store().undo();
    expect(store().worksheet).toBe(original);
  });

  it('goes after the question it names', async () => {
    const result = await addQuestions.run({ questions: [MC], after: 1 }, ctx);
    expect((out(result).added as Array<{ number: number }>)[0]!.number).toBe(2);
    expect(computeNumbering(store().worksheet).questions.map((n) => n.question.type)).toEqual(['mcq', 'mcq', 'structured']);
  });

  it('leaves out a question that fails a basic check and says why; adds the rest', async () => {
    const broken = { ...MC, options: MC.options.slice(0, 3) };
    const result = await addQuestions.run({ questions: [broken, MC] }, ctx);
    const rows = out(result).questions as Array<{ index: number; added: boolean; fails?: string[] }>;
    expect(rows[0]).toMatchObject({ index: 0, added: false });
    expect(rows[0]!.fails!.join(' ')).toMatch(/3 options/);
    expect(rows[1]).toMatchObject({ index: 1, added: true });
    expect(store().worksheet.questions).toHaveLength(3);
  });

  it('adds nothing, and says so, when every question fails', async () => {
    const result = await addQuestions.run({ questions: [{ ...MC, answer: 'E' }] }, ctx);
    expect(result.isError).toBe(true);
    expect(store().worksheet).toBe(original);
    expect(changes).toHaveLength(0);
  });

  it('reports topic codes the syllabus does not know and keeps the known ones', async () => {
    const result = await addQuestions.run({ questions: [{ ...MC, topics: ['B', 'Z.nope', 'macro'] }] }, ctx);
    expect((out(result).questions as Array<{ unknownTopics?: string[] }>)[0]!.unknownTopics).toEqual(['Z.nope', 'macro']);
    expect(store().worksheet.questions.at(-1)!.tags).toEqual(['B']);
  });

  it(`refuses more than ${MAX_QUESTIONS} at once, and any write on a read-only paper`, async () => {
    expect((await addQuestions.run({ questions: Array.from({ length: MAX_QUESTIONS + 1 }, () => MC) }, ctx)).isError).toBe(true);
    useWorksheetStore.setState({ readOnly: true });
    const refused = await addQuestions.run({ questions: [MC] }, ctx);
    expect(refused.content[0]!.text).toMatch(/read-only/);
    expect((await editText.run({ path: 'x', side: 'en', expected: '', text: 'y' }, ctx)).content[0]!.text).toMatch(/read-only/);
    expect((await setTopics.run({ number: 1, topics: ['C'] }, ctx)).content[0]!.text).toMatch(/read-only/);
    expect((await setTopicScope.run({ topics: ['C'] }, ctx)).content[0]!.text).toMatch(/read-only/);
    useWorksheetStore.setState({ readOnly: false });
  });

  it('survives save and reload, AI-made flag and tags included', async () => {
    await addQuestions.run({ questions: [MC, LQ] }, ctx);
    const reloaded = parseWorksheet(saved(store().worksheet));
    expect(saved(reloaded)).toBe(saved(store().worksheet));
    expect(reloaded.questions.filter((q) => q.aiMade)).toHaveLength(2);
  });

  it('exports to Word with no markup, flag or answer leaking into the student paper', async () => {
    const result = await addQuestions.run({ questions: [{ ...MC, explanation: { en: 'Money is not a factor.', zh: '金錢不是生產要素。' } }] }, ctx);
    expect(result.isError).toBeUndefined();
    const bytes = await exportDocxBuffer(store().worksheet, { language: 'en', version: 'student' });
    const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string');
    expect(xml).toContain('factor of production');
    expect(xml).toContain('NOT');
    expect(xml).not.toContain('**');
    expect(xml).not.toMatch(/aiMade/i);
    expect(xml).not.toContain('Money is not a factor');
  });
});

describe('edit_text', () => {
  const stemOf = (n: number) => {
    const ws = store().worksheet;
    const id = computeNumbering(ws).questions.find((q) => q.number === n)!.question.id;
    return collectTexts(ws).find((s) => s.questionId === id && s.kind === 'stem')!;
  };

  it('replaces one side of one text as one undo step', async () => {
    const slot = stemOf(1);
    const result = await editText.run({ path: slot.path, side: 'en', expected: 'Which of the following is a public good?', text: 'Which of the following is **most likely** a public good?' }, ctx);
    expect(out(result)).toMatchObject({ changed: true, number: 1 });
    expect(stemOf(1).text.en).toEqual([{ text: 'Which of the following is ' }, { text: 'most likely', bold: true }, { text: ' a public good?' }]);
    expect(stemOf(1).text.zh).toEqual(slot.text.zh);
    expect(changes[0]!.change).toMatchObject({ kind: 'edited', number: 1 });
    store().undo();
    expect(store().worksheet).toBe(original);
  });

  it('writes nothing when the text changed since it was read', async () => {
    const slot = stemOf(1);
    const result = await editText.run({ path: slot.path, side: 'en', expected: 'Something older', text: 'New' }, ctx);
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toMatch(/changed since you read it/);
    expect(store().worksheet).toBe(original);
  });

  it('refuses a path that is not there', async () => {
    expect((await editText.run({ path: 'questions.nope', side: 'en', expected: '', text: 'x' }, ctx)).isError).toBe(true);
  });

  it('keeps a whole-text style, refuses a text with a word in italics or a subscript', async () => {
    const ws = samplePaper();
    ws.questions[0]!.blocks = [createParagraphBlock({ en: [{ text: 'All italic', italic: true }], zh: [{ text: '甲' }] })];
    ws.questions[1]!.blocks = [createParagraphBlock({ en: [{ text: 'Price P' }, { text: '1', vertAlign: 'subscript' }], zh: [] })];
    ({ ctx, changes } = withChanges(openInStore(ws)));
    const italic = stemOf(1);
    expect(out(await editText.run({ path: italic.path, side: 'en', expected: 'All italic', text: 'Still italic' }, ctx)).changed).toBe(true);
    expect(stemOf(1).text.en).toEqual([{ text: 'Still italic', italic: true }]);
    const sub = stemOf(2);
    const refused = await editText.run({ path: sub.path, side: 'en', expected: 'Price P1', text: 'Price P2' }, ctx);
    expect(refused.content[0]!.text).toMatch(/subscript/);
  });
});

describe('set_topics', () => {
  it('replaces, adds and removes topic codes, keeping free tags, each one undo step', async () => {
    const ws = samplePaper();
    ws.questions[0]!.tags = ['C', 'revision'];
    ({ ctx, changes } = withChanges(openInStore(ws)));
    const start = store().worksheet;
    expect(out(await setTopics.run({ number: 1, topics: ['D'] }, ctx)).topics).toEqual(['D']);
    expect(store().worksheet.questions[0]!.tags).toEqual(expect.arrayContaining(['D', 'revision']));
    expect(out(await setTopics.run({ number: 1, topics: ['C.ped'], mode: 'add' }, ctx)).topics).toEqual(['D', 'C.ped']);
    expect(out(await setTopics.run({ number: 1, topics: ['D'], mode: 'remove' }, ctx)).topics).toEqual(['C.ped']);
    expect(changes.map((c) => c.change.kind)).toEqual(['topics', 'topics', 'topics']);
    store().undo();
    store().undo();
    store().undo();
    expect(store().worksheet.questions[0]!.tags).toEqual(start.questions[0]!.tags);
  });

  it('refuses codes the syllabus does not know', async () => {
    const result = await setTopics.run({ number: 1, topics: ['C', 'microeconomics'] }, ctx);
    expect(result.content[0]!.text).toMatch(/microeconomics/);
    expect(store().worksheet).toBe(original);
  });
});

describe('set_topic_scope', () => {
  it('refuses a code not even shaped like one, never widening the scope to all topics', async () => {
    await setTopicScope.run({ topics: ['C'] }, ctx);
    const r = await setTopicScope.run({ topics: ['Z9'] }, ctx);
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toContain('Z9');
    expect(topicScopeOf(store().worksheet)).toEqual(['C']);
  });

  it('sets the scope and goes back to all topics, each one undo step', async () => {
    expect(out(await setTopicScope.run({ topics: ['C', 'D'] }, ctx)).topicScope).toEqual(['C', 'D']);
    expect(topicScopeOf(store().worksheet)).toEqual(['C', 'D']);
    expect(out(await setTopicScope.run({ all: true }, ctx)).topicScope).toBe('all topics');
    store().undo();
    store().undo();
    expect(store().worksheet).toBe(original);
  });

  it('an empty list keeps the paper\'s scope: no topics is never read as all topics (k-0766)', async () => {
    await setTopicScope.run({ topics: ['C'] }, ctx);
    const r = await setTopicScope.run({ topics: [] }, ctx);
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toContain('all: true');
    expect(topicScopeOf(store().worksheet)).toEqual(['C']);
  });

  it('refuses unknown codes and an empty list', async () => {
    expect((await setTopicScope.run({ topics: ['Q'] }, ctx)).isError).toBe(true);
    expect((await setTopicScope.run({ topics: [] }, ctx)).isError).toBe(true);
    expect(store().worksheet).toBe(original);
  });
});

describe('add_questions with bi()', () => {
  it('keeps both sides the AI wrote even on an English paper (the Chinese is there for later)', async () => {
    useWorksheetStore.getState().setMode({ language: 'en' });
    await addQuestions.run({ questions: [MC] }, ctx);
    const mc = store().worksheet.questions.at(-1) as McqQuestion;
    expect(mc.options[0]!.text).toEqual(bi('land', '土地'));
  });
});

describe('sizes an AI app can send', () => {
  it('refuses a question far longer than any real one, and never builds a table from one long line', async () => {
    const long = await addQuestions.run({ questions: [{ ...MC, stem: { en: 'word '.repeat(MAX_QUESTION_CHARS), zh: '字' } }] }, ctx);
    expect(JSON.stringify(out(long).questions)).toContain('longer than');
    expect(store().worksheet).toBe(original);

    // One row of 1,500 cells pads every other row to 1,500.
    const stem = `${'a|'.repeat(1500)}b\n${'c | d\n'.repeat(500)}`;
    await addQuestions.run({ questions: [{ ...MC, stem: { en: stem, zh: '' } }] }, ctx);
    expect(store().worksheet.questions.at(-1)!.blocks.map((b) => b.kind)).not.toContain('table');
  });

  it('gives a part with a huge mark a number of answer lines that can be drawn', () => {
    expect(clampAnswerLines(1e9)).toBeLessThanOrEqual(500);
    expect(clampAnswerLines(0)).toBe(1);
  });
});
