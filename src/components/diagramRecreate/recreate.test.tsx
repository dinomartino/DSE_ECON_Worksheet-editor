import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PRESETS } from '@/ai/providers';
import { emptySpec } from '@/diagramGen/schema';
import type { DiagramSpec } from '@/diagramGen/types';
import { findFigureBlock } from '@/model/edits';
import { createImageBlock, createMcqQuestion, createParagraphBlock, createWorksheet } from '@/model/factories';
import type { BiText, DiagramBlock, McqQuestion, Worksheet } from '@/model/types';
import { scriptedClient } from '@/translate/testKit';
import { RECREATE_MESSAGES } from './messages';

// A server render reads zustand's initial state and the settings' defaults; read the live ones so setState shows.
vi.mock('@/store/worksheetStore', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/store/worksheetStore')>();
  const store = real.useWorksheetStore;
  const live = <T,>(select: (s: ReturnType<typeof store.getState>) => T): T => select(store.getState());
  return { ...real, useWorksheetStore: Object.assign(live, store) };
});
vi.mock('@/components/diagramRecreate/recreateStore', async (importOriginal) => {
  const real = await importOriginal<typeof import('./recreateStore')>();
  const store = real.useRecreate;
  const live = <T,>(select: (s: ReturnType<typeof store.getState>) => T): T => select(store.getState());
  return { ...real, useRecreate: Object.assign(live, store) };
});
vi.mock('@/questionStudio/trial', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/questionStudio/trial')>();
  return { ...real, useStudioTrial: () => real.studioTrialOn() };
});

const { useWorksheetStore } = await import('@/store/worksheetStore');
const { setStudioTrial } = await import('@/questionStudio/trial');
const { RecreateBarButtons } = await import('./RecreateButtons');
const { RecreateDialog } = await import('./RecreateDialog');
const { setRecreateEnv, useRecreate } = await import('./recreateStore');
const { issueText } = await import('./RecreateDialog');
const { keepPagePicture, pagePictureOf } = await import('./pagePictures');
const { createMemoryPictureStore } = await import('@/components/studio/chat/chatPictures');
const { buildCommands } = await import('@/components/editor/commands');
const { recreateVerb } = await import('@/assist/verbs/recreate');

/**
 * ✦ Recreate as diagram's doors and dialog (k-0670), on an invented picture with stubbed AI
 * replies: hidden outside develop builds, a proposal before anything changes, Accept as one
 * undo step, Restore picture, and the plain word when a picture stays a picture.
 */

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==';
const bi = (en: string): BiText => ({ en: [{ text: en }], zh: [] });
const TINY = 'data:image/jpeg;base64,/9j/AA==';

function spec(): DiagramSpec {
  const s = emptySpec('curves');
  s.xAxis = { en: 'Quantity', zh: '' };
  s.yAxis = { en: 'Price', zh: '' };
  s.curves = [
    { id: 'd', role: 'demand', slope: 'normal', place: 'mid', label: 'D', through: [] },
    { id: 's', role: 'supply', slope: 'normal', place: 'mid', label: 'S', through: [] },
  ];
  s.points = [{ a: 'd', b: 's', name: 'E', xTick: 'Q_0', yTick: 'P_0' }] as never;
  return s;
}
const DRAWN = JSON.stringify({ ...spec(), seen: ['Price', 'Quantity', 'D', 'S', 'E', 'P_0', 'Q_0'], drawable: 'yes', arrows: false, what: { en: 'supply and demand', zh: '供求圖' } });
const PHOTO = JSON.stringify({ ...emptySpec('none'), seen: [], drawable: 'photo', arrows: false, what: { en: 'a photograph of a shop', zh: '商店照片' } });

function paper(): { ws: Worksheet; q: McqQuestion; picture: ReturnType<typeof createImageBlock> } {
  const picture = { ...createImageBlock(PNG, 300, 200), pictureWords: ['Price', 'D', 'S', 'E', 'P0', 'Q0', 'Quantity'] };
  const q = { ...createMcqQuestion(), blocks: [createParagraphBlock(bi('The diagram shows the market for rice.')), picture] };
  return { ws: { ...createWorksheet(), questions: [q] }, q, picture };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const env = (replies: string[]) => {
  const client = scriptedClient(replies);
  setRecreateEnv({ resolve: async () => ({ ok: true, deps: { client, preset: PRESETS.mentor } }) });
  return client;
};

beforeEach(() => {
  setStudioTrial(true);
});
afterEach(() => {
  setRecreateEnv(null);
  useRecreate.getState().discard();
});

describe('hidden outside develop builds (k-0666 rule)', () => {
  it('is off in a release build and in a build made from main', async () => {
    for (const [name, value] of [['NEXT_PUBLIC_RELEASE_BUILD', '1'], ['NEXT_PUBLIC_BUILD_BRANCH', 'main']] as const) {
      vi.stubEnv(name, value);
      vi.resetModules();
      const { RECREATE_AVAILABLE } = await import('@/diagramRecreate/available');
      expect(RECREATE_AVAILABLE).toBe(false);
      vi.unstubAllEnvs();
    }
    vi.resetModules();
    expect((await import('@/diagramRecreate/available')).RECREATE_AVAILABLE).toBe(true);
  });

  it('with the studio switch off there is no button, no dialog, no ⌘K entry and no ✦ AI verb', () => {
    const { ws, picture } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    const ctx = { worksheet: ws, mode: { language: 'en', version: 'teacher' }, scope: { kind: 'all' }, scopeLabel: '' } as never;
    const commands = () => buildCommands({ worksheet: ws, readOnly: false, labelFor: () => undefined }).map((c) => c.id);
    expect(renderToStaticMarkup(<RecreateBarButtons block={picture} />)).toContain(RECREATE_MESSAGES.recreate.en);
    expect(commands()).toContain('more:recreate');
    expect(recreateVerb.available(ctx)).toMatchObject({ count: 1 });
    setStudioTrial(false);
    expect(renderToStaticMarkup(<RecreateBarButtons block={picture} />)).toBe('');
    expect(commands()).not.toContain('more:recreate');
    expect(recreateVerb.available(ctx)).toBeNull();
    useRecreate.getState().start(picture.id);
    expect(renderToStaticMarkup(<RecreateDialog />)).toBe('');
  });
});

describe('a run from the figure bar', () => {
  it('shows the picture and the copy side by side; nothing changes until Replace, which is one undo step', async () => {
    const { ws, picture } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    const client = env([DRAWN]);
    useRecreate.getState().start(picture.id);
    expect(useRecreate.getState().state.phase).toBe('running');
    await settle();
    const state = useRecreate.getState().state;
    expect(state.phase).toBe('proposal');
    expect(client.requests[0]).toMatchObject({ feature: 'diagram.recreate', images: [{ dataUrl: PNG }] });
    expect(JSON.parse(client.requests[0].turns[0].content)).toMatchObject({ pictureWords: picture.pictureWords, question: expect.stringContaining('market for rice') });
    expect(useWorksheetStore.getState().worksheet).toBe(ws);
    const html = renderToStaticMarkup(<RecreateDialog />);
    expect(html).toContain(RECREATE_MESSAGES.accept.en);
    expect(html).toContain(RECREATE_MESSAGES.allGood.en);
    expect(html).toContain('<svg');

    const history = useWorksheetStore.getState().past.length;
    useRecreate.getState().accept();
    const after = useWorksheetStore.getState();
    expect(after.past.length).toBe(history + 1);
    const placed = after.worksheet.questions[0].blocks[1] as DiagramBlock;
    expect(placed).toMatchObject({ kind: 'diagram', widthPx: 300, fromPicture: picture });
    expect(useRecreate.getState().state.phase).toBe('idle');

    // The diagram's figure bar offers the picture back.
    expect(renderToStaticMarkup(<RecreateBarButtons block={placed} />)).toContain(RECREATE_MESSAGES.restore.en);
    expect(useRecreate.getState().restore(placed.id)).toBe(true);
    expect(findFigureBlock(useWorksheetStore.getState().worksheet, picture.id)).toEqual(picture);
    useWorksheetStore.getState().undo();
    expect(findFigureBlock(useWorksheetStore.getState().worksheet, placed.id)?.kind).toBe('diagram');
  });

  it('Replace and edit opens the diagram editor on the new diagram', async () => {
    const { ws, picture } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    env([DRAWN]);
    useRecreate.getState().start(picture.id);
    await settle();
    useRecreate.getState().accept(true);
    const opened = useRecreate.getState().openCanvas;
    expect(findFigureBlock(useWorksheetStore.getState().worksheet, opened!.blockId)?.kind).toBe('diagram');
  });

  it('says plainly when the picture stays a picture, and changes nothing', async () => {
    const { ws, picture } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    env([PHOTO]);
    useRecreate.getState().start(picture.id);
    await settle();
    expect(useRecreate.getState().state.phase).toBe('notDrawn');
    const html = renderToStaticMarkup(<RecreateDialog />);
    expect(html).toContain(RECREATE_MESSAGES.notPhoto.en);
    expect(html).toContain('a photograph of a shop');
    expect(useWorksheetStore.getState().worksheet).toBe(ws);
  });

  it('drops the proposal when the picture changed while the AI worked', async () => {
    const { ws, q, picture } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const client = scriptedClient([DRAWN]);
    setRecreateEnv({ resolve: async () => (await gate, { ok: true, deps: { client, preset: PRESETS.mentor } }) });
    useRecreate.getState().start(picture.id);
    useWorksheetStore.getState().updateQuestion(q.id, { blocks: [q.blocks[0], { ...picture, widthPx: 120 }] } as Partial<McqQuestion>);
    release();
    await settle();
    expect(useRecreate.getState().state.phase).toBe('stale');
    expect(renderToStaticMarkup(<RecreateDialog />)).toContain(RECREATE_MESSAGES.stale.en);
  });

  it('tells a teacher whose AI cannot read pictures, without sending', async () => {
    const { ws, picture } = paper();
    useWorksheetStore.getState().replaceWorksheet(ws);
    const client = scriptedClient([DRAWN]);
    setRecreateEnv({ resolve: async () => ({ ok: true, deps: { client, preset: PRESETS.ollama } }) });
    useRecreate.getState().start(picture.id);
    await settle();
    expect(useRecreate.getState().state.phase).toBe('noVision');
    expect(client.requests).toHaveLength(0);
  });
});

describe('the PDF’s lines and the whole page (k-0670b)', () => {
  it('sends the page second and says so; names a line the copy left out, in English and 中文', async () => {
    const { ws, q, picture } = paper();
    // The file drew a third slanted line the reply's supply and demand do not have.
    const lines = [{ d: [100, 50, 100, 700, 950, 700] }, { d: [150, 100, 850, 650] }, { d: [150, 650, 850, 100] }, { d: [100, 700, 500, 120] }];
    const block = { ...picture, pictureLines: lines, pagePicture: 'page-1' };
    useWorksheetStore.getState().replaceWorksheet({ ...ws, questions: [{ ...q, blocks: [q.blocks[0], block] }] });
    const client = scriptedClient([DRAWN, DRAWN]);
    const pages: string[] = [];
    setRecreateEnv({
      resolve: async () => ({ ok: true, deps: { client, preset: PRESETS.mentor } }),
      page: async (key) => (pages.push(key), TINY),
    });
    useRecreate.getState().start(block.id);
    await settle();
    const state = useRecreate.getState().state;
    if (state.phase !== 'proposal') throw new Error(state.phase);
    expect(pages).toEqual(['page-1']);
    expect(client.requests[0].images).toEqual([{ dataUrl: PNG }, { dataUrl: TINY }]);
    expect(JSON.parse(client.requests[0].turns[0].content)).toMatchObject({ pictureLines: expect.stringContaining('3 lines'), page: expect.stringContaining('context only') });
    // Still missing after the one repair: drawn, failed, the line named.
    expect(state.outcome).toMatchObject({ status: 'failed', lines: { state: 'checked', lines: 3 } });
    const missing = state.outcome.issues.find((i) => i.code === 'recreate.lineMissing')!;
    const html = renderToStaticMarkup(<RecreateDialog />);
    expect(html).toContain(RECREATE_MESSAGES.pageSent.en);
    expect(html).toContain(RECREATE_MESSAGES.linesChecked.en('3'));
    const m = (side: 'en' | 'zh') => Object.fromEntries(Object.entries(RECREATE_MESSAGES).map(([k, v]) => [k, v[side]])) as never;
    expect(issueText(missing, m('en'), 'en')).toBe(RECREATE_MESSAGES.lineMissing.en('a straight line rising from the origin'));
    expect(issueText(missing, m('zh'), 'zh')).toBe(RECREATE_MESSAGES.lineMissing.zh('一條由原點出發、上升的直線'));
  });

  it('a page no longer kept goes unsent, and the dialog says so; a picture with no lines says why they were not checked', async () => {
    const { ws, q, picture } = paper();
    const block = { ...picture, pagePicture: 'gone' };
    useWorksheetStore.getState().replaceWorksheet({ ...ws, questions: [{ ...q, blocks: [q.blocks[0], block] }] });
    const client = scriptedClient([DRAWN]);
    setRecreateEnv({ resolve: async () => ({ ok: true, deps: { client, preset: PRESETS.mentor } }), page: async () => undefined });
    useRecreate.getState().start(block.id);
    await settle();
    expect(client.requests[0].images).toEqual([{ dataUrl: PNG }]);
    const html = renderToStaticMarkup(<RecreateDialog />);
    expect(html).toContain(RECREATE_MESSAGES.pageGone.en);
    expect(html).toContain(RECREATE_MESSAGES.linesNotPdf.en);
  });

  it('keeps a page once, by its own fingerprint, and gives it back', async () => {
    const store = createMemoryPictureStore();
    const blob = new Blob(['a page'], { type: 'image/jpeg' });
    const key = await keepPagePicture(blob, store);
    expect(key).toBeTruthy();
    expect(await keepPagePicture(new Blob(['a page'], { type: 'image/jpeg' }), store)).toBe(key);
    expect(store.rows.size).toBe(1);
    expect(await pagePictureOf(key!, store)).toMatch(/^data:image\/jpeg;base64,/);
    expect(await pagePictureOf('missing', store)).toBeUndefined();
  });
});

describe('round 3 (k-0670c): screened pictures, Replace only when clean', () => {
  it('says a page-turn arrow is no diagram without sending it; Try anyway sends it', async () => {
    const { ws, q, picture } = paper();
    const block = { ...picture, pictureWords: ['Go on to the next page'], pictureLines: [], pictureSizePt: { w: 128, h: 41 } };
    useWorksheetStore.getState().replaceWorksheet({ ...ws, questions: [{ ...q, blocks: [q.blocks[0], block] }] });
    const client = env([PHOTO]);
    useRecreate.getState().start(block.id);
    await settle();
    expect(useRecreate.getState().state).toMatchObject({ phase: 'screened', reason: 'furniture' });
    expect(client.requests).toHaveLength(0);
    const html = renderToStaticMarkup(<RecreateDialog />);
    expect(html).toContain(RECREATE_MESSAGES.screenFurniture.en);
    expect(html).toContain(RECREATE_MESSAGES.tryAnyway.en);
    useRecreate.getState().tryAnyway();
    await settle();
    expect(client.requests).toHaveLength(1);
    expect(useRecreate.getState().state.phase).toBe('notDrawn');
  });

  it('a copy with something left to check offers only Replace and edit, and says when there was nothing to check against', async () => {
    const { ws, q, picture } = paper();
    // A scan's picture: no words or lines from the file.
    const block = { ...picture, pictureWords: [] };
    useWorksheetStore.getState().replaceWorksheet({ ...ws, questions: [{ ...q, blocks: [q.blocks[0], block] }] });
    const added = JSON.stringify({ ...spec(), seen: ['Price', 'Quantity', 'D', 'S'], drawable: 'yes', arrows: [], what: { en: 'supply and demand', zh: '供求圖' } });
    env([added]);
    useRecreate.getState().start(block.id);
    await settle();
    const state = useRecreate.getState().state;
    if (state.phase !== 'proposal') throw new Error(state.phase);
    expect(state.outcome.status).toBe('look');
    const html = renderToStaticMarkup(<RecreateDialog />);
    expect(html).toContain(RECREATE_MESSAGES.acceptEdit.en);
    expect(html).not.toContain(`>${RECREATE_MESSAGES.accept.en}<`);
    expect(html).toContain(RECREATE_MESSAGES.lookNote.en);
    expect(html).toContain(RECREATE_MESSAGES.nothingToCheck.en);
  });
});

