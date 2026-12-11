import { describe, expect, it } from 'vitest';
import { groupRows } from '@/library/group';
import { row } from '@/library/testKit';
import { viewSectionsForType } from '@/model/mcqView';
import { coverage, hasTopic, traySummary } from './bankPage';
import { mcqTextTopics, parseLevel, patternTopicsOf, pickCandidates, pickCodes, railSections, suggestTopics } from './bankScreen';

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
