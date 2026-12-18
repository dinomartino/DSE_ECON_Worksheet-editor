import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { clearDialectCache, createClient } from '@/ai/client';
import { presetFor } from '@/ai/providers';
import { ctxOf, PLAN_PHRASINGS } from '@/components/studio/plan/phrasings';
import { numContext } from '@/components/studio/plan/read';
import { buildPlanRead, routePlanRead } from '@/components/studio/plan/readJev';
import { buildIntentRequest } from '@/components/studio/plan/readMain';
import { readRules } from '@/components/studio/plan/rules';
import { mentorConfig } from './studioRouter.eval';

/**
 * Records the chat's reads of `plan/phrasings.ts` (k-0876 step 3) on Mentor dev, for
 * `plan/rules.test.ts`: every phrasing the rules are not sure of, as `plan/read.ts:reader.read`
 * sends it — Jev's read (`/ai/decide`, feature `studio.read`) into `phrasings.jev.json`,
 * and the main model's intent-only read (`/ai/generate`, feature `studio.pick`, no syllabus) into
 * `phrasings.main.json`. Both are recorded for every such row, so the test covers the
 * main read when Jev is in doubt and on an own key. Re-record after changing either read.
 * What each call cost goes to `K0876_OUT` (default /root/k0880/record).
 *
 * Rows already in the fixture files are kept and not asked again. The main read (about 5 credits)
 * is recorded only for rows Jev doesn't route (the only ones `reader.read` sends it on Mentor);
 * `K0876_JEV_ONLY=1` records Jev alone and lists those rows first; `K0876_ALL_MAIN=1` records it
 * for every row (the own-key path).
 *
 *   MENTOR_BASE=$MENTOR_BASE_URL/api/app/v1/ai K0876_RECORD=1 npx vitest run --config vitest.eval.config.ts evals/intentPlanRecord.eval.ts
 */

const DIR = path.join(__dirname, '../src/components/studio/plan');
const OUT = process.env.K0876_OUT ?? '/root/k0880/record';

describe.skipIf(!process.env.K0876_RECORD)('record the chat reads (k-0876)', () => {
  it('records them', async () => {
    clearDialectCache();
    const client = createClient(mentorConfig());
    const preset = presetFor('mentor')!;
    const only = process.env.K0876_ONLY?.split(',');
    const load = <T,>(file: string, field: string): Record<string, T> => {
      const f = path.join(DIR, file);
      return existsSync(f) ? ((JSON.parse(readFileSync(f, 'utf8')) as Record<string, Record<string, T>>)[field] ?? {}) : {};
    };
    const replies = load<string>('phrasings.main.json', 'replies');
    const jev = load<unknown>('phrasings.jev.json', 'answers');
    const costs: Array<{ id: string; jev?: number; jevMs?: number; main?: number; mainMs?: number; input?: number; output?: number; thinking?: number }> = [];
    const needMain: string[] = [];
    let model = '';
    let jevModel = '';
    for (const p of PLAN_PHRASINGS) {
      if (only && !only.includes(p.id)) continue;
      const ctx = numContext(ctxOf(p));
      const rules = readRules(p.text, ctx);
      if (rules.sure) continue;
      const signal = new AbortController().signal;
      const cost: (typeof costs)[number] = { id: p.id };
      if (!jev[p.id]) {
        const read = await client.decide!(buildPlanRead(p.text, ctx, signal));
        expect(read, 'Mentor dev offers studio.read').not.toBeNull();
        jev[p.id] = { model: read!.model, fallback: read!.fallback, answers: read!.answers };
        jevModel = read!.model;
        cost.jev = read!.charged;
        cost.jevMs = read!.ms;
      }
      const routed = routePlanRead(jev[p.id] as Parameters<typeof routePlanRead>[0], p.text, ctx, rules);
      if (!routed || process.env.K0876_ALL_MAIN) {
        if (!routed) needMain.push(p.id);
        if (replies[p.id] === undefined && !process.env.K0876_JEV_ONLY) {
          const res = await client.complete(buildIntentRequest(p.text, ctx, preset, signal));
          replies[p.id] = res.text;
          model = res.model;
          Object.assign(cost, { main: res.charged, mainMs: res.ms, input: res.usage?.input, output: res.usage?.output, thinking: res.usage?.thinking });
        }
      }
      if (cost.jev !== undefined || cost.main !== undefined) costs.push(cost);
    }
    mkdirSync(OUT, { recursive: true });
    writeFileSync(path.join(OUT, `costs-${Date.now()}.json`), JSON.stringify({ needMain, costs }, null, 1));
    const at = new Date().toISOString().slice(0, 10);
    // Some rows only (K0876_ONLY): the file keeps its note and says which rows were asked again.
    const about = (file: string, fresh: string) => {
      const f = path.join(DIR, file);
      if (!only || !existsSync(f)) return fresh;
      const old = (JSON.parse(readFileSync(f, 'utf8')) as { _about?: string })._about ?? fresh;
      return `${old} Rows ${only.join(', ')} asked again ${at} (k-0964).`;
    };
    if (!only || costs.some((c) => c.main !== undefined)) writeFileSync(
      path.join(DIR, 'phrasings.main.json'),
      `${JSON.stringify({ _about: about('phrasings.main.json', `The main model's intent-only read (k-0876, plan/readMain.ts), recorded ${at} through Mentor dev (feature studio.pick${model ? `, model ${model}` : ''}) by evals/intentPlanRecord.eval.ts, for the phrasings Jev doesn't route. Re-record after changing the prompt.`), replies }, null, 1)}\n`,
    );
    writeFileSync(
      path.join(DIR, 'phrasings.jev.json'),
      `${JSON.stringify({ _about: about('phrasings.jev.json', `Jev's read (k-0876, plan/readJev.ts), recorded ${at} through Mentor dev /ai/decide (feature studio.read${jevModel ? `, ${jevModel}` : ''}) by evals/intentPlanRecord.eval.ts, for every phrasing the rules are not sure of. Re-record after changing its questions.`), answers: jev }, null, 1)}\n`,
    );
  }, 1_800_000);
});
