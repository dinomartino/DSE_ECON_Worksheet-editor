import { describe, expect, it } from 'vitest';
import { presetFor } from '@/ai/providers';
import type { CompletionRequest, ImagePart } from '@/ai/types';
import { createImageBlock } from '@/model/factories';
import { EXAMPLE } from '@/questionStudio/fixtures';
import { MAX_REQUEST_FIGURES } from '@/questionStudio/brief';
import type { SourceQuestion } from '@/questionStudio/types';
import { scriptedClient } from '@/translate/testKit';
import { buildCardRequest, CARD_BATCH, CARD_TASK_MARKER, cardBatches, computerCard, keyPointCode, parseCards, readCards } from './card';
import type { TwinOriginal } from './types';

// Every question here is invented (no HKEAA text in the repo, plan § 6).
const LABEL = 'HKDSE 2015 Paper 1 Q1';
const original = (n: number, over: Partial<SourceQuestion> = {}, keyPoint?: string): TwinOriginal => ({
  id: `own:doc/q${n}`,
  source: { ...EXAMPLE, id: `own:doc/q${n}`, label: `${LABEL} (${n})`, ...over },
  ...(keyPoint ? { keyPoint } : {}),
});
const picture = (n: number): ImagePart => ({ dataUrl: `data:image/png;base64,PIC${n}` });
const gemini = presetFor('gemini');
const live = () => new AbortController().signal;
const payloadOf = (req: CompletionRequest) =>
  JSON.parse(req.turns.at(-1)!.content) as { task: string; questions: Array<Record<string, unknown>>; syllabus: unknown[] };
const card = (n: number, over: Record<string, unknown> = {}) => ({
  n,
  code: 'C.ped',
  concept: { en: 'elasticity from the % changes', zh: '由百分比變動計算彈性' },
  traps: [
    { option: 'A', en: 'divides the wrong way', zh: '除錯方向' },
    { option: 'C', en: 'uses the change, not the % change', zh: '用變動而非百分比變動' },
  ],
  ...over,
});

describe('the card request', () => {
  it('sends each question whole and numbered, its filed key point, the syllabus once; never its label or id', () => {
    const req = buildCardRequest([original(1, {}, 'C.ped'), original(2, {}, 'not-a-code')], gemini, live());
    expect(req.system.startsWith(CARD_TASK_MARKER)).toBe(true);
    expect(req.feature).toBe('studio.pick');
    const payload = payloadOf(req);
    expect(payload.task).toBe('twin-set-cards');
    expect(payload.questions.map((q) => q.n)).toEqual([1, 2]);
    expect(payload.questions[0]).toMatchObject({ stem: { en: EXAMPLE.stem.en, zh: EXAMPLE.stem.zh }, key: 'B', filedUnder: 'C.ped' });
    expect(payload.questions[1]).not.toHaveProperty('filedUnder');
    expect(payload.syllabus.length).toBeGreaterThan(5);
    const sent = JSON.stringify(req);
    for (const word of [LABEL, '2015', 'Paper 1', 'own:doc', EXAMPLE.label]) expect(sent).not.toContain(word);
  });

  it('attaches the questions\' pictures to a model that reads them, and says which are not shown otherwise', () => {
    const pictured = original(1, { hasFigure: true, figures: [picture(1)], figureAt: ['stem'] });
    expect(buildCardRequest([pictured], gemini, live()).images).toHaveLength(1);
    const words = buildCardRequest([pictured], presetFor('deepseek'), live());
    expect(words.images).toBeUndefined();
    expect(payloadOf(words).questions[0]).toMatchObject({ figureNotShown: true });
  });
});

describe('batches', () => {
  it('at most CARD_BATCH questions, and the picture limit, a request', () => {
    const plain = Array.from({ length: CARD_BATCH * 2 + 1 }, (_, i) => original(i));
    expect(cardBatches(plain, true).map((b) => b.length)).toEqual([CARD_BATCH, CARD_BATCH, 1]);
    const pictured = Array.from({ length: 4 }, (_, i) => original(i, { hasFigure: true, figures: [picture(1), picture(2), picture(3)] }));
    const batches = cardBatches(pictured, true);
    expect(batches.map((b) => b.length)).toEqual([2, 2]);
    for (const b of batches) expect(b.reduce((n, o) => n + (o.source.figures?.length ?? 0), 0)).toBeLessThanOrEqual(MAX_REQUEST_FIGURES);
    // No pictures go to a model that cannot read them, so they do not split the batch.
    expect(cardBatches(pictured, false).map((b) => b.length)).toEqual([4]);
  });
});

describe('reading a reply', () => {
  const batch = [original(1, {}, 'C.pes'), original(2), original(3)];

  it('one card per question by n: key point checked against the syllabus, traps by letter, never on the key', () => {
    const reply = JSON.stringify({
      cards: [
        card(1),
        card(2, { code: 'Z.none', traps: [{ option: 'B', en: 'the key itself', zh: '' }, { option: 'd.', en: 'reads it backwards', zh: '' }, { option: 'E', en: 'no such option', zh: '' }] }),
        card(2, { code: 'A.scarcity' }),
      ],
    });
    const cards = parseCards(reply, batch)!;
    expect(cards[0]).toMatchObject({ keyPoint: 'C.ped', by: 'ai', note: '', concept: { en: 'elasticity from the % changes' } });
    expect(cards[0]!.traps.map((t) => t.option)).toEqual([0, 2]);
    // A code that is no key point falls back to the question's own tag (none here); the first card for n wins.
    expect(cards[1]).toMatchObject({ keyPoint: '' });
    expect(cards[1]!.traps).toEqual([{ option: 3, slip: { en: 'reads it backwards', zh: '' } }]);
    expect(cards[2]).toBeUndefined();
    expect(parseCards('{"cards":[{"n":1,"code":"Z.none","concept":{"en":"","zh":""},"traps":[]}]}', batch)![0]).toMatchObject({ keyPoint: 'C.pes' });
    expect(parseCards('not json', batch)).toBeUndefined();
    expect(parseCards('{"other":[]}', batch)).toBeUndefined();
  });

  it('a point code stands for its key point; the computer card keeps the question\'s tag and no concept', () => {
    expect(keyPointCode('C.ped#arc')).toBe('C.ped');
    expect(keyPointCode('C')).toBeUndefined();
    expect(computerCard(original(1, {}, 'C.ped'))).toEqual({ keyPoint: 'C.ped', concept: { en: '', zh: '' }, traps: [], note: '', by: 'computer' });
  });
});

describe('readCards', () => {
  it('reads every batch in turn; a batch that cannot be read twice gets the computer\'s cards and the outcome says why', async () => {
    const originals = Array.from({ length: CARD_BATCH + 2 }, (_, i) => original(i + 1, {}, 'C.ped'));
    const first = JSON.stringify({ cards: Array.from({ length: CARD_BATCH }, (_, i) => card(i + 1)) });
    const client = scriptedClient([first, 'nonsense', 'still nonsense']);
    const out = await readCards(originals, { client, preset: gemini }, live());
    expect(client.requests).toHaveLength(3);
    expect(out.results.map((r) => r.read)).toEqual([...Array(CARD_BATCH).fill(true), false, false]);
    expect(out.results.map((r) => r.id)).toEqual(originals.map((o) => o.id));
    expect(out.results.at(-1)!.card).toMatchObject({ keyPoint: 'C.ped', by: 'computer' });
    expect(out.error?.kind).toBe('badOutput');
    expect(out.usage.requests).toBe(3);
    for (const req of client.requests) expect(JSON.stringify(req)).not.toContain(LABEL);
  });

  it('a failed request stops the reading: the rest get the computer\'s cards with no more requests', async () => {
    const originals = Array.from({ length: CARD_BATCH + 1 }, (_, i) => original(i + 1));
    const client = scriptedClient([new Error('network down')]);
    const out = await readCards(originals, { client, preset: gemini }, live());
    expect(client.requests).toHaveLength(1);
    expect(out.results.every((r) => !r.read)).toBe(true);
    expect(out.error).toBeDefined();
  });

  it('reads the questions\' pictures first, and sends nothing once stopped', async () => {
    const drawn = original(1, { hasFigure: true, figureBlocks: [createImageBlock('data:image/png;base64,AAAA', 200, 120)] });
    let asked = 0;
    const figures = async (list: readonly SourceQuestion[]) => {
      asked += 1;
      return list.map((s) => ({ ...s, figures: [picture(1)], figureAt: ['stem'] }));
    };
    const client = scriptedClient([JSON.stringify({ cards: [card(1)] })]);
    await readCards([drawn], { client, preset: gemini }, live(), figures);
    expect(asked).toBe(1);
    expect(client.requests[0].images).toHaveLength(1);
    const stopped = new AbortController();
    stopped.abort();
    const none = scriptedClient([JSON.stringify({ cards: [card(1)] })]);
    const out = await readCards([original(1)], { client: none, preset: gemini }, stopped.signal);
    expect(none.requests).toHaveLength(0);
    expect(out.results[0].read).toBe(false);
  });
});
