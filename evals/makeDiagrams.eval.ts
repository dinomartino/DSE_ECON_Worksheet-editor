import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { clearDialectCache, createClient } from '@/ai/client';
import { creditsFor } from '@/ai/credits';
import { readAccount, type MentorAccount } from '@/ai/mentor';
import { MENTOR_MODEL, PRESETS, presetFor } from '@/ai/providers';
import type { AiClient, ProviderConfig } from '@/ai/types';
import { fillOptions, usable } from '@/assist/fillRules';
import { triageEstimate } from '@/diagramMake/estimate';
import { runJobs, runOrder } from '@/diagramMake/run';
import { triageQuestion } from '@/diagramMake/triage';
import type { QuestionRun, Runs } from '@/components/diagramMake/keptProposals';
import type { Proposal, Triage } from '@/diagramMake/types';
import { writeProposal } from '@/diagramMake/write';
import { loadGlossary } from '@/glossary/load';
import { hasAnswerLayer } from '@/model/diagramAnswers';
import type { Side } from '@/model/textSlots';
import type { Worksheet } from '@/model/types';
import { diagramSize, diagramSvg } from '@/render/diagram';
import { useWorksheetStore } from '@/store/worksheetStore';
import { planTranslation } from '@/translate/plan';
import { runTranslation, writesFor } from '@/translate/run';

/**
 * ✦ Make diagrams, live (k-0764 step 3): real school mock Paper 2s, imported with their answers
 * by `scripts/make-diagrams-set.test.ts` (local only, outside the repo), run through the same
 * reading and run the dialog uses, on a real model through Mentor.
 *
 *   EVAL_MENTOR_TOKEN=… EVAL_MENTOR_API=http://localhost:3124/api/app/v1 \
 *   MAKE_SET_DIR=/root/mock-corpus/make/k0764 RECREATE_DIR=/root/mock-corpus/recreate \
 *   EVAL_CASES=LSCC-2425:5,SFCC-2122:6 EVAL_SIDE=en EVAL_MAX_CREDITS=300 EVAL_OUT=/tmp/k0764-live/en \
 *     npx vitest run --config vitest.eval.config.ts evals/makeDiagrams.eval.ts
 *
 * Three modes, each only when asked (k-0601: a token AND one of them):
 * - EVAL_CASES=<paper:questionNo,…> runs each question as its own Make diagrams (the question verb);
 * - EVAL_PAPER=<paper> runs every question of one paper as one grouped batch (the paper verb);
 * - EVAL_TRANSLATE=<paper:questionNo,…> fills those questions' 中文 with the app's own Translate
 *   (teacher text included, glossary on) and writes `<set>/papers-zh/<paper>.json`. EVAL_SIDE=zh
 *   then reads those copies.
 * Capped: it stops before the next question (or translation) once EVAL_MAX_CREDITS (default 60)
 * have been charged. Dry-run first against a closed port (EVAL_MENTOR_API=http://127.0.0.1:1/api/app/v1):
 * every call fails at once and nothing is spent. Writes `<EVAL_OUT>/summary.json` after every
 * question (`batch.json` for a paper), one SVG per drawn proposal, `<paper>.accepted.json` (every drawn proposal
 * accepted, for the .docx check) and `<paper>.runs.json` (the runs as the dialog keeps them, for the screenshots). Imports nothing from another `*.eval.ts`.
 */

const token = process.env.EVAL_MENTOR_TOKEN ?? '';
const setDir = process.env.MAKE_SET_DIR ?? '';
const cropDir = process.env.RECREATE_DIR ?? '';
const api = (process.env.EVAL_MENTOR_API ?? PRESETS.mentor.baseUrl).replace(/\/+$/, '').replace(/\/ai$/, '');
const side: Side = process.env.EVAL_SIDE === 'zh' ? 'zh' : 'en';
const sides: Side[] = [side];
const cap = Number(process.env.EVAL_MAX_CREDITS ?? 60);
const out = path.resolve(process.env.EVAL_OUT ?? '/tmp/k0764-live');

const listOf = (raw: string | undefined) =>
  (raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const [paper, no] = s.split(':');
      return { paper, no: Number(no) };
    });
const cases = listOf(process.env.EVAL_CASES);
const translate = listOf(process.env.EVAL_TRANSLATE);
const batchPaper = process.env.EVAL_PAPER?.trim() ?? '';
const asked = cases.length > 0 || translate.length > 0 || !!batchPaper;

const round = (n: number) => Math.round(n * 100) / 100;

function paperOf(key: string, zh: boolean): Worksheet {
  const file = path.join(setDir, zh ? 'papers-zh' : 'papers', `${key}.json`);
  return JSON.parse(readFileSync(file, 'utf8')) as Worksheet;
}

/** The client every call goes through, summing what the relay charged. */
function relay(): { client: AiClient; preset: ReturnType<typeof presetFor>; spent(): number; config: ProviderConfig } {
  clearDialectCache();
  const config: ProviderConfig = { provider: 'mentor', apiKey: token, model: MENTOR_MODEL, baseUrl: `${api}/ai` };
  const base = createClient(config);
  let spent = 0;
  const client: AiClient = {
    listModels: (s) => base.listModels(s),
    complete: async (req) => {
      const res = await base.complete(req);
      spent += res.charged ?? 0;
      return res;
    },
  };
  return { client, preset: presetFor('mentor'), spent: () => spent, config };
}

async function account(): Promise<MentorAccount | null> {
  try {
    const res = await fetch(`${api}/ai/credits`, { headers: { authorization: `Bearer ${token}` } });
    return res.ok ? readAccount(await res.json(), api) : null;
  } catch {
    return null;
  }
}

/** The page a picture was cut from (k-0670b), when the crop script kept it. */
function page(key: string): Promise<string | undefined> {
  for (const dir of ['k0670c', 'k0670e']) {
    const file = path.join(cropDir, dir, 'page', `${key}.jpg`);
    if (existsSync(file)) return Promise.resolve(`data:image/jpeg;base64,${readFileSync(file).toString('base64')}`);
  }
  return Promise.resolve(undefined);
}

function describeProposal(p: Proposal) {
  return {
    job: p.job.id,
    kind: p.job.kind,
    part: p.job.part,
    state: p.state,
    status: p.status,
    charged: round(p.charged ?? 0),
    why: p.why,
    error: p.error ? `${p.error.kind}: ${p.error.message}` : undefined,
    findings: p.findings.map((f) =>
      f.from === 'make' ? `${f.level} make ${f.code}` : f.from === 'answer' ? `${f.level} answer ${f.note.code} ${JSON.stringify(f.note.vars)}` : `${f.level} ${f.from} ${f.issue.code}: ${f.issue.text}`,
    ),
    answerLayer: p.block ? hasAnswerLayer(p.block.diagram) : undefined,
  };
}

function writeSvgs(dir: string, tag: string, proposals: readonly Proposal[]) {
  for (const p of proposals) {
    if (!p.block) continue;
    const d = p.block.diagram;
    writeFileSync(path.join(dir, `${tag}-${p.job.id.replace(/[^a-z0-9]+/gi, '_')}.svg`), diagramSvg(d, { ...diagramSize(d, 420, side), language: side, answers: 'show' }));
  }
}

/** A question's run as the dialog keeps it (IndexedDB \`econ-make-diagrams\`), to seed the browser for the screenshots. */
const questionRun = (questionId: string, questionNo: number, triage: Triage, proposals: readonly Proposal[]): QuestionRun => ({
  questionId,
  questionNo,
  proposals: proposals.map((p) => ({ ...p })),
  skips: triage.skips,
  stale: [],
  madeAt: Date.now(),
});

/** Every drawn proposal accepted, in run order, as the dialog's Accept all would. */
function acceptAll(ws: Worksheet, proposals: readonly Proposal[]): { worksheet: Worksheet; stale: string[] } {
  let worksheet = ws;
  const stale: string[] = [];
  const written = new Map<string, Proposal>();
  for (const p of proposals) {
    if (p.state !== 'ready') continue;
    const base = p.dependsOn ? written.get(p.dependsOn) : undefined;
    const r = writeProposal(worksheet, p, side, base);
    if ('stale' in r) stale.push(p.job.id);
    else {
      worksheet = r.worksheet;
      written.set(p.job.id, p);
    }
  }
  return { worksheet, stale };
}

describe.skipIf(!token || !setDir || !existsSync(setDir) || !asked)('make diagrams, live (k-0764)', () => {
  it.skipIf(!translate.length)('fills the 中文 of the asked questions with the app’s own Translate', async () => {
    mkdirSync(path.join(setDir, 'papers-zh'), { recursive: true });
    mkdirSync(out, { recursive: true });
    const r = relay();
    const glossary = await loadGlossary().catch(() => null);
    const report: Array<Record<string, unknown>> = [];
    const byPaper = new Map<string, number[]>();
    for (const c of translate) byPaper.set(c.paper, [...(byPaper.get(c.paper) ?? []), c.no]);
    for (const [key, nos] of byPaper) {
      if (r.spent() >= cap) {
        report.push({ paper: key, skipped: `cap of ${cap} credits reached` });
        continue;
      }
      const zhFile = path.join(setDir, 'papers-zh', `${key}.json`);
      const ws = existsSync(zhFile) ? paperOf(key, true) : paperOf(key, false);
      const ids = nos.map((n) => ws.questions[n - 1]?.id).filter((id): id is string => !!id);
      const plan = planTranslation(ws, { kind: 'questions', ids }, fillOptions({ language: 'bilingual', version: 'teacher' }, true, 'zh', false));
      const before = r.spent();
      const started = Date.now();
      const outcome = await runTranslation(plan, { client: r.client, preset: r.preset, model: r.config.model, glossary }, new AbortController().signal, () => {});
      const done = new Set([...outcome.results].filter(([, x]) => usable(x)).map(([k]) => k));
      const writes = writesFor(plan, outcome, done, true, glossary);
      useWorksheetStore.setState({ worksheet: ws, past: [], future: [], dirty: false, readOnly: false });
      const applied = useWorksheetStore.getState().applyTranslations(writes, { worksheetId: ws.id });
      writeFileSync(zhFile, JSON.stringify(useWorksheetStore.getState().worksheet));
      report.push({
        paper: key,
        questions: nos,
        jobs: plan.jobs.size,
        accepted: done.size,
        failed: [...outcome.results.values()].filter((x) => x.status === 'failed').length,
        flagged: [...outcome.results.values()].filter((x) => x.status === 'flagged').length,
        applied: applied.applied,
        skipped: applied.skipped.length,
        fatal: outcome.fatal ? `${outcome.fatal.kind}: ${outcome.fatal.message}` : undefined,
        charged: round(r.spent() - before),
        ms: Date.now() - started,
      });
      writeFileSync(path.join(out, 'translate.json'), JSON.stringify({ total: round(r.spent()), report }, null, 1));
    }
    writeFileSync(path.join(out, 'translate.json'), JSON.stringify({ total: round(r.spent()), report }, null, 1));
    expect(report.length).toBe(byPaper.size);
  }, 3_600_000);

  it.skipIf(!cases.length)('makes each asked question’s diagrams, one question at a time', async () => {
    mkdirSync(out, { recursive: true });
    const r = relay();
    const acct = await account();
    const deps = { client: r.client, preset: r.preset, page };
    const results: Array<Record<string, unknown>> = [];
    const papers = new Map<string, Worksheet>();
    const accepted = new Map<string, Worksheet>();
    const runs = new Map<string, Runs>();
    for (const c of cases) {
      const ws = papers.get(c.paper) ?? paperOf(c.paper, side === 'zh');
      papers.set(c.paper, ws);
      const q = ws.questions[c.no - 1];
      const tag = `${c.paper}-Q${c.no}`;
      if (!q) {
        results.push({ case: tag, skipped: 'no such question' });
        continue;
      }
      const triage = triageQuestion(ws, q.id, sides);
      const estimate = triage ? triageEstimate(ws, triage, sides) : null;
      const row: Record<string, unknown> = {
        case: tag,
        jobs: triage?.jobs.map((j) => `${j.kind}${j.part ? ` ${j.part}` : ''}`) ?? [],
        skips: triage?.skips.map((s) => `${s.reason}${s.part ? ` ${s.part}` : ''}`) ?? [],
        estimate: estimate ? creditsFor(estimate, acct) : 0,
      };
      if (!triage?.jobs.length) {
        results.push({ ...row, charged: 0, calls: 'none' });
        writeFileSync(path.join(out, 'summary.json'), JSON.stringify({ side, total: round(r.spent()), results }, null, 1));
        continue;
      }
      if (r.spent() >= cap) {
        results.push({ ...row, skipped: `cap of ${cap} credits reached` });
        continue;
      }
      const before = r.spent();
      const started = Date.now();
      const run = await runJobs(ws, triage, sides, deps, new AbortController().signal);
      const kept = acceptAll(accepted.get(c.paper) ?? ws, run.proposals);
      accepted.set(c.paper, kept.worksheet);
      runs.set(c.paper, { ...runs.get(c.paper), [q.id]: questionRun(q.id, c.no, triage, run.proposals) });
      writeSvgs(out, tag, run.proposals);
      results.push({
        ...row,
        charged: round(r.spent() - before),
        seconds: Math.round((Date.now() - started) / 100) / 10,
        fatal: run.fatal ? `${run.fatal.kind}: ${run.fatal.message}` : undefined,
        stale: kept.stale,
        proposals: run.proposals.map(describeProposal),
      });
      writeFileSync(path.join(out, 'summary.json'), JSON.stringify({ side, total: round(r.spent()), results }, null, 1));
      for (const [key, w] of accepted) writeFileSync(path.join(out, `${key}.accepted.json`), JSON.stringify(w));
      for (const [key, r2] of runs) writeFileSync(path.join(out, `${key}.runs.json`), JSON.stringify(r2));
      if (run.fatal) break;
    }
    writeFileSync(path.join(out, 'summary.json'), JSON.stringify({ side, total: round(r.spent()), results }, null, 1));
    expect(results.length).toBeGreaterThan(0);
  }, 3_600_000);

  it.skipIf(!batchPaper)('makes a whole paper’s diagrams in one grouped batch', async () => {
    mkdirSync(out, { recursive: true });
    const r = relay();
    const acct = await account();
    const ws = paperOf(batchPaper, side === 'zh');
    const triages = ws.questions.map((q) => triageQuestion(ws, q.id, sides)).filter((t): t is Triage => !!t && t.jobs.length > 0);
    const estimate = triages.reduce((n, t) => n + (creditsFor(triageEstimate(ws, t, sides)!, acct) ?? 0), 0);
    const order = runOrder(triages);
    const summary: Record<string, unknown> = { side, paper: batchPaper, questions: triages.length, jobs: order.map((j) => `${j.kind} Q${ws.questions.findIndex((q) => q.id === j.questionId) + 1}${j.part ? ` ${j.part}` : ''}`), estimate: round(estimate) };
    writeFileSync(path.join(out, 'batch.json'), JSON.stringify(summary, null, 1));
    if (estimate > cap) {
      writeFileSync(path.join(out, 'batch.json'), JSON.stringify({ ...summary, skipped: `estimate above the cap of ${cap}` }, null, 1));
      return;
    }
    const started = Date.now();
    const times: Record<string, number> = {};
    let last = Date.now();
    const run = await runJobs(ws, triages, sides, { client: r.client, preset: r.preset, page }, new AbortController().signal, (p) => {
      if (p.state !== 'running' && p.state !== 'waiting') {
        times[p.job.id] = Math.round((Date.now() - last) / 100) / 10;
        last = Date.now();
      }
    });
    const kept = acceptAll(ws, run.proposals);
    writeSvgs(out, batchPaper, run.proposals);
    writeFileSync(path.join(out, `${batchPaper}.accepted.json`), JSON.stringify(kept.worksheet));
    const batchRuns: Runs = {};
    for (const t of triages) batchRuns[t.questionId] = questionRun(t.questionId, ws.questions.findIndex((q) => q.id === t.questionId) + 1, t, run.proposals.filter((p) => p.job.questionId === t.questionId));
    writeFileSync(path.join(out, `${batchPaper}.runs.json`), JSON.stringify(batchRuns));
    writeFileSync(
      path.join(out, 'batch.json'),
      JSON.stringify(
        {
          ...summary,
          total: round(r.spent()),
          seconds: Math.round((Date.now() - started) / 100) / 10,
          fatal: run.fatal ? `${run.fatal.kind}: ${run.fatal.message}` : undefined,
          stale: kept.stale,
          proposals: run.proposals.map((p) => ({ ...describeProposal(p), question: ws.questions.findIndex((q) => q.id === p.job.questionId) + 1, seconds: times[p.job.id] })),
        },
        null,
        1,
      ),
    );
    expect(run.proposals.length).toBe(order.length);
  }, 3_600_000);
});
