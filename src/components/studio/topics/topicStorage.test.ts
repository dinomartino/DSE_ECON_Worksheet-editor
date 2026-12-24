import { expect, it } from 'vitest';
import { memoryStorage } from '@/test/memoryStorage';
import { localTopicStorage, MAX_TOPICS, readTopic, topicName, TOPICS_KEY, type DrqTopic } from './topicStorage';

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
  expect(topicName(topic('a', { reading: { ...topic('a').reading, summary: { en: 'Fares went up.', zh: '' } } }))).toBe('Fares went up');
  const both = { summary: { en: 'Fares rise', zh: '票價上升' }, facts: [], missing: [], concepts: [], whyNone: { en: '', zh: '' } };
  expect(topicName(topic('a', { reading: both, language: 'zh' }))).toBe('票價上升');
  expect(topicName(topic('a', { reading: { ...both, summary: { en: '', zh: '' } } }))).toBe('Made-up Daily');
});
