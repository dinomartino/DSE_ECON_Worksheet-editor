import { bi } from '@/model/text';
import { createMcqQuestion, createParagraphBlock, createStructuredQuestion, createWorksheet } from '@/model/factories';
import type { Worksheet } from '@/model/types';
import { useWorksheetStore } from '@/store/worksheetStore';
import type { ToolContext } from './types';

/** A two-question paper: an MC (topic C) and a structured question. */
export function samplePaper(): Worksheet {
  const ws = createWorksheet();
  const mc = createMcqQuestion();
  mc.blocks = [createParagraphBlock(bi('Which of the following is a public good?', '下列哪項是公共財品？'))];
  mc.tags = ['C'];
  const lq = createStructuredQuestion();
  lq.blocks = [createParagraphBlock(bi('Study the table below about the market for rice.', '細閱下表有關米的市場。'))];
  return {
    ...ws,
    title: bi('Unit test', '單元測驗'),
    questions: [mc, lq],
    flow: [...ws.flow, { type: 'question', id: mc.id }, { type: 'question', id: lq.id }],
  };
}

/** Load `worksheet` into the real editor store and read it through a tool context. */
export function openInStore(worksheet: Worksheet, editorOpen = true): ToolContext {
  useWorksheetStore.getState().replaceWorksheet(worksheet);
  return { state: () => useWorksheetStore.getState(), editorOpen: () => editorOpen, clientName: 'Claude' };
}
