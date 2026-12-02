import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { exportDocxBuffer } from '@/export/docx';
import { TINY_PNG, withFlow } from '@/test/fixtures';
import { PRESETS } from '@/ai/providers';
import { emptySpec } from '@/diagramGen/schema';
import type { DiagramSpec } from '@/diagramGen/types';
import { findFigureBlock } from '@/model/edits';
import { createImageBlock, createMcqQuestion, createParagraphBlock, createPart, createStructuredQuestion, createWorksheet } from '@/model/factories';
import { serializeWorksheet } from '@/model/migrations';
import type { BiText, DiagramBlock, ImageBlock, Worksheet } from '@/model/types';
import { scriptedClient } from '@/translate/testKit';
import { checkWords, labelsOf, printedTexts } from './check';
import { buildPayload, parseReply, recreateJob, RECREATE_SCHEMA } from './prompt';
import { checkReply, recreateDiagram } from './run';
import { acceptRecreation, pictureContext, picturesIn, restorePicture, stampOf } from './target';
import type { RecreateInput } from './types';

/**
 * ✦ Recreate as diagram (k-0670): invented figures and stubbed AI replies only. The real
 * imported figures are measured by hand (`docs/design/recreate-diagram.md` § Evaluation).
 */

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==';
const bi = (en: string): BiText => ({ en: en ? [{ text: en }] : [], zh: [] });

/** An invented demand rise: D shifts to D1, the two equilibria with their ticks. */
function demandRise(): DiagramSpec {
  const spec = emptySpec('curves');
  spec.xAxis = { en: 'Quantity', zh: '' };
  spec.yAxis = { en: 'Price', zh: '' };
  spec.curves = [
    { id: 'd', role: 'demand', slope: 'normal', place: 'mid', label: 'D_0', through: [] },
    { id: 's', role: 'supply', slope: 'normal', place: 'mid', label: 'S', through: [] },
  ];
  spec.shifts = [{ of: 'd', id: 'd1', direction: 'right', size: 'normal', label: 'D_1', through: null } as never];
  spec.points = [
    { a: 'd', b: 's', name: '', xTick: 'Q_0', yTick: 'P_0' },
    { a: 'd1', b: 's', name: '', xTick: 'Q_1', yTick: 'P_1' },
  ] as never;
  return spec;
}

const reply = (spec: DiagramSpec | null, seen: string[], drawable = 'yes', what = { en: 'demand rises', zh: '需求上升' }, arrows = true) =>
  JSON.stringify({ ...(spec ?? emptySpec('none')), seen, drawable, arrows, what });

const SEEN = ['Price', 'Quantity', 'S', 'D_0', 'D_1', 'P_0', 'P_1', 'Q_0', 'Q_1'];

const input = (over: Partial<RecreateInput> = {}): RecreateInput => ({
  image: { dataUrl: PNG },
  pictureWords: ['Price', 'S', 'D0', 'D1', 'P1', 'P0', 'Q0 Q1', 'Quantity'],
  question: 'The diagram shows the market for rice.',
  sides: ['en'],
  placement: 'question',
  widthPx: 320,
  ...over,
});

const gemini = PRESETS.gemini;

describe('the reply', () => {
  it('reads a drawable spec with what was seen, and a picture that cannot be drawn', () => {
    const drawn = parseReply(reply(demandRise(), SEEN))!;
    expect(drawn.reply.drawable).toBe('yes');
    expect(drawn.reply.spec?.kind).toBe('curves');
    expect(drawn.reply.seen).toEqual(SEEN);
    const photo = parseReply(reply(null, [], 'photo', { en: 'a photograph of a market', zh: '街市照片' }))!;
    expect(photo.reply).toMatchObject({ drawable: 'photo', spec: null, what: { en: 'a photograph of a market' } });
    // "yes" with nothing drawn is not a drawing.
    expect(parseReply(reply(null, [], 'yes'))!.reply).toMatchObject({ drawable: 'notSupported', spec: null });
    expect(parseReply('not json')).toBeNull();
  });

  it('asks with diagramGen’s schema plus seen, drawable and what; the PDF’s words go in the payload', () => {
    expect((RECREATE_SCHEMA.required as string[]).slice(-4)).toEqual(['seen', 'drawable', 'arrows', 'what']);
    const payload = buildPayload(input());
    expect(payload).toMatchObject({ task: 'diagram-recreate', placement: 'question', pictureWords: ['Price', 'S', 'D0', 'D1', 'P1', 'P0', 'Q0 Q1', 'Quantity'], picture: 'attached' });
    expect(buildPayload(input({ pictureWords: [] }))).not.toHaveProperty('pictureWords');
    // The estimate counts the picture.
    expect(recreateJob(payload).inputTokens).toBeGreaterThan(recreateJob({ ...payload, pictureWords: [] }).inputTokens - 50);
    expect(recreateJob(payload).feature).toBe('diagram.recreate');
  });
});

describe('the copy against the picture’s words', () => {
  it('prints what the picture prints: subscripts joined, axis titles', () => {
    const checked = checkReply(reply(demandRise(), SEEN), input())!;
    expect(checked.block).not.toBeNull();
    const texts = printedTexts(checked.block!.diagram, 'en');
    expect(texts).toEqual(expect.arrayContaining(['D0', 'D1', 'S', 'Q0', 'Q1', 'P0', 'P1', 'Quantity', 'Price']));
    expect(checked.issues.filter((i) => i.code.startsWith('recreate.'))).toEqual([]);
  });

  it('fails a label the model read but did not draw; looks at one only the file has, or one it added', () => {
    const spec = demandRise();
    spec.points = [spec.points[0]];
    const checked = checkReply(reply(spec, SEEN), input())!;
    const missing = checked.issues.find((i) => i.code === 'recreate.labelMissing');
    expect(missing).toMatchObject({ level: 'error', vars: { names: ['P1', 'Q1'] } });

    const diagram = checkReply(reply(demandRise(), SEEN), input())!.block!.diagram;
    const issues = checkWords(diagram, ['S', 'D0', 'D1', 'P0', 'P1', 'Q0', 'Q1', 'E', 'Price', 'Quantity'], SEEN.filter((s) => s !== 'P_1'), 'en');
    expect(issues).toEqual([expect.objectContaining({ level: 'look', code: 'recreate.labelUnsure', vars: { names: ['E'] } })]);
    const added = checkWords(diagram, [], ['S', 'D_0', 'D_1', 'Q_0', 'Q_1', 'Price', 'Quantity'], 'en');
    expect(added).toEqual([expect.objectContaining({ level: 'look', code: 'recreate.labelExtra', vars: { names: ['P0', 'P1'] } })]);
    const word = checkWords(diagram, ['Output'], SEEN, 'en');
    expect(word).toEqual([expect.objectContaining({ level: 'look', code: 'recreate.wordMissing', vars: { names: ['output'] } })]);
    // Named as the picture prints them: a corner letter stays lower case, a subscript plain.
    expect(checkWords(diagram, [], [...SEEN, 'a', 'Q_{2}'], 'en')[0]).toMatchObject({ code: 'recreate.labelMissing', vars: { names: ['a', 'Q2'] } });
    // A 中文 copy prints its own words: only labels are compared.
    expect(checkWords(diagram, ['Output'], SEEN, 'zh').some((i) => i.code === 'recreate.wordMissing')).toBe(false);
  });

  it('leaves out the shift arrows code adds when the picture draws none', () => {
    const withArrows = checkReply(reply(demandRise(), SEEN), input())!.block!.diagram;
    expect(withArrows.arrows.length).toBeGreaterThan(0);
    const none = checkReply(reply(demandRise(), SEEN, 'yes', undefined, false), input())!.block!.diagram;
    expect(none.arrows).toEqual([]);
    expect(none.curves.length).toBe(withArrows.curves.length);
  });

  it('tells labels from words', () => {
    expect(labelsOf(['Price ($)', 'S1', 'D_{2}', 'Q₃', 'MC', 'LRAS', 'Pc', 'a', 'Quantity', '0', 'Tax'])).toEqual(['S1', 'D2', 'Q3', 'MC', 'LRAS', 'PC', 'A']);
  });
});

describe('the run', () => {
  it('sends the picture once with feature diagram.recreate and proposes the copy at the picture’s width', async () => {
    const client = scriptedClient([reply(demandRise(), SEEN)]);
    const out = await recreateDiagram(input({ widthPx: 300 }), { client, preset: gemini }, new AbortController().signal);
    expect(out.kind).toBe('drawn');
    if (out.kind !== 'drawn') return;
    expect(out.status).toBe('ok');
    expect(out.block.widthPx).toBe(300);
    expect(out.calls).toBe(1);
    expect(client.requests[0]).toMatchObject({ feature: 'diagram.recreate', images: [{ dataUrl: PNG }] });
  });

  it('repairs once when a label is missing and keeps the better reply', async () => {
    const bad = demandRise();
    bad.points = [bad.points[0]];
    const client = scriptedClient([reply(bad, SEEN), reply(demandRise(), SEEN)]);
    const out = await recreateDiagram(input(), { client, preset: gemini }, new AbortController().signal);
    expect(out).toMatchObject({ kind: 'drawn', status: 'ok', calls: 2, repaired: true });
    expect(client.requests[1].turns.at(-1)!.content).toContain('P1, Q1');
    // Still wrong after the repair: drawn, failed, the failure kept for the teacher to see.
    const stubborn = await recreateDiagram(input(), { client: scriptedClient([reply(bad, SEEN)]), preset: gemini }, new AbortController().signal);
    expect(stubborn).toMatchObject({ kind: 'drawn', status: 'failed', repaired: false });
    if (stubborn.kind === 'drawn') expect(stubborn.issues.some((i) => i.level === 'error' && i.code === 'recreate.labelMissing')).toBe(true);
  });

  it('says plainly when the picture is not a diagram it can draw, and never asks twice', async () => {
    const client = scriptedClient([reply(null, ['SALE'], 'photo', { en: 'a photograph of a shop', zh: '商店照片' })]);
    const out = await recreateDiagram(input(), { client, preset: gemini }, new AbortController().signal);
    expect(out).toMatchObject({ kind: 'notDrawable', reply: { drawable: 'photo' }, calls: 1 });
  });

  it('does not send to an AI that cannot read pictures, and passes a failed call on', async () => {
    const client = scriptedClient([reply(demandRise(), SEEN)]);
    expect(await recreateDiagram(input(), { client, preset: PRESETS.ollama }, new AbortController().signal)).toEqual({ kind: 'noVision' });
    expect(client.requests).toHaveLength(0);
    const failing = scriptedClient([new Error('boom')]);
    const out = await recreateDiagram(input(), { client: failing, preset: gemini }, new AbortController().signal);
    expect(out.kind).toBe('error');
  });

  it('checks the copy against the picture, not the question: a letter the question never names stays', () => {
    const spec = demandRise();
    spec.points = [{ ...spec.points[0], name: 'e' }, spec.points[1]] as never;
    const checked = checkReply(reply(spec, [...SEEN, 'e']), input({ question: 'Which of the following raises P1?' }))!;
    expect(printedTexts(checked.block!.diagram, 'en')).toContain('e');
    expect(checked.issues.filter((i) => i.level === 'error')).toEqual([]);
  });
});

// ── The paper ────────────────────────────────────────────────────────────────

function paper(): { ws: Worksheet; stem: ImageBlock; part: ImageBlock } {
  const ws = createWorksheet();
  const mcq = createMcqQuestion();
  const stem = { ...createImageBlock(PNG, 300, 200), pictureWords: ['D0', 'S'] };
  mcq.blocks = [{ ...createParagraphBlock(), text: bi('Refer to the diagram below.') }, stem];
  mcq.options = mcq.options.map((o, i) => ({ ...o, text: bi(`Q${i}`) }));
  mcq.answerIndex = 1;
  const lq = createStructuredQuestion();
  // Other bytes than the stem's, so the Word file tells the two apart.
  const part = createImageBlock(TINY_PNG, 280, 180);
  lq.parts = [{ ...createPart(), blocks: [part] }];
  return { ws: { ...ws, questions: [mcq, lq] }, stem, part };
}

describe('the paper: where the picture is, Accept and Restore', () => {
  it('reads the question around a picture: an MC stem with its options', () => {
    const { ws, stem, part } = paper();
    const ctx = pictureContext(ws, stem.id, 'en')!;
    expect(ctx).toMatchObject({ where: 'stem', placement: 'question', place: { questionNo: 1 } });
    expect(ctx.question).toContain('Refer to the diagram below.');
    expect(ctx.question).toContain('B. Q1');
    expect(pictureContext(ws, part.id, 'en')).toMatchObject({ where: 'part', place: { questionNo: 2, part: '(a)' } });
    expect(picturesIn(ws).map((b) => b.id)).toEqual([stem.id, part.id]);
  });

  it('Accept swaps the picture for the diagram in place, keeps the picture whole; Restore puts it back', async () => {
    const { ws, stem } = paper();
    const out = await recreateDiagram(input(), { client: scriptedClient([reply(demandRise(), SEEN)]), preset: gemini }, new AbortController().signal);
    if (out.kind !== 'drawn') throw new Error(out.kind);
    const stamp = stampOf(ws, stem.id)!;
    const accepted = acceptRecreation(ws, stem.id, stamp, out.block);
    if ('stale' in accepted) throw new Error('stale');
    const placed = findFigureBlock(accepted.worksheet, accepted.blockId) as DiagramBlock;
    expect(placed.kind).toBe('diagram');
    expect(placed.fromPicture).toEqual(stem);
    expect(findFigureBlock(accepted.worksheet, stem.id)).toBeUndefined();
    const q = accepted.worksheet.questions[0];
    expect(q.blocks.map((b) => b.kind)).toEqual(['paragraph', 'diagram']);
    // It saves and reads like any diagram: the picture rides along, nothing else changes.
    expect(JSON.parse(JSON.stringify(serializeWorksheet(accepted.worksheet))).questions[0].blocks[1].fromPicture.src).toBe(PNG);

    const restored = restorePicture(accepted.worksheet, accepted.blockId)!;
    expect(restored.blockId).toBe(stem.id);
    expect(restored.worksheet.questions[0].blocks[1]).toEqual(stem);
    expect(restorePicture(ws, stem.id)).toBeNull();
  });

  it('the kept picture never prints: the Word file holds the diagram, not the picture', async () => {
    const { ws, stem } = paper();
    const out = await recreateDiagram(input(), { client: scriptedClient([reply(demandRise(), SEEN)]), preset: gemini }, new AbortController().signal);
    if (out.kind !== 'drawn') throw new Error(out.kind);
    const accepted = acceptRecreation(ws, stem.id, stampOf(ws, stem.id)!, out.block);
    if ('stale' in accepted) throw new Error('stale');
    const mode = { language: 'en', version: 'teacher' } as const;
    const media = async (w: Worksheet) => {
      const zip = await JSZip.loadAsync(await exportDocxBuffer(withFlow({ ...w }, w.questions), mode));
      return Promise.all(Object.keys(zip.files).filter((f) => f.startsWith('word/media/') && !zip.files[f].dir).map((f) => zip.file(f)!.async('base64')));
    };
    const picture = PNG.split(',')[1];
    expect(await media(ws)).toContain(picture);
    expect(await media(accepted.worksheet)).not.toContain(picture);
  });

  it('refuses a stale Accept: the picture changed while the AI worked', () => {
    const { ws, stem } = paper();
    const stamp = stampOf(ws, stem.id)!;
    const changed: Worksheet = { ...ws, questions: ws.questions.map((q, i) => (i === 0 ? { ...q, blocks: q.blocks.map((b) => (b.id === stem.id ? { ...b, widthPx: 100 } : b)) } : q)) };
    const block = { kind: 'diagram', id: 'new', diagram: checkReply(reply(demandRise(), SEEN), input())!.block!.diagram, widthPx: 300, heightPx: 200, altText: bi('') } as DiagramBlock;
    expect(acceptRecreation(changed, stem.id, stamp, block)).toEqual({ stale: true });
  });
});
