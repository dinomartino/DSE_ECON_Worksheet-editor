import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { clearDialectCache, createClient } from '@/ai/client';
import { MENTOR_MODEL, PRESETS, presetFor } from '@/ai/providers';
import type { AiClient, ProviderConfig } from '@/ai/types';
import { caseInput, EVAL_CASES, judgeCase } from '@/diagramAnswer/evalCases';
import { drawAnswer } from '@/diagramAnswer/run';
import { diagramSvg } from '@/render/diagram';

/**
 * ✦ Draw the answer, live (k-0654): the HKDSE-style set (`src/diagramAnswer/evalCases.ts`,
 * also run offline with good replies in `npm test`) sent to a real model through Mentor.
 *
 *   EVAL_MENTOR_TOKEN=… EVAL_MENTOR_API=http://localhost:3124/api/app/v1 EVAL_ALL=1 \
 *     npx vitest run --config vitest.eval.config.ts evals/diagramAnswer.eval.ts
 *
 * Runs only when asked: a token AND EVAL_ONLY=<ids> or EVAL_ALL=1 (k-0601). Capped: it stops
 * before the next case once EVAL_MAX_CREDITS (default 60) have been charged. Dry-run it first
 * against a closed port (EVAL_MENTOR_API=http://127.0.0.1:1/api/app/v1, any token): every case
 * fails at once and nothing is spent. Writes `summary.json` and one SVG per case to EVAL_OUT
 * (default /tmp/k0654-draw-answer) after every case, so a crash keeps what was paid for.
 * Imports nothing from another `*.eval.ts` (k-0601).
 */

const asked = Boolean(process.env.EVAL_ONLY?.trim()) || process.env.EVAL_ALL === '1';

describe.skipIf(!process.env.EVAL_MENTOR_TOKEN || !asked)('draw the answer, live (k-0654)', () => {
  it('draws every case', async () => {
    clearDialectCache();
    const config: ProviderConfig = {
      provider: 'mentor',
      apiKey: process.env.EVAL_MENTOR_TOKEN ?? '',
      model: MENTOR_MODEL,
      baseUrl: process.env.EVAL_MENTOR_API ? `${process.env.EVAL_MENTOR_API.replace(/\/+$/, '').replace(/\/ai$/, '')}/ai` : PRESETS.mentor.baseUrl,
    };
    const preset = presetFor(config.provider);
    const base = createClient(config);
    const cap = Number(process.env.EVAL_MAX_CREDITS ?? 60);
    const out = path.resolve(process.env.EVAL_OUT ?? '/tmp/k0654-draw-answer');
    mkdirSync(out, { recursive: true });
    const only = (process.env.EVAL_ONLY ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const cases = EVAL_CASES.filter((c) => !only.length || only.includes(c.id));
    const rows: Array<Record<string, unknown>> = [];
    let total = 0;
    for (const c of cases) {
      if (total >= cap) {
        rows.push({ id: c.id, skipped: `cap of ${cap} credits reached` });
        continue;
      }
      let charged = 0;
      let calls = 0;
      const replies: string[] = [];
      const tokens = { input: 0, output: 0, cached: 0 };
      const client: AiClient = {
        listModels: (s) => base.listModels(s),
        complete: async (req) => {
          const res = await base.complete(req);
          replies.push(res.text);
          calls += 1;
          charged += res.charged ?? 0;
          tokens.input += res.usage?.input ?? 0;
          tokens.output += res.usage?.output ?? 0;
          tokens.cached += res.usage?.cached ?? 0;
          return res;
        },
      };
      let n = 0;
      const input = caseInput(c, () => `e${(n += 1)}`);
      const started = Date.now();
      const outcome = await drawAnswer(input, { client, preset }, new AbortController().signal);
      total += charged;
      const row: Record<string, unknown> = { id: c.id, charged: Math.round(charged * 100) / 100, calls, tokens, ms: Date.now() - started, replies };
      if (outcome.kind === 'error') {
        row.error = `${outcome.error.kind}: ${outcome.error.message}`;
      } else {
        row.repaired = outcome.repaired;
        row.steps = outcome.reply.steps;
        row.outcomes = outcome.result.outcomes.map((o) => ({ op: o.step.op, status: o.status, notes: o.notes.map((x) => x.code) }));
        row.notes = outcome.result.notes.map((x) => `${x.level} ${x.code} ${JSON.stringify(x.vars)}`);
        row.problems = judgeCase(c, input.diagram, outcome.result);
        writeFileSync(path.join(out, `${c.id}.svg`), diagramSvg(outcome.result.diagram, { widthPx: 360, heightPx: 270, language: 'en', answers: 'show' }));
      }
      rows.push(row);
      writeFileSync(path.join(out, 'summary.json'), JSON.stringify({ total: Math.round(total * 100) / 100, rows }, null, 2));
      console.log(`${c.id}: ${row.error ?? ((row.problems as string[]).length ? `PROBLEMS ${(row.problems as string[]).join(' | ')}` : 'ok')} (${row.charged} credits, ${calls} call(s))`);
    }
    console.log(`TOTAL credits ${Math.round(total * 100) / 100}`);
    expect(rows.length).toBe(cases.length);
  });
});
