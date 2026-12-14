import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { clearDialectCache, createClient } from '@/ai/client';
import { presetFor } from '@/ai/providers';
import type { AiClient } from '@/ai/types';
import type { ListedItem } from '@/components/studio/plan/paperList';
import { contextOf } from '@/components/studio/plan/phrasings';
import { reader, targetsIn } from '@/components/studio/plan/read';
import type { Plan, PlanKind, ReadResult } from '@/components/studio/plan/types';
import type { DraftBrief } from '@/questionStudio/understand';
import { FX, mentorConfig, type Row } from './studioRouter.eval';

/**
 * k-0876 step 3: k-0567's router check re-run on the new read. The same 80 invented messages
 * (`studioRouter/turns.json`) on the same page (three drafts, which now print as Q1–Q3 in the one
 * number space), each read by `plan/read.ts:reader.read` live on Mentor dev: the rules, then Jev,
 * then the main model's intent-only read. Nothing is written: the run measures what the read
 * decides, what reading cost, and how long it took.
 *
 * The read no longer picks the key point (that comes after Go, only for New), so for comparison
 * with k-0567's 343 credits per 100 turns the report also adds, for each message read as New,
 * k-0567's measured main read (7.53 credits, the pick New still needs). That part is an estimate,
 * not spent here.
 *
 *   MENTOR_BASE=$MENTOR_BASE_URL/api/app/v1/ai K0876_ROUTER=1 npx vitest run --config vitest.eval.config.ts evals/intentPlanRouter.eval.ts
 */

const OUT = process.env.K0876_OUT ?? '/root/k0880/router';
/** k-0567's measured main read with the syllabus (`Outbox/k-0567/router/README.md`): what New's pick still costs. */
export const PICK_CREDITS = 7.53;

/** k-0567's page as the paper: the three drafts are the page's questions. */
export const itemsOf = (page: DraftBrief[]): ListedItem[] =>
  page.filter((d) => d.state !== 'rejected').map((d) => ({
    target: d.state === 'added' ? { kind: 'question', questionId: `q${d.no}`, number: String(d.no) } : { kind: 'draft', draftId: `d${d.no}`, number: String(d.no) },
    mc: true,
    empty: false,
    text: d.stem.slice(0, 80),
    ...(d.table ? { table: true as const } : {}),
    ...(d.diagram ? { figure: true as const } : {}),
  }));

/** k-0567's wanted action in the new plan kinds; undefined = any question back. */
export function wanted(row: Row): { kind: PlanKind | 'askBack'; targets?: number[]; like?: number } {
  const drafts = row.want.drafts;
  switch (row.want.kind) {
    case 'edit':
      return { kind: (drafts?.length ?? 0) > 1 ? 'rewrite' : 'change', ...(drafts ? { targets: drafts } : {}) };
    case 'another':
      return { kind: 'new', ...(drafts ? { like: drafts[0] } : {}) };
    case 'ask':
      return { kind: 'answer', ...(drafts ? { targets: drafts } : {}) };
    case 'unsure':
      return { kind: 'askBack' };
    default:
      return { kind: 'new' };
  }
}

const nos = (p: Plan) => targetsIn(p).map((t) => Number(t.number));

/** Right action: the plan's kind and questions, or a question back offering what was meant. */
export function scored(row: Row, r: ReadResult): boolean {
  const w = wanted(row);
  if (w.kind === 'askBack') return r.route === 'ask' && r.choices.length > 0;
  if (r.route !== 'plan') return false;
  const p = r.plan;
  if (p.kind !== w.kind) return false;
  if (p.kind === 'new') {
    if (w.like !== undefined) return p.like?.number === String(w.like);
    return p.like === undefined;
  }
  return !w.targets || nos(p).join() === w.targets.join();
}

function metered(client: AiClient) {
  const m = { credits: 0 };
  const wrapped: AiClient = {
    ...client,
    complete: async (req) => {
      const res = await client.complete(req);
      m.credits += res.charged ?? 0;
      return res;
    },
    ...(client.decide
      ? {
          decide: async (req) => {
            const res = await client.decide!(req);
            m.credits += res?.charged ?? 0;
            return res;
          },
        }
      : {}),
  };
  return { m, wrapped };
}

describe.skipIf(!process.env.K0876_ROUTER)('k-0876 the read on k-0567\'s 80 messages', () => {
  it('reads them', async () => {
    clearDialectCache();
    const base = createClient(mentorConfig());
    const preset = presetFor('mentor')!;
    const only = process.env.K0876_ONLY?.split(',');
    const rows = only ? FX.rows.filter((r) => only.includes(r.id)) : FX.rows;
    const out: unknown[] = [];
    /** The credits this run may spend (k-0876 decision 9); rows past it are left unread and counted. */
    const cap = Number(process.env.K0876_CAP ?? 55);
    let spent = 0;
    let unread = 0;
    for (const row of rows) {
      if (spent >= cap - 6) {
        unread += 1;
        continue;
      }
      const { m, wrapped } = metered(base);
      const t0 = Date.now();
      const ctx = contextOf(row.text, itemsOf(FX.pages[row.page]), { focus: row.recent, ...(row.chip !== undefined ? { attached: [row.chip] } : {}) });
      let read: ReadResult | undefined;
      let error: string | undefined;
      try {
        read = await reader.read(ctx, { client: wrapped, preset, jev: true }, new AbortController().signal);
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
      }
      out.push({
        id: row.id,
        set: row.set,
        lang: row.lang,
        text: row.text,
        want: wanted(row),
        ok: read ? scored(row, read) : false,
        route: read?.route ?? 'error',
        plan: read?.route === 'plan' ? read.plan : null,
        others: read ? (read.route === 'plan' ? read.others : read.choices) : [],
        by: read?.by ?? null,
        credits: m.credits,
        pickEstimate: read?.route === 'plan' && read.plan.kind === 'new' ? PICK_CREDITS : 0,
        ms: Date.now() - t0,
        ...(error ? { error } : {}),
      });
      spent += m.credits;
    }
    if (unread) out.push({ unread, cap, spent });
    mkdirSync(OUT, { recursive: true });
    writeFileSync(path.join(OUT, `read${only ? '-some' : ''}.json`), JSON.stringify(out, null, 1));
    expect(out.length).toBeGreaterThan(0);
  }, 3_600_000);
});
