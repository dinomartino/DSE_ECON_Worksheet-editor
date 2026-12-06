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

/** A valid MC draft as an AI app would send it to add_questions. */
export const MC = {
  kind: 'mcq',
  stem: { en: 'Which of the following is **NOT** a factor of production?', zh: '下列哪項**不是**生產要素？' },
  options: [
    { en: 'land', zh: '土地' },
    { en: 'labour', zh: '勞動' },
    { en: 'money', zh: '金錢' },
    { en: 'capital', zh: '資本' },
  ],
  answer: 'C',
  topics: ['B'],
};

/** A valid structured draft for add_questions. */
export const LQ = {
  kind: 'structured',
  stem: { en: 'The government imposes a price ceiling on rice.', zh: '政府對米實施價格上限。' },
  parts: [
    { stem: { en: 'Explain whether there is a shortage.', zh: '解釋會否出現短缺。' }, marks: 2, answer: { en: 'Yes, below equilibrium price.', zh: '會，低於均衡價格。' }, points: [{ text: { en: 'Below equilibrium', zh: '低於均衡' }, marks: 1 }, { text: { en: 'Qd > Qs', zh: '需求量大於供應量' }, marks: 1 }] },
  ],
};
