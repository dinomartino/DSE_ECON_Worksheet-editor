import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { PRESETS } from '@/ai/providers';
import type { CompletionRequest } from '@/ai/types';
import { checkPlan, DRQ_EDIT_TASK_MARKER, DRQ_PLAN_TASK_MARKER, DRQ_WRITE_TASK_MARKER, drqBuild, drqEditJob } from '@/drqDraft';
import { UiLanguageOverride } from '@/i18n/language';
import { createWorksheetFrom, type DocumentType } from '@/model/newWorksheet';
import { rootIdOf } from '@/model/lineage';
import type { StructuredQuestion } from '@/model/types';
import { parseManifest, parseTopic, type Manifest } from '@/pastpapers/pack';
import { NOTES_SETTINGS } from '@/settings/grounding';
import type { UiLanguage } from '@/settings/language';
import { appSettings } from '@/settings/store';
import { useWorksheetStore } from '@/store/worksheetStore';
import { ferryDraft, ferryPlan } from '@/test/drqFixture';
import { buildLqPack } from '@/test/pastpaperLqFixture';
import { memoryStorage } from '@/test/memoryStorage';
import { scriptedClient } from '@/translate/testKit';
import { DrqCard } from '../panel/DrqCard';
import { drqStartJob, startDrqPlan } from '../panel/drqStart';
import { ghostsOf } from '../panel/ghosts';
import { acceptDrafts, acceptDrqParts, activePaperChat, followDrqPuts, putDrqIn, reopenUndone, usePaperChat } from '../panel/paperChat';
import { sendPlanned } from '../panel/planFlow';
import { useWritePanel } from '../panel/writePanelState';
import { openQuestionChat, useQuestionChat } from '@/components/questionChat/chatStore';
import { answerAbout } from '../plan/answer';
import { planJob } from '../plan/cost';
import { runnable, runPlan } from '../plan/run';
import type { Plan } from '../plan/types';
import { createMemoryPictureStore } from './chatPictures';
import { localChatStorage, PAPER_CHATS_KEY, readChat } from './chatStorage';
import { drqsOf, summaryOf, type AiTurn, type Chat } from './chatTypes';
import { ChatTurns } from './ChatTurns';
import { DRQ_CHAT_MESSAGES as M } from './drq.messages';
import { drqRoot } from '../drq/keepDrq';
import type { DrqStart } from './drqChat';
import { setDrqEnv } from './drqEngine';

/**
 * Whole DRQs in the ✦ Write chat (k-1029) through the paper chat itself, on a faked provider, the
 * made-up pack and a made-up DRQ (`src/test/drqFixture.ts`): the plan first and its edits, Write,
 * Try again, a change in words, versions, Accept as one undo step, what is saved, and the news
 * reader's way in. No live call.
 */

const pack = buildLqPack();
const manifest = parseManifest(JSON.parse(pack['manifest.json'])) as Manifest;
const PLAN = () => JSON.stringify(ferryPlan());
const DRAFT = () => JSON.stringify(ferryDraft());
/** A change's reply: the pieces that change, the rest left out. */
const edit = (over: Record<string, unknown[]>) => JSON.stringify({ intro: [], facts: [], dropFacts: [], sources: [], dropSources: [], sourceOrder: [], parts: [], essay: [], dropParts: [], partOrder: [], ...over });
const plainer = (en = 'Explain why a villager still takes the ferry.') => ({ at: 'c', part: { ...ferryDraft().parts[2], text: { ...ferryDraft().parts[2].text, en } } });

function setup(replies: Array<string | ((req: CompletionRequest) => string)>, documentType: DocumentType = 'lqMock') {
  const client = scriptedClient(replies);
  setDrqEnv({
    resolve: async () => ({ ok: true, deps: { client, preset: PRESETS.gemini, glossary: null } }),
    bank: {
      open: async () => undefined,
      whole: () => manifest.lq?.whole,
      items: async (id) => {
        const entry = manifest.lq!.whole!.entries.find((t) => t.id === id);
        return entry ? parseTopic(JSON.parse(pack[entry.file]), entry)!.items : undefined;
      },
    },
    corpus: async () => null,
  });
  const ws = createWorksheetFrom({ documentType });
  useWorksheetStore.getState().replaceWorksheet(ws);
  useWorksheetStore.setState({ readOnly: false, mode: { ...useWorksheetStore.getState().mode, language: 'bilingual' } });
  usePaperChat.getState().deletePaperChats(ws.id);
  usePaperChat.getState().openPaper(ws.id);
  usePaperChat.getState().setSettings({ language: 'bilingual' });
  return { client, ws };
}

const store = () => usePaperChat.getState();
const chat = (): Chat => activePaperChat();
const drq = () => drqsOf(chat())[0];
const lastAi = () => [...chat().turns].reverse().find((t): t is AiTurn => t.role === 'ai') as AiTurn;
const text = (req: CompletionRequest) => req.turns.map((t) => t.content).join('\n');
const card = (ui: UiLanguage = 'en') =>
  renderToStaticMarkup(
    <UiLanguageOverride.Provider value={ui}>
      <DrqCard drq={drq()} number="1" worksheet={useWorksheetStore.getState().worksheet} language="bilingual" busy={false} readOnly={false} onJump={() => {}} onChange={() => {}} />
    </UiLanguageOverride.Provider>,
  );
const turns = (ui: UiLanguage = 'en') =>
  renderToStaticMarkup(
    <UiLanguageOverride.Provider value={ui}>
      <ChatTurns chat={chat()} language="bilingual" onJump={() => {}} onRetry={() => {}} onDismiss={() => {}} onChangePick={() => {}} onAnswer={() => {}} drqCard={(id) => <span data-card-for={id} />} />
    </UiLanguageOverride.Provider>,
  );

const ASK = 'A DRQ on a ferry fare rise: $20 in 2023, $25 in 2024.';
const planned = async (more: Array<string | ((req: CompletionRequest) => string)> = []) => {
  const made = setup([PLAN(), ...more]);
  await store().planDrq({ text: ASK });
  return made;
};

beforeEach(() => setDrqEnv(null));

describe('the plan comes first', () => {
  it('one call plans it, shown like the whole DRQ of the bank, and nothing is written or drawn', async () => {
    const { client } = await planned();
    expect(client.requests).toHaveLength(1);
    expect(client.requests[0].system).toContain(DRQ_PLAN_TASK_MARKER);
    expect(text(client.requests[0])).toContain(ASK);
    expect(drq()).toMatchObject({ no: 1, text: ASK, state: 'open', versions: [], plan: { theme: ferryPlan().theme } });
    expect(ghostsOf(chat(), undefined)).toEqual([]);
    expect(acceptDrafts([drq().id])).toMatchObject({ ok: false });
    expect(turns()).toContain(M.planReady.en);
    expect(turns()).toContain(`data-card-for="${drq().id}"`);
  });

  it('the plan card has every Source, part, key point and mark, its total, and its warnings', async () => {
    await planned();
    const html = card();
    for (const letter of ['A', 'B', 'C', 'D']) expect(html).toContain(`data-drq-row="source:${letter}"`);
    for (const row of ['parts:0', 'parts:3', 'essay']) expect(html).toContain(`data-drq-row="${row}"`);
    expect(html).toContain('data-drq-total="28"');
    expect(html).toContain('data-drq-note="illustrative"');
    expect(html).toContain('data-drq-write');
    expect(html).not.toContain('data-drq-accept');
  });

  it('a two-language DRQ is quoted in the interface’s language', async () => {
    await planned();
    const { en, zh } = ferryPlan().sources[0].caption;
    expect(card()).toContain(en);
    const inZh = card('zh-HK');
    expect(inZh).toContain(zh);
    expect(inZh).not.toContain(`>${en}<`);
  });

  it('an edited plan is what Write sends', async () => {
    const { client } = await planned([DRAFT()]);
    const plan = ferryPlan();
    plan.parts[1].asks = 'Compare the two percentage changes';
    store().setDrqPlan(drq().id, plan);
    await store().writeDrq(drq().id);
    expect(client.requests[1].system).toContain(DRQ_WRITE_TASK_MARKER);
    expect(text(client.requests[1])).toContain('Compare the two percentage changes');
    expect(drq().versions).toHaveLength(1);
  });

  it('Plan again replaces the plan in its own card; Discard and Bring back keep it', async () => {
    const other = { ...ferryPlan(), theme: { en: 'Another ferry case', zh: '另一渡輪個案' } };
    await planned([JSON.stringify(other)]);
    await store().planDrqAgain(drq().id);
    expect(drqsOf(chat())).toHaveLength(1);
    expect(drq().plan.theme.en).toBe('Another ferry case');
    store().setDraftState(drq().id, 'rejected');
    expect(card()).toContain('data-drq-bring-back');
    store().setDraftState(drq().id, 'open');
    expect(card()).toContain('Another ferry case');
  });

  it('a reply that is no plan keeps nothing and says why', async () => {
    setup(['{"sources":[],"parts":[]}', '{"sources":[],"parts":[]}', '{"sources":[],"parts":[]}']);
    await store().planDrq({ text: ASK });
    expect(drqsOf(chat())).toEqual([]);
    expect(lastAi().error).toBeDefined();
  });
});

describe('the DRQ', () => {
  it('its card shows every check above the tabs, the marks and Accept; the page draws it as Accept will put it', async () => {
    await planned([DRAFT()]);
    await store().writeDrq(drq().id);
    const { notes } = drq().versions[0];
    expect(notes.length).toBeGreaterThan(0);
    const html = card();
    expect(html).toContain(`data-drq-notes="${notes.length}"`);
    expect(html.indexOf('data-drq-notes')).toBeLessThan(html.indexOf('role="tablist"'));
    expect(html).toContain('data-drq-marks="28"');
    for (const tab of ['print', 'scheme', 'facts']) expect(html).toContain(`data-drq-tab="${tab}"`);
    const ghost = ghostsOf(chat(), undefined)[0];
    expect(ghost).toMatchObject({ draftId: drq().id, long: true });
    expect((ghost.question as StructuredQuestion).blocks.filter((b) => b.kind === 'source')).toHaveLength(4);
    expect(summaryOf(chat()).drafts).toBe(1);
  });

  it('a broken rule is a red note and the DRQ still shows', async () => {
    const bad = ferryDraft();
    bad.parts[0].sources = ['Q'];
    await planned([JSON.stringify(bad)]);
    await store().writeDrq(drq().id);
    expect(drq().versions[0].notes.some((n) => n.code === 'refer' && n.severity === 'warn')).toBe(true);
    expect(card()).toContain('data-severity="warn"');
    expect(ghostsOf(chat(), undefined)[0].status).toBe('warn');
  });

  it('with no paper it is kept or added to a paper; Accept and → Show are not there', async () => {
    await planned([DRAFT()]);
    await store().writeDrq(drq().id);
    const desk = (show?: () => void) =>
      renderToStaticMarkup(
        <DrqCard drq={drq()} worksheet={createWorksheetFrom({})} language="bilingual" busy={false} readOnly={false} onJump={() => {}} onChange={() => {}} desk={{ store: usePaperChat, papers: [{ id: 'p1', title: 'Mock 3' }], addTo: () => {}, ...(show ? { show } : {}) }} />,
      );
    expect(desk()).toContain('data-drq-keep');
    expect(desk()).toContain('Mock 3');
    expect(desk()).toContain(M.notInBank.en);
    expect(desk()).not.toMatch(/data-drq-accept|data-drq-jump|data-drq-show-bank/);
    expect(desk(() => {})).toContain('data-drq-show-bank');
  });

  it('Keep in my 題庫 is offered while it is a draft, not for a paper that is a bank itself', async () => {
    await planned([DRAFT()]);
    expect(card()).not.toContain('data-drq-keep');
    await store().writeDrq(drq().id);
    expect(card()).toContain('data-drq-keep');
    expect(card('zh-HK')).toContain(M.keep.zh);
    useWorksheetStore.setState((s) => ({ worksheet: { ...s.worksheet, kind: 'bank' } }));
    expect(card()).not.toContain('data-drq-keep');
  });

  it('Accept puts it in as one undo step, marked AI-made; undone, the draft is back', async () => {
    const { ws } = await planned([DRAFT()]);
    await store().writeDrq(drq().id);
    const before = useWorksheetStore.getState().worksheet;
    expect(acceptDrafts([drq().id]).ok).toBe(true);
    const questions = useWorksheetStore.getState().worksheet.questions;
    expect(questions).toHaveLength(before.questions.length + 1);
    const added = questions.find((q) => !before.questions.some((b) => b.id === q.id)) as StructuredQuestion;
    expect(added.aiMade).toBe(true);
    expect(added.parts).toHaveLength(5);
    // One question in 題庫 with the copy "Keep in my 題庫" makes (k-1078).
    expect(rootIdOf(added)).toBe(drqRoot(drq()));
    expect(drq().state).toBe('added');
    expect(card()).not.toContain('data-drq-keep');
    useWorksheetStore.getState().undo();
    const after = useWorksheetStore.getState().worksheet;
    expect(after.questions.map((q) => q.id)).toEqual(before.questions.map((q) => q.id));
    reopenUndone(ws.id, new Set(after.questions.map((q) => q.id)));
    expect(drq().state).toBe('open');
  });

  it('one part goes in with the Sources it needs, one undo step, and the draft stays for the rest (u-055m)', async () => {
    const { ws } = await planned([DRAFT()]);
    await store().writeDrq(drq().id);
    const key = (l: string) => `${drqRoot(drq())}/${l}`;
    expect(acceptDrqParts(drq().id, [key('c')])).toMatchObject({ ok: true });
    const added = () => useWorksheetStore.getState().worksheet.questions.filter((q) => rootIdOf(q).startsWith(drqRoot(drq()))) as StructuredQuestion[];
    expect(added().map((q) => [q.parts.length, q.blocks.filter((b) => b.kind === 'source').length])).toEqual([[1, 1]]);
    expect(drq().state).toBe('open');
    // Not again: the chip is off, and asking changes nothing.
    expect(card()).toContain('data-drq-parts-held="c"');
    expect(card()).toMatch(/disabled=""[^>]*data-pastpaper-part="c"/);
    expect(acceptDrqParts(drq().id, [key('c')])).toMatchObject({ ok: false });
    expect(acceptDrqParts(drq().id, [key('c'), key('a')])).toMatchObject({ ok: true });
    expect(added().map((q) => rootIdOf(q))).toEqual([key('c'), key('a')]);
    useWorksheetStore.getState().undo();
    expect(added()).toHaveLength(1);
    // The whole DRQ still goes in complete, and the parts are no longer offered.
    expect(acceptDrafts([drq().id]).ok).toBe(true);
    expect(added().map((q) => q.parts.length)).toEqual([1, 5]);
    expect(card()).not.toContain('data-drq-parts');
    expect(useWorksheetStore.getState().worksheet.id).toBe(ws.id);
  });

  it('Try again sends the last one, adds a version, and an older one can be shown and used', async () => {
    const second = ferryDraft();
    second.intro.en = 'Study the following sources about the ferry company.';
    const { client } = await planned([DRAFT(), JSON.stringify(second)]);
    await store().writeDrq(drq().id);
    await store().tryAgainDrq(drq().id);
    expect(JSON.parse(text(client.requests[2])).previous.parts[1].en).toBe(ferryDraft().parts[1].text.en);
    expect(drq()).toMatchObject({ at: 1, state: 'open' });
    expect(drq().versions).toHaveLength(2);
    store().showDrqVersion(drq().id, 0);
    expect(drq().at).toBe(0);
    const first = JSON.stringify((ghostsOf(chat(), undefined)[0].question as StructuredQuestion).blocks[0]);
    expect(first).toContain('ferry service');
  });

  it('a change writes only what it touches; the reply names it, and what else moved', async () => {
    const { client } = await planned([DRAFT(), edit({ parts: [plainer()] }), edit({ parts: [plainer('Explain it.')], sources: [{ ...ferryDraft().sources[1], caption: { en: 'Passengers', zh: '乘客' } }] })]);
    await store().writeDrq(drq().id);
    await store().changeDrq(drq().id, 'Make (c) plainer');
    expect(client.requests[2].system).toContain(DRQ_EDIT_TASK_MARKER);
    const sent = text(client.requests[2]);
    expect(sent).toContain('Make (c) plainer');
    expect(sent).toContain('Pebble Harbour');
    expect(lastAi().notes).toContainEqual({ kind: 'changed', draftNo: 1, version: 2, places: [{ kind: 'part', label: '(c)' }] });
    expect(turns()).toContain(M.changedAt.en('(c)'));
    const [first, second] = drq().versions.map((v) => v.draft);
    expect(second).toEqual({ ...first, parts: first.parts.map((p, i) => (i === 2 ? second.parts[2] : p)) });

    await store().changeDrq(drq().id, 'Shorten (c)');
    expect(lastAi().notes).toContainEqual({ kind: 'changed', draftNo: 1, version: 3, places: [{ kind: 'part', label: '(c)' }], also: [{ kind: 'source', letter: 'B' }] });
    expect(turns()).toContain(M.changedAlso.en('(c)', 'Source B'));
    // The first change's words go along as the teacher's own.
    expect(JSON.parse(client.requests[3].turns[0].content).writtenFor).toContain('Make (c) plainer');
  });

  it('a change that comes to nothing makes no version, and says so', async () => {
    await planned([DRAFT(), edit({})]);
    await store().writeDrq(drq().id);
    await store().changeDrq(drq().id, 'Make (c) plainer');
    expect(drq().versions).toHaveLength(1);
    expect(turns()).toContain(M.changedNone.en);
  });

  it('once the words set marks, the total first asked for is not held against the DRQ', async () => {
    const { client } = setup([PLAN(), DRAFT(), edit({ parts: [{ ...plainer(), part: { ...plainer().part, marks: 5 } }] })]);
    await store().planDrq({ text: ASK, marks: 28 });
    await store().writeDrq(drq().id);
    await store().changeDrq(drq().id, 'Make (c) 5 marks');
    expect(JSON.parse(client.requests[2].turns[0].content).totalMarks).toBeUndefined();
    expect(drq().versions[1].notes.map((n) => n.code)).not.toContain('total');
  });

  it('the figures of the DRQ sent for a change do not pass as the teacher’s own', async () => {
    const draft = ferryDraft();
    draft.facts[1] = { ...draft.facts[1], origin: 'brief' };
    draft.sources[1] = { ...draft.sources[1], illustrative: false };
    await planned([JSON.stringify(draft), edit({ parts: [plainer()] })]);
    await store().writeDrq(drq().id);
    const wrong = () => drq().versions[drq().at].notes.filter((n) => n.code === 'origin').map((n) => n.detail);
    const first = wrong();
    expect(first.length).toBeGreaterThan(0);
    await store().changeDrq(drq().id, 'Make (c) plainer');
    expect(drq().versions).toHaveLength(2);
    expect(wrong()).toEqual(first);
  });

  it('a warning’s detail, and why a reply could not be used, follow the interface language', async () => {
    await planned([DRAFT(), JSON.stringify({ ...ferryDraft(), sources: [], parts: [] })]);
    const note = checkPlan(drq().plan, { sides: ['en', 'zh'], news: false }).notes.find((n) => n.code === 'illustrative')!;
    const html = (t: string) => t.replaceAll("'", '&#x27;');
    expect(card()).toContain(html(note.detail));
    expect(card('zh-HK')).toContain(note.zh);
    expect(card('zh-HK')).not.toContain(html(note.detail));
    await store().writeDrq(drq().id);
    await store().tryAgainDrq(drq().id);
    expect(turns()).toContain('It has no sources');
    expect(turns('zh-HK')).toContain('沒有任何資料；論述題之前沒有分題。');
    expect(turns('zh-HK')).not.toContain('It has no sources');
  });

  it('a failed change leaves the DRQ as it was', async () => {
    await planned([DRAFT(), 'no', 'no', 'no']);
    await store().writeDrq(drq().id);
    const was = drq();
    await store().changeDrq(was.id, 'Make it harder');
    expect(drq()).toEqual(was);
    expect(lastAi().error).toBeDefined();
  });
});

describe('changed after Accept (k-1058)', () => {
  const question = () => useWorksheetStore.getState().worksheet.questions.at(-1) as StructuredQuestion;
  const partC = () => JSON.stringify(question().parts[2].blocks);
  const ws = () => useWorksheetStore.getState().worksheet;
  /** What the page's effect does when the paper changes. */
  const follow = () => followDrqPuts(ws().id, ws().questions);
  const accepted = async (more: string[]) => {
    const made = await planned([DRAFT(), ...more]);
    await store().writeDrq(drq().id);
    expect(acceptDrafts([drq().id]).ok).toBe(true);
    return made;
  };

  it('a change makes a version that waits on the card; Put it in changes only that part, one ⌘Z', async () => {
    await accepted([edit({ parts: [plainer()] })]);
    const was = question();
    expect(drq().inPaper).toEqual({ question: was.id, at: 0 });
    await store().changeDrq(drq().id, 'Make (c) plainer');
    expect(drq()).toMatchObject({ state: 'added', at: 1, inPaper: { question: was.id, at: 0 } });
    expect(question()).toBe(was);
    expect(card()).toContain('data-drq-put-in');
    expect(card()).toContain(M.notInYet.en('1'));
    expect(card('zh-HK')).toContain(M.notInYet.zh('1'));

    expect(putDrqIn(drq().id)).toBe(true);
    expect(partC()).toContain('a villager still takes');
    expect(question().parts.filter((_, i) => i !== 2)).toEqual(was.parts.filter((_, i) => i !== 2));
    expect(question().blocks).toEqual(was.blocks);
    expect(card()).not.toContain('data-drq-put-in');
    useWorksheetStore.getState().undo();
    follow();
    expect(question()).toEqual(was);
    expect(drq().inPaper!.at).toBe(0);
    expect(card()).toContain('data-drq-put-in');
    useWorksheetStore.getState().redo();
    follow();
    expect(drq().inPaper!.at).toBe(1);
  });

  it('the writer is given what the teacher typed on the page, and the card says what a change would write over', async () => {
    const { client } = await accepted([edit({ parts: [plainer()] })]);
    const retype = (en: string) =>
      useWorksheetStore.getState().updateQuestion(question().id, { parts: question().parts.map((p, i) => (i === 2 ? { ...p, blocks: p.blocks.map((b) => (b.kind === 'paragraph' ? { ...b, text: { ...b.text, en: [{ text: en }] } } : b)) } : p)) } as Partial<StructuredQuestion>);
    retype('Refer to Source C. Why do my villagers sail?');
    await store().changeDrq(drq().id, 'Make (c) plainer');
    expect(text(client.requests[2])).toContain('Why do my villagers sail?');
    expect(card()).not.toContain('data-drq-lost');
    retype('Refer to Source C. Typed since.');
    expect(card()).toContain('data-drq-lost="1"');
    expect(card()).toContain(M.putInLost.en('(c)'));
  });

  it('several follow-ups go in as one, and Undo this change goes back to what the paper has', async () => {
    const shorter = { ...ferryDraft().sources[2], paragraphs: [{ en: 'Two villages have no bus.', zh: '兩條村落沒有巴士。' }] };
    const { client } = await accepted([edit({ parts: [plainer()] }), edit({ sources: [shorter] })]);
    await store().changeDrq(drq().id, 'Make (c) plainer');
    await store().changeDrq(drq().id, 'Shorten Source C');
    // The second is asked on top of the first.
    expect(text(client.requests[3])).toContain('a villager still takes');
    expect(card()).toContain('data-drq-undo-change');
    expect(putDrqIn(drq().id)).toBe(true);
    expect(partC()).toContain('a villager still takes');
    expect(JSON.stringify(question().blocks)).toContain('Two villages have no bus.');
    store().showDrqVersion(drq().id, 0);
    expect(putDrqIn(drq().id)).toBe(true);
    expect(partC()).not.toContain('a villager still takes');
  });

  it('typed in the box, or from Modify this question, it is the DRQ’s own change, at its price', async () => {
    const { client } = await accepted([edit({ parts: [plainer()] })]);
    const target = { kind: 'question' as const, questionId: question().id, number: '1' };
    expect(planJob({ kind: 'change', target, how: 'change', parts: [] }, { language: 'bilingual' })).toEqual(drqEditJob(2));
    openQuestionChat(question().id, 'modify');
    expect(useQuestionChat.getState().session).toBeNull();
    expect(useWritePanel.getState().ask).toBe(drq().id);
    expect(sendPlanned('Make (c) plainer', { draftId: drq().id })).toBe(true);
    await expect.poll(() => drq().versions.length).toBe(2);
    expect(client.requests[2].system).toContain(DRQ_EDIT_TASK_MARKER);
    expect(text(client.requests[2])).toContain('Make (c) plainer');
    expect(useQuestionChat.getState().session).toBeNull();
  });

  it('saved and opened again, it is still that question; from another chat of the paper it opens its own', async () => {
    await accepted([edit({ parts: [plainer()] })]);
    await store().changeDrq(drq().id, 'Make (c) plainer');
    const read = readChat(JSON.parse(JSON.stringify(chat())))!;
    expect(drqsOf(read)).toEqual(drqsOf(chat()));
    useWritePanel.setState({ placed: {}, drqPuts: [] });
    usePaperChat.setState({ chats: [read] });
    const home = chat().id;
    store().newChat();
    expect(chat().id).not.toBe(home);
    openQuestionChat(question().id, 'modify');
    expect(chat().id).toBe(home);
    expect(putDrqIn(drq().id)).toBe(true);
    expect(partC()).toContain('a villager still takes');
  });

  it('a DRQ accepted before the chat kept its question’s id is known by its Sources', async () => {
    const { client } = await accepted([edit({ parts: [plainer()] })]);
    const old = JSON.parse(JSON.stringify(chat()));
    delete old.turns.find((t: { drq?: unknown }) => t.drq).drq.inPaper;
    usePaperChat.setState({ chats: [readChat(old)!] });
    await store().changeDrq(drq().id, 'Make (c) plainer');
    expect(client.requests).toHaveLength(3);
    expect(drq().inPaper).toEqual({ question: question().id, at: 0 });
  });

  it('parts taken out by hand: it is changed box by box as before, and the card says so', async () => {
    await accepted([]);
    useWorksheetStore.getState().updateQuestion(question().id, { parts: question().parts.slice(1) } as Partial<StructuredQuestion>);
    expect(card()).toContain('data-drq-by-hand');
    expect(card()).not.toContain('data-drq-change="');
    openQuestionChat(question().id, 'modify');
    expect(useQuestionChat.getState().session?.questionId).toBe(question().id);
    useQuestionChat.getState().close();
  });

  it('gone from the paper after reopening: Bring back makes it a draft again', async () => {
    await accepted([]);
    useWritePanel.setState({ placed: {} });
    useWorksheetStore.getState().removeQuestion(question().id);
    expect(card()).toContain('data-drq-left-paper');
    store().undelivered([drq().id]);
    expect(drq()).toMatchObject({ state: 'open' });
    expect(drq().inPaper).toBeUndefined();
  });

  it('the card says any part can be changed by typing, with examples from this DRQ and the cost', async () => {
    await planned([DRAFT()]);
    await store().writeDrq(drq().id);
    for (const [ui, side] of [['en', 'en'], ['zh-HK', 'zh']] as const) {
      const html = card(ui).replaceAll('&#x27;', "'");
      expect(html).toContain('data-drq-change-help');
      for (const eg of [M.egHarder[side]('(d)'), M.egMarks[side]('(a)', 3), M.egLine[side]('B')]) expect(html).toContain(eg);
    }
    acceptDrafts([drq().id]);
    expect(card()).toContain('data-drq-change-help');
  });
});

describe('"Use my notes" (k-1077)', () => {
  const RULE = 'The notes are never evidence';
  type Status = 'used' | 'unavailable';
  /** Mentor's reply: what the notes did, as counts. */
  const said = (body: string, status: Status = 'used') => () => ({ text: body, finish: 'stop' as const, dialect: 'openai-jsonSchema' as const, model: 'fake', ms: 1, grounding: { status, passages: status === 'used' ? 3 : 0 } });
  /** An account Mentor offers its notes to: the client has `ground`. */
  const offered = (replies: Parameters<typeof scriptedClient>[0]) => {
    const made = setup(replies as never);
    Object.assign(made.client, { ground: async () => null });
    return made;
  };
  const NEWS: DrqStart = { text: 'Write a DRQ from the news (Harbour Daily).', news: [{ text: 'The adult fare is now $25, up from $20.', outlet: 'Harbour Daily', date: '2024-05-01' }], articles: [], keyPoints: ['C.ped'] };
  const switchTo = (useMyNotes: boolean) => appSettings.write(NOTES_SETTINGS, { useMyNotes });

  it('the plan, the write and a change each go with them, told what they are for; each reply says so', async () => {
    const { client } = offered([said(PLAN()), said(DRAFT()), said(edit({ parts: [plainer()] }))]);
    await store().planDrq({ text: ASK });
    expect(lastAi().grounded).toBe(3);
    await store().writeDrq(drq().id);
    expect(lastAi().grounded).toBe(3);
    await store().changeDrq(drq().id, 'Make (c) plainer');
    expect(lastAi().grounded).toBe(3);
    expect(client.requests).toHaveLength(3);
    for (const r of client.requests) expect(r.system).toContain(RULE);
    expect(client.requests.map((r) => r.grounding?.query.split('\n')[0])).toEqual([ASK, ASK, 'Make (c) plainer']);
    expect(turns()).toContain('Grounded in your notes (3)');
    expect(turns('zh-HK')).toContain('已參考你的筆記（3）');
  });

  it('news: the notes are looked up by the confirmed facts, which are still all the article there is', async () => {
    const { client } = offered([said(PLAN())]);
    await store().planDrq(NEWS);
    expect(client.requests[0].grounding).toEqual({ query: expect.stringContaining('The adult fare is now $25'), keyPoints: ['C.ped'] });
    expect(JSON.parse(client.requests[0].turns[0].content).articles).toEqual([{ from: 'Harbour Daily, 2024-05-01', text: NEWS.news![0].text }]);
  });

  it('switched off, or not offered: every request is the one it always was', async () => {
    const replies = [PLAN(), DRAFT(), edit({ parts: [plainer()] })];
    const go = async (client: ReturnType<typeof setup>['client']) => {
      await store().planDrq({ text: ASK });
      await store().writeDrq(drq().id);
      await store().changeDrq(drq().id, 'Make (c) plainer');
      return client.requests.map((r) => ({ sent: JSON.stringify({ ...r, signal: undefined, grounding: undefined }), grounding: r.grounding }));
    };
    try {
      switchTo(false);
      const off = await go(offered(replies).client);
      expect(off.every((r) => r.grounding === undefined && !r.sent.includes(RULE))).toBe(true);
      expect(turns()).not.toContain('data-grounded');
      // Not offered (own key, signed out): the client drops `grounding`; nothing else may differ.
      switchTo(true);
      const own = await go(setup(replies).client);
      expect(own.map((r) => r.sent)).toEqual(off.map((r) => r.sent));
    } finally {
      switchTo(true);
    }
  });

  it('the switch moved while a call runs: that call keeps its own, asked again or not; the next follows it', async () => {
    try {
      const { client } = offered([
        () => {
          switchTo(false);
          return 'not JSON';
        },
        said(PLAN()),
        DRAFT(),
      ]);
      await store().planDrq({ text: ASK });
      await store().writeDrq(drq().id);
      expect(client.requests.map((r) => [r.grounding !== undefined, r.system.includes(RULE)])).toEqual([[true, true], [true, true], [false, false]]);
      expect(drq().versions).toHaveLength(1);
    } finally {
      switchTo(true);
    }
  });

  it('notes that can’t be had: the DRQ is written all the same, and nothing says they were used', async () => {
    offered([said(PLAN(), 'unavailable'), said(DRAFT(), 'unavailable')]);
    await store().planDrq({ text: ASK });
    await store().writeDrq(drq().id);
    expect(drq().versions).toHaveLength(1);
    expect(lastAi().error).toBeUndefined();
    expect(turns()).not.toContain('data-grounded');
  });
});

describe('from a plan card', () => {
  const NEW: Plan = { kind: 'new', qtype: 'lq', drq: true, count: 1 };

  it('Go plans a DRQ, one at a time, at the plan’s cost alone', async () => {
    const { client } = setup([PLAN()]);
    runPlan({ ...NEW, count: 3 }, 'Three DRQs on ferries');
    await expect.poll(() => drqsOf(chat()).length).toBe(1);
    expect(client.requests).toHaveLength(1);
    expect(planJob(NEW, { language: 'en' })!.outputTokens).toBeLessThan(planJob({ kind: 'new', qtype: 'lq', count: 1 }, { language: 'en' })!.outputTokens);
  });

  it('Paper 1 takes no DRQ', () => {
    setup([], 'paper1');
    expect(runnable(NEW)).toBe(false);
  });

  it('a change and an answer reach a DRQ on the page', async () => {
    const { client } = await planned([DRAFT(), edit({ parts: [plainer()] })]);
    await store().writeDrq(drq().id);
    const target = { kind: 'longDraft' as const, draftId: drq().id, number: '1' };
    expect(answerAbout([target], chat())!.about[0].stem).toContain('Adult ferry fare');
    runPlan({ kind: 'change', target, how: 'easier', parts: [] }, 'Make Q1 easier');
    await expect.poll(() => drq().versions.length).toBe(2);
    expect(text(client.requests[2])).toContain('Make Q1 easier');
  });

  it('one more like a DRQ of the paper goes with that DRQ, and its chip leaves the box', async () => {
    const { client } = setup([PLAN()]);
    useWorksheetStore.getState().insertQuestionBatch([drqBuild(ferryDraft(), { answerSpace: false })], { worksheetId: useWorksheetStore.getState().worksheet.id });
    const id = useWorksheetStore.getState().worksheet.questions.at(-1)!.id;
    runPlan({ ...NEW, like: { kind: 'question', questionId: id, number: '1' } }, 'One more like Q1');
    await expect.poll(() => drqsOf(chat()).length).toBe(1);
    expect(text(client.requests[0]) + client.requests[0].system).toContain('Two villages across the harbour have no bus');
    expect(chat().longRefs ?? []).toEqual([]);
  });
});

describe('saved with the chat', () => {
  it('comes back whole; a damaged one leaves its reply', async () => {
    await planned([DRAFT()]);
    await store().writeDrq(drq().id);
    const saved = JSON.parse(JSON.stringify(chat())) as Chat;
    expect(drqsOf(readChat(saved)!)).toEqual(drqsOf(chat()));
    const broken = JSON.parse(JSON.stringify(saved));
    const turn = broken.turns.find((t: { drq?: unknown }) => t.drq);
    turn.drq.plan = 'gone';
    const read = readChat(broken)!;
    expect(drqsOf(read)).toEqual([]);
    expect(read.turns).toHaveLength(saved.turns.length);
  });
});

describe('the news reader’s way in', () => {
  const ARTICLE = 'Commuters queued along the pier on Tuesday morning as the ferry company raised its adult fare from $20 to $25, blaming dearer fuel and a shortage of crew.';
  const NEWS: DrqStart = {
    text: 'Write a DRQ from the news (Harbour Daily).',
    news: [{ text: 'The adult fare is now $25, up from $20.', outlet: 'Harbour Daily', date: '2024-05-01' }],
    articles: [{ label: 'Harbour Daily, 2024-05-01', text: ARTICLE }],
    keyPoints: ['C.ped'],
  };
  /** The DRQ with one Source that takes the article's sentence. */
  const copying = () => {
    const d = ferryDraft();
    d.sources[2].paragraphs[0].en = ARTICLE;
    return JSON.stringify(d);
  };
  const started = async (more: Array<string | ((req: CompletionRequest) => string)> = []) => {
    const made = setup([PLAN(), ...more]);
    expect(startDrqPlan(NEWS)).toEqual({ ok: true });
    await expect.poll(() => drqsOf(chat()).length).toBe(1);
    await expect.poll(() => store().run).toBeUndefined();
    return made;
  };
  /** The app closed and opened again: the chat as it was stored, under a new id, as nothing in memory knows it. */
  const reopened = () => {
    const kept = memoryStorage();
    const saved = () => localChatStorage(kept, PAPER_CHATS_KEY, createMemoryPictureStore());
    void saved().save([chat()]);
    const stored = kept.getItem(PAPER_CHATS_KEY)!;
    const old = drq().id;
    usePaperChat.setState({ chats: (JSON.parse(stored.replaceAll(old, `${old}-again`)) as unknown[]).map((c) => readChat(c)!) });
    return stored;
  };
  const codes = () => drq().versions[drq().at].notes.map((n) => n.code).filter((c) => c === 'copied' || c === 'notCompared');

  it('plans from the confirmed facts, never the article; made-up figures are warned about', async () => {
    const { client } = await started();
    const sent = JSON.parse(client.requests[0].turns[0].content);
    expect(sent.articles).toEqual([{ from: 'Harbour Daily, 2024-05-01', text: 'The adult fare is now $25, up from $20.' }]);
    expect(JSON.stringify(sent.wantedKeyPoints)).toContain('C.ped');
    expect(JSON.stringify(client.requests[0])).not.toContain('Commuters queued');
    expect(card()).toMatch(/data-drq-note="illustrative" data-severity="warn"/);
    expect(card()).toContain('data-drq-news="1"');
    expect(drqStartJob(NEWS).inputTokens).toBeGreaterThan(drqStartJob({ text: 'x' }).inputTokens);
  });

  it('saved and opened again: the facts and the DRQ, and none of the article; the chat goes on', async () => {
    const { client } = await started([DRAFT(), edit({ parts: [plainer()] }), DRAFT()]);
    await store().writeDrq(drq().id);
    expect(codes()).toEqual([]);
    const stored = reopened();
    // No three words in a row of it, but for what the confirmed fact and the DRQ say themselves.
    const words = ARTICLE.split(' ');
    const ours = JSON.stringify([NEWS.news, NEWS.text, ferryDraft(), ferryPlan()]);
    for (let i = 0; i + 3 <= words.length; i += 1) {
      const run = words.slice(i, i + 3).join(' ');
      if (!ours.includes(run)) expect(stored).not.toContain(run);
    }
    expect(stored).not.toMatch(/"articles"|https?:/);
    expect(drq()).toMatchObject({ news: NEWS.news, keyPoints: ['C.ped'], state: 'open' });

    await store().changeDrq(drq().id, 'Make (c) plainer');
    expect(drq().versions).toHaveLength(2);
    expect(JSON.parse(client.requests[2].turns[0].content).articles).toEqual([{ from: 'Harbour Daily, 2024-05-01', text: NEWS.news![0].text }]);
    expect(codes()).toEqual(['notCompared']);
    await store().tryAgainDrq(drq().id);
    expect(codes()).toEqual(['notCompared']);
  });

  it('a Source that copies a sentence is warned about while the article is open', async () => {
    await started([copying()]);
    await store().writeDrq(drq().id);
    expect(codes()).toEqual(['copied']);
    expect(drq().versions[0].notes.find((n) => n.code === 'copied')).toMatchObject({ where: 'Source C', severity: 'warn' });
    expect(card()).not.toContain('data-drq-compare');
  });

  it('once the article is gone the card asks for it again, compares every version, and still saves none of it', async () => {
    await started([copying(), DRAFT()]);
    reopened();
    await store().writeDrq(drq().id);
    await store().tryAgainDrq(drq().id);
    expect(card()).toContain('data-drq-compare');
    expect(card('zh-HK')).toContain(M.compareBody.zh);
    store().compareDrq(drq().id, `${ARTICLE} Nobody at the harbour office answered the telephone.`);
    expect(codes()).toEqual([]);
    store().showDrqVersion(drq().id, 0);
    expect(codes()).toEqual(['copied']);
    expect(card()).not.toContain('data-drq-compare');
    expect(reopened()).not.toContain('Nobody at the harbour');
  });

  it('an article an earlier develop build saved is left out when the chat is read, and when it is written', async () => {
    await started();
    const old = JSON.parse(JSON.stringify(chat()));
    Object.assign(old.turns.find((t: { drq?: unknown }) => t.drq).drq, { articles: NEWS.articles, url: 'https://news.example.com' });
    expect(JSON.stringify(readChat(old))).not.toMatch(/Commuters|example\.com/);
    const kept = memoryStorage();
    void localChatStorage(kept, PAPER_CHATS_KEY, createMemoryPictureStore()).save([old]);
    expect(kept.getItem(PAPER_CHATS_KEY)).toContain('Harbour Daily');
    expect(kept.getItem(PAPER_CHATS_KEY)).not.toMatch(/Commuters|example\.com/);
  });

  it('refuses with a reason: Paper 1, a read-only paper, nothing to plan from', () => {
    setup([], 'paper1');
    expect(startDrqPlan(NEWS)).toMatchObject({ ok: false, reason: 'paper1' });
    setup([]);
    expect(startDrqPlan({ text: ' ' })).toMatchObject({ ok: false, reason: 'empty' });
    useWorksheetStore.setState({ readOnly: true });
    expect(startDrqPlan(NEWS)).toMatchObject({ ok: false, reason: 'readOnly' });
    useWorksheetStore.setState({ readOnly: false });
  });
});
