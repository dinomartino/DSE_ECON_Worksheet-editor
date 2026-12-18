import { describe, expect, it } from 'vitest';
import { packPages, placementKey, type Fragment, type PackItem } from './pagination';
import { pageNodes } from './pageNodes';
import { breakAfterNodes } from './Preview';
import { MIN_LINES_CARRIED, MIN_LINES_WITH_WORDS, writingRooms } from './writingRoom';
import { createWorksheet } from '@/model/factories';
import { bi } from '@/model/text';
import type { OutputMode, QuestionPart, StructuredQuestion } from '@/model/types';
import type { RenderNode } from '@/render/ir';
import { renderWorksheet } from '@/render/worksheet';

/**
 * A question keeps its words with its writing room (k-0977, user u-8k20): the stem never sits
 * at the foot of a sheet with its lines on the next, one dotted line never spills over alone,
 * and adding a line never moves a question back a sheet. Real questions are rendered and their
 * nodes given fixed heights, joined exactly as `Preview`'s `packable` joins the probe's.
 */

const STUDENT: OutputMode = { language: 'en', version: 'student' };
const TEACHER: OutputMode = { language: 'en', version: 'teacher' };
const PAGE = 400;
const LINE = 20;

const para = (id: string, en: string) => ({ kind: 'paragraph' as const, id, text: bi(en, '') });

function nodesOf(question: StructuredQuestion, mode: OutputMode = STUDENT): RenderNode[] {
  const sheet = createWorksheet();
  sheet.questions = [question];
  sheet.flow = [{ type: 'question', id: question.id }];
  const rendered = renderWorksheet(sheet, mode);
  const item = rendered.items.find((entry) => entry.type === 'question');
  if (!item || item.type !== 'question') throw new Error('no question rendered');
  return pageNodes(item.question.nodes);
}

/** A part-less question: a stem and `lines` dotted lines. */
const essay = (id: string, lines: number): StructuredQuestion => ({
  id,
  type: 'structured',
  blocks: [para(`${id}-stem`, 'Explain whether the iPad is a consumer good or a capital good.')],
  parts: [],
  marks: 2,
  answerSpace: lines,
});

/** An LQ: a stem over (a) and (b), each with its own lines, or (a) over (i) and (ii). */
const longQuestion = (id: string, a: number, b: number, subParts = false): StructuredQuestion => {
  const part = (pid: string, lines: number): QuestionPart => ({ id: pid, blocks: [para(`${pid}-t`, `Part ${pid}.`)], marks: 2, answerSpace: lines });
  return {
    id,
    type: 'structured',
    blocks: [para(`${id}-stem`, 'Study the market for rice.')],
    parts: subParts
      ? [{ id: 'a', blocks: [para('a-t', 'With a diagram:')], subParts: [part('i', a), part('ii', b)] }]
      : [part('a', a), part('b', b)],
  };
};

/** Heights per node: words 40, a blank line 10, a dotted line 20; joined as `Preview` does. */
function packable(key: string, nodes: RenderNode[], heights: Map<string, number>): PackItem {
  const tops: number[] = [];
  let at = 0;
  for (const node of nodes) {
    at += node.kind === 'answerSpace' ? LINE : node.kind === 'spacer' ? 10 : 40;
    tops.push(at);
  }
  heights.set(key, at);
  const rooms = writingRooms(nodes);
  return {
    key,
    breakPoints: breakAfterNodes(nodes)
      .filter((index) => index < tops.length - 1)
      .map((index) => ({ index, height: tops[index] })),
    looseBreakPoints: tops.slice(0, -1).map((height, index) => ({ index, height })),
    ...(rooms.length > 0 ? { rooms } : {}),
  };
}

/** A filler `used` px tall, then the question: where each piece of it lands. */
function place(question: StructuredQuestion, used: number, mode: OutputMode = STUDENT) {
  const heights = new Map<string, number>([['filler', used]]);
  const q = packable(question.id, nodesOf(question, mode), heights);
  const { pages, fragments } = packPages([{ key: 'filler' }, q], heights, PAGE);
  const pieces: Array<{ sheet: number; range?: Fragment }> = [];
  pages.forEach((page, sheet) =>
    page.forEach((block, position) => {
      if (block.key === question.id) pieces.push({ sheet, range: fragments.get(placementKey(sheet, position)) });
    }),
  );
  return { pieces, nodes: nodesOf(question, mode) };
}

const answerLinesIn = (nodes: RenderNode[], range: Fragment | undefined) =>
  nodes.filter((node, index) => node.kind === 'answerSpace' && (!range || (index >= range.from && index <= range.to))).length;

describe('the units of a question (writingRooms)', () => {
  it('reads a part-less question as one unit: its stem and its lines', () => {
    const nodes = nodesOf(essay('q', 4));
    expect(writingRooms(nodes)).toEqual([{ start: 0, text: 0, first: 1, last: 4, end: 4 }]);
  });

  it('gives an LQ one unit per answered part, the stem riding with (a)', () => {
    const nodes = nodesOf(longQuestion('q', 3, 2));
    const rooms = writingRooms(nodes);
    expect(rooms).toHaveLength(2);
    expect(rooms[0].start).toBe(0);
    expect(nodes[rooms[0].text]).toMatchObject({ kind: 'text', style: 'Sub-question' });
    expect(rooms[0].last - rooms[0].first + 1).toBe(3);
    expect(rooms[1].start).toBe(rooms[0].last + 1);
    expect(nodes[rooms[1].text]).toMatchObject({ kind: 'text', style: 'Sub-question' });
    expect(rooms[1].last - rooms[1].first + 1).toBe(2);
  });

  it('gives (i) and (ii) a unit each, the stem and (a) riding with (i)', () => {
    const nodes = nodesOf(longQuestion('q', 3, 2, true));
    const rooms = writingRooms(nodes);
    expect(rooms).toHaveLength(2);
    expect(rooms[0].start).toBe(0);
    expect(nodes[rooms[0].text]).toMatchObject({ kind: 'text', style: 'Sub-sub-question' });
    expect(nodes[rooms[1].text]).toMatchObject({ kind: 'text', style: 'Sub-sub-question' });
  });

  it('has none for a question with no writing room', () => {
    expect(writingRooms(nodesOf(essay('q', 0)))).toEqual([]);
  });
});

describe('a question keeps its words with its writing room (k-0977)', () => {
  it('moves the whole question on when only its stem and one line fit (the user’s Q8)', () => {
    // 400 − 335 = 65 left: the stem (40) and one line (20) fit, the other eight do not.
    const { pieces } = place(essay('q8', 9), 335);
    expect(pieces).toEqual([{ sheet: 1, range: undefined }]);
  });

  it('never leaves one line alone at the top of the next sheet (the user’s Q7)', () => {
    // Stem + 11 lines = 260; 150 used leaves 250, one line short.
    const { pieces } = place(essay('q7', 11), 150);
    expect(pieces).toEqual([{ sheet: 1, range: undefined }]);
  });

  it('keeps a question that fits the room left where it is', () => {
    expect(place(essay('q', 9), 150).pieces).toEqual([{ sheet: 0, range: undefined }]);
  });

  it('never moves a question back a sheet when a line is added', () => {
    // Every room left, every count up to a sheet's worth: the sheet the stem prints on never
    // goes down as lines are added (the user's Q8 went back a sheet at its 9th line).
    for (let used = 0; used <= PAGE; used += 5) {
      let sheet = 0;
      for (let lines = 1; 40 + lines * LINE <= PAGE; lines += 1) {
        const { pieces } = place(essay('q', lines), used);
        expect(pieces[0].sheet, `${used}px used, ${lines} lines`).toBeGreaterThanOrEqual(sheet);
        sheet = pieces[0].sheet;
        expect(pieces, `${used}px used, ${lines} lines`).toHaveLength(1);
      }
    }
  });

  it('breaks a question taller than a sheet with lines on both sides, never one alone', () => {
    for (let used = 0; used <= PAGE; used += 5) {
      for (let lines = 19; lines <= 45; lines += 1) {
        const { pieces, nodes } = place(essay('q', lines), used);
        const label = `${used}px used, ${lines} lines`;
        expect(pieces.length, label).toBeGreaterThan(1);
        const [head, ...rest] = pieces;
        expect(answerLinesIn(nodes, head.range), label).toBeGreaterThanOrEqual(MIN_LINES_WITH_WORDS);
        for (const piece of rest) expect(answerLinesIn(nodes, piece.range), label).toBeGreaterThanOrEqual(MIN_LINES_CARRIED);
      }
    }
  });

  it('starts a question taller than a sheet where its stem and three lines fit, and not where they do not', () => {
    // Stem 40 + 3 lines 60 = 100.
    expect(place(essay('q', 30), 300).pieces[0].sheet).toBe(0);
    expect(place(essay('q', 30), 305).pieces[0].sheet).toBe(1);
  });

  it('breaks an LQ between (a) and (b), (b) moving with its own words', () => {
    const question = longQuestion('q', 6, 6);
    // stem 40, gap 10, (a) 40 + 120, gap 10, (b) 40 + 120 = 380. 150 used: (a) fits, (b) does not.
    const { pieces, nodes } = place(question, 150);
    expect(pieces.map((piece) => piece.sheet)).toEqual([0, 1]);
    const rooms = writingRooms(nodes);
    expect(pieces[0].range).toMatchObject({ from: 0, to: rooms[0].last });
    expect(pieces[1].range).toMatchObject({ from: rooms[0].last + 1 });
    expect(answerLinesIn(nodes, pieces[1].range)).toBe(6);
  });

  it('never leaves an LQ’s stem at the foot without (a) and its lines', () => {
    // 150 left: the stem (40) and the gap fit, (a) with its six lines (160) does not.
    const { pieces } = place(longQuestion('q', 6, 6), 250);
    expect(pieces[0].sheet).toBe(1);
  });

  it('keeps (ii) whole with its words, as (b)', () => {
    const question = longQuestion('q', 6, 6, true);
    // stem 40, gap, (a) 40, gap, (i) 40 + 120 = 260 fit the 300 left; (ii) with its gap (170) does not.
    const { pieces, nodes } = place(question, 100);
    const rooms = writingRooms(nodes);
    expect(pieces.map((piece) => piece.sheet)).toEqual([0, 1]);
    expect(pieces[0].range).toMatchObject({ to: rooms[0].last });
    expect(answerLinesIn(nodes, pieces[1].range)).toBe(6);
  });

  it('keeps the teacher’s copy together too: the scheme between the words and the lines', () => {
    const question: StructuredQuestion = { ...essay('q', 9), scheme: { routes: [] } as StructuredQuestion['scheme'] };
    const { pieces } = place(question, 335, TEACHER);
    expect(pieces).toEqual([{ sheet: 1, range: undefined }]);
  });

  it('leaves a question with no writing room breaking where it did', () => {
    const plain: StructuredQuestion = { ...longQuestion('q', 0, 0) };
    const heights = new Map<string, number>([['filler', 330]]);
    const q = packable('q', nodesOf(plain), heights);
    expect(q.rooms).toBeUndefined();
  });
});
