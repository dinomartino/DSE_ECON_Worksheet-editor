import { describe, expect, it } from 'vitest';
import { groupRows } from '@/library/group';
import { rowsOf } from '@/library/indexer';
import { searchRows } from '@/library/search';
import { choiceQuestion, docWith } from '@/library/testKit';
import { bi } from '@/model/text';
import type { SearchRow, TopicEntry } from '@/pastpapers/pack';
import { openInStore, samplePaper } from '../testKit';
import type { BankAccess, ToolContext, ToolResult } from '../types';
import { MAX_LIMIT, searchBank, TEXT_CHARS } from './searchBank';

// The text every client reads (the same object as `structuredContent`).
const json = (r: ToolResult) => JSON.parse(r.content[0]!.text);

const mock = docWith([choiceQuestion('Which is a public good?', '哪項是公共財品？', ['C']), choiceQuestion('Price elasticity of rice', '米的價格彈性', ['C.ped'])], {
  title: bi('Mock 2026', '模擬試 2026'),
  classes: ['5A'],
});
const quiz = docWith([choiceQuestion('Opportunity cost of studying', '讀書的機會成本', ['A'])], { title: bi('Quiz 3', '測驗三') });
const MINE = [...rowsOf(mock), ...rowsOf(quiz)];

const topics: TopicEntry[] = [
  { id: 'elasticity', title: { en: 'Elasticity', zh: '彈性' }, order: 1, file: 'e.json', syllabus: ['C.ped'] },
  { id: 'scarcity', title: { en: 'Scarcity', zh: '稀少' }, order: 0, file: 's.json', syllabus: ['A'] },
];
const past = (tag: string, year: number, topicId: string, en: string, extra: Partial<SearchRow> = {}): SearchRow => ({
  topicId,
  source: { exam: 'HKDSE', year, paper: 1, tag },
  en,
  zh: '',
  pictures: 0,
  searchText: `${en} ${tag}`.toLowerCase(),
  ...extra,
});
const PAST = [
  past('DSE2015/P1/Q3', 2015, 'elasticity', 'Demand for rice is price elastic.'),
  past('DSE2021/P1/Q9', 2021, 'elasticity', 'Elasticity of rice demand ' + 'x'.repeat(2000)),
  past('DSE2019/P1/Q1', 2019, 'scarcity', 'Scarcity and choice.'),
];

const bank = (pastRows: SearchRow[] | null = PAST): BankAccess => ({
  mine: async () => MINE,
  past: async () => (pastRows ? { rows: pastRows, topics } : undefined),
});
const ctxWith = (b?: BankAccess): ToolContext => ({ ...openInStore(samplePaper()), ...(b ? { bank: b } : {}) });

describe('search_bank', () => {
  it('finds the teacher\'s own questions with the bank screen\'s own filter and grouping', async () => {
    const out = json(await searchBank.run({ text: 'rice', source: 'mine' }, ctxWith(bank())));
    const screen = groupRows(searchRows(MINE, { text: 'rice' }));
    expect(out.mine.found).toBe(screen.length);
    expect(out.mine.questions.map((q: { text: { en: string } }) => q.text.en)).toEqual(screen.map((g) => g.rows[0]!.excerpt.en));
    expect(out.mine.questions[0].paper).toBe('Mock 2026');
    expect(out.mine.questions[0].usedIn[0].classes).toEqual(['5A']);
    expect(out.past).toBeUndefined();
    // A paper's title matches too, as on the bank screen.
    expect(json(await searchBank.run({ text: 'quiz', source: 'mine' }, ctxWith(bank()))).mine.found).toBe(1);
    // A coarse topic code finds its key points.
    expect(json(await searchBank.run({ topic: 'C', source: 'mine' }, ctxWith(bank()))).mine.found).toBe(2);
  });

  it('finds past papers by words, topic and year, always with the source tag, words clipped', async () => {
    const out = json(await searchBank.run({ text: 'rice', topic: 'C.ped', fromYear: 2016, source: 'past' }, ctxWith(bank())));
    expect(out.past.found).toBe(1);
    const q = out.past.questions[0];
    expect(q.source).toBe('DSE2021/P1/Q9');
    expect(q.topic).toBe('Elasticity');
    expect(q.text.en.length).toBe(TEXT_CHARS);
    expect(q.text.en.endsWith('…')).toBe(true);
    expect(out.mine).toBeUndefined();
    const both = json(await searchBank.run({ text: 'rice' }, ctxWith(bank())));
    expect(both.past.found).toBe(2);
    expect(both.mine.found).toBe(groupRows(searchRows(MINE, { text: 'rice' })).length);
  });

  it('caps the limit, refuses an unknown topic, and says when past papers are not downloaded', async () => {
    const many = Array.from({ length: 50 }, (_, i) => past(`DSE2020/P1/Q${i + 1}`, 2020, 'scarcity', 'choice'));
    const out = json(await searchBank.run({ text: 'choice', limit: 999, source: 'past' }, ctxWith(bank(many))));
    expect(out.past.found).toBe(50);
    expect(out.past.questions).toHaveLength(MAX_LIMIT);
    expect((await searchBank.run({ topic: 'Z.nope' }, ctxWith(bank()))).isError).toBe(true);
    expect(json(await searchBank.run({ source: 'past' }, ctxWith(bank(null)))).past.unavailable).toMatch(/not downloaded/);
    expect((await searchBank.run({}, ctxWith())).isError).toBe(true);
  });
});
