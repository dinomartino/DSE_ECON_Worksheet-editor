import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  compositionKey,
  composePages,
  dropRunAnchor,
  marqueeBounds,
  marqueeCatches,
  packPages,
  pageStarts,
  placementKey,
  resolveFillCounts,
  type PackItem,
} from './pagination';
import { pageNodes } from './pageNodes';
import { breakAfterNodes } from './Preview';
import { createWorksheet } from '@/model/factories';
import { rt } from '@/model/text';
import type { McqQuestion, Worksheet } from '@/model/types';
import type { RenderNode } from '@/render/ir';
import { renderWorksheet } from '@/render/worksheet';

/**
 * The page-break rules, tested without a DOM.
 *
 * Heights are supplied rather than measured, so each case names the one thing it is
 * about — how tall the content is is never the point, only what the packer does at a
 * boundary.
 */

const PAGE = 100;

const item = (key: string, extra: Partial<PackItem> = {}): PackItem => ({ key, ...extra });
const brk = (id: string): PackItem => item(id, { forceBreak: true, breakId: id });

/** Every non-break item is half a page, so two fill a sheet exactly. */
const heights = (items: PackItem[]) =>
  new Map(items.map((i) => [i.key, i.forceBreak ? 0 : PAGE / 2]));

const pack = (items: PackItem[]) => packPages(items, heights(items), PAGE);
const keysOf = (items: PackItem[]) =>
  pack(items).pages.map((page) => page.map((block) => block.key));

describe('packing the flow onto sheets', () => {
  it('starts a new sheet at a manual break, and the break takes no space on it', () => {
    expect(keysOf([item('q1'), brk('b1'), item('q2')])).toEqual([['q1'], ['q2']]);
  });

  it('starts a new sheet when the content overflows', () => {
    expect(keysOf([item('q1'), item('q2'), item('q3')])).toEqual([['q1', 'q2'], ['q3']]);
  });

  it('does not charge a sheet its leading item’s boundary gap', () => {
    // A gap dies at a sheet top on screen and in Word (§ `.leads-sheet`). Charged there,
    // a bilingual booklet's END OF SECTION B left the page it fits on in the `.docx`.
    const items = [item('q1'), brk('b1'), item('q2'), item('end')];
    const sized = new Map([['q1', 50], ['b1', 0], ['q2', 60], ['end', 45]]);
    const leads = new Map([['q2', 10], ['end', 10]]);
    const keys = (gaps?: Map<string, number>) =>
      packPages(items, sized, PAGE, gaps).pages.map((page) => page.map((block) => block.key));
    expect(keys()).toEqual([['q1'], ['q2'], ['end']]);
    // q2 leads its sheet at 50; `end` is not leading, so it still pays its own gap.
    expect(keys(leads)).toEqual([['q1'], ['q2', 'end']]);
    expect(keys(new Map([['end', 10]]))).toEqual([['q1'], ['q2'], ['end']]);
  });

  it('keeps a trailing page that a manual break opened', () => {
    /*
     * The reported bug: adding "Page break" with nothing after it changed nothing on
     * screen, so the page looked like it had not been added — and the natural next
     * move is to add it again.
     */
    const { pages, openedBy } = pack([item('q1'), brk('b1')]);
    expect(pages).toHaveLength(2);
    expect(pages[1]).toEqual([]);
    expect(openedBy[1]).toBe('b1');
  });

  it('still drops a trailing page that only packing slack opened', () => {
    // Two half-page items fill page one exactly; nothing follows, so there is no
    // second sheet. Word emits none either, and inventing one would have the preview
    // disagree with the export about how long the document is.
    expect(keysOf([item('q1'), item('q2')])).toEqual([['q1', 'q2']]);
  });

  it('keeps a blank page in the middle, which is a deliberate arrangement', () => {
    const { pages, openedBy } = pack([item('q1'), brk('b1'), brk('b2'), item('q2')]);
    expect(pages.map((page) => page.map((b) => b.key))).toEqual([['q1'], [], ['q2']]);
    expect(openedBy).toEqual([undefined, 'b1', 'b2']);
  });

  it('gives each of two trailing breaks its own page', () => {
    // Two "Page break" clicks mean two pages. Absorbing the second into the first would
    // both hide a page the teacher asked for and leave its break with no sheet to
    // name it, so the rail could neither move nor delete it.
    const { pages, openedBy } = pack([item('q1'), brk('b1'), brk('b2')]);
    expect(pages).toHaveLength(3);
    expect(openedBy).toEqual([undefined, 'b1', 'b2']);
  });

  it('attributes a leading break to the page it put there', () => {
    // A break at the very top of a sheet opens no *further* page, but it is still the
    // reason that sheet exists — so it has to stay addressable.
    const { pages, openedBy } = pack([brk('b1'), item('q1')]);
    expect(pages.map((page) => page.map((b) => b.key))).toEqual([['q1']]);
    expect(openedBy[0]).toBe('b1');
  });

  it('puts everything on one page before the first measurement', () => {
    const items = [item('q1'), item('q2'), item('q3')];
    expect(packPages(items, new Map(), PAGE).pages).toEqual([items]);
  });
});

/**
 * Breaking an item too tall for any sheet (§ *An item taller than a page breaks at a node
 * boundary*).
 *
 * The reference booklet's question 11 is the case: two framed sources, four parts and a
 * table, taller than a page. It used to get a sheet of its own and hang off the bottom of
 * it — the final table and the essay instruction printed over the footer and then were
 * simply not on the paper, and the preview reported one sheet fewer than the `.docx`,
 * which had broken the question correctly all along.
 */
describe('a table continued onto a new sheet draws its heading again', () => {
  // Rows of 30 on a sheet of 100; the heading is 20, charged only where a row opens a sheet.
  // The first carries its own heading; each later row may open a sheet mid-table.
  const rows = ['r1', 'r2', 'r3', 'r4', 'r5'].map((key) => item(key, key === 'r1' ? {} : { leadKey: 'head' }));
  const sized = new Map<string, number>([...rows.map((row) => [row.key, 30] as const), ['head', 20]]);
  const pages = packPages(rows, sized, PAGE).pages.map((page) => page.map((block) => block.key));

  it('charges the heading on the sheet a row opens, and nowhere else', () => {
    // r1–r3 fill 90; r4 opens sheet 2 at 20 + 30 + 30 = 80, so r5 still fits.
    expect(pages).toEqual([['r1', 'r2', 'r3'], ['r4', 'r5']]);
    // Without the heading the same rows pack the same here; with a taller one, r5 moves on.
    const taller = new Map(sized).set('head', 45);
    expect(packPages(rows, taller, PAGE).pages.map((page) => page.map((block) => block.key))).toEqual([
      ['r1', 'r2', 'r3'],
      ['r4'],
      ['r5'],
    ]);
  });
});

describe('breaking an item that no sheet can hold', () => {
  /** An item declaring legal boundaries every quarter-page, at the given node indices. */
  const tall = (key: string, at: number[]) =>
    item(key, { breakPoints: at.map((index) => ({ index, height: (index + 1) * (PAGE / 4) })) });

  const heightsWith = (items: PackItem[], tallKey: string, height: number) =>
    new Map(items.map((i) => [i.key, i.key === tallKey ? height : PAGE / 2]));

  it('breaks at the last legal boundary that fits, filling the sheet', () => {
    // Boundaries at 25/50/75/100/125px; the sheet holds 100. The break takes the last
    // one that fits, because filling the sheet is what keeps the preview's page count
    // equal to the export's — stopping at the first would run the document long.
    const q = tall('q1', [0, 1, 2, 3, 4]);
    const items = [q];
    const { pages, fragments } = packPages(items, heightsWith(items, 'q1', 125), PAGE);

    expect(pages.map((page) => page.map((b) => b.key))).toEqual([['q1'], ['q1']]);
    expect(fragments.get(placementKey(0, 0))).toEqual({ from: 0, to: 3, continued: false });
    expect(fragments.get(placementKey(1, 0))).toEqual({
      from: 4,
      to: Number.MAX_SAFE_INTEGER,
      continued: true,
    });
  });

  it('starts an item where it is when its first chain fits, as Word does', () => {
    /*
     * Word knows keep chains, not questions: it fills the sheet up to the last paragraph
     * not kept with the next. A preview that moved the whole question put it a sheet
     * later than the .docx (§ An item that does not fit breaks as Word breaks it).
     */
    const q = tall('q2', [0, 1, 2, 3, 4]);
    const items = [item('q1'), q];
    const { pages, fragments } = packPages(items, heightsWith(items, 'q2', 125), PAGE);

    expect(pages.map((page) => page.map((b) => b.key))).toEqual([['q1', 'q2'], ['q2']]);
    // q1 holds 50; boundaries at 25 and 50 fit the 50 left, so the head ends at node 1.
    expect(fragments.get(placementKey(0, 1))).toEqual({ from: 0, to: 1, continued: false });
    expect(fragments.get(placementKey(1, 0))).toMatchObject({ from: 2, continued: true });
  });

  it('moves an item whole when not even its first chain fits', () => {
    const q = item('q2', { breakPoints: [{ index: 2, height: 60 }] });
    const items = [item('q1'), q];
    const { pages, fragments } = packPages(items, heightsWith(items, 'q2', 90), PAGE);

    expect(pages.map((page) => page.map((b) => b.key))).toEqual([['q1'], ['q2']]);
    expect(fragments.size).toBe(0);
  });

  it('charges the head its boundary gap, which it pays off the top of a sheet', () => {
    // 50 left; the 25px boundary plus a 30px gap is 55, so the item moves whole.
    const q = tall('q2', [0, 1]);
    const items = [item('q1'), q];
    const { pages } = packPages(items, heightsWith(items, 'q2', 75), PAGE, new Map([['q2', 30]]));
    expect(pages.map((page) => page.map((b) => b.key))).toEqual([['q1'], ['q2']]);
  });

  it('breaks again as often as it takes', () => {
    // Three pages tall: the tail is packed like any other item, so it splits once more
    // without the packer having to know in advance how many pieces there will be.
    const at = Array.from({ length: 12 }, (_, index) => index);
    const q = tall('q1', at);
    const items = [q];
    const { pages } = packPages(items, heightsWith(items, 'q1', 300), PAGE);
    expect(pages).toHaveLength(3);
    expect(pages.every((page) => page.length === 1)).toBe(true);
  });

  it('cuts one keep chain taller than a sheet at the last node that fits', () => {
    /*
     * A Paper 1 question is a single chain, so it has no legal boundary at all. Word moves
     * it to a fresh page and breaks it where the page ends; the preview used to let it hang
     * off the paper, options and all.
     */
    const loose = [0, 1, 2, 3].map((index) => ({ index, height: (index + 1) * 40 }));
    const q = item('q2', { looseBreakPoints: loose });
    const items = [item('q1'), q];
    const { pages, fragments } = packPages(items, heightsWith(items, 'q2', 150), PAGE);

    expect(pages.map((page) => page.map((b) => b.key))).toEqual([['q1'], ['q2'], ['q2']]);
    expect(fragments.get(placementKey(1, 0))).toEqual({ from: 0, to: 1, continued: false });
  });

  it('breaks an oversized atom rather than let it fall off the paper', () => {
    /*
     * A source panel taller than a page has no boundary that fits the room. Cutting it at
     * the first one anyway is the deliberate choice: a frame printed in two halves is a
     * thing a teacher can see and shorten, and content past the sheet's edge is not.
     */
    const q = item('q1', { breakPoints: [{ index: 5, height: PAGE * 1.5 }] });
    const items = [q];
    const { pages, fragments } = packPages(items, heightsWith(items, 'q1', PAGE * 2), PAGE);

    expect(pages).toHaveLength(2);
    expect(fragments.get(placementKey(0, 0))).toEqual({ from: 0, to: 5, continued: false });
  });

  it('leaves an item with no declared boundaries exactly as it was', () => {
    // Nothing to break at — the masthead, a picture, a document from before this rule.
    // It keeps the old behaviour, overflow and all, rather than being cut blindly.
    const items = [item('q1')];
    const { pages, fragments } = packPages(items, heightsWith(items, 'q1', PAGE * 2), PAGE);
    expect(pages.map((page) => page.map((b) => b.key))).toEqual([['q1']]);
    expect(fragments.size).toBe(0);
  });

  it('gives a split item to the page it starts on, and to that one only', () => {
    /*
     * `flowIds` is read as "the things on this page". A split item's id appearing on both
     * sheets would have the rail offer to delete the same question from two cards, and
     * hand `moveRunInFlow` the same id twice — while the model holds one question either
     * way, so the continuation is a rendering, not a thing to act on.
     */
    const q = tall('q1', [0, 1, 2, 3, 4]);
    const items = [q];
    const composed = composePages(packPages(items, heightsWith(items, 'q1', 125), PAGE));

    expect(composed[0].flowIds).toEqual(['q1']);
    expect(composed[1].flowIds).toEqual([]);
    expect(composed[1].structuralOnly).toBe(true);
  });
});

describe('a classroom MC never parts from its options (GitHub issue #1)', () => {
  const mcq: McqQuestion = {
    id: 'mc',
    type: 'mcq',
    blocks: [{ id: 'mc-b', kind: 'paragraph', text: { en: rt('Which is a public good?'), zh: [] } }],
    options: ['A lighthouse', 'A sandwich', 'A taxi ride', 'A cinema seat'].map((text, index) => ({
      id: `mc-o${index}`,
      text: { en: rt(text), zh: [] },
    })),
    answerIndex: 0,
    marks: 1,
  };
  const classroom = {
    ...createWorksheet(),
    questions: [mcq],
    layout: [],
    flow: [{ type: 'question' as const, id: 'mc' }],
  } as Worksheet;
  const nodes = pageNodes(
    renderWorksheet(classroom, { language: 'en', version: 'student' }).questions[0].nodes,
  );

  /** The item as Preview joins it to the probe: each node `each` px tall. */
  const measured = (key: string, of: RenderNode[], each: number) => {
    const tops = of.map((_, index) => (index + 1) * each);
    const breakPoints = breakAfterNodes(of).map((index) => ({ index, height: tops[index] }));
    const looseBreakPoints = tops.slice(0, -1).map((height, index) => ({ index, height }));
    return { block: item(key, { breakPoints, looseBreakPoints }), height: tops[tops.length - 1] };
  };

  it('offers no break between the stem and the options on a classroom worksheet', () => {
    expect(nodes.length).toBeGreaterThan(1);
    expect(breakAfterNodes(nodes)).toEqual([]);
  });

  it('moves the whole question to the next sheet when it would straddle the page', () => {
    // 60px in all; the sheet has room for the stem and its blank line, not every option.
    const each = 60 / nodes.length;
    const q = measured('mc', nodes, each);
    const heights = new Map([
      ['above', PAGE - each * 2.5],
      ['mc', q.height],
    ]);
    const { pages, fragments } = packPages([item('above'), q.block], heights, PAGE);
    expect(pages.map((page) => page.map((b) => b.key))).toEqual([['above'], ['mc']]);
    expect(fragments.size).toBe(0);
  });

  it('is still cut where the sheet ends when it is taller than a sheet', () => {
    const q = measured('mc', nodes, PAGE / 2 + 10);
    const heights = new Map([['mc', q.height]]);
    const { pages } = packPages([q.block], heights, PAGE);
    expect(pages.length).toBeGreaterThan(1);
  });
});

describe('what keeps with the next item moves with it', () => {
  const at = (key: string, height: number, extra: Partial<PackItem> = {}) => ({
    item: item(key, extra),
    height,
  });
  const run = (entries: { item: PackItem; height: number }[]) =>
    packPages(
      entries.map((e) => e.item),
      new Map(entries.map((e) => [e.item.key, e.height])),
      PAGE,
    );

  it('takes a heading to the sheet its question moves to', () => {
    const { pages } = run([at('q1', 60), at('h', 10, { keepsWithNext: true }), at('q2', 50)]);
    expect(pages.map((page) => page.map((b) => b.key))).toEqual([['q1'], ['h', 'q2']]);
  });

  it('moves only the tail after the last boundary of a question held against the next', () => {
    const q1 = at('q1', 70, { keepsWithNext: true, breakPoints: [{ index: 1, height: 50 }] });
    const { pages, fragments } = run([q1, at('q2', 40)]);
    expect(pages.map((page) => page.map((b) => b.key))).toEqual([['q1'], ['q1', 'q2']]);
    expect(fragments.get(placementKey(0, 0))).toEqual({ from: 0, to: 1, continued: false });
    expect(fragments.get(placementKey(1, 0))).toMatchObject({ from: 2, continued: true });
  });

  it('leaves the sheet alone when moving the chain would empty it', () => {
    const { pages } = run([at('h', 70, { keepsWithNext: true }), at('q2', 40)]);
    expect(pages.map((page) => page.map((b) => b.key))).toEqual([['h'], ['q2']]);
  });

  it('leaves the sheet alone when the chain would not fit the next one either', () => {
    const { pages } = run([at('q1', 30), at('h', 30, { keepsWithNext: true }), at('q2', 80)]);
    expect(pages.map((page) => page.map((b) => b.key))).toEqual([['q1', 'h'], ['q2']]);
  });

  it('changes nothing for items that keep with nothing', () => {
    const { pages } = run([at('q1', 60), at('h', 10), at('q2', 50)]);
    expect(pages.map((page) => page.map((b) => b.key))).toEqual([['q1', 'h'], ['q2']]);
  });
});

describe('naming a page for the store', () => {
  it('gives a page its own break, so a page move carries what created it', () => {
    /*
     * The second reported bug: dragging a page in the rail reordered the page's
     * questions but left its break behind, so the repagination that immediately
     * followed put the content back roughly where it started. The break leads the
     * list because it precedes the content in the flow.
     */
    const composed = composePages(pack([item('q1'), brk('b1'), item('q2')]));
    expect(composed[1].flowIds).toEqual(['b1', 'q2']);
    expect(composed[1].breakId).toBe('b1');
  });

  it('excludes structural items, which the store cannot act on', () => {
    const items = [item('masthead', { structural: true }), item('q1')];
    const composed = composePages(packPages(items, heights(items), PAGE));
    expect(composed[0].flowIds).toEqual(['q1']);
  });

  it('reports a masthead-only page as scenery but an added page as actionable', () => {
    const items = [item('masthead', { structural: true }), brk('b1')];
    const composed = composePages(packPages(items, heights(items), PAGE));

    // Page one carries nothing the teacher put there...
    expect(composed[0].structuralOnly).toBe(true);
    expect(composed[0].breakId).toBeUndefined();
    // ...while the page they added is empty *and* addressable, which is what lets the
    // rail offer it as a drop target instead of treating it as scenery too.
    expect(composed[1].structuralOnly).toBe(true);
    expect(composed[1].breakId).toBe('b1');
    expect(composed[1].flowIds).toEqual(['b1']);
  });

  it('changes its key when an empty page is added', () => {
    // A newly added trailing page contributes no content ids at all, so a key built
    // from those alone would be identical before and after — and the rail would never
    // be told about the one page whose only identity is its break.
    const before = compositionKey(composePages(pack([item('q1')])));
    const after = compositionKey(composePages(pack([item('q1'), brk('b1')])));
    expect(after).not.toBe(before);
  });
});

/**
 * Where a run dropped on a page card lands.
 *
 * The rail is the only route to a page that is off screen, and it is the one drop whose
 * target names no position — a card is a whole page, not an edge — so the anchor is
 * derived rather than pointed at. Worth pinning because both failure modes are silent:
 * the wrong anchor moves items to a page nobody aimed at, and a missing one is a
 * gesture that simply does nothing.
 */
describe('dropping a run on a page card', () => {
  it('anchors after the page’s last item', () => {
    const page = { flowIds: ['a', 'b', 'c'] };
    expect(dropRunAnchor(['x'], page)).toBe('c');
  });

  it('skips members of the run when picking the anchor', () => {
    // `x` is already on this page but not at its end, so the drop is a real move and
    // the anchor has to be the last id that is *staying* — ordering a run against one
    // of its own members would be a move relative to itself.
    const page = { flowIds: ['x', 'a', 'b'] };
    expect(dropRunAnchor(['x', 'y'], page)).toBe('b');
  });

  it('moves a whole selection, not just the grabbed item', () => {
    // The regression this exists for: five swept items dropped on another page used to
    // move one. All five have to resolve to the same single anchor.
    const page = { flowIds: ['p', 'q'] };
    expect(dropRunAnchor(['a', 'b', 'c', 'd', 'e'], page)).toBe('q');
  });

  it('uses the break of a page the teacher added but never filled', () => {
    // Landing *after* the break is what puts an item on the sheet that break opened.
    const page = { flowIds: ['brk'], breakId: 'brk' };
    expect(dropRunAnchor(['x'], page)).toBe('brk');
  });

  it('declines a run that already ends the page', () => {
    const page = { flowIds: ['a', 'x', 'y'] };
    expect(dropRunAnchor(['x', 'y'], page)).toBeUndefined();
  });

  it('declines when every id on the page is moving', () => {
    // Nothing left to order against. The first sheet reaches this and is rescued
    // positionally by `moveToDocumentStart`, which needs no anchor at all.
    const page = { flowIds: ['x', 'y'] };
    expect(dropRunAnchor(['x', 'y'], page)).toBeUndefined();
  });

  it('declines an empty run', () => {
    expect(dropRunAnchor([], { flowIds: ['a'] })).toBeUndefined();
  });
});

/**
 * What a marquee catches.
 *
 * The gesture's own feedback is the reason this is worth pinning: the highlight is
 * applied on every mouse-move, so the predicate runs continuously during the drag rather
 * than once at the end. A rule that is a pixel too strict is not a wrong result the user
 * sees afterwards — it is an item that flickers or never lights up while they are still
 * dragging over it.
 */
describe('marquee hit-testing', () => {
  const item = { left: 100, right: 500, top: 200, bottom: 240 };
  const box = (x0: number, y0: number, x1: number, y1: number) =>
    marqueeBounds({ x0, y0, x1, y1 });

  it('catches an item the box merely touches, not only one it contains', () => {
    // A sweep down the middle of the column, clipping the item's lower half.
    expect(marqueeCatches(box(200, 220, 300, 400), item)).toBe(true);
    // Fully containing it obviously still counts.
    expect(marqueeCatches(box(50, 150, 600, 300), item)).toBe(true);
  });

  it('normalises a box dragged up-and-left, so direction never changes the result', () => {
    const downRight = box(50, 150, 600, 300);
    const upLeft = box(600, 300, 50, 150);
    expect(upLeft).toEqual(downRight);
    expect(marqueeCatches(upLeft, item)).toBe(true);
  });

  it('catches a zero-height item, which a strict overlap test would drop', () => {
    // A collapsed spacer. With `>` rather than `>=` it could never be swept at all.
    const collapsed = { left: 100, right: 500, top: 300, bottom: 300 };
    expect(marqueeCatches(box(80, 280, 520, 320), collapsed)).toBe(true);
  });

  it('catches an item the box only grazes by a pixel on one edge', () => {
    // The boundary case the live highlight makes visible: touching edges count, so an
    // item does not flicker as the pointer crosses its top edge.
    expect(marqueeCatches(box(100, 240, 500, 400), item)).toBe(true);
    expect(marqueeCatches(box(100, 241, 500, 400), item)).toBe(false);
  });

  it('misses an item the box stops short of on either axis', () => {
    expect(marqueeCatches(box(100, 100, 500, 199), item)).toBe(false);
    expect(marqueeCatches(box(501, 100, 600, 400), item)).toBe(false);
  });
});

describe('resolveFillCounts (§3.2)', () => {
  const item = (key: string): PackItem => ({ key });
  const heights = (entries: Record<string, number>) => new Map(Object.entries(entries));
  /** Every fill line is 10px tall in these cases; `q` items are questions. */
  const pitchOf = (fills: string[]) => (key: string) =>
    fills.includes(key) ? 10 : undefined;

  it('gives a fill element the room its sheet has left, in whole lines', () => {
    const pages = [[item('q1'), item('fill')]];
    const counts = resolveFillCounts(
      pages,
      heights({ q1: 42, fill: 30 }),
      100,
      pitchOf(['fill']),
      1,
    );
    // 100 - 42 = 58px of slack → 5 whole lines. The fill's own measured 30px is not a
    // claim on the page — the element is what is being sized.
    expect(counts.get('fill')).toBe(5);
  });

  it('gives a fill the gap its sheet’s leading item sheds', () => {
    const counts = resolveFillCounts(
      [[item('q1'), item('fill')]],
      heights({ q1: 42, fill: 30 }),
      100,
      pitchOf(['fill']),
      1,
      undefined,
      new Map([['q1', 12]]),
    );
    // 100 - (42 - 12) = 70px → 7 lines, not the 5 a charged gap would leave.
    expect(counts.get('fill')).toBe(7);
  });

  it('resolves a fill alone on a sheet to a full page of lines', () => {
    // The reference's pure answer pages are exactly this: a fill element after a page
    // break, nothing else on the sheet.
    const counts = resolveFillCounts(
      [[item('fill')]],
      heights({ fill: 10 }),
      100,
      pitchOf(['fill']),
      1,
    );
    expect(counts.get('fill')).toBe(10);
  });

  it('floors at minLines when the sheet is already full', () => {
    const counts = resolveFillCounts(
      [[item('q1'), item('fill')]],
      heights({ q1: 99, fill: 10 }),
      100,
      pitchOf(['fill']),
      2,
    );
    expect(counts.get('fill')).toBe(2);
  });

  it('gives a second fill on the same sheet only the floor', () => {
    // The first fill takes the slack — there is no more room to share, and the floor
    // keeps the second visible enough to notice and move.
    const counts = resolveFillCounts(
      [[item('q1'), item('a'), item('b')]],
      heights({ q1: 40, a: 10, b: 10 }),
      100,
      pitchOf(['a', 'b']),
      1,
    );
    expect(counts.get('a')).toBe(6);
    expect(counts.get('b')).toBe(1);
  });

  it('resolves each sheet independently', () => {
    const counts = resolveFillCounts(
      [
        [item('q1'), item('a')],
        [item('q2'), item('b')],
      ],
      heights({ q1: 42, a: 10, q2: 77, b: 10 }),
      100,
      pitchOf(['a', 'b']),
      1,
    );
    expect(counts.get('a')).toBe(5);
    expect(counts.get('b')).toBe(2);
  });

  it('returns nothing for a document with no fill elements', () => {
    const counts = resolveFillCounts(
      [[item('q1')]],
      heights({ q1: 42 }),
      100,
      () => undefined,
      1,
    );
    expect(counts.size).toBe(0);
  });
});

describe('packing a fill element (§3.2)', () => {
  it('keeps a fill on the current sheet whatever its stored height says', () => {
    // The fill's measured height is only its *last-resolved* count. Packing by it gave
    // two stable states — absorb this sheet's remainder, or take a fresh sheet whole —
    // and which one a document landed in depended on the stale number it stored.
    const items: PackItem[] = [
      { key: 'q1' },
      { key: 'fill', fillsPage: true },
      { key: 'q2' },
    ];
    // q1 half a page, the fill claiming a FULL page of measured height.
    const heights = new Map([
      ['q1', 50],
      ['fill', 100],
      ['q2', 50],
    ]);
    const { pages } = packPages(items, heights, 100);
    expect(pages.map((page) => page.map((i) => i.key))).toEqual([['q1', 'fill'], ['q2']]);
  });

  it('starts the next item on a fresh sheet — a fill ends its page', () => {
    const items: PackItem[] = [
      { key: 'q1' },
      { key: 'fill', fillsPage: true },
      { key: 'q2' },
    ];
    // Even a tiny fill consumes the rest of the sheet: q2 cannot share it.
    const heights = new Map([
      ['q1', 10],
      ['fill', 5],
      ['q2', 10],
    ]);
    const { pages } = packPages(items, heights, 100);
    expect(pages.map((page) => page.map((i) => i.key))).toEqual([['q1', 'fill'], ['q2']]);
  });

  it('moves a fill to the next sheet only when its sheet is genuinely full', () => {
    const items: PackItem[] = [{ key: 'q1' }, { key: 'fill', fillsPage: true }];
    const heights = new Map([
      ['q1', 100],
      ['fill', 10],
    ]);
    const { pages } = packPages(items, heights, 100);
    expect(pages.map((page) => page.map((i) => i.key))).toEqual([['q1'], ['fill']]);
  });
});

/**
 * The probe must measure the boxes the sheet draws.
 *
 * Every height the packer reasons about comes from the offscreen measurement probe, so
 * the probe and the sheet have to wear the same typography. They did not: `.paper`
 * carries the contract with the exporter (11pt on a fixed 12pt line) and the probe was
 * left to inherit the app shell's 16px/24px, so every text block measured taller than
 * it rendered — 24px against 16px, a question 528.89 against 504.89. The packer, told
 * each sheet was ~40px fuller than it was, ended pages early and a fill answer space
 * came back a line short of what fitted.
 *
 * No DOM here, so this asserts the wiring, exactly as `listIndent.test.ts` does for the
 * list geometry: the probe container has to carry the class. The failure it guards is
 * silent — the preview looks plausible and simply disagrees with Word about where a
 * page ends.
 */
describe('the measurement probe', () => {
  it('wears .paper, so it measures what the sheet draws', () => {
    const source = readFileSync('src/components/preview/Preview.tsx', 'utf8');
    // `left: -99999` is the probe's own signature — it is the one element parked
    // offscreen — so the window is anchored to it rather than to a class name that
    // appears all over the file.
    const offscreen = source.indexOf('left: -99999');
    expect(offscreen).toBeGreaterThan(-1);
    const probe = source.slice(offscreen - 600, offscreen);
    expect(probe).toMatch(/className="paper[\s"]/);
  });
});

describe('a table piece that opens a sheet', () => {
  /** Ten 15px rows; every row boundary is a legal break (`pageNodes`). */
  const rowsTall = (leadAt?: Map<number, number>) => {
    const tops = Array.from({ length: 10 }, (_, index) => (index + 1) * 15);
    const points = tops.slice(0, -1).map((height, index) => ({ index, height }));
    return item('q', { breakPoints: points, looseBreakPoints: points, ...(leadAt ? { leadAt } : {}) });
  };
  const sheets = (block: PackItem) => {
    const { pages, fragments } = packPages([block], new Map([['q', 150]]), PAGE);
    // A tail's `to` runs "to the end"; read it as the last row.
    return pages.map((_, page) => {
      const piece = fragments.get(`${page}:0`);
      return piece && [piece.from, Math.min(piece.to, 9)];
    });
  };

  it('fits as many rows as the sheet holds', () => {
    expect(sheets(rowsTall())).toEqual([
      [0, 5],
      [6, 9],
    ]);
  });

  it('pays for the heading rows it repeats there', () => {
    // A 50px heading on any continuation: rows 6–9 (60px) + 50 overflow, so one moves on.
    const heading = new Map(Array.from({ length: 10 }, (_, index) => [index, 50] as const));
    expect(sheets(rowsTall(heading))).toEqual([
      [0, 5],
      [6, 8],
      [9, 9],
    ]);
  });
});

describe('a question that starts a new page (startOnNewPage)', () => {
  const at = (key: string, height: number, extra: Partial<PackItem> = {}) => ({ item: item(key, extra), height });
  const run = (entries: { item: PackItem; height: number }[]) =>
    packPages(
      entries.map((e) => e.item),
      new Map(entries.map((e) => [e.item.key, e.height])),
      PAGE,
    );
  const keys = (entries: { item: PackItem; height: number }[]) =>
    run(entries).pages.map((page) => page.map((b) => b.key));

  it('closes the sheet it finds half full and opens the next with itself on it', () => {
    expect(keys([at('q1', 20), at('q2', 20, { startsSheet: true }), at('q3', 20)])).toEqual([['q1'], ['q2', 'q3']]);
  });

  it('is content, unlike a manual break: it takes its room on the sheet it opens', () => {
    const { pages } = run([at('q1', 20), at('q2', 70, { startsSheet: true }), at('q3', 40)]);
    expect(pages.map((page) => page.map((b) => b.key))).toEqual([['q1'], ['q2'], ['q3']]);
  });

  it('owns no break: the sheet it opens is nobody’s, so the .docx writes its page start', () => {
    const packed = run([at('q1', 20), at('q2', 20, { startsSheet: true })]);
    expect(packed.openedBy).toEqual([undefined, undefined]);
    expect(composePages(packed).map((page) => page.flowIds)).toEqual([['q1'], ['q2']]);
    expect(pageStarts(packed)).toEqual([{ key: 'q2', node: 0 }]);
  });

  it('opens nothing at the very top: the first sheet is already the one it asks for', () => {
    expect(keys([at('q1', 20, { startsSheet: true }), at('q2', 20)])).toEqual([['q1', 'q2']]);
  });

  it('opens nothing on a sheet a manual break has just opened: no blank page between', () => {
    const packed = run([at('q1', 20), { item: brk('b1'), height: 0 }, at('q2', 20, { startsSheet: true })]);
    expect(packed.pages.map((page) => page.map((b) => b.key))).toEqual([['q1'], ['q2']]);
    expect(packed.openedBy).toEqual([undefined, 'b1']);
  });

  it('opens one sheet, not two, where the page was full anyway', () => {
    expect(keys([at('q1', 100), at('q2', 20, { startsSheet: true })])).toEqual([['q1'], ['q2']]);
    expect(keys([at('q1', 60), at('q2', 60, { startsSheet: true })])).toEqual([['q1'], ['q2']]);
  });

  it('gives each of two in a row its own sheet', () => {
    expect(keys([at('q1', 20), at('q2', 20, { startsSheet: true }), at('q3', 20, { startsSheet: true })])).toEqual([
      ['q1'],
      ['q2'],
      ['q3'],
    ]);
  });

  it('opens at the heading that travels with a question, and brings the question with it', () => {
    expect(
      keys([at('q1', 20), at('h', 10, { startsSheet: true, keepsWithNext: true }), at('q2', 20)]),
    ).toEqual([['q1'], ['h', 'q2']]);
  });

  it('does not pull the question above along, though its last part is held against the next stem', () => {
    // A request for a new page is a break, not a squeeze: q1's tail stays with q1.
    const q1 = at('q1', 70, { keepsWithNext: true, breakPoints: [{ index: 1, height: 50 }] });
    const { pages, fragments } = run([q1, at('q2', 20, { startsSheet: true })]);
    expect(pages.map((page) => page.map((b) => b.key))).toEqual([['q1'], ['q2']]);
    expect(fragments.size).toBe(0);
  });

  it('does not split the sheet above to fill it: the item above is as it would be on its own', () => {
    const tall = at('q1', 140, { breakPoints: [{ index: 0, height: 100 }] });
    const { pages } = run([tall, at('q2', 20, { startsSheet: true })]);
    // q1 is cut where its sheet ends, as ever; q2 then starts its own sheet after the tail.
    expect(pages.map((page) => page.map((b) => b.key))).toEqual([['q1'], ['q1'], ['q2']]);
  });

  it('never opens a continuation: a tall item that asked is opened once, at its head', () => {
    const tall = at('q1', 140, { startsSheet: true, breakPoints: [{ index: 0, height: 100 }] });
    const { pages } = run([at('q0', 20), tall, at('q2', 20)]);
    expect(pages.map((page) => page.map((b) => b.key))).toEqual([['q0'], ['q1'], ['q1', 'q2']]);
  });

  it('changes nothing for items that did not ask', () => {
    const entries = [at('q1', 20), at('h', 10, { keepsWithNext: true }), at('q2', 50), at('q3', 60)];
    expect(run(entries).pages).toEqual(
      packPages(
        entries.map((e) => ({ ...e.item, startsSheet: undefined })),
        new Map(entries.map((e) => [e.item.key, e.height])),
        PAGE,
      ).pages,
    );
  });

  it('sheds its boundary gap on the sheet it opens, as any item leading a sheet does', () => {
    // 100px sheet: q2 is 70 with a 10px gap that dies at a sheet top. Leading the sheet it asked
    // for it is charged 60, so q3 (40) fits beside it; charged the gap it would not.
    const entries = [at('q1', 40), at('q2', 70, { startsSheet: true }), at('q3', 40)];
    const sized = new Map(entries.map((e) => [e.item.key, e.height]));
    const keysWith = (gaps?: Map<string, number>) =>
      packPages(entries.map((e) => e.item), sized, PAGE, gaps).pages.map((page) => page.map((b) => b.key));
    expect(keysWith(new Map([['q2', 10]]))).toEqual([['q1'], ['q2', 'q3']]);
    expect(keysWith()).toEqual([['q1'], ['q2'], ['q3']]);
  });
});

describe('a question kept on one page (keepOnOnePage)', () => {
  // The preview hands the packer no legal boundary inside the question (`breakAfter: []`) but
  // still measures every node boundary, for the case of one taller than a sheet.
  const nodesEach = (count: number, each: number) =>
    Array.from({ length: count }, (_, index) => ({ index, height: (index + 1) * each })).slice(0, -1);
  const split = (key: string, count: number, each: number) =>
    item(key, { breakPoints: nodesEach(count, each), looseBreakPoints: nodesEach(count, each) });
  const kept = (key: string, count: number, each: number) =>
    item(key, { looseBreakPoints: nodesEach(count, each) });
  const sheets = (items: PackItem[], heights: Record<string, number>) =>
    packPages(items, new Map(Object.entries(heights)), PAGE).pages.map((page) => page.map((b) => b.key));

  it('splits at the last boundary that fits when nothing asks (the control)', () => {
    expect(sheets([item('q1'), split('q2', 4, 20)], { q1: 50, q2: 80 })).toEqual([['q1', 'q2'], ['q2']]);
  });

  it('moves whole to the next sheet instead when it asks and does not fit', () => {
    expect(sheets([item('q1'), kept('q2', 4, 20)], { q1: 50, q2: 80 })).toEqual([['q1'], ['q2']]);
  });

  it('stays where it is when it fits', () => {
    expect(sheets([item('q1'), kept('q2', 4, 20)], { q1: 20, q2: 80 })).toEqual([['q1', 'q2']]);
  });

  it('is still cut where the sheet ends when it is taller than a sheet', () => {
    const { pages, fragments } = packPages([kept('q2', 6, 25)], new Map([['q2', 150]]), PAGE);
    expect(pages.map((page) => page.map((b) => b.key))).toEqual([['q2'], ['q2']]);
    expect(fragments.get(placementKey(0, 0))).toMatchObject({ from: 0, continued: false });
    expect(fragments.get(placementKey(1, 0))).toMatchObject({ continued: true });
  });

  it('starts a long one on a fresh sheet before cutting it', () => {
    expect(sheets([item('q1'), kept('q2', 6, 25)], { q1: 50, q2: 150 })).toEqual([['q1'], ['q2'], ['q2']]);
  });

  it('takes a heading above it along, as for any item that moves', () => {
    const h = item('h', { keepsWithNext: true });
    expect(sheets([item('q1'), h, kept('q2', 4, 20)], { q1: 40, h: 10, q2: 80 })).toEqual([['q1'], ['h', 'q2']]);
  });
});
