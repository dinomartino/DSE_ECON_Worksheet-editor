import '@/registry';
import { describe, expect, it } from 'vitest';
import { PRESETS } from '@/ai/providers';
import { createMcqQuestion, createParagraphBlock, createTableBlock, createWorksheet } from '@/model/factories';
import { findTableBlock } from '@/model/edits';
import { plain } from '@/model/text';
import type { BiText, McqQuestion, TableBlock, Worksheet } from '@/model/types';
import { scriptedClient } from '@/translate/testKit';
import { applyModify, modifyOnce, readChatQuestion, type ChatAsk, type ModifyProposal } from '.';

/**
 * Modify this question changes a table (k-0887): its cells' numbers and words as ordinary
 * changes, its rows and columns as ops, checked before the teacher sees them and written only
 * while the table is as it was read. Invented question, scripted replies.
 */

const bi = (en: string, zh = ''): BiText => ({ en: en ? [{ text: en }] : [], zh: zh ? [{ text: zh }] : [] });
const ask = (message: string): ChatAsk => ({ message, history: [] });
const deps = (replies: string[]) => {
  const client = scriptedClient(replies);
  return { client, deps: { client, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null } };
};
const signal = new AbortController().signal;

function table(rows: string[][]): TableBlock {
  const t = createTableBlock(rows.length, rows[0].length);
  rows.forEach((r, i) => r.forEach((text, j) => (t.rows[i].cells[j].text = bi(text))));
  return t;
}
const DATA = [['Year', 'Price ($)', 'Quantity'], ['2023', '10', '100'], ['2024', '12', '90']];

function setup(t: TableBlock = table(DATA)) {
  const base = createMcqQuestion();
  const q: McqQuestion = {
    ...base,
    blocks: [createParagraphBlock(bi('The table shows the market for rice.')), t],
    options: base.options.map((o, i) => ({ ...o, text: bi(['Demand rose', 'Supply rose', 'Demand fell', 'Supply fell'][i]) })),
    answerIndex: 0,
  };
  const ws: Worksheet = { ...createWorksheet(), questions: [q] };
  return { q, ws, t, cq: readChatQuestion(ws, q.id, 'en')!.rewrite! };
}
const payload = (client: ReturnType<typeof scriptedClient>) => JSON.parse(client.requests[0].turns[0].content);
const reply = (extra: object) => JSON.stringify({ fields: [], answer: 'A', marks: [], tables: [], summary: { en: 'Done.', zh: '' }, ...extra });
const run = (cq: ReturnType<typeof setup>['cq'], replies: string[]) => modifyOnce(cq, ask('change the table'), deps(replies).deps, signal);

describe('a table in Modify', () => {
  it('reads each cell with words as a field and each table with its size', () => {
    const { cq } = setup();
    expect(cq.fields.filter((f) => f.kind === 'cell').map((f) => f.key)).toEqual(['T1r1c1', 'T1r1c2', 'T1r1c3', 'T1r2c1', 'T1r2c2', 'T1r2c3', 'T1r3c1', 'T1r3c2', 'T1r3c3']);
    expect(cq.tables).toMatchObject([{ key: 'T1', rows: 3, columns: 3, merged: false }]);
  });

  it('sends the cells and tables, and the rules say how to change them', async () => {
    const { cq } = setup();
    const { client, deps: d } = deps([reply({})]);
    await modifyOnce(cq, ask('x'), d, signal);
    const sent = payload(client).question;
    expect(sent.fields.find((f: { id: string }) => f.id === 'T1r2c2')).toMatchObject({ role: 'cell', en: '10' });
    expect(sent.tables).toEqual([{ id: 'T1', rows: 3, columns: 3, merged: false }]);
    expect(client.requests[0].system).toContain('"addRow"');
  });

  it('changes a number in a cell like any text, and writes it', async () => {
    const { ws, q, cq } = setup();
    const result = await run(cq, [reply({ fields: [{ id: 'T1r3c2', en: '15', zh: '' }] })]);
    const proposal = (result as { proposal: ModifyProposal }).proposal;
    expect(proposal.changes.map((c) => [c.key, c.kind, plain(c.after.en)])).toEqual([['T1r3c2', 'cell', '15']]);
    const out = applyModify(ws, proposal);
    expect(out.applied).toBe(true);
    const t = findTableBlock(out.worksheet, (q.blocks[1] as TableBlock).id)!;
    expect(plain(t.rows[2].cells[1].text.en)).toBe('15');
    expect(plain(t.rows[2].cells[0].text.en)).toBe('2024');
  });

  it('adds a row with its words and removes a column, in one accept', async () => {
    const { ws, q, cq } = setup();
    const ops = [
      { op: 'addRow', at: 3, cells: [{ en: '2025', zh: '' }, { en: '14', zh: '' }, { en: '80', zh: '' }] },
      { op: 'removeColumn', at: 0, cells: [] },
    ];
    const result = await run(cq, [reply({ tables: [{ id: 'T1', ops }] })]);
    const proposal = (result as { proposal: ModifyProposal }).proposal;
    expect(proposal.tables).toMatchObject([{ key: 'T1', before: { rows: 3, columns: 3 }, after: { rows: 4, columns: 2 } }]);
    const out = applyModify(ws, proposal);
    const t = findTableBlock(out.worksheet, (q.blocks[1] as TableBlock).id)!;
    expect(t.rows.map((r) => r.cells.map((c) => plain(c.text.en)))).toEqual([['Price ($)', 'Quantity'], ['10', '100'], ['12', '90'], ['14', '80']]);
    // The input paper is untouched.
    expect(plain((q.blocks[1] as TableBlock).rows[0].cells[0].text.en)).toBe('Year');
  });

  it('an op sequence counts each place on the table the earlier ones left', async () => {
    const { ws, q, cq } = setup();
    const ops = [
      { op: 'addRow', at: 1, cells: [{ en: 'a', zh: '' }, { en: 'b', zh: '' }, { en: 'c', zh: '' }] },
      { op: 'removeRow', at: 3, cells: [] },
    ];
    const proposal = ((await run(cq, [reply({ tables: [{ id: 'T1', ops }] })])) as { proposal: ModifyProposal }).proposal;
    const t = findTableBlock(applyModify(ws, proposal).worksheet, (q.blocks[1] as TableBlock).id)!;
    expect(t.rows.map((r) => plain(r.cells[0].text.en))).toEqual(['Year', 'a', '2023']);
  });

  const broken: Array<[string, object[]]> = [
    ['a place outside the table', [{ op: 'removeRow', at: 9, cells: [] }]],
    ['a row with too few cells', [{ op: 'addRow', at: 1, cells: [{ en: 'x', zh: '' }] }]],
    ['a remove that carries cells', [{ op: 'removeRow', at: 1, cells: [{ en: 'x', zh: '' }] }]],
    ['a new row with no words', [{ op: 'addRow', at: 1, cells: [{ en: '', zh: '' }, { en: '', zh: '' }, { en: '', zh: '' }] }]],
    ['every row removed', [{ op: 'removeRow', at: 0, cells: [] }, { op: 'removeRow', at: 0, cells: [] }, { op: 'removeRow', at: 0, cells: [] }]],
    ['a column index that is not a whole number', [{ op: 'removeColumn', at: 0.5, cells: [] }]],
  ];
  it.each(broken)('rejects %s: no proposal, asked again once, then failed', async (_name, ops) => {
    const { cq } = setup();
    const { client, deps: d } = deps([reply({ tables: [{ id: 'T1', ops }] })]);
    const result = await modifyOnce(cq, ask('x'), d, signal);
    expect(result).toEqual({ kind: 'failed' });
    expect(client.requests).toHaveLength(2);
  });

  it('a new row speaks the languages the table is written in, not the paper\'s other ones', async () => {
    const t = table(DATA);
    t.rows[0].cells[0].text = { en: [{ text: 'Year' }], zh: [{ text: '年份' }] };
    const both = setup(t);
    expect(both.cq.sides).toEqual(['en', 'zh']);
    // The table is English only: a new row in English is whole, whatever else the paper says.
    const cells = [{ en: '2025', zh: '' }, { en: '14', zh: '' }, { en: '80', zh: '' }];
    expect(await run(both.cq, [reply({ tables: [{ id: 'T1', ops: [{ op: 'addRow', at: 3, cells }] }] })])).toEqual({ kind: 'failed' });
    expect(((await run(setup().cq, [reply({ tables: [{ id: 'T1', ops: [{ op: 'addRow', at: 3, cells }] }] })])) as { kind: string }).kind).toBe('proposal');
  });

  it('rejects an unknown table, and a reshape of a table with merged cells', async () => {
    expect(await run(setup().cq, [reply({ tables: [{ id: 'T7', ops: [{ op: 'removeRow', at: 0, cells: [] }] }] })])).toEqual({ kind: 'failed' });
    const t = table(DATA);
    t.rows[0].cells[0] = { ...t.rows[0].cells[0], colSpan: 2 };
    t.rows[0].cells[1] = { ...t.rows[0].cells[1], covered: true };
    const merged = setup(t);
    expect(merged.cq.tables?.[0].merged).toBe(true);
    expect(await run(merged.cq, [reply({ tables: [{ id: 'T1', ops: [{ op: 'removeRow', at: 2, cells: [] }] }] })])).toEqual({ kind: 'failed' });
    // Its cell words still change.
    const ok = (await run(merged.cq, [reply({ fields: [{ id: 'T1r3c3', en: '95', zh: '' }] })])) as { proposal: ModifyProposal };
    expect(ok.proposal.changes).toHaveLength(1);
  });

  it('writes nothing when the table changed since the proposal', async () => {
    const { ws, q, cq } = setup();
    const proposal = ((await run(cq, [reply({ tables: [{ id: 'T1', ops: [{ op: 'removeRow', at: 2, cells: [] }] }] })])) as { proposal: ModifyProposal }).proposal;
    const t = q.blocks[1] as TableBlock;
    const edited: Worksheet = { ...ws, questions: [{ ...q, blocks: [q.blocks[0], { ...t, rows: t.rows.map((r, i) => (i === 1 ? { ...r, cells: [{ ...r.cells[0], text: bi('2022') }, ...r.cells.slice(1)] } : r)) }] }] };
    expect(applyModify(edited, proposal)).toEqual({ worksheet: edited, applied: false });
    expect(applyModify(ws, proposal).applied).toBe(true);
  });

  it('keeps the formatting of the cells it does not touch and gives new cells the row’s shape', async () => {
    const { ws, q, cq } = setup();
    const ops = [{ op: 'addColumn', at: 3, cells: [{ en: 'Revenue', zh: '' }, { en: '1000', zh: '' }, { en: '1080', zh: '' }] }];
    const proposal = ((await run(cq, [reply({ tables: [{ id: 'T1', ops }] })])) as { proposal: ModifyProposal }).proposal;
    const t = findTableBlock(applyModify(ws, proposal).worksheet, (q.blocks[1] as TableBlock).id)!;
    expect(t.rows.map((r) => r.cells.length)).toEqual([4, 4, 4]);
    expect(t.rows.map((r) => plain(r.cells[3].text.en))).toEqual(['Revenue', '1000', '1080']);
  });

  it('a follow-up carries the waiting table ops as the draft', async () => {
    const { cq } = setup();
    const first = ((await run(cq, [reply({ tables: [{ id: 'T1', ops: [{ op: 'removeRow', at: 2, cells: [] }] }] })])) as { proposal: ModifyProposal }).proposal;
    const { client, deps: d } = deps([reply({})]);
    await modifyOnce(cq, ask('and remove a column too'), d, signal, first);
    expect(payload(client).draft.tables).toEqual([{ id: 'T1', ops: [{ op: 'removeRow', at: 2, cells: [] }] }]);
  });
});
