import { expect, it } from 'vitest';
import { newsBrief } from './brief';
import type { NewsFact, NewsSource } from './types';

// Everything here is made up.
const source = (id: string, text: string, patch: Partial<NewsSource> = {}): NewsSource => ({ id, kind: 'link', outlet: 'Made-up Daily', date: '2026-11-03', title: 'Ferry news', url: 'https://news.example.com/a', text, ...patch });
const fact = (id: string, en: string, zh: string, patch: Partial<NewsFact> = {}): NewsFact => ({ id, text: { en, zh }, source: 'S1', clear: true, why: { en: 'because', zh: '' }, ...patch });
const S1 = source('S1', 'The company said adult fares would go up by 20% from December. It may cut 3 sailings.');
const TABLE = source('S2', 'Year\tRiders\n2025\t40,000', { kind: 'table', outlet: 'Transport Office', date: '', url: '' });
const concepts = [{ code: 'C.ped', why: { en: 'Riders respond', zh: '' } }];

it('only the facts left as usable go on, each with whose it is; never a link', () => {
  const facts = [
    fact('F1', 'Adults pay 20% more', '成人票加20%'),
    fact('F2', 'Perhaps 3 fewer boats', '', { clear: false }),
    fact('F3', 'Fares rose 30%', ''),
    fact('F4', 'There were 40,000 riders', '', { source: 'S2' }),
    fact('F5', 'Said nowhere', '', { source: 'S9' }),
  ];
  const brief = newsBrief({ facts, concepts }, [S1, TABLE], ['en', 'zh']);
  expect(brief).toEqual({
    news: [
      { text: 'Adults pay 20% more / 成人票加20%', outlet: 'Made-up Daily', date: '2026-11-03' },
      { text: 'There were 40,000 riders', outlet: 'Transport Office', date: '', table: true },
    ],
    articles: [{ label: 'Made-up Daily, 2026-11-03', text: `Ferry news\n${S1.text}` }],
    keyPoints: ['C.ped'],
    unnamed: [],
  });
  expect(JSON.stringify(brief)).not.toContain('example.com');
});

it('a source with no outlet is named, but only when one of its facts is used', () => {
  const nameless = { ...S1, outlet: ' ' };
  const f = fact('F1', 'Adults pay 20% more', '');
  expect(newsBrief({ facts: [f], concepts }, [nameless], ['en']).unnamed).toEqual(['S1']);
  expect(newsBrief({ facts: [{ ...f, clear: false }], concepts }, [nameless], ['en'])).toMatchObject({ news: [], unnamed: [] });
});
