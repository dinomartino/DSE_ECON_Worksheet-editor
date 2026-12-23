import { thinkingRoom } from '@/ai/providers';
import { AiError, type JsonSchema } from '@/ai/types';
import { answerBlocksOf, withAnswerBlocks } from '@/model/answerBlocks';
import { createParagraphBlock, newId } from '@/model/factories';
import { groupPoints, isSchemeEmpty, routeGroups, schemeLevels, schemeMax, schemeRoutes, statedContentMax } from '@/model/markScheme';
import type { MarkGroup, MarkPoint, MarkScheme } from '@/model/markSchemeTypes';
import { plain, rt } from '@/model/text';
import type { Side } from '@/model/textSlots';
import type { BiText, ContentBlock, QuestionPart, QuestionSubPart, StructuredQuestion } from '@/model/types';
import { layoutAsked, MAX_PARTS } from '@/lqDraft/layout';
import type { LayoutRef } from '@/lqDraft/layoutEdit';
import { layoutShape } from './layout';
import { parseObject, summaryOf } from './prompt';
import type { ChatAsk, ChatDeps } from './types';

/**
 * "Split (a) into (i) and (ii)" on a long question already on the paper (k-0970, u-uepu): the one
 * layout step that needs new words, so the AI writes them, and nothing else. It is shown the part
 * (its words, marks, marking points and answer) and writes each new task, its marks and which of
 * the part's marking points it earns; the points themselves move exactly as the teacher wrote them,
 * never reworded. Built here: the tasks as sub-parts (or parts), the part's figures and tables kept
 * in its lead-in, its answer lines shared out by marks with the teacher's total kept (k-0972).
 */

const LETTERS = 'abcdefgh';
const ROMANS = ['i', 'ii', 'iii', 'iv'];
const MAX_SUBS = 4;

/** What the words ask to split, and into what. */
export interface SplitAsk {
  ref: LayoutRef;
  /** Sub-parts (i), (ii) of it, or parts of their own ((b) → (b), (c)). */
  into: 'subParts' | 'parts';
  count: number;
}

const SPLIT = /\b(split|divide|break\s+up|break)\b|分拆|拆開|拆成|分成/i;
const COUNT = /\binto\s+(two|three|four|2|3|4)\b|(?:拆成|分成)\s*(兩|二|三|四|2|3|4)/i;
const NUMBERS: Record<string, number> = { two: 2, three: 3, four: 4, 兩: 2, 二: 2, 三: 3, 四: 4 };
const ROMAN_LABELS = /[(（]\s*(i{1,3}|iv)\s*[)）]/gi;
const LABEL = /[(（]\s*([a-h])\s*[)）](?:\s*[(（]\s*(i{1,3}|iv)\s*[)）])?|\bpart\s+([a-h])\b/i;

/** The split the words ask of this question; undefined when they ask none, or name no place it has. */
export function readSplit(text: string, question: StructuredQuestion): SplitAsk | undefined {
  const at = text.search(SPLIT);
  if (at === -1) return undefined;
  const label = text.slice(at).match(LABEL) ?? text.match(LABEL);
  if (!label) return undefined;
  const part = LETTERS.indexOf((label[1] ?? label[3]).toLowerCase());
  const owner = question.parts[part];
  if (!owner) return undefined;
  const sub = label[2] ? ROMANS.indexOf(label[2].toLowerCase()) : undefined;
  if (sub !== undefined && !owner.subParts?.[sub]) return undefined;
  if (sub === undefined && owner.subParts?.length) return undefined;
  const after = text.slice((label.index ?? 0) + label[0].length);
  const romans = new Set([...after.matchAll(ROMAN_LABELS)].map((m) => m[1].toLowerCase())).size;
  const said = after.match(COUNT);
  const count = said ? (NUMBERS[said[1] ?? said[2]] ?? Number(said[1] ?? said[2])) : romans >= 2 ? romans : 2;
  const into: SplitAsk['into'] = sub !== undefined || layoutAsked(after) === 'subParts' || !/\bparts?\b|分題/i.test(after) || /\bsub-?parts?\b|小題/i.test(after) ? 'subParts' : 'parts';
  if (count < 2) return undefined;
  return { ref: { part, ...(sub !== undefined ? { sub } : {}) }, into, count };
}

const leafOf = (q: StructuredQuestion, ref: LayoutRef): QuestionPart | QuestionSubPart => (ref.sub === undefined ? q.parts[ref.part] : q.parts[ref.part].subParts![ref.sub]);
const labelOf = (ref: LayoutRef) => `(${LETTERS[ref.part]})${ref.sub !== undefined ? `(${ROMANS[ref.sub]})` : ''}`;

/** Why a split cannot be asked for: too many places after it, or a scheme with levels, EC or OR routes to share out. */
export function splitBlocked(q: StructuredQuestion, ask: SplitAsk): 'size' | 'scheme' | 'shared' | undefined {
  const leaf = leafOf(q, ask.ref);
  if (ask.ref.sub !== undefined && q.parts[ask.ref.part].subParts!.every((s) => s.marks === undefined)) return 'shared';
  if (ask.into === 'parts' && q.parts.length - 1 + ask.count > MAX_PARTS) return 'size';
  if (ask.ref.sub !== undefined && q.parts[ask.ref.part].subParts!.length - 1 + ask.count > MAX_SUBS) return 'size';
  if (ask.ref.sub === undefined && ask.into === 'subParts' && ask.count > MAX_SUBS) return 'size';
  const s = leaf.scheme;
  if (!isSchemeEmpty(s) && (schemeLevels(s).length > 0 || s!.ec || statedContentMax(s) !== undefined || schemeRoutes(s).length !== 1)) return 'scheme';
  return undefined;
}

// ---- the request ----

const side = (t: BiText | undefined, s: Side) => plain(t?.[s]).replace(/\s+/g, ' ').trim();
const paragraphs = (blocks: readonly ContentBlock[], s: Side) => blocks.flatMap((b) => (b.kind === 'paragraph' && side(b.text, s) ? [side(b.text, s)] : [])).join('\n');
const bySide = (sides: readonly Side[], text: (s: Side) => string) => Object.fromEntries(sides.map((s) => [s, text(s)]));

/** The part's marking points with short ids (p1, p2, …), in print order. */
function pointsOf(scheme: MarkScheme | undefined): Array<{ id: string; point: MarkPoint; group: MarkGroup }> {
  if (isSchemeEmpty(scheme)) return [];
  return routeGroups(schemeRoutes(scheme)[0]).flatMap((group) => groupPoints(group).map((point) => ({ point, group }))).map((x, i) => ({ id: `p${i + 1}`, ...x }));
}

export const SPLIT_MARKER = 'You split one part of an HKDSE Economics long question';

const SYSTEM_SPLIT = `${SPLIT_MARKER} into smaller tasks, as the teacher asks.
- Keep the part's content, level and context; each new task asks one thing, in HKDSE style, with HKEAA command words (Define, Explain, Describe, With the aid of a diagram, …). Do not add content the part does not ask for unless the teacher says so.
- Write each task in exactly the paper's languages ("sides"); a language not on the paper is an empty string.
- marks: whole numbers, at least 1 each; together exactly the part's marks, unless the teacher's words give other marks.
- points: the ids of the part's marking points each task earns. Every id goes to exactly one task, the one whose answer earns it; a task's points add up to its marks. Never reword or invent marking points.
- answer: each task's share of the part's model answer (empty when the part has none).
- lead: words printed above the new tasks that all of them need; usually empty (the first task then carries the context).
- summary: one sentence on what you did, in English and 中文.`;

const BI: JsonSchema = { type: 'object', properties: { en: { type: 'string' }, zh: { type: 'string' } }, required: ['en', 'zh'], additionalProperties: false };
export const SPLIT_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    lead: BI,
    tasks: {
      type: 'array',
      items: {
        type: 'object',
        properties: { text: BI, marks: { type: 'integer' }, points: { type: 'array', items: { type: 'string' } }, answer: BI },
        required: ['text', 'marks', 'points', 'answer'],
        additionalProperties: false,
      },
    },
    summary: BI,
  },
  required: ['lead', 'tasks', 'summary'],
  additionalProperties: false,
};
const SHAPE_HINT = 'Reply with JSON only: {"lead":{"en":"","zh":""},"tasks":[{"text":{"en":"…","zh":"…"},"marks":2,"points":["p1"],"answer":{"en":"…","zh":"…"}}],"summary":{"en":"…","zh":"…"}}';

export function buildSplitRequest(q: StructuredQuestion, ask: SplitAsk, chat: ChatAsk, sides: readonly Side[], signal: AbortSignal, thinking = 0) {
  const leaf = leafOf(q, ask.ref);
  const shape = layoutShape(q);
  const payload = {
    request: chat.message,
    sides,
    stem: bySide(sides, (s) => paragraphs(q.blocks, s)),
    ...(ask.ref.sub !== undefined && paragraphs(q.parts[ask.ref.part].blocks, 'en') + paragraphs(q.parts[ask.ref.part].blocks, 'zh') ? { partLeadIn: bySide(sides, (s) => paragraphs(q.parts[ask.ref.part].blocks, s)) } : {}),
    part: {
      label: labelOf(ask.ref),
      text: bySide(sides, (s) => paragraphs(leaf.blocks, s)),
      marks: leaf.marks ?? 0,
      points: pointsOf(leaf.scheme).map(({ id, point }) => ({ id, marks: point.marks ?? 0, ...bySide(sides, (s) => side(point.text, s)) })),
      answer: bySide(sides, (s) => side(leaf.answer, s)),
    },
    into: { count: ask.count, as: ask.into === 'subParts' ? 'sub-parts (i), (ii), …' : 'parts of their own' },
    otherParts: shape.parts.map((p, i) => `(${LETTERS[i]}) ${p.text.en || p.text.zh}`.slice(0, 120)),
    ...(chat.history.length ? { earlier: chat.history.slice(-4).map((h) => ({ teacher: h.teacher, you: h.ai })) } : {}),
  };
  const chars = JSON.stringify(payload).length / 3;
  return {
    system: SYSTEM_SPLIT,
    turns: [{ role: 'user' as const, content: JSON.stringify(payload) }],
    schema: SPLIT_SCHEMA,
    shapeHint: SHAPE_HINT,
    maxOutputTokens: Math.ceil(800 + thinking + chars * 1.4),
    // Mentor's relay records usage by feature (CONTRACT §3): a chat edit is a rewrite.
    feature: 'rewrite' as const,
    signal,
  };
}

// ---- the reply ----

interface Task {
  text: BiText;
  marks: number;
  points: string[];
  answer: BiText;
}

const str = (x: unknown) => (typeof x === 'string' ? x.trim() : '');
const biOf = (x: unknown, sides: readonly Side[]): BiText => {
  const o = typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {};
  return { en: rt(sides.includes('en') ? str(o.en) : ''), zh: rt(sides.includes('zh') ? str(o.zh) : '') };
};

/** The reply's tasks, checked: the count asked, words in every paper language, whole marks, every point once. Undefined = ask again. */
export function readSplitReply(text: string, q: StructuredQuestion, ask: SplitAsk, sides: readonly Side[], marksSaid: boolean): { lead: BiText; tasks: Task[]; summary: { en: string; zh: string } } | undefined {
  const object = parseObject(text);
  if (!object || !Array.isArray(object.tasks) || object.tasks.length !== ask.count) return undefined;
  const ids = pointsOf(leafOf(q, ask.ref).scheme).map((p) => p.id);
  const tasks: Task[] = object.tasks.map((t: unknown) => {
    const o = typeof t === 'object' && t !== null ? (t as Record<string, unknown>) : {};
    return { text: biOf(o.text, sides), marks: typeof o.marks === 'number' ? o.marks : 0, points: Array.isArray(o.points) ? o.points.filter((p): p is string => typeof p === 'string') : [], answer: biOf(o.answer, sides) };
  });
  if (tasks.some((t) => sides.some((s) => !plain(t.text[s]).trim()) || !Number.isInteger(t.marks) || t.marks < 1)) return undefined;
  const leafMarks = leafOf(q, ask.ref).marks;
  if (!marksSaid && leafMarks !== undefined && tasks.reduce((n, t) => n + t.marks, 0) !== leafMarks) return undefined;
  const given = tasks.flatMap((t) => t.points);
  if (given.length !== ids.length || new Set(given).size !== given.length || given.some((id) => !ids.includes(id))) return undefined;
  return { lead: biOf(object.lead, sides), tasks, summary: summaryOf(object.summary) };
}

/** Answer lines shared out by marks, the total kept (largest remainder, at least one each when there are enough). */
export function shareLines(total: number, marks: readonly number[]): number[] {
  const sum = marks.reduce((n, m) => n + m, 0) || 1;
  const raw = marks.map((m) => (total * m) / sum);
  const out = raw.map(Math.floor);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (let k = 0; out.reduce((n, x) => n + x, 0) < total; k += 1) out[order[k % order.length][1]] += 1;
  if (total >= marks.length) {
    for (let i = 0; i < out.length; i += 1) {
      if (out[i] > 0) continue;
      const from = out.indexOf(Math.max(...out));
      out[from] -= 1;
      out[i] = 1;
    }
  }
  return out;
}

/** The scheme of one task: the part's groups (headings and rules kept) with only its points, exactly as written. */
function schemeFor(scheme: MarkScheme | undefined, ids: readonly string[]): MarkScheme | undefined {
  if (isSchemeEmpty(scheme) || !ids.length) return undefined;
  const mine = new Set(pointsOf(scheme).filter((p) => ids.includes(p.id)).map((p) => p.point));
  const [route] = schemeRoutes(scheme);
  const groups = routeGroups(route).flatMap((g) => {
    const points = groupPoints(g).filter((p) => mine.has(p));
    return points.length ? [{ ...g, points }] : [];
  });
  return { ...scheme!, routes: [{ ...route, groups }] };
}

const paragraphOf = (text: BiText): ContentBlock => createParagraphBlock(text);
const hasWords = (t: BiText) => plain(t.en).trim() !== '' || plain(t.zh).trim() !== '';

/**
 * The question with the part split as the reply says, and the places whose marking points do not
 * add up to their marks (the teacher checks those).
 */
export function applySplit(q: StructuredQuestion, ask: SplitAsk, reply: { lead: BiText; tasks: Task[] }): { question: StructuredQuestion; schemeOff: string[] } {
  const leaf = leafOf(q, ask.ref);
  const figures = leaf.blocks.filter((b) => b.kind !== 'paragraph');
  const lines = leaf.answerSpace !== undefined ? shareLines(leaf.answerSpace, reply.tasks.map((t) => t.marks)) : undefined;
  const leaves: QuestionSubPart[] = reply.tasks.map((t, i) => {
    let made: QuestionSubPart = {
      id: newId(),
      blocks: [paragraphOf(t.text)],
      marks: t.marks,
      ...(hasWords(t.answer) ? { answer: t.answer } : {}),
      ...(schemeFor(leaf.scheme, t.points) ? { scheme: schemeFor(leaf.scheme, t.points) } : {}),
      ...(lines ? { answerSpace: lines[i] } : {}),
      ...(leaf.tags?.length ? { tags: leaf.tags } : {}),
    };
    // The part's drawn answer, blank axes and answer figures go with the first task (most often the one that draws).
    if (i === 0) {
      if (leaf.answerGraph) made.answerGraph = leaf.answerGraph;
      made = withAnswerBlocks(made, answerBlocksOf(leaf));
    }
    return made;
  });
  const schemeOff = leaves.flatMap((l, i) => (l.scheme && schemeMax(l.scheme) !== l.marks ? [i] : []));
  let parts: QuestionPart[];
  let labels: string[];
  if (ask.ref.sub !== undefined) {
    // Sub-parts of the same part, in place; the part's figures before the first one's words.
    const owner = q.parts[ask.ref.part];
    if (figures.length) leaves[0] = { ...leaves[0], blocks: [...(hasWords(reply.lead) ? [paragraphOf(reply.lead)] : []), ...figures, ...leaves[0].blocks] };
    else if (hasWords(reply.lead)) leaves[0] = { ...leaves[0], blocks: [paragraphOf(reply.lead), ...leaves[0].blocks] };
    const subParts = owner.subParts!.flatMap((s, i) => (i === ask.ref.sub ? leaves : [s]));
    parts = q.parts.map((p, i) => (i === ask.ref.part ? { ...p, subParts } : p));
    labels = leaves.map((_, i) => `(${LETTERS[ask.ref.part]})(${ROMANS[ask.ref.sub! + i]})`);
  } else if (ask.into === 'subParts') {
    // One part over its new sub-parts: its lead-in, its figures and tables, its id and tags kept.
    const part = leaf as QuestionPart;
    const group: QuestionPart = {
      id: part.id,
      ...(part.blocksBefore?.length ? { blocksBefore: part.blocksBefore } : {}),
      blocks: [...(hasWords(reply.lead) ? [paragraphOf(reply.lead)] : []), ...figures],
      subParts: leaves,
      ...(part.tags?.length ? { tags: part.tags } : {}),
      ...(part.rootId ? { rootId: part.rootId } : {}),
    };
    if (!group.blocks.length) group.blocks = [createParagraphBlock()];
    parts = q.parts.map((p, i) => (i === ask.ref.part ? group : p));
    labels = leaves.map((_, i) => `(${LETTERS[ask.ref.part]})(${ROMANS[i]})`);
  } else {
    // Parts of their own: the first keeps the part's id, lead-in and figures.
    const part = leaf as QuestionPart;
    const made: QuestionPart[] = leaves.map((l, i) => (i === 0 ? { ...l, id: part.id, ...(part.rootId ? { rootId: part.rootId } : {}) } : { ...l }));
    const before = [...(part.blocksBefore ?? []), ...(hasWords(reply.lead) ? [paragraphOf(reply.lead)] : [])];
    made[0] = { ...made[0], ...(before.length ? { blocksBefore: before } : {}), blocks: [...figures, ...made[0].blocks] };
    parts = q.parts.flatMap((p, i) => (i === ask.ref.part ? made : [p]));
    labels = made.map((_, i) => `(${LETTERS[ask.ref.part + i]})`);
  }
  return { question: { ...q, parts }, schemeOff: schemeOff.map((i) => labels[i]) };
}

const cancelled = (deps: ChatDeps): AiError => new AiError({ kind: 'cancelled', provider: deps.preset.id, message: 'Stopped.', fatal: false, actions: [] });

/** Marks the teacher's words give ("split (a) into (i) 1 mark and (ii) 3 marks"): the total may change. */
const MARKS_SAID = /\d+\s*(?:marks?\b|分)/i;

/**
 * One split asked of the AI: the reply read and checked, asked once more when it is cut off or
 * does not hold (the count, a language, the marks, every marking point once). Undefined: no
 * reply that holds. Throws AiError (a setup or account error, or Stop).
 */
export async function splitOnce(q: StructuredQuestion, ask: SplitAsk, chat: ChatAsk, sides: readonly Side[], deps: ChatDeps, signal: AbortSignal): Promise<{ question: StructuredQuestion; schemeOff: string[]; summary: { en: string; zh: string } } | undefined> {
  const thinking = thinkingRoom(deps.preset, 2048);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (signal.aborted) throw cancelled(deps);
    const request = buildSplitRequest(q, ask, chat, sides, signal, thinking);
    const result = await deps.client.complete({ ...request, maxOutputTokens: Math.min(deps.preset.outputCap, request.maxOutputTokens) });
    if (result.finish === 'safety') break;
    if (result.finish === 'length') continue;
    const reply = readSplitReply(result.text, q, ask, sides, MARKS_SAID.test(chat.message));
    if (!reply) continue;
    return { ...applySplit(q, ask, reply), summary: reply.summary };
  }
  return undefined;
}
