import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'vitest';
import '@/registry';
import { clearDialectCache, createClient } from '@/ai/client';
import { MENTOR_MODEL, PRESETS, presetFor } from '@/ai/providers';
import type { AiClient, ProviderConfig } from '@/ai/types';
import { createDiagramBlock, createMcqQuestion, createParagraphBlock, createPart, createStructuredQuestion, createTableBlock, createWorksheet } from '@/model/factories';
import type { BiText, TableBlock } from '@/model/types';
import { modifyOnce, readChatQuestion } from '@/questionChat';

/**
 * k-0887 audit, live: what Modify this question can change today on a question with a table and
 * on one with a diagram. Writes what the AI was sent and what it proposed.
 *
 *   EVAL_MENTOR_API=http://localhost:3124/api/app/v1 EVAL_MENTOR_TOKEN=… EVAL_CAP_CREDITS=40 EVAL_OUT=/tmp/k0887
 *   npx vitest run --config vitest.eval.config.ts evals/k0887Audit.eval.ts
 */

const bi = (en: string): BiText => ({ en: [{ text: en }], zh: [] });

function priceTable(): TableBlock {
  const t = createTableBlock(3, 3);
  const rows = [['Year', 'Price ($)', 'Quantity'], ['2023', '10', '100'], ['2024', '12', '90']];
  rows.forEach((r, i) => r.forEach((text, j) => (t.rows[i].cells[j].text = bi(text))));
  return t;
}

describe.skipIf(!process.env.EVAL_MENTOR_TOKEN)('k-0887 audit, live', () => {
  it('modify with a table and with a diagram', async () => {
    clearDialectCache();
    const config: ProviderConfig = {
      provider: 'mentor',
      apiKey: process.env.EVAL_MENTOR_TOKEN ?? '',
      model: MENTOR_MODEL,
      baseUrl: process.env.EVAL_MENTOR_API ? `${process.env.EVAL_MENTOR_API.replace(/\/+$/, '').replace(/\/ai$/, '')}/ai` : PRESETS.mentor.baseUrl,
    };
    const base = createClient(config);
    let charged = 0;
    const client: AiClient = {
      listModels: (s) => base.listModels(s),
      complete: async (req) => {
        const cap = Number(process.env.EVAL_CAP_CREDITS ?? Infinity);
        if (charged + 40 > cap) throw new Error(`cap: ${charged.toFixed(2)} credits charged`);
        const res = await base.complete(req);
        charged += res.charged ?? 0;
        return res;
      },
    };
    const deps = { client, preset: presetFor('mentor'), glossary: null };
    const mc = { ...createMcqQuestion(), blocks: [createParagraphBlock(bi('The table shows the price and quantity of rice sold.')), priceTable()] };
    mc.options = mc.options.map((o, i) => ({ ...o, text: bi(['Demand rose', 'Supply rose', 'Demand fell', 'Supply fell'][i]) }));
    const lq = {
      ...createStructuredQuestion(),
      blocks: [createParagraphBlock(bi('The diagram shows the market for rice.'))],
      parts: [{ ...createPart(), blocks: [createParagraphBlock(bi('Explain the effect of a fall in income.')), createDiagramBlock('supply-demand')], marks: 4 }],
    };
    const ws = { ...createWorksheet(), questions: [mc, lq] };
    const asks = [
      [mc.id, 'In the table change the price in 2024 from 12 to 15 and add a row for 2025 with price 14 and quantity 80.'],
      [lq.id, 'Make demand shift left: draw the new demand curve D2 and label the new equilibrium E2.'],
    ];
    const out: unknown[] = [];
    for (const [id, message] of asks) {
      const cq = readChatQuestion(ws, id, 'en')!;
      const res = await modifyOnce(cq.rewrite!, { message, history: [] }, deps, new AbortController().signal);
      out.push({ message, fields: cq.rewrite!.fields.map((f) => f.key + ':' + f.kind), table: cq.rewrite!.table, figures: cq.figures, result: res });
    }
    const dir = path.resolve(process.env.EVAL_OUT ?? '/tmp/k0887');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'audit-before.json'), JSON.stringify({ charged, out }, null, 2));
    console.log('charged', charged);
  });
});
