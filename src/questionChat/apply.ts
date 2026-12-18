import { biText, hasText, schemeOf } from '@/generate/build';
import { answerSpaceFor } from '@/generate/recipe';
import type { McqDraft, StructuredDraft } from '@/generate/types';
import { createParagraphBlock, createPart, newId } from '@/model/factories';
import type { ContentBlock, McqOption, McqQuestion, Question, QuestionPart, StructuredQuestion, Worksheet } from '@/model/types';
import { applyPolishEdits } from '@/polish/apply';
import { applyMarks } from '@/rewrite/marks';
import { applyTableOps, tableBaseline } from '@/rewrite/tables';
import { findDiagramBlock, findTableBlock, replaceBlockById } from '@/model/edits';
import { applyDiagramOps, diagramBaseline, diagramViewOf } from '@/rewrite/diagrams';
import { baselineOf, isFigure } from './context';
import type { DraftProposal, ModifyProposal } from './types';

/**
 * Accepting a chat's proposal (u-x2xl), pure: the worksheet with the one question changed in
 * place, its id, number, place, tags and settings kept; or `applied: false` (the worksheet
 * untouched) when the question changed since the proposal was made. All or nothing: a proposal
 * is never half written.
 */

export interface ApplyResult {
  worksheet: Worksheet;
  applied: boolean;
}

const LETTERS = 'ABCDEFGH';
const figures = (blocks: readonly ContentBlock[] | undefined): ContentBlock[] => (blocks ?? []).filter(isFigure);

function omit<T extends object, K extends keyof T>(value: T, ...keys: K[]): Omit<T, K> {
  const copy = { ...value };
  for (const key of keys) delete copy[key];
  return copy;
}

function draftMcq(q: McqQuestion, d: McqDraft): McqQuestion {
  const options = d.options.map((text, i): McqOption => {
    const old = q.options[i];
    // Its picture and its pinned letter stay; a rationale was about the old words.
    return old ? { ...omit(old, 'rationale'), text: biText(text) } : { id: newId(), text: biText(text) };
  });
  const base = omit(q, 'statements', 'explanation');
  return {
    ...base,
    blocks: [createParagraphBlock(biText(d.stem)), ...figures(q.blocks)],
    ...(d.statements.length ? { statements: d.statements.map(biText) } : {}),
    options,
    answerIndex: d.answerIndex,
    ...(hasText(d.explanation) ? { explanation: biText(d.explanation) } : {}),
    aiMade: true,
  };
}

/** A part's figures, its sub-parts' with them: they stay with the part at the same place. */
const partFigures = (part: QuestionPart): ContentBlock[] => [...figures(part.blocks), ...(part.subParts ?? []).flatMap((sub) => figures(sub.blocks))];

function draftStructured(q: StructuredQuestion, d: StructuredDraft, answerSpace: boolean): StructuredQuestion {
  const last = d.parts.length - 1;
  const parts = d.parts.map((p, i): QuestionPart => {
    const old = q.parts[i];
    // Figures of old parts past the new last one go with the last, never lost.
    const extra = i === last ? q.parts.slice(d.parts.length).flatMap((rest) => [...figures(rest.blocksBefore), ...partFigures(rest)]) : [];
    const kept = old
      ? omit(old, 'subParts', 'answer', 'scheme', 'answerDiagram', 'answerBlocks', 'blocksBefore')
      : { ...createPart() };
    const before = old ? figures(old.blocksBefore) : [];
    const scheme = schemeOf(p);
    // The teacher's count always wins over the default (k-0972): a part's own, or for the first
    // part of a question that had none, the lines the question carried itself.
    const teacher = old ? old.answerSpace : i === 0 && q.parts.length === 0 ? q.answerSpace : undefined;
    const space = teacher ?? (answerSpace ? answerSpaceFor(p.marks) : undefined);
    return {
      ...omit(kept, 'answerSpace'),
      ...(before.length ? { blocksBefore: before } : {}),
      blocks: [createParagraphBlock(biText(p.stem)), ...(old ? partFigures(old) : []), ...extra],
      marks: p.marks,
      ...(hasText(p.answer) ? { answer: biText(p.answer) } : {}),
      ...(scheme ? { scheme } : {}),
      ...(space !== undefined ? { answerSpace: space } : {}),
    };
  });
  // The essay-only answer prints only without parts; the draft has parts, so it goes.
  const base = omit(q, 'answer', 'scheme', 'answerDiagram', 'answerBlocks');
  return { ...base, blocks: [createParagraphBlock(biText(d.stem)), ...figures(q.blocks)], parts, aiMade: true };
}

/** The question written whole from the draft, while it is still as it was when sent. */
export function applyDraft(ws: Worksheet, proposal: DraftProposal, baseline: string, opts: { answerSpace: boolean }): ApplyResult {
  const at = ws.questions.findIndex((q) => q.id === proposal.questionId);
  const q = at >= 0 ? ws.questions[at] : undefined;
  if (!q || baselineOf(q) !== baseline) return { worksheet: ws, applied: false };
  const d = proposal.draft;
  let next: Question;
  if (q.type === 'mcq' && d.kind === 'mcq') next = draftMcq(q, d);
  else if (q.type === 'structured' && d.kind === 'structured') next = draftStructured(q, d, opts.answerSpace);
  else return { worksheet: ws, applied: false };
  const questions = ws.questions.slice();
  questions[at] = next;
  return { worksheet: { ...ws, questions }, applied: true };
}

/** Every changed text, mark and the moved key, or nothing when any of them changed since. */
export function applyModify(ws: Worksheet, proposal: ModifyProposal): ApplyResult {
  const q = ws.questions.find((x) => x.id === proposal.questionId);
  if (!q) return { worksheet: ws, applied: false };
  // A table is reshaped only while it is as it was read; its cell words are guarded one by one below.
  const reshaped = (proposal.tables ?? []).map((change) => ({ change, table: findTableBlock(ws, change.blockId) }));
  if (reshaped.some(({ change, table }) => !table || tableBaseline(table) !== change.baseline)) return { worksheet: ws, applied: false };
  const figures = (proposal.diagrams ?? []).map((change) => ({ change, block: findDiagramBlock(ws, change.blockId) }));
  if (figures.some(({ change, block }) => !block || diagramBaseline(block) !== change.baseline)) return { worksheet: ws, applied: false };
  const texts = applyPolishEdits(ws, proposal.changes);
  if (texts.applied !== proposal.changes.length) return { worksheet: ws, applied: false };
  const marks = applyMarks(texts.worksheet, proposal.questionId, proposal.marks);
  if (marks.applied !== proposal.marks.length) return { worksheet: ws, applied: false };
  let shapedWs = marks.worksheet;
  for (const { change } of reshaped) {
    const now = findTableBlock(shapedWs, change.blockId);
    if (!now) return { worksheet: ws, applied: false };
    shapedWs = replaceBlockById(shapedWs, change.blockId, applyTableOps(now, change.ops));
  }
  for (const { change } of figures) {
    const now = findDiagramBlock(shapedWs, change.blockId);
    const view = diagramViewOf(findDiagramBlock(ws, change.blockId), '');
    if (!now || !view) return { worksheet: ws, applied: false };
    shapedWs = replaceBlockById(shapedWs, change.blockId, { ...now, diagram: applyDiagramOps(view, now.diagram, change.ops) });
  }
  const edits = { worksheet: shapedWs, applied: texts.applied + marks.applied + reshaped.length + figures.length };
  if (!proposal.answer) return { worksheet: edits.worksheet, applied: edits.applied > 0 };
  if (q.type !== 'mcq') return { worksheet: ws, applied: false };
  const from = LETTERS.indexOf(proposal.answer.from);
  const to = LETTERS.indexOf(proposal.answer.to);
  if (q.answerIndex !== from || to < 0 || to >= q.options.length) return { worksheet: ws, applied: false };
  const questions = edits.worksheet.questions.map((x) => (x.id === q.id && x.type === 'mcq' ? { ...x, answerIndex: to } : x));
  return { worksheet: { ...edits.worksheet, questions }, applied: true };
}
