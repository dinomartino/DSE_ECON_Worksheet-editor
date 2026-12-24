import { describe, expect, it } from 'vitest';
import { hasEssayNote, referencedSources, sourceLetter } from '@/model/drq';
import { questionMarks } from '@/model/marks';
import { plain } from '@/model/text';
import type { Side } from '@/model/textSlots';
import type { SourceBlock, StructuredQuestion } from '@/model/types';
import { ferryDraft } from '@/test/drqFixture';
import { drqQuestion } from './build';
import { drqText } from './exampleText';
import { drqPieces, partsAsked, partsQuestion, sourcesFor } from './parts';
import type { DrqDraft } from './types';

/** Some parts of a DRQ as a question of their own (k-1078 step 5), on the made-up ferry DRQ. */

const OPTS = { answerSpace: true };
const take = (draft: DrqDraft, letters: string[]) => partsQuestion(draft, letters, OPTS);
const sources = (q: StructuredQuestion) => q.blocks.filter((b): b is SourceBlock => b.kind === 'source');
const lettersIn = (q: StructuredQuestion) => sources(q).map((b, i) => sourceLetter(b, i));
const SIDES: Side[] = ['en', 'zh'];
/** The ferry DRQ with other words in part `i`. */
const saying = (i: number, en: string, zh: string, more: Partial<DrqDraft['parts'][number]> = {}): DrqDraft => {
  const d = ferryDraft();
  return { ...d, parts: d.parts.map((p, at) => (at === i ? { ...p, text: { en, zh }, ...more } : p)) };
};

describe('each part of the DRQ alone', () => {
  const whole = drqQuestion(ferryDraft(), OPTS);
  const need: Record<string, string[]> = { a: ['A'], b: ['A', 'B'], c: ['C'], d: ['D'], e: ['A', 'B', 'C', 'D'] };

  it.each(Object.entries(need))('(%s) brings Sources %j under their own letters, its words, marks and scheme as they were', (letter, wanted) => {
    const at = drqPieces(ferryDraft()).findIndex((p) => p.letter === letter);
    const q = take(ferryDraft(), [letter]);
    expect(q.parts).toHaveLength(1);
    expect(lettersIn(q)).toEqual(wanted);
    const captions = (from: StructuredQuestion, side: Side) => sources(from).filter((s, i) => wanted.includes(sourceLetter(s, i))).map((s) => plain(s.label![side]));
    for (const side of SIDES) {
      expect(captions(q, side)).toEqual(captions(whole, side));
      // The same words, Source letters and scheme; only the part's own letter is new.
      const one = (from: StructuredQuestion, i: number) => drqText({ ...from, blocks: [], parts: [{ ...from.parts[i], blocksBefore: undefined }] }, side);
      expect(one(q, 0)).toBe(one(whole, at));
    }
    expect(questionMarks(q)).toBe(whole.parts[at].marks);
    if (letter !== 'e') expect(referencedSources(q.parts[0].blocks)).toEqual(wanted);
    expect(q.aiMade).toBe(true);
  });

  it('the essay alone is part (a), and its note says so in both languages', () => {
    const [part] = take(ferryDraft(), ['e']).parts;
    expect(hasEssayNote(part)).toBe(true);
    const note = part.blocksBefore![0];
    if (note.kind !== 'paragraph') throw new Error('expected the note');
    expect(plain(note.text.en)).toMatch(/^For part \(a\), /);
    expect(plain(note.text.zh)).toMatch(/^\(a\)部須以短文形式作答/);
  });

  it('several parts share each Source once and are lettered by place, the essay (c)', () => {
    const q = take(ferryDraft(), ['e', 'a', 'b']);
    expect(q.parts.map((p) => p.marks)).toEqual([2, 4, 14]);
    expect(lettersIn(q)).toEqual(['A', 'B', 'C', 'D']);
    expect(lettersIn(take(ferryDraft(), ['a', 'b']))).toEqual(['A', 'B']);
    const note = q.parts[2].blocksBefore![0];
    expect(note.kind === 'paragraph' && plain(note.text.en)).toMatch(/^For part \(c\), /);
  });

  it('is tagged with its own key points, not the rest of the DRQ\'s', () => {
    const d = ferryDraft();
    const two = { ...d, parts: d.parts.map((p, i) => ({ ...p, keyPoint: i === 2 ? 'C.pes' : p.keyPoint })) };
    expect(drqQuestion(two, OPTS).tags).toEqual(['C.ped', 'C.pes']);
    expect(take(two, ['c']).tags).toEqual(['C.pes']);
    expect(take(two, ['a']).tags).toEqual(['C.ped']);
  });
});

describe('which Sources a part needs', () => {
  it.each([
    ['its own words', 'Compare Source C with Source D.', '比較資料C與資料D。', ['A', 'C', 'D']],
    ['one language alone', 'Compare them.', '比較資料B及D。', ['A', 'B', 'D']],
    ['a range', 'Use Sources B to D.', '利用資料B至D。', ['A', 'B', 'C', 'D']],
    ['the sources above', 'Use the above sources.', '利用以上資料。', ['A', 'B', 'C', 'D']],
    ['no Source: a word that only looks like one', 'Name a source of revenue. Resource A is scarce.', '寫出一個收入來源。', ['A']],
  ])('from %s', (_, en, zh, wanted) => {
    expect(sourcesFor(saying(0, en, zh), ['a'])).toEqual(wanted);
  });

  it('from its marking scheme, and from a Source that speaks of another', () => {
    const d = ferryDraft();
    const scheme = structuredClone(d.parts[2].scheme);
    scheme.groups[0].points[0].text = { en: 'There is no bus (Source B)', zh: '沒有巴士（資料B）' };
    expect(sourcesFor(saying(2, 'Explain.', '解釋。', { scheme }), ['c'])).toEqual(['B', 'C']);
    const linked = { ...d, sources: d.sources.map((s) => (s.letter === 'C' ? { ...s, credit: { en: 'Fares as in Source A', zh: '票價見資料A' } } : s)) };
    expect(sourcesFor(linked, ['c'])).toEqual(['A', 'C']);
  });

  it('leaves none out when the part names none', () => {
    expect(sourcesFor(saying(2, 'Explain.', '解釋。', { sources: [], needs: [] }), ['c'])).toEqual(['A', 'B', 'C', 'D']);
  });

  it('the opening line names only the Sources there', () => {
    const d = { ...ferryDraft(), intro: { en: 'Study Sources A to D and answer the questions.', zh: '細閱資料A至D，然後回答問題。' } };
    const intro = (q: StructuredQuestion) => (q.blocks[0].kind === 'paragraph' ? [plain(q.blocks[0].text.en), plain(q.blocks[0].text.zh)] : []);
    expect(intro(take(d, ['c']))).toEqual(['Study Source C and answer the questions.', '細閱資料C，然後回答問題。']);
    expect(intro(take(d, ['b']))).toEqual(['Study Sources A and B and answer the questions.', '細閱資料A及B，然後回答問題。']);
    expect(intro(take(d, ['e']))).toEqual([d.intro.en, d.intro.zh]);
  });
});

describe('a part that speaks of another part', () => {
  const uses = () => saying(1, 'Using your answer in (a), explain whether demand is elastic.', '根據你在(a)的答案，解釋需求是否富彈性。');

  it('asks for it, once, until it is ticked', () => {
    expect(partsAsked(uses(), ['b'])).toEqual([{ by: 'b', needs: 'a' }]);
    expect(partsAsked(uses(), ['a', 'b'])).toEqual([]);
    expect(partsAsked(uses(), ['c'])).toEqual([]);
    expect(partsAsked(saying(3, 'Explain.', '試用(b)部及(c)部的答案解釋。'), ['d'])).toEqual([{ by: 'd', needs: 'b' }, { by: 'd', needs: 'c' }]);
  });

  it('every part of the ferry DRQ stands alone', () => {
    for (const { letter } of drqPieces(ferryDraft())) expect(partsAsked(ferryDraft(), [letter])).toEqual([]);
  });

  it('is told that part\'s new letter; a list of its own keeps its letters', () => {
    const d = saying(3, 'With your answers in parts (b) and (c), compare (b) price and (c) income.', '根據(b)及(c)的答案，比較(b) 價格與收入。');
    const text = (side: Side) => drqText({ ...take(d, ['b', 'c', 'd']), blocks: [] }, side);
    expect(text('en')).toContain('With your answers in parts (a) and (b), compare (b) price and (c) income.');
    expect(text('zh')).toContain('根據(a)及(b)的答案，比較(b) 價格與收入。');
  });
});
