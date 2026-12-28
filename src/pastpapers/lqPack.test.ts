import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { useBankSession } from '@/components/bank/bankSession';
import { bi, plain } from '@/model/text';
import type { BiText, Question, StructuredQuestion, TableBlock, Worksheet } from '@/model/types';
import { shortSource, sourceParts, sourceTrail } from '@/render/questionSource';
import type { WorksheetStore } from '@/storage';
import { useWorksheetStore } from '@/store/worksheetStore';
import { buildLqPack, LQ_PACK_DIR, withoutLq } from '@/test/pastpaperLqFixture';
import lqReleaseReads from '@/test/corpus/lq-pack-release-reads.json';
import { copyIntoMyBank, emptyPaperFor, insertIntoOpen } from './actions';
import { searchRows } from '../../scripts/pastpaper-index.mjs';
import { createPastPaperBank, listedTopics, loadManifest, type Deps } from './bank';
import { cacheKey, createMemoryCache } from './cache';
import { planCopies } from './copy';
import { copyKey, heldBy, leavesHeld, leafRoots, partLettersByTag, wholeQuestionParts } from './identity';
import { BANK_ANSWER_GRAPH, withWritingRoom } from './writingRoom';
import { resolveAnswerKeyLayout } from '@/model/answerKeyLayout';
import { isUnchangedPastPaperCopy } from '@/library/pastPaperCopies';
import { pastPaperPreviewHtml, schemeFacts } from '@/components/pastpapers/pastPaperPreview';
import { questionClipboardHtml } from '@/export/clipboard';
import { REFLOW_WIDTH, sheetScale } from '@/components/pastpapers/PastPaperSheet';
import {
  excerptParts,
  matchItem,
  packTopicId,
  parseLq,
  parseManifest,
  parseTopic,
  shortSourceLabel,
  sourceKey,
  sourceLabel,
  type Manifest,
  type PastPaperItem,
  type TopicEntry,
  withLqTopicTag,
} from './pack';
import { createParagraphBlock, createPart, createStructuredQuestion } from '@/model/factories';
import { viewCodesOf } from '@/model/mcqView';
import { derivedTags } from '@/model/tagSlots';

/**
 * Long questions in the Past paper bank (k-0738, steps 1–2 of the long-question design;
 * docs/design/pastpaper-bank.md § Long questions), on the made-up pack in
 * `src/test/pastpaper-lq/`: the `lq` block and what released builds make of it, part-aware
 * identity, tables inside parts, and search through parts with a marks filter.
 */

const pack = buildLqPack();
const manifestRaw = JSON.parse(pack['manifest.json']);
const manifest = parseManifest(manifestRaw) as Manifest;
const lqEntry = (id: string) => manifest.lq!.topics.find((t) => t.id === `lq:${id}`)!;
const mcEntry = (id: string) => manifest.topics.find((t) => t.id === id)!;
const topicOf = (entry: TopicEntry) => parseTopic(JSON.parse(pack[entry.file]), entry)!;
const lqItems = (id: string) => topicOf(lqEntry(id)).items;
const provenanceOf = (question: Question) => (question as Question & { provenance: BiText }).provenance;
const byKey = (items: readonly PastPaperItem[], key: string) => items.find((item) => sourceKey(item.source) === key)!;

describe('the made-up pack (src/test/pastpaper-lq)', () => {
  it('is on disk exactly as the builder makes it (EMIT_LQ_FIXTURE=1 writes it again)', () => {
    if (process.env.EMIT_LQ_FIXTURE === '1') {
      for (const [file, text] of Object.entries(pack)) {
        mkdirSync(dirname(join(LQ_PACK_DIR, file)), { recursive: true });
        writeFileSync(join(LQ_PACK_DIR, file), text);
      }
    }
    for (const [file, text] of Object.entries(pack)) expect(readFileSync(join(LQ_PACK_DIR, file), 'utf8'), file).toBe(text);
  });

  it('names only sittings that never existed, so none of it can pass for a real paper', () => {
    const tags = [...manifestRaw.search.questions, ...manifestRaw.lq.search.questions].map((row: { source: string }) => row.source);
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags) expect(tag).toMatch(/^(DSE|CE)209\d\//);
  });

  it('fingerprints every topic file by its bytes, and its long-question files are schema 4 editor documents', () => {
    for (const entry of listedTopics(manifest)) {
      expect(entry.bytes).toBe(Buffer.byteLength(pack[entry.file]));
      expect(entry.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    for (const entry of manifest.lq!.topics) expect(JSON.parse(pack[entry.file]).schemaVersion).toBe(4);
  });
});

describe('the lq block', () => {
  it('leaves MC exactly as a list without it reads (deep-equal)', () => {
    const plainList = parseManifest(withoutLq(pack['manifest.json'])) as Manifest;
    const { lq, ...mc } = manifest;
    expect(lq).toBeDefined();
    expect(mc).toEqual(plainList);
    expect(plainList.lq).toBeUndefined();
  });

  it('lists long-question topics apart, ids prefixed, files under lq/, named as the editor names its MC topics where the pack gives no title', () => {
    expect(manifest.lq!.topics.map((t) => t.id)).toEqual([
      'lq:opportunity-cost',
      'lq:types-of-market-structures',
      'lq:efficiency',
      'lq:in-trade-calculation',
      'lq:elective-1',
    ]);
    expect(manifest.lq!.topics.every((t) => t.kind === 'lq' && t.file.startsWith('lq/'))).toBe(true);
    expect(packTopicId(lqEntry('efficiency'))).toBe('efficiency');
    expect(lqEntry('opportunity-cost').title).toEqual(mcEntry('opportunity-cost').title);
    expect(lqEntry('elective-1')).toMatchObject({ syllabus: ['EL1'], title: { en: 'Elective 1: Monopoly pricing and competition policy' } });
    expect(manifest.lq!.questions).toBe(8);
    expect(manifest.questions).toBe(3);
  });

  it('names a long-question topic by the pack’s own title, so a rename needs no editor change; MC keeps the editor’s names (u-6yzr)', () => {
    const renamed = {
      ...manifestRaw,
      topics: manifestRaw.topics.map((t: { id: string }) => (t.id === 'opportunity-cost' ? { ...t, title: { en: 'Old MC name', zh: '舊名' } } : t)),
      lq: {
        ...manifestRaw.lq,
        topics: manifestRaw.lq.topics.map((t: { id: string }) =>
          t.id === 'opportunity-cost'
            ? { ...t, title: { en: 'Scarcity and choice', zh: '稀少性與選擇' } }
            : t.id === 'efficiency'
              ? { ...t, title: { en: 'Efficiency and equity' } }
              : t.id === 'in-trade-calculation'
                ? { ...t, title: { en: '  ', zh: '' } }
                : t.id === 'types-of-market-structures'
                  ? { ...t, id: 'market-structures', title: { en: 'Market structures', zh: '市場結構' } }
                  : t,
        ),
      },
    };
    const read = parseManifest(renamed) as Manifest;
    const lq = (id: string) => read.lq!.topics.find((t) => t.id === `lq:${id}`)!;
    // A rename of a topic the editor also names: the pack wins, both sides.
    expect(lq('opportunity-cost').title).toEqual({ en: 'Scarcity and choice', zh: '稀少性與選擇' });
    // A side the pack leaves out takes the editor's name for it; a blank title is no title.
    expect(lq('efficiency').title).toEqual({ en: 'Efficiency and equity', zh: mcEntry('efficiency').title.zh });
    expect(lq('in-trade-calculation').title).toEqual(lqEntry('in-trade-calculation').title);
    // A new id: the pack's name, as before.
    expect(lq('market-structures').title).toEqual({ en: 'Market structures', zh: '市場結構' });
    // MC is unchanged: one of the editor's topics keeps the editor's name whatever the export wrote (k-0569).
    expect(read.topics.find((t) => t.id === 'opportunity-cost')!.title).toEqual(mcEntry('opportunity-cost').title);
    expect(mcEntry('opportunity-cost').title.en).not.toBe('Old MC name');
  });

  it('is dropped whole, MC kept, when off, of a later version, or not a block', () => {
    for (const lq of [{ ...manifestRaw.lq, enabled: false }, { ...manifestRaw.lq, version: 2 }, 'yes', [], { topics: [] }]) {
      const read = parseManifest({ ...manifestRaw, lq }) as Manifest;
      expect(read.lq).toBeUndefined();
      expect(read.topics).toEqual(manifest.topics);
      expect(read.search).toEqual(manifest.search);
    }
  });

  it('a later lq.search version is ignored, the topics still listed', () => {
    const lq = parseLq({ ...manifestRaw.lq, search: { ...manifestRaw.lq.search, version: 2 } })!;
    expect(lq.topics).toHaveLength(5);
    expect(lq.search).toBeUndefined();
  });

  it('released builds ignore it: recorded inside each release tag’s own checkout', () => {
    // Written by scripts/lq-pack-release.test.ts, run inside each release's checkout.
    expect(lqReleaseReads.releases.map((r) => r.tag)).toEqual(['v0.9.0', 'v0.9.1', 'v0.10.0', 'v0.10.1', 'v0.11.1', 'v0.11.2']);
    for (const release of lqReleaseReads.releases) {
      expect(release, release.tag).toMatchObject({ sameAsWithoutLq: true, topics: ['opportunity-cost', 'efficiency'], questions: 3, searchRows: 3, filesRead: ['manifest.json', 'topics/opportunity-cost.json', 'topics/efficiency.json'] });
    }
  });
});

describe('part-aware identity', () => {
  it('keys index rows on tag + parts, so the excerpts of one question are all found', () => {
    const rows = manifest.lq!.search!;
    expect(rows.map((row) => sourceKey(row.source))).toEqual([
      'DSE2090/P2/Q1',
      'DSE2090/P2/Q4(a)',
      'DSE2090/P2/Q4(b),(c)',
      'DSE2091/P2/Q5(b)(ii)',
      'DSE2091/P2/Q3',
      'DSE2091/P2/Q7',
      'CE2090/P1/Q9',
      'DSE2090/P2/Q12(c)',
    ]);
    const q4 = rows.filter((row) => row.source.tag === 'DSE2090/P2/Q4');
    expect(q4.map((row) => row.topicId)).toEqual(['lq:opportunity-cost', 'lq:types-of-market-structures']);
    // MC rows are keyed by their tag, as before.
    expect(manifest.search!.map((row) => sourceKey(row.source))).toEqual(manifest.search!.map((row) => row.source.tag));
    expect(manifest.search!.every((row) => row.source.parts === undefined && row.marks === undefined)).toBe(true);
  });

  it('drops a row whose parts it cannot read, keeps a repeated tag with other parts', () => {
    const topics = [{ id: 'lq:x', file: 'lq/x.json', title: { en: 'x', zh: 'x' }, order: 1, kind: 'lq' as const }];
    const lq = parseLq({
      topics: [{ id: 'x', file: 'lq/x.json' }],
      search: { questions: [
        { topic: 'x', source: 'DSE2090/P2/Q4', parts: ['a'] },
        { topic: 'x', source: 'DSE2090/P2/Q4', parts: ['b'] },
        { topic: 'x', source: 'DSE2090/P2/Q4', parts: ['b'] },
        { topic: 'x', source: 'DSE2090/P2/Q4', parts: ['B!'] },
        { topic: 'x', source: 'DSE2090/P2/Q4', parts: 'a' },
        { topic: 'x', source: 'DSE2090/P2/Q4' },
      ] },
    })!;
    expect(lq.topics).toMatchObject(topics);
    expect(lq.search!.map((row) => sourceKey(row.source))).toEqual(['DSE2090/P2/Q4(a)', 'DSE2090/P2/Q4(b)', 'DSE2090/P2/Q4']);
  });

  it('reads an excerpt’s parts off its id, checked against its parts’ root ids', () => {
    expect(byKey(lqItems('opportunity-cost'), 'DSE2090/P2/Q4(a)').source.parts).toEqual(['a']);
    expect(byKey(lqItems('types-of-market-structures'), 'DSE2090/P2/Q4(b),(c)').source.parts).toEqual(['b', 'c']);
    expect(byKey(lqItems('types-of-market-structures'), 'DSE2091/P2/Q5(b)(ii)').source.parts).toEqual(['b/ii']);
    expect(byKey(lqItems('opportunity-cost'), 'DSE2090/P2/Q1').source.parts).toBeUndefined();
    const q4a = byKey(lqItems('opportunity-cost'), 'DSE2090/P2/Q4(a)').question;
    // An id naming a part the question does not hold is no excerpt id: read as a whole question.
    expect(excerptParts({ ...q4a, id: 'pp-DSE2090_P2_Q4_b' })).toBeUndefined();
    expect(excerptParts({ ...q4a, id: 'teacher-own' })).toBeUndefined();
    // The Sample Paper (2025) reads the same way, here and in the reference index (k-1149).
    const sample = JSON.parse(JSON.stringify(q4a).replaceAll('DSE2090', 'DSESP2025')) as Question;
    expect(excerptParts(sample)).toEqual(['a']);
    expect(searchRows('x', { questions: [sample] })[0]).toMatchObject({ source: 'DSESP2025/P2/Q4', parts: ['a'] });
  });

  it('spells the source with its parts: full and short, both languages, as Show source prints it', () => {
    const source = byKey(lqItems('types-of-market-structures'), 'DSE2090/P2/Q4(b),(c)').source;
    expect(sourceLabel(source)).toEqual({ en: 'HKDSE 2090 Paper 2 Q4(b), (c)', zh: '香港中學文憑考試 2090 卷二 第 4(b)、(c) 題' });
    expect(shortSourceLabel(source)).toBe('DSE2090/P2/Q4(b),(c)');
    const sub = byKey(lqItems('types-of-market-structures'), 'DSE2091/P2/Q5(b)(ii)');
    expect(shortSourceLabel(sub.source)).toBe('DSE2091/P2/Q5(b)(ii)');
    // The export's own provenance reads back to the same parts, and prints short with them.
    for (const item of [...lqItems('types-of-market-structures'), ...lqItems('elective-1')]) {
      const read = sourceParts(provenanceOf(item.question))!;
      expect(read.parts).toEqual(item.source.parts);
      expect(plain(sourceTrail(provenanceOf(item.question), 'short').en)).toBe(`(${shortSourceLabel(item.source)})`);
    }
    expect(sourceParts({ en: [], zh: [{ text: '香港中學文憑考試 2090 卷二 第 4(b)、(c) 題' }] })).toMatchObject({ number: 4, parts: ['b', 'c'] });
    expect(shortSource({ exam: 'DSE', when: '2090', paper: 2, number: 4, parts: ['c/ii'] }, 'shortRoman')).toBe('DSE2090/II/Q4(c)(ii)');
    // A wording that only looks like it stays in full.
    expect(sourceParts({ en: [{ text: 'HKDSE 2090 Paper 2 Q4(B)' }], zh: [] })).toBeUndefined();
  });

  it('MC sources print exactly as before', () => {
    const mc = topicOf(mcEntry('opportunity-cost')).items[0];
    expect(mc.source.parts).toBeUndefined();
    expect(sourceLabel(mc.source)).toEqual({ en: 'HKDSE 2090 Paper 1 Q1', zh: '香港中學文憑考試 2090 卷一 第 1 題' });
    expect(sourceParts(provenanceOf(mc.question))).toEqual({ exam: 'DSE', when: '2090', paper: 1, number: 1 });
    expect(mc.marks).toBeUndefined();
  });

  it('two excerpts of one question are two picks; the same excerpt twice is one', () => {
    const q4a = byKey(lqItems('opportunity-cost'), 'DSE2090/P2/Q4(a)');
    const q4bc = byKey(lqItems('types-of-market-structures'), 'DSE2090/P2/Q4(b),(c)');
    expect(q4a.question.lineage?.rootId).toBe(q4bc.question.lineage?.rootId);
    expect(copyKey(q4a.question)).not.toBe(copyKey(q4bc.question));
    const plan = planCopies([q4a, q4bc, q4a]);
    expect(plan.questions.map((q) => q.id)).toEqual([q4a.question.id, q4bc.question.id]);
    expect(plan.repeats).toBe(1);
    expect(leafRoots(q4bc.question)).toEqual(['pp:DSE2090/P2/Q4/b', 'pp:DSE2090/P2/Q4/c']);
  });

  it('a paper holds an excerpt only when it holds all its parts; a whole question holds its excerpts', () => {
    const q7 = byKey(lqItems('in-trade-calculation'), 'DSE2091/P2/Q7').question;
    const q4a = byKey(lqItems('opportunity-cost'), 'DSE2090/P2/Q4(a)').question;
    const q4bc = byKey(lqItems('types-of-market-structures'), 'DSE2090/P2/Q4(b),(c)').question;
    const whole4 = { ...q4bc, id: 'pp-DSE2090_P2_Q4', parts: [...(q4a as StructuredQuestion).parts, ...(q4bc as StructuredQuestion).parts] } as StructuredQuestion;
    expect(heldBy([q4a])(q4bc)).toBe(false);
    expect(heldBy([q4a, q4bc])(whole4)).toBe(true);
    expect(heldBy([whole4])(q4a)).toBe(true);
    expect(leavesHeld(whole4, [q4a])).toEqual({ held: 1, of: 3 });
    expect(heldBy([q7])(q7)).toBe(true);
    // MC, as before: by root id.
    const mc = topicOf(mcEntry('opportunity-cost')).items[0].question;
    expect(heldBy([{ ...mc, id: 'copy' }])(mc)).toBe(true);
    expect(leavesHeld(mc, [mc])).toEqual({ held: 0, of: 0 });
  });
});

describe('taking long questions out', () => {
  beforeEach(() => {
    useWorksheetStore.getState().replaceWorksheet(emptyPaperFor('paper2', 'P2'));
    useBankSession.setState({ review: null });
  });

  it('inserts Q4(a) and later Q4(b), (c) as two questions, and skips each when it is there', () => {
    const q4a = byKey(lqItems('opportunity-cost'), 'DSE2090/P2/Q4(a)');
    const q4bc = byKey(lqItems('types-of-market-structures'), 'DSE2090/P2/Q4(b),(c)');
    expect(insertIntoOpen([q4a], () => '').inserted).toHaveLength(1);
    const second = insertIntoOpen([q4bc, q4a], () => '');
    expect(second).toMatchObject({ skipped: 1 });
    expect(second.inserted).toHaveLength(1);
    const paper = useWorksheetStore.getState().worksheet;
    const copies = paper.questions.filter((q) => q.lineage?.rootId === 'pp:DSE2090/P2/Q4') as StructuredQuestion[];
    expect(copies).toHaveLength(2);
    // Copies keep their parts' identity, so a later look at the bank still knows them.
    expect(copies.flatMap((q) => q.parts.map((p) => p.rootId))).toEqual(['pp:DSE2090/P2/Q4/a', 'pp:DSE2090/P2/Q4/b', 'pp:DSE2090/P2/Q4/c']);
    expect(heldBy(paper.questions)(q4bc.question)).toBe(true);
  });

  it('copies two excerpts of one question into my bank as two questions', async () => {
    const map = new Map<string, Worksheet>();
    const store = {
      list: async () => [...map.values()].map((d) => ({ id: d.id, title: 'Bank', updatedAt: d.updatedAt, kind: d.kind })),
      load: async (id: string) => structuredClone(map.get(id)),
      save: async (w: Worksheet) => void map.set(w.id, structuredClone(w)),
    } as unknown as WorksheetStore;
    const q4a = byKey(lqItems('opportunity-cost'), 'DSE2090/P2/Q4(a)');
    const q4bc = byKey(lqItems('types-of-market-structures'), 'DSE2090/P2/Q4(b),(c)');
    expect(await copyIntoMyBank([q4a], { store })).toMatchObject({ copied: 1, already: 0 });
    expect(await copyIntoMyBank([q4bc, q4a], { store })).toMatchObject({ copied: 1, already: 1 });
    expect([...map.values()][0].questions).toHaveLength(2);
  });
});

describe('writing room on insert (design § 3.2 item 4)', () => {
  const para = (id: string, en: string, zh = '') => ({ kind: 'paragraph' as const, id, text: { en: en ? [{ text: en }] : [], zh: zh ? [{ text: zh }] : [] } });
  const asked = (en: string, zh = ''): StructuredQuestion =>
    ({ id: 'q', type: 'structured', marks: 0, blocks: [para('s', 'Stem.')], parts: [{ id: 'p', blocks: [para('pa', en, zh)], marks: 4 }] }) as unknown as StructuredQuestion;
  const roomOf = (q: StructuredQuestion) => (withWritingRoom(q) as StructuredQuestion).parts[0];

  it('gives each marked leaf dotted lines from its marks: a part, a sub-part, an essay', () => {
    const q4bc = withWritingRoom(byKey(lqItems('types-of-market-structures'), 'DSE2090/P2/Q4(b),(c)').question) as StructuredQuestion;
    // 2 marks → 5 lines, 3 → 7 (the seeded sample's rhythm, `answerSpaceFor`).
    expect(q4bc.parts.map((p) => p.answerSpace)).toEqual([5, 7]);
    const q5 = withWritingRoom(byKey(lqItems('types-of-market-structures'), 'DSE2091/P2/Q5(b)(ii)').question) as StructuredQuestion;
    expect(q5.parts[0].answerSpace).toBeUndefined();
    expect(q5.parts[0].subParts!.map((sub) => sub.answerSpace)).toEqual([7]);
    const q3 = withWritingRoom(byKey(lqItems('efficiency'), 'DSE2091/P2/Q3').question) as StructuredQuestion;
    expect(q3.parts).toHaveLength(0);
    expect(q3.answerSpace).toBe(11);
  });

  it('a group of sub-parts under one marks label gets its room after the group', () => {
    const group = {
      id: 'g', type: 'structured', marks: 0, blocks: [],
      parts: [{ id: 'p', marks: 5, blocks: [para('pa', 'Explain.')], subParts: [{ id: 's1', blocks: [para('a', 'One.')] }, { id: 's2', blocks: [para('b', 'Two.')] }] }],
    } as unknown as StructuredQuestion;
    const part = roomOf(group);
    expect(part.answerSpace).toBe(10);
    expect(part.subParts!.every((sub) => sub.answerSpace === undefined)).toBe(true);
  });

  it('blank axes, no titles, where a part asks for a diagram of the student’s own; none for a printed figure or “without”', () => {
    expect(roomOf(asked('With the aid of a diagram, explain the effect on price.')).answerGraph).toEqual(BANK_ANSWER_GRAPH);
    expect(BANK_ANSWER_GRAPH).toEqual({ lines: 16, width: 'half', showOrigin: true });
    expect(roomOf(asked('', '試以圖解釋價格的變動。')).answerGraph).toEqual(BANK_ANSWER_GRAPH);
    expect(roomOf(asked('With the aid of Figure 2, explain the effect on price.')).answerGraph).toBeUndefined();
    expect(roomOf(asked('Explain, without using a diagram, the effect on price.')).answerGraph).toBeUndefined();
    expect(roomOf(asked('Explain the effect on price.')).answerGraph).toBeUndefined();
    // The fixture's essay works on its own Figure 1: lines, no axes.
    expect((withWritingRoom(byKey(lqItems('efficiency'), 'DSE2091/P2/Q3').question) as StructuredQuestion).answerGraph).toBeUndefined();
  });

  it('keeps room a question already has, gives none to a leaf with no marks, and leaves MC alone', () => {
    const own = asked('With the aid of a diagram, explain.');
    own.parts[0].answerSpace = 3;
    own.parts[0].answerGraph = { lines: 8 };
    expect(roomOf(own)).toMatchObject({ answerSpace: 3, answerGraph: { lines: 8 } });
    const unmarked = asked('Explain.');
    delete unmarked.parts[0].marks;
    expect(withWritingRoom(unmarked)).toBe(unmarked);
    const mc = topicOf(mcEntry('opportunity-cost')).items[0].question;
    expect(withWritingRoom(mc)).toBe(mc);
  });

  it('goes in with the copy only when asked, and the copy still counts as the past paper’s own question', () => {
    useWorksheetStore.getState().replaceWorksheet(emptyPaperFor('paper2', 'P2'));
    const q4bc = byKey(lqItems('types-of-market-structures'), 'DSE2090/P2/Q4(b),(c)');
    insertIntoOpen([q4bc], () => '', { writingRoom: true });
    const [copy] = useWorksheetStore.getState().worksheet.questions as StructuredQuestion[];
    expect(copy.parts.map((p) => p.answerSpace)).toEqual([5, 7]);
    expect(isUnchangedPastPaperCopy(copy)).toBe(true);
    // The bank's own question is never written.
    expect((q4bc.question as StructuredQuestion).parts.every((p) => p.answerSpace === undefined)).toBe(true);
    useWorksheetStore.getState().replaceWorksheet(emptyPaperFor('paper2', 'P2'));
    insertIntoOpen([q4bc], () => '');
    expect((useWorksheetStore.getState().worksheet.questions[0] as StructuredQuestion).parts.every((p) => p.answerSpace === undefined)).toBe(true);
  });
});

describe('a paper of long questions opens its key in the HKEAA style (design § 3.2 item 10)', () => {
  it('New Paper 2, and a worksheet of long questions only: the hkeaa preset, a Marks column', () => {
    for (const paper of [emptyPaperFor('paper2', 'P2'), emptyPaperFor('classroom', 'W', { lq: true })]) {
      expect(paper.answerKeyLayout).toEqual({ preset: 'hkeaa' });
      expect(resolveAnswerKeyLayout(paper.answerKeyLayout)).toMatchObject({ preset: 'hkeaa', lqLayout: 'marksColumn' });
    }
  });

  it('a Paper 1 and a worksheet with MC keep the Classic key (no field)', () => {
    expect(emptyPaperFor('paper1', 'P1').answerKeyLayout).toBeUndefined();
    expect(emptyPaperFor('classroom', 'W').answerKeyLayout).toBeUndefined();
    expect(emptyPaperFor('paper1', 'P1', { lq: true }).answerKeyLayout).toBeUndefined();
  });
});

describe('the long-question card (design § 3.2 item 2)', () => {
  it('says which excerpts are part of a bigger question, from the index', () => {
    const letters = partLettersByTag(manifest.lq!.search!);
    expect([...letters.get('DSE2090/P2/Q4')!].sort()).toEqual(['a', 'b', 'c']);
    expect(wholeQuestionParts(byKey(lqItems('opportunity-cost'), 'DSE2090/P2/Q4(a)').source, letters)).toBe(3);
    expect(wholeQuestionParts(byKey(lqItems('types-of-market-structures'), 'DSE2090/P2/Q4(b),(c)').source, letters)).toBe(3);
    // A whole question, MC, and an excerpt whose question the index knows no other part of: nothing to say.
    expect(wholeQuestionParts(byKey(lqItems('efficiency'), 'DSE2091/P2/Q3').source, letters)).toBeUndefined();
    expect(wholeQuestionParts(topicOf(mcEntry('opportunity-cost')).items[0].source, letters)).toBeUndefined();
    expect(wholeQuestionParts(byKey(lqItems('types-of-market-structures'), 'DSE2091/P2/Q5(b)(ii)').source, letters)).toBeUndefined();
    expect(wholeQuestionParts({ tag: 'DSE2090/P2/Q4', parts: ['a'] }, new Map())).toBeUndefined();
  });

  it('opens the marking scheme as the teacher version prints it, folded by default', () => {
    const q3 = byKey(lqItems('efficiency'), 'DSE2091/P2/Q3');
    const doc = topicOf(lqEntry('efficiency')).doc;
    const student = pastPaperPreviewHtml(q3, doc, 'en')!.html;
    const teacher = pastPaperPreviewHtml(q3, doc, 'en', { scheme: true })!.html;
    expect(student).toContain('With the aid of Figure 1');
    expect(student).not.toContain('Correct quota line');
    expect(teacher).toContain('With the aid of Figure 1');
    expect(teacher).toContain('Correct quota line');
    expect(pastPaperPreviewHtml(q3, doc, 'zh', { scheme: true })!.html).toContain('正確的配額線');
  });

  it('names a leaf whose scheme adds up to other than its marks, as HKEAA printed it (never corrected)', () => {
    // DSE2091/P2/Q3: 7 points of 1 mark against "(6 marks)" (as DSE2014/P2/Q3 is).
    expect(schemeFacts(byKey(lqItems('efficiency'), 'DSE2091/P2/Q3'))).toEqual({ teacher: true, mismatches: [{ label: '', scheme: 7, printed: 6 }] });
    expect(schemeFacts(byKey(lqItems('opportunity-cost'), 'DSE2090/P2/Q4(a)'))).toEqual({ teacher: true, mismatches: [] });
    expect(schemeFacts(topicOf(mcEntry('opportunity-cost')).items[0])).toBeUndefined();
  });

  it('checks a mark the sub-parts share against the whole part, named as the card prints it', () => {
    // Made up: part (b) of a question, 6 + 5 + 4 marks on offer, 10 printed after (iii).
    const excerpt = (mark: number, note?: string): PastPaperItem => {
      const item = byKey(lqItems('opportunity-cost'), 'DSE2090/P2/Q4(a)');
      const subParts = [6, 5, 4].map((marks, i) => ({
        id: `s${i}`,
        blocks: [createParagraphBlock(bi(`effect ${i + 1}`, `影響 ${i + 1}`))],
        scheme: { routes: [{ id: `r${i}`, groups: [{ id: `g${i}`, points: [
          { id: `p${i}`, text: bi('A made-up point.', '虛構要點。'), marks },
          ...(note && i === 2 ? [{ id: 'note', text: bi(note, '') }] : []),
        ] }] }] },
      }));
      const part = { id: 'b', rootId: 'pp:DSE2090/P2/Q4/b', marks: mark, blocks: [createParagraphBlock(bi('Discuss the two plans.', '討論兩項計劃。'))], subParts };
      return { ...item, question: { ...item.question, parts: [part] } as StructuredQuestion };
    };
    const NOTE = 'Note: The maximum marks for part (b) is 10.';
    expect(schemeFacts(excerpt(10, NOTE))).toEqual({ teacher: true, mismatches: [] });
    expect(schemeFacts(excerpt(10))!.mismatches).toEqual([{ label: '(a)', scheme: 15, printed: 10 }]);
    expect(schemeFacts(excerpt(12, NOTE))!.mismatches).toEqual([{ label: '(a)', scheme: 10, printed: 12, stated: true }]);
    // Letters are renumbered in an excerpt: the card prints this part as (a), so the warning says (a).
    const card = pastPaperPreviewHtml(excerpt(10, NOTE), topicOf(lqEntry('opportunity-cost')).doc, 'en')!.html.replace(/<[^>]+>/g, ' ').replace(/&#9;|&nbsp;|\s+/g, ' ');
    expect(card).toMatch(/\(a\)\s+Discuss the two plans\./);
    expect(card).not.toContain('(b)');
    // A mark after (ii) for (i) and (ii) only, then (iii) with its own: the warning names the two.
    const run = excerpt(10);
    const [part] = (run.question as StructuredQuestion).parts;
    delete part.marks;
    part.subParts![1].marks = 10;
    part.subParts![2].marks = 4;
    expect(schemeFacts(run)!.mismatches).toEqual([{ label: '(a)(i)–(ii)', scheme: 11, printed: 10 }]);
  });

  it('a narrow card reads the paper at its own type size; a wide one keeps the page, as before', () => {
    const page = 600;
    expect(sheetScale(390 - 68, page)).toBe(1);
    expect(sheetScale(REFLOW_WIDTH, page)).toBe(1);
    // From 580 px up: the page scaled to fit, never under 72% (unchanged).
    expect(sheetScale(580, page)).toBeCloseTo(580 / 600);
    expect(sheetScale(700, page)).toBe(1);
    expect(sheetScale(0, page)).toBe(0);
    // From 580 px up it is exactly the old rule.
    for (const width of [580, 600, 640, 900]) expect(sheetScale(width, page)).toBe(Math.min(1, Math.max(0.72, width / page)));
    // No jump as a card narrows past the reflow width: one pixel never moves the text size by 1%.
    for (let width = 700; width > 300; width -= 1) {
      expect(Math.abs(sheetScale(width, page) - sheetScale(width - 1, page))).toBeLessThan(0.01);
    }
  });
});

describe('a plain-text scheme’s notation on the card (u-6yzr)', () => {
  const q4a = byKey(lqItems('opportunity-cost'), 'DSE2090/P2/Q4(a)');
  const doc = topicOf(lqEntry('opportunity-cost')).doc;
  const answer = [
    'Reasons:',
    '- practice makes perfect',
    '- any other relevant point @ 1; max: 2',
    '@2; max: 4',
    '(1) for naming + @1; max: 3 for reasons',
    '1 @, max : 3*',
  ].join('\n');
  const withAnswer = (text: BiText): PastPaperItem => {
    const question = q4a.question as StructuredQuestion;
    return { ...q4a, question: { ...question, parts: [{ ...question.parts[0], answer: text, scheme: undefined }, ...question.parts.slice(1)] } };
  };
  const float = (label: string) => `<span style="float:right">${label}</span>`;

  it('prints "n@" and "max: m" in the marks column, as a marking scheme does; the words stay', () => {
    const html = pastPaperPreviewHtml(withAnswer({ en: [{ text: answer }], zh: [] }), doc, 'en', { scheme: true })!.html;
    expect(html).toContain(`${float('1@')}- any other relevant point`);
    expect(html).toContain(float('max: 2'));
    // A label with no words beside it holds a line of its own, as a scheme prints it, rather
    // than riding up beside the next line's words (a paragraph of only a float has no height).
    expect(html).toMatch(new RegExp(`${float('2@')}\u00a0</p>`));
    expect(html).toMatch(new RegExp(`${float('max: 4')}\u00a0</p>`));
    expect(html).toContain(float('max: 3*'));
    expect(html).toContain('- practice makes perfect');
    expect(html).not.toContain('@2; max: 4');
    expect(html).not.toContain('@ 1; max: 2');
    // Notation inside prose is HKEAA's sentence: printed as written.
    expect(html).toContain('(1) for naming + @1; max: 3 for reasons');
  });

  it('in Chinese as a Chinese scheme prints it; the Student view and Word copy are unchanged', () => {
    const zh = withAnswer({ en: [], zh: [{ text: '理由：\n@2; max: 4' }] });
    expect(pastPaperPreviewHtml(zh, doc, 'zh', { scheme: true })!.html).toContain(float('最高：4'));
    const item = withAnswer({ en: [{ text: answer }], zh: [] });
    expect(pastPaperPreviewHtml(item, doc, 'en')!.html).not.toContain('@');
    const single: Worksheet = { ...doc, questions: [item.question], flow: [{ type: 'question', id: item.question.id }] };
    const word = questionClipboardHtml(single, item.question.id, { language: 'en', version: 'teacher' });
    expect(word).toContain('@2; max: 4');
    expect(word).toContain('- any other relevant point @ 1; max: 2');
    expect(word).not.toContain(float('2@'));
  });

  it('leaves an answer without notation exactly as before', () => {
    const plainAnswer = withAnswer(bi('Demand increases.\nPrice rises.', ''));
    const html = pastPaperPreviewHtml(plainAnswer, doc, 'en', { scheme: true })!.html;
    expect(html).toContain('Demand increases.<br/>Price rises.');
  });
});

describe('tables inside parts are sized to their words', () => {
  const fitted = (table: TableBlock | undefined) => typeof table?.width === 'number' && table.width < 1;

  it('in the stem, a part, and under a marking-scheme point', () => {
    const q7 = byKey(lqItems('in-trade-calculation'), 'DSE2091/P2/Q7').question as StructuredQuestion;
    expect(fitted(q7.blocks[1] as TableBlock)).toBe(true);
    expect(fitted(q7.parts[1].blocks[1] as TableBlock)).toBe(true);
    const point = q7.parts[0].subParts![1].scheme!.routes[0].groups[0].points[0];
    expect(fitted(point.blocks![0] as TableBlock)).toBe(true);
    // The file itself is untouched: the export leaves every table without a width.
    const raw = JSON.parse(pack['lq/in-trade-calculation.json']).questions[0];
    expect(raw.parts[1].blocks[1].width).toBeUndefined();
  });

  it('leaves a question with no table, and MC questions, as they were', () => {
    const q4a = JSON.parse(pack['lq/opportunity-cost.json']).questions[1];
    const parts = (byKey(lqItems('opportunity-cost'), 'DSE2090/P2/Q4(a)').question as StructuredQuestion).parts;
    // Only the topic tag differs (k-0841: 'A.scarcity' is shared, so the excerpt says its LQ topic in memory).
    const withoutTags = (list: Array<Record<string, unknown>>) => list.map((part) => Object.fromEntries(Object.entries(part).filter(([key]) => key !== 'tags')));
    expect(withoutTags(parts as never)).toEqual(withoutTags(q4a.parts));
    expect(parts.map((part) => part.tags)).toEqual(q4a.parts.map((part: { tags: string[] }) => [...part.tags, '@lq:opportunity-cost']));
    const mcRaw = JSON.parse(pack['topics/efficiency.json']).questions[0];
    expect(topicOf(mcEntry('efficiency')).items[0].question.blocks).toEqual(mcRaw.blocks);
  });
});

describe('search walks parts, with a marks filter', () => {
  const row = (key: string) => manifest.lq!.search!.find((r) => sourceKey(r.source) === key)!;

  it('the index holds the stem, lead-ins and the taken parts in reading order, never the scheme', () => {
    const q4bc = row('DSE2090/P2/Q4(b),(c)');
    expect(q4bc.en).toBe(
      'Kwan runs a small bakery in a housing estate. Suppose three new bakeries open in the estate. State one change Kwan may see in her daily sales. Identify the market structure of bakeries in the estate. Give TWO reasons.',
    );
    expect(q4bc.zh).toContain('假設屋邨內新開了三間麵包店。');
    expect(q4bc.en).not.toContain('Monopolistic');
    expect(row('DSE2091/P2/Q5(b)(ii)').en).toBe('A ferry company is the only one serving an outlying island. Explain whether the company can set its fare without losing all of its passengers.');
    expect(row('DSE2091/P2/Q3').pictures).toBe(1);
  });

  it('carries each excerpt’s total as the editor counts it', () => {
    expect(manifest.lq!.search!.map((r) => [sourceKey(r.source), r.marks])).toEqual([
      ['DSE2090/P2/Q1', 5],
      ['DSE2090/P2/Q4(a)', 2],
      ['DSE2090/P2/Q4(b),(c)', 5],
      ['DSE2091/P2/Q5(b)(ii)', 3],
      ['DSE2091/P2/Q3', 6],
      ['DSE2091/P2/Q7', 8],
      ['CE2090/P1/Q9', 6],
      ['DSE2090/P2/Q12(c)', 3],
    ]);
    for (const id of ['opportunity-cost', 'types-of-market-structures', 'efficiency', 'in-trade-calculation', 'elective-1']) {
      for (const item of lqItems(id)) expect(item.marks, sourceKey(item.source)).toBe(row(sourceKey(item.source)).marks);
    }
  });

  it('a downloaded excerpt is found by its part text and by its part-aware source', () => {
    const q4bc = byKey(lqItems('types-of-market-structures'), 'DSE2090/P2/Q4(b),(c)');
    expect(matchItem(q4bc, { words: 'daily sales' })).toBe(true);
    expect(matchItem(q4bc, { words: 'q4(b),(c)' })).toBe(true);
    expect(matchItem(row('DSE2090/P2/Q4(b),(c)'), { words: 'daily sales' })).toBe(true);
  });

  it('≤ N marks keeps what is worth at most N; an MC row (no marks) is kept', () => {
    const shown = (max: number) => manifest.lq!.search!.filter((r) => matchItem(r, { maxMarks: max })).map((r) => sourceKey(r.source));
    expect(shown(3)).toEqual(['DSE2090/P2/Q4(a)', 'DSE2091/P2/Q5(b)(ii)', 'DSE2090/P2/Q12(c)']);
    expect(shown(8)).toHaveLength(8);
    expect(manifest.search!.every((r) => matchItem(r, { maxMarks: 1 }))).toBe(true);
  });
});

describe('the bank store with long questions', () => {
  const BASE = 'https://bank.test/';
  const deps = (cache = createMemoryCache(), fetched: string[] = []): Deps => ({
    fetchText: async (url) => {
      const file = url.slice(BASE.length);
      fetched.push(file);
      return file in pack ? { ok: true, text: pack[file] } : { ok: false, reason: 'notFound' };
    },
    cache,
    sha256: async (text) => (await import('node:crypto')).createHash('sha256').update(text, 'utf8').digest('hex'),
    now: () => '2090-01-01T00:00:00Z',
  });

  it('opens an LQ topic by its lq: id, keeps it, and a new list keeps it too', async () => {
    const cache = createMemoryCache();
    const fetched: string[] = [];
    const bank = createPastPaperBank({ deps: deps(cache, fetched), source: () => BASE });
    await bank.getState().open();
    const state = await bank.getState().topic('lq:efficiency');
    expect(state).toMatchObject({ state: 'ready' });
    expect(fetched).toEqual(['manifest.json', 'lq/efficiency.json']);
    await loadManifest(BASE, deps(cache));
    expect(await cache.get(cacheKey(BASE, 'lq/efficiency.json'))).toBeDefined();
  });

  it('downloads every LQ topic, and only those, for a search without an index', async () => {
    const fetched: string[] = [];
    const bank = createPastPaperBank({ deps: deps(createMemoryCache(), fetched), source: () => BASE });
    await bank.getState().open();
    await bank.getState().loadAll(undefined, 'lq');
    expect(fetched.filter((f) => f !== 'manifest.json').sort()).toEqual(manifest.lq!.topics.map((t) => t.file).sort());
    expect(Object.keys(bank.getState().topics).every((id) => id.startsWith('lq:'))).toBe(true);
  });

  it('a pick of an MC topic and its LQ namesake never meet (distinct ids)', () => {
    const ids = listedTopics(manifest).map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

/** A bank excerpt as the public pack files it: EDB codes per part (the topic's `syllabus`). */
function excerpt(partTags: string[][], questionTags: string[] = ['DSE2090/P2/Q4']): StructuredQuestion {
  const q = createStructuredQuestion();
  return { ...q, tags: questionTags, parts: partTags.map((tags) => ({ ...createPart(), tags })) };
}

describe('a bank long question says its LQ topic (k-0841)', () => {
  it('adds @lq: to each part whose shared codes do not say the topic alone', () => {
    const tax = withLqTopicTag(excerpt([['I.fiscal'], ['I.fiscal']]), 'tax');
    expect(tax.parts.map((part) => part.tags)).toEqual([
      ['I.fiscal', '@lq:tax'],
      ['I.fiscal', '@lq:tax'],
    ]);
    expect(viewCodesOf(derivedTags(tax), 'lq')).toEqual(['@lq:tax']);
    // The source tag stays on the question.
    expect(tax.tags).toEqual(['DSE2090/P2/Q4']);
  });

  it('leaves a question whose codes already say the topic as it is (same object)', () => {
    const q = excerpt([['C.intervention']]);
    expect(withLqTopicTag(q, 'government-intervention')).toBe(q);
    const both = excerpt([['F.national-income', 'F.price-level']]);
    expect(withLqTopicTag(both, 'real-nominal-gdp')).toBe(both);
  });

  it('tags a question with no parts on its own list', () => {
    const q = { ...createStructuredQuestion(), tags: ['CE1999/P1/Q3', 'B.factors'] };
    expect(withLqTopicTag(q, 'wage-payment-methods').tags).toEqual(['CE1999/P1/Q3', 'B.factors', '@lq:wage-payment-methods']);
  });

  it('never tags a list the topic does not cover, or for a topic this build does not list', () => {
    const q = excerpt([['B.factors'], ['J.trade']]);
    expect(withLqTopicTag(q, 'wage-payment-methods').parts.map((part) => part.tags)).toEqual([['B.factors', '@lq:wage-payment-methods'], ['J.trade']]);
    const unknown = excerpt([['J.trade']]);
    expect(withLqTopicTag(unknown, 'in-trade-calculation')).toBe(unknown);
  });
});
