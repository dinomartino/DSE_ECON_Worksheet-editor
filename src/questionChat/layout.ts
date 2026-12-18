import { answerBlocksOf, withAnswerBlocks } from '@/model/answerBlocks';
import { createParagraphBlock, newId } from '@/model/factories';
import { isSchemeEmpty, schemeLevels, schemeRoutes, statedContentMax } from '@/model/markScheme';
import type { MarkScheme } from '@/model/markSchemeTypes';
import { plain } from '@/model/text';
import type { BiText, ContentBlock, QuestionPart, QuestionSubPart, RichText, StructuredQuestion, Worksheet } from '@/model/types';
import { blocksText } from '@/lqDraft/exampleText';
import { layoutOnly, lettersAsked, MAX_PARTS } from '@/lqDraft/layout';
import { outline, readLayoutEdit, type LayoutEdit, type LayoutRef, type OutlineItem } from '@/lqDraft/layoutEdit';
import type { LqDraft, PartDraft, SchemeDraft } from '@/lqDraft/types';
import { baselineOf } from './context';
import type { LayoutProposal } from './types';

/**
 * Changing the layout of a long question already on the paper (k-0970, user u-uepu): "Q6: make
 * it (a) and (b) only", "merge (b) and (c)", "move (c) before (b)", "put (b) and (c) under one
 * part as (i) and (ii)". The
 * steps the words name are made here, on the computer, without the AI: the parts' own words,
 * figures, marks, marking schemes, answers and answer lines move with them, exactly, and the
 * teacher's own number of answer lines is kept (k-0972): two parts merged keep both rooms, an
 * opened-out group gives its room to its last part. Nothing is written until Accept.
 *
 * A step that cannot be made exactly (a shared "(5 marks)" over (i) and (ii) with no marks of
 * their own, a marking scheme with levels to join) is not guessed at: it is said why
 * (`LayoutRefusal`). A part's new marks ("(a) 3 marks, (b) 5") stay Modify's, as before: its
 * card shows each part's marks before and after, and it changes the marking points' marks with
 * them (`rewrite/marks.ts`), which no rule here could. A split needs new words: `./split.ts`.
 */

const MAX_SUBS = 4;

/** One question layout step, read from the teacher's words (never new marks: those are Modify's). */
export type QuestionLayoutStep = Exclude<LayoutEdit, { kind: 'marks' }>;

/** Why a layout step asked for cannot be made exactly on the computer. */
export type LayoutRefusal =
  /** A shared marks label over sub-parts that carry none: which sub-part gets which marks is unknown. */
  | 'shared'
  /** Two marking schemes that cannot be joined as they are (levels, EC, a stated content mark, OR routes). */
  | 'scheme'
  /** Two answer graphs, or an answer written for a whole group that has no part of its own to go with. */
  | 'answer'
  /** A part's lead-in (printed above its number) would end up inside another part's words. */
  | 'leadIn'
  /** More than five parts, or more than four sub-parts in one part, or none left. */
  | 'size'
  /** A part holding sub-parts cannot be merged or grouped again. */
  | 'group'
  /** Places in two different lists ("swap (a) and (b)(ii)"), or a move against a place that goes. */
  | 'cross';

export type LayoutMade = { ok: true; question: StructuredQuestion } | { ok: false; why: LayoutRefusal };

// ---- reading the question as a layout ----

const textOf = (blocks: readonly ContentBlock[] | undefined): { en: string; zh: string } => ({
  en: blocksText(blocks ?? [], 'en').join(' '),
  zh: blocksText(blocks ?? [], 'zh').join(''),
});
const NO_SCHEME: SchemeDraft = { groups: [] };
const SOME_SCHEME: SchemeDraft = { groups: [{ heading: { en: '', zh: '' }, each: 0, take: 0, max: 0, points: [{ text: { en: '', zh: '' }, marks: 0, alternatives: [] }] }] };
const shared = (part: QuestionPart) => (part.subParts?.length ?? 0) > 0 && part.subParts!.every((s) => s.marks === undefined);

/**
 * The question's layout as the layout readers take it: each part's and sub-part's words, marks
 * and whether it has a scheme. A shared label's marks are shown on its last sub-part, where they print.
 */
export function layoutShape(question: StructuredQuestion): LqDraft {
  const parts = question.parts.map((part): PartDraft => {
    const subs = part.subParts ?? [];
    const subParts = subs.map((s, i) => ({
      text: textOf(s.blocks),
      marks: s.marks ?? (shared(part) && i === subs.length - 1 ? (part.marks ?? 0) : 0),
      scheme: isSchemeEmpty(s.scheme) ? NO_SCHEME : SOME_SCHEME,
    }));
    return { text: textOf(part.blocks), marks: subs.length ? 0 : (part.marks ?? 0), scheme: isSchemeEmpty(part.scheme) ? NO_SCHEME : SOME_SCHEME, subParts };
  });
  return { stem: textOf(question.blocks), parts };
}

/**
 * The question's layout as the card prints it, leaf by leaf: "(a) 2 marks · Define 'legal entity'…".
 * A lone part prints "(a)" on the paper (`registry/structured.ts`), unlike a draft's one task.
 */
export const questionOutline = (question: StructuredQuestion): OutlineItem[] =>
  question.parts.length ? outline(layoutShape(question)).map((item) => (item.label ? item : { ...item, label: '(a)' })) : [];

/** "Q6:", "question 6", "第 6 題": the question named, not a word of the request. */
const QUESTION_NAMED = /\b(?:q|question|qn)\s*\.?\s*\d+\b\s*[:：,]?|第\s*\d+\s*題\s*[:：,，]?/gi;

/**
 * The layout step the teacher's words ask of this question, when they ask for that and nothing
 * else; undefined when they ask for more (the AI's, Modify), or for no step these can read.
 */
export function readQuestionLayout(text: string, question: StructuredQuestion): QuestionLayoutStep | undefined {
  if (!question.parts.length) return undefined;
  const words = text.replace(QUESTION_NAMED, ' ');
  const shape = layoutShape(question);
  if (!layoutOnly(words)) return undefined;
  const edit = readLayoutEdit(words, shape);
  if (!edit || edit.kind === 'marks') return undefined;
  // "only (a), (b) and (c)" when opening out makes two: not what was asked.
  if (edit.kind === 'lift') {
    const count = lettersAsked(words);
    const after = question.parts.reduce((n, p, i) => n + (edit.parts.includes(i) ? (p.subParts?.length ?? 1) : 1), 0);
    if (count !== undefined && count !== after) return undefined;
  }
  return edit;
}

// ---- making it ----

const hasWords = (text: RichText | undefined) => plain(text).trim() !== '';
const paragraphEmpty = (b: ContentBlock) => b.kind === 'paragraph' && !hasWords(b.text.en) && !hasWords(b.text.zh);
/** The blocks that print something (a wrapper's lone empty paragraph prints nothing). */
const printed = (blocks: readonly ContentBlock[] | undefined): ContentBlock[] => (blocks ?? []).filter((b) => !paragraphEmpty(b));

const sum = (a: number | undefined, b: number | undefined): number | undefined => (a === undefined && b === undefined ? undefined : (a ?? 0) + (b ?? 0));

function joinRich(a: RichText | undefined, b: RichText | undefined, gap: string): RichText {
  if (!hasWords(a)) return b ?? [];
  if (!hasWords(b)) return a ?? [];
  return [...a!, { text: gap }, ...b!];
}
function joinBi(a: BiText | undefined, b: BiText | undefined): BiText | undefined {
  if (!a && !b) return undefined;
  const joined = { en: joinRich(a?.en, b?.en, ' '), zh: joinRich(a?.zh, b?.zh, '') };
  return hasWords(joined.en) || hasWords(joined.zh) ? joined : undefined;
}

/** One marking scheme from two: one route's groups after the other's. Undefined when they cannot be joined as they are. */
function joinSchemes(a: MarkScheme | undefined, b: MarkScheme | undefined): MarkScheme | undefined | 'no' {
  if (isSchemeEmpty(b)) return a;
  if (isSchemeEmpty(a)) return b;
  const plainScheme = (s: MarkScheme) => !schemeLevels(s).length && !s.ec && statedContentMax(s) === undefined && schemeRoutes(s).length === 1;
  if (!plainScheme(a!) || !plainScheme(b!)) return 'no';
  const [ra] = schemeRoutes(a);
  const [rb] = schemeRoutes(b);
  return { ...a!, routes: [{ ...ra, groups: [...ra.groups, ...rb.groups] }] };
}

/** What a leaf (a part with no sub-parts, or a sub-part) carries besides its id. */
type LeafBody = Omit<QuestionSubPart, 'id'>;

function bodyOf(leaf: QuestionPart | QuestionSubPart): LeafBody {
  const { id: _id, ...rest } = leaf as QuestionPart;
  void _id;
  delete (rest as Partial<QuestionPart>).blocksBefore;
  delete (rest as Partial<QuestionPart>).subParts;
  return rest;
}

/** Two leaves as one: words one after the other, marks, schemes, answers and answer lines added up. */
function joinLeaves(a: LeafBody, b: LeafBody): LeafBody | LayoutRefusal {
  const scheme = joinSchemes(a.scheme, b.scheme);
  if (scheme === 'no') return 'scheme';
  if (a.answerGraph && b.answerGraph) return 'answer';
  const blocks = [...printed(a.blocks), ...printed(b.blocks)];
  const out: LeafBody = { ...a, blocks: blocks.length ? blocks : a.blocks };
  const marks = sum(a.marks, b.marks);
  if (marks === undefined) delete out.marks;
  else out.marks = marks;
  if (scheme) out.scheme = scheme;
  else delete out.scheme;
  const answer = joinBi(a.answer, b.answer);
  if (answer) out.answer = answer;
  else delete out.answer;
  const space = sum(a.answerSpace, b.answerSpace);
  if (space !== undefined) out.answerSpace = space;
  if (b.answerGraph) out.answerGraph = b.answerGraph;
  const tags = [...new Set([...(a.tags ?? []), ...(b.tags ?? [])])];
  if (tags.length) out.tags = tags;
  delete out.answerDiagram;
  delete out.answerBlocks;
  return withAnswerBlocks(out, [...answerBlocksOf(a), ...answerBlocksOf(b)]);
}

const asSub = (part: QuestionPart): QuestionSubPart => ({ id: part.id, ...bodyOf(part) });
const asPart = (sub: QuestionSubPart): QuestionPart => ({ ...sub });

/** A part's own answer (written for its whole group, printed after it). */
const groupAnswer = (part: QuestionPart) => hasWords(part.answer?.en) || hasWords(part.answer?.zh) || answerBlocksOf(part).length > 0 || part.answerGraph !== undefined;

/**
 * A part left holding one sub-part is a part again: its lead-in, then the sub-part's words, the
 * sub-part's marks (the shared label's when it has none), both schemes, the group's answer lines added.
 */
function settle(part: QuestionPart): QuestionPart | LayoutRefusal {
  if (part.subParts?.length !== 1) return part;
  const [only] = part.subParts;
  const outer: LeafBody = { ...bodyOf(part), blocks: printed(part.blocks) };
  if (only.marks !== undefined) delete outer.marks;
  const joined = joinLeaves(outer, bodyOf(only));
  if (typeof joined === 'string') return joined;
  return { id: part.id, ...(part.blocksBefore?.length ? { blocksBefore: part.blocksBefore } : {}), ...joined };
}

/** Within one list (the parts, or one part's sub-parts): the step's new order of the old places, or what it merges. */
function reordered(length: number, edit: LayoutEdit, idx: (r: LayoutRef) => number): number[] | undefined {
  const order = Array.from({ length }, (_, i) => i);
  switch (edit.kind) {
    case 'swap': {
      const [a, b] = [idx(edit.a), idx(edit.b)];
      [order[a], order[b]] = [order[b], order[a]];
      return order;
    }
    case 'move': {
      const from = idx(edit.ref);
      const rest = order.filter((i) => i !== from);
      const at = edit.to === 'first' ? 0 : edit.to === 'last' ? rest.length : 'before' in edit.to ? rest.indexOf(idx(edit.to.before)) : rest.indexOf(idx(edit.to.after)) + 1;
      if (at < 0) return undefined;
      rest.splice(at, 0, from);
      return rest;
    }
    case 'order':
      return edit.parts;
    default:
      return undefined;
  }
}

/** Merges the listed items of one list into the first of them. */
function mergedList<T extends QuestionPart | QuestionSubPart>(list: readonly T[], picked: number[], make: (body: LeafBody, first: T) => T): T[] | LayoutRefusal {
  const sorted = [...new Set(picked)].sort((x, y) => x - y);
  let body: LeafBody | LayoutRefusal = bodyOf(list[sorted[0]]);
  for (const i of sorted.slice(1)) {
    if (typeof body === 'string') break;
    body = joinLeaves(body, bodyOf(list[i]));
  }
  if (typeof body === 'string') return body;
  const merged = make(body, list[sorted[0]]);
  return list.flatMap((item, i) => (i === sorted[0] ? [merged] : sorted.includes(i) ? [] : [item]));
}

function siblings(refs: readonly LayoutRef[]): 'parts' | number | undefined {
  if (refs.every((r) => r.sub === undefined)) return 'parts';
  const part = refs[0].part;
  return refs.every((r) => r.sub !== undefined && r.part === part) ? part : undefined;
}

function partsStep(question: StructuredQuestion, edit: LayoutEdit): QuestionPart[] | LayoutRefusal | undefined {
  const parts = question.parts;
  switch (edit.kind) {
    case 'lift': {
      const out: QuestionPart[] = [];
      for (const [i, part] of parts.entries()) {
        if (!edit.parts.includes(i) || !part.subParts?.length) {
          out.push(part);
          continue;
        }
        if (shared(part)) return 'shared';
        if (!isSchemeEmpty(part.scheme) || groupAnswer(part)) return 'answer';
        const lifted = part.subParts.map(asPart);
        // The group's lead-in prints above the first of them; its answer lines after the last.
        const leadIn = [...(part.blocksBefore ?? []), ...printed(part.blocks)];
        if (leadIn.length) lifted[0] = { ...lifted[0], blocksBefore: leadIn };
        if (part.answerSpace !== undefined) {
          const last = lifted[lifted.length - 1];
          lifted[lifted.length - 1] = { ...last, answerSpace: (last.answerSpace ?? 0) + part.answerSpace };
        }
        if (part.tags?.length) for (const [j, p] of lifted.entries()) if (!p.tags?.length) lifted[j] = { ...p, tags: part.tags };
        out.push(...lifted);
      }
      return out;
    }
    case 'nest': {
      const picked = [...edit.parts].sort((a, b) => a - b);
      if (picked.some((i) => parts[i].subParts?.length)) return 'group';
      if (picked.slice(1).some((i) => parts[i].blocksBefore?.length)) return 'leadIn';
      if (picked.length > MAX_SUBS) return 'size';
      const first = parts[picked[0]];
      const group: QuestionPart = {
        id: newId(),
        ...(first.blocksBefore?.length ? { blocksBefore: first.blocksBefore } : {}),
        blocks: [createParagraphBlock()],
        subParts: picked.map((i) => asSub(parts[i])),
      };
      return parts.flatMap((p, i) => (i === picked[0] ? [group] : picked.includes(i) ? [] : [p]));
    }
    case 'order':
      return edit.parts.map((i) => parts[i]);
    case 'marks':
      return undefined;
    default: {
      const refs = edit.kind === 'swap' ? [edit.a, edit.b] : edit.kind === 'move' ? [edit.ref, ...(typeof edit.to === 'object' ? ['before' in edit.to ? edit.to.before : edit.to.after] : [])] : edit.refs;
      const list = siblings(refs);
      if (list === undefined) return 'cross';
      if (list === 'parts') {
        if (edit.kind === 'remove') {
          const gone = new Set(refs.map((r) => r.part));
          return parts.filter((_, i) => !gone.has(i));
        }
        if (edit.kind === 'merge') {
          if (refs.some((r) => parts[r.part].subParts?.length)) return 'group';
          const later = [...new Set(refs.map((r) => r.part))].sort((a, b) => a - b).slice(1);
          if (later.some((i) => parts[i].blocksBefore?.length)) return 'leadIn';
          return mergedList(parts, refs.map((r) => r.part), (body, first) => ({ id: first.id, ...(first.blocksBefore?.length ? { blocksBefore: first.blocksBefore } : {}), ...body }));
        }
        const order = reordered(parts.length, edit, (r) => r.part);
        return order ? order.map((i) => parts[i]) : 'cross';
      }
      const owner = parts[list];
      const subs = owner.subParts ?? [];
      let next: QuestionSubPart[] | LayoutRefusal;
      if (edit.kind === 'remove') {
        if (shared(owner)) return 'shared';
        const gone = new Set(refs.map((r) => r.sub));
        next = subs.filter((_, i) => !gone.has(i));
      } else if (edit.kind === 'merge') {
        next = mergedList(subs, refs.map((r) => r.sub!), (body, first) => ({ id: first.id, ...body }));
      } else {
        const order = reordered(subs.length, edit, (r) => r.sub!);
        if (!order) return 'cross';
        next = order.map((i) => subs[i]);
      }
      if (typeof next === 'string') return next;
      if (!next.length) return parts.filter((_, i) => i !== list);
      const settled = settle({ ...owner, subParts: next });
      if (typeof settled === 'string') return settled;
      return parts.map((p, i) => (i === list ? settled : p));
    }
  }
}

/**
 * The question with the step made, exactly; `why` when it cannot be (and undefined when the step
 * changes nothing, or names places the question does not have).
 */
export function applyQuestionLayout(question: StructuredQuestion, step: QuestionLayoutStep): LayoutMade | undefined {
  const parts = partsStep(question, step);
  if (parts === undefined) return undefined;
  if (typeof parts === 'string') return { ok: false, why: parts };
  if (!parts.length || parts.length > MAX_PARTS || parts.some((p) => (p.subParts?.length ?? 0) > MAX_SUBS)) return { ok: false, why: 'size' };
  const next: StructuredQuestion = { ...question, parts };
  return JSON.stringify(next) === JSON.stringify(question) ? undefined : { ok: true, question: next };
}

/** Accept (k-0970): the question replaced by the proposal's, only while it still reads as `baseline`. */
export function applyLayout(ws: Worksheet, proposal: LayoutProposal, baseline: string): { worksheet: Worksheet; applied: boolean } {
  const at = ws.questions.findIndex((q) => q.id === proposal.questionId);
  const live = ws.questions[at];
  if (!live || live.type !== 'structured' || baselineOf(live) !== baseline) return { worksheet: ws, applied: false };
  const questions = ws.questions.slice();
  questions[at] = proposal.next;
  return { worksheet: { ...ws, questions }, applied: true };
}
