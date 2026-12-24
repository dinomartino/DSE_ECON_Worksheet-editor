import { beforeEach, describe, expect, it } from 'vitest';
import { drqQuestion, type DrqDraft } from '@/drqDraft';
import { copyQuestion, rootIdOf } from '@/model/lineage';
import { contentKey } from '@/library/contentKey';
import { installLocalStorage } from '@/library/bankTestKit';
import { bi } from '@/model/text';
import { createParagraphBlock } from '@/model/factories';
import type { Question, StructuredQuestion, Worksheet } from '@/model/types';
import { LocalStorageWorksheetStore } from '@/storage';
import { ferryDraft, ferryPlan } from '@/test/drqFixture';
import type { DrqChatDraft } from '../chat/chatTypes';
import { drqPartsRoot, drqRoot, keepDrq, keepDrqParts } from './keepDrq';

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

describe('keeping some of its parts', () => {
  const partOf = (q: Question) => (q as StructuredQuestion).parts.map((p) => p.marks);
  /** `d` without its first part, as "leave out (a)" writes it. */
  const without = (d: DrqDraft): DrqDraft => ({ ...d, parts: d.parts.slice(1) });

  it('is a question of its own beside the whole DRQ, with an Undo that takes only it out', async () => {
    const d = drq(ferryDraft());
    await keepDrq(d, OPTS, io());
    const done = await keepDrqParts(d, ['c'], OPTS, io());
    expect(done?.kind).toBe('added');
    const [whole, part] = await held();
    expect(rootIdOf(whole)).toBe(drqRoot(d));
    expect(rootIdOf(part)).toBe(drqPartsRoot(d, ['c']));
    expect(rootIdOf(part)).not.toBe(rootIdOf(whole));
    expect(partOf(part)).toEqual([4]);
    expect(await done!.undo!()).toBe(true);
    expect((await held()).map((q) => q.id)).toEqual([whole.id]);
  });

  it('twice is one copy; other parts, and the same one with another, are their own', async () => {
    const d = drq(ferryDraft());
    await keepDrqParts(d, ['c'], OPTS, io());
    expect((await keepDrqParts(d, ['c'], OPTS, io()))?.kind).toBe('same');
    await keepDrqParts(d, ['d'], OPTS, io());
    await keepDrqParts(d, ['d', 'c'], OPTS, io());
    expect((await held()).map(partOf)).toEqual([[4], [4], [4, 4]]);
    expect(new Set((await held()).map(rootIdOf)).size).toBe(3);
  });

  it('all of them is the whole DRQ; none is nothing', async () => {
    const d = drq(ferryDraft());
    await keepDrqParts(d, ['a', 'b', 'c', 'd', 'e'], OPTS, io());
    expect((await keepDrq(d, OPTS, io()))?.kind).toBe('same');
    expect(await keepDrqParts(d, [], OPTS, io())).toBeUndefined();
    expect(await held()).toHaveLength(1);
  });

  it('a changed part replaces its own copy, also after an earlier part was left out and its letter moved', async () => {
    const harder = (x: DrqDraft): DrqDraft => ({ ...x, parts: x.parts.map((p, i) => (i === 2 ? { ...p, text: { en: 'Explain, with a diagram.', zh: '以圖解釋。' } } : p)) });
    await keepDrqParts(drq(ferryDraft()), ['c'], OPTS, io());
    const two = drq(ferryDraft(), harder(ferryDraft()));
    expect((await keepDrqParts(two, ['c'], OPTS, io()))?.kind).toBe('replaced');
    // Now (c) is (b), and the old (d) is (c): it must not take (c)'s place.
    const three = drq(ferryDraft(), harder(ferryDraft()), without(harder(ferryDraft())));
    expect((await keepDrqParts(three, ['b'], OPTS, io()))?.kind).toBe('same');
    expect((await keepDrqParts(three, ['c'], OPTS, io()))?.kind).toBe('added');
    expect(await held()).toHaveLength(2);
  });

  it('a copy the teacher edited is left, and the new version goes in beside it', async () => {
    await keepDrqParts(drq(ferryDraft()), ['e'], OPTS, io());
    await editKept(reworded);
    const again = drq(ferryDraft(), { ...ferryDraft(), essay: { ...ferryDraft().essay, lead: { en: 'New lead.', zh: '新引言。' } } });
    expect((await keepDrqParts(again, ['e'], OPTS, io()))?.kind).toBe('beside');
    expect(await held()).toHaveLength(2);
  });

  it('a part added by a change is not the one whose letter it took', async () => {
    const d = ferryDraft();
    const added: DrqDraft = { ...d, parts: [{ ...d.parts[0], text: { en: 'State one cost.', zh: '寫出一項成本。' } }, ...d.parts] };
    await keepDrqParts(drq(d), ['a'], OPTS, io());
    expect((await keepDrqParts(drq(d, added), ['a'], OPTS, io()))?.kind).toBe('added');
    expect((await keepDrqParts(drq(d, added), ['b'], OPTS, io()))?.kind).toBe('same');
  });

  it('a saved list whose versions point at themselves still keeps', async () => {
    const d = drq(ferryDraft(), changed());
    d.versions[1].from = 1;
    expect((await keepDrqParts(d, ['a'], OPTS, io()))?.kind).toBe('added');
  });
});
