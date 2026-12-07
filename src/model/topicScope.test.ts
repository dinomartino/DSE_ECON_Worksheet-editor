import { describe, expect, it } from 'vitest';
import { createMcqQuestion, createWorksheet } from './factories';
import { CURRENT_SCHEMA_VERSION, isNewerThanBuild, migrate, serializeWorksheet, writtenSchemaVersion } from './migrations';
import { createMockSet } from './mockSet';
import { createWorksheetFrom } from './newWorksheet';
import { patternTag } from './patterns';
import {
  ALL_KEY_POINTS,
  COMPULSORY_SCOPE,
  inTopicScope,
  normalizeTopicScope,
  outsideScope,
  scopeCodesText,
  scopeFromKeyPoints,
  scopeKeyPoints,
  scopeTagReport,
  topicScopeOf,
  unknownScopeCodes,
  withTopicScope,
} from './topicScope';
import { TOPICS } from './topics';
import type { Question, Worksheet } from './types';
import v1Published from '@/test/corpus/v1-published.json';
import olderReads from '@/test/corpus/topic-scope-release-reads.json';

const C_KEY_POINTS = TOPICS.find((t) => t.code === 'C')!.children.map((c) => c.code);
const tagged = (tags: string[]): Question => ({ ...createMcqQuestion(), tags });

describe('a stored scope as this build reads it', () => {
  it('keeps topic codes once, drops a sub-topic under its whole topic, sorts in guide order', () => {
    expect(normalizeTopicScope(['J', 'C.ped', 'C', 'A.scarcity', 'A.scarcity', 'not a code', 7, 'EL1'])).toEqual(['A.scarcity', 'C', 'J', 'EL1']);
  });

  it('nothing, not a list, or every topic whole is all topics (absent)', () => {
    expect(normalizeTopicScope(undefined)).toBeUndefined();
    expect(normalizeTopicScope([])).toBeUndefined();
    expect(normalizeTopicScope('C')).toBeUndefined();
    expect(normalizeTopicScope(['free tag'])).toBeUndefined();
    expect(normalizeTopicScope(TOPICS.map((t) => t.code))).toBeUndefined();
  });

  it('keeps a later build\'s code and never calls it out of scope', () => {
    expect(normalizeTopicScope(['C', 'K.new'])).toEqual(['C', 'K.new']);
    expect(unknownScopeCodes(['C', 'K.new'])).toEqual(['K.new']);
    expect(inTopicScope(['C'], 'K.new')).toBe(true);
    expect(scopeFromKeyPoints(C_KEY_POINTS, ['K.new', 'C.ped'])).toEqual(['C', 'K.new']);
  });
});

describe('key points and compaction', () => {
  it('a whole topic covers all its key points; all topics is null', () => {
    expect([...scopeKeyPoints(['C'])!]).toEqual(C_KEY_POINTS);
    expect(scopeKeyPoints(undefined)).toBeNull();
    expect(scopeKeyPoints(COMPULSORY_SCOPE)!.size).toBe(ALL_KEY_POINTS.length - 4);
  });

  it('every key point of a topic is stored as its letter; every key point at all is absent', () => {
    expect(scopeFromKeyPoints([...C_KEY_POINTS, 'J.bop'])).toEqual(['C', 'J.bop']);
    expect(scopeFromKeyPoints(ALL_KEY_POINTS)).toBeUndefined();
    expect(scopeFromKeyPoints([])).toBeUndefined();
  });

  it('reads short: ranges of three or more whole topics, counts for part of one, electives apart', () => {
    expect(scopeCodesText(['A', 'B', 'C', 'E', 'EL1'])).toBe('A–C, E, EL1');
    expect(scopeCodesText(['A', 'B', 'C.ped', 'C.pes'])).toBe('A, B, C (2/11)');
    expect(scopeCodesText(COMPULSORY_SCOPE)).toBe('A–J');
    expect(scopeCodesText(undefined)).toBeUndefined();
  });
});

describe('inside or outside', () => {
  it('a sub-topic is inside by itself or its whole topic; a letter is inside when any of it is', () => {
    expect(inTopicScope(['C.ped'], 'C.ped')).toBe(true);
    expect(inTopicScope(['C'], 'C.ped')).toBe(true);
    expect(inTopicScope(['C.ped'], 'C.pes')).toBe(false);
    expect(inTopicScope(['C.ped'], 'C')).toBe(true);
    expect(inTopicScope(['C.ped'], 'J')).toBe(false);
    expect(inTopicScope(undefined, 'J')).toBe(true);
  });

  it('reads codes and the sub-topic a 題型 sits in; free tags never count', () => {
    expect(outsideScope(['C'], ['C.ped', 'J.trade', patternTag('I.fiscal', 'Calc'), 'S5', '@mcq:x'])).toEqual(['I.fiscal', 'J.trade']);
    expect(outsideScope(undefined, ['J.trade'])).toEqual([]);
  });
});

describe('the tag report (no AI)', () => {
  it('counts the scope\'s key points tagged, lists the rest, names questions tagged outside', () => {
    const questions = [
      { question: tagged(['C.ped']), number: 1 },
      { question: tagged(['C', 'J.trade']), number: 2 },
      { question: tagged([]), number: 3 },
    ];
    const report = scopeTagReport({ topicScope: ['C'] }, questions)!;
    expect(report.inScope).toEqual(C_KEY_POINTS);
    expect(report.tagged).toEqual(['C.ped']);
    expect(report.untagged).toHaveLength(C_KEY_POINTS.length - 1);
    expect(report.outside).toEqual([{ questionId: questions[1].question.id, number: 2, codes: ['J.trade'] }]);
  });

  it('says nothing for a paper on all topics', () => {
    expect(scopeTagReport({}, [{ question: tagged(['J.trade']), number: 1 }])).toBeNull();
  });
});

describe('stored with the paper', () => {
  it('a new worksheet and a mock set start on all topics', () => {
    expect(createWorksheet().topicScope).toBeUndefined();
    expect(createWorksheetFrom({ documentType: 'classroom' }).topicScope).toBeUndefined();
    const { chosen, blank } = createMockSet({ documentType: 'paper1', name: 'Mock' });
    expect([chosen.topicScope, blank.topicScope]).toEqual([undefined, undefined]);
  });

  it('a scope chosen in New worksheet goes on both papers of a mock set', () => {
    const { chosen, blank } = createMockSet({ documentType: 'lqMock', name: 'Mock', topicScope: ['C', 'A.scarcity'] });
    expect(chosen.topicScope).toEqual(['A.scarcity', 'C']);
    expect(blank.topicScope).toEqual(['A.scarcity', 'C']);
  });

  it('withTopicScope writes, clears, and keeps the same object when nothing changes', () => {
    const ws = createWorksheet();
    const scoped = withTopicScope(ws, ['C']);
    expect(scoped.topicScope).toEqual(['C']);
    expect(withTopicScope(scoped, ['C'])).toBe(scoped);
    expect('topicScope' in withTopicScope(scoped, undefined)).toBe(false);
    expect(withTopicScope(ws, undefined)).toBe(ws);
    expect(withTopicScope(scoped, TOPICS.map((t) => t.code)).topicScope).toBeUndefined();
  });

  it('an empty list is nothing picked yet, never all topics: the paper keeps its scope (k-0766)', () => {
    const ws = createWorksheet();
    const scoped = withTopicScope(ws, ['C']);
    expect(withTopicScope(scoped, [])).toBe(scoped);
    expect(withTopicScope(ws, [])).toBe(ws);
  });

  it('round-trips through save and load as a known field, at the oldest version (never printed)', () => {
    const ws = withTopicScope(createWorksheet(), ['C', 'J.trade']);
    const saved = serializeWorksheet(ws);
    expect(saved.topicScope).toEqual(['C', 'J.trade']);
    expect(writtenSchemaVersion(CURRENT_SCHEMA_VERSION, saved)).toBe(writtenSchemaVersion(CURRENT_SCHEMA_VERSION, serializeWorksheet(createWorksheet())));
    const back = migrate(saved);
    expect(back.topicScope).toEqual(['C', 'J.trade']);
    expect(back.__unknown).toBeUndefined();
    expect(isNewerThanBuild(back)).toBe(false);
  });

  it('a file saved by v1 opens on all topics', () => {
    const doc = migrate(v1Published) as Worksheet;
    expect(topicScopeOf(doc)).toBeUndefined();
  });

  it('a malformed value is kept as stored and read as all topics, never thrown away', () => {
    const doc = migrate({ ...serializeWorksheet(createWorksheet()), topicScope: { later: 'shape' } });
    expect(topicScopeOf(doc)).toBeUndefined();
    expect(serializeWorksheet(doc).topicScope).toEqual({ later: 'shape' });
  });

  it('released builds open a file with a scope editable and save it back untouched (recorded inside their own checkouts)', () => {
    // Written by scripts/topic-scope-release.test.ts run inside each release tag's checkout.
    expect(olderReads.releases.map((r) => r.tag)).toEqual(['v0.10.1', 'v0.11.1']);
    for (const release of olderReads.releases) {
      expect(release, release.tag).toMatchObject({ opens: true, readOnly: false, questions: 2, scopeAfterSave: ['C', 'J.trade'] });
    }
  });
});
