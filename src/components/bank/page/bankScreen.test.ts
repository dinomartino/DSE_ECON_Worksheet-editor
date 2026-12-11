import type { Glossary } from '@/glossary';
import { describe, expect, it } from 'vitest';
import { groupRows } from '@/library/group';
import { rowsOf } from '@/library/indexer';
import type { SlotQuery } from '@/library/slotMatch';
import { docWith, partedQuestion, row, choiceQuestion } from '@/library/testKit';
import { cartTopicLabel } from './bankCart';
import {
  alsoInText,
  mcqTextTopics,
  entryIndex,
  partsTesting,
  testsThisText,
  testsWhatText,
  topicsByPart,
  latestClassUsage,
  levelForSearch,
  levelUp,
  parseLevel,
  railOrder,
  railSections,
  serializeLevel,
  suggestionLabel,
  suggestTopics,
  termsByTopic,
  TOPICS_LEVEL,
  type BankLevel,
  patternTopicsOf,
  pickCandidates,
  pickCodes,
} from './bankScreen';
import { slotsMatching } from '@/library/slotMatch';
import { viewSectionsForType } from '@/model/mcqView';
import { coverage, hasTopic, traySummary } from './bankPage';

describe('levels', () => {
  it('goes up one level at a time, and home from the topics', () => {
    expect(levelUp({ kind: 'review', topic: 'C' })).toEqual(TOPICS_LEVEL);
    expect(levelUp({ kind: 'untagged' })).toEqual(TOPICS_LEVEL);
    expect(levelUp(TOPICS_LEVEL)).toBe('home');
  });

  it('typing on the topics opens search results; emptying a search goes back', () => {
    const search = levelForSearch(TOPICS_LEVEL, 'elasticity');
    expect(search).toEqual({ kind: 'review', topic: 'all', search: true });
    expect(levelForSearch(search, '  ')).toEqual(TOPICS_LEVEL);
    expect(levelForSearch(TOPICS_LEVEL, ' ')).toEqual(TOPICS_LEVEL);
  });

  it('text inside a topic, or on All questions, narrows in place', () => {
    const topic: BankLevel = { kind: 'review', topic: 'C' };
    expect(levelForSearch(topic, 'tax')).toBe(topic);
    expect(levelForSearch(topic, '')).toBe(topic);
    const all: BankLevel = { kind: 'review', topic: 'all' };
    expect(levelForSearch(all, '')).toBe(all);
  });

  it('round-trips a stored level and refuses anything it does not know', () => {
    for (const level of [TOPICS_LEVEL, { kind: 'untagged' }, { kind: 'untagged', pick: true }, { kind: 'review', topic: '@mcq:elasticity' }, { kind: 'review', topic: 'C.intervention' }, { kind: 'review', topic: 'E.policy' }, { kind: 'review', topic: 'all' }] as BankLevel[]) {
      expect(parseLevel(serializeLevel(level))).toEqual(level);
    }
    expect(parseLevel(serializeLevel({ kind: 'review', topic: 'all', search: true }))).toEqual(TOPICS_LEVEL);
    // An EDB code an older build stored is not a view code: back to the topics.
    expect(parseLevel('{"kind":"review","topic":"C.ped"}')).toEqual(TOPICS_LEVEL);
    expect(parseLevel('{"kind":"review","topic":"Z.nope"}')).toEqual(TOPICS_LEVEL);
    expect(parseLevel('not json')).toEqual(TOPICS_LEVEL);
    expect(parseLevel(null)).toEqual(TOPICS_LEVEL);
  });
});

describe('railSections', () => {
  it('sections a section by MCQ topic in list order, then codes to pick, then General for the section alone', () => {
    const groups = groupRows([
      row({ rootId: 'ped', tags: ['C.ped'], docUpdatedAt: '2026-03-01T00:00:00.000Z' }),
      row({ rootId: 'eq', tags: ['C.equilibrium'], docUpdatedAt: '2026-02-01T00:00:00.000Z' }),
      row({ rootId: 'coarse', tags: ['C', 'free tag'], docUpdatedAt: '2026-01-01T00:00:00.000Z' }),
      row({ rootId: 'ped2', tags: ['C.ped', 'C.surplus'], docUpdatedAt: '2025-12-01T00:00:00.000Z' }),
    ]);
    const sections = railSections(groups, 'C');
    expect(sections.map((s) => [s.key, s.label, s.entries.map((e) => e.group.rootId)])).toEqual([
      ['@mcq:elasticity', 'Elasticity', ['ped', 'ped2']],
      ['@mcq:consumer-producer-surplus', 'Consumer/Producer Surplus', ['ped2']],
      ['C.equilibrium', 'Demand, supply and price · pick the topic', ['eq']],
      ['general', 'General', ['coarse']],
    ]);
    expect(railOrder(sections).map((e) => e.group.rootId)).toEqual(['ped', 'ped2', 'ped2', 'eq', 'coarse']);
  });

  it('a question under two MCQ topics is listed under each, saying where else', () => {
    const groups = groupRows([row({ rootId: 'x', tags: ['C.surplus', 'C.ped'] })]);
    const sections = railSections(groups, 'C');
    // List order: Elasticity before Surplus, whatever order the tags were given in.
    expect(sections.map((s) => [s.key, s.entries.map((e) => e.alsoIn)])).toEqual([
      ['@mcq:elasticity', [['Consumer/Producer Surplus']]],
      ['@mcq:consumer-producer-surplus', [['Elasticity']]],
    ]);
    const order = railOrder(sections);
    expect(new Set(order.map((e) => e.key)).size).toBe(2);
    expect(order.map((e) => e.query)).toEqual([{ topic: '@mcq:elasticity' }, { topic: '@mcq:consumer-producer-surplus' }]);
  });

  it('All questions lists a question under every coarse topic it touches', () => {
    const groups = groupRows([row({ rootId: 'x', tags: ['C.ped', 'I.fiscal'] })]);
    const sections = railSections(groups, 'all');
    expect(sections.map((s) => [s.key, s.entries.map((e) => [e.query, e.alsoIn])])).toEqual([
      ['C', [[{ topic: 'C' }, ['I · Macroeconomic Problems and Policies']]]],
      ['I', [[{ topic: 'I' }, ['C · Market and Price']]]],
    ]);
  });

  it('General asks after the coarse topic, No topic after nothing', () => {
    const general = railSections(groupRows([row({ rootId: 'g', tags: ['C'] })]), 'C');
    expect(general[0].entries[0].query).toEqual({ topic: 'C' });
    const none = railSections(groupRows([row({ rootId: 'n', tags: ['mine'] })]), 'all');
    expect(none[0].entries[0].query).toBeUndefined();
  });

  it('search results and All questions are sectioned by coarse topic, untagged last', () => {
    const groups = groupRows([
      row({ rootId: 'none', tags: ['my tag'] }),
      row({ rootId: 'd', tags: ['D.structure'] }),
      row({ rootId: 'a', tags: ['A'] }),
    ]);
    expect(railSections(groups, 'all').map((s) => [s.key, s.label])).toEqual([
      ['A', 'A · Basic Economic Concepts'],
      ['D', 'D · Competition and Market Structure'],
      ['none', 'No topic'],
    ]);
  });

  it('an MCQ topic, or a code to pick, is one section', () => {
    const groups = groupRows([row({ rootId: 'x', tags: ['C.ped'] }), row({ rootId: 'y', tags: ['C.intervention'] })]);
    expect(railSections(groups, '@mcq:elasticity').map((s) => s.key)).toEqual(['@mcq:elasticity']);
    expect(railSections(groups, 'C.intervention').map((s) => s.key)).toEqual(['C.intervention']);
    expect(railSections([], 'C')).toEqual([]);
  });
});

describe('suggestTopics', () => {
  it('ranks the same worksheet first: most questions, then nearest, then the whole bank', () => {
    const rows = [
      row({ docId: 'w', rootId: 't', number: 5, tags: [] }),
      row({ docId: 'w', rootId: 'a', number: 1, tags: ['H.money-demand'] }),
      row({ docId: 'w', rootId: 'b', number: 2, tags: ['H.money-demand', 'I.cycles'] }),
      row({ docId: 'w', rootId: 'c', number: 6, tags: ['H.interest', 'my free tag'] }),
      row({ docId: 'w', rootId: 'd', number: 9, tags: ['F.price-level'] }),
      // Elsewhere: Elasticity is the most used overall, then Positive & Normative statements.
      // A code with several MCQ topics (C.intervention) is still to be sorted, never offered.
      row({ docId: 'y', rootId: 'h', tags: ['C.intervention'] }),
      row({ docId: 'x', rootId: 'e', tags: ['C.ped'] }),
      row({ docId: 'x', rootId: 'f', tags: ['C.ped'] }),
      row({ docId: 'y', rootId: 'g', tags: ['A.positive-normative'] }),
    ];
    const target = rows[0];
    const best = ['@mcq:money-demand', '@mcq:money-market-equilibrium', '@mcq:business-cycle', '@mcq:real-nominal-gdp', '@mcq:elasticity'];
    expect(suggestTopics(target, rows)).toEqual(best);
    expect(suggestTopics(target, rows, 7)).toEqual([...best, '@mcq:positive-normative-statements']);
  });

  it('with nothing tagged nearby, offers the most-used topics; with nothing tagged at all, none', () => {
    const rows = [
      row({ docId: 'w', rootId: 't', tags: [] }),
      row({ docId: 'x', rootId: 'a', tags: ['E.equity'] }),
      row({ docId: 'x', rootId: 'b', tags: ['J.bop'] }),
      row({ docId: 'y', rootId: 'c', tags: ['J.bop'] }),
    ];
    expect(suggestTopics(rows[0], rows)).toEqual(['@mcq:balance-of-payment', '@mcq:equity']);
    expect(suggestTopics(rows[0], [rows[0]])).toEqual([]);
  });

  it('puts the topics the question\'s own words point to first, three at most, then the neighbours', () => {
    const rows = [
      row({ docId: 'w', rootId: 't', number: 2, tags: [] }),
      row({ docId: 'w', rootId: 'a', number: 1, tags: ['H.money-demand'] }),
      row({ docId: 'x', rootId: 'b', tags: ['C.ped'] }),
    ];
    // The text's topics arrive as MCQ topics (mcqTextTopics); three at most.
    const text = [{ code: '@mcq:price-ceiling' }, { code: '@mcq:function-of-money' }, { code: '@mcq:basic-supply-demand' }, { code: '@mcq:consumer-producer-surplus' }];
    expect(suggestTopics(rows[0], rows, 5, text)).toEqual([
      '@mcq:price-ceiling',
      '@mcq:function-of-money',
      '@mcq:basic-supply-demand',
      '@mcq:money-demand',
      '@mcq:elasticity',
    ]);
    // An EDB code, a section or a code this build does not know is never offered.
    expect(suggestTopics(rows[0], rows, 5, [{ code: 'C.later' }, { code: 'C.intervention' }, { code: 'C' }])).toEqual(['@mcq:money-demand', '@mcq:elasticity']);
    // Nothing tagged anywhere: the text alone still suggests.
    expect(suggestTopics(rows[0], [rows[0]], 5, [{ code: '@mcq:in-trade-concept' }])).toEqual(['@mcq:in-trade-concept']);
  });

  it('turns glossary hits on EDB codes into MCQ topics, naming the topic a term names', () => {
    expect(mcqTextTopics([{ code: 'C.intervention', hits: 1, terms: ['price ceiling'] }])).toEqual([
      { code: '@mcq:price-ceiling', hits: 1, terms: ['price ceiling'] },
    ]);
    // One MCQ topic: that topic; hits on the same topic merge, most mentioned first.
    expect(
      mcqTextTopics([
        { code: 'C.ped', hits: 1, terms: ['elasticity'] },
        { code: 'C.pes', hits: 2, terms: ['pes'] },
        { code: 'C.surplus', hits: 1, terms: ['surplus'] },
      ]).map((topic) => [topic.code, topic.hits]),
    ).toEqual([['@mcq:elasticity', 3], ['@mcq:consumer-producer-surplus', 1]]);
  });

  it('names the terms behind each suggestion from the text, in both languages', () => {
    const glossary = { entries: [{ en: 'price ceiling', preferred: '價格上限' }, { en: 'shortage', preferred: '短缺' }] as unknown as Glossary['entries'] };
    const hits = [
      { code: 'C.intervention', hits: 1, terms: ['price ceiling'] },
      { code: 'C.equilibrium', hits: 1, terms: ['shortage'] },
    ];
    expect([...termsByTopic(hits, ['C.intervention', 'H.money'], glossary)]).toEqual([['C.intervention', ['price ceiling 價格上限']]]);
    expect(termsByTopic(hits, ['C.intervention'], null).size).toBe(0);
  });

  it('never counts the question itself, or a copy of it', () => {
    const rows = [row({ docId: 'w', rootId: 't', tags: [] }), row({ docId: 'w', rootId: 't', tags: ['G.ad'] })];
    // The copy's tag still counts overall (it is a real use), but not as a neighbour.
    expect(suggestTopics(rows[0], rows)).toEqual(['@mcq:adas']);
  });

  it('reads the class on the most recently sat paper and counts the questions its cohort has seen', () => {
    const rows = [
      // 4B in 2024-25 and 5A in 2025-26 are both DSE 2027.
      row({ docId: 'old', rootId: 'e', classes: ['4B'], usedOn: '2025-01-01' }),
      row({ docId: 'new', rootId: 'b', classes: [' 5A '], usedOn: '2026-03-01' }),
      row({ docId: 'mock', rootId: 'a', classes: ['5a'], usedOn: '2026-01-01' }),
      // Edited this month but sat long ago, a bank, and a draft: none is the latest use.
      row({ docId: 'tagged', rootId: 'f', classes: ['6C'], usedOn: '2024-03-01', docUpdatedAt: '2026-09-28T00:00:00.000Z' }),
      row({ docId: 'bank', rootId: 'c', classes: ['5A'], docKind: 'bank', usedOn: '2026-09-01' }),
      row({ docId: 'x', rootId: 'd', usedOn: '2026-09-02' }),
    ];
    const usage = latestClassUsage(rows)!;
    expect(usage).toMatchObject({ label: '5A · DSE 2027', used: 3, total: 6 });
    expect(usage.choice).toMatchObject({ id: 'dse:2027', target: { cohort: 2027 } });
    expect(latestClassUsage([row({ classes: ['Econ X'] })])).toMatchObject({ label: 'Class Econ X', used: 1, total: 1 });
    expect(latestClassUsage([row({})])).toBeUndefined();
  });

  it('labels a key by its coarse code and own name, in the view language', () => {
    expect(suggestionLabel('H.money-supply', 'en')).toEqual({ code: 'H', name: 'Money supply' });
    expect(suggestionLabel('H.money-supply', 'zh')).toEqual({ code: 'H', name: '貨幣供應' });
    expect(suggestionLabel('C', 'bilingual')).toEqual({ code: 'C', name: 'Market and Price', zh: '市場與價格' });
    expect(suggestionLabel('C.new')).toEqual({ code: 'C.new', name: 'C.new' });
  });
});

describe('a question tagged by part on the review page', () => {
  // (a) Law of demand, its (ii) on PED of its own; (b) Fiscal policy.
  const question = partedQuestion([{ tags: ['C.law-of-demand'], subs: [undefined, ['C.ped']] }, { tags: ['I.fiscal'] }]);
  const [lq] = rowsOf(docWith([question]));
  const labels = (query: SlotQuery) => partsTesting(lq, query).map((slot) => slot.label);

  it('is listed under each topic of the section (a long question’s LQ topics), each entry naming the other', () => {
    const sections = railSections(groupRows([lq]), 'C');
    expect(sections.map((s) => [s.key, s.entries.map((e) => [e.query, e.alsoIn])])).toEqual([
      ['@lq:relative-price', [[{ topic: '@lq:relative-price' }, ['Elasticity']]]],
      ['@mcq:elasticity', [[{ topic: '@mcq:elasticity' }, ['Relative Price']]]],
    ]);
    expect(alsoInText(sections[0].entries[0].alsoIn)).toBe('Also in Elasticity');
    expect(alsoInText([])).toBeUndefined();
  });

  it('says which part tests the heading, a part standing for its sub-parts when all match', () => {
    expect(labels({ topic: 'C.law-of-demand' })).toEqual(['(a)(i)']);
    expect(labels({ topic: 'C.ped' })).toEqual(['(a)(ii)']);
    expect(labels({ topic: 'C' })).toEqual(['(a)']);
    expect(labels({ topic: 'I' })).toEqual(['(b)']);
    // Every part, or none: nothing to say.
    expect(labels({ topic: 'J' })).toEqual([]);
    expect(partsTesting(lq, undefined)).toEqual([]);
    const [whole] = rowsOf(docWith([partedQuestion([{ tags: ['C.ped'] }, { tags: ['C.ped'] }])]));
    expect(partsTesting(whole, { topic: 'C.ped' })).toEqual([]);
  });

  it('reads in plain words', () => {
    expect(testsThisText(['(a)'])).toBe('Part (a) tests this');
    expect(testsThisText(['(a)(ii)', '(c)'])).toBe('Parts (a)(ii) and (c) test this');
    expect(testsThisText(['(a)', '(b)', '(d)'])).toBe('Parts (a), (b) and (d) test this');
    expect(testsThisText([])).toBeUndefined();
    expect(testsWhatText(['(a)(ii)'], { topic: 'C.ped' })).toBe('Part (a)(ii) tests Price elasticity of demand');
    expect(testsWhatText(['(a)', '(b)'], { pattern: { topic: 'C.ped', typeId: lq.typeId, name: 'Calculate PED' } })).toBe(
      'Parts (a) and (b) test Calculate PED',
    );
    expect(testsWhatText([], { topic: 'C' })).toBeUndefined();
  });

  it('lists a question once per 題型 it carries for the MCQ topic, parts apart', () => {
    const two = partedQuestion([{ tags: ['C.ped', 'C.ped::Calculate PED'] }, { tags: ['C.ped', 'C.ped::Factors'] }]);
    const [row2] = rowsOf(docWith([two]));
    const [ped] = railSections(groupRows([row2]), '@mcq:elasticity');
    expect(ped.parts!.map((p) => [p.label, p.entries.map((e) => e.alsoIn)])).toEqual([
      ['Calculate PED', [['Factors']]],
      ['Factors', [['Calculate PED']]],
    ]);
    expect(ped.parts!.map((p) => partsTesting(row2, p.entries[0].query).map((slot) => slot.label))).toEqual([['(a)'], ['(b)']]);
    // Keys are unique and safe in a DOM attribute and a selector.
    const keys = ped.entries.map((e) => e.key);
    expect(new Set(keys).size).toBe(2);
    expect(keys.some((key) => key.includes('\u0000'))).toBe(false);
    // The sub-topic itself: every part tests it, so nothing is said.
    expect(partsTesting(row2, { topic: 'C.ped' })).toEqual([]);
  });

  it('steps through entries, and the stage keeps the heading it was reached under', () => {
    const order = railOrder(railSections(groupRows([lq, row({ rootId: 'other', tags: ['C.ped'] })]), 'C'));
    expect(order.map((e) => e.group.rootId)).toEqual([lq.rootId, lq.rootId, 'other']);
    expect(entryIndex(order, lq.rootId, order[1].key)).toBe(1);
    expect(entryIndex(order, lq.rootId, undefined)).toBe(0);
    expect(entryIndex(order, lq.rootId, order[2].key)).toBe(0);
    expect(entryIndex(order, 'gone', undefined)).toBe(-1);
    expect(entryIndex(order, undefined, order[0].key)).toBe(-1);
  });

  it('shows its topics by part, and as one list when every part tests the same', () => {
    expect(topicsByPart(lq)).toEqual([
      { label: '(a)(i)', tags: ['C.law-of-demand'] },
      { label: '(a)(ii)', tags: ['C.ped'] },
      { label: '(b)', tags: ['I.fiscal'] },
    ]);
    const [same] = rowsOf(docWith([partedQuestion([{ tags: ['C.ped'], subs: [undefined, ['C.ped']] }, { tags: ['I.fiscal'] }])]));
    expect(topicsByPart(same)).toEqual([
      { label: '(a)', tags: ['C.ped'] },
      { label: '(b)', tags: ['I.fiscal'] },
    ]);
    const [whole] = rowsOf(docWith([partedQuestion([{ tags: ['C.ped'] }, { tags: ['C.ped'] }])]));
    expect(topicsByPart(whole)).toBeUndefined();
    expect(topicsByPart(row({ tags: ['C.ped'] }))).toBeUndefined();
  });

  it('reads in the cart by its first part’s topic', () => {
    expect(cartTopicLabel(lq.tags)).toBe('C · Relative Price & Law of Demand +2');
  });
});

describe('slotsMatching: which part tests it', () => {
  const question = partedQuestion([
    { tags: ['C.ped', 'C.ped::Calculate PED'] },
    { tags: ['C.intervention'], subs: [undefined, ['D.structure']] },
  ]);
  const [lq] = rowsOf(docWith([question]));

  it('names the leaves whose topics match, a coarse topic taking its sub-topics', () => {
    expect(slotsMatching(lq, { topic: 'C.ped' }).map((slot) => slot.label)).toEqual(['(a)']);
    expect(slotsMatching(lq, { topic: 'C.intervention' }).map((slot) => slot.label)).toEqual(['(b)(i)']);
    expect(slotsMatching(lq, { topic: 'C' }).map((slot) => slot.label)).toEqual(['(a)', '(b)(i)']);
    expect(slotsMatching(lq, { topic: 'D' }).map((slot) => slot.label)).toEqual(['(b)(ii)']);
  });

  it('matches a 題型 by its type and name, ignoring case', () => {
    const pattern = { topic: 'C.ped', typeId: lq.typeId, name: 'calculate ped' };
    expect(slotsMatching(lq, { pattern }).map((slot) => slot.label)).toEqual(['(a)']);
    expect(slotsMatching(lq, { pattern: { ...pattern, typeId: 'other' } })).toEqual([]);
  });

  it('says nothing when every part matches, none does, or the question is tagged as a whole', () => {
    const [every] = rowsOf(docWith([partedQuestion([{ tags: ['C.ped'] }, { tags: ['C.ped'] }])]));
    expect(slotsMatching(every, { topic: 'C' })).toEqual([]);
    expect(slotsMatching(lq, { topic: 'J' })).toEqual([]);
    const [mcq] = rowsOf(docWith([choiceQuestion('Stem', '', ['C.ped'])]));
    expect(slotsMatching(mcq, { topic: 'C.ped' })).toEqual([]);
  });
});

/** k-0841: a long (structured) question reads in the LQ topics, a question of any other type in the MCQ topics. */
const lq = (rootId: string, tags: string[], extra = {}) => row({ rootId, typeId: 'structured', tags, ...extra });
const mc = (rootId: string, tags: string[], extra = {}) => row({ rootId, typeId: 'choice', tags, ...extra });

describe('long questions on the rail', () => {
  it('files an LQ row tagged @lq:tax under the Tax heading, beside the MC row of the same topic', () => {
    const sections = railSections(groupRows([lq('long', ['I.fiscal', '@lq:tax']), mc('short', ['@mcq:per-unit-tax'])]), 'I');
    const tax = sections.find((s) => s.entries.some((e) => e.group.rootId === 'long'));
    expect(tax?.label).toMatch(/Tax/);
    expect(tax?.entries.map((e) => e.group.rootId)).toContain('long');
  });

  it('shares one Elasticity heading between an LQ and an MC row', () => {
    const sections = railSections(groupRows([lq('long', ['C.ped']), mc('short', ['C.ped'])]), 'C');
    const elasticity = sections.filter((s) => s.label === 'Elasticity');
    expect(elasticity).toHaveLength(1);
    expect(elasticity[0].key).toBe('@mcq:elasticity');
    expect(elasticity[0].entries.map((e) => e.group.rootId).sort()).toEqual(['long', 'short']);
  });

  it('gives an LQ-only topic its own heading, and accepts it as a stored level', () => {
    const sections = railSections(groupRows([lq('long', ['@lq:government-intervention'])]), 'all');
    expect(sections.map((s) => s.key)).toEqual(['C']);
    const inside = railSections(groupRows([lq('long', ['@lq:government-intervention'])]), 'C');
    expect(inside.map((s) => s.key)).toEqual(['@lq:government-intervention']);
    expect(parseLevel('{"kind":"review","topic":"@lq:government-intervention"}')).toEqual({
      kind: 'review',
      topic: '@lq:government-intervention',
    });
  });
});

describe('long questions: picks, suggestions, counts', () => {
  it('reads an LQ row under an EDB code several topics share as a pick with LQ candidates', () => {
    const long = lq('long', ['I.fiscal']);
    expect(pickCodes(long)).toEqual(['I.fiscal']);
    expect(pickCandidates(long)).toEqual(['@lq:fiscal-monetary-policies', '@lq:tax']);
    expect(hasTopic(long)).toBe(true);
    expect(pickCandidates(mc('short', ['I.fiscal'])).every((code) => code.startsWith('@mcq:'))).toBe(true);
  });

  it('offers LQ codes only for an LQ row, translating namesakes of other rows', () => {
    const target = lq('target', []);
    const rows = [
      target,
      mc('a', ['@mcq:elasticity', '@mcq:per-unit-tax']),
      lq('b', ['@lq:government-intervention']),
      mc('c', ['@mcq:elasticity']),
    ];
    const offered = suggestTopics(target, rows);
    expect(offered.length).toBeGreaterThan(0);
    expect(offered.every((code) => code.startsWith('@lq:'))).toBe(true);
    expect(offered).toContain('@lq:elasticity');
    expect(offered).toContain('@lq:government-intervention');
    // An MC row is still offered MCQ codes only.
    const mcOffered = suggestTopics(mc('target2', []), rows);
    expect(mcOffered.every((code) => code.startsWith('@mcq:'))).toBe(true);
  });

  it('turns glossary hits into LQ topics for an LQ row', () => {
    const topics = mcqTextTopics([{ code: 'C.ped', hits: 2, terms: ['elasticity'] }], 'lq');
    expect(topics.map((t) => t.code)).toEqual(['@lq:elasticity']);
  });

  it('counts a long question in its own list in coverage and the tray', () => {
    const rows = [lq('long', ['@lq:elasticity']), mc('short', ['@mcq:elasticity'])];
    expect(coverage(rows).untagged).toBe(0);
    const mix = traySummary(rows).mix;
    expect(mix.find((m) => m.code === '@mcq:elasticity')?.count).toBe(2);
    expect(patternTopicsOf('@lq:government-intervention').length).toBeGreaterThan(0);
  });

  it('lists LQ topics for a long question in the picker', () => {
    const keys = viewSectionsForType('structured').flatMap((section) => section.children.map((child) => child.code));
    expect(keys).toContain('@lq:government-intervention');
    expect(keys.every((code) => code.startsWith('@lq:'))).toBe(true);
  });
});
