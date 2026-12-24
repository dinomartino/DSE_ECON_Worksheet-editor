import { expect, it, vi } from 'vitest';
import { PRESETS } from '@/ai/providers';
import { ferryDraft, ferryPlan } from '@/test/drqFixture';
import { memoryStorage } from '@/test/memoryStorage';
import { drqsOf } from '../chat/chatTypes';
import type { DrqEngine } from '../chat/drqEngine';
import { createNewsStore } from '../news/newsStore';
import { planHere } from '../news/start';
import { createTopicChatStore, topicChatOf } from './topicChat';
import { localTopicStorage, MAX_TOPICS, TOPICS_KEY, type DrqTopic } from './topicStorage';

/** The DRQ tab with no paper (k-1078 step 4): the plan, the DRQ and its versions, kept in the topic. The AI is faked, the DRQ and the news made up. */

const deps = { client: { complete: async () => { throw new Error('no call'); }, listModels: async () => [] }, preset: PRESETS.gemini, glossary: null };
const changed = () => {
  const d = ferryDraft();
  return { ...d, intro: { ...d.intro, en: 'A ferry line put its fares up.' } };
};

const CALL = { notes: [], model: 'mock', usage: { input: 1, output: 1 } };

/** One computer, and a window of the app on it. */
function computer() {
  const disk = memoryStorage();
  const plan = vi.fn<DrqEngine['plan']>(async () => ({ out: { ok: true as const, plan: ferryPlan(), ...CALL }, grounded: 0 }));
  const write = vi.fn<DrqEngine['write']>(async () => ({ out: { ok: true as const, draft: ferryDraft(), ...CALL }, grounded: 0 }));
  const edit = vi.fn(async () => ({ out: { ok: true as const, draft: changed(), notes: [], came: { sources: [], parts: [] } }, grounded: 0 }));
  const engine = { resolve: async () => ({ ok: true, deps }), examples: async () => [], plan, write, edit } as unknown as DrqEngine;
  const open = () => {
    const chat = createTopicChatStore(() => 'en', engine);
    const news = createNewsStore({ resolve: async () => ({ ok: true, deps }), readLink: async () => { throw new Error('no link'); }, readPicture: async () => undefined, topics: localTopicStorage(disk), chat: topicChatOf(chat) });
    const s = () => news.getState();
    const drqs = () => drqsOf(chat.getState().chats.find((c) => c.id === chat.getState().activeId)!);
    return { s, chat, drqs, c: () => chat.getState(), start: (from: Parameters<typeof planHere>[0]) => planHere(from, 'en', s(), chat), done: () => vi.waitFor(() => expect(s().writing).toBe(false)) };
  };
  return { open, plan, write, disk, topics: localTopicStorage(disk), raw: () => disk.getItem(TOPICS_KEY) ?? '' };
}
const NEWS = { news: [{ text: 'Adults pay 20% more', outlet: 'Made-up Daily', date: '2026-11-03' }], articles: [{ label: 'Made-up Daily, 2026-11-03', text: 'The company put its fares up from Monday.' }], keyPoints: ['C.ped'], unnamed: [] };

it('from the teacher’s words: planned, written and changed with no paper, and opened again as it was', async () => {
  const pc = computer();
  const one = pc.open();
  expect(one.start('A DRQ on ferry fares')).toBe(true);
  expect(one.s()).toMatchObject({ view: 'drq', writing: true });
  await one.done();
  one.s().flush();
  expect(pc.topics.load()).toHaveLength(1);
  const [d] = one.drqs();
  await one.c().writeDrq(d.id);
  await one.c().changeDrq(d.id, 'Open with the fares');
  one.s().flush();
  const two = pc.open();
  expect(two.s().openTopic(pc.topics.load()[0].id)).toBe(true);
  expect(two.s()).toMatchObject({ view: 'drq', reading: undefined });
  expect(two.drqs()).toEqual(one.drqs());
  expect(two.drqs()[0].versions).toHaveLength(2);
  // Opening is no change; another change goes to the same topic.
  const before = pc.raw();
  two.s().flush();
  expect(pc.raw()).toBe(before);
  await two.c().writeDrq(d.id);
  two.s().flush();
  expect(pc.topics.load().map((t) => drqsOf(t.chat!)[0].versions.length)).toEqual([3]);
});

it('from What happened: the facts go to the AI, the article is only compared with and never saved', async () => {
  const pc = computer();
  const { start, done, s, c, drqs } = pc.open();
  start(NEWS);
  await done();
  await c().writeDrq(drqs()[0].id);
  s().flush();
  expect(pc.plan.mock.calls[0][0].articles).toMatchObject([{ confirmed: true, text: 'Adults pay 20% more' }]);
  expect(pc.write.mock.calls[0][0].neverCopy).toEqual(NEWS.articles);
  expect(pc.raw()).toContain('Adults pay 20% more');
  expect(pc.raw()).not.toContain('from Monday');
});

it('each topic has its own DRQ, and the one being written stays on screen', async () => {
  const pc = computer();
  const { start, done, s, c, drqs } = pc.open();
  start('First');
  expect(s().newTopic()).toBe(false);
  expect(start('Twice')).toBe(false);
  await done();
  const first = drqs()[0].id;
  expect(s().newTopic()).toBe(true);
  expect(s().view).toBe('read');
  expect(drqs()).toEqual([]);
  start('Second');
  await done();
  s().flush();
  expect(pc.topics.load()).toHaveLength(2);
  const writing = c().writeDrq(drqs()[0].id);
  const other = pc.topics.load().find((t) => drqsOf(t.chat!)[0].id === first)!;
  expect(s().openTopic(other.id)).toBe(false);
  expect(s().deleteTopic(s().topicId!)).toBeUndefined();
  await writing;
  expect(s().openTopic(other.id)).toBe(true);
  expect(drqs().map((d) => [d.id, d.text])).toEqual([[first, 'First']]);
  expect(pc.topics.load().map((t) => drqsOf(t.chat!)[0].versions.length).sort()).toEqual([0, 1]);
});

it('Undo of a delete brings the DRQ back to the screen and the list', async () => {
  const pc = computer();
  const { start, done, s, drqs } = pc.open();
  start('Ferries');
  await done();
  s().flush();
  const was = drqs();
  const undo = s().deleteTopic(s().topicId!);
  expect([pc.topics.load().length, drqs().length]).toEqual([0, 0]);
  undo!();
  expect(drqs()).toEqual(was);
  expect(s().view).toBe('drq');
  expect(pc.topics.load().map((t) => drqsOf(t.chat!))).toEqual([was]);
});

it('with no room for another topic it asks before anything is spent', () => {
  const pc = computer();
  const full: DrqTopic[] = Array.from({ length: MAX_TOPICS }, (_, i) => ({ v: 1, id: `t${i}`, createdAt: '2026-12-01', updatedAt: '2026-12-01', language: 'en', sources: [], reading: { summary: { en: `Event ${i}`, zh: '' }, facts: [], missing: [], concepts: [], whyNone: { en: '', zh: '' }, known: [] } }));
  pc.disk.setItem(TOPICS_KEY, JSON.stringify(full));
  const { start, s } = pc.open();
  expect(start('One more')).toBe(false);
  expect(s()).toMatchObject({ askDelete: true, writing: false, view: 'read' });
  expect(pc.plan).not.toHaveBeenCalled();
  expect(pc.topics.load()).toHaveLength(MAX_TOPICS);
});

it('closed while it was writing: the topic opens with that reply stopped, and can be written again', async () => {
  const pc = computer();
  const one = pc.open();
  one.start('Ferries');
  await one.done();
  let finish = () => {};
  pc.write.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve({ out: { ok: true, draft: ferryDraft(), ...CALL }, grounded: 0 }); }));
  void one.c().writeDrq(one.drqs()[0].id);
  await vi.waitFor(() => expect(pc.write).toHaveBeenCalled());
  one.s().flush();
  const two = pc.open();
  two.s().openTopic(pc.topics.load()[0].id);
  const replies = two.c().chats[0].turns.flatMap((t) => (t.role === 'ai' ? [t] : []));
  expect(replies.flatMap((t) => t.steps.map((step) => step.state))).not.toContain('run');
  expect(replies.at(-1)!.notes).toContainEqual({ kind: 'stopped' });
  await two.c().writeDrq(two.drqs()[0].id);
  expect(two.drqs()[0].versions).toHaveLength(1);
  finish();
});

it('a topic whose only DRQ was rejected opens on it, where it can be brought back', async () => {
  const pc = computer();
  const { start, done, s, c, drqs } = pc.open();
  start('Ferries');
  await done();
  c().setDraftState(drqs()[0].id, 'rejected');
  s().newTopic();
  s().openTopic(pc.topics.load()[0].id);
  expect(s().view).toBe('drq');
  expect(drqs()[0].state).toBe('rejected');
});
