import { describe, expect, it } from 'vitest';
import { rewriteJob } from '@/ai/credits';
import { presetFor } from '@/ai/providers';
import { AiError } from '@/ai/types';
import { DSE_STYLE_PROFILE } from '@/dseStyle';
import { createParagraphBlock, createPart, createStructuredQuestion } from '@/model/factories';
import { plain } from '@/model/text';
import { collectTexts } from '@/model/textWalk';
import type { StructuredQuestion, Worksheet } from '@/model/types';
import { bi, paperOf } from '@/polish/testKit';
import { fakeGlossary } from '@/translate/fakeGlossary';
import { scriptedClient } from '@/translate/testKit';
import {
  applyRewrite,
  buildRequest,
  parseRewriteReply,
  proposalOf,
  REWRITE_MARKER,
  rewriteQuestions,
  runRewrite,
  SYSTEM_REWRITE_LONG,
  SYSTEM_REWRITE_MC,
  type RewriteDeps,
  type RewriteQuestion,
  type RewriteRequest,
} from './index';

const preset = { ...presetFor('openai'), concurrency: 1 };
const signal = new AbortController().signal;
const FOCUS: RewriteRequest = { mode: 'focus', focus: 'price elasticity of supply' };
const REWORD: RewriteRequest = { mode: 'reword', focus: '' };

const DEMAND = {
  stem: ['Suppose the price of Good X rises by 10%. Which of the following will happen?', '假設物品 X 的價格上升 10%，下列哪項會出現？'] as [string, string],
  options: [
    ['Its quantity demanded falls.', '其需求量下降。'],
    ['Its demand falls.', '其需求下降。'],
    ['Its supply rises.', '其供應上升。'],
    ['Its total revenue must rise.', '其總收入必定上升。'],
  ] as Array<[string, string]>,
  answer: 0,
};

/** A long question: stem, (a) with an answer, (b) with a marking point. */
function longPaper(): Worksheet {
  const ws = paperOf(DEMAND);
  const base = createStructuredQuestion();
  const q: StructuredQuestion = {
    ...base,
    blocks: [{ ...createParagraphBlock(), text: bi('The government imposes a rent ceiling below the equilibrium rent.', '政府實施低於均衡租金的租金上限。') }],
    parts: [
      { ...createPart(), blocks: [{ ...createParagraphBlock(), text: bi('(a) Explain why a shortage arises.', '(a) 解釋為何出現短缺。') }], answer: bi('Quantity demanded exceeds quantity supplied.', '需求量大於供應量。'), marks: 2 },
      { ...createPart(), blocks: [{ ...createParagraphBlock(), text: bi('Draw a diagram to show the deadweight loss.', '繪圖顯示效率損失。') }], marks: 4 },
    ],
  };
  return { ...ws, questions: [ws.questions[0], q] };
}

const reply = (fields: Array<{ id: string; en?: string; zh?: string }>, rest: Partial<{ answer: string; keyFits: string; keyWhy: { en: string; zh: string }; summary: { en: string; zh: string } }> = {}) =>
  JSON.stringify({
    fields: fields.map((f) => ({ en: '', zh: '', ...f })),
    answer: rest.answer ?? 'A',
    keyFits: rest.keyFits ?? 'yes',
    keyWhy: rest.keyWhy ?? { en: '', zh: '' },
    summary: rest.summary ?? { en: 'Now about supply.', zh: '改為考供應。' },
  });

const firstQ = (ws: Worksheet, index = 0): RewriteQuestion => rewriteQuestions(ws, { kind: 'questions', ids: [ws.questions[index].id] })[0];

describe('which questions and texts go', () => {
  it('takes an MC question as stem, statements and options, with its key letter', () => {
    const ws = paperOf({ ...DEMAND, statements: [['Price rises.', '價格上升。'], ['Output falls.', '產量下降。']] });
    const q = firstQ(ws);
    expect(q.fields.map((f) => f.key)).toEqual(['stem1', 's1', 's2', 'A', 'B', 'C', 'D']);
    expect(q.answer).toBe('A');
    expect(q.sides).toEqual(['en', 'zh']);
    expect(q.where).toBe('Question 1');
  });

  it('takes a long question as stem and parts, with its answers as read-only key lines', () => {
    const ws = longPaper();
    const q = firstQ(ws, 1);
    expect(q.question.type).toBe('structured');
    expect(q.fields.map((f) => [f.key, f.kind, f.label])).toEqual([
      ['stem1', 'stem', 'Stem'],
      ['p1', 'part', '(a)'],
      ['p2', 'part', '(b)'],
    ]);
    expect(q.answer).toBeUndefined();
    expect(q.key).toEqual([{ where: '(a) Answer', en: 'Quantity demanded exceeds quantity supplied.', zh: '需求量大於供應量。' }]);
  });

  it('reaches the whole question from one of its texts, and leaves out a question with no words', () => {
    const ws = longPaper();
    const optionPath = collectTexts(ws).find((s) => s.kind === 'option')!.path;
    expect(rewriteQuestions(ws, { kind: 'paths', paths: [optionPath] }).map((q) => q.questionId)).toEqual([ws.questions[0].id]);
    const empty = { ...ws, questions: [...ws.questions, createStructuredQuestion()] };
    expect(rewriteQuestions(empty, { kind: 'paper' })).toHaveLength(2);
  });

  it('sends a table as read-only context', () => {
    const ws = paperOf({ ...DEMAND, table: [['Price', 'Quantity'], ['10', '5']] });
    expect(firstQ(ws).table.en).toEqual(['Price | Quantity', '10 | 5']);
  });
});

describe('the request', () => {
  it('opens an MC request with the HKDSE style block, a long one with the rules only; tagged rewrite', () => {
    const ws = longPaper();
    const mc = buildRequest(firstQ(ws), FOCUS, preset, signal).request;
    const long = buildRequest(firstQ(ws, 1), FOCUS, preset, signal).request;
    expect(mc.system).toBe(SYSTEM_REWRITE_MC);
    expect(SYSTEM_REWRITE_MC.startsWith(`${DSE_STYLE_PROFILE}\n\n${REWRITE_MARKER}`)).toBe(true);
    expect(long.system).toBe(SYSTEM_REWRITE_LONG);
    expect(long.system.startsWith(REWRITE_MARKER)).toBe(true);
    expect([mc.feature, long.feature]).toEqual(['rewrite', 'rewrite']);
  });

  it('says the task and the focus, the key, the glossary lines and a try the teacher did not take', () => {
    const ws = longPaper();
    const q = firstQ(ws, 1);
    const glossary = ['deadweight loss = 效率損失'];
    const previous = [{ ...q.fields[0], before: q.fields[0].text, after: bi('An earlier try.', '較早的版本。'), sides: ['en' as const] }];
    const payload = JSON.parse(buildRequest(q, FOCUS, preset, signal, { glossary, previous }).request.turns[0].content);
    expect(payload.task).toBe('focus');
    expect(payload.focus).toBe('price elasticity of supply');
    expect(payload.question.type).toBe('long');
    expect(payload.question.fields[1]).toMatchObject({ id: 'p1', role: 'part', where: '(a)' });
    expect(payload.question.key[0].where).toBe('(a) Answer');
    expect(payload.glossary).toEqual(glossary);
    expect(payload.previous).toEqual([{ id: 'stem1', en: 'An earlier try.' }]);
    const reword = JSON.parse(buildRequest(q, REWORD, preset, signal).request.turns[0].content);
    expect(reword.task).toBe('reword');
    expect(reword.focus).toBeUndefined();
  });

  it('estimates one request a question, the style block for MC only', () => {
    const mc = rewriteJob([{ mc: true, text: 'x'.repeat(400) }]);
    const long = rewriteJob([{ mc: false, text: 'x'.repeat(400) }]);
    expect(mc.feature).toBe('rewrite');
    expect(mc.inputTokens - long.inputTokens).toBeGreaterThan(3000);
    expect(rewriteJob([{ mc: false, text: 'x' }, { mc: false, text: 'x' }]).inputTokens).toBeGreaterThan(long.inputTokens);
  });
});

describe('reading the reply', () => {
  const read = (ws: Worksheet, text: string, request = FOCUS, index = 0, glossary: RewriteDeps['glossary'] = null) => {
    const q = firstQ(ws, index);
    const { codecs } = buildRequest(q, request, preset, signal);
    return proposalOf(q, parseRewriteReply(text)!, codecs, request, glossary);
  };

  it('offers the rewritten texts with their sides, strips printed labels and keeps tags', () => {
    const ws = paperOf({ ...DEMAND, stem: ['Which of the following is **NOT** correct?', '下列哪項**不**正確？'] });
    const result = read(ws, reply([
      { id: 'stem1', en: 'Which of the following about supply is <b>NOT</b> correct?', zh: '下列哪項有關供應的陳述<b>不</b>正確?' },
      { id: 'B', en: 'B. Its supply falls.' },
    ]));
    expect(result.kind).toBe('proposal');
    if (result.kind !== 'proposal') return;
    const [stem, option] = result.proposal.changes;
    expect(stem.sides).toEqual(['en', 'zh']);
    expect(stem.after.en.find((r) => r.text === 'NOT')?.bold).toBe(true);
    expect(plain(stem.after.zh).endsWith('？')).toBe(true);
    expect(plain(option.after.en)).toBe('Its supply falls.');
    expect(option.sides).toEqual(['en']);
    expect(result.proposal.summary.en).toBe('Now about supply.');
    expect(result.proposal.warnings).toEqual([]);
  });

  it('rewrites a long question part by part and flags an answer the AI says no longer fits', () => {
    const ws = longPaper();
    const result = read(
      ws,
      reply([{ id: 'p1', en: 'Explain why a surplus arises.', zh: '解釋為何出現過剩。' }], { keyFits: 'no', keyWhy: { en: 'The answer explains a shortage.', zh: '答案解釋的是短缺。' } }),
      FOCUS,
      1,
    );
    if (result.kind !== 'proposal') throw new Error(result.kind);
    expect(result.proposal.changes.map((c) => c.label)).toEqual(['(a)']);
    expect(result.proposal.warnings).toEqual([{ code: 'answer', why: { en: 'The answer explains a shortage.', zh: '答案解釋的是短缺。' } }]);
  });

  it('never flags an answer when the question has none', () => {
    const ws = longPaper();
    const noKey = { ...ws, questions: [ws.questions[0], { ...(ws.questions[1] as StructuredQuestion), parts: (ws.questions[1] as StructuredQuestion).parts.map((p) => ({ ...p, answer: undefined })) }] };
    const result = read(noKey, reply([{ id: 'p2', en: 'Draw a diagram of the surplus.' }], { keyFits: 'no' }), FOCUS, 1);
    if (result.kind !== 'proposal') throw new Error(result.kind);
    expect(result.proposal.warnings).toEqual([]);
  });

  it('Reword: flags a lost number, options that moved and a key that moved; Change the focus lets numbers change', () => {
    const ws = paperOf(DEMAND);
    const numbers = reply([{ id: 'stem1', en: 'Suppose the price of Good X rises by 20%. Which of the following will happen?' }]);
    const reworded = read(ws, numbers, REWORD);
    if (reworded.kind !== 'proposal') throw new Error(reworded.kind);
    expect(reworded.proposal.warnings).toEqual([{ code: 'numbers', label: 'Stem', detail: '−10% +20%' }]);
    const focused = read(ws, numbers, FOCUS);
    if (focused.kind !== 'proposal') throw new Error(focused.kind);
    expect(focused.proposal.warnings).toEqual([]);

    const swapped = read(ws, reply([{ id: 'A', en: 'Its demand falls.' }, { id: 'B', en: 'Its quantity demanded falls.' }], { answer: 'B' }), REWORD);
    if (swapped.kind !== 'proposal') throw new Error(swapped.kind);
    expect(swapped.proposal.warnings).toEqual([{ code: 'order' }, { code: 'key', from: 'A', to: 'B' }]);
  });

  it('puts EDB forms in place of wrong ones in the rewritten 中文, and shows them', () => {
    const ws = paperOf(DEMAND);
    const result = read(
      ws,
      reply([{ id: 'B', en: 'Its supply rises.', zh: '其供給上升。' }, { id: 'C', en: 'Its supply rises sharply.', zh: '其供給大幅上升。' }]),
      FOCUS,
      0,
      fakeGlossary(),
    );
    if (result.kind !== 'proposal') throw new Error(result.kind);
    // B came back as C already reads once 供給 became 供應; C's change is offered with the EDB form.
    expect(result.proposal.changes.map((c) => [c.key, plain(c.after.zh)])).toEqual([
      ['B', '其供應上升。'],
      ['C', '其供應大幅上升。'],
    ]);
    expect(result.proposal.termFixes).toEqual([{ from: '供給', to: '供應' }, { from: '供給', to: '供應' }]);
  });

  // Live run k-0827: Reword wrote "The demand for the product is            ." with plain spaces for
  // the blank; the page collapsed them to "is .". Four or more spaces in a row are the blank the AI meant.
  it('a blank the AI wrote as a run of spaces comes back as a blank on the paper, in English and 中文', () => {
    const ws = paperOf({ ...DEMAND, stem: ['A firm raises its price and its total revenue falls. Its demand is', '某廠商提高價格，總收益下降。其需求'] });
    const result = read(ws, reply([{ id: 'stem1', en: 'Suppose a firm raises its price and its total revenue falls. Its demand is            .', zh: '假設某廠商提高價格，總收益下降。其需求是        。' }]), REWORD);
    expect(result.kind).toBe('proposal');
    if (result.kind !== 'proposal') return;
    const [stem] = result.proposal.changes;
    for (const side of ['en', 'zh'] as const) {
      const blank = stem.after[side].find((r) => r.underline && /^ {4,}$/.test(r.text));
      expect(blank, side).toBeDefined();
      expect(stem.after[side].map((r) => (r === blank ? '_' : r.text)).join('')).toBe(side === 'en' ? 'Suppose a firm raises its price and its total revenue falls. Its demand is _.' : '假設某廠商提高價格，總收益下降。其需求是_。');
    }
    // One or two spaces stay what they are.
    const spaced = read(ws, reply([{ id: 'stem1', en: 'Its demand is  elastic.' }]), REWORD);
    if (spaced.kind !== 'proposal') throw new Error('no proposal');
    expect(spaced.proposal.changes[0].after.en.some((r) => r.underline)).toBe(false);
  });

  it('reads a reply that changes nothing as unchanged', () => {
    const ws = paperOf(DEMAND);
    const result = read(ws, reply([{ id: 'A', en: 'Its quantity demanded falls.', zh: '其需求量下降。' }, { id: 'zz', en: 'Unknown.' }]));
    expect(result.kind).toBe('unchanged');
  });

  it('parses a reply in a fence and drops malformed fields', () => {
    const parsed = parseRewriteReply('```json\n{"fields":[{"id":"A","en":"x"},{"en":"no id"}],"answer":"b","keyFits":"maybe","keyWhy":"","summary":"s"}\n```');
    expect(parsed).toMatchObject({ fields: [{ id: 'A', en: 'x', zh: '' }], answer: 'B', keyFits: 'yes', summary: { en: 's', zh: '' } });
    expect(parseRewriteReply('not json')).toBeNull();
    expect(parseRewriteReply('{"items":[]}')).toBeNull();
  });
});

describe('the run', () => {
  const deps = (client: RewriteDeps['client'], glossary: RewriteDeps['glossary'] = null): RewriteDeps => ({ client, preset, glossary });

  it('sends one request a question, with the glossary lines for its words', async () => {
    const ws = longPaper();
    const questions = rewriteQuestions(ws, { kind: 'paper' });
    const client = scriptedClient([reply([{ id: 'A', en: 'Its supply falls.' }]), reply([{ id: 'p1', en: 'Explain why a surplus arises.' }])]);
    const progress: number[] = [];
    const run = await runRewrite(questions, FOCUS, deps(client, fakeGlossary()), signal, (done) => progress.push(done));
    expect(client.requests).toHaveLength(2);
    expect(run.results.map((r) => r.kind)).toEqual(['proposal', 'proposal']);
    expect(progress).toEqual([0, 1, 2]);
    const longPayload = JSON.parse(client.requests[1].turns[0].content);
    expect(longPayload.glossary.some((line: string) => line.includes('效率損失'))).toBe(true);
  });

  it('asks again once for an unreadable reply, then gives the question up', async () => {
    const ws = paperOf(DEMAND);
    const client = scriptedClient(['nonsense', 'still nonsense']);
    const run = await runRewrite([firstQ(ws)], REWORD, deps(client), signal);
    expect(client.requests).toHaveLength(2);
    expect(run.results).toEqual([{ kind: 'failed', questionId: ws.questions[0].id }]);
  });

  it('stops every question on a setup error, and sends the try not taken on Try again', async () => {
    const ws = longPaper();
    const fatal = new AiError({ kind: 'badKey', provider: 'openai', message: 'Bad key.', fatal: true, actions: [] });
    const client = scriptedClient([fatal]);
    const run = await runRewrite(rewriteQuestions(ws, { kind: 'paper' }), REWORD, deps(client), signal);
    expect(run.fatal?.kind).toBe('badKey');
    expect(client.requests).toHaveLength(1);

    const q = firstQ(ws);
    const before = scriptedClient([reply([{ id: 'A', en: 'Its supply falls.' }])]);
    const first = await runRewrite([q], FOCUS, deps(before), signal);
    if (first.results[0].kind !== 'proposal') throw new Error('no proposal');
    const again = scriptedClient([reply([{ id: 'A', en: 'Its supply rises.' }])]);
    await runRewrite([q], FOCUS, deps(again), signal, undefined, new Map([[q.questionId, first.results[0].proposal.changes]]));
    expect(JSON.parse(again.requests[0].turns[0].content).previous).toEqual([{ id: 'A', en: 'Its supply falls.' }]);
  });
});

describe('accepting', () => {
  it('writes every change of a question in one pass, and skips a text edited since', () => {
    const ws = longPaper();
    const q = firstQ(ws);
    const { codecs } = buildRequest(q, FOCUS, preset, signal);
    const result = proposalOf(q, parseRewriteReply(reply([{ id: 'stem1', en: 'New stem?', zh: '新題幹？' }, { id: 'A', en: 'New A.', zh: '新 A。' }]))!, codecs, FOCUS, null);
    if (result.kind !== 'proposal') throw new Error(result.kind);
    const applied = applyRewrite(ws, result.proposal.changes);
    expect(applied.applied).toBe(2);
    const texts = collectTexts(applied.worksheet).filter((s) => s.questionId === q.questionId).map((s) => plain(s.text.en));
    expect(texts).toContain('New stem?');
    expect(texts).toContain('New A.');
    // Accepting again: the texts moved on, nothing is written twice.
    expect(applyRewrite(applied.worksheet, result.proposal.changes)).toEqual({ worksheet: applied.worksheet, applied: 0 });
  });
});

describe('formatted options (k-0893)', () => {
  const formatted = () => {
    const ws = paperOf(DEMAND);
    const q = ws.questions[0] as import('@/model/types').McqQuestion;
    q.options[1].text = { en: [{ text: 'Its demand ', italic: true, fontSize: 16 }, { text: 'falls', bold: true, fontSize: 16 }, { text: '.', fontSize: 16 }], zh: [] };
    return ws;
  };

  it('a Modify that rewrites other options leaves a formatted option exactly as it was', () => {
    const ws = formatted();
    const q = firstQ(ws);
    const before = JSON.stringify((ws.questions[0] as import('@/model/types').McqQuestion).options[1].text);
    const { codecs } = buildRequest(q, FOCUS, preset, signal);
    const result = proposalOf(q, parseRewriteReply(reply([{ id: 'A', en: 'New A.' }]))!, codecs, FOCUS, null);
    if (result.kind !== 'proposal') throw new Error(result.kind);
    const applied = applyRewrite(ws, result.proposal.changes);
    expect(JSON.stringify((applied.worksheet.questions[0] as import('@/model/types').McqQuestion).options[1].text)).toBe(before);
  });

  it('a rewritten formatted option keeps its bold, italic and size', () => {
    const ws = formatted();
    const q = firstQ(ws);
    const { codecs } = buildRequest(q, FOCUS, preset, signal);
    const result = proposalOf(q, parseRewriteReply(reply([{ id: 'B', en: '<s1><i>Its supply </i><b>rises</b>.</s1>' }]))!, codecs, FOCUS, null);
    if (result.kind !== 'proposal') throw new Error(result.kind);
    const runs = ((applyRewrite(ws, result.proposal.changes).worksheet.questions[0] as import('@/model/types').McqQuestion).options[1].text.en);
    expect(runs.find((r) => r.text.includes('rises'))).toMatchObject({ bold: true });
    expect(runs.find((r) => r.text.includes('Its supply'))).toMatchObject({ italic: true });
    expect(runs.every((r) => r.fontSize === 16)).toBe(true);
  });
});
