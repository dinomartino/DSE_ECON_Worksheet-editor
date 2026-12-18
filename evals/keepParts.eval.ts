import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'vitest';
import { clearDialectCache, createClient } from '@/ai/client';
import { MENTOR_MODEL, PRESETS, presetFor } from '@/ai/providers';
import type { AiClient, ProviderConfig } from '@/ai/types';
import { INVENTED, REQUEST, studioDraft } from '@/questionStudio/fixtures';
import { changedSlots, unasked } from '@/questionStudio/keep';
import { EMPTY_CORPUS } from '@/questionStudio/nearCopy';
import { refine } from '@/questionStudio/run';
import type { Refinement, StudioDeps } from '@/questionStudio/types';

/**
 * k-0964 C, live: a change of named parts of a draft (the writer told "only", the keep check, one
 * more ask when it moved more) on Mentor dev, as the ✦ Write chat sends it. Per case: credits,
 * requests, whether the second ask ran, what changed, and anything still moved that was not asked.
 *
 *   EVAL_MENTOR_API=http://localhost:3124/api/app/v1 EVAL_MENTOR_TOKEN=… EVAL_CAP_CREDITS=25 \
 *   EVAL_OUT=Outbox/k-0964/live-c EVAL_CASES=optionD,explanation \
 *   npx vitest run --config vitest.eval.config.ts evals/keepParts.eval.ts
 */

const CASES: Array<{ id: string; from: number; ask: Refinement }> = [
  { id: 'optionD', from: 0, ask: { kind: 'change', text: 'rethink option D: something that sounds like the definition but is actually wrong', parts: ['options'], options: [3] } },
  { id: 'explanation', from: 1, ask: { kind: 'change', text: 'the explanation should say why each wrong option is wrong, one short sentence each', parts: ['explanation'] } },
  { id: 'optionsAC', from: 1, ask: { kind: 'change', text: 'make options A and C more tempting for a weak student', parts: ['options'], options: [0, 2] } },
];

describe.skipIf(!process.env.EVAL_MENTOR_TOKEN)('k-0964 C: change only the parts asked, live', () => {
  it('keeps the rest word for word', async () => {
    clearDialectCache();
    const config: ProviderConfig = {
      provider: 'mentor',
      apiKey: process.env.EVAL_MENTOR_TOKEN ?? '',
      model: MENTOR_MODEL,
      baseUrl: process.env.EVAL_MENTOR_API ? `${process.env.EVAL_MENTOR_API.replace(/\/+$/, '').replace(/\/ai$/, '')}/ai` : PRESETS.mentor.baseUrl,
    };
    const base = createClient(config);
    const cap = Number(process.env.EVAL_CAP_CREDITS ?? 25);
    const perCall = Number(process.env.EVAL_PER_CALL ?? 6);
    let charged = 0;
    const out = path.resolve(process.env.EVAL_OUT ?? '/tmp/k0964-live-c');
    mkdirSync(out, { recursive: true });
    const wanted = (process.env.EVAL_CASES ?? 'optionD').split(',');
    const rows: Array<Record<string, unknown>> = [];
    for (const c of CASES.filter((x) => wanted.includes(x.id))) {
      const notes: string[] = [];
      const calls: Array<{ feature?: string; charged: number }> = [];
      const client: AiClient = {
        listModels: (s) => base.listModels(s),
        complete: async (req) => {
          // A hard stop: no call that could take the run past the cap.
          if (charged + perCall > cap) throw new Error(`cap: ${charged.toFixed(2)} credits charged, the next call could pass ${cap}`);
          const payload = JSON.parse(req.turns.at(-1)?.content ?? '{}') as { rewrite?: { note?: string } };
          if (payload.rewrite?.note) notes.push(payload.rewrite.note);
          const res = await base.complete(req);
          charged += res.charged ?? 0;
          calls.push({ feature: req.feature, charged: res.charged ?? 0 });
          return res;
        },
      };
      const deps: StudioDeps = { client, preset: presetFor('mentor'), glossary: null, corpus: EMPTY_CORPUS, random: Math.random };
      const target = studioDraft(`t-${c.id}`, { from: INVENTED[c.from] });
      const request = { ...REQUEST, count: 1 };
      const outcome = await refine(request, target, c.ask, [], deps, { signal: new AbortController().signal });
      const row: Record<string, unknown> = { id: c.id, ask: c.ask, calls, secondAsk: notes.length > 1 ? notes[1] : null };
      if (outcome.ok && outcome.drafts[0]) {
        const after = outcome.drafts[0];
        const scope = c.ask.kind === 'change' ? { parts: (c.ask.parts ?? []) as never, ...(c.ask.options ? { options: c.ask.options } : {}) } : undefined;
        Object.assign(row, {
          changed: changedSlots(target.draft, after.draft, request.sides),
          stillUnasked: unasked(target.draft, after.draft, request.sides, scope),
          status: after.status,
          key: { before: target.draft.answerIndex, after: after.draft.answerIndex, check: after.checks.find((k) => k.id === 'key')?.state },
          before: target.draft,
          after: after.draft,
        });
      } else row.error = outcome.ok ? 'no draft' : outcome.error;
      rows.push(row);
      writeFileSync(path.join(out, `${c.id}.json`), JSON.stringify(row, null, 2));
    }
    writeFileSync(path.join(out, 'summary.json'), JSON.stringify({ charged: Math.round(charged * 100) / 100, cases: rows.map((r) => ({ id: r.id, calls: (r.calls as unknown[]).length, secondAsk: Boolean(r.secondAsk), changed: r.changed, stillUnasked: r.stillUnasked, key: r.key, error: r.error })) }, null, 2));
  }, 600_000);
});
