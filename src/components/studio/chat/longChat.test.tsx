import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { aiErrorInfo } from '@/ai/errors';
import { PRESETS } from '@/ai/providers';
import type { CompletionRequest } from '@/ai/types';
import { LQ_DRAFT_TASK_MARKER, MARK_CHOICES, PART_CHOICES, TOPIC_PICK_TASK_MARKER } from '@/lqDraft';
import { UiLanguageOverride } from '@/i18n/language';
import { nearCopyDetail } from '@/lqDraft/nearNote';
import { LQ_SAME_QUESTION_RULES } from '@/lqDraft/sameQuestion';
import type { OwnPapers } from '@/lqDraft/examples';
import type { BankRow } from '@/library/types';
import { aiLongAnswerSpace, answerSpaceFor } from '@/generate/recipe';
import { paperKind } from '@/model/documentShape';
import { createWorksheetFrom, type DocumentType } from '@/model/newWorksheet';
import { EXAMPLE } from '@/questionStudio/fixtures';
import type { StructuredQuestion } from '@/model/types';
import { parseManifest, parseTopic, type Manifest } from '@/pastpapers/pack';
import { NOTES_SETTINGS } from '@/settings/grounding';
import { appSettings } from '@/settings/store';
import { useWorksheetStore } from '@/store/worksheetStore';
import { DIMINISHING_RETURNS, diminishingReply, marginalOf } from '@/test/diminishingReturnsLq';
import { buildLqPack } from '@/test/pastpaperLqFixture';
import { scriptedClient } from '@/translate/testKit';
import { SIMILAR_MESSAGES } from '../similar.messages';
import { ghostsOf } from '../panel/ghosts';
import { LongDraftCard } from '../panel/LongDraftCard';
import { acceptDrafts, activePaperChat, reopenUndone, setChatKind, usePaperChat } from '../panel/paperChat';
import { readChat } from './chatStorage';
import type { AiTurn, Chat } from './chatTypes';
import { ChatTurns } from './ChatTurns';
import { Composer } from './Composer';
import { LONG_CHAT_MESSAGES } from './long.messages';
import { STUDIO_CHAT_MESSAGES } from './chat.messages';
import { setLongEnv } from './longEngine';
import { LQ_CHANGE_RULES } from '@/lqDraft';
import { runnable, runPlan } from '../plan/run';
import type { Plan } from '../plan/types';

/**
 * Long questions in the ✦ Write chat (k-0827: k-0797's Draft an LQ moved out of its dialog), on
 * a faked provider and the made-up pack, through the paper chat itself: ⚙ on LQ, the three steps
 * as reply lines, the AI's key point and its Change, the real LQ it was written like, the card
 * and the dashed draft on the page with their notes, Accept (one commit, selected, ⌘Z brings the
 * draft back), Try again (the last try sent, a new version of the card), a read-only paper, the
 * teacher's own LQ references, notes grounding, and chats saved with their LQ.
 */

const EN = LONG_CHAT_MESSAGES;
const STUDIO = STUDIO_CHAT_MESSAGES;
const pack = buildLqPack();
const manifest = parseManifest(JSON.parse(pack['manifest.json'])) as Manifest;

// k-0840: the AI picks one of our LQ topics (its key), not an EDB key point.
const PICK = JSON.stringify({ picks: [{ topic: 'in-trade', reason: 'It asks about trade.', reasonZh: '題目關於貿易。' }] });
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

function setup(replies: Array<string | ((req: CompletionRequest) => string)>, own: OwnPapers = { rows: async () => [], load: async () => null }, documentType: DocumentType = 'lqMock') {
  const client = scriptedClient(replies);
  const loaded: string[] = [];
  setLongEnv({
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
    own,
    corpus: async () => null,
  });
  const ws = createWorksheetFrom({ documentType });
  useWorksheetStore.getState().replaceWorksheet(ws);
  useWorksheetStore.setState({ readOnly: false, mode: { ...useWorksheetStore.getState().mode, language: 'en' } });
  usePaperChat.getState().deletePaperChats(ws.id);
  usePaperChat.getState().openPaper(ws.id);
  setChatKind('lq');
  return { client, loaded, ws };
}

const store = () => usePaperChat.getState();
const chat = (): Chat => activePaperChat();
const lastAi = () => [...chat().turns].reverse().find((t): t is AiTurn => t.role === 'ai') as AiTurn;
const longDraft = (i = 0) => chat().longDrafts![i];
const card = (i = 0) =>
  renderToStaticMarkup(<LongDraftCard draft={longDraft(i)} number="2" worksheet={useWorksheetStore.getState().worksheet} language="en" busy={false} readOnly={useWorksheetStore.getState().readOnly} onJump={() => {}} />);
const turns = () =>
  renderToStaticMarkup(
    <ChatTurns
      chat={chat()}
      language="en"
      onJump={() => {}}
      onRetry={() => {}}
      onDismiss={() => {}}
      onChangePick={() => {}}
      onAnswer={() => {}}
      longCard={(id) => <span data-card-for={id} />}
    />,
  );
const composer = (over: Partial<Parameters<typeof Composer>[0]> = {}) =>
  renderToStaticMarkup(
    <Composer
      chat={chat()}
      running={false}
      text=""
      onText={() => {}}
      onClearDraft={() => {}}
      onSend={() => {}}
      onStop={() => {}}
      onAddReference={() => {}}
      onRemoveReference={() => {}}
      onSettings={() => {}}
      suggestions={[]}
      kinds
      {...over}
    />,
  );

beforeEach(() => {
  useWorksheetStore.setState({ readOnly: false });
});
afterEach(() => {
  setLongEnv(null);
  useWorksheetStore.setState({ readOnly: false });
});

describe('LQ in the ✦ Write chat: the composer (k-0827)', () => {
  it('⚙ on LQ: the summary says LQ and the total, no "＋ New" target chip (k-0876 step 3), the box asks what it should test, Send waits for words or a reference', () => {
    setup([]);
    const html = composer();
    expect(html).toContain(EN.summary.en(EN.summaryAny.en, 'English'));
    expect(html).not.toContain('data-chat-target');
    expect(html).toContain(EN.placeholder.en);
    expect(html).toMatch(/data-chat-send[^>]*disabled|disabled[^>]*data-chat-send/);
    store().setSettings({ marks: 10 });
    expect(composer()).toContain(EN.summary.en(EN.summaryMarks.en(10), 'English'));
    // No topic picker on the bar (u-lm1c): the AI picks it; ⚙'s optional Topic (k-0840) is inside the closed panel.
    expect(html).not.toMatch(/<select/);
  });

  it('the full-screen studio (no kinds) stays MC whatever the chat says', () => {
    setup([]);
    expect(composer({ kinds: false })).not.toContain(EN.summary.en(EN.summaryAny.en, 'English'));
  });
  it('⚙ New questions (k-0876 step 4): Auto says so before the MC settings and writes the LQ rows too; MC pins MC', () => {
    setup([]);
    store().setSettings({ kind: undefined });
    const auto = composer();
    expect(auto).toContain(EN.summaryAuto.en('1 question · Same level · English'));
    expect(auto).toContain(STUDIO.placeholder.en);
    store().setSettings({ kind: 'mc' });
    const mc = composer();
    expect(mc).toContain('1 question · Same level · English');
    expect(mc).not.toContain(EN.summaryAuto.en(''));
    // The full-screen studio (no kinds): MC, no Auto.
    store().setSettings({ kind: undefined });
    expect(composer({ kinds: false })).not.toContain(EN.summaryAuto.en(''));
  });

  it('a New plan run as LQ writes them one after another, each its own reply; ⚙\'s pin is left as it was', async () => {
    setup([PICK, DRAFT(), PICK, DRAFT()]);
    store().setSettings({ kind: undefined });
    await store().runPlanned({ kind: 'new', qtype: 'lq', count: 2 }, 'Gains from trade', { quiet: true });
    expect(chat().longDrafts).toHaveLength(2);
    // The words were above the plan card already: none of the runs repeats them.
    expect(chat().turns.filter((t) => t.role === 'user')).toHaveLength(0);
    expect(chat().settings.kind).toBeUndefined();
  });
});

describe('LQ in the ✦ Write chat: the run', () => {
  it('pick, find, write: our LQ topic and its key point, the real LQ, an LQ card with no notes; nothing in the paper yet', async () => {
    const { client, loaded, ws } = setup([PICK, DRAFT()]);
    store().setSettings({ marks: 5 });
    const before = useWorksheetStore.getState().worksheet.questions.length;
    await store().send('A question on comparative advantage and gains from trade');
    expect(lastAi().steps.map((s) => `${s.kind}:${s.state}`)).toEqual(['pick:done', 'refs:done', 'write:done']);
    expect(lastAi().steps.find((s) => s.kind === 'pick')).toMatchObject({ picks: [{ code: '@lq:in-trade' }], by: 'ai' });
    // 5 marks asked: the 6-mark question is the closer model, before the 8-mark one.
    expect(longDraft().examples).toHaveLength(2);
    expect(loaded).toEqual(['lq:in-trade-calculation']);
    expect(client.requests).toHaveLength(2);
    expect(client.requests[0].feature).toBe('studio.pick');
    expect(client.requests[1].system.startsWith(LQ_DRAFT_TASK_MARKER)).toBe(true);
    const payload = JSON.parse(client.requests[1].turns[0].content);
    expect(payload.examples.map((e: { source: string }) => e.source)).toEqual(['CE2090/P1/Q9', 'DSE2091/P2/Q7']);
    expect(payload.totalMarks).toBe(5);
    expect(longDraft()).toMatchObject({ no: 1, topic: '@lq:in-trade', keyPoints: ['J.trade'], marks: 5, state: 'open', notes: [] });
    expect(lastAi().longIds).toEqual([longDraft().id]);
    expect(lastAi().notes).toEqual([{ kind: 'longReady', draftNo: 1, notes: 0 }]);
    expect(useWorksheetStore.getState().worksheet.questions).toHaveLength(before);
    expect(useWorksheetStore.getState().worksheet.id).toBe(ws.id);
    const html = card();
    expect(html).toContain('data-long-draft="1"');
    expect(html).toContain('data-long-examples="2"');
    expect(html).toContain('data-long-sheet');
    expect(html).not.toContain('data-long-notes');
    expect(html).toContain(EN.wouldBe.en('2'));
    expect(html).toContain('data-long-accept');
    // The reply's lines and the card under it.
    const log = turns();
    expect(log).toContain(EN.stepWriteDone.en);
    expect(log).toContain(`data-card-for="${longDraft().id}"`);
  });

  it('a draft whose scheme disagrees with its marks is shown with the note, never hidden', async () => {
    const bad = JSON.parse(DRAFT());
    bad.parts[1].scheme.groups[0].points[2].marks = 1;
    setup([PICK, JSON.stringify(bad)]);
    await store().send('Gains from trade');
    expect(longDraft().notes.map((n) => n.code)).toContain('scheme');
    expect(card()).toContain('data-long-note="scheme"');
    expect(lastAi().notes[0]).toMatchObject({ kind: 'longReady', notes: longDraft().notes.length });
  });

  it('a reply that cannot be built says so, with Try again; no card', async () => {
    setup([PICK, JSON.stringify({ stem: { en: 'x', zh: '' }, parts: [] })]);
    await store().send('Gains from trade');
    expect(chat().longDrafts).toBeUndefined();
    expect(lastAi().notes).toEqual([{ kind: 'longFailed', fails: ['It has no parts'] }]);
    expect(lastAi().error?.kind).toBe('badOutput');
    const log = turns();
    expect(log).toContain(EN.failedHead.en.replace("'", '&#x27;'));
    expect(log).toContain('data-chat-error');
  });

  it('a provider error lands on the reply with its own notice', async () => {
    setup([]);
    setLongEnv({
      resolve: async () => ({ ok: false, error: aiErrorInfo('notConfigured', 'gemini') }),
      bank: { open: async () => undefined, lq: () => undefined, items: async () => undefined },
      own: { rows: async () => [], load: async () => null },
      corpus: async () => null,
    });
    await store().send('Gains from trade');
    expect(lastAi().error?.kind).toBe('notConfigured');
    expect(chat().longDrafts).toBeUndefined();
  });

  it('no real LQ on the topic: written from the syllabus alone, and said', async () => {
    setup([JSON.stringify({ picks: [{ topic: 'money', reason: '', reasonZh: '' }] }), DRAFT()]);
    await store().send('Money supply');
    expect(longDraft().examples).toEqual([]);
    expect(card()).toContain('data-long-examples="0"');
    expect(card()).toContain(EN.examplesNone.en);
  });

  it('MC drafts and LQ drafts are numbered in one row, never the same number', async () => {
    setup([PICK, DRAFT(), PICK, DRAFT('Two countries trade wheat and steel.')]);
    await store().send('Gains from trade');
    await store().send('Another one on trade, with a table');
    expect(chat().longDrafts!.map((d) => d.no)).toEqual([1, 2]);
  });
});

describe('LQ in the ✦ Write chat: Change, Try again', () => {
  it('Change sets the topic (and its key point) and writes nothing; Rewrite finds real LQ on it, sends the last try, and the card gets v2', async () => {
    const { client, loaded } = setup([PICK, DRAFT(), DRAFT('Two countries trade wheat and steel.')]);
    await store().send('Gains from trade');
    store().changePick('@lq:opportunity-cost');
    expect(client.requests).toHaveLength(2);
    expect(longDraft()).toMatchObject({ topic: '@lq:opportunity-cost', keyPoints: ['A.scarcity'], pickChanged: true });
    expect(card()).toContain('data-long-pick-changed');
    const ask = lastAi();
    expect(ask.ask).toMatchObject({ kind: 'rewrite', code: '@lq:opportunity-cost', long: longDraft().id });
    await store().answerRewrite(ask.id, 'rewrite');
    expect(client.requests).toHaveLength(3);
    const payload = JSON.parse(client.requests[2].turns[0].content);
    expect(payload.keyPoints[0].code).toBe('A.scarcity');
    expect(payload.topic).toEqual({ en: 'Opportunity cost', zh: '機會成本' });
    expect(payload.previous.stem.en).toContain('Country A');
    expect(loaded).toContain('lq:opportunity-cost');
    expect(longDraft().examples.some((label) => label.includes('2090'))).toBe(true);
    expect(longDraft().pickChanged).toBeUndefined();
    expect(longDraft().older).toHaveLength(1);
    expect(longDraft().draft.stem.en).toContain('wheat');
    expect(lastAi().notes).toEqual([{ kind: 'changed', draftNo: 1, version: 2 }]);
    expect(card()).toContain('data-long-version="2"');
    // One card in the chat, under the newest reply about it.
    expect(chat().longDrafts).toHaveLength(1);
  });

  it('Try again on the same key point keeps the examples and sends the last try', async () => {
    const { client, loaded } = setup([PICK, DRAFT(), DRAFT('Two countries trade wheat and steel.')]);
    await store().send('Gains from trade');
    const before = loaded.length;
    await store().tryAgainLong(longDraft().id);
    expect(client.requests).toHaveLength(3);
    expect(loaded.length).toBe(before);
    const payload = JSON.parse(client.requests[2].turns[0].content);
    expect(payload.previous).toBeDefined();
    expect(payload.examples.map((e: { source: string }) => e.source)).toEqual(JSON.parse(client.requests[1].turns[0].content).examples.map((e: { source: string }) => e.source));
    // The same words asked again (the chat's first request), not the reference or nothing.
    expect(payload.request).toBe('Gains from trade');
  });
});

describe('LQ in the ✦ Write chat: the chat changes an LQ draft (k-0906)', () => {
  /** `runPlan` starts the run and returns: wait for its replies. */
  const settled = async () => {
    for (let i = 0; i < 50; i += 1) await new Promise((r) => setTimeout(r, 0));
  };
  const HARDER = DRAFT('Country A and Country B produce rice and cloth. Each has 100 workers.');

  it('a change plan on an LQ draft runs on Go: one request (no pick, no search) with the draft as "change", the size kept, a new version of the same card', async () => {
    const { client, loaded } = setup([PICK, DRAFT(), HARDER]);
    await store().send('Gains from trade');
    const before = loaded.length;
    const first = longDraft();
    const plan: Plan = { kind: 'change', target: { kind: 'longDraft', draftId: first.id, number: '1' }, how: 'harder', parts: [] };
    expect(runnable(plan)).toBe(true);
    runPlan(plan, 'Make Q1 (draft) harder', { quiet: true });
    await settled();
    expect(client.requests).toHaveLength(3);
    expect(loaded.length).toBe(before);
    expect(client.requests[2].feature).toBe('studio.write');
    expect(client.requests[2].system).toContain(LQ_CHANGE_RULES);
    const payload = JSON.parse(client.requests[2].turns[0].content);
    expect(payload.request).toBe('Make Q1 (draft) harder');
    expect(payload.change).toMatchObject({ question: first.draft, how: 'harder' });
    expect(payload.previous).toBeUndefined();
    expect(payload.examples).toEqual([]);
    // DRAFT(): (a) 1 mark + (b) 4 marks, two parts: kept.
    expect(payload.totalMarks).toBe(5);
    expect(payload.numberOfParts).toBe(2);
    expect(payload.topic?.en).toBeTruthy();
    // The same card, v2, its topic kept; the reply says it changed, with only the write line.
    expect(chat().longDrafts).toHaveLength(1);
    expect(longDraft()).toMatchObject({ id: first.id, no: 1, topic: first.topic, keyPoints: first.keyPoints, state: 'open' });
    expect(longDraft().older).toEqual([first.draft]);
    expect(longDraft().draft.stem.en).toContain('100 workers');
    expect(lastAi().steps.map((s) => `${s.kind}:${s.state}`)).toEqual(['write:done']);
    expect(lastAi().notes).toEqual([{ kind: 'changed', draftNo: 1, version: 2 }]);
    expect(lastAi().longIds).toEqual([first.id]);
    expect(card()).toContain('data-long-version="2"');
    // The words were above the plan card: no second copy of them.
    expect(chat().turns.filter((t) => t.role === 'user')).toHaveLength(1);
  });

  it('words that state a size win ("make it 8 marks"); what the words touch goes as "touch"', async () => {
    const { client } = setup([PICK, DRAFT(), HARDER]);
    await store().send('Gains from trade');
    await store().runPlanned({ kind: 'change', draftIds: [longDraft().id], how: 'change', parts: ['numbers'] }, 'make it 8 marks with new numbers', { quiet: true });
    const payload = JSON.parse(client.requests[2].turns[0].content);
    expect(payload.totalMarks).toBe(8);
    expect(payload.change).toEqual({ question: JSON.parse(DRAFT()), touch: ['numbers'] });
    // 8 marks asked, 5 written: the card says so, never hides it.
    expect(longDraft().notes.map((n) => n.code)).toContain('total');
  });

  it('several LQ drafts ("make them all easier"): one after another, a version each; an MC and an LQ draft together still wait', async () => {
    const { client } = setup([PICK, DRAFT(), PICK, DRAFT('Two countries trade wheat and steel.'), HARDER, HARDER]);
    await store().send('Gains from trade');
    await store().send('Another one on trade');
    const [a, b] = chat().longDrafts!;
    const plan: Plan = { kind: 'rewrite', targets: [{ kind: 'longDraft', draftId: a.id, number: '1' }, { kind: 'longDraft', draftId: b.id, number: '2' }], how: 'easier', parts: [] };
    expect(runnable(plan)).toBe(true);
    runPlan(plan, 'make them both easier', { quiet: true });
    await settled();
    expect(client.requests).toHaveLength(6);
    expect(chat().longDrafts!.map((d) => d.older.length)).toEqual([1, 1]);
    expect(JSON.parse(client.requests[5].turns[0].content).change.how).toBe('easier');
    expect(runnable({ kind: 'rewrite', targets: [{ kind: 'longDraft', draftId: a.id, number: '1' }, { kind: 'draft', draftId: 'mc', number: '3' }], how: 'easier', parts: [] })).toBe(false);
  });

  it('a change that fails keeps the draft as it was, with Try again; a draft added to the paper is not changed here', async () => {
    const { client } = setup([PICK, DRAFT(), JSON.stringify({ stem: { en: 'x', zh: '' }, parts: [] })]);
    await store().send('Gains from trade');
    const first = longDraft();
    await store().runPlanned({ kind: 'change', draftIds: [first.id], how: 'harder', parts: [] }, 'harder', { quiet: true });
    expect(longDraft().draft).toEqual(first.draft);
    expect(longDraft().older).toEqual([]);
    expect(lastAi().error?.kind).toBe('badOutput');
    expect(lastAi().notes).toEqual([{ kind: 'longFailed', fails: ['It has no parts'] }]);
    usePaperChat.setState((s) => ({ chats: s.chats.map((c) => (c.id === chat().id ? { ...c, longDrafts: c.longDrafts!.map((d) => ({ ...d, state: 'added' as const })) } : c)) }));
    const sent = client.requests.length;
    await store().runPlanned({ kind: 'change', draftIds: [first.id], how: 'harder', parts: [] }, 'harder', { quiet: true });
    expect(client.requests.length).toBe(sent);
  });
});

describe('LQ in the ✦ Write chat: Accept', () => {
  it('one commit: a structured question, AI-made, tagged with the key point, selected; the card says added; ⌘Z brings the draft back', async () => {
    const { ws } = setup([PICK, DRAFT()]);
    await store().send('Gains from trade');
    const before = useWorksheetStore.getState().worksheet.questions.length;
    const depth = useWorksheetStore.getState().past.length;
    const result = acceptDrafts([longDraft().id]);
    if (!result.ok) throw new Error('not added');
    const after = useWorksheetStore.getState();
    expect(after.worksheet.id).toBe(ws.id);
    expect(after.worksheet.questions).toHaveLength(before + 1);
    expect(after.past.length).toBe(depth + 1);
    const added = after.worksheet.questions.find((q) => q.id === result.ids[0]) as StructuredQuestion;
    expect(added.type).toBe('structured');
    expect(added.aiMade).toBe(true);
    // k-0840: our LQ topic over its EDB code (J.trade alone could be In-trade or Trade Barriers).
    expect(added.tags).toEqual(['J.trade', '@lq:in-trade']);
    expect(added.parts.map((p) => p.marks)).toEqual([1, 4]);
    // A Question-Answer Book: dotted answer space under each part.
    expect(added.parts[0].answerSpace).toBeGreaterThan(0);
    expect(after.selectedQuestionId).toBe(result.ids[0]);
    expect(longDraft().state).toBe('added');
    expect(card()).toContain('data-state="added"');
    expect(card()).not.toContain('data-long-accept');
    // A second Accept does nothing.
    expect(acceptDrafts([longDraft().id]).ok).toBe(false);
    expect(useWorksheetStore.getState().worksheet.questions).toHaveLength(before + 1);
    // ⌘Z: the question goes and the draft is back on offer.
    useWorksheetStore.getState().undo();
    expect(useWorksheetStore.getState().worksheet.questions).toHaveLength(before);
    expect(reopenUndone(ws.id, new Set(useWorksheetStore.getState().worksheet.questions.map((q) => q.id)))).toEqual([longDraft().id]);
    expect(longDraft().state).toBe('open');
  });

  it('a read-only paper: nothing is inserted, and the card offers no Accept', async () => {
    setup([PICK, DRAFT()]);
    await store().send('Gains from trade');
    useWorksheetStore.setState({ readOnly: true });
    const before = useWorksheetStore.getState().worksheet.questions.length;
    expect(acceptDrafts([longDraft().id])).toEqual({ ok: false, reason: 'readOnly' });
    expect(useWorksheetStore.getState().worksheet.questions).toHaveLength(before);
    expect(card()).toMatch(/data-long-accept[^>]*disabled|disabled[^>]*data-long-accept/);
  });

  it('the draft is drawn on the page as a long question where Accept puts it; Reject takes it off', async () => {
    setup([PICK, DRAFT()]);
    await store().send('Gains from trade');
    const ghosts = ghostsOf(chat(), undefined, { answerSpace: true });
    expect(ghosts).toHaveLength(1);
    expect(ghosts[0]).toMatchObject({ draftId: longDraft().id, no: 1, long: true, status: 'ok' });
    expect(ghosts[0].question.type).toBe('structured');
    expect((ghosts[0].question as StructuredQuestion).parts[0].answerSpace).toBeGreaterThan(0);
    store().setDraftState(longDraft().id, 'rejected');
    expect(ghostsOf(chat(), undefined)).toEqual([]);
  });
});

describe('LQ in the ✦ Write chat: answer lines by default (k-0969)', () => {
  const NO_ROOM = { rows: async () => [], load: async () => null };

  it('a classroom worksheet: each part gets dotted lines from its own marks, on the page and on Accept', async () => {
    const { ws } = setup([PICK, DRAFT()], NO_ROOM, 'classroom');
    expect(paperKind(ws)).toBe('classroom');
    await store().send('Gains from trade');
    const ghost = ghostsOf(chat(), undefined, { answerSpace: aiLongAnswerSpace(ws) })[0].question as StructuredQuestion;
    expect(ghost.parts.map((p) => p.answerSpace)).toEqual([answerSpaceFor(1), answerSpaceFor(4)]);
    const result = acceptDrafts([longDraft().id]);
    if (!result.ok) throw new Error('not added');
    const added = useWorksheetStore.getState().worksheet.questions.find((q) => q.id === result.ids[0]) as StructuredQuestion;
    // 1 mark → 4 lines, 4 marks → 8: the Past paper bank's rule (writingRoom.ts) and the seeded sample's.
    expect(added.parts.map((p) => p.answerSpace)).toEqual([4, 8]);
    // Still the teacher's: the store's own setter removes them as any others.
    useWorksheetStore.getState().updateQuestion(added.id, { parts: added.parts.map((p) => ({ ...p, answerSpace: undefined })) } as Partial<StructuredQuestion>);
    const cleared = useWorksheetStore.getState().worksheet.questions.find((q) => q.id === added.id) as StructuredQuestion;
    expect(cleared.parts.every((p) => p.answerSpace === undefined)).toBe(true);
  });

  it('a Paper 1 (answered on a separate sheet) still gets none', () => {
    expect(aiLongAnswerSpace(createWorksheetFrom({ documentType: 'paper1' }))).toBe(false);
    for (const documentType of ['classroom', 'lqWorksheet', 'lqMock'] as const) expect(aiLongAnswerSpace(createWorksheetFrom({ documentType }))).toBe(true);
  });
});

describe('LQ in the ✦ Write chat: the teacher\'s references', () => {
  it('an LQ reference alone: its topic, no pick request, the reference first in the examples and not found again', async () => {
    const { client } = setup([DRAFT()]);
    const q = (manifest.lq ? parseTopic(JSON.parse(pack[manifest.lq.topics[0].file]), manifest.lq.topics[0])!.items[0] : undefined)!;
    const example = { id: 'mine:paper/q9', from: 'mine' as const, label: 'My mock · Q9', question: q.question as StructuredQuestion, marks: 8 };
    expect(store().addLongReference(example, 'J.trade')).toBe(true);
    expect(store().addLongReference(example, 'J.trade')).toBe(false);
    await store().send('');
    expect(client.requests).toHaveLength(1);
    expect(lastAi().steps.map((s) => s.kind)).toEqual(['read', 'pick', 'refs', 'write']);
    expect(lastAi().steps.find((s) => s.kind === 'pick')).toMatchObject({ by: 'computer', picks: [{ code: '@lq:in-trade' }] });
    const payload = JSON.parse(client.requests[0].turns[0].content);
    // The teacher's own question goes first, unnamed ("teacher's own", k-0797), once.
    expect(payload.examples[0]).toMatchObject({ from: 'teacher', source: "teacher's own", marks: 8 });
    expect(payload.examples.filter((e: { from: string }) => e.from === 'teacher')).toHaveLength(1);
    expect(payload.examples.length).toBeGreaterThan(1);
    expect(chat().turns[0]).toMatchObject({ role: 'user', text: '', refs: ['My mock · Q9'] });
    expect(turns()).toContain(EN.likeThis.en);
  });

  // u-hojd (the user): references of either kind, whatever is being written; replaces "one kind per
  // request: switching to MC sets the LQ references aside" (step 2's rule, removed on the user's word).
  const bankLq = () => (manifest.lq ? parseTopic(JSON.parse(pack[manifest.lq.topics[0].file]), manifest.lq.topics[0])!.items[0] : undefined)!;
  const mineLq = () => ({ id: 'mine:paper/q9', from: 'mine' as const, label: 'My mock · Q9', question: bankLq().question as StructuredQuestion, marks: 8 });

  it('mixed references: switching ⚙ between MC and LQ keeps both kinds; three in all, of either kind', () => {
    setup([]);
    expect(store().addLongReference(mineLq())).toBe(true);
    expect(store().addReference(EXAMPLE)).toBe(true);
    setChatKind('mc');
    expect(chat().settings.kind).toBe('mc');
    expect(chat().longRefs?.map((r) => r.example.id)).toEqual(['mine:paper/q9']);
    expect(chat().refs.map((r) => r.source.id)).toEqual([EXAMPLE.id]);
    setChatKind('lq');
    expect(chat().longRefs).toHaveLength(1);
    expect(chat().refs).toHaveLength(1);
    expect(store().addReference({ ...EXAMPLE, id: 'mc-2', label: 'MC 2' })).toBe(true);
    // Three in all: a fourth of either kind is refused.
    expect(store().addReference({ ...EXAMPLE, id: 'mc-3', label: 'MC 3' })).toBe(false);
    expect(store().addLongReference({ ...mineLq(), id: 'mine:paper/q10' })).toBe(false);
    // The composer shows both kinds.
    const html = composer();
    expect(html).toContain('My mock · Q9');
    expect(html).toContain(EXAMPLE.label);
  });

  it('an LQ with an MC reference: the MC goes in its own shape (stem, options, key) as "mcReferences", the LQ ones as examples; the rules say what it is for', async () => {
    const { client } = setup([PICK, DRAFT()]);
    store().addLongReference(mineLq());
    store().addReference(EXAMPLE);
    await store().send('Gains from trade');
    const write = client.requests.find((r) => r.system.includes(LQ_DRAFT_TASK_MARKER))!;
    const payload = JSON.parse(write.turns[0].content);
    expect(payload.mcReferences).toHaveLength(1);
    expect(payload.mcReferences[0].en).toContain('A. ');
    expect(payload.mcReferences[0].en).toMatch(/Key: [A-D]/);
    expect(JSON.stringify(payload.mcReferences)).not.toContain(EXAMPLE.label);
    expect(payload.examples[0]).toMatchObject({ from: 'teacher', marks: 8 });
    expect(write.system).toContain('`mcReferences`, when given, are multiple-choice questions the teacher picked as references');
    // The teacher's turn and the reply list both.
    expect(chat().turns[0]).toMatchObject({ role: 'user', refs: ['My mock · Q9', EXAMPLE.label] });
    expect(lastAi().steps.find((s) => s.kind === 'read')).toMatchObject({ labels: ['My mock · Q9', EXAMPLE.label] });
    // The MC reference is the teacher's, not a real LQ (k-0827 live run): named apart on the card.
    expect(longDraft().examples).not.toContain(EXAMPLE.label);
    expect(longDraft().own).toContain(EXAMPLE.label);
  });

  // Live run k-0827: "Written like 5 real LQ: Live run · Q3, Live run · Q4, HKDSE 2012 …" counted the
  // teacher's own questions (and an MC reference) as real LQ. Real = the Past paper bank's; the rest is "your own".
  it("the card and the reply count only the Past paper bank's LQ as real; the teacher's own questions and MC references are named apart", async () => {
    const ownQ = { ...(bankLq().question as StructuredQuestion), id: 'own-q', tags: ['J.trade'] };
    const ownDoc = { ...createWorksheetFrom({ documentType: 'lqMock' }), id: 'own-doc', name: 'Term test' };
    ownDoc.questions = [ownQ];
    const row = { docId: ownDoc.id, docTitle: 'Term test', docUpdatedAt: '2026-11-01T00:00:00Z', usedOn: '2026-11-01', docKind: 'paper', questionId: ownQ.id, rootId: ownQ.id, typeId: 'structured', marks: 8, tags: ['J.trade'], excerpt: { en: '', zh: '' }, searchText: '', hasDiagram: false, languages: ['en'], contentKey: ownQ.id } as unknown as BankRow;
    setup([PICK, DRAFT()], { rows: async () => [row], load: async (id) => (id === ownDoc.id ? ownDoc : null) });
    store().addLongReference(mineLq());
    store().addReference(EXAMPLE);
    await store().send('Gains from trade');
    const real = longDraft().examples;
    expect(real.length).toBeGreaterThan(0);
    expect(real.every((label) => /DSE|CE/.test(label))).toBe(true);
    expect(longDraft().own).toEqual(['My mock · Q9', 'Term test · Q1', EXAMPLE.label]);
    const html = card();
    expect(html).toContain(`data-long-examples="${real.length}"`);
    expect(html).toContain(EN.examplesHead.en(real.length, real.join(', ')));
    expect(html).toContain(EN.examplesOwn.en(['My mock · Q9', 'Term test · Q1', EXAMPLE.label].join(', ')));
    expect(html).not.toMatch(/real LQ: [^<]*(My mock|Term test)/);
    // The reply's find line: the bank's as real LQ, the teacher's own found apart.
    const find = lastAi().steps.find((s) => s.kind === 'refs')!;
    expect(find).toMatchObject({ labels: real, own: ['Term test · Q1'] });
    expect(turns()).toContain(`${EN.stepFindDone.en(real.length, real.join(', '))} · ${EN.stepFindOwn.en('Term test · Q1')}`);
  });

  it("no real LQ on the topic but the teacher's own reference: the card names it as theirs, never as real LQ or as nothing found", async () => {
    setup([JSON.stringify({ picks: [{ topic: 'money', reason: '', reasonZh: '' }] }), DRAFT()]);
    store().addLongReference(mineLq());
    await store().send('Money supply');
    expect(longDraft().examples).toEqual([]);
    expect(longDraft().own).toEqual(['My mock · Q9']);
    const html = card();
    expect(html).toContain('data-long-examples="0"');
    expect(html).toContain(EN.examplesOnlyOwn.en('My mock · Q9'));
    expect(html).not.toContain(EN.examplesNone.en);
    expect(html).not.toContain('real LQ:');
    // Saved and read back: kept; anything but labels dropped.
    const saved = JSON.parse(JSON.stringify(chat()));
    expect(readChat(saved)!.longDrafts![0].own).toEqual(['My mock · Q9']);
    saved.longDrafts[0].own = [3, null];
    expect(readChat(saved)!.longDrafts![0]).not.toHaveProperty('own');
  });

  it('an LQ from an MC reference alone, empty box: its topic, no pick request, and Try again sends it again', async () => {
    const { client } = setup([DRAFT(), DRAFT('Another case.')]);
    store().addReference(EXAMPLE, 'J.trade');
    await store().send('');
    expect(lastAi().steps.find((s) => s.kind === 'pick')).toMatchObject({ by: 'computer', picks: [{ code: '@lq:in-trade' }] });
    expect(client.requests).toHaveLength(1);
    const first = JSON.parse(client.requests[0].turns[0].content);
    expect(first.mcReferences).toHaveLength(1);
    await store().tryAgainLong(longDraft().id);
    expect(JSON.parse(client.requests[1].turns[0].content).mcReferences).toEqual(first.mcReferences);
  });
});

describe('LQ in the ✦ Write chat: a picked question, and words that name no topic (u-e05m)', () => {
  const USER = 'New long question. Yeah, but change the number.';
  const LAW = '@lq:law-of-diminishing-marginal-returns';
  const NEW = JSON.stringify(diminishingReply([30, 33, 35, 35, 28]));
  const pickReply = (topic: string, sameQuestion?: boolean) => JSON.stringify({ picks: [{ topic, reason: 'r', reasonZh: 'z' }], ...(sameQuestion === undefined ? {} : { sameQuestion }) });
  const settled = async () => {
    for (let i = 0; i < 50; i += 1) await new Promise((r) => setTimeout(r, 0));
  };
  type Client = ReturnType<typeof setup>['client'];
  const isPick = (r: CompletionRequest) => r.system.includes(TOPIC_PICK_TASK_MARKER);
  const picksOf = (client: Client) => client.requests.filter(isPick).map((r) => JSON.parse(r.turns[0].content));
  const writesOf = (client: Client) => client.requests.filter((r) => !isPick(r)).map((r) => ({ system: r.system, payload: JSON.parse(r.turns[0].content) }));
  /** Another picked question, on opportunity cost. */
  const other = () => ({ ...DIMINISHING_RETURNS, id: 'DSE2090/P2/Q9', label: 'HKDSE 2090 Paper 2 Q9', topic: '@lq:opportunity-cost' });

  it('the user\'s case, through the plan\'s Go: the reference\'s topic with no pick request, that one question alone, its size, to be repeated with new figures', async () => {
    const { client } = setup([NEW]);
    // ⚙ left on another size: the question asked for again keeps its own.
    store().setSettings({ kind: undefined, marks: 10, parts: 3 });
    expect(store().addLongReference(DIMINISHING_RETURNS, 'B.costs')).toBe(true);
    runPlan({ kind: 'new', qtype: 'lq', count: 1 }, USER, { quiet: true });
    await settled();
    expect(client.requests).toHaveLength(1);
    expect(lastAi().steps.find((s) => s.kind === 'pick')).toMatchObject({ by: 'computer', picks: [{ code: LAW }] });
    const [{ system, payload }] = writesOf(client);
    expect(payload).toMatchObject({ request: USER, sameQuestion: true, topic: { en: 'Law of Diminishing Marginal Returns' }, totalMarks: 5, numberOfParts: 1 });
    expect(payload.examples.map((e: { source: string }) => e.source)).toEqual(['DSE2025/P2/Q1']);
    expect(system).toContain(LQ_SAME_QUESTION_RULES);
    expect(system).not.toContain('Never copy their scenario');
    expect(longDraft()).toMatchObject({ topic: LAW, keyPoints: ['B.costs'], notes: [], examples: ['HKDSE 2025 Paper 2 Q1'] });
    expect(card()).not.toContain('data-long-notes');
  });

  it('the scripted draft\'s scheme follows its new table: the marginal product falls where it says', () => {
    const average = [30, 33, 35, 35, 28];
    expect(marginalOf(average)).toEqual([30, 36, 39, 35, 0]);
    expect(diminishingReply(average).parts[0].scheme.groups[0].points[1].text.en).toContain('from 3 units to 4 units, the marginal product falls from 39 units to 35 units');
  });

  it('Try again repeats it once more, other figures than the last; also after the app was closed, from the draft itself', async () => {
    const { client } = setup([NEW, NEW, NEW]);
    store().addLongReference(DIMINISHING_RETURNS, 'B.costs');
    await store().send(USER);
    await store().tryAgainLong(longDraft().id);
    const again = writesOf(client)[1].payload;
    expect(again).toMatchObject({ sameQuestion: true, totalMarks: 5 });
    expect(again.examples.map((e: { source: string }) => e.source)).toEqual(['DSE2025/P2/Q1']);
    expect(again.previous.stem.en).toContain('| 3 | 1 | 30 |');
    // A draft this session never wrote (read back from the saved chat).
    const id = longDraft().id;
    usePaperChat.setState((s) => ({ chats: s.chats.map((c) => (c.id === s.activeId ? { ...c, longDrafts: c.longDrafts!.map((d) => ({ ...d, id: 'read-back' })) } : c)) }));
    expect(id).not.toBe('read-back');
    await store().tryAgainLong('read-back');
    const later = writesOf(client)[2].payload;
    expect(later).toMatchObject({ sameQuestion: true, totalMarks: 5, numberOfParts: 1, topic: { en: 'Law of Diminishing Marginal Returns' } });
    expect(later.examples).toHaveLength(1);
    expect(later.examples[0].en).toContain('| 3 | 1 | 30 |');
    expect(longDraft()).toMatchObject({ examples: ['HKDSE 2025 Paper 2 Q1'] });
    expect(longDraft().own).toBeUndefined();
  });

  it('a changed topic ends it: real long questions are found again and none is the teacher\'s pick', async () => {
    const { client } = setup([NEW, DRAFT()]);
    store().addLongReference(DIMINISHING_RETURNS, 'B.costs');
    await store().send(USER);
    store().changePick('@lq:opportunity-cost');
    await store().answerRewrite(lastAi().id, 'rewrite');
    const { system, payload } = writesOf(client)[1];
    expect(payload.topic).toEqual({ en: 'Opportunity cost', zh: '機會成本' });
    expect(payload).not.toHaveProperty('sameQuestion');
    expect(system).not.toContain(LQ_SAME_QUESTION_RULES);
    expect(payload.examples.length).toBeGreaterThan(0);
    expect(payload.examples.some((e: { picked?: boolean }) => e.picked)).toBe(false);
  });

  it('中文: the same, from Chinese words', async () => {
    const { client } = setup([NEW]);
    store().addLongReference(DIMINISHING_RETURNS, 'B.costs');
    await store().send('出一條新長題目，不過改數字');
    expect(picksOf(client)).toEqual([]);
    expect(writesOf(client)[0].payload).toMatchObject({ sameQuestion: true, topic: { zh: '邊際回報遞減定律' } });
    expect(longDraft().topic).toBe(LAW);
  });

  it('the words name another topic: the AI reads them with the reference, and theirs wins, never the same question', async () => {
    const { client } = setup([pickReply('elasticity', false), DRAFT()]);
    store().addLongReference(DIMINISHING_RETURNS, 'B.costs');
    await store().send('New long question on elasticity, change the numbers');
    const [pick] = picksOf(client);
    expect(pick.request).toBe('New long question on elasticity, change the numbers');
    expect(pick.references).toHaveLength(1);
    expect(pick.references[0]).toMatchObject({ topic: 'law-of-diminishing-marginal-returns' });
    expect(pick.references[0].en).toContain('State the law of diminishing marginal returns');
    expect(longDraft().topic).toBe('@lq:elasticity');
    const [{ system, payload }] = writesOf(client);
    expect(payload).not.toHaveProperty('sameQuestion');
    expect(system).toContain('Never copy their scenario');
    // Even a reply that says both: another topic is not the same question.
    const both = setup([pickReply('elasticity', true), DRAFT()]);
    store().addLongReference(DIMINISHING_RETURNS, 'B.costs');
    await store().send('New long question on elasticity, change the numbers');
    expect(writesOf(both.client)[0].payload).not.toHaveProperty('sameQuestion');
  });

  it('loose words the computer can\'t read: the AI says it is the same question', async () => {
    const { client } = setup([pickReply('law-of-diminishing-marginal-returns', true), NEW]);
    store().addLongReference(DIMINISHING_RETURNS, 'B.costs');
    await store().send('My class did this one already, so recreate it for Friday with the number changes');
    expect(picksOf(client)).toHaveLength(1);
    expect(writesOf(client)[0].payload).toMatchObject({ sameQuestion: true });
    expect(longDraft()).toMatchObject({ topic: LAW, notes: [] });
  });

  it('a plain "new question like this": the reference\'s topic, no pick request, and the rule against copying stays', async () => {
    const { client } = setup([DRAFT()]);
    store().addLongReference(DIMINISHING_RETURNS, 'B.costs');
    await store().send('New long question like this');
    expect(picksOf(client)).toEqual([]);
    const [{ system, payload }] = writesOf(client);
    expect(longDraft().topic).toBe(LAW);
    expect(payload).not.toHaveProperty('sameQuestion');
    expect(system).toContain('Never copy their scenario, names, numbers or sentences.');
  });

  it('no typed words: the reference\'s topic, no pick request', async () => {
    const { client } = setup([DRAFT()]);
    store().addLongReference(DIMINISHING_RETURNS, 'B.costs');
    await store().send('');
    expect(picksOf(client)).toEqual([]);
    expect(longDraft().topic).toBe(LAW);
    expect(writesOf(client)[0].payload).not.toHaveProperty('sameQuestion');
  });

  it('two references on different topics: the AI reads both, with or without words', async () => {
    for (const text of ['', 'One more like these']) {
      const { client } = setup([pickReply('opportunity-cost', false), DRAFT()]);
      store().addLongReference(DIMINISHING_RETURNS, 'B.costs');
      store().addLongReference(other(), 'A.scarcity');
      await store().send(text);
      const [pick] = picksOf(client);
      expect(pick.request).toBe(text);
      expect(pick.references.map((r: { topic: string }) => r.topic)).toEqual(['law-of-diminishing-marginal-returns', 'opportunity-cost']);
      expect(longDraft().topic).toBe('@lq:opportunity-cost');
    }
  });

  it('two references, two questions, "change the numbers": each is repeated in turn, on its own topic', async () => {
    const { client } = setup([NEW, NEW]);
    store().addLongReference(DIMINISHING_RETURNS, 'B.costs');
    store().addLongReference(other(), 'A.scarcity');
    await store().runPlanned({ kind: 'new', qtype: 'lq', count: 2 }, 'Two of these, change the numbers', { quiet: true });
    expect(picksOf(client)).toEqual([]);
    expect(writesOf(client).map((w) => w.payload.examples.map((e: { source: string }) => e.source))).toEqual([['DSE2025/P2/Q1'], ['DSE2090/P2/Q9']]);
    expect(chat().longDrafts!.map((d) => d.topic)).toEqual([LAW, '@lq:opportunity-cost']);
  });

  it('a picked MC: a key point only one topic holds says it; one several topics share goes to the AI with the MC\'s words', async () => {
    const sure = setup([DRAFT()]);
    store().addReference(EXAMPLE, 'C.ped');
    await store().send(USER);
    expect(picksOf(sure.client)).toEqual([]);
    expect(longDraft().topic).toBe('@lq:elasticity');
    expect(writesOf(sure.client)[0].payload).toMatchObject({ sameQuestion: true, mcReferences: [expect.anything()] });

    const shared = setup([pickReply('economies-diseconomies-of-scale', true), DRAFT()]);
    store().addReference(EXAMPLE, 'B.costs');
    await store().send(USER);
    const [pick] = picksOf(shared.client);
    expect(pick.references).toHaveLength(1);
    expect(pick.references[0]).not.toHaveProperty('topic');
    expect(pick.references[0].en).toContain('A. ');
    expect(longDraft().topic).toBe('@lq:economies-diseconomies-of-scale');
  });
});

describe('LQ in the ✦ Write chat: Go takes the box\'s chips with the message (k-0901)', () => {
  const settled = async () => {
    for (let i = 0; i < 50; i += 1) await new Promise((r) => setTimeout(r, 0));
  };
  const bankLq = () => (manifest.lq ? parseTopic(JSON.parse(pack[manifest.lq.topics[0].file]), manifest.lq.topics[0])!.items[0] : undefined)!;
  const mineLq = () => ({ id: 'mine:paper/q9', from: 'mine' as const, label: 'My mock · Q9', question: bankLq().question as StructuredQuestion, marks: 8 });
  const NEW_LQ: Plan = { kind: 'new', qtype: 'lq', count: 1 };

  it('an LQ and an MC reference in the box: Go empties the box, the run writes like both; a failed run\'s Try again sends them again', async () => {
    const NO_PARTS = JSON.stringify({ stem: { en: 'x', zh: '' }, parts: [] });
    const { client } = setup([NO_PARTS, DRAFT()]);
    expect(store().addLongReference(mineLq(), 'J.trade')).toBe(true);
    expect(store().addReference(EXAMPLE, 'J.trade')).toBe(true);
    runPlan(NEW_LQ, '', { quiet: true });
    // Gone from the box at Go, as the message is sent.
    expect(chat().refs).toEqual([]);
    expect(chat().longRefs).toBeUndefined();
    await settled();
    expect(lastAi().error?.kind).toBe('badOutput');
    expect(lastAi().steps.find((s) => s.kind === 'read')).toMatchObject({ labels: ['My mock · Q9', EXAMPLE.label] });
    const first = JSON.parse(client.requests[0].turns[0].content);
    expect(first.examples[0]).toMatchObject({ from: 'teacher', marks: 8, picked: true });
    expect(first.mcReferences).toHaveLength(1);
    await store().retry(lastAi().id);
    await settled();
    expect(client.requests).toHaveLength(2);
    const again = JSON.parse(client.requests[1].turns[0].content);
    expect(again.examples[0]).toEqual(first.examples[0]);
    expect(again.mcReferences).toEqual(first.mcReferences);
    expect(chat().longDrafts).toHaveLength(1);
    expect(chat().refs).toEqual([]);
  });

  it('"one more like Q1 (draft)" on an LQ draft: that draft is the LQ written like (picked, first), on its topic with no pick request', async () => {
    const { client } = setup([PICK, DRAFT(), DRAFT('Another case.')]);
    await store().send('Gains from trade');
    const model = longDraft();
    expect(client.requests).toHaveLength(2);
    const plan: Plan = { kind: 'new', qtype: 'lq', count: 1, like: { kind: 'longDraft', draftId: model.id, number: '1' } };
    expect(runnable(plan)).toBe(true);
    runPlan(plan, 'one more like Q1 (draft)', { quiet: true });
    await settled();
    // No pick request: the draft's topic.
    expect(client.requests).toHaveLength(3);
    expect(lastAi().steps.find((s) => s.kind === 'pick')).toMatchObject({ by: 'draft', picks: [{ code: model.topic }] });
    const payload = JSON.parse(client.requests[2].turns[0].content);
    expect(payload.change).toBeUndefined();
    expect(payload.examples[0]).toMatchObject({ from: 'teacher', marks: 5, picked: true });
    expect(JSON.stringify(payload.examples[0])).toContain('Explain which country should export cloth.');
    expect(payload.examples.filter((e: { picked?: boolean }) => e.picked)).toHaveLength(1);
    // A second, new draft; the one it was written like is unchanged.
    expect(chat().longDrafts).toHaveLength(2);
    expect(longDraft(0)).toEqual(model);
    expect(longDraft(1).draft.stem.en).toBe('Another case.');
    expect(lastAi().steps.find((s) => s.kind === 'read')).toMatchObject({ labels: ['Q1 (draft)'] });
  });

  it('New explanation and Improve wording on an LQ draft: one change request each, touching the marking scheme or the language', async () => {
    const { client } = setup([PICK, DRAFT(), DRAFT(), DRAFT()]);
    await store().send('Gains from trade');
    const target = { kind: 'longDraft' as const, draftId: longDraft().id, number: '1' };
    runPlan({ kind: 'explanation', targets: [target] }, 'new explanation for Q1 (draft)', { quiet: true });
    await settled();
    const explained = JSON.parse(client.requests[2].turns[0].content);
    expect(explained.change).toMatchObject({ touch: ['marking scheme'] });
    expect(explained.change.how).toBeUndefined();
    runPlan({ kind: 'wording', targets: [target] }, 'improve the wording of Q1 (draft)', { quiet: true });
    await settled();
    expect(JSON.parse(client.requests[3].turns[0].content).change).toMatchObject({ touch: ['language'] });
    expect(longDraft().older).toHaveLength(2);
    expect(lastAi().notes).toEqual([{ kind: 'changed', draftNo: 1, version: 3 }]);
  });
});

describe('LQ in the ✦ Write chat: notes grounding (k-0806)', () => {
  const used = (text: string) => () => ({ text, finish: 'stop' as const, dialect: 'openai-jsonSchema' as const, model: 'fake', ms: 1, grounding: { status: 'used' as const, passages: 4 } });

  it("Mentor's closest key points lead the pick's list as the topics that hold them; the write is grounded on the picks; the reply says so", async () => {
    const { client } = setup([PICK, used(DRAFT()) as never]);
    const sent: string[][] = [];
    Object.assign(client, {
      ground: async (r: { items: Array<{ key: string; text: string }> }) => {
        sent.push(r.items.map((i) => i.text));
        return [{ key: 'request', keyPoints: [{ code: 'J.trade', score: 0.8, notRequired: [] }, { code: 'nonsense', score: 0.5, notRequired: [] }], mcqTopics: [] }];
      },
    });
    await store().send('Comparative advantage between two countries');
    expect(sent).toEqual([['Comparative advantage between two countries']]);
    const pick = JSON.parse(client.requests[0].turns[0].content);
    expect(pick.likelyTopics).toEqual(['in-trade', 'trade-barriers']);
    expect(client.requests[0].system).toContain('likelyTopics');
    expect(client.requests[1].grounding).toEqual({ query: expect.stringContaining('Comparative advantage between two countries'), keyPoints: ['J.trade'] });
    expect(lastAi().grounded).toBe(4);
    expect(turns()).toContain('Grounded in your notes (4)');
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
      await store().send('Comparative advantage between two countries');
      expect(grounds).toBe(0);
      expect(JSON.parse(client.requests[0].turns[0].content)).not.toHaveProperty('likelyTopics');
      expect(client.requests[0].system).not.toContain('likelyTopics');
      expect(client.requests[1]).not.toHaveProperty('grounding');
      expect(chat().longDrafts).toHaveLength(1);
      expect(turns()).not.toContain('data-grounded');
    } finally {
      appSettings.reset(NOTES_SETTINGS);
    }
  });

  it('no ground() (the account may not): the pick request is exactly as before and no line shows', async () => {
    const { client } = setup([PICK, DRAFT()]);
    await store().send('Comparative advantage between two countries');
    expect(JSON.parse(client.requests[0].turns[0].content)).not.toHaveProperty('likelyTopics');
    expect(client.requests[0].system).not.toContain('likelyTopics');
    expect(turns()).not.toContain('data-grounded');
  });
});

describe('LQ in the ✦ Write chat: saved chats', () => {
  it('a chat saved with its LQ settings, references and drafts reads back whole; a broken LQ draft is dropped, the chat kept', async () => {
    setup([PICK, DRAFT()]);
    store().setSettings({ marks: 10 });
    await store().send('Gains from trade');
    const saved = JSON.parse(JSON.stringify(chat()));
    const back = readChat(saved)!;
    expect(back.settings).toMatchObject({ kind: 'lq', marks: 10 });
    expect(back.longDrafts).toHaveLength(1);
    expect(back.longDrafts![0]).toMatchObject({ no: 1, topic: '@lq:in-trade', keyPoints: ['J.trade'], text: 'Gains from trade', state: 'open' });
    const broken = readChat({ ...saved, longDrafts: [{ id: 'x', no: 2, draft: { stem: 'nope' } }, ...saved.longDrafts] })!;
    expect(broken.longDrafts).toHaveLength(1);
    expect(broken.turns).toHaveLength(saved.turns.length);
    // A chat from before k-0827 has none of it.
    const old = readChat({ ...saved, settings: { count: 1, level: 'same', language: 'en' }, longDrafts: undefined, longRefs: undefined })!;
    expect(old.settings.kind).toBeUndefined();
    expect(old.longDrafts).toBeUndefined();
  });
});

describe('LQ size (u-28of): Any follows the references, ⚙ total and parts, typed words win', () => {
  const bankLq = () => (manifest.lq ? parseTopic(JSON.parse(pack[manifest.lq.topics[0].file]), manifest.lq.topics[0])!.items[0] : undefined)!;
  /** A teacher's short LQ: the stem alone (no parts), `marks` in all, as the user's references were. */
  const shortLq = (marks: number, n: number) => ({
    id: `mine:paper/s${n}`,
    from: 'mine' as const,
    label: `Short Q${n}`,
    question: { ...(bankLq().question as StructuredQuestion), parts: [], marks },
    marks,
  });
  const SHORT = JSON.stringify({
    stem: { en: 'The government sets a maximum rent for flats.', zh: '' },
    parts: [{ text: { en: 'Explain one effect on the quantity of flats rented.', zh: '' }, marks: 3, scheme: scheme(point('Price below equilibrium', 1), point('Quantity supplied falls', 2)), subParts: [] }],
  });
  const writeOf = (client: { requests: CompletionRequest[] }, i = 0) => client.requests.filter((r) => r.system.includes(LQ_DRAFT_TASK_MARKER))[i];
  const payloadOf = (client: { requests: CompletionRequest[] }, i = 0) => JSON.parse(writeOf(client, i).turns[0].content);

  it('references of 2–3 marks with the stem alone and total Any → a short request: 2–3 marks, one part, the picks marked; Try again keeps it', async () => {
    const { client } = setup([PICK, SHORT, SHORT]);
    expect(chat().settings.marks).toBeUndefined();
    store().addLongReference(shortLq(2, 1));
    store().addLongReference(shortLq(3, 2));
    await store().send('Rent control');
    const payload = payloadOf(client);
    expect(payload.totalMarks).toBe('2–3');
    expect(payload.numberOfParts).toBe(1);
    expect(payload.examples.slice(0, 2)).toEqual([expect.objectContaining({ picked: true, marks: 2, parts: 1 }), expect.objectContaining({ picked: true, marks: 3, parts: 1 })]);
    expect(payload.examples.slice(2).every((e: { picked?: boolean }) => e.picked === undefined)).toBe(true);
    expect(writeOf(client).system).toContain('Those with "picked": true are the ones the teacher chose to follow: copy their shape too');
    // A 3-mark, one-part reply sits inside the asked size: no note.
    expect(longDraft().notes).toEqual([]);
    await store().tryAgainLong(longDraft().id);
    expect(payloadOf(client, 1)).toMatchObject({ totalMarks: '2–3', numberOfParts: 1 });
    expect(payloadOf(client, 1).examples.filter((e: { picked?: boolean }) => e.picked)).toHaveLength(2);
  });

  it('a one-part draft goes in as the task under the stem: no (a), its marks and scheme on the question', async () => {
    setup([PICK, SHORT]);
    store().addLongReference(shortLq(3, 1));
    await store().send('Rent control');
    expect(card()).not.toContain('(a)');
    const result = acceptDrafts([longDraft().id]);
    if (!result.ok) throw new Error('not added');
    const added = useWorksheetStore.getState().worksheet.questions.find((q) => q.id === result.ids[0]) as StructuredQuestion;
    expect(added.parts).toEqual([]);
    expect(added.marks).toBe(3);
    expect(added.scheme).toBeDefined();
    expect(JSON.stringify(added.blocks)).toContain('Explain one effect on the quantity of flats rented.');
  });

  it('no references and Any: no size at all (never 8–12 or 10 marks); the finder ranks without marks', async () => {
    const { client } = setup([PICK, DRAFT()]);
    await store().send('Gains from trade');
    expect(payloadOf(client)).toMatchObject({ totalMarks: 'any', numberOfParts: 'any' });
  });

  it('⚙ total and parts reach the engine and are checked; a draft of another size gets a note, never hidden', async () => {
    const { client } = setup([PICK, DRAFT()]);
    store().setSettings({ marks: 4, parts: 1 });
    await store().send('Gains from trade');
    expect(payloadOf(client)).toMatchObject({ totalMarks: 4, numberOfParts: 1 });
    expect(longDraft()).toMatchObject({ marks: 4, parts: 1 });
    // DRAFT() is two parts and 5 marks: both differ from what was asked.
    expect(longDraft().notes.map((n) => n.code).sort()).toEqual(['parts', 'total']);
    expect(card()).toContain('data-long-note="parts"');
  });

  it('typed words win over ⚙ and the references: "one part, 3 marks"', async () => {
    const { client } = setup([PICK, SHORT]);
    store().setSettings({ marks: 8, parts: 3 });
    store().addLongReference(shortLq(2, 1));
    await store().send('Rent control, one part, 3 marks');
    expect(payloadOf(client)).toMatchObject({ totalMarks: 3, numberOfParts: 1 });
  });

  it('⚙ offers short totals (2, 3, 4) and Parts Any / 1–4; the summary names them; a saved chat keeps parts', () => {
    setup([]);
    // The ⚙ panel opens on a tap (scripts/one-chat-verify.mjs taps it); its choices come from these lists.
    expect([...MARK_CHOICES]).toEqual([2, 3, 4, 6, 8, 10, 12]);
    expect([...PART_CHOICES]).toEqual([1, 2, 3, 4]);
    store().setSettings({ marks: 3, parts: 1 });
    expect(composer()).toContain('LQ · 3 marks · 1 part');
    const back = readChat(JSON.parse(JSON.stringify(chat())))!;
    expect(back.settings).toMatchObject({ kind: 'lq', marks: 3, parts: 1 });
  });
});

describe('Our LQ topics in Draft an LQ (k-0840)', () => {
  const cardIn = (language: 'en' | 'zh' | 'bilingual') =>
    renderToStaticMarkup(<LongDraftCard draft={longDraft()} number="2" worksheet={useWorksheetStore.getState().worksheet} language={language} busy={false} readOnly={false} onJump={() => {}} />);

  it('the AI picks from our list: the card shows the topic in the paper\'s language; the draft keeps its EDB key point', async () => {
    setup([PICK, DRAFT()]);
    await store().send('Gains from trade');
    expect(longDraft()).toMatchObject({ topic: '@lq:in-trade', keyPoints: ['J.trade'] });
    expect(cardIn('en')).toContain('data-long-topic="@lq:in-trade"');
    expect(cardIn('en')).toContain(EN.cardTopic.en('In-trade'));
    expect(cardIn('zh')).toContain('國際貿易');
    expect(cardIn('bilingual')).toContain('In-trade 國際貿易');
    // The reply's pick line names the topic, not the key point.
    expect(turns()).toContain('data-pick="@lq:in-trade"');
    expect(turns()).toContain('J · In-trade');
  });

  it('⚙ Topic set by the teacher: no pick request, "by you", examples and the write on it; the summary names it', async () => {
    const { client, loaded } = setup([DRAFT()]);
    store().setSettings({ topic: '@lq:opportunity-cost' });
    expect(composer()).toContain(EN.summary.en(['Opportunity cost', EN.summaryAny.en].join(' · '), 'English'));
    await store().send('A question about choices');
    expect(client.requests).toHaveLength(1);
    expect(lastAi().steps.find((s) => s.kind === 'pick')).toMatchObject({ by: 'you', picks: [{ code: '@lq:opportunity-cost' }] });
    expect(loaded[0]).toBe('lq:opportunity-cost');
    const payload = JSON.parse(client.requests[0].turns[0].content);
    expect(payload.topic).toEqual({ en: 'Opportunity cost', zh: '機會成本' });
    expect(payload.keyPoints.map((k: { code: string }) => k.code)).toEqual(['A.scarcity']);
    expect(longDraft()).toMatchObject({ topic: '@lq:opportunity-cost', keyPoints: ['A.scarcity'] });
    const result = acceptDrafts([longDraft().id]);
    if (!result.ok) throw new Error('not added');
    const added = useWorksheetStore.getState().worksheet.questions.find((q) => q.id === result.ids[0])!;
    expect(added.tags).toEqual(['A.scarcity', '@lq:opportunity-cost']);
  });

  it('⚙ Topic is saved with the chat; a topic of a newer build is kept, anything else dropped', async () => {
    setup([]);
    store().setSettings({ topic: '@lq:tax' });
    const saved = JSON.parse(JSON.stringify(chat()));
    expect(readChat(saved)!.settings.topic).toBe('@lq:tax');
    expect(readChat({ ...saved, settings: { ...saved.settings, topic: '@lq:a-newer-topic' } })!.settings.topic).toBe('@lq:a-newer-topic');
    expect(readChat({ ...saved, settings: { ...saved.settings, topic: 'C.ped' } })!.settings.topic).toBeUndefined();
    expect(readChat({ ...saved, settings: { ...saved.settings, topic: 3 } })!.settings.topic).toBeUndefined();
  });

  it('a draft saved before k-0840 (an EDB key point, no topic) still opens, shows, goes in with its key point tag, and Try again keeps it', async () => {
    const { client } = setup([PICK, DRAFT(), DRAFT('Another case.')]);
    await store().send('Gains from trade');
    const saved = JSON.parse(JSON.stringify(chat()));
    const { topic: _new, ...before } = saved.longDrafts[0];
    void _new;
    const old = readChat({ ...saved, longDrafts: [{ ...before, keyPoints: ['C.ped'] }] })!;
    expect(old.longDrafts![0].topic).toBeUndefined();
    expect(old.longDrafts![0].keyPoints).toEqual(['C.ped']);
    usePaperChat.setState((s) => ({ chats: s.chats.map((c) => (c.id === old.id ? old : c)) }));
    expect(longDraft().topic).toBeUndefined();
    const html = cardIn('en');
    expect(html).toContain('data-long-draft="1"');
    expect(html).not.toContain('data-long-topic');
    await store().tryAgainLong(longDraft().id);
    const payload = JSON.parse(client.requests[2].turns[0].content);
    expect(payload).not.toHaveProperty('topic');
    expect(payload.keyPoints.map((k: { code: string }) => k.code)).toEqual(['C.ped']);
    expect(longDraft()).toMatchObject({ keyPoints: ['C.ped'], older: [expect.anything()] });
    expect(longDraft().topic).toBeUndefined();
    const result = acceptDrafts([longDraft().id]);
    if (!result.ok) throw new Error('not added');
    expect(useWorksheetStore.getState().worksheet.questions.find((q) => q.id === result.ids[0])!.tags).toEqual(['C.ped']);
  });

  it('Change offers our topics: a topic brings its key points; a key point (an older draft) stays one', async () => {
    setup([PICK, DRAFT()]);
    await store().send('Gains from trade');
    store().changePick('@lq:elasticity');
    expect(longDraft()).toMatchObject({ topic: '@lq:elasticity', keyPoints: ['C.ped', 'C.pes'], pickChanged: true });
    // Said as a topic, not a key point.
    expect(turns()).toContain('Topic changed to C · Elasticity.');
    expect(turns()).toContain('The draft here was written on the old topic.');
    store().changePick('@lq:elasticity');
    expect(chat().turns.filter((t) => t.role === 'ai' && (t as AiTurn).notes?.some((n) => n.kind === 'pickChanged'))).toHaveLength(1);
  });
});

describe('LQ layout in the ✦ Write chat (k-0970): (a) and (b), never an empty (a) over (i), (ii) unless asked', () => {
  const settled = async () => {
    for (let i = 0; i < 50; i += 1) await new Promise((r) => setTimeout(r, 0));
  };
  /** The export's shape: one part with no words over (i) and (ii), 2 marks each. */
  const WRAPPED = JSON.stringify({
    stem: { en: 'Mr. Lee and his business partner jointly operate a coffee shop as a private limited company.', zh: '' },
    parts: [
      {
        text: { en: '', zh: '' },
        marks: 0,
        scheme: { groups: [] },
        subParts: [
          { text: { en: "Define 'legal entity'.", zh: '' }, marks: 2, scheme: scheme(point('Own legal identity, separate from its owners', 2)) },
          { text: { en: 'Give ONE advantage and ONE disadvantage of a private limited company over a partnership.', zh: '' }, marks: 2, scheme: scheme(point('Limited liability', 1), point('Higher profits tax', 1)) },
        ],
      },
    ],
  });
  const writes = (client: { requests: CompletionRequest[] }) => client.requests.filter((r) => r.system.includes(LQ_DRAFT_TASK_MARKER));
  const REQUEST = 'A new long question on private limited company and partnership. In the first subpart, define legal entity; the second question asks for an advantage and a disadvantage.';

  it('"the first subpart … the second question": two parts asked, and a reply that wraps them in an empty (a) comes as (a) and (b)', async () => {
    const { client } = setup([PICK, WRAPPED]);
    await store().send(REQUEST);
    expect(JSON.parse(writes(client)[0].turns[0].content).numberOfParts).toBe(2);
    expect(longDraft().draft.parts.map((p) => [p.text.en, p.marks, p.subParts.length])).toEqual([
      ["Define 'legal entity'.", 2, 0],
      ['Give ONE advantage and ONE disadvantage of a private limited company over a partnership.', 2, 0],
    ]);
    expect(longDraft().notes).toEqual([]);
  });

  it('"make it (a) and (b) only" on an (i), (ii) asked for: restructured here, no AI request, the next version, marks kept', async () => {
    const { client } = setup([PICK, WRAPPED]);
    await store().send('Private limited company vs partnership, one part with (i) and (ii)');
    expect(longDraft().draft.parts[0].subParts).toHaveLength(2);
    const sent = client.requests.length;
    await store().runPlanned({ kind: 'change', draftIds: [longDraft().id], how: 'change', parts: [] }, 'make it (a) and (b) only', { quiet: true });
    expect(client.requests.length).toBe(sent);
    // Made on this computer: no "Wrote the LQ" step.
    expect(lastAi().steps).toEqual([]);
    expect(longDraft().draft.parts.map((p) => [p.marks, p.subParts.length])).toEqual([[2, 0], [2, 0]]);
    expect(longDraft().older).toHaveLength(1);
    // u-uepu: the reply shows the layout before and after.
    expect(lastAi().notes).toEqual([
      {
        kind: 'changed',
        draftNo: 1,
        version: 2,
        layout: {
          before: [{ label: '(a)(i)', marks: 2, words: "Define 'legal entity'." }, { label: '(a)(ii)', marks: 2, words: 'Give ONE advantage and ONE disadvantage…' }],
          after: [{ label: '(a)', marks: 2, words: "Define 'legal entity'." }, { label: '(b)', marks: 2, words: 'Give ONE advantage and ONE disadvantage…' }],
        },
      },
    ]);
    expect(lastAi().error).toBeUndefined();
    expect(card()).toContain('data-long-version="2"');
  });

  it('the teacher\'s own words (u-5btv) go to the writer with the layout and two parts; a reply still wrapped is opened out', async () => {
    const { client } = setup([PICK, WRAPPED, WRAPPED]);
    await store().send('Private limited company vs partnership, one part with (i) and (ii)');
    const words = 'i want it be only a and b but it genearte a empty (a) with (i) and (ii)';
    runPlan({ kind: 'change', target: { kind: 'longDraft', draftId: longDraft().id, number: '1' }, how: 'change', parts: [] }, words, { quiet: true });
    await settled();
    const payload = JSON.parse(writes(client)[1].turns[0].content);
    expect(payload).toMatchObject({ request: words, layout: 'parts', numberOfParts: 2, totalMarks: 4 });
    expect(longDraft().draft.parts.map((p) => [p.marks, p.subParts.length])).toEqual([[2, 0], [2, 0]]);
    expect(longDraft().older).toHaveLength(1);
  });

  it('u-uepu: "swap (a) and (b)" is made here, and the reply shows the layout before and after; "(b) 4 marks" goes to the writer with the layout it must end with', async () => {
    const { client } = setup([PICK, DRAFT(), DRAFT()]);
    await store().send('Gains from trade');
    const sent = client.requests.length;
    await store().runPlanned({ kind: 'change', draftIds: [longDraft().id], how: 'change', parts: [] }, 'swap (a) and (b)', { quiet: true });
    expect(client.requests.length).toBe(sent);
    expect(longDraft().draft.parts.map((p) => p.marks)).toEqual([4, 1]);
    const shown = turns();
    const plain = shown.replace(/<[^>]+>/g, '|');
    expect(plain).toContain('Layout before (5 marks):||(a) 1 mark| · State one gain from trade.');
    expect(plain).toContain('Layout now (5 marks):||(a) 4 marks| · Explain which country should export cloth.');
    await store().runPlanned({ kind: 'change', draftIds: [longDraft().id], how: 'change', parts: [] }, 'make (b) 3 marks', { quiet: true });
    const payload = JSON.parse(writes(client)[1].turns[0].content);
    expect(payload).toMatchObject({ totalMarks: 7, numberOfParts: 2, layoutTarget: ['(a) 4 marks', '(b) 3 marks'] });
  });
});

describe('A draft close to a real question (k-1088)', () => {
  it('the note\'s question is a button that opens it, in English and 中文; a note that names none stays words', async () => {
    setup([PICK, DRAFT()]);
    await store().send('Gains from trade');
    const cardWith = (detail: string, ui: 'en' | 'zh-HK') =>
      renderToStaticMarkup(
        <UiLanguageOverride.Provider value={ui}>
          <LongDraftCard draft={{ ...longDraft(), notes: [{ code: 'nearCopy', detail }] }} worksheet={useWorksheetStore.getState().worksheet} language="en" busy={false} readOnly={false} onJump={() => {}} />
        </UiLanguageOverride.Provider>,
      );
    const named = cardWith(nearCopyDetail(42, 'DSE2090/P2/Q4'), 'en');
    expect(named).toContain(SIMILAR_MESSAGES.near.en(42).split('~')[0]);
    expect(named).toMatch(/data-similar-open="bank"[^>]*>HKDSE 2090 Paper 2 Q4<\/button>/);
    expect(cardWith(nearCopyDetail(42, 'DSE2090/P2/Q4'), 'zh-HK')).toContain(SIMILAR_MESSAGES.near.zh(42).split('~')[1]);
    expect(cardWith(nearCopyDetail(42), 'en')).toContain('data-long-note="nearCopy"');
    expect(cardWith(nearCopyDetail(42), 'en')).not.toContain('data-similar-open');
  });
});

describe('another paper opened while planned LQs are being written', () => {
  it('stops after the one being written: none is written, or charged, in the other paper’s chat', async () => {
    let writes = 0;
    const draft = () => ((writes += 1), DRAFT());
    const other = createWorksheetFrom({ documentType: 'lqMock' });
    const { ws } = setup([PICK, () => (usePaperChat.getState().openPaper(other.id), draft()), PICK, draft, PICK, draft]);
    await store().runPlanned({ kind: 'new', qtype: 'lq', count: 3 }, 'Gains from trade', { quiet: true });
    const drafts = (paper: string) => store().chats.filter((c) => c.paper === paper).flatMap((c) => c.longDrafts ?? []).length;
    expect({ writes, here: drafts(ws.id), there: drafts(other.id) }).toEqual({ writes: 1, here: 1, there: 0 });
  });
});
