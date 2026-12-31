import { beforeEach, describe, expect, it } from 'vitest';
import { pastPaperPreviewHtml, schemeFacts } from '@/components/pastpapers/pastPaperPreview';
import { useBankSession } from '@/components/bank/bankSession';
import { isUnchangedPastPaperCopy } from '@/library/pastPaperCopies';
import { viewCodesOf } from '@/model/mcqView';
import { omit } from '@/model/omit';
import type { StructuredQuestion } from '@/model/types';
import { useWorksheetStore } from '@/store/worksheetStore';
import releaseReads from '@/test/corpus/lq-pack-release-reads.json';
import { buildLqPack } from '@/test/pastpaperLqFixture';
import { emptyPaperFor, insertIntoOpen } from './actions';
import { createPastPaperBank, listedTopics } from './bank';
import { cacheKey, createMemoryCache } from './cache';
import { copyKey, heldBy, leafRoots, leavesHeld } from './identity';
import { packTopicId, parseLq, parseManifest, parseTopic, parseWhole, sourceKey, type Manifest, type PastPaperItem } from './pack';
import { drqSources, takeParts, togglePart, wholeParts } from './whole';

/**
 * Whole data-response questions of the Past paper bank (k-0830): the list's `lq.whole` block, its
 * files, and taking a question whole or by its parts. On the made-up pack (`src/test/pastpaper-lq/`).
 */

const TAG = 'DSE2091/P2/Q12';
const pack = buildLqPack();
const raw = JSON.parse(pack['manifest.json']);
const manifest = parseManifest(raw) as Manifest;
const whole = manifest.lq!.whole!;
const drq = (): PastPaperItem => parseTopic(JSON.parse(pack[whole.entries[0].file]), whole.entries[0])!.items[0];
const partsOf = (item: PastPaperItem) => (item.question as StructuredQuestion).parts;

describe('the lq.whole block', () => {
  it('lists each question as a file of its own, with its words, marks and Sources', () => {
    expect(whole.entries).toMatchObject([{ id: `lqw:${TAG}`, kind: 'lq', file: 'lq/whole/DSE2091_P2_Q12.json', questions: 1, whole: { 'a/i': 'basic-supply-demand', c: 'types-of-market-structures' } }]);
    expect(whole.search).toMatchObject([{ topicId: `lqw:${TAG}`, marks: 18, sources: ['A', 'B', 'C'], pictures: 1, source: { exam: 'HKDSE', year: 2091, paper: 2, number: 12 } }]);
    expect(whole.search[0].searchText).toContain('夜市');
    expect(packTopicId(whole.entries[0])).toBe(`lqw:${TAG}`);
  });

  it('leaves the excerpts exactly as a list without it reads', () => {
    expect(parseLq(omit(raw.lq, 'whole'))).toEqual(omit(manifest.lq!, 'whole'));
  });

  it('is never seen by v1.0.0, whose own code read the same list with and without it', () => {
    expect(releaseReads.lqReleases).toEqual([{ tag: 'v1.0.0', sameAsWithoutWhole: true, lqQuestions: raw.lq.questions }]);
  });

  it('is ignored when off, of a later version or empty; a row it cannot read drops alone', () => {
    const row = raw.lq.whole.questions[0];
    expect(parseWhole({ version: 2, questions: [row] })).toBeUndefined();
    expect(parseWhole({ enabled: false, questions: [row] })).toBeUndefined();
    expect(parseWhole({ questions: [] })).toBeUndefined();
    expect(parseWhole('no')).toBeUndefined();
    const read = parseWhole({ questions: [null, { ...row, kind: 'essay' }, { ...row, source: 'Mock/Q1' }, { ...row, file: '' }, row, row] })!;
    expect(read.entries.map((entry) => entry.id)).toEqual([`lqw:${TAG}`]);
    const bare = parseWhole({ questions: [{ kind: 'drq', source: TAG, file: 'x.json', topics: 7, sources: 'A' }] })!;
    expect(bare.entries[0].whole).toEqual({});
    expect(bare.search[0]).toMatchObject({ en: '', zh: '', pictures: 0 });
    // The excerpts stay when the whole questions cannot be read.
    expect(parseLq({ ...raw.lq, whole: { version: 9 } })!.topics).toEqual(manifest.lq!.topics);
  });

  it('downloads a whole question when asked, keeps it, and a list that still names it does not drop it', async () => {
    const cache = createMemoryCache();
    const asked: string[] = [];
    const BASE = 'https://bank.test/';
    const bank = createPastPaperBank({
      source: () => BASE,
      deps: {
        cache,
        now: () => '2026-12-22T00:00:00Z',
        fetchText: async (url) => {
          const file = url.slice(BASE.length);
          asked.push(file);
          return pack[file] ? { ok: true, text: pack[file] } : { ok: false, reason: 'notFound' };
        },
      },
    });
    await bank.getState().open();
    expect(await bank.getState().topic(`lqw:${TAG}`)).toMatchObject({ state: 'ready' });
    await bank.getState().open(true);
    expect(asked).toEqual(['manifest.json', whole.entries[0].file, 'manifest.json']);
    expect(await cache.get(cacheKey(BASE, whole.entries[0].file))).toBeDefined();
    // Searching every LQ topic by hand never downloads them.
    expect(listedTopics(manifest).at(-1)).toBe(whole.entries[0]);
  });
});

describe('a whole question', () => {
  it('reads as the paper prints it: its Sources, its parts, no part suffix', () => {
    const item = drq();
    expect(item.source).toEqual({ exam: 'HKDSE', year: 2091, paper: 2, number: 12, tag: TAG });
    expect(item.marks).toBe(18);
    expect(drqSources(item)).toEqual(['A', 'B', 'C']);
    expect(wholeParts(item)).toEqual([{ letter: 'a', marks: 6 }, { letter: 'b', marks: 3 }, { letter: 'c', marks: 9 }]);
    expect(schemeFacts(item)).toEqual({ teacher: true, mismatches: [] });
    const html = pastPaperPreviewHtml(item, parseTopic(JSON.parse(pack[whole.entries[0].file]), whole.entries[0])!.doc, 'en')!.html;
    for (const words of ['Source A: Visitors to Pier Town', '* Visitors staying', 'Source C: Views of two residents', 'Refer to Source A.']) expect(html).toContain(words);
  });

  it('files each leaf under its own LQ topic, as its excerpts are', () => {
    const [a, b] = partsOf(drq());
    expect(viewCodesOf(b.tags ?? [], 'lq')).toContain('@lq:opportunity-cost');
    expect(viewCodesOf(a.subParts![0].tags ?? [], 'lq')).toContain('@lq:basic-supply-demand');
    expect(a.tags ?? []).toEqual([]);
  });

  it('taken by parts, is an excerpt of those parts with the Sources they need', () => {
    const item = drq();
    const some = takeParts(item, ['c', 'a']);
    expect(some.question.id).toBe('pp-DSE2091_P2_Q12_a_c');
    expect(sourceKey(some.source)).toBe(`${TAG}(a),(c)`);
    expect(some.provenance).toEqual({ en: 'HKDSE 2091 Paper 2 Q12(a), (c)', zh: '香港中學文憑考試 2091 卷二 第 12(a)、(c) 題' });
    expect(some.marks).toBe(15);
    expect(drqSources(some)).toEqual(['A', 'B', 'C']);
    expect(partsOf(some).map((part) => part.rootId)).toEqual([`pp:${TAG}/a`, `pp:${TAG}/c`]);
    // Every part, none, or an unknown letter: the item itself.
    for (const letters of [undefined, ['a', 'b', 'c'], [], ['z']]) expect(takeParts(item, letters)).toBe(item);
    expect(partsOf(item)).toHaveLength(3);
    // Only the essay needs every Source (k-1078 step 5, u-055m); each keeps its letter, the question its identity.
    expect(['a', 'b', 'c'].map((letter) => drqSources(takeParts(item, [letter])).join(''))).toEqual(['A', 'C', 'ABC']);
    expect(takeParts(item, ['a']).question.lineage).toEqual(item.question.lineage);
  });

  it('a lead-in printed above a part left out moves to the next part taken', () => {
    const item = drq();
    const lead = [{ kind: 'paragraph' as const, id: 'lead', text: { en: [{ text: 'Now suppose it rains.' }], zh: [] } }];
    const question = { ...item.question, parts: partsOf(item).map((part, i) => (i === 1 ? { ...part, blocksBefore: lead } : part)) } as StructuredQuestion;
    expect(partsOf(takeParts({ ...item, question }, ['c']))[0].blocksBefore).toEqual(lead);
    expect(partsOf(takeParts({ ...item, question }, ['a']))[0].blocksBefore).toBeUndefined();
  });

  it('only a question held whole offers its parts', () => {
    const entry = manifest.lq!.topics.find((t) => t.id === 'lq:types-of-market-structures')!;
    const excerpt = parseTopic(JSON.parse(pack[entry.file]), entry)!.items[0];
    expect(wholeParts(excerpt)).toEqual([]);
    expect(takeParts(excerpt, ['b'])).toBe(excerpt);
  });

  it('ticks: off the whole, one by one, back to the whole', () => {
    const all = ['a', 'b', 'c'];
    expect(togglePart(all, undefined, 'b')).toEqual(['a', 'c']);
    expect(togglePart(all, ['a', 'c'], 'b')).toBeUndefined();
    expect(togglePart(all, [], 'c')).toEqual(['c']);
    expect(togglePart(all, ['c'], 'c')).toEqual([]);
  });
});

describe('into a paper', () => {
  beforeEach(() => {
    useWorksheetStore.getState().replaceWorksheet(emptyPaperFor('paper2', 'Mock', { lq: true }));
    useBankSession.setState({ review: null });
  });
  const added = () => 'added';
  const questions = () => useWorksheetStore.getState().worksheet.questions;

  it('a new mock starts with HKEAA’s targets, a worksheet with none (k-1214)', () => {
    expect(emptyPaperFor('paper1', 'P1').target).toEqual({ marks: 45, minutes: 60, counts: { mcq: 45 } });
    expect(emptyPaperFor('paper2', 'P2').target).toEqual({ marks: 120, minutes: 150 });
    expect(emptyPaperFor('classroom', 'W', { lq: true }).target).toBeUndefined();
  });

  it('goes in as one unchanged copy whose parts the bank then knows are there', () => {
    const item = drq();
    insertIntoOpen([item], added);
    expect(questions()).toHaveLength(1);
    expect(isUnchangedPastPaperCopy(questions()[0])).toBe(true);
    expect(leafRoots(questions()[0])).toEqual(leafRoots(item.question));
    expect(heldBy(questions())(item.question)).toBe(true);
    expect(insertIntoOpen([item], added)).toMatchObject({ inserted: [], skipped: 1 });
  });

  it('by parts: the rest can still be added, and the whole says how much is in', () => {
    const item = drq();
    insertIntoOpen([takeParts(item, ['b'])], added);
    expect(isUnchangedPastPaperCopy(questions()[0])).toBe(true);
    expect(leavesHeld(item.question, questions())).toEqual({ held: 1, of: 4 });
    expect(heldBy(questions())(takeParts(item, ['b']).question)).toBe(true);
    expect(copyKey(takeParts(item, ['b']).question)).not.toBe(copyKey(item.question));
    insertIntoOpen([takeParts(item, ['a', 'c'])], added);
    expect(heldBy(questions())(item.question)).toBe(true);
  });
});
