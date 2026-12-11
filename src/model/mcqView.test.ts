import { describe, expect, it } from 'vitest';
import {
  addViewCode,
  GAP_HOMES,
  hasViewTopic,
  matchesView,
  mcqCandidates,
  removeViewCode,
  VIEW_SECTIONS,
  viewCodesOf,
  viewDisplay,
  viewHeading,
  viewSections,
  viewTopicOf,
  withViewCodes,
  bankTopicDisplay,
  codeInScheme,
  LQ_GAP_HOMES,
  LQ_VIEW_SECTIONS,
  matchesBankTopic,
  viewOrder,
  viewSectionOf,
  viewTagList,
} from './mcqView';
import { MCQ_SCHEME, mcqTopic, isLqTag, LQ_FROM_MCQ, LQ_SCHEME, lqKeyOfMcq, lqTag, lqTagKey, lqTopic, schemeFor } from './topicSchemes';
import { TOPICS, isTopicCode, topicOf } from './topics';
import { LQ_TOPIC_ROWS } from './lqTopics';
import { isTopicalTag } from './tagSlots';

const FINE = TOPICS.flatMap((topic) => topic.children.map((child) => child.code));

describe('the MCQ view of EDB codes (k-0569 § 3)', () => {
  it('sorts the 53 fine codes into 19 one-topic, 17 several-topic and 17 gap codes', () => {
    const kinds = { one: 0, several: 0, gap: 0 };
    for (const code of FINE) {
      const own = MCQ_SCHEME.topics.filter((topic) => topic.edb.includes(code)).length;
      kinds[own === 1 ? 'one' : own > 1 ? 'several' : 'gap'] += 1;
    }
    expect(kinds).toEqual({ one: 19, several: 17, gap: 17 });
  });

  it('places a one-topic code, and a gap code with a home, under that topic', () => {
    expect(viewCodesOf(['C.ped'])).toEqual(['@mcq:elasticity']);
    expect(viewCodesOf(['C.ped', 'C.pes'])).toEqual(['@mcq:elasticity']);
    expect(viewCodesOf(['A.circular-flow'])).toEqual(['@mcq:circular-flow']);
    expect(viewSections(['A.circular-flow'])).toEqual(['F']);
    for (const [code, key] of Object.entries(GAP_HOMES)) expect(viewCodesOf([code])).toEqual([`@mcq:${key}`]);
  });

  it('leaves a several-topic code to be picked, unless one of its topics is placed already', () => {
    expect(viewCodesOf(['C.intervention'])).toEqual(['C.intervention']);
    expect(viewTopicOf('C.intervention')).toMatchObject({ kind: 'pick', parent: 'C' });
    expect(viewTopicOf('C.intervention')!.candidates).toEqual(['price-ceiling', 'price-floor', 'quota', 'per-unit-tax', 'per-unit-subsidy']);
    // F.price-level says Real/Nominal GDP, one of F.national-income's three.
    expect(viewCodesOf(['F.national-income', 'F.price-level'])).toEqual(['@mcq:real-nominal-gdp']);
    expect(viewCodesOf(['I.fiscal', 'I.monetary'])).toEqual(['@mcq:fiscal-monetary-policies']);
  });

  it('keeps a code no MCQ topic names as its own EDB node', () => {
    expect(viewCodesOf(['E.policy'])).toEqual(['E.policy']);
    expect(viewTopicOf('E.policy')).toMatchObject({ kind: 'edb', parent: 'E', en: 'Policy concerns' });
    expect(viewCodesOf(['EL1.pricing'])).toEqual(['EL1.pricing']);
    expect(viewSections(['EL1.pricing'])).toEqual(['EL1']);
  });

  it('reads a section letter as General, or as the section’s only topic (D, G)', () => {
    expect(viewCodesOf(['A'])).toEqual(['A']);
    expect(viewCodesOf(['B'])).toEqual(['B']);
    expect(viewCodesOf(['G'])).toEqual(['@mcq:adas']);
    expect(viewCodesOf(['D'])).toEqual(['@mcq:types-of-market-structures']);
    expect(viewCodesOf(['C', 'C.ped'])).toEqual(['@mcq:elasticity']);
  });

  it('lets an agreeing @mcq: tag decide, and ignores a stale one', () => {
    expect(viewCodesOf(['C.intervention', '@mcq:per-unit-tax'])).toEqual(['@mcq:per-unit-tax']);
    expect(viewCodesOf(['@mcq:quota'])).toEqual(['@mcq:quota']);
    expect(viewCodesOf(['C', '@mcq:quota'])).toEqual(['@mcq:quota']);
    // An older build re-tagged it C.ped: the MCQ topic no longer wins.
    expect(viewCodesOf(['C.ped', '@mcq:per-unit-tax'])).toEqual(['@mcq:elasticity']);
    // A key a later list adds is kept, never read.
    expect(viewCodesOf(['C.intervention', '@mcq:a-later-key'])).toEqual(['C.intervention']);
  });

  it('reads a later build’s code under its section, and never counts free tags or 題型', () => {
    expect(viewCodesOf(['C.new'])).toEqual(['C']);
    expect(viewCodesOf(['E.monopoly'])).toEqual(['E']);
    expect(viewCodesOf(['mock 2026', 'C.ped::Calculate PED', '@star'])).toEqual([]);
    expect(hasViewTopic(['mock 2026'])).toBe(false);
    expect(hasViewTopic(['K'])).toBe(false);
  });

  it('orders codes as the list does', () => {
    expect(viewCodesOf(['J.bop', 'E.policy', 'C.intervention', 'C.ped', 'A'])).toEqual([
      'A',
      '@mcq:elasticity',
      'C.intervention',
      'E.policy',
      '@mcq:balance-of-payment',
    ]);
  });

  it('matches a section by anything in it', () => {
    expect(matchesView(['C.intervention'], 'C')).toBe(true);
    expect(matchesView(['A.circular-flow'], 'F')).toBe(true);
    expect(matchesView(['A.circular-flow'], 'A')).toBe(false);
    expect(matchesView(['C.ped'], '@mcq:elasticity')).toBe(true);
    expect(matchesView(['C.ped'], 'C.ped')).toBe(false);
  });

  it('names nodes in the paper’s language', () => {
    expect(viewDisplay('@mcq:per-unit-tax', 'zh')).toBe('從量稅');
    expect(viewDisplay('@mcq:per-unit-tax', 'both')).toBe('Per-unit Tax 從量稅');
    expect(viewHeading('@mcq:per-unit-tax')).toBe('C · Per-unit Tax');
    expect(viewDisplay('E', 'en')).toBe('Efficiency, Equity & Role of Government');
    expect(viewDisplay('mock 2026')).toBe('mock 2026');
    expect(VIEW_SECTIONS.map((section) => section.code)).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'EL1', 'EL2']);
    expect(mcqCandidates('E.policy')).toEqual([]);
  });
});

describe('writing MCQ topics (k-0569 § 3)', () => {
  it('picks a topic for a several-topic code: the code stays, the @mcq: tag says which', () => {
    const next = addViewCode(['C.intervention', 'mock 2026'], '@mcq:quota');
    expect(next).toEqual(['C.intervention', 'mock 2026', '@mcq:quota']);
    expect(viewCodesOf(next)).toEqual(['@mcq:quota']);
  });

  it('writes no @mcq: tag where the EDB codes already say the topic', () => {
    expect(addViewCode([], '@mcq:elasticity')).toEqual(['C.ped', 'C.pes']);
    expect(addViewCode(['C.ped'], '@mcq:elasticity')).toEqual(['C.ped']);
    expect(addViewCode([], '@mcq:adas')).toEqual(['G']);
    expect(addViewCode([], '@mcq:per-unit-tax')).toEqual(['C.intervention', '@mcq:per-unit-tax']);
    expect(addViewCode([], '@mcq:interest')).toEqual(['A', '@mcq:interest']);
  });

  it('gives a topic its fine codes when only its section letter is there', () => {
    const next = addViewCode(['C'], '@mcq:quota');
    expect(viewCodesOf(next)).toEqual(['@mcq:quota']);
    expect(next).toContain('C.intervention');
  });

  it('keeps a gap code the topic is home to', () => {
    expect(addViewCode(['A.specialization'], '@mcq:division-of-labour')).toEqual(['A.specialization']);
  });

  it('removes a topic with the codes only it needed, and keeps the rest', () => {
    const tags = ['C.intervention', '@mcq:quota', '@mcq:per-unit-tax', 'C.ped', 'C.intervention::Tax incidence', 'mock'];
    expect(viewCodesOf(tags)).toEqual(['@mcq:elasticity', '@mcq:quota', '@mcq:per-unit-tax']);
    const one = removeViewCode(tags, '@mcq:quota');
    expect(viewCodesOf(one)).toEqual(['@mcq:elasticity', '@mcq:per-unit-tax']);
    expect(one).toContain('C.intervention::Tax incidence');
    const none = removeViewCode(removeViewCode(one, '@mcq:per-unit-tax'), '@mcq:elasticity');
    expect(none).toEqual(['mock']);
  });

  it('replaces the whole set, keeping free and other system tags', () => {
    expect(withViewCodes(['C.ped', 'E.policy', '@star', 'mock'], ['@mcq:gdp', 'E.policy'])).toEqual([
      'F.national-income',
      'E.policy',
      '@mcq:gdp',
      '@star',
      'mock',
    ]);
  });

  it('keeps a wanted 題型 whose sub-topic stays, and drops one whose sub-topic goes', () => {
    expect(withViewCodes([], ['C.ped', 'C.ped::Total revenue', 'E.policy::Old pattern'])).toEqual(['C.ped', 'C.ped::Total revenue']);
  });

  it('keeps a later build’s code that reads as a wanted section', () => {
    expect(withViewCodes(['E.monopoly'], ['E'])).toEqual(['E.monopoly']);
  });

  it('round-trips: writing what a list reads changes nothing it means', () => {
    const lists = [['C.intervention'], ['A', 'C.ped'], ['F.national-income', 'F.price-level'], ['G.ad', 'EL2.growth'], ['@mcq:quota', 'C.intervention']];
    for (const tags of lists) expect(viewCodesOf(withViewCodes(tags, viewCodesOf(tags)))).toEqual(viewCodesOf(tags));
    for (const topic of MCQ_SCHEME.topics) {
      expect(viewCodesOf(addViewCode([], `@mcq:${topic.key}`)), topic.key).toEqual([`@mcq:${topic.key}`]);
      expect(mcqTopic(topic.key)).toBe(topic);
    }
  });
});

const LQ = 'lq' as const;

describe('the LQ topics (k-0841)', () => {
  it('copies the Past paper bank’s 50 LQ topics, each with known EDB codes', () => {
    expect(LQ_TOPIC_ROWS).toHaveLength(50);
    const keys = LQ_TOPIC_ROWS.map((row) => row.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const row of LQ_TOPIC_ROWS) {
      expect(row.key).toMatch(/^[a-z0-9-]+$/);
      expect(row.en.trim()).not.toBe('');
      expect(row.zh.trim()).not.toBe('');
      expect(row.edb.length).toBeGreaterThan(0);
      for (const code of row.edb) expect(topicOf(code), `${row.key}: ${code}`).toBeDefined();
    }
  });

  it('files every topic under a section of the view, electives under their own', () => {
    expect(LQ_VIEW_SECTIONS.map((s) => s.code)).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'EL1', 'EL2']);
    const listed = LQ_VIEW_SECTIONS.flatMap((s) => s.children.map((c) => c.key));
    expect(listed.sort()).toEqual(LQ_SCHEME.topics.map((t) => t.key).sort());
    expect(LQ_VIEW_SECTIONS.find((s) => s.code === 'EL1')!.children.map((c) => c.code)).toEqual(['@lq:elective-1']);
    expect(viewTopicOf('@lq:tax', LQ)).toMatchObject({ kind: 'lq', key: 'tax', parent: 'I', en: 'Tax', zh: '稅項' });
  });

  it('merges MCQ topics only into LQ topics, each MCQ topic once', () => {
    const seen = new Set<string>();
    for (const [key, from] of Object.entries(LQ_FROM_MCQ)) {
      expect(lqTopic(key), key).toBeDefined();
      for (const mcq of from) {
        expect(mcqTopic(mcq), mcq).toBeDefined();
        expect(lqTopic(mcq), `${mcq} is its own LQ topic`).toBeUndefined();
        expect(seen.has(mcq)).toBe(false);
        seen.add(mcq);
      }
    }
    expect(lqKeyOfMcq('opportunity-cost')).toBe('opportunity-cost');
    expect(lqKeyOfMcq('per-unit-tax')).toBe('government-intervention');
    expect(lqKeyOfMcq('scarcity')).toBeUndefined();
  });

  it('reads and writes the @lq: tag form; a part may hold it; long questions read the LQ list', () => {
    expect(lqTag('tax')).toBe('@lq:tax');
    expect(lqTagKey('@lq:tax')).toBe('tax');
    expect(lqTagKey('@lq:Not A Key')).toBeUndefined();
    expect(isLqTag('@lq:a-later-key')).toBe(true);
    expect(isTopicCode('@lq:tax')).toBe(false);
    expect(isTopicalTag('@lq:tax')).toBe(true);
    expect(schemeFor('structured')).toBe('lq');
    expect(schemeFor('mcq')).toBe('mcq');
  });
});

describe('the LQ view of older tags (k-0841)', () => {
  it('places each bank topic’s own codes under it, or leaves several to pick', () => {
    for (const topic of LQ_SCHEME.topics) {
      const codes = viewCodesOf([...topic.edb], LQ);
      const own = lqTag(topic.key);
      if (codes.includes(own)) continue;
      // A topic filed under its section letter alone (Interest: 'A') reads as that section's General.
      if (topic.edb.length === 1 && !topic.edb[0].includes('.')) {
        expect(codes, topic.key).toEqual([topic.edb[0]]);
        continue;
      }
      // Shared codes: the topic is one of the candidates still to pick.
      expect(codes.length, topic.key).toBe(1);
      expect(viewTopicOf(codes[0], LQ)?.kind, topic.key).toBe('pick');
      expect(viewTopicOf(codes[0], LQ)!.candidates, topic.key).toContain(topic.key);
    }
  });

  it('maps one-topic codes and gap homes', () => {
    expect(viewCodesOf(['C.intervention'], LQ)).toEqual(['@lq:government-intervention']);
    expect(viewCodesOf(['C.ped'], LQ)).toEqual(['@lq:elasticity']);
    expect(viewCodesOf(['H.banks'], LQ)).toEqual(['@lq:balance-sheet']);
    expect(viewCodesOf(['F.national-income', 'F.price-level'], LQ)).toEqual(['@lq:real-nominal-gdp']);
    expect(viewCodesOf(['I.fiscal', 'I.monetary'], LQ)).toEqual(['@lq:fiscal-monetary-policies']);
    for (const [code, key] of Object.entries(LQ_GAP_HOMES)) expect(viewCodesOf([code], LQ), code).toEqual([`@lq:${key}`]);
    expect(viewCodesOf(['EL1'], LQ)).toEqual(['@lq:elective-1']);
    expect(viewCodesOf(['G'], LQ)).toEqual(['@lq:adas']);
  });

  it('leaves a shared code to pick, and a code no LQ topic names as its own node', () => {
    expect(viewCodesOf(['I.fiscal'], LQ)).toEqual(['I.fiscal']);
    expect(viewTopicOf('I.fiscal', LQ)).toMatchObject({ kind: 'pick', parent: 'I' });
    expect(mcqCandidates('I.fiscal', LQ)).toEqual(['fiscal-monetary-policies', 'tax']);
    expect(viewCodesOf(['A.circular-flow'], LQ)).toEqual(['A.circular-flow']);
    expect(viewTopicOf('A.circular-flow', LQ)).toMatchObject({ kind: 'edb', parent: 'A' });
    expect(viewCodesOf(['H.money-supply'], LQ)).toEqual(['H.money-supply']);
    expect(viewCodesOf(['B'], LQ)).toEqual(['B']);
  });

  it('lets an agreeing @lq: tag decide, and ignores a stale one', () => {
    expect(viewCodesOf(['I.fiscal', '@lq:tax'], LQ)).toEqual(['@lq:tax']);
    expect(viewCodesOf(['@lq:tax'], LQ)).toEqual(['@lq:tax']);
    expect(viewCodesOf(['C.ped', '@lq:tax'], LQ)).toEqual(['@lq:elasticity']);
    expect(viewCodesOf(['I.fiscal', '@lq:a-later-key'], LQ)).toEqual(['I.fiscal']);
  });

  it('reads an @mcq: tag a released build wrote on a long question as its LQ topic', () => {
    expect(viewCodesOf(['A.scarcity', '@mcq:opportunity-cost'], LQ)).toEqual(['@lq:opportunity-cost']);
    expect(viewCodesOf(['I.fiscal', '@mcq:principles-of-taxation'], LQ)).toEqual(['@lq:tax']);
    expect(viewCodesOf(['C.intervention', '@mcq:quota'], LQ)).toEqual(['@lq:government-intervention']);
    // No LQ topic takes Scarcity in: the codes decide.
    expect(viewCodesOf(['A.scarcity', '@mcq:scarcity'], LQ)).toEqual(['A.scarcity']);
    // The MCQ view of the same list is unchanged.
    expect(viewCodesOf(['A.scarcity', '@mcq:opportunity-cost'])).toEqual(['@mcq:opportunity-cost']);
  });

  it('orders and names codes in the list’s own order and words', () => {
    const codes = ['@lq:tax', '@lq:opportunity-cost', 'A.circular-flow', 'I.fiscal'];
    expect([...codes].sort((a, b) => viewOrder(a, LQ) - viewOrder(b, LQ))).toEqual(['@lq:opportunity-cost', 'A.circular-flow', '@lq:tax', 'I.fiscal']);
    expect(viewDisplay('@lq:gdp-gnp-gni', 'zh', LQ)).toBe('本地生產總值 & 國民生產總值/本地居民總收入');
    expect(viewDisplay('@lq:tax', 'both', LQ)).toBe('Tax 稅項');
  });
});

describe('writing LQ topics (k-0841): EDB codes underneath, @lq: only where they do not say it', () => {
  it('writes the codes alone where they say the topic', () => {
    expect(withViewCodes([], ['@lq:government-intervention'], LQ)).toEqual(['C.intervention']);
    expect(withViewCodes([], ['@lq:elasticity'], LQ)).toEqual(['C.ped', 'C.pes']);
  });

  it('adds the @lq: tag where the codes are shared', () => {
    expect(withViewCodes([], ['@lq:tax'], LQ)).toEqual(['I.fiscal', '@lq:tax']);
    expect(withViewCodes([], ['@lq:opportunity-cost', '@lq:tax'], LQ)).toEqual(['A.scarcity', 'I.fiscal', '@lq:opportunity-cost', '@lq:tax']);
    expect(addViewCode(['I.fiscal'], '@lq:tax', LQ)).toEqual(['I.fiscal', '@lq:tax']);
  });

  it('round-trips every LQ topic', () => {
    for (const topic of LQ_SCHEME.topics) {
      const code = lqTag(topic.key);
      expect(viewCodesOf(withViewCodes([], [code], LQ), LQ), topic.key).toEqual([code]);
      expect(viewCodesOf(addViewCode([], code, LQ), LQ), topic.key).toEqual([code]);
    }
  });

  it('replaces an @mcq: tag that stood for an LQ topic, and keeps one that did not', () => {
    expect(withViewCodes(['C.intervention', '@mcq:quota', 'mock'], ['@lq:elasticity'], LQ)).toEqual(['C.ped', 'C.pes', 'mock']);
    expect(withViewCodes(['A.scarcity', '@mcq:scarcity'], ['@lq:economic-free-goods'], LQ)).toEqual([
      'A.scarcity',
      '@lq:economic-free-goods',
      '@mcq:scarcity',
    ]);
  });

  it('removes a topic with its @lq: tag, its hint and the codes only it needed', () => {
    expect(removeViewCode(['I.fiscal', '@lq:tax'], '@lq:tax', LQ)).toEqual([]);
    expect(removeViewCode(['A.scarcity', '@mcq:opportunity-cost'], '@lq:opportunity-cost', LQ)).toEqual([]);
    expect(removeViewCode(['I.fiscal', 'I.monetary', '@lq:tax'], '@lq:tax', LQ)).toEqual(['I.fiscal', 'I.monetary']);
  });
});

describe('screens that list MC and LQ together (k-0841)', () => {
  it('match a topic filter of either list to its namesake in the other', () => {
    expect(codeInScheme('@mcq:elasticity', LQ)).toBe('@lq:elasticity');
    expect(codeInScheme('@lq:elasticity', 'mcq')).toBe('@mcq:elasticity');
    expect(codeInScheme('@mcq:quota', LQ)).toBe('@mcq:quota');
    expect(matchesBankTopic(['C.ped'], '@mcq:elasticity', LQ)).toBe(true);
    expect(matchesBankTopic(['C.ped'], '@lq:elasticity')).toBe(true);
    expect(matchesBankTopic(['C.intervention'], '@lq:government-intervention', LQ)).toBe(true);
    expect(matchesBankTopic(['C.intervention', '@mcq:quota'], '@lq:government-intervention')).toBe(false);
  });

  it('name, order and section an LQ code on an MCQ screen, and never show list tags raw', () => {
    expect(bankTopicDisplay('@lq:balance-sheet')).toBe('Balance Sheet');
    expect(viewSectionOf('@lq:balance-sheet')).toBe('H');
    expect(viewOrder('@lq:balance-sheet')).toBeLessThan(viewOrder('I'));
    expect(viewTagList(['I.fiscal', '@lq:tax', 'mock'])).toEqual([...viewCodesOf(['I.fiscal']), 'mock']);
    expect(viewTagList(['I.fiscal', '@lq:tax', 'mock'], LQ)).toEqual(['@lq:tax', 'mock']);
  });
});
