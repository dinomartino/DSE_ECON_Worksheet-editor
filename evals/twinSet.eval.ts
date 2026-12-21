import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'vitest';
import { clearDialectCache, createClient } from '@/ai/client';
import { MENTOR_MODEL, PRESETS, presetFor } from '@/ai/providers';
import type { AiClient, ProviderConfig } from '@/ai/types';
import { EMPTY_CORPUS } from '@/questionStudio/nearCopy';
import type { BiDraft } from '@/generate/types';
import type { SourceQuestion, StudioDeps } from '@/questionStudio/types';
import { readCards } from '@/twins/card';
import { writeTwin } from '@/twins/run';
import type { ConceptCard, TwinOriginal } from '@/twins/types';

/**
 * k-0983 phase 1, live: a Twin set on Mentor dev, as the tab sends it. Invented MC originals only
 * (never HKEAA text): one batched card read, then one twin each, in turn, with a hard credit cap.
 * Per original: the card (key point, concept, traps), the twin, its checks, the near-copy value
 * against the original, the blind solve, credits.
 *
 *   EVAL_MENTOR_API=http://localhost:3124/api/app/v1 EVAL_MENTOR_TOKEN=… EVAL_CAP_CREDITS=95 \
 *   EVAL_OUT=/home/workspace/Outbox/k-0983/live EVAL_COUNT=8 \
 *   npx vitest run --config vitest.eval.config.ts evals/twinSet.eval.ts
 *
 * To finish a run that stopped: EVAL_CARDS=<an earlier EVAL_OUT> reuses its cards (no second read),
 * EVAL_ONLY=q2,q3 writes only those originals, and the summary goes to summary-<EVAL_PART>.json.
 */

const en = (text: string): BiDraft => ({ en: text, zh: '' });
const mc = (n: number, stem: string, options: string[], answerIndex: number, statements: string[] = []): SourceQuestion => ({
  id: `own:live/q${n}`,
  label: `Invented ${n}`,
  stem: en(stem),
  statements: statements.map(en),
  options: options.map(en),
  answerIndex,
  hasFigure: false,
});

// Written for this run (k-0983); none is from a past paper.
const ORIGINALS: SourceQuestion[] = [
  mc(1, 'A bakery cuts the price of a loaf from $20 to $16 and its daily sales rise from 300 to 330 loaves. Over this range, the demand for its loaves is', ['price elastic, so its total revenue rises.', 'price elastic, so its total revenue falls.', 'price inelastic, so its total revenue rises.', 'price inelastic, so its total revenue falls.'], 3),
  mc(2, 'Which of the following would shift the demand curve for cinema tickets to the right?', ['A fall in the price of cinema tickets', 'A fall in the price of video streaming subscriptions', 'A rise in the income of consumers, if cinema tickets are a normal good', 'A rise in the cost of running a cinema'], 2),
  mc(3, 'The government sets a maximum rent below the equilibrium rent in the market for flats. Which of the following is most likely to result?', ['A surplus of flats for rent', 'A shortage of flats for rent', 'A rise in the quantity of flats supplied', 'No change, because the ceiling is not binding'], 1),
  mc(4, 'Mary can either work part-time for $8,000 a month or study a course with a fee of $3,000 a month. If she chooses to study, her opportunity cost per month is', ['$3,000.', '$5,000.', '$8,000.', '$11,000.'], 3),
  mc(5, 'In one hour, Country X can make 10 shirts or 5 radios, and Country Y can make 6 shirts or 2 radios. Which of the following is correct?', ['X has a comparative advantage in shirts.', 'Y has a comparative advantage in radios.', 'X has a comparative advantage in radios.', 'Neither country gains from trade.'], 2),
  mc(6, 'A unit tax of $4 is imposed on sellers of a good. Its price rises from $20 to $23. Which of the following is correct?', ['Buyers bear $3 of the tax per unit.', 'Sellers bear $3 of the tax per unit.', 'Buyers bear the whole tax.', 'The demand for the good is perfectly elastic.'], 0),
  mc(7, 'Which of the following are included in Hong Kong\'s GDP?', ['(1) and (2) only', '(1) and (3) only', '(2) and (3) only', '(1), (2) and (3)'], 0, ['The output of a Japanese-owned factory in Kwun Tong', 'The services of a Hong Kong tutor working in Shenzhen', 'The purchase of a second-hand flat']),
  mc(8, 'The required reserve ratio is 20% and banks keep no excess reserves. If the public deposits an extra $1,000 of cash into banks and holds no more cash, the maximum increase in deposits in the banking system is', ['$200.', '$1,000.', '$4,000.', '$5,000.'], 3),
];

describe.skipIf(!process.env.EVAL_MENTOR_TOKEN)('k-0983 Twin set, live', () => {
  it('reads the cards and writes one twin each within the cap', async () => {
    clearDialectCache();
    const config: ProviderConfig = {
      provider: 'mentor',
      apiKey: process.env.EVAL_MENTOR_TOKEN ?? '',
      model: MENTOR_MODEL,
      baseUrl: process.env.EVAL_MENTOR_API ? `${process.env.EVAL_MENTOR_API.replace(/\/+$/, '').replace(/\/ai$/, '')}/ai` : PRESETS.mentor.baseUrl,
    };
    const base = createClient(config);
    const cap = Number(process.env.EVAL_CAP_CREDITS ?? 95);
    const perCall = Number(process.env.EVAL_PER_CALL ?? 8);
    let charged = 0;
    let feature = '';
    const calls: Array<{ feature?: string; charged: number }> = [];
    const client: AiClient = {
      listModels: (s) => base.listModels(s),
      complete: async (req) => {
        // A hard stop: no call that could take the run past the cap.
        if (charged + perCall > cap) throw new Error(`cap: ${charged.toFixed(2)} credits charged, the next call could pass ${cap}`);
        const res = await base.complete(req);
        charged += res.charged ?? 0;
        calls.push({ feature: `${feature}:${req.feature ?? ''}`, charged: res.charged ?? 0 });
        return res;
      },
    };
    const deps: StudioDeps = { client, preset: presetFor('mentor'), glossary: null, corpus: EMPTY_CORPUS, random: Math.random };
    const out = path.resolve(process.env.EVAL_OUT ?? '/tmp/k0983-live');
    mkdirSync(out, { recursive: true });
    const only = process.env.EVAL_ONLY?.split(',').map((q) => `own:live/${q.trim()}`);
    const originals: TwinOriginal[] = ORIGINALS.slice(0, Number(process.env.EVAL_COUNT ?? 8))
      .filter((source) => !only || only.includes(source.id))
      .map((source) => ({ id: source.id, source }));
    const cardsFrom = process.env.EVAL_CARDS ? path.resolve(process.env.EVAL_CARDS) : undefined;
    const fileOf = (dir: string, id: string) => path.join(dir, `${id.replace(/[^a-z0-9]+/gi, '-')}.json`);
    const signal = new AbortController().signal;

    feature = 'cards';
    const before = charged;
    const read = cardsFrom
      ? {
          results: originals.map((o) => {
            const file = fileOf(cardsFrom, o.id);
            if (!existsSync(file)) throw new Error(`no earlier card for ${o.id}`);
            const earlier = JSON.parse(readFileSync(file, 'utf8')) as { card: ConceptCard; cardRead: boolean };
            return { id: o.id, card: earlier.card, read: earlier.cardRead };
          }),
        }
      : await readCards(originals, deps, signal);
    const cardCredits = charged - before;
    const rows: Array<Record<string, unknown>> = [];
    for (const o of originals) {
      const card = read.results.find((r) => r.id === o.id)!;
      feature = o.id;
      const start = charged;
      const row: Record<string, unknown> = { id: o.id, original: o.source.stem.en, card: card.card, cardRead: card.read };
      try {
        const twin = await writeTwin(o, card.card, { sides: ['en'], diagrams: false, traps: true }, deps, {}, { signal });
        if (twin.ok) {
          const d = twin.draft;
          Object.assign(row, {
            verdict: twin.verdict,
            findings: twin.findings,
            attempt: d.attempt,
            checks: Object.fromEntries(d.checks.map((c) => [c.id, c.value === undefined ? c.state : `${c.state} ${c.value}`])),
            solver: d.solve ? { answer: d.solve.answer, key: d.draft.answerIndex, tests: d.solve.tests, onTopic: d.solve.onTopic } : null,
            twin: d.draft,
          });
        } else row.error = twin.reason === 'ai' ? twin.error : twin.reason;
      } catch (e) {
        row.error = e instanceof Error ? e.message : String(e);
      }
      row.credits = Number((charged - start).toFixed(2));
      rows.push(row);
      writeFileSync(fileOf(out, o.id), JSON.stringify(row, null, 2));
    }
    const written = rows.filter((r) => r.verdict);
    const summary = {
      at: new Date().toISOString(),
      model: MENTOR_MODEL,
      originals: originals.length,
      cardCredits: Number(cardCredits.toFixed(2)),
      cardsFrom: cardsFrom ?? null,
      cardsRead: read.results.filter((r) => r.read).length,
      cardCodes: read.results.map((r) => r.card.keyPoint),
      verdicts: rows.map((r) => r.verdict ?? `error: ${JSON.stringify(r.error)}`),
      copyValues: rows.map((r) => (r.checks as Record<string, string> | undefined)?.copy ?? null),
      perTwin: rows.map((r) => r.credits),
      averagePerTwin: written.length ? Number((written.reduce((n, r) => n + (r.credits as number), 0) / written.length).toFixed(2)) : null,
      total: Number(charged.toFixed(2)),
      calls,
    };
    writeFileSync(path.join(out, process.env.EVAL_PART ? `summary-${process.env.EVAL_PART}.json` : 'summary.json'), JSON.stringify(summary, null, 2));
    console.log(JSON.stringify({ ...summary, calls: calls.length }, null, 2));
  });
});
