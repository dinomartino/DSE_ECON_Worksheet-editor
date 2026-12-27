import { beforeEach, describe, expect, it } from 'vitest';
import { creditsFor } from '@/ai/credits';
import { presetFor, THINKING_ROOM } from '@/ai/providers';
import type { AiClient, CompletionRequest, CompletionResult, DecideRequest, DecideResult } from '@/ai/types';
import { computeNumbering } from '@/model/numbering';
import { createWorksheetFrom } from '@/model/newWorksheet';
import { studioDraft } from '@/questionStudio/fixtures';
import { useWorksheetStore } from '@/store/worksheetStore';
import { ghostsOf, withGhosts } from '../panel/ghosts';
import type { Chat, ChatDraft } from '../chat/chatTypes';
import { numberOfDraft, paperList } from './paperList';
import { contextOf, PAPER, WITH_DRAFTS } from './phrasings';
import { numContext, reader, targetsIn } from './read';
import { buildPlanRead, candidatesOf, numbersLine, routePlanRead } from './readJev';
import { buildIntentRequest, INTENT_SCHEMA, INTENT_TASK_MARKER, intentSystemPrompt, parseIntent } from './readMain';
import { readRules, type NumContext } from './rules';
import type { ReadContext } from './types';

/** k-0876 step 3: the read's engine pieces, with no live call (`intentPlan.test.ts` has the recorded phrasings). */

const preset = presetFor('mentor')!;
const signal = () => new AbortController().signal;

/** The rules' context (by printed number) for a contract context. */
const num = (ctx: ReadContext): NumContext => numContext(ctx);

const jevAnswer = (choice: string, probs: Record<string, number>, nouls: Record<string, number>): DecideResult => ({
  model: 'jev-1.14.0',
  fallback: false,
  ms: 300,
  charged: 0.05,
  answers: {
    intent: { type: 'choice', choice, confidence: probs[choice], probabilities: probs },
    all: { type: 'noul', noul: nouls.all ?? 0.02 },
    missing: { type: 'noul', noul: nouls.missing ?? 0.02 },
    harder: { type: 'noul', noul: nouls.harder ?? 0.02 },
    easier: { type: 'noul', noul: nouls.easier ?? 0.02 },
    ...Object.fromEntries(Object.entries(nouls).filter(([k]) => /^q\d+$|^part_/.test(k)).map(([k, v]) => [k, { type: 'noul' as const, noul: v }])),
  },
});

/** Jev's answers with every candidate asked about (unnamed ones low). */
function jevFor(text: string, ctx: NumContext, choice: string, probs: Record<string, number>, nouls: Record<string, number> = {}): DecideResult {
  const all = Object.fromEntries(candidatesOf(text, ctx).map((n) => [`q${n}`, 0.02]));
  return jevAnswer(choice, probs, { ...all, ...nouls });
}

describe('the paper in one number space (k-0876)', () => {
  const store = () => useWorksheetStore.getState();
  beforeEach(() => {
    store().replaceWorksheet(createWorksheetFrom({ documentType: 'classroom', seedSample: false }));
    for (let i = 0; i < 3; i += 1) store().addQuestion('mcq');
    store().addQuestion('structured');
  });

  it('every question by the number it prints as, MC or LQ, empty or not', () => {
    const items = paperList(store().worksheet);
    expect(items.map((i) => [i.target.number, i.mc, i.empty])).toEqual([
      ['1', true, true],
      ['2', true, true],
      ['3', true, true],
      ['4', false, true],
    ]);
    expect(items.every((i) => i.target.kind === 'question')).toBe(true);
    expect(items[0].target).toMatchObject({ questionId: computeNumbering(store().worksheet).questions[0].question.id });
  });

  it('drafts on the page under the numbers they would print as; one being written is not offered', () => {
    const request = { keyPoint: 'C.ped', points: [], examples: [], strict: false, count: 1, level: 'same', shape: 'any', sides: ['en'], note: '' } as const;
    const draft = (id: string, no: number): ChatDraft => ({ id, no, entry: { draft: studioDraft(`s-${id}`), request }, older: [], state: 'open', turnId: 't' });
    const chat: Chat = { v: 1, id: 'c', createdAt: 'a', updatedAt: 'a', refs: [], turns: [], drafts: [draft('a', 1), draft('b', 2)], picks: [], settings: { count: 1, level: 'same', language: 'en' }, lastText: '' };
    // Placed where Accept would put them: after the insert anchor, here the last question.
    const shown = withGhosts(store().worksheet, ghostsOf(chat, undefined), computeNumbering(store().worksheet).questions.at(-1)!.question.id);
    const items = paperList(shown);
    expect(items).toHaveLength(6);
    expect(items.slice(4).map((i) => [i.target, i.empty])).toEqual([
      [{ kind: 'draft', draftId: 'a', number: '5' }, false],
      [{ kind: 'draft', draftId: 'b', number: '6' }, false],
    ]);
    expect(items[4].text.length).toBeGreaterThan(0);
    expect(items[4].text.length).toBeLessThanOrEqual(80);
    expect(numberOfDraft(items, 'b')).toBe('6');
  });
});

describe('Jev\'s read, widened (k-0876)', () => {
  it('asks about a short list of candidates, never the whole paper', () => {
    const items = Array.from({ length: 40 }, (_, i) => ({ ...PAPER[0], target: { kind: 'question' as const, questionId: `q${i + 1}`, number: String(i + 1) } }));
    const ctx = num(contextOf('make Q12 and Q30 harder', items, { attached: [3], focus: [7] }));
    const req = buildPlanRead('make Q12 and Q30 harder', ctx, signal());
    expect(Object.keys(req.questions).filter((k) => /^q\d+$/.test(k))).toEqual(['q12', 'q30', 'q3', 'q7']);
    expect(req.feature).toBe('studio.read');
    expect((req.state as { numbersOnPage: string }).numbersOnPage).toBe('1–40');
    expect(numbersLine([1, 2, 3, 5, 7, 8])).toBe('1–3, 5, 7–8');
  });

  it('a change Jev is sure of: a plan card (never sure), Not that from its other readings', () => {
    const text = 'the pie one reads oddly';
    const ctx = num(contextOf(text, PAPER, { focus: [2] }));
    const r = routePlanRead(jevFor(text, ctx, 'change', { change: 0.8, explanation: 0.17, answer: 0.03 }, { q2: 0.95, part_explanation: 0.9 }), text, ctx, readRules(text, ctx));
    expect(r).toMatchObject({ plan: { kind: 'change', targets: [2], parts: ['explanation'] }, sure: false, by: 'jev' });
    expect(r!.others.map((o) => o.kind)).toEqual(['explanation']);
  });

  it('several questions named: a rewrite; a half-named one: a question back with each', () => {
    const text = 'tidy up those two';
    const ctx = num(contextOf(text, WITH_DRAFTS));
    expect(routePlanRead(jevFor(text, ctx, 'change', { change: 0.9 }, { q6: 0.9, q7: 0.9 }), text, ctx, readRules(text, ctx))?.plan).toMatchObject({ kind: 'rewrite', targets: [6, 7] });
    const back = routePlanRead(jevFor(text, ctx, 'change', { change: 0.9 }, { q6: 0.9, q7: 0.5 }), text, ctx, readRules(text, ctx));
    expect(back?.plan).toBeUndefined();
    expect(back?.others.map((o) => `${o.kind}:${o.targets}`)).toEqual(['change:6', 'change:7', 'rewrite:6,7']);
  });

  it('new: a plan with the rules\' count and kind; one more like a question needs Jev at 0.85', () => {
    const text = 'now three on tariffs, MC';
    const ctx = num(contextOf(text, PAPER));
    expect(routePlanRead(jevFor(text, ctx, 'new', { new: 0.9 }), text, ctx, readRules(text, ctx))?.plan).toMatchObject({ kind: 'new', qkind: 'mc' });
    // "The third question" (u-n9ez: an ordinal names a question only with a question word; a bare "the third one" is no page number).
    const like = 'same idea as the third question please';
    expect(candidatesOf('same idea as the third one please', ctx)).not.toContain(3);
    expect(routePlanRead(jevFor(like, ctx, 'like', { like: 0.8, change: 0.2 }, { q3: 0.9 }), like, ctx, readRules(like, ctx))).toBeUndefined();
    expect(routePlanRead(jevFor(like, ctx, 'like', { like: 0.9 }, { q3: 0.9 }), like, ctx, readRules(like, ctx))?.plan).toMatchObject({ kind: 'new', like: 3 });
  });

  it('in doubt (a low intent, a missing answer, Mentor\'s fallback model): the main read decides', () => {
    const text = 'hmm';
    const ctx = num(contextOf(text, PAPER, { focus: [2] }));
    expect(routePlanRead(jevFor(text, ctx, 'change', { change: 0.6 }), text, ctx, readRules(text, ctx))).toBeUndefined();
    expect(routePlanRead({ ...jevFor(text, ctx, 'change', { change: 0.9 }), fallback: true }, text, ctx, readRules(text, ctx))).toBeUndefined();
    const partial = jevFor(text, ctx, 'change', { change: 0.9 });
    delete partial.answers.q2;
    expect(routePlanRead(partial, text, ctx, readRules(text, ctx))).toBeUndefined();
  });

  it('a number not on the page: a question back, never a guess', () => {
    const text = 'Q45 needs work';
    const ctx = num(contextOf(text, PAPER));
    const r = routePlanRead(jevFor(text, ctx, 'change', { change: 0.9 }, { missing: 0.9 }), text, ctx, readRules(text, ctx));
    expect(r?.plan).toBeUndefined();
    expect(r?.others.length).toBeGreaterThan(0);
  });
});

describe('the main model\'s intent-only read (k-0876)', () => {
  it('sends the paper list, the chips and the focus, and no syllabus, examples or pictures', () => {
    const req = buildIntentRequest('make it harder', num(contextOf('make it harder', WITH_DRAFTS, { attached: [3], hint: 4, focus: [6] })), preset, signal());
    expect(req.system.startsWith(INTENT_TASK_MARKER)).toBe(true);
    expect(req.feature).toBe('studio.pick');
    expect(req.images).toBeUndefined();
    const payload = JSON.parse(req.turns[0].content) as Record<string, unknown>;
    expect(Object.keys(payload).sort()).toEqual(['attached', 'focus', 'questions', 'request', 'selected', 'task']);
    expect((payload.questions as unknown[]).length).toBe(8);
    expect(JSON.stringify(payload)).not.toMatch(/syllabus|keyPoints/);
  });

  it('leaves a Claude key room to think before its short answer; Gemini keeps its limit (k-0992)', () => {
    const ask = (id: 'anthropic' | 'gemini') => buildIntentRequest('make it harder', num(contextOf('make it harder', PAPER)), presetFor(id), signal()).maxOutputTokens;
    expect(ask('anthropic')).toBe(400 + THINKING_ROOM);
    expect(ask('gemini')).toBe(1024);
  });

  it('reads a plan, checked against the page', () => {
    const ctx = num(contextOf('', PAPER));
    const reply = (x: Record<string, unknown>) => JSON.stringify({ kind: 'change', targets: [3], like: 0, count: 0, qkind: 'auto', how: 'harder', parts: [], others: [], ...x });
    expect(parseIntent(reply({}), ctx)).toMatchObject({ plan: { kind: 'change', targets: [3], how: 'harder' }, sure: false, by: 'main' });
    expect(parseIntent(reply({ how: 'focus' }), ctx)?.plan?.how).toBe('focus');
    expect(parseIntent(reply({ targets: [3, 4] }), ctx)?.plan?.kind).toBe('rewrite');
    // A number not on the page: no plan; the readings offered stand.
    expect(parseIntent(reply({ targets: [9], others: [{ kind: 'change', targets: [4], like: 0 }] }), ctx)).toMatchObject({ others: [{ kind: 'change', targets: [4] }] });
    expect(parseIntent(reply({ targets: [9] }), ctx)?.plan).toBeUndefined();
    // A new explanation of a long question doesn't hold.
    expect(parseIntent(reply({ kind: 'explanation', targets: [5] }), ctx)?.plan).toBeUndefined();
    expect(parseIntent(reply({ kind: 'new', targets: [], like: 3, count: 2, qkind: 'lq' }), ctx)?.plan).toMatchObject({ kind: 'new', like: 3, count: 2, qkind: 'lq' });
    expect(parseIntent(reply({ kind: 'new', qkind: 'lq' }), { ...ctx, paper1: true })?.plan?.qkind).toBe('mc');
    expect(parseIntent('{"kind":"unclear","targets":[],"like":0,"count":0,"qkind":"auto","how":"change","parts":[],"others":[{"kind":"change","targets":[2],"like":0},{"kind":"answer","targets":[2],"like":0}]}', ctx)).toMatchObject({ others: [{ kind: 'change' }, { kind: 'answer' }] });
    expect(parseIntent('not json', ctx)).toBeUndefined();
  });
});

describe('reader.read: rules, then Jev, then the main read (k-0876)', () => {
  const calls = { decide: 0, complete: 0 };
  const reply = (text: string): CompletionResult => ({ text, finish: 'stop', ms: 900, model: 'gemini-4-hydrogen', usage: { input: 1800, output: 90, thinking: 0 }, charged: 2.2 }) as unknown as CompletionResult;
  const client = (opts: { decide?: (r: DecideRequest) => Promise<DecideResult | null>; complete?: (r: CompletionRequest) => Promise<CompletionResult> }): AiClient =>
    ({
      ...(opts.decide ? { decide: async (r: DecideRequest) => (calls.decide++, opts.decide!(r)) } : {}),
      complete: async (r: CompletionRequest) => (calls.complete++, opts.complete ? opts.complete(r) : reply('{"kind":"unclear","targets":[],"like":0,"count":0,"qkind":"auto","how":"change","parts":[],"others":[]}')),
    }) as unknown as AiClient;
  const mainNew = async () => reply('{"kind":"new","targets":[],"like":0,"count":0,"qkind":"auto","how":"change","parts":[],"others":[]}');
  beforeEach(() => {
    calls.decide = 0;
    calls.complete = 0;
  });

  it('sure by the rules: nothing is asked, nothing spent', async () => {
    const out = await reader.read(contextOf('make Q3 harder', PAPER), { client: client({ decide: async () => null }), preset, jev: true }, signal());
    expect(out).toMatchObject({ route: 'plan', plan: { kind: 'change', target: { number: '3' } }, by: 'rules' });
    expect(calls).toEqual({ decide: 0, complete: 0 });
  });

  it('on Mentor: Jev reads it; sure enough, no main read', async () => {
    const text = 'the pie one reads oddly';
    const ctx = contextOf(text, PAPER, { focus: [2] });
    const out = await reader.read(ctx, { client: client({ decide: async () => jevFor(text, num(ctx), 'change', { change: 0.9 }, { q2: 0.9 }) }), preset, jev: true }, signal());
    expect(out).toMatchObject({ route: 'plan', plan: { kind: 'change', target: PAPER[1].target }, by: 'jev' });
    expect(calls).toEqual({ decide: 1, complete: 0 });
  });

  it('Jev in doubt, failing, or not on Mentor credits: the main read', async () => {
    const text = 'price elasticity of supply';
    const ctx = contextOf(text, PAPER);
    const doubt = await reader.read(ctx, { client: client({ decide: async () => jevFor(text, num(ctx), 'new', { new: 0.5 }), complete: mainNew }), preset, jev: true }, signal());
    expect(doubt).toMatchObject({ route: 'plan', plan: { kind: 'new', qtype: 'mc', count: 1 }, by: 'main' });
    const failing = await reader.read(ctx, { client: client({ decide: async () => Promise.reject(new Error('down')), complete: mainNew }), preset, jev: true }, signal());
    expect(failing.by).toBe('main');
    calls.decide = 0;
    const own = await reader.read(ctx, { client: client({ decide: async () => null, complete: mainNew }), preset, jev: false }, signal());
    expect(own.by).toBe('main');
    expect(calls.decide).toBe(0);
  });

  it('a new plan from a read keeps the count and marks the words said', async () => {
    const text = 'two 8-mark ones on tariffs';
    const out = await reader.read(contextOf(text, PAPER, { lqHint: true }), { client: client({ complete: mainNew }), preset, jev: false }, signal());
    expect(out).toMatchObject({ route: 'plan', plan: { kind: 'new', qtype: 'lq', count: 2, marks: 8 } });
  });

  describe('the type the words name (k-1137)', () => {
    const says = (qkind: string) => async () => reply(JSON.stringify({ kind: 'new', targets: [], like: 0, count: 0, qkind, how: 'change', parts: [], others: [] }));
    const read = (text: string, qkind: string, over: Parameters<typeof contextOf>[2] = {}) => reader.read(contextOf(text, PAPER, over), { client: client({ complete: says(qkind) }), preset, jev: false }, signal());

    it('wins over the AI read, both ways', async () => {
      // In view: Q2, so the words alone are not sure and the model reads them.
      expect(await read('the output of a firm at P = MC, long question', 'mc', { focus: [2] })).toMatchObject({ plan: { kind: 'new', qtype: 'lq' } });
      expect(await read('the output of a firm there, multiple choice', 'lq', { focus: [2] })).toMatchObject({ plan: { kind: 'new', qtype: 'mc' } });
    });

    it('an "MC" the model took for the question, where the words had marginal cost, does not make it one', async () => {
      const text = 'why does a firm stop where P = MC';
      expect(await read(text, 'mc', { lqHint: true })).toMatchObject({ by: 'main', plan: { kind: 'new', qtype: 'lq' } });
    });

    it('can’t be told: asked at once, no call made, nothing to pay', async () => {
      for (const jev of [true, false]) {
        const deps = { client: client({ decide: async () => null, complete: says('mc') }), preset, jev };
        const ctx = contextOf('write something with MC', PAPER);
        const out = await reader.read(ctx, deps, signal());
        expect(out).toMatchObject({ route: 'ask', choices: [{ kind: 'new', qtype: 'mc' }, { kind: 'new', qtype: 'lq' }] });
        expect(reader.readJob(ctx, deps)).toBeNull();
      }
      expect(calls).toEqual({ decide: 0, complete: 0 });
    });
  });

  describe('a DRQ in other words (k-1037)', () => {
    const text = 'write a question with four sources on tourism, then an essay on two policies, with a 6-mark part';
    const mainSays = (qkind: string) => async () => reply(JSON.stringify({ kind: 'new', targets: [], like: 0, count: 0, qkind, how: 'change', parts: [], others: [] }));
    const read = (said: string, over: Parameters<typeof contextOf>[2], opts: Parameters<typeof client>[0]) => reader.read(contextOf(said, PAPER, over), { client: client(opts), preset, jev: Boolean(opts.decide) }, signal());

    it('the main read names it; a part’s marks are not its total', async () => {
      const out = await read(text, {}, { complete: mainSays('drq') });
      expect(out).toMatchObject({ route: 'plan', by: 'main', plan: { kind: 'new', qtype: 'lq', drq: true, count: 1 } });
      expect(out).not.toHaveProperty('plan.marks');
      expect(await read(text, {}, { complete: mainSays('lq') })).not.toHaveProperty('plan.drq');
    });

    it('so does Jev, when sure enough', async () => {
      const says = (drq: number) => async () => {
        const res = jevFor(text, num(contextOf(text, PAPER)), 'new', { new: 0.95 });
        return { ...res, answers: { ...res.answers, drq: { type: 'noul' as const, noul: drq } } };
      };
      expect(await read(text, {}, { decide: says(0.9) })).toMatchObject({ by: 'jev', plan: { qtype: 'lq', drq: true } });
      expect(await read(text, {}, { decide: says(0.1) })).not.toHaveProperty('plan.drq');
    });

    it('words that say MC win over the read', async () => {
      const out = await read('something on tourism with four sources, MC', { focus: [2] }, { complete: mainSays('drq') });
      expect(out).toMatchObject({ plan: { kind: 'new', qtype: 'mc' } });
      expect(out).not.toHaveProperty('plan.drq');
    });

    it('the AI read is told of the references picked for the message, and only then (u-e05m)', () => {
      const words = 'this but a bit different';
      const plain = buildIntentRequest(words, num(contextOf(words, PAPER)), preset, signal());
      expect(plain.system).not.toContain('"references"');
      expect(JSON.parse(plain.turns[0].content)).not.toHaveProperty('references');
      const picked = buildIntentRequest(words, num({ ...contextOf(words, PAPER), refs: 2 }), preset, signal());
      expect(picked.system).toContain('"references" = how many questions the teacher picked');
      expect(JSON.parse(picked.turns[0].content)).toMatchObject({ references: 2 });
    });

    it('on Paper 1 and in a build without DRQs neither is told of one, and a reply naming one is no DRQ', () => {
      const ctx = num(contextOf(text, PAPER));
      const { drq: _drq, ...release } = ctx;
      void _drq;
      expect(ctx.drq).toBe(true);
      expect(JSON.stringify(buildIntentRequest(text, ctx, preset, signal()))).toContain('"drq"');
      expect(buildPlanRead(text, ctx, signal()).questions).toHaveProperty('drq');
      for (const off of [release, { ...ctx, paper1: true }]) {
        const main = buildIntentRequest(text, off, preset, signal());
        expect(main.schema).toBe(INTENT_SCHEMA);
        expect(main.system).toBe(intentSystemPrompt());
        expect(main.system).not.toMatch(/data-response/);
        expect(buildPlanRead(text, off, signal()).questions).not.toHaveProperty('drq');
        const reading = parseIntent('{"kind":"new","targets":[],"like":0,"count":0,"qkind":"drq","how":"change","parts":[],"others":[]}', off);
        expect(reading?.plan).toMatchObject({ kind: 'new' });
        expect(reading?.plan).not.toHaveProperty('drq');
        const jev = jevFor(text, off, 'new', { new: 0.95 });
        const routed = routePlanRead({ ...jev, answers: { ...jev.answers, drq: { type: 'noul', noul: 0.99 } } }, text, off, readRules(text, off));
        expect(routed?.plan).toMatchObject({ kind: 'new' });
        expect(routed?.plan).not.toHaveProperty('drq');
      }
    });
  });

  it('the main read failing rejects (the chat shows Try again); Jev failing never does', async () => {
    const ctx = contextOf('price elasticity of supply', PAPER, { focus: [2] });
    await expect(reader.read(ctx, { client: client({ complete: async () => Promise.reject(new Error('down')) }), preset, jev: false }, signal())).rejects.toMatchObject({ name: 'AiError' });
  });

  it('abort rejects with the abort and nothing more is asked', async () => {
    const ac = new AbortController();
    const ctx = contextOf('price elasticity of supply', PAPER);
    const pending = reader.read(ctx, { client: client({ decide: async () => (ac.abort(), null), complete: mainNew }), preset, jev: true }, ac.signal);
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(calls.complete).toBe(0);
    const already = new AbortController();
    already.abort();
    await expect(reader.read(ctx, { client: client({}), preset, jev: true }, already.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('a question back carries every reading and the questions it is unsure between', async () => {
    const out = await reader.read(contextOf('Q2', PAPER), { client: client({}), preset, jev: false }, signal());
    // The main read says unclear with no readings: the rules' own readings are not offered then.
    expect(out.route).toBe('ask');
    const asked = await reader.read(contextOf('make it harder', WITH_DRAFTS, { focus: [6, 7, 8] }), { client: client({ complete: async () => reply('{"kind":"unclear","targets":[],"like":0,"count":0,"qkind":"auto","how":"harder","parts":[],"others":[{"kind":"change","targets":[6],"like":0},{"kind":"change","targets":[7],"like":0}]}') }), preset, jev: false }, signal());
    expect(asked).toMatchObject({ route: 'ask', by: 'main' });
    if (asked.route !== 'ask') return;
    expect(asked.choices.map((c) => targetsIn(c)[0].number)).toEqual(['6', '7']);
    expect(asked.about.map((t) => t.number)).toEqual(['6', '7']);
  });

  it('what a read is expected to cost: under a credit on Jev, a few on the main model; nothing when the rules are sure', () => {
    const ctx = contextOf('the second one is too wordy', WITH_DRAFTS, { focus: [6, 7, 8] });
    const account = {
      rates: { inputPerM: 1170, outputPerM: 5850 },
      models: { default: 'gemini-4-hydrogen', byFeature: { 'studio.read': 'jev-1.14.0' }, rates: { 'gemini-4-hydrogen': { inputPerM: 1170, outputPerM: 5850 }, 'jev-1.14.0': { inputPerM: 32.76, outputPerM: 0 } } },
    } as never;
    const jev = reader.readJob(ctx, { jev: true })!;
    const main = reader.readJob(ctx, { jev: false })!;
    expect(jev.feature).toBe('studio.read');
    expect(main.feature).toBe('studio.pick');
    expect(creditsFor(jev, account)!).toBeLessThan(1);
    expect(creditsFor(main, account)!).toBeGreaterThan(1);
    expect(creditsFor(main, account)!).toBeLessThan(6);
    expect(reader.readJob(contextOf('make Q3 harder', PAPER), { jev: true })).toBeNull();
    expect(reader.readJob(contextOf('', PAPER), { jev: false })).toBeNull();
  });
});
