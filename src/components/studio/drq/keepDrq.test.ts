import { beforeEach, describe, expect, it } from 'vitest';
import { drqQuestion, type DrqDraft } from '@/drqDraft';
import { copyQuestion, rootIdOf } from '@/model/lineage';
import { derivedTags } from '@/model/tagSlots';
import { contentKey } from '@/library/contentKey';
import { installLocalStorage } from '@/library/bankTestKit';
import { bi } from '@/model/text';
import { createParagraphBlock } from '@/model/factories';
import type { Question, StructuredQuestion, Worksheet } from '@/model/types';
import { LocalStorageWorksheetStore } from '@/storage';
import { ferryDraft, ferryPlan } from '@/test/drqFixture';
import type { DrqChatDraft } from '../chat/chatTypes';
import { drqPartsOf } from '@/model/drqParts';
import { drqPlace, putIn } from '../panel/drqPaper';
import { drqAsQuestion, drqForPaper, drqRoot, keepDrq } from './keepDrq';

/** Keep in my 題庫 on a DRQ's card, on a real browser store; the DRQ is the made-up ferry one. */

const OPTS = { answerSpace: true };
let store: LocalStorageWorksheetStore;
beforeEach(() => {
  installLocalStorage();
  store = new LocalStorageWorksheetStore();
});
const io = () => ({ store, openDocId: 'none' });

const version = (draft: DrqDraft) => ({ draft, notes: [], plan: ferryPlan() });
const drq = (...drafts: DrqDraft[]): DrqChatDraft => ({ id: 'd1', no: 1, state: 'open', versions: drafts.map(version), at: drafts.length - 1, plan: ferryPlan(), sides: ['en', 'zh'], examples: [] }) as unknown as DrqChatDraft;
const changed = (): DrqDraft => {
  const d = ferryDraft();
  return { ...d, intro: { ...d.intro, en: 'A ferry line put its fares up.' } };
};
const banks = async (): Promise<Worksheet[]> => (await Promise.all((await store.list()).filter((s) => s.kind === 'bank').map((s) => store.load(s.id)))).filter((d) => d !== undefined) as Worksheet[];
const held = async (): Promise<Question[]> => (await banks()).flatMap((b) => b.questions);
/** The teacher edits the kept copy in 題庫. */
async function editKept(fn: (q: Question) => Question) {
  const [bank] = await banks();
  await store.save({ ...bank, questions: bank.questions.map(fn) });
}
const reworded = (q: Question): Question => ({ ...q, blocks: [createParagraphBlock(bi('Mine', '')), ...q.blocks] }) as Question;

it('a draft built twice is one question, charts and forums too', () => {
  expect(contentKey(drqQuestion(ferryDraft(), OPTS))).toBe(contentKey(drqQuestion(ferryDraft(), OPTS)));
  const kinds = (['table', 'barChart', 'lineChart', 'text', 'views', 'forum', 'stakeholders'] as const).map((kind) => ({
    ...ferryDraft().sources[0],
    kind,
    views: [{ who: { en: 'A', zh: '甲' }, says: { en: 'Yes', zh: '是' } }, { who: { en: 'B', zh: '乙' }, says: { en: 'No', zh: '否' } }],
    chart: { categories: [{ en: '1', zh: '1' }], series: [{ label: { en: 'x', zh: 'x' }, values: [1] }], yTitle: { en: '', zh: '' }, xTitle: { en: '', zh: '' } },
  }));
  const all = { ...ferryDraft(), sources: kinds } as DrqDraft;
  expect(contentKey(drqQuestion(all, OPTS))).toBe(contentKey(drqQuestion(all, OPTS)));
});

describe('keeping', () => {
  it('saves what Accept would, both languages, in a bank made for it, marked AI-made', async () => {
    const done = await keepDrq(drq(ferryDraft()), OPTS, io());
    expect(done?.kind).toBe('added');
    const [q] = await held();
    expect(contentKey(q)).toBe(contentKey(drqQuestion(ferryDraft(), OPTS)));
    expect(q).toMatchObject({ aiMade: true });
    expect(rootIdOf(q)).toBe(drqRoot({ id: 'd1' }));
    expect((await banks())[0].flow).toEqual([{ type: 'question', id: q.id }]);
  });

  it('twice is one copy, with no Undo to take the first away', async () => {
    await keepDrq(drq(ferryDraft()), OPTS, io());
    const again = await keepDrq(drq(ferryDraft()), OPTS, io());
    expect(again?.kind).toBe('same');
    expect(again?.undo).toBeUndefined();
    expect(await held()).toHaveLength(1);
  });

  it('after a change replaces its own copy in its place, topics the teacher set kept', async () => {
    await keepDrq(drq(ferryDraft()), OPTS, io());
    await editKept((q) => ({ ...q, tags: ['A.scarcity'], tagsAt: '2026-12-24T00:00:00.000Z' }) as Question);
    const [before] = await held();
    const done = await keepDrq(drq(ferryDraft(), changed()), OPTS, io());
    expect(done?.kind).toBe('replaced');
    const now = await held();
    expect(now).toHaveLength(1);
    expect(now[0]).toMatchObject({ id: before.id, tags: ['A.scarcity'] });
    expect(contentKey(now[0])).toBe(contentKey(drqQuestion(changed(), OPTS)));
  });

  it('also from a paper without answer lines', async () => {
    await keepDrq(drq(ferryDraft()), OPTS, io());
    expect((await keepDrq(drq(ferryDraft()), { answerSpace: false }, io()))?.kind).toBe('replaced');
    expect(await held()).toHaveLength(1);
  });

  it('never replaces a copy the teacher edited: the new one goes in beside it', async () => {
    await keepDrq(drq(ferryDraft()), OPTS, io());
    await editKept(reworded);
    const [mine] = await held();
    expect((await keepDrq(drq(ferryDraft(), changed()), OPTS, io()))?.kind).toBe('beside');
    const now = await held();
    expect(now).toHaveLength(2);
    expect(now[0]).toEqual(mine);
    expect(new Set(now.map(rootIdOf)).size).toBe(1);
    // From then on its own copy is the one kept up to date.
    expect((await keepDrq(drq(ferryDraft(), changed(), ferryDraft()), OPTS, io()))?.kind).toBe('replaced');
    expect((await held())[0]).toEqual(mine);
  });

  it('two DRQs are two questions; a plan alone is nothing to keep', async () => {
    await keepDrq(drq(ferryDraft()), OPTS, io());
    await keepDrq({ ...drq(changed()), id: 'd2' }, OPTS, io());
    expect(new Set((await held()).map(rootIdOf)).size).toBe(2);
    expect(await keepDrq(drq(), OPTS, io())).toBeUndefined();
  });
});

describe('Undo', () => {
  it('takes out what was added, and puts back what was replaced', async () => {
    const first = await keepDrq(drq(ferryDraft()), OPTS, io());
    const [before] = await held();
    const second = await keepDrq(drq(ferryDraft(), changed()), OPTS, io());
    expect(await second!.undo!()).toBe(true);
    expect(await held()).toEqual([before]);
    expect(await first!.undo!()).toBe(true);
    expect(await held()).toEqual([]);
    expect((await banks())[0].flow).toEqual([]);
    // Pressed twice.
    expect(await first!.undo!()).toBe(false);
  });

  it('spares a copy changed since, its topics included, and every other question', async () => {
    const done = await keepDrq(drq(ferryDraft()), OPTS, io());
    const [bank] = await banks();
    const other = copyQuestion(bank.questions[0]);
    await store.save({ ...bank, questions: [...bank.questions, { ...other, lineage: undefined }], flow: [...bank.flow, { type: 'question', id: other.id }] } as Worksheet);
    await editKept((q) => (rootIdOf(q) === drqRoot({ id: 'd1' }) ? ({ ...q, tags: ['A.scarcity'] } as Question) : q));
    expect(await done!.undo!()).toBe(false);
    expect(await held()).toHaveLength(2);
  });
});

describe('its parts, by where each began', () => {
  const root = drqRoot({ id: 'd1' });
  const keys = (d: DrqChatDraft) => drqPartsOf(drqAsQuestion(d, OPTS)!).map((p) => p.key.slice(root.length + 1));
  const madeOf = (d: DrqChatDraft, parts?: string[]) => {
    const build = drqForPaper(d, OPTS, parts?.map((l) => `${root}/${l}`))!;
    return build.fill({ ...drqQuestion(ferryDraft(), OPTS), id: 'fresh' } as Question) as StructuredQuestion;
  };

  it('the copy in 題庫, the one in a paper and a part of either know a part alike', async () => {
    const d = drq(ferryDraft());
    await keepDrq(d, OPTS, io());
    const kept = (await held())[0] as StructuredQuestion;
    const want = ['a', 'b', 'c', 'd', 'e'].map((l) => `${root}/${l}`);
    expect(kept.parts.map((p) => p.rootId)).toEqual(want);
    expect(madeOf(d).parts.map((p) => p.rootId)).toEqual(want);
    const one = madeOf(d, ['c']);
    expect(one.parts.map((p) => p.rootId)).toEqual([`${root}/c`]);
    expect(rootIdOf(one)).toBe(`${root}/c`);
  });

  it('a part alone is under its own topic, not the rest of the DRQ\'s', () => {
    const d = ferryDraft();
    const two = drq({ ...d, parts: d.parts.map((p, i) => ({ ...p, keyPoint: i === 2 ? 'C.pes' : p.keyPoint })) });
    expect(derivedTags(madeOf(two))).toEqual(expect.arrayContaining(['C.ped', 'C.pes']));
    expect(derivedTags(madeOf(two, ['c']))).toEqual(['C.pes']);
    expect(derivedTags(madeOf(two, ['a']))).toEqual(['C.ped']);
  });

  it('a part keeps its name when an earlier one is left out and its letter moves', () => {
    const d = ferryDraft();
    expect(keys(drq(d, { ...d, parts: d.parts.slice(1) }))).toEqual(['b', 'c', 'd', 'e']);
    const harder = { ...d, parts: d.parts.map((p, i) => (i === 2 ? { ...p, text: { en: 'Explain, with a diagram.', zh: '以圖解釋。' } } : p)) };
    expect(keys(drq(d, harder))).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(keys(drq(d, harder, { ...harder, parts: harder.parts.slice(1) }))).toEqual(['b', 'c', 'd', 'e']);
  });

  it('a part a change added is not the one whose letter it took', () => {
    const d = ferryDraft();
    const added: DrqDraft = { ...d, parts: [{ ...d.parts[0], text: { en: 'State one cost.', zh: '寫出一項成本。' } }, ...d.parts] };
    expect(keys(drq(d, added))).toEqual(['a1', 'a', 'b', 'c', 'd', 'e']);
  });

  it('a part added to a DRQ in the paper is named too, so it is not put in twice', () => {
    const d = ferryDraft();
    const more: DrqDraft = { ...d, parts: [...d.parts, { ...d.parts[0], text: { en: 'State one cost.', zh: '寫出一項成本。' } }] };
    const first = drq(d);
    const question = drqForPaper(first, OPTS)!.fill({ ...drqQuestion(d, OPTS), id: 'q1' } as Question) as StructuredQuestion;
    const changed = { ...first, versions: [...first.versions, { ...version(more), from: 0 }], at: 1, state: 'added', inPaper: { question: 'q1', at: 0 } } as DrqChatDraft;
    const put = putIn(changed, drqPlace(changed, { questions: [question] })!, OPTS)!.question;
    expect(put.parts.map((p) => p.rootId)).toEqual(drqPartsOf(drqAsQuestion(changed, OPTS)!).map((p) => p.key));
    expect(put.parts.map((p) => p.rootId?.slice(root.length + 1))).toEqual(['a', 'b', 'c', 'd', 'e1', 'e']);
  });

  it('a saved list whose versions point at themselves is still read', () => {
    const d = drq(ferryDraft(), changed());
    d.versions[1].from = 1;
    expect(keys(d)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});
