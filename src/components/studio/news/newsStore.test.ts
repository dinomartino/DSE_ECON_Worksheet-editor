import { describe, expect, it, vi } from 'vitest';
import { PRESETS } from '@/ai/providers';
import type { AiClient } from '@/ai/types';
import { usableFacts } from '@/news/check';
import { MAX_SOURCES } from '@/news/types';
import { LinkError, type LinkPage } from '@/platform/newsLink';
import { localTopicStorage, MAX_TOPICS, TOPICS_KEY } from '../topics/topicStorage';
import { createNewsStore, type NewsEnv } from './newsStore';

// Every article here is made up.
const HTML = `<meta property="og:site_name" content="Made-up Daily"><article><h1>Ferry fares to rise</h1><p>${'The ferry company raised its adult fare by 20% to $6 from this month. '.repeat(4)}</p></article>`;
const page = (html: string): LinkPage => ({ finalUrl: 'https://example.com/a', contentType: 'text/html', bytes: new TextEncoder().encode(html) });
const bi = (en: string) => ({ en, zh: '' });
const REPLY = JSON.stringify({
  summary: bi('A ferry firm now charges more.'),
  facts: [{ text: bi('Adults pay 20% more'), source: 'S1', clear: true, why: bi('') }],
  missing: [],
  concepts: [{ code: 'C.ped', fit: 'in', why: bi('Riders respond') }],
  whyNone: bi(''),
});

function setup(env: Partial<NewsEnv> = {}, reply: () => Promise<string> = async () => REPLY) {
  const complete = vi.fn(async () => ({ text: await reply(), finish: 'stop' as const, dialect: 'prompt' as const, model: 'mock', ms: 1, charged: 12 }));
  const client: AiClient = { complete, listModels: async () => [] };
  const store = createNewsStore({
    resolve: async () => ({ ok: true, deps: { client, preset: PRESETS.gemini } }),
    readLink: async () => page(HTML),
    readPicture: async () => undefined,
    ...env,
  });
  return { store, complete, s: () => store.getState() };
}

describe('sources', () => {
  it('a link becomes a source; reading a page asks no AI', async () => {
    const readLink = vi.fn(async () => page(HTML));
    const { s, complete } = setup({ readLink });
    expect(await s().addLink(' example.com/a ')).toBe(true);
    expect(readLink.mock.calls).toEqual([['https://example.com/a']]);
    expect(s().sources).toMatchObject([{ id: 'S1', kind: 'link', outlet: 'Made-up Daily', url: 'https://example.com/a' }]);
    expect(complete).not.toHaveBeenCalled();
  });

  it('a refusal or a wall is said, asked for once, and leaves pasting', async () => {
    const readLink = vi.fn(async (): Promise<LinkPage> => { throw new LinkError('refused'); });
    const { s } = setup({ readLink });
    expect(await s().addLink('https://example.com/a')).toBe(false);
    expect(s()).toMatchObject({ problem: 'refused', sources: [], busy: undefined });
    expect(readLink).toHaveBeenCalledTimes(1);
    s().addText('text');
    expect(s().sources).toMatchObject([{ kind: 'text', text: '' }]);
    expect(s().problem).toBeUndefined();
    const wall = setup({ readLink: async () => page('<p>Verify you are human</p>') });
    await wall.s().addLink('https://example.com/a');
    expect(wall.s()).toMatchObject({ problem: 'wall', sources: [] });
  });

  it('a screenshot is read offline; without the engine it says so', async () => {
    const png = new Blob([new Uint8Array([1])], { type: 'image/png' });
    const box: Array<[number, number]> = [[0, 0], [9, 0], [9, 9], [0, 9]];
    const { s } = setup({ readPicture: async () => ({ width: 9, height: 9, ms: 1, lines: [{ text: '2026年11月3日 票價加兩成', score: 0.6, box }] }) });
    await s().addPicture(png);
    expect(s().sources).toMatchObject([{ kind: 'screenshot', date: '2026-11-03' }]);
    expect(s().unsure).toEqual(['S1']);
    const web = setup();
    await web.s().addPicture(png);
    expect(web.s().problem).toBe('noOcr');
    await web.s().addPicture(new Blob([], { type: 'image/heic' }));
    expect(web.s().problem).toBe('badPicture');
  });

  it('holds at most four', () => {
    const { s } = setup();
    for (let i = 0; i < MAX_SOURCES + 2; i += 1) s().addText('table');
    expect(s().sources).toHaveLength(MAX_SOURCES);
  });

  it('a page that comes after Clear is not added', async () => {
    let answer: (p: LinkPage) => void = () => {};
    const { s } = setup({ readLink: () => new Promise((resolve) => { answer = resolve; }) });
    const reading = s().addLink('https://example.com/a');
    s().clear();
    answer(page(HTML));
    expect(await reading).toBe(false);
    expect(s()).toMatchObject({ sources: [], busy: undefined });
  });
});

describe('What happened', () => {
  async function read() {
    const all = setup();
    await all.s().addLink('https://example.com/a');
    await all.s().read();
    return all;
  }

  it('reads the sources once and counts the charge', async () => {
    const { s, complete } = await read();
    expect(complete).toHaveBeenCalledTimes(1);
    expect(s()).toMatchObject({ spent: 12, stale: false, reading: { concepts: [{ code: 'C.ped', fit: 'in' }] } });
    expect(usableFacts(s().reading!, s().sources)).toHaveLength(1);
  });

  it('asks nothing without words to read', async () => {
    const { s, complete } = setup();
    s().addText('text');
    await s().read();
    expect(complete).not.toHaveBeenCalled();
  });

  it("the teacher's corrections are checked again, with no AI", async () => {
    const { s, complete } = await read();
    s().editFact('F1', { text: bi('Adults pay 30% more') });
    expect(usableFacts(s().reading!, s().sources)).toHaveLength(0);
    s().editFact('F1', { text: bi('Adults pay $6') });
    expect(usableFacts(s().reading!, s().sources)).toHaveLength(1);
    s().removeSource('S1');
    expect(usableFacts(s().reading!, s().sources)).toHaveLength(0);
    expect(s().stale).toBe(true);
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it('concepts: one to three, no repeats, and a changed one loses the fit the AI gave', async () => {
    const { s } = await read();
    s().addConcept('C.ped');
    s().addConcept('C.market-demand');
    expect(s().reading!.concepts.map((c) => c.code)).toEqual(['C.ped', 'C.market-demand']);
    s().editConcept(0, { why: bi('mine') });
    expect(s().reading!.concepts[0].fit).toBe('in');
    s().editConcept(0, { code: 'C.market-supply' });
    expect(s().reading!.concepts[0]).toEqual({ code: 'C.market-supply', why: bi('mine') });
    s().removeConcept(1);
    expect(s().reading!.concepts).toHaveLength(1);
  });

  it('Stop drops the late reply', async () => {
    let answer: (text: string) => void = () => {};
    const { s } = setup({}, () => new Promise((resolve) => { answer = resolve; }));
    await s().addLink('https://example.com/a');
    const run = s().read();
    await vi.waitFor(() => expect(s().busy).toBe('read'));
    await new Promise((r) => setTimeout(r, 0));
    s().stop();
    answer(REPLY);
    await run;
    expect(s().busy).toBeUndefined();
    expect(s().reading).toBeUndefined();
    expect(s().error).toBeUndefined();
  });
});

describe('saved topics', () => {
  /** One computer's storage, with room for `room` characters. */
  function computer() {
    const data = new Map<string, string>();
    const disk = { room: Infinity };
    const topics = localTopicStorage({
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => {
        if (v.length > disk.room) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
        data.set(k, v);
      },
    });
    return { topics, disk, raw: () => data.get(TOPICS_KEY) ?? '', open: (env: Partial<NewsEnv> = {}) => setup({ topics, ...env }) };
  }
  async function saved(pc = computer(), env: Partial<NewsEnv> = {}) {
    const one = pc.open(env);
    await one.s().addLink('https://example.com/a');
    await one.s().read();
    one.s().flush();
    return { pc, ...one };
  }
  const reopened = async () => {
    const { pc, s } = await saved();
    const again = pc.open();
    expect(again.s().openTopic(s().topicId!)).toBe(true);
    return { pc, ...again };
  };

  it('is saved from the first reading, by itself, without the article', async () => {
    vi.useFakeTimers();
    try {
      const pc = computer();
      const { s } = pc.open();
      await s().addLink('https://example.com/a');
      await vi.advanceTimersByTimeAsync(5000);
      expect(pc.raw()).toBe('');
      await s().read();
      await vi.advanceTimersByTimeAsync(5000);
      expect(s().topics).toHaveLength(1);
      expect(s().topicId).toBe(s().topics[0].id);
      expect(pc.raw()).toContain('Adults pay 20% more');
      expect(pc.raw()).not.toMatch(/ferry company|Ferry fares|example\.com/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens again as it was, is no change by itself, and a correction goes to the same topic', async () => {
    const { pc, s, complete } = await reopened();
    expect(s()).toMatchObject({ stale: false, reading: { facts: [{ text: bi('Adults pay 20% more') }] }, sources: [{ outlet: 'Made-up Daily', text: '', url: '' }] });
    expect(usableFacts(s().reading!, s().sources)).toHaveLength(1);
    const before = pc.raw();
    s().flush();
    expect(pc.raw()).toBe(before);
    s().editFact('F1', { text: bi('The adult fare is 20% higher') });
    s().flush();
    expect(pc.topics.load().map((t) => t.reading?.facts[0].text.en)).toEqual(['The adult fare is 20% higher']);
    s().editFact('F1', { text: bi('The adult fare is 30% higher') });
    expect(usableFacts(s().reading!, s().sources)).toHaveLength(0);
    await s().read();
    expect(complete).not.toHaveBeenCalled();
  });

  it('takes the same article back into its source; another one is a new source', async () => {
    const { s } = await reopened();
    expect(await s().addLink('https://example.com/a')).toBe(true);
    expect(s()).toMatchObject({ stale: false, sources: [{ id: 'S1', url: 'https://example.com/a' }] });
    expect(s().sources).toHaveLength(1);
    const other = await reopened();
    const twin = other.pc.open({ readLink: async () => page(HTML.replaceAll('20%', '5%')) });
    twin.s().openTopic(other.s().topicId!);
    await twin.s().addLink('https://example.com/b');
    expect(twin.s().sources.map((x) => x.id)).toEqual(['S1', 'S2']);
    expect(twin.s().stale).toBe(true);
  });

  it('a half-pasted text loses nothing that was seen before', async () => {
    const { pc, s } = await reopened();
    s().editSource('S1', { text: 'The ferry' });
    expect(s().stale).toBe(false);
    s().flush();
    const again = pc.open();
    again.s().openTopic(s().topicId!);
    expect(usableFacts(again.s().reading!, again.s().sources)).toHaveLength(1);
  });

  it('New topic starts blank and saves what was there first', async () => {
    const { pc, s } = await saved();
    s().editSummary({ en: 'Fares went up' });
    expect(s().newTopic()).toBe(true);
    expect(s()).toMatchObject({ sources: [], reading: undefined, topicId: undefined });
    expect(pc.topics.load()[0].reading?.summary.en).toBe('Fares went up');
    await s().addLink('https://example.com/a');
    await s().read();
    s().flush();
    expect(pc.topics.load()).toHaveLength(2);
  });

  it('is renamed, and a blank name goes back to the summary', async () => {
    const { pc, s } = await saved();
    s().renameTopic(s().topicId!, '  Ferry  ');
    s().editSummary({ en: 'Fares went up' });
    s().flush();
    expect(pc.topics.load()[0]).toMatchObject({ name: 'Ferry', reading: { summary: { en: 'Fares went up' } } });
    s().renameTopic(s().topicId!, ' ');
    s().flush();
    expect(pc.topics.load()[0].name).toBeUndefined();
  });

  it('Undo of a delete puts the topic back, and the article with it when it was open', async () => {
    const { pc, s } = await saved();
    const id = s().topicId!;
    const undo = s().deleteTopic(id)!;
    expect(s()).toMatchObject({ topics: [], topicId: undefined, reading: undefined });
    undo();
    expect(s().topicId).toBe(id);
    expect(s().sources[0].text).toContain('ferry company');
    expect(pc.topics.load().map((t) => t.id)).toEqual([id]);
    // Something new on screen stays there.
    const again = s().deleteTopic(id)!;
    s().addText('text');
    again();
    expect(s().sources).toMatchObject([{ kind: 'text' }]);
    expect(s().topics).toHaveLength(1);
  });

  it('at the limit asks which topic goes, before anything is spent', async () => {
    const { pc, s } = await saved();
    const first = pc.topics.load()[0];
    for (let i = 1; i < MAX_TOPICS; i += 1) pc.topics.put({ ...first, id: `t${i}` });
    const { s: other, complete } = pc.open();
    await other().addLink('https://example.com/a');
    await other().read();
    expect(complete).not.toHaveBeenCalled();
    expect(other().askDelete).toBe(true);
    expect(other().reading).toBeUndefined();
    other().deleteTopic('t1');
    expect(other().askDelete).toBe(false);
    await other().read();
    other().flush();
    expect(pc.topics.load()).toHaveLength(MAX_TOPICS);
    // The one that was open goes on being saved at the limit.
    s().editSummary({ en: 'Fares went up' });
    s().flush();
    expect(s().saveProblem).toBeUndefined();
  });

  it('a reading that has no room is said, stays on screen, and is saved once there is', async () => {
    const { pc, s } = await saved();
    const { s: other } = pc.open();
    await other().addLink('https://example.com/a');
    await other().read();
    pc.disk.room = 10;
    expect(other().newTopic()).toBe(false);
    expect(other()).toMatchObject({ saveProblem: { problem: 'full' }, topicId: undefined });
    expect(other().openTopic(s().topicId!)).toBe(false);
    expect(other().reading).toBeDefined();
    expect(pc.topics.load()).toHaveLength(1);
    pc.disk.room = Infinity;
    other().deleteTopic(s().topicId!);
    expect(other().saveProblem).toBeUndefined();
    expect(pc.topics.load().map((t) => t.id)).toEqual([other().topicId]);
  });

  it("says how many lines still hold the article's words, and saves the rest", async () => {
    const { pc, s } = await saved();
    s().editFact('F1', { text: bi('The ferry company raised its adult fare by 20% to $6 from this month') });
    s().flush();
    expect(s().copied).toBe(1);
    expect(pc.raw()).not.toContain('raised its adult fare');
    s().editFact('F1', { text: bi('Adults pay 20% more') });
    s().flush();
    expect(s().copied).toBe(0);
    expect(pc.topics.load()[0].reading?.facts).toHaveLength(1);
  });

  it('a topic another window deleted is said by the list, not opened', async () => {
    const { pc, s } = await saved();
    const { s: other } = pc.open();
    other().refreshTopics();
    pc.topics.remove(s().topicId!);
    expect(other().openTopic(s().topicId!)).toBe(false);
    expect(other().topics).toEqual([]);
  });
});

it('with no topic storage, keeps nothing outside memory', async () => {
  const setItem = vi.fn();
  vi.stubGlobal('localStorage', { getItem: () => null, setItem, removeItem: () => {} });
  try {
    const { s } = setup();
    await s().addLink('https://example.com/a');
    await s().read();
    expect(setItem).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
