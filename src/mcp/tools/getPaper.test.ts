import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseWorksheet } from '@/storage/document';
import { useWorksheetStore } from '@/store/worksheetStore';
import { openInStore, samplePaper } from '../testKit';
import { getPaper, paperOutline, PREVIEW_CHARS } from './getPaper';

const v1 = readFileSync(path.resolve(__dirname, '../../test/corpus/v1-published.json'), 'utf8');

describe('get_paper', () => {
  it('outlines the paper: title, totals, numbered questions with topics and first words', async () => {
    const ctx = openInStore(samplePaper());
    const result = await getPaper.run({}, ctx);
    const outline = result.structuredContent as ReturnType<typeof paperOutline>;
    expect(outline.title).toEqual({ en: 'Unit test', zh: '單元測驗' });
    expect(outline.readOnly).toBe(false);
    expect(outline.topicScope).toBe('all topics');
    expect(outline.questions.map((q) => [q.number, q.type, q.topics])).toEqual([
      [1, 'mcq', ['C']],
      [2, 'structured', []],
    ]);
    expect(outline.questions[0]!.start).toEqual({ en: 'Which of the following is a public good?', zh: '下列哪項是公共財品？' });
  });

  it('clips a long stem', () => {
    const ws = samplePaper();
    const long = 'word '.repeat(100);
    ws.questions[0]!.blocks = [{ ...ws.questions[0]!.blocks[0]!, text: { en: [{ text: long }], zh: [] } } as never];
    const start = paperOutline(ws, { language: 'en', readOnly: false }).questions[0]!.start;
    expect(start.en.length).toBe(PREVIEW_CHARS);
    expect(start.en.endsWith('…')).toBe(true);
  });

  it('reads a document saved by the v1 build, and reading changes nothing', async () => {
    const ctx = openInStore(parseWorksheet(v1));
    const before = useWorksheetStore.getState();
    const result = await getPaper.run({}, ctx);
    expect(result.isError).toBeUndefined();
    const outline = result.structuredContent as ReturnType<typeof paperOutline>;
    expect(outline.questions).toHaveLength(2);
    const after = useWorksheetStore.getState();
    expect(after.worksheet).toBe(before.worksheet);
    expect(after.dirty).toBe(false);
    expect(after.canUndo()).toBe(false);
  });
});
