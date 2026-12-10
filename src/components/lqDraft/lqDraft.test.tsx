import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiErrorInfo } from '@/ai/errors';
import { PRESETS } from '@/ai/providers';
import type { CompletionRequest } from '@/ai/types';
import { createWorksheetFrom } from '@/model/newWorksheet';
import type { StructuredQuestion } from '@/model/types';
import { parseManifest, parseTopic, type Manifest } from '@/pastpapers/pack';
import { buildLqPack } from '@/test/pastpaperLqFixture';
import { NOTES_SETTINGS } from '@/settings/grounding';
import { appSettings } from '@/settings/store';
import { scriptedClient } from '@/translate/testKit';
import { LQ_DRAFT_MESSAGES } from './messages';

// A server render reads zustand's initial state; read the live ones so setState shows.
vi.mock('@/store/worksheetStore', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/store/worksheetStore')>();
  const store = real.useWorksheetStore;
  const live = <T,>(select: (s: ReturnType<typeof store.getState>) => T): T => select(store.getState());
  return { ...real, useWorksheetStore: Object.assign(live, store) };
});
vi.mock('@/components/lqDraft/lqDraftStore', async (importOriginal) => {
  const real = await importOriginal<typeof import('./lqDraftStore')>();
  const store = real.useLqDraft;
  const live = <T,>(select: (s: ReturnType<typeof store.getState>) => T): T => select(store.getState());
  return { ...real, useLqDraft: Object.assign(live, store) };
});

const { useWorksheetStore } = await import('@/store/worksheetStore');
const { useAppDialogs } = await import('@/store/appDialogs');
const { setLqDraftEnv, useLqDraft } = await import('./lqDraftStore');
const { LqDraftDialog } = await import('./LqDraftDialog');
const { LQ_DRAFT_TASK_MARKER } = await import('@/lqDraft');

/**
 * ✦ Draft an LQ's dialog and store (k-0797), on a faked provider and the made-up pack: the
 * three steps, the AI's key point and the studio's Change, the real LQ it was written like,
 * the Teacher-version preview with its notes, Add (one commit, selected, Undo), Try again
 * (the last try sent), and a read-only paper.
 */

const EN = LQ_DRAFT_MESSAGES;
const pack = buildLqPack();
const manifest = parseManifest(JSON.parse(pack['manifest.json'])) as Manifest;

const PICK = JSON.stringify({ concept: { en: 'gains from trade', zh: '貿易得益' }, picks: [{ code: 'J.trade', reason: 'It asks about trade.', reasonZh: '題目關於貿易。' }] });
const point = (en: string, marks: number) => ({ text: { en, zh: '' }, marks, alternatives: [] });
const scheme = (...points: ReturnType<typeof point>[]) => ({ groups: [{ heading: { en: '', zh: '' }, each: 0, take: 0, max: 0, points }] });
const DRAFT = (stem = 'Country A and Country B produce rice and cloth.') =>
  JSON.stringify({
    stem: { en: stem, zh: '' },
    parts: [
      { text: { en: 'State one gain from trade.', zh: '' }, marks: 1, scheme: scheme(point('Lower prices', 1)), subParts: [] },
      { text: { en: 'Explain which country should export cloth.', zh: '' }, marks: 4, scheme: scheme(point('Cost of cloth in A', 1), point('Cost of cloth in B', 1), point('B has the lower cost', 2)), subParts: [] },
    ],
  });

function setup(replies: Array<string | ((req: CompletionRequest) => string)>) {
  const client = scriptedClient(replies);
  const loaded: string[] = [];
  setLqDraftEnv({
    resolve: async () => ({ ok: true, deps: { client, preset: PRESETS.gemini, glossary: null } }),
    bank: {
      open: async () => undefined,
      lq: () => manifest.lq,
      items: async (id) => {
        loaded.push(id);
        const entry = manifest.lq!.topics.find((t) => t.id === id);
        return entry ? parseTopic(JSON.parse(pack[entry.file]), entry)!.items : undefined;
      },
    },
    own: { rows: async () => [], load: async () => null },
    corpus: async () => null,
  });
  const ws = createWorksheetFrom({ documentType: 'lqMock' });
  useWorksheetStore.getState().replaceWorksheet(ws);
  useWorksheetStore.setState({ readOnly: false, mode: { ...useWorksheetStore.getState().mode, language: 'en' } });
  return { client, loaded, ws };
}

const html = () => renderToStaticMarkup(<LqDraftDialog />);
const store = () => useLqDraft.getState();

afterEach(() => {
  setLqDraftEnv(null);
  store().close();
  store().setText('');
  store().setMarks(undefined);
});

describe('✦ Draft an LQ: ask', () => {
  it('nothing shows until it is opened; the ask has the words, Any and the totals, and Draft waits for words', () => {
    setup([]);
    expect(html()).toBe('');
    store().open();
    const ask = html();
    expect(ask).toContain(EN.askLabel.en);
    expect(ask).toContain(EN.marksAny.en);
    for (const n of [6, 8, 10, 12]) expect(ask).toContain(`data-marks="${n}"`);
    expect(ask).toMatch(/data-lq-draft-run[^>]*disabled|disabled[^>]*data-lq-draft-run/);
    // No topic picker (u-lm1c): the AI picks it.
    expect(ask).not.toMatch(/<select/);
  });
});

describe('✦ Draft an LQ: the run', () => {
  it('pick, find, write: the key point, the real LQ, the question as the Teacher version, no notes', async () => {
    const { client, loaded } = setup([PICK, DRAFT()]);
    store().open();
    store().setText('A question on comparative advantage and gains from trade');
    store().setMarks(5);
    await store().run();
    const state = store().state;
    expect(state.phase).toBe('review');
    expect(store().picks.map((p) => p.code)).toEqual(['J.trade']);
    // 5 marks asked: the 6-mark question is the closer model, before the 8-mark one.
    expect(store().examples.map((e) => e.id)).toEqual(['CE2090/P1/Q9', 'DSE2091/P2/Q7']);
    expect(loaded).toEqual(['lq:in-trade-calculation']);
    // Step 1 is the studio's pick, step 2 one write with the examples in it.
    expect(client.requests).toHaveLength(2);
    expect(client.requests[0].feature).toBe('studio.pick');
    expect(client.requests[1].system.startsWith(LQ_DRAFT_TASK_MARKER)).toBe(true);
    const payload = JSON.parse(client.requests[1].turns[0].content);
    expect(payload.examples.map((e: { source: string }) => e.source)).toEqual(['CE2090/P1/Q9', 'DSE2091/P2/Q7']);
    expect(payload.totalMarks).toBe(5);
    const review = html();
    expect(review).toContain('data-testid="lq-draft-review"');
    expect(review).toContain('data-pick="J.trade"');
    expect(review).toContain('data-lq-examples="2"');
    expect(review).toContain('data-lq-draft-sheet');
    expect(review).not.toContain('data-lq-notes');
    expect(review).toContain(EN.add.en);
  });

  it('a draft whose scheme disagrees with its marks is shown with the note, never hidden', async () => {
    const bad = JSON.parse(DRAFT());
    bad.parts[1].scheme.groups[0].points[2].marks = 1;
    setup([PICK, JSON.stringify(bad)]);
    store().open();
    store().setText('Gains from trade');
    await store().run();
    expect(store().state.phase).toBe('review');
    expect(html()).toContain('data-lq-note="scheme"');
  });

  it('a reply that cannot be built says so, with Try again', async () => {
    setup([PICK, JSON.stringify({ stem: { en: 'x', zh: '' }, parts: [] })]);
    store().open();
    store().setText('Gains from trade');
    await store().run();
    expect(store().state).toEqual({ phase: 'failed', fails: ['It has no parts'] });
    expect(html()).toContain(EN.failedHead.en.replace("'", '&#x27;'));
  });

  it('a provider error is shown with its own actions', async () => {
    setLqDraftEnv({
      resolve: async () => ({ ok: false, error: aiErrorInfo('notConfigured', 'gemini') }),
      bank: { open: async () => undefined, lq: () => undefined, items: async () => undefined },
      own: { rows: async () => [], load: async () => null },
      corpus: async () => null,
    });
    store().open();
    store().setText('Gains from trade');
    await store().run();
    expect(store().state.phase).toBe('error');
  });

  it('no real LQ on the topic: written from the syllabus alone, and said', async () => {
    setup([JSON.stringify({ concept: { en: '', zh: '' }, picks: [{ code: 'H.money', reason: '', reasonZh: '' }] }), DRAFT()]);
    store().open();
    store().setText('Money supply');
    await store().run();
    expect(store().examples).toEqual([]);
    expect(html()).toContain('data-lq-examples="0"');
  });
});

describe('✦ Draft an LQ: Change, Try again', () => {
  it('Change sets the key point and writes nothing; Try again finds real LQ on it and sends the last try', async () => {
    const { client, loaded } = setup([PICK, DRAFT(), DRAFT('Two countries trade wheat and steel.')]);
    store().open();
    store().setText('Gains from trade');
    await store().run();
    store().changePick('A.scarcity');
    expect(client.requests).toHaveLength(2);
    expect(store().pickedBy).toBe('you');
    expect(html()).toContain('data-lq-pick-stale');
    await store().tryAgain();
    expect(client.requests).toHaveLength(3);
    const payload = JSON.parse(client.requests[2].turns[0].content);
    expect(payload.keyPoints[0].code).toBe('A.scarcity');
    expect(payload.previous.stem.en).toContain('Country A');
    expect(store().examples.map((e) => e.id)).toContain('DSE2090/P2/Q1');
    expect(loaded).toContain('lq:opportunity-cost');
    expect(store().examplesStale).toBe(false);
  });

  it('Try again on the same key point keeps the examples and sends the last try', async () => {
    const { client, loaded } = setup([PICK, DRAFT(), DRAFT('Two countries trade wheat and steel.')]);
    store().open();
    store().setText('Gains from trade');
    await store().run();
    const before = loaded.length;
    await store().tryAgain();
    expect(client.requests).toHaveLength(3);
    expect(loaded.length).toBe(before);
    expect(JSON.parse(client.requests[2].turns[0].content).previous).toBeDefined();
  });
});

describe('✦ Draft an LQ: Add', () => {
  it('one commit: a structured question, AI-made, tagged with the key point, selected; Undo takes it out', async () => {
    const { ws } = setup([PICK, DRAFT()]);
    store().open();
    store().setText('Gains from trade');
    await store().run();
    const before = useWorksheetStore.getState().worksheet.questions.length;
    const depth = useWorksheetStore.getState().past.length;
    store().add();
    const after = useWorksheetStore.getState();
    expect(after.worksheet.id).toBe(ws.id);
    expect(after.worksheet.questions).toHaveLength(before + 1);
    expect(after.past.length).toBe(depth + 1);
    const state = store().state;
    if (state.phase !== 'review' || !state.review.added) throw new Error('not added');
    const added = after.worksheet.questions.find((q) => q.id === state.review.added!.questionId) as StructuredQuestion;
    expect(added.type).toBe('structured');
    expect(added.aiMade).toBe(true);
    expect(added.tags).toEqual(['J.trade']);
    expect(added.parts.map((p) => p.marks)).toEqual([1, 4]);
    // A Question-Answer Book: dotted answer space under each part.
    expect(added.parts[0].answerSpace).toBeGreaterThan(0);
    expect(html()).toContain('data-lq-added');
    // A second Add does nothing.
    store().add();
    expect(useWorksheetStore.getState().worksheet.questions).toHaveLength(before + 1);
    store().undo();
    expect(useWorksheetStore.getState().worksheet.questions).toHaveLength(before);
  });

  it('a read-only paper is told so; nothing is inserted', async () => {
    setup([PICK, DRAFT()]);
    store().open();
    store().setText('Gains from trade');
    await store().run();
    useWorksheetStore.setState({ readOnly: true });
    const before = useWorksheetStore.getState().worksheet.questions.length;
    const notify = vi.spyOn(useAppDialogs.getState(), 'notify');
    store().add();
    expect(useWorksheetStore.getState().worksheet.questions).toHaveLength(before);
    expect(notify).toHaveBeenCalledWith(EN.readOnly.en);
    notify.mockRestore();
  });
});

describe('✦ Draft an LQ: notes grounding (k-0806)', () => {
  const used = (text: string) => () => ({ text, finish: 'stop' as const, dialect: 'openai-jsonSchema' as const, model: 'fake', ms: 1, grounding: { status: 'used' as const, passages: 4 } });

  it("Mentor's closest key points lead the pick's list; the write is grounded on the picks; the review says so", async () => {
    const { client } = setup([PICK, used(DRAFT()) as never]);
    const sent: string[][] = [];
    Object.assign(client, {
      ground: async (r: { items: Array<{ key: string; text: string }> }) => {
        sent.push(r.items.map((i) => i.text));
        return [{ key: 'request', keyPoints: [{ code: 'J.trade', score: 0.8, notRequired: [] }, { code: 'nonsense', score: 0.5, notRequired: [] }], mcqTopics: [] }];
      },
    });
    store().open();
    store().setText('Comparative advantage between two countries');
    await store().run();
    expect(sent).toEqual([['Comparative advantage between two countries']]);
    const pick = JSON.parse(client.requests[0].turns[0].content);
    expect(pick.likelyKeyPoints.map((k: { code: string }) => k.code)).toEqual(['J.trade']);
    expect(client.requests[0].system).toContain('likelyKeyPoints');
    expect(client.requests[1].grounding).toEqual({ query: expect.stringContaining('Comparative advantage between two countries'), keyPoints: ['J.trade'] });
    const state = store().state;
    expect(state.phase === 'review' && state.review.grounded).toBe(4);
    expect(html()).toContain(EN.groundedInNotes.en(4));
  });

  it('"Use my notes" off (k-0812): no /ai/ground call, no hints in the pick, no grounding on the write, no line', async () => {
    appSettings.write(NOTES_SETTINGS, { useMyNotes: false });
    try {
      const { client } = setup([PICK, used(DRAFT()) as never]);
      let grounds = 0;
      Object.assign(client, {
        ground: async () => {
          grounds += 1;
          return [{ key: 'request', keyPoints: [{ code: 'J.trade', score: 0.8, notRequired: [] }], mcqTopics: [] }];
        },
      });
      store().open();
      store().setText('Comparative advantage between two countries');
      await store().run();
      expect(grounds).toBe(0);
      expect(JSON.parse(client.requests[0].turns[0].content)).not.toHaveProperty('likelyKeyPoints');
      expect(client.requests[0].system).not.toContain('likelyKeyPoints');
      expect(client.requests[1]).not.toHaveProperty('grounding');
      expect(store().state.phase).toBe('review');
      expect(html()).not.toContain('data-grounded');
    } finally {
      appSettings.reset(NOTES_SETTINGS);
    }
  });

  it('no ground() (the account may not): the pick request is exactly as before and no line shows', async () => {
    const { client } = setup([PICK, DRAFT()]);
    store().open();
    store().setText('Comparative advantage between two countries');
    await store().run();
    expect(JSON.parse(client.requests[0].turns[0].content)).not.toHaveProperty('likelyKeyPoints');
    expect(client.requests[0].system).not.toContain('likelyKeyPoints');
    expect(html()).not.toContain('data-grounded');
  });
});
