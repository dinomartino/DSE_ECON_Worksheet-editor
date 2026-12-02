import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { clearDialectCache, createClient } from '@/ai/client';
import { MENTOR_MODEL, PRESETS, presetFor } from '@/ai/providers';
import type { AiClient, ProviderConfig } from '@/ai/types';
import { recreateDiagram } from '@/diagramRecreate/run';
import type { PictureLine } from '@/model/types';
import { diagramSize, diagramSvg } from '@/render/diagram';

/**
 * ✦ Recreate as diagram, live (k-0670): real imported figures sent to a real model through
 * Mentor. The figures are local only: `scripts/recreate-corpus.test.ts` lists them and
 * `scripts/recreate-corpus-crop.py` crops them, outside the repo.
 *
 *   EVAL_MENTOR_TOKEN=… EVAL_MENTOR_API=http://localhost:3124/api/app/v1 \
 *   RECREATE_DIR=/root/mock-corpus/recreate/all EVAL_ONLY=<id,id,…> EVAL_MAX_CREDITS=300 \
 *     npx vitest run --config vitest.eval.config.ts evals/recreate.eval.ts
 *
 * Runs only with a token, a figures folder AND EVAL_ONLY (ids, or `@<file>` naming a file of
 * ids one a line): there is no "all" (932 figures). Capped: it stops before the next figure
 * once EVAL_MAX_CREDITS (default 60) have been charged. Dry-run it first against a closed port
 * (EVAL_MENTOR_API=http://127.0.0.1:1/api/app/v1, any token): every case fails at once and
 * nothing is spent. Writes `<EVAL_OUT>/summary.json` and per figure `<id>.svg` (the copy) after
 * every figure, so a crash keeps what was paid for. Imports nothing from another `*.eval.ts`.
 *
 * k-0670b: a row's `lines` (the harness keeps them) go as the picture's lines, and
 * `<dir>/page/<id>.jpg` (the crop script writes it) as its whole page; EVAL_NO_PAGE=1 sends the
 * picture alone, EVAL_NO_LINES=1 without its lines (a before/after on the same figures).
 */

const dir = process.env.RECREATE_DIR ?? '';
const onlyRaw = process.env.EVAL_ONLY?.trim() ?? '';
const only = onlyRaw.startsWith('@') ? readFileSync(onlyRaw.slice(1), 'utf8').split('\n').map((s) => s.trim()).filter(Boolean) : onlyRaw.split(',').map((s) => s.trim()).filter(Boolean);

interface Row {
  id: string;
  place?: { part?: string };
  words: string[];
  lines?: PictureLine[];
  question: string;
  placement: 'question' | 'answer';
  widthPx: number;
}

describe.skipIf(!process.env.EVAL_MENTOR_TOKEN || !dir || !existsSync(dir) || !only.length)('recreate as diagram, live (k-0670)', () => {
  it('recreates every asked figure', async () => {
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
    const out = path.resolve(process.env.EVAL_OUT ?? '/tmp/k0670-recreate');
    mkdirSync(out, { recursive: true });
    // Text PDFs' pictures, and scanned papers' (k-0670c, `scans.json`), in the order asked.
    const all = ['figures.json', 'scans.json'].filter((f) => existsSync(path.join(dir, f))).flatMap((f) => JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as Row[]);
    const rows = only.map((id) => all.find((r) => r.id === id)).filter((r): r is Row => !!r);
    const results: Array<Record<string, unknown>> = [];
    let total = 0;
    for (const row of rows) {
      const png = path.join(dir, 'png', `${row.id}.png`);
      if (total >= cap) {
        results.push({ id: row.id, skipped: `cap of ${cap} credits reached` });
        continue;
      }
      if (!existsSync(png)) {
        results.push({ id: row.id, skipped: 'no crop' });
        continue;
      }
      let charged = 0;
      const replies: string[] = [];
      const tokens = { input: 0, output: 0, cached: 0 };
      const client: AiClient = {
        listModels: (s) => base.listModels(s),
        complete: async (req) => {
          const res = await base.complete(req);
          replies.push(res.text);
          charged += res.charged ?? 0;
          tokens.input += res.usage?.input ?? 0;
          tokens.output += res.usage?.output ?? 0;
          tokens.cached += res.usage?.cached ?? 0;
          return res;
        },
      };
      const started = Date.now();
      const pageFile = path.join(dir, 'page', `${row.id}.jpg`);
      const page = process.env.EVAL_NO_PAGE !== '1' && existsSync(pageFile) ? { dataUrl: `data:image/jpeg;base64,${readFileSync(pageFile).toString('base64')}` } : undefined;
      const lines = process.env.EVAL_NO_LINES !== '1' ? row.lines : undefined;
      const outcome = await recreateDiagram(
        {
          image: { dataUrl: `data:image/png;base64,${readFileSync(png).toString('base64')}` },
          pictureWords: row.words,
          ...(lines ? { pictureLines: lines } : {}),
          ...(page ? { page } : {}),
          question: row.question,
          ...(row.place?.part ? { part: row.place.part } : {}),
          sides: ['en'],
          placement: row.placement,
          widthPx: Math.min(row.widthPx, 480),
        },
        { client, preset },
        new AbortController().signal,
      );
      total += charged;
      const result: Record<string, unknown> = { id: row.id, kind: outcome.kind, page: !!page, lines: !!lines, charged: Math.round(charged * 100) / 100, tokens, ms: Date.now() - started, replies };
      if (outcome.kind === 'error') result.error = `${outcome.error.kind}: ${outcome.error.message}`;
      if (outcome.kind === 'notDrawable' || outcome.kind === 'drawn' || outcome.kind === 'empty') {
        result.drawable = outcome.reply?.drawable;
        result.what = outcome.reply?.what;
        result.seen = outcome.reply?.seen;
        result.calls = outcome.calls;
      }
      if (outcome.kind === 'empty') result.issues = outcome.issues.map((i) => `${i.level} ${i.code}: ${i.text}`);
      if (outcome.kind === 'drawn') {
        result.status = outcome.status;
        result.repaired = outcome.repaired;
        result.lineCheck = outcome.lines;
        if (outcome.refusal) result.refusal = outcome.refusal;
        result.specKind = outcome.spec.kind;
        result.sceneType = outcome.spec.scene?.type;
        result.template = outcome.spec.template;
        result.issues = outcome.issues.map((i) => `${i.level} ${i.code}: ${i.text}`);
        const d = outcome.block.diagram;
        writeFileSync(path.join(out, `${row.id}.svg`), diagramSvg(d, { ...diagramSize(d, 420, 'en'), language: 'en', answers: 'show' }));
      }
      results.push(result);
      writeFileSync(path.join(out, 'summary.json'), JSON.stringify({ total: Math.round(total * 100) / 100, results }, null, 1));
    }
    writeFileSync(path.join(out, 'summary.json'), JSON.stringify({ total: Math.round(total * 100) / 100, results }, null, 1));
    expect(results.length).toBe(rows.length);
  }, 3_600_000);
});
