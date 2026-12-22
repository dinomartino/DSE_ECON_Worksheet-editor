import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

/**
 * One drag on a diagram is one undo step, in a real Chrome with a real mouse (k-1007).
 *
 *   node scripts/diagram-undo-verify.mjs [--url=http://localhost:3000] [--out=/tmp/diagram-undo-verify] [--only=slow,passWords]
 *
 * On the frozen v1 paper, its figure given one of every part a teacher can drag: each part is
 * dragged in six moves, must follow the mouse, and must come back with one Undo and go again
 * with one Redo. Also: a held arrow key; a drag stopped by Esc, taken away by the system or
 * brought back to its start; ⌘Z mid-drag; drawing a curve; the crop frame; a saved graph's own
 * history; a flow chart's boxes; and a slow drag, 2 px a move, that must not hop (k-1014),
 * nor stick where a label, an axis title or a whole shape passes a point (k-1019). The canvas opens from the page and from the side panel.
 * Exits non-zero if a check fails.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const URL_BASE = opt('url', 'http://localhost:3000');
const OUT = opt('out', '/tmp/diagram-undo-verify');
mkdirSync(OUT, { recursive: true });
const corpus = (name) => JSON.parse(readFileSync(new URL(`../src/test/corpus/${name}`, import.meta.url), 'utf8'));

let failures = 0;
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures += 1;
};
const t = (text) => ({ en: [{ text }], zh: [{ text }] });

const doc = corpus('v1-published.json');
delete doc.cover;
doc.title = t('Undo paper');
const fig = doc.questions.flatMap((q) => q.blocks).find((b) => b.kind === 'diagram');
Object.assign(fig.diagram, {
  curves: [{ ...fig.diagram.curves[0], id: 'c', points: [{ x: 0.08, y: 0.92 }, { x: 0.32, y: 0.62 }], label: t('QQ') }],
  points: [
    { id: 'p', at: { x: 0.2, y: 0.3 }, label: t('PT'), xTickLabel: t('XT'), yTickLabel: t('YT') },
    { id: 'p2', at: { x: 0.95, y: 0.95 } },
  ],
  labels: [{ id: 'l', at: { x: 0.6, y: 0.92 }, text: t('FREE') }],
  arrows: [{ id: 'a', from: { x: 0.45, y: 0.72 }, to: { x: 0.72, y: 0.72 }, label: t('ARR') }],
  areas: [{ id: 'ar', vertices: [{ x: 0.42, y: 0.15 }, { x: 0.66, y: 0.15 }, { x: 0.66, y: 0.45 }, { x: 0.42, y: 0.45 }], label: t('AREA') }],
  spans: [{ id: 's', from: { x: 0.82, y: 0.2 }, to: { x: 0.82, y: 0.55 }, style: 'doubleArrow', label: t('SPN') }],
});
fig.diagram.x = { ...fig.diagram.x, title: t('Quantity'), ticks: [{ id: 'k', at: 0.5, label: t('TK') }] };
fig.diagram.y = { ...fig.diagram.y, title: t('Price') };
// The slow drags' figure: D and S meet at E, which rides on them; a price line hangs on P.
const slowDoc = { ...structuredClone(doc), id: 'slowdrag', title: t('Slow paper') };
const slowFig = slowDoc.questions.flatMap((q) => q.blocks).find((b) => b.id === fig.id);
const straight = (id, ax, ay, bx, by, extra = {}) => ({ id, points: [{ x: ax, y: ay }, { x: bx, y: by }], shape: 'straight', ...extra });
slowFig.diagram = {
  x: slowFig.diagram.x,
  y: slowFig.diagram.y,
  curves: [
    straight('d', 0.3, 0.9, 0.64, 0.46, { label: t('DD') }),
    straight('s', 0.3, 0.25, 0.85, 0.8),
    straight('hung', 0, 0.3, 1, 0.3, { derive: { kind: 'level', y: { point: 'p' } } }),
  ],
  points: [
    { id: 'p', at: { x: 0.2, y: 0.3 }, dot: true },
    { id: 'e', at: { x: 7 / 12, y: 8 / 15 }, anchor: { cross: ['d', 's'] }, dot: true },
    { id: 'q', at: { x: 0.2, y: 0.52 }, dot: true },
    { id: 'p2', at: { x: 0.95, y: 0.95 }, dot: true },
  ],
  labels: [],
  arrows: [],
};
// The figure with one of every part again, and a point in the open for them to be dragged past.
const passDoc = { ...structuredClone(doc), id: 'passdrag', title: t('Pass paper') };
const passFig = passDoc.questions.flatMap((q) => q.blocks).find((b) => b.id === fig.id);
const PASSED = { x: 0.56, y: 0.6 };
passFig.diagram.points.push({ id: 'q', at: PASSED });
passFig.diagram.y = { ...passFig.diagram.y, ticks: [{ id: 'ky', at: 0.7, label: t('TY') }] };
const flowDoc = corpus('v4-flow-figures.json');
const graph = { ...corpus('graph-v1.json'), id: 'gundo', name: 'Undo graph', block: { ...fig, id: 'gblock' }, language: 'en' };

const browser = await chromium.launch({ channel: 'chrome' });
const seed = [
  ([papers, graph]) => {
    localStorage.setItem('econ-worksheet-last-seen-version', '99.0.0');
    localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: 'en', paper: 'en' }));
    if (localStorage.getItem('econ-worksheet-index')) return;
    localStorage.setItem('econ-worksheet-index', JSON.stringify(papers.map(([id, title]) => ({ id, title, updatedAt: '2026-12-22T00:00:00.000Z' }))));
    for (const [id, , body] of papers) localStorage.setItem(`econ-worksheet:${id}`, body);
    localStorage.setItem(`econ-graph:${graph.id}`, JSON.stringify(graph));
  },
  [[[doc.id, 'Undo paper', JSON.stringify(doc)], [slowDoc.id, 'Slow paper', JSON.stringify(slowDoc)], [passDoc.id, 'Pass paper', JSON.stringify(passDoc)], [flowDoc.id, 'Flow paper', JSON.stringify(flowDoc)]], graph],
];
const errors = [];

async function open(title) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(...seed);
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL_BASE, { waitUntil: 'networkidle', timeout: 60_000 });
  // No blur behind the canvas: without a graphics card it costs most of each frame here.
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important} *{backdrop-filter:none!important}' });
  if (title) {
    await page.getByRole('button', { name: new RegExp(title) }).first().click();
    await page.locator('#print-root .paper').first().waitFor({ timeout: 60_000 });
    await page.waitForTimeout(1200);
  }
  return page;
}

/** Click the figure holding `words` on the page, through the select button laid over it. */
async function onFigure(page, words, clickCount) {
  const figure = page.locator('#print-root svg').filter({ hasText: words }).first();
  await figure.scrollIntoViewIfNeeded();
  const b = await figure.boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { clickCount });
}

/** Everything a check does on one open canvas. The figure is compared as drawn. */
function canvasOn(page) {
  const stage = page.locator('div.select-none.bg-white.shadow-2xl').first();
  const art = stage.locator('> div').first();
  const drawn = () => art.innerHTML();
  const settle = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const key = async (k) => {
    await page.keyboard.press(k);
    await settle();
  };
  const undo = () => key('Control+z');
  const redo = () => key('Control+Shift+z');
  const textAt = async (words) => {
    const b = await art.locator('text', { hasText: new RegExp(`^${words}$`) }).first().boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  /** Unit space to the screen, read off the two drawn points. */
  const plot = async () => {
    const dots = await art.locator('circle').evaluateAll((nodes) => nodes.map((n) => { const b = n.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }));
    const [a, b] = [dots.reduce((m, d) => (d.x < m.x ? d : m)), dots.reduce((m, d) => (d.x > m.x ? d : m))];
    return (x, y) => ({ x: a.x + ((x - 0.2) / 0.75) * (b.x - a.x), y: a.y + ((y - 0.3) / 0.65) * (b.y - a.y) });
  };
  /** Press at `from`, move by (dx, dy) in six moves; returns how many different figures were drawn. */
  const drag = async (from, dx, dy, { release = true, pause = 0 } = {}) => {
    const seen = new Set();
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i += 1) {
      await page.mouse.move(from.x + (dx * i) / 6, from.y + (dy * i) / 6);
      await settle();
      seen.add(await drawn());
      if (pause && i === 3) await page.waitForTimeout(pause);
    }
    if (release) {
      await page.mouse.up();
      await settle();
    }
    return seen.size;
  };
  return { stage, art, drawn, settle, key, undo, redo, textAt, plot, drag };
}

/** One drag, one Undo, one Redo; leaves the figure as it found it. */
async function oneStep(c, what, from, dx, dy, options = {}) {
  const before = await c.drawn();
  const seen = await c.drag(from, dx, dy, options);
  const after = await c.drawn();
  await c.undo();
  const undone = await c.drawn();
  await c.redo();
  const redone = await c.drawn();
  check(after !== before && seen === 6 && undone === before && redone === after, `${what}: follows the mouse (${seen} of 6 drawn), one Undo, one Redo`);
  for (let i = 0; i < 12 && (await c.drawn()) !== before; i += 1) await c.undo();
}

/** The paper's figure, opened in the canvas from the page. */
async function openFigure(paper = 'Undo paper', words = 'QQ') {
  const page = await open(paper);
  await onFigure(page, words, 2);
  await page.getByText('Draw diagram').first().waitFor();
  await page.waitForTimeout(500);
  const c = canvasOn(page);
  return { page, c, at: await c.plot() };
}

async function wordChecks() {
  const { page, c } = await openFigure();
  await page.screenshot({ path: `${OUT}/open.png` });
  for (const [what, words] of [['curve label', 'QQ'], ['point label', 'PT'], ['free text', 'FREE'], ['arrow label', 'ARR'], ['area label', 'AREA'], ['span label', 'SPN'], ['x-axis title', 'Quantity'], ['y-axis title', 'Price']])
    await oneStep(c, what, await c.textAt(words), 34, -30);
  await oneStep(c, 'axis tick', await c.textAt('TK'), 40, 0);
  await oneStep(c, 'point’s x label', await c.textAt('XT'), 40, 0);
  await oneStep(c, 'point’s y label', await c.textAt('YT'), 0, 40);
  await page.context().close();
}

async function shapeChecks() {
  const { page, c, at } = await openFigure();
  await oneStep(c, 'point', at(0.2, 0.3), 45, 30);
  await oneStep(c, 'curve', at(0.2, 0.77), 45, 25);
  await oneStep(c, 'curve end', at(0.32, 0.62), 40, 40);
  await oneStep(c, 'arrow', at(0.52, 0.72), 30, 30);
  await oneStep(c, 'arrow tip', at(0.72, 0.72), 30, 40);
  await oneStep(c, 'area', at(0.47, 0.2), 30, -30);
  await oneStep(c, 'area corner', at(0.42, 0.45), -35, -30);
  await oneStep(c, 'span', at(0.82, 0.29), 30, 0);
  await oneStep(c, 'span end', at(0.82, 0.55), 0, -40);
  await oneStep(c, 'curve label, with a 1.3 s pause mid-drag', await c.textAt('QQ'), 34, -30, { pause: 1300 });
  await page.context().close();
}

async function paperChecks() {
  const { page, c, at } = await openFigure();
  const stored = () => page.evaluate((id) => localStorage.getItem(`econ-worksheet:${id}`), doc.id);
  const figureOf = (json) => JSON.stringify(JSON.parse(json).questions.flatMap((q) => q.blocks).find((b) => b.id === fig.id));

  // A real change first; what follows must leave its Undo next in line.
  const clean = await c.drawn();
  await c.drag(await c.textAt('FREE'), 30, -20);
  const moved = await c.drawn();
  const stillNext = async (what) => {
    await c.settle();
    const same = (await c.drawn()) === moved;
    await c.undo();
    const back = (await c.drawn()) === clean;
    await c.redo();
    check(same && back && (await c.drawn()) === moved && (await page.getByText('Draw diagram').count()) > 0, what);
  };
  await c.drag(await c.textAt('QQ'), 40, -40, { release: false });
  await page.keyboard.press('Escape');
  await page.mouse.move(700, 500);
  await page.mouse.up();
  await stillNext('Esc mid-drag puts the label back, keeps the canvas open, adds no undo step');
  await c.drag(await c.textAt('QQ'), 40, -40, { release: false });
  await c.stage.dispatchEvent('pointercancel', { bubbles: true });
  await page.mouse.up();
  await stillNext('a drag the system takes away adds no undo step');
  for (const [what, from] of [['label', await c.textAt('QQ')], ['point', { x: at(0.2, 0.3).x + 5, y: at(0.2, 0.3).y + 4 }]]) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 40, from.y + 30, { steps: 4 });
    await page.mouse.move(from.x, from.y, { steps: 4 });
    await page.mouse.up();
    await stillNext(`a ${what} dragged out and back to its start adds no undo step`);
  }
  await page.mouse.click(at(0.2, 0.77).x, at(0.2, 0.77).y);
  await stillNext('a click adds no undo step');
  await page.keyboard.press('Escape');
  await c.drag(await c.textAt('QQ'), 40, -40, { release: false });
  await page.keyboard.press('Control+z');
  await page.mouse.up();
  await c.settle();
  const dropped = await c.drawn();
  await c.undo();
  check(dropped !== moved && (await c.drawn()) === moved, '⌘Z mid-drag is ignored; the drag lands as one undo step');

  // Arrow keys: held, then tapped at the edge where nothing can move.
  const q = await c.textAt('FREE');
  await page.mouse.click(q.x, q.y);
  await c.settle();
  const still = await c.drawn();
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(500);
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(30);
  }
  await page.keyboard.up('ArrowRight');
  await c.settle();
  const nudged = await c.drawn();
  await c.undo();
  const unnudged = await c.drawn();
  await c.redo();
  check(nudged !== still && unnudged === still && (await c.drawn()) === nudged, 'arrow key held for 13 steps: one Undo, one Redo');
  await c.undo();
  await page.keyboard.press('Escape');

  // Drawing a curve, and a stray click with the curve tool.
  const tool = page.locator('button[title^="Curve:"]');
  await tool.click();
  await oneStep(c, 'drawing a curve', at(0.05, 0.05), 90, -60);
  await tool.click();
  await page.mouse.click(at(0.05, 0.05).x, at(0.05, 0.05).y);
  await stillNext('a stray click with the curve tool draws nothing, adds no undo step');
  await page.locator('button[title^="Select:"]').click();

  // The crop frame's right edge.
  const crop = page.locator('.zone-dark button').filter({ hasText: /Crop$/ }).first();
  await crop.click();
  await c.settle();
  const grip = page.locator('div.select-none.bg-white.shadow-2xl [role="presentation"]').nth(1);
  const g = await grip.boundingBox();
  const uncropped = await c.drawn();
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(g.x + g.width / 2 + 30, g.y + g.height / 2 + 30, { steps: 5 });
  await page.keyboard.press('Escape');
  await page.mouse.move(g.x + 60, g.y + 60, { steps: 3 });
  await page.mouse.up();
  await c.settle();
  check((await c.drawn()) === uncropped && (await page.locator('div.select-none.bg-white.shadow-2xl [role="presentation"]').count()) === 8, 'Esc mid-crop puts the frame back and stays in Crop');
  await crop.click();
  await stillNext('a cancelled crop adds no undo step');
  await c.undo();
  check((await c.drawn()) === clean, 'everything undone: the figure is as opened');
  await page.waitForTimeout(1800);
  check(figureOf(await stored()) === JSON.stringify(fig), 'and the saved figure is byte for byte the one opened');

  // The same canvas from the side panel's thumbnail, whose edits travel a longer way.
  await page.getByRole('button', { name: 'Done' }).last().click();
  await onFigure(page, 'QQ', 1);
  await page.locator('button.group\\/preview').first().click();
  await page.getByText('Draw diagram').first().waitFor();
  await page.waitForTimeout(400);
  const p = canvasOn(page);
  await oneStep(p, 'from the side panel, curve label', await p.textAt('QQ'), 34, -30);
  const pt = await p.textAt('FREE');
  await page.mouse.click(pt.x, pt.y);
  await p.settle();
  const s0 = await p.drawn();
  for (let i = 0; i < 6; i += 1) await p.key('ArrowDown');
  const s1 = await p.drawn();
  await p.undo();
  check(s1 !== s0 && (await p.drawn()) === s0, 'from the side panel, six quick arrow-key taps: one Undo');
  await page.context().close();
}

async function graphChecks() {
  const page = await open();
  await page.getByRole('button', { name: /^Graphs/ }).first().click();
  await page.getByText('Undo graph').first().click();
  await page.locator('div.select-none.bg-white.shadow-2xl').first().waitFor();
  await page.waitForTimeout(800);
  const c = canvasOn(page);
  await oneStep(c, 'saved graph, curve label with a 0.8 s pause', await c.textAt('QQ'), 34, -30, { pause: 800 });
  const s0 = await c.drawn();
  const quick = async (words) => {
    const from = await c.textAt(words);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 30, from.y - 30, { steps: 3 });
    await page.mouse.up();
  };
  await quick('QQ');
  await c.settle();
  const s1 = await c.drawn();
  await quick('ARR');
  await c.settle();
  await c.undo();
  const u1 = await c.drawn();
  await c.undo();
  check(u1 === s1 && (await c.drawn()) === s0, 'saved graph, two quick drags: two undo steps');
  await page.context().close();
}

async function flowChecks() {
  const page = await open('Flow paper');
  await onFigure(page, 'Tertiary', 2);
  await page.getByText('Edit flow chart').first().waitFor();
  await page.waitForTimeout(400);
  const c = canvasOn(page);
  const box = await c.art.locator('text', { hasText: /^Tertiary/ }).first().boundingBox();
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const s0 = await c.drawn();
  const go = async (dx, dy, end) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 });
    if (end) await end();
    await page.mouse.up();
    await c.settle();
  };
  const other = await c.art.locator('text', { hasText: /^Secondary/ }).first().boundingBox();
  await go(other.x + other.width / 2 - from.x, other.y + other.height / 2 - from.y);
  const s1 = await c.drawn();
  await c.undo();
  check(s1 !== s0 && (await c.drawn()) === s0, 'flow chart box: one Undo');
  await go(60, 40, () => page.keyboard.press('Escape'));
  check((await c.drawn()) === s0 && (await page.getByText('Edit flow chart').count()) > 0, 'flow chart: Esc mid-drag puts the box back and keeps the editor open');
  await go(6, 4);
  await c.redo();
  check((await c.drawn()) === s1, 'flow chart: a box dropped where it was adds no undo step (Redo is still there)');
  await page.context().close();
}

/** Asks, after a drag, whether one Undo and one Redo cover it; leaves the figure as it is now. */
async function undoCheck(c) {
  const start = await c.drawn();
  return async () => {
    const after = await c.drawn();
    await c.undo();
    const back = (await c.drawn()) === start;
    await c.redo();
    const again = (await c.drawn()) === after;
    await c.undo();
    return after !== start && back && again;
  };
}

/** A hand moving slowly: 2 px a move, less than any catch radius, so a part near itself would stick. */
async function slowChecks() {
  const { page, c, at } = await openFigure('Slow paper', 'DD');
  await page.screenshot({ path: `${OUT}/slow.png` });
  const dots = () => c.art.locator('circle').evaluateAll((nodes) => nodes.map((n) => { const b = n.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; }));
  const offBy = async (x, y) => Math.min(...(await dots()).map(([a, b]) => Math.hypot(a - x, b - y)));
  /** Drag by (dx, dy) in 2 px moves; how many figures were drawn, and the dot's worst distance from the mouse. */
  const slow = async (from, dx, dy) => {
    const moves = Math.round(Math.hypot(dx, dy) / 2);
    const seen = new Set();
    let worst = 0;
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    // The first few pixels are still a click; the drag proper is what must keep up.
    await page.mouse.move(from.x + (dx * 4) / moves, from.y + (dy * 4) / moves);
    for (let i = 5; i <= moves; i += 1) {
      const x = from.x + (dx * i) / moves;
      const y = from.y + (dy * i) / moves;
      await page.mouse.move(x, y);
      await c.settle();
      seen.add(await c.drawn());
      worst = Math.max(worst, await offBy(x, y));
    }
    await page.mouse.up();
    await c.settle();
    return { seen: seen.size, of: moves - 4, worst };
  };
  const oneUndo = await undoCheck(c);
  const p = at(0.2, 0.3);
  const free = await slow(p, 60, 24);
  check(free.seen === free.of && free.worst < 1.5, `slow drag, point: drawn at every move (${free.seen} of ${free.of}), under the mouse (at most ${free.worst.toFixed(1)} px off)`);
  check(await oneUndo(), 'slow drag, point: one Undo, one Redo');
  // D's end, up D and past E, which rides on it.
  const [end, e] = [at(0.64, 0.46), at(7 / 12, 8 / 15)];
  const line = await slow(end, (e.x - end.x) * 1.6, (e.y - end.y) * 1.6);
  check(line.seen === line.of, `slow drag, curve end past the point riding on the curve: drawn at every move (${line.seen} of ${line.of})`);
  check(await oneUndo(), 'slow drag, curve end: one Undo, one Redo');
  // What does not move with the point still catches it, 6 px short.
  for (const [what, target] of [['another point', at(0.2, 0.52)], ['the crossing', e]]) {
    const long = Math.hypot(target.x - p.x, target.y - p.y);
    const short = (long - 6) / long;
    await slow(p, (target.x - p.x) * short, (target.y - p.y) * short);
    const on = (await dots()).filter(([x, y]) => Math.hypot(x - target.x, y - target.y) < 1.5).length;
    check(on === 2, `slow drag, point let go 6 px from ${what}: lands exactly on it`);
    check(await oneUndo(), `slow drag, point onto ${what}: one Undo, one Redo`);
  }
  await page.context().close();
}

/** Text and whole shapes, dragged slowly over a point that stays put: they must not catch on it. */
async function passChecks(parts) {
  const { page, c, at } = await openFigure('Pass paper');
  const over = at(PASSED.x, PASSED.y);
  const oneUndo = await undoCheck(c);
  for (const [what, grab] of parts) {
    const from = typeof grab === 'string' ? await c.textAt(grab) : at(...grab);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(over.x - 16.5, over.y - 16.5);
    await c.settle();
    const seen = new Set();
    for (let d = -15; d <= 15; d += 1.5) {
      await page.mouse.move(over.x + d, over.y + d);
      await c.settle();
      seen.add(await c.drawn());
    }
    await page.mouse.up();
    await c.settle();
    const undone = await oneUndo();
    check(seen.size === 21 && undone, `slow drag past a point, ${what}: drawn at every move (${seen.size} of 21), one Undo, one Redo`);
  }
  await page.context().close();
}

const passWords = () => passChecks([['curve label', 'QQ'], ['point label', 'PT'], ['free text', 'FREE'], ['arrow label', 'ARR'], ['area label', 'AREA'], ['span label', 'SPN']]);
const passAxes = () => passChecks([['x-axis title', 'Quantity'], ['y-axis title', 'Price'], ['x-axis tick', 'TK'], ['y-axis tick', 'TY'], ['point’s x label', 'XT'], ['point’s y label', 'YT'], ['whole area', [0.47, 0.2]], ['whole span', [0.82, 0.29]]]);

/** Ends and corners still catch: let go 6 px off a point, each lands where it would dropped right on it. */
async function catchChecks() {
  const { page, c, at } = await openFigure('Pass paper');
  const q = at(PASSED.x, PASSED.y);
  const oneUndo = await undoCheck(c);
  for (const [what, grab] of [['curve end', [0.32, 0.62]], ['arrow tip', [0.72, 0.72]], ['arrow tail', [0.45, 0.72]], ['area corner', [0.42, 0.45]], ['span end', [0.82, 0.55]], ['span’s other end', [0.82, 0.2]]]) {
    const from = at(...grab);
    const dropped = [];
    for (const off of [0, 6]) {
      await c.drag(from, q.x + off - from.x, q.y - from.y);
      dropped.push(await c.drawn());
      if (!off) await c.undo();
    }
    check(dropped[0] === dropped[1] && (await oneUndo()), `${what} let go 6 px from a point: lands exactly on it, one Undo, one Redo`);
  }
  await page.context().close();
}

const groups = { passWords, passAxes, catch: catchChecks, word: wordChecks, shape: shapeChecks, paper: paperChecks, graph: graphChecks, flow: flowChecks, slow: slowChecks };
const only = opt('only', '').split(',').filter(Boolean);
const done = await Promise.allSettled(Object.entries(groups).filter(([name]) => !only.length || only.includes(name)).map(([, run]) => run()));
for (const d of done) if (d.status === 'rejected') check(false, `stopped: ${String(d.reason).slice(0, 1500)}`);
check(errors.length === 0, `no page errors ${errors.join(' | ')}`);
await browser.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
