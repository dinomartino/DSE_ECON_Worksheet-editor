import '@/registry';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { clearDialectCache, createClient } from '@/ai/client';
import { MENTOR_MODEL, PRESETS, presetFor } from '@/ai/providers';
import type { AiClient, ProviderConfig } from '@/ai/types';
import { applyAnswerWrites } from '@/answers/apply';
import { schemeJsonOf } from '@/answers/chatScheme';
import { proposeAnswers, readQuestionAnswer, type AnswerMode, type AnswerRun } from '@/answers/propose';
import { createMcqQuestion, createParagraphBlock, createPart, createStructuredQuestion, createWorksheet } from '@/model/factories';
import { schemeMax } from '@/model/markScheme';
import { bi, plain } from '@/model/text';
import type { McqQuestion, StructuredQuestion, Worksheet } from '@/model/types';
import { withFlow } from '@/test/fixtures';

/**
 * Write the answer, live (k-0971, u-sz5w): a bilingual long question with no answers and an MC
 * with no explanation whose key is set wrong on purpose, sent to a real model through Mentor.
 * And (u-ud5k) the review export's Q5: Write the answer (`Q5write`), then the teacher's request to
 * change (b) into several possible answers, max 2 marks each (`Q5change`, on what Q5write wrote,
 * or on the export's own flat answers when it wrote nothing).
 *
 *   EVAL_MENTOR_TOKEN=… EVAL_MENTOR_API=http://localhost:3124/api/app/v1 EVAL_ALL=1 \
 *     npx vitest run --config vitest.eval.config.ts evals/answerChat.eval.ts
 *
 * Runs only when asked: a token AND EVAL_ONLY=<ids> or EVAL_ALL=1 (k-0601). Capped: it stops
 * before the next case once EVAL_MAX_CREDITS (default 40, the task's budget) have been charged.
 * Dry-run it first against a closed port (EVAL_MENTOR_API=http://127.0.0.1:1/api/app/v1, any
 * token): every case fails at once and nothing is spent. Writes `summary.json` to EVAL_OUT
 * (default /tmp/k0971-answer-chat) after every case. Imports nothing from another `*.eval.ts`.
 */

const asked = Boolean(process.env.EVAL_ONLY?.trim()) || process.env.EVAL_ALL === '1';
const para = (en: string, zh: string) => createParagraphBlock(bi(en, zh));

function paper(): Worksheet {
  const lq: StructuredQuestion = {
    ...createStructuredQuestion(),
    id: 'LQ',
    blocks: [para('The government of Country A sets a rent ceiling below the equilibrium rent of flats.', 'A國政府為住宅單位的租金設定低於均衡租金的租金上限。')],
    parts: [
      { ...createPart(), id: 'PA', blocks: [para('With the aid of a diagram, explain why a shortage of flats arises.', '試以圖輔助，解釋為何會出現住宅單位短缺。')], marks: 4 },
      { ...createPart(), id: 'PB', blocks: [para('Explain ONE possible effect of the rent ceiling on the quality of flats.', '解釋租金上限對住宅單位質素的一個可能影響。')], marks: 2 },
    ],
  };
  const base = createMcqQuestion();
  const mc: McqQuestion = {
    ...base,
    id: 'MC',
    blocks: [para('Which of the following is a public good?', '下列哪一項是公共物品？')],
    options: base.options.map((o, i) => ({ ...o, text: bi(['A loaf of bread', 'Street lighting', 'A bus ride', 'A litre of petrol'][i], ['一條麵包', '街燈', '一程巴士', '一公升汽油'][i]) })),
    // Wrong on purpose: the AI should say it reads B.
    answerIndex: 0,
  };
  const ws = withFlow(createWorksheet(), [lq, mc, q5()]);
  ws.id = 'K0971';
  return ws;
}

/** Q5 of the review export (Inbox/2026-12-18-studio-review-2026-12-18-1339.zip), English only, no answers. */
function q5(answered = false): StructuredQuestion {
  const en = (text: string) => createParagraphBlock(bi(text, ''));
  const flat = (id: string, points: Array<[string, number]>) => ({ routes: [{ id: `r${id}`, groups: [{ id: `g${id}`, points: points.map(([text, marks], i) => ({ id: `${id}${i}`, text: bi(text, ''), marks })) }] }] });
  return {
    ...createStructuredQuestion(),
    id: 'Q5',
    tags: ['B.ownership', '@lq:ownership-of-firms'],
    blocks: [en('Mr. Lee and his business partner jointly operate a specialty coffee shop in Hong Kong in the form of a private limited company.')],
    parts: [
      {
        ...createPart(), id: 'PA', blocks: [en("Define 'legal entity'.")], marks: 2,
        ...(answered ? { answer: bi('A legal entity is an organization that has an independent legal status separate from its owners. It can own property, enter into contracts, and sue or be sued in its own name.', ''), scheme: flat('a', [['An organization that has an independent legal status separate from its owners.', 1], ['It can own property, enter into contracts, or sue and be sued in its own name.', 1]]) } : {}),
      },
      {
        ...createPart(), id: 'PB', blocks: [en('Give ONE advantage and ONE disadvantage of setting up a private limited company instead of a partnership.')], marks: 4,
        ...(answered ? {
          answer: bi("Advantage: The owners enjoy limited liability, meaning their personal assets are not used to settle the company's debts if the business fails. Disadvantage: Setting up a private limited company involves more complicated legal procedures and higher setup costs than setting up a partnership.", ''),
          scheme: flat('b', [["Advantage: Owners enjoy limited liability, so their personal assets are protected from the company's debts.", 2], ['Disadvantage: The setup procedures are more complicated and costly than those of a partnership.', 2]]),
        } : {}),
      },
    ],
  };
}

/** The teacher's words in the export (turn 3, dictated). */
const Q5_CHANGE =
  'Modify the answer of Part B. The explanation for limited liability should be the loss of the owner is confined to the amount of their initial investment in the company. And make the answer to be given a pawn. Yeah, with several different options, maximum at 2 marks for each. Yeah, so you should also give more possible answer to that.';

describe.skipIf(!process.env.EVAL_MENTOR_TOKEN || !asked)('write the answer, live (k-0971)', () => {
  it('writes each case', async () => {
    clearDialectCache();
    const config: ProviderConfig = {
      provider: 'mentor',
      apiKey: process.env.EVAL_MENTOR_TOKEN ?? '',
      model: MENTOR_MODEL,
      baseUrl: process.env.EVAL_MENTOR_API ? `${process.env.EVAL_MENTOR_API.replace(/\/+$/, '').replace(/\/ai$/, '')}/ai` : PRESETS.mentor.baseUrl,
    };
    const preset = presetFor(config.provider);
    const base = createClient(config);
    const cap = Number(process.env.EVAL_MAX_CREDITS ?? 40);
    const out = path.resolve(process.env.EVAL_OUT ?? '/tmp/k0971-answer-chat');
    mkdirSync(out, { recursive: true });
    const only = (process.env.EVAL_ONLY ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    let ws = paper();
    const rows: Array<Record<string, unknown>> = [];
    let total = 0;
    const CASES: Record<string, { question: string; mode: AnswerMode; request: string; language: 'bilingual' | 'en' }> = {
      LQ: { question: 'LQ', mode: 'write', request: '', language: 'bilingual' },
      MC: { question: 'MC', mode: 'write', request: '', language: 'bilingual' },
      Q5write: { question: 'Q5', mode: 'write', request: '', language: 'en' },
      Q5change: { question: 'Q5', mode: 'change', request: Q5_CHANGE, language: 'en' },
    };
    for (const id of Object.keys(CASES).filter((x) => !only.length || only.includes(x))) {
      const spec = CASES[id];
      if (id === 'Q5change' && readQuestionAnswer(ws, 'Q5', { language: 'en' }, 'change')!.answered === 0) {
        // Q5write wrote nothing (or did not run): change the export's own answers.
        ws = { ...ws, questions: ws.questions.map((q) => (q.id === 'Q5' ? q5(true) : q)) };
      }
      if (total >= cap) {
        rows.push({ id, skipped: `cap of ${cap} credits reached` });
        continue;
      }
      let charged = 0;
      const replies: string[] = [];
      const client: AiClient = {
        listModels: (s) => base.listModels(s),
        complete: async (req) => {
          const res = await base.complete(req);
          replies.push(res.text);
          charged += res.charged ?? 0;
          return res;
        },
      };
      const plan = readQuestionAnswer(ws, spec.question, { language: spec.language }, spec.mode)!.plan;
      const started = Date.now();
      const run: AnswerRun = await proposeAnswers(plan, { client, preset, glossary: null }, { request: spec.request, mode: spec.mode, examples: [] }, new AbortController().signal);
      total += charged;
      // What the teacher accepts is what the next case starts from.
      if (run.writes.length) ws = applyAnswerWrites(ws, run.writes).worksheet;
      rows.push({
        id,
        charged: Math.round(charged * 100) / 100,
        ms: Date.now() - started,
        fatal: run.outcome.fatal?.message,
        keyCheck: run.keyCheck,
        answers: run.answers.map((a) => {
          const fill = a.fill;
          if (!fill) return { label: a.label, status: a.status, notes: a.notes };
          if (fill.shape === 'choice') return { label: a.label, status: a.status, explanation: fill.explanation && { en: plain(fill.explanation.en), zh: plain(fill.explanation.zh) }, notes: a.notes };
          return {
            label: a.label, status: a.status, marks: a.marks, replace: fill.replace ?? false,
            schemeTotal: fill.scheme ? schemeMax(fill.scheme) : null,
            answer: fill.answer && { en: plain(fill.answer.en), zh: plain(fill.answer.zh) },
            scheme: fill.scheme && schemeJsonOf(fill.scheme),
            before: a.before && { answer: a.before.answer && plain(a.before.answer.en), scheme: a.before.scheme && schemeJsonOf(a.before.scheme) },
            notes: a.notes,
          };
        }),
        unchanged: run.unchanged,
        requests: replies.length,
        replies,
      });
      writeFileSync(path.join(out, 'summary.json'), JSON.stringify({ total: Math.round(total * 100) / 100, rows }, null, 2));
    }
    console.log(`k-0971 write the answer: ${Math.round(total * 100) / 100} credits; ${out}/summary.json`);
    expect(rows.length).toBeGreaterThan(0);
  }, 300_000);
});
