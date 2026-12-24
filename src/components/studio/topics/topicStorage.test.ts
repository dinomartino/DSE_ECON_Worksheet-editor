import { expect, it } from 'vitest';
import { ferryDraft, ferryPlan } from '@/test/drqFixture';
import { memoryStorage } from '@/test/memoryStorage';
import { readChat } from '../chat/chatStorage';
import type { Chat } from '../chat/chatTypes';
import { localTopicStorage, MAX_TOPICS, readTopic, topicDrqs, topicName, TOPICS_KEY, writtenDrqs, type DrqTopic } from './topicStorage';

const topic = (id: string, patch: Partial<DrqTopic> = {}): DrqTopic => ({
  v: 1,
  id,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  language: 'en',
  sources: [{ id: 'S1', kind: 'link', outlet: 'Made-up Daily', date: '2026-11-02', title: '', url: '', text: '', kept: true }],
  reading: { summary: { en: `Event ${id}`, zh: '' }, facts: [], missing: [], concepts: [], whyNone: { en: '', zh: '' }, known: [] },
  ...patch,
});
const saved = (store: Storage): Array<{ id?: string }> => JSON.parse(store.getItem(TOPICS_KEY)!);
const many = (n: number) => Array.from({ length: n }, (_, i) => topic(`t${i}`));

it('keeps several topics, newest first, and changes or deletes one at a time', () => {
  const store = memoryStorage();
  const topics = localTopicStorage(store);
  expect(topics.load()).toEqual([]);
  expect(topics.put(topic('a'))).toBeUndefined();
  topics.put(topic('b', { updatedAt: '2026-12-03T00:00:00.000Z' }));
  topics.put(topic('a', { updatedAt: '2026-12-04T00:00:00.000Z', name: 'Ferry' }));
  expect(localTopicStorage(store).load()).toEqual([topic('a', { updatedAt: '2026-12-04T00:00:00.000Z', name: 'Ferry' }), topic('b', { updatedAt: '2026-12-03T00:00:00.000Z' })]);
  expect(topics.remove('a')).toBeUndefined();
  expect(topics.remove('never there')).toBeUndefined();
  expect(topics.load().map((t) => t.id)).toEqual(['b']);
  // The last one deleted stays deleted.
  topics.remove('b');
  expect(localTopicStorage(store).load()).toEqual([]);
});

it("a damaged entry, a newer build's and another window's are left exactly as they are", () => {
  const damaged = { v: 1, id: 'broken', reading: 5 };
  const newer = { ...topic('newer'), v: 2, extra: ['kept'] };
  const store = memoryStorage({ [TOPICS_KEY]: JSON.stringify([damaged, topic('a'), newer, null]) });
  const topics = localTopicStorage(store);
  expect(topics.load().map((t) => t.id)).toEqual(['a']);
  localTopicStorage(store).put(topic('other window'));
  topics.put(topic('a', { name: 'Renamed' }));
  topics.remove('nothing');
  expect(saved(store)).toEqual([damaged, topic('a', { name: 'Renamed' }), newer, null, topic('other window')]);
  // This window's older copy never replaces what a newer build saved of it.
  expect(topics.put(topic('newer'))).toBe('error');
  expect(saved(store)[2]).toEqual(newer);
});

it(`refuses topic ${MAX_TOPICS + 1} until one is deleted, and never drops one for it`, () => {
  const store = memoryStorage({ [TOPICS_KEY]: JSON.stringify([{ damaged: true }, ...many(MAX_TOPICS)]) });
  const topics = localTopicStorage(store);
  const before = store.getItem(TOPICS_KEY);
  expect(topics.put(topic('one more'))).toBe('limit');
  expect(store.getItem(TOPICS_KEY)).toBe(before);
  // Those already there are still saved.
  expect(topics.put(topic('t3', { name: 'Changed' }))).toBeUndefined();
  topics.remove('t0');
  expect(topics.put(topic('one more'))).toBeUndefined();
  expect(topics.load()).toHaveLength(MAX_TOPICS);
});

it('a full or unusable storage is reported, with the last saved list still there', () => {
  const store = memoryStorage({ [TOPICS_KEY]: JSON.stringify([topic('a')]) });
  const failing = (error: unknown) => ({ getItem: store.getItem, setItem: () => { throw error; } });
  expect(localTopicStorage(failing(new DOMException('', 'QuotaExceededError'))).put(topic('b'))).toBe('full');
  expect(localTopicStorage(failing(new Error('blocked'))).remove('a')).toBe('error');
  expect(localTopicStorage(store).load().map((t) => t.id)).toEqual(['a']);
  expect(localTopicStorage({ getItem: () => { throw new Error('blocked'); }, setItem: () => undefined }).put(topic('b'))).toBe('error');
  // A shape this build doesn't know is not written over; text that is no JSON is put aside.
  const unknown = memoryStorage({ [TOPICS_KEY]: '{"v":2}' });
  expect(localTopicStorage(unknown).put(topic('b'))).toBe('error');
  expect(unknown.getItem(TOPICS_KEY)).toBe('{"v":2}');
  const cut = memoryStorage({ [TOPICS_KEY]: '[{"v":1,' });
  expect(localTopicStorage(cut).put(topic('b'))).toBeUndefined();
  expect(cut.getItem(`${TOPICS_KEY}.damaged`)).toBe('[{"v":1,');
});

it("an article's text in the file is never read back", () => {
  const raw = { ...topic('a'), sources: [{ id: 'S1', kind: 'link', outlet: 'Made-up Daily', date: '2026-11-02', title: 'Headline', url: 'https://news.example.com', text: 'All of it' }] };
  expect(readTopic(raw)).toEqual(topic('a'));
});

it('a topic goes by its own name, else its summary, else its news outlet', () => {
  expect(topicName(topic('a', { name: ' Ferry ' }))).toBe('Ferry');
  expect(topicName(topic('a'))).toBe('Event a');
  expect(topicName(topic('a', { reading: { ...topic('a').reading!, summary: { en: 'Fares went up.', zh: '' } } }))).toBe('Fares went up');
  const both = { summary: { en: 'Fares rise', zh: '票價上升' }, facts: [], missing: [], concepts: [], whyNone: { en: '', zh: '' } };
  expect(topicName(topic('a', { reading: both, language: 'zh' }))).toBe('票價上升');
  expect(topicName(topic('a', { reading: { ...both, summary: { en: '', zh: '' } } }))).toBe('Made-up Daily');
});

/** A chat as the DRQ tab saves it: one DRQ, planned, and written when `versions` says so. */
const chatWith = (versions: number, state = 'open'): Chat =>
  readChat({
    v: 1, id: 'c1', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', refs: [], drafts: [], picks: [], lastText: '', settings: { count: 1, level: 'same', language: 'en' },
    turns: [
      { id: 'u1', role: 'user', text: 'A DRQ on ferry fares', refs: [] },
      { id: 'a1', role: 'ai', steps: [], notes: [], draftIds: [], drqId: 'd1', drq: { id: 'd1', no: 1, text: 'A DRQ on ferry fares', sides: ['en'], plan: ferryPlan(), versions: Array.from({ length: versions }, () => ({ draft: ferryDraft(), notes: [], plan: ferryPlan() })), at: Math.max(0, versions - 1), examples: [], state } },
    ],
  })!;
const { reading: _reading, ...bare } = topic('d', { sources: [] });
void _reading;

it('keeps the DRQ with its plan and versions, with or without What happened', () => {
  const store = memoryStorage();
  const both = topic('a', { chat: chatWith(2) });
  const described: DrqTopic = { ...bare, chat: chatWith(0) };
  localTopicStorage(store).put(both);
  localTopicStorage(store).put(described);
  const [a, d] = ['a', 'd'].map((id) => localTopicStorage(store).load().find((t) => t.id === id)!);
  expect(a).toEqual(both);
  expect(d).toEqual(described);
  expect([writtenDrqs(a).length, writtenDrqs(d).length, topicDrqs(d).length]).toEqual([1, 0, 1]);
  // With no summary, it goes by what the DRQ is about.
  expect(topicName(d)).toBe(ferryPlan().theme.en);
  // A rejected DRQ is nothing to lose, but it still names its topic.
  expect(topicDrqs({ chat: chatWith(1, 'rejected') })).toEqual([]);
  expect(topicName({ ...bare, chat: chatWith(1, 'rejected') })).toBe(ferryPlan().theme.en);
});

it('with neither What happened nor a DRQ there is no topic; a damaged DRQ leaves What happened; a newer build’s is not opened', () => {
  expect(readTopic(bare)).toBeUndefined();
  expect(readTopic({ ...bare, chat: { ...chatWith(0), turns: [] } })).toBeUndefined();
  expect(readTopic({ ...topic('a'), chat: { v: 1, turns: 'x' } })).toEqual(topic('a'));
  expect(readTopic({ ...topic('a'), chat: { ...chatWith(1), v: 2 } })).toBeUndefined();
});
