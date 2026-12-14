import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PRESETS } from '@/ai/providers';
import { findDiagramBlock, findTableBlock } from '@/model/edits';
import { createDiagramBlock, createParagraphBlock, createPart, createStructuredQuestion, createTableBlock, createWorksheet } from '@/model/factories';
import { plain } from '@/model/text';
import type { BiText, StructuredQuestion, TableBlock } from '@/model/types';
import { scriptedClient } from '@/translate/testKit';

// A server render reads zustand's initial state; read the live ones so setState shows.
vi.mock('@/store/worksheetStore', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/store/worksheetStore')>();
  const store = real.useWorksheetStore;
  const live = <T,>(select: (s: ReturnType<typeof store.getState>) => T): T => select(store.getState());
  return { ...real, useWorksheetStore: Object.assign(live, store) };
});
vi.mock('@/components/questionChat/chatStore', async (importOriginal) => {
  const real = await importOriginal<typeof import('./chatStore')>();
  const store = real.useQuestionChat;
  const live = <T,>(select: (s: ReturnType<typeof store.getState>) => T): T => select(store.getState());
  return { ...real, useQuestionChat: Object.assign(live, store) };
});

const { useWorksheetStore } = await import('@/store/worksheetStore');
const { setQuestionChatEnv, useQuestionChat, openQuestionChat, paneSessionFor } = await import('./chatStore');
const { QuestionThread } = await import('@/components/studio/panel/QuestionThread');

/**
 * The ✦ Write chat shows a Modify proposal's table and figure changes (k-0887) beside the text
 * changes, and Accept writes them all as one undo step.
 */

const bi = (en: string): BiText => ({ en: [{ text: en }], zh: [] });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const op = (o: object) => ({ op: 'moveCurve', id: '', x: 0, y: 0, value: 0, values: [], points: [], label: { en: '', zh: '' }, ...o });

function table(): TableBlock {
  const t = createTableBlock(2, 2);
  [['Year', 'Price'], ['2023', '10']].forEach((r, i) => r.forEach((text, j) => (t.rows[i].cells[j].text = bi(text))));
  return t;
}

async function run(reply: object) {
  const tbl = table();
  const figure = createDiagramBlock('supply-demand');
  const lq: StructuredQuestion = {
    ...createStructuredQuestion(),
    blocks: [createParagraphBlock(bi('Rice is sold.')), tbl],
    parts: [{ ...createPart(), blocks: [createParagraphBlock(bi('Explain.')), figure], marks: 3 }],
  };
  useWorksheetStore.getState().replaceWorksheet({ ...createWorksheet(), questions: [lq] });
  useWorksheetStore.setState({ mode: { ...useWorksheetStore.getState().mode, language: 'en' } });
  const client = scriptedClient([JSON.stringify({ fields: [], answer: '', marks: [], tables: [], diagrams: [], summary: { en: 'Done.', zh: '' }, ...reply })]);
  setQuestionChatEnv({ resolve: async () => ({ ok: true, deps: { client, preset: { ...PRESETS.mentor, concurrency: 1 }, glossary: null } }) });
  openQuestionChat(lq.id, 'modify');
  useQuestionChat.getState().setText('change them');
  useQuestionChat.getState().send();
  await settle();
  await settle();
  const session = paneSessionFor(useQuestionChat.getState().session, useWorksheetStore.getState().worksheet.id)!;
  return { lq, tbl, figure, html: renderToStaticMarkup(<QuestionThread session={session} current />) };
}
const lastAi = () => (useQuestionChat.getState().session?.turns ?? []).filter((t) => t.who === 'ai').at(-1)!;

afterEach(() => {
  setQuestionChatEnv(null);
  useQuestionChat.getState().close();
});

describe('Modify shows and writes table and figure changes', () => {
  it('lists a changed cell, a reshaped table and a moved curve, writes nothing before Accept, then all of it in one undo step', async () => {
    const { tbl, figure, html } = await run({
      fields: [{ id: 'T1r2c2', en: '12', zh: '' }],
      tables: [{ id: 'T1', ops: [{ op: 'addRow', at: 2, cells: [{ en: '2024', zh: '' }, { en: '14', zh: '' }] }] }],
      diagrams: [{ id: 'G1', ops: [op({ op: 'moveCurve', id: 'c1', x: -0.05 })] }],
    });
    expect(html).toContain('Table 1, row 2, column 2');
    expect(html).toContain('data-table-change="T1"');
    expect(html).toContain('data-diagram-change="G1"');
    expect(html).toContain('Figure 1: Move D left 5%');
    const ws = () => useWorksheetStore.getState().worksheet;
    expect(findTableBlock(ws(), tbl.id)!.rows).toHaveLength(2);
    useQuestionChat.getState().accept(lastAi().id);
    expect(findTableBlock(ws(), tbl.id)!.rows.map((r) => plain(r.cells[1].text.en))).toEqual(['Price', '12', '14']);
    expect(findDiagramBlock(ws(), figure.id)!.diagram.curves[0].points).not.toEqual(figure.diagram.curves[0].points);
    useWorksheetStore.getState().undo();
    expect(findTableBlock(ws(), tbl.id)!.rows).toHaveLength(2);
    expect(plain(findTableBlock(ws(), tbl.id)!.rows[1].cells[1].text.en)).toBe('10');
    expect(findDiagramBlock(ws(), figure.id)!.diagram).toEqual(figure.diagram);
  });
});
