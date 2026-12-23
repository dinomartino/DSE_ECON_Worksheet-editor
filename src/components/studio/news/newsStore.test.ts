import { describe, expect, it, vi } from 'vitest';
import { PRESETS } from '@/ai/providers';
import type { AiClient } from '@/ai/types';
import { usableFacts } from '@/news/check';
import { MAX_SOURCES } from '@/news/types';
import { LinkError, type LinkPage } from '@/platform/newsLink';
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

it('keeps nothing of an article outside memory', async () => {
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
