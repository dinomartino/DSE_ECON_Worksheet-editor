import { describe, expect, it } from 'vitest';
import { drqQuestion, type DrqDraft } from '@/drqDraft';
import { drqText } from '@/drqDraft/exampleText';
import { ferryDraft } from '@/test/drqFixture';
import { hasEssayNote, referencedSources, sourceLetter } from './drq';
import { drqHeldBy, drqPartsOf, partKeysIn, partsAsked, sourcesForParts, takeDrqParts } from './drqParts';
import { createMcqQuestion } from './factories';
import { copyQuestion, rootIdOf } from './lineage';
import { questionMarks } from './marks';
import { bi, plain } from './text';
import type { Side } from './textSlots';
import type { SourceBlock, StructuredQuestion } from './types';

/** Some parts of a DRQ as a question of their own (k-1078 step 5, u-055m), on the made-up ferry DRQ. */

const OPTS = { answerSpace: true };
const keysOf = (q: StructuredQuestion, letters: readonly string[]) => drqPartsOf(q).filter((p) => letters.includes(p.letter)).map((p) => p.key);
const takeFrom = (q: StructuredQuestion, letters: readonly string[]) => takeDrqParts(q, keysOf(q, letters)) as StructuredQuestion;
const take = (draft: DrqDraft, letters: string[]) => takeFrom(drqQuestion(draft, OPTS), letters);
const sourcesFor = (draft: DrqDraft, letters: string[]) => {
  const q = drqQuestion(draft, OPTS);
  return sourcesForParts(q, keysOf(q, letters));
};
const asked = (draft: DrqDraft, letters: string[]) => {
  const q = drqQuestion(draft, OPTS);
  return partsAsked(q, keysOf(q, letters));
};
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
    const at = drqPartsOf(whole).findIndex((p) => p.letter === letter);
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

  it('is its own question in a list, not another version of the whole; all of them, or none, is the whole', () => {
    const q = drqQuestion(ferryDraft(), OPTS);
    const [a, b] = drqPartsOf(q);
    expect(rootIdOf(takeFrom(q, ['a']))).toBe(`${rootIdOf(q)}/${a.key}`);
    expect(rootIdOf(takeFrom(q, ['b', 'a']))).toBe(`${rootIdOf(q)}/${[a.key, b.key].sort().join('+')}`);
    for (const keys of [undefined, [], ['gone'], drqPartsOf(q).map((p) => p.key)]) expect(takeDrqParts(q, keys)).toBe(q);
  });

  it('leaves the question it is taken from as it was', () => {
    const q = drqQuestion(ferryDraft(), OPTS);
    const before = structuredClone(q);
    takeFrom(q, ['c', 'e']);
    expect(q).toEqual(before);
  });

  it('a word in bold inside "Source C" or "(b)" is still read and moved', () => {
    const q = drqQuestion(ferryDraft(), OPTS);
    const split = { en: [{ text: 'With your answer in (' }, { text: 'b', bold: true }, { text: '), read Source ' }, { text: 'D', bold: true }, { text: ' again.' }], zh: [] };
    const parts = q.parts.map((p, i) => (i === 2 ? { ...p, blocks: [{ kind: 'paragraph' as const, id: 'x', text: split }] } : p));
    const part = takeFrom({ ...q, parts }, ['b', 'c']);
    expect(lettersIn(part)).toEqual(['A', 'B', 'D']);
    const words = part.parts[1].blocks[0];
    expect(words.kind === 'paragraph' && plain(words.text.en)).toBe('With your answer in (a), read Source D again.');
    expect(words.kind === 'paragraph' && words.text.en.some((r) => r.bold && r.text === 'D')).toBe(true);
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
    expect(asked(uses(), ['b'])).toEqual([{ by: 'b', needs: 'a' }]);
    expect(asked(uses(), ['a', 'b'])).toEqual([]);
    expect(asked(uses(), ['c'])).toEqual([]);
    expect(asked(saying(3, 'Explain.', '試用(b)部及(c)部的答案解釋。'), ['d'])).toEqual([{ by: 'd', needs: 'b' }, { by: 'd', needs: 'c' }]);
  });

  it('every part of the ferry DRQ stands alone', () => {
    for (const letter of ['a', 'b', 'c', 'd', 'e']) expect(asked(ferryDraft(), [letter])).toEqual([]);
  });

  it('is told that part\'s new letter; a list of its own keeps its letters', () => {
    const d = saying(3, 'With your answers in parts (b) and (c), compare (b) price and (c) income.', '根據(b)及(c)的答案，比較(b) 價格與收入。');
    const text = (side: Side) => drqText({ ...take(d, ['b', 'c', 'd']), blocks: [] }, side);
    expect(text('en')).toContain('With your answers in parts (a) and (b), compare (b) price and (c) income.');
    expect(text('zh')).toContain('根據(a)及(b)的答案，比較(b) 價格與收入。');
  });
});

describe('which questions have parts to choose', () => {
  it('a DRQ of two parts or more; not one part alone, an MC, or a long question with no Source', () => {
    const q = drqQuestion(ferryDraft(), OPTS);
    expect(drqPartsOf(q).map((p) => [p.letter, p.marks])).toEqual([['a', 2], ['b', 4], ['c', 4], ['d', 4], ['e', 14]]);
    expect(drqPartsOf(takeFrom(q, ['c']))).toEqual([]);
    expect(drqPartsOf(createMcqQuestion())).toEqual([]);
    expect(drqPartsOf({ ...q, blocks: q.blocks.filter((b) => b.kind !== 'source') })).toEqual([]);
  });
});

describe('what a paper holds already', () => {
  const q = drqQuestion(ferryDraft(), OPTS);
  const inPaper = (letters?: string[]) => copyQuestion(letters ? takeFrom(q, letters) : q, 'bank');

  it('a part there on its own, or in the whole DRQ, is held; the others and the whole are not', () => {
    const [, , c] = drqPartsOf(q);
    expect([...partKeysIn([inPaper(['c'])])]).toEqual([c.key]);
    const held = drqHeldBy([inPaper(['c'])]);
    expect(['a', 'b', 'c', 'd', 'e'].filter((l) => held(takeFrom(q, [l])))).toEqual(['c']);
    expect(held(takeFrom(q, ['b', 'c']))).toBe(false);
    expect(held(q)).toBe(false);
    expect(drqHeldBy([inPaper()])(takeFrom(q, ['a', 'e']))).toBe(true);
  });

  it('a question with no Source is never judged by its parts', () => {
    const plainLq = { ...q, blocks: [], stem: bi('', '') } as StructuredQuestion;
    expect(drqHeldBy([plainLq])(plainLq)).toBe(false);
  });
});
