import { expect, it } from 'vitest';
import { newsBrief } from './brief';
import { factProblems, hasProblem, summaryProblems, usableFacts } from './check';
import { keepReading, readKeptReading, readKeptSource } from './kept';
import type { NewsFact, NewsReading, NewsSource } from './types';

// Everything here is made up.
const ARTICLE = 'The Harbour Ferry Company said on Monday that its adult fare would rise by 20% to $6 from December. The company said the new fare would help it pay for cleaner boats and longer hours.';
const S1: NewsSource = { id: 'S1', kind: 'link', outlet: 'Made-up Daily', date: '2026-11-02', title: 'Ferry fares to rise', url: 'https://news.example.com/ferry', text: ARTICLE };
const fact = (id: string, en: string, zh = '', patch: Partial<NewsFact> = {}): NewsFact => ({ id, text: { en, zh }, source: 'S1', clear: true, why: { en: '', zh: '' }, ...patch });
const reading = (facts: NewsFact[], patch: Partial<NewsReading> = {}): NewsReading => ({
  summary: { en: 'A ferry firm charges adults 20% more.', zh: '渡輪公司向成人加價20%。' },
  facts,
  missing: [{ en: 'What a bus costs', zh: '' }],
  concepts: [{ code: 'C.ped', fit: 'in', why: { en: 'Riders respond to the fare', zh: '' } }],
  whyNone: { en: '', zh: '' },
  ...patch,
});
/** Saved, then read back from the file. */
const reopened = (r: NewsReading, sources: NewsSource[]) => {
  const kept = JSON.parse(JSON.stringify(keepReading(r, sources))) as ReturnType<typeof keepReading>;
  return { reading: readKeptReading(kept.reading)!, sources: kept.sources.flatMap((s) => readKeptSource(s) ?? []), raw: JSON.stringify(kept), copied: kept.copied };
};

it('keeps our words and whose they are, and nothing of the article', () => {
  const copied = 'the new fare would help it pay for cleaner boats and longer hours';
  const { raw, copied: left, reading: back, sources } = reopened(
    reading([fact('F1', 'Adults pay 20% more'), fact('F2', `It said ${copied}`)], {
      missing: [{ en: `Whether ${copied}`, zh: '' }],
      concepts: [{ code: 'C.ped', why: { en: copied, zh: '' } }],
    }),
    [S1],
  );
  for (const theirs of ['Ferry fares to rise', 'example.com', 'cleaner boats', 'said on Monday']) expect(raw).not.toContain(theirs);
  expect(left).toBe(1);
  expect(back.facts.map((f) => f.id)).toEqual(['F1']);
  expect(back.concepts).toEqual([{ code: 'C.ped', why: { en: '', zh: '' } }]);
  expect(back.missing).toEqual([]);
  expect(sources).toEqual([{ id: 'S1', kind: 'link', outlet: 'Made-up Daily', date: '2026-11-02', title: '', url: '', text: '', kept: true }]);
  // A copied summary goes too, and is counted.
  expect(keepReading(reading([], { summary: { en: copied, zh: '' } }), [S1])).toMatchObject({ copied: 1, reading: { summary: { en: '', zh: '' } } });
});

it('a reopened fact is as usable as it was; a new figure needs the article again', () => {
  const before = reading([fact('F1', 'Adults pay 20% more'), fact('F2', 'Fuel costs rose 75%'), fact('F3', 'It may close', '', { clear: false })]);
  const { reading: back, sources } = reopened(before, [S1]);
  expect(usableFacts(before, [S1]).map((f) => f.id)).toEqual(['F1']);
  expect(usableFacts(back, sources).map((f) => f.id)).toEqual(['F1']);
  const [f1, f2] = back.facts;
  expect(factProblems({ ...f1, text: { en: 'Grown-ups are charged 20% more', zh: '成人多付20%' } }, sources)).toMatchObject({ textless: true, untraced: [] });
  expect(factProblems({ ...f1, text: { en: 'Adults pay 25% more', zh: '' } }, sources).untraced).toEqual(['25']);
  expect(factProblems(f2, sources).untraced).toEqual(['75']);
  expect(summaryProblems(back.summary, sources, null, back.known).untraced).toEqual([]);
  expect(summaryProblems({ en: '30% more', zh: '' }, sources, null, back.known).untraced).toEqual(['30']);
  // The article given again: looked up as before.
  const again = [{ ...sources[0], text: ARTICLE }];
  expect(factProblems({ ...f1, text: { en: 'It costs $6', zh: '' } }, again).untraced).toEqual([]);
  expect(factProblems({ ...f1, text: { en: 'It costs $6', zh: '' } }, sources).untraced).toEqual(['6']);
});

it('saving a reopened topic again loses nothing, however often', () => {
  const once = reopened(reading([fact('F1', 'Adults pay 20% more, $6 in all'), fact('F2', 'Fuel costs rose 75%')]), [S1]);
  const twice = reopened(once.reading, once.sources);
  expect(twice.raw).toBe(once.raw);
  // A figure taken out and put back is still a known one.
  const cut = { ...once.reading, facts: [{ ...once.reading.facts[0], text: { en: 'Adults pay more', zh: '' } }] };
  const { reading: back, sources } = reopened(cut, once.sources);
  expect(hasProblem(factProblems({ ...back.facts[0], text: { en: 'Adults pay $6', zh: '' } }, sources))).toBe(false);
});

it('a DRQ from a reopened topic never claims it was compared with every article', () => {
  const { reading: back, sources } = reopened(reading([fact('F1', 'Adults pay 20% more')]), [S1]);
  const S2: NewsSource = { ...S1, id: 'S2', kept: undefined };
  expect(newsBrief(back, sources, ['en'])).toMatchObject({ news: [{ text: 'Adults pay 20% more', outlet: 'Made-up Daily' }], articles: [] });
  expect(newsBrief(back, [...sources, S2], ['en']).articles).toEqual([]);
  expect(newsBrief(back, [{ ...sources[0], text: ARTICLE }, S2], ['en']).articles).toHaveLength(2);
});

it('a damaged piece is left out, and an article slipped into a file is not read back', () => {
  expect(readKeptReading({ facts: [] })).toBeUndefined();
  expect(readKeptReading(null)).toBeUndefined();
  const back = readKeptReading({ summary: { en: 'a', zh: '' }, facts: [{ id: 'F1' }, 3, { id: 'F2', text: { en: 'b', zh: '' }, source: 'S1', clear: 'yes' }], concepts: [null, { code: 'C.ped', fit: 'odd' }] })!;
  expect(back.facts).toMatchObject([{ id: 'F2', clear: false, known: [] }]);
  expect(back.concepts).toEqual([{ code: 'C.ped', why: { en: '', zh: '' } }]);
  expect(readKeptSource({ ...S1 })).toMatchObject({ title: '', url: '', text: '', kept: true });
  expect(readKeptSource({ id: 'S1', kind: 'video' })).toBeUndefined();
});
