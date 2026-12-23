#!/usr/bin/env node
// k-1060 (film 4): takes the film's stills: one sharp picture per state of the REAL app, with the boxes of what is in it.
// One teacher, one paper, one chat: "Monday's quiz is two questions short".
//
//   node scripts/film4/capture/states.mjs --phase=open|write|change|long|key|check|export [--ai=replay|live] [--again] [--port=3981]
//
// Phases chain: each starts from the browser storage the one before it left (<scratch>/<phase>.ls.json), so one phase can be
// taken again alone. `replay` (the default, free) answers the AI calls with recorded real answers (capture/fixtures/); `live`
// asks the DEV Mentor on this machine once per call and writes the ledger (ai-relay.mjs, capped at 150 credits in all).
//
// Out: <store>/stills/<id>.png and <scratch>/<phase>.stills.json = { id: { x, y, w, h (viewport CSS px), dpr, rects: { name: {x,y,w,h} } } }.
// `node scripts/film4/capture/register.mjs` merges the phases into stage/stills.js, which the scenes read.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { makeAi } from './ai-relay.mjs';
import { APP, DOC_ID, FORBIDDEN, MENTOR, MODEL, STILLS, basePaper, dismissHint, makeHold, openApp, pollUntil, startApp, t } from './common.mjs';
import { MAIN_ROOT } from '../paths.mjs';

const args = process.argv.slice(2);
const opt = (name, d) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? d;
const PHASE = opt('phase');
const MODE = opt('ai', 'replay');
const DPR = Number(opt('dpr', '3'));
const SCRATCH = path.resolve(opt('scratch', process.env.FILM_SCRATCH ?? '/root/k1060-work/cap'));
const BANK = opt('bank', path.join(MAIN_ROOT, 'demo-media/film-promo/assets/bank'));

export const TITLE = 'S5 Price controls quiz';
export const SAY = 'A price ceiling question with a table';
export const HARDER = 'make Q4 harder';
export const LONG = 'write an 8-mark LQ on price ceilings';
const REF = 'DSE2018/P1/Q18';

/** The teacher's paper: three MC questions (invented for the film, HKDSE economics, keys A, D, A) and 2 cm margins. */
function paper() {
  const mc = (id, stem, options, answerIndex) => ({
    id, type: 'mcq', marks: 1, answerIndex,
    blocks: [{ kind: 'paragraph', id: `${id}b`, text: t(stem) }],
    options: options.map((x, i) => ({ id: `${id}o${i}`, text: t(x) })),
  });
  const base = basePaper();
  return {
    ...base, id: DOC_ID, name: TITLE, title: t(TITLE, '中五價格管制小測'), layout: [],
    pageSetup: { ...base.pageSetup, margins: { top: 1134, right: 1134, bottom: 1134, left: 1134 } },
    questions: [
      mc('q1', 'A price floor is set above the equilibrium price. Which of the following is a likely result?', ['A surplus', 'A shortage', 'No change in quantity traded', 'A fall in price'], 0),
      mc('q2', 'A price ceiling is set above the equilibrium price. Which of the following is correct?', ['The market price will rise to the ceiling.', 'There will be a shortage.', 'There will be a surplus.', 'The market price will not change.'], 3),
      mc('q3', 'Which of the following is an example of a price floor?', ['The statutory minimum wage', 'A rent ceiling on flats', 'A tax on cigarettes', 'An import quota on rice'], 0),
    ],
    flow: ['q1', 'q2', 'q3'].map((id) => ({ type: 'question', id })),
  };
}

const t0 = Date.now();
const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(6), ...a);
const WIN = { width: 1440, height: 900 };
const TALL = { width: 1440, height: 1560 };

/** The page side of the measuring: boxes of elements, of the lines of a text, inside shadow roots too. */
const MEASURE = () => {
  const round = (n) => Math.round(n * 100) / 100;
  const box = (r) => ({ x: round(r.left), y: round(r.top), w: round(r.width), h: round(r.height) });
  /** The boxes of the visual lines of an element's text. */
  const lines = (el) => {
    const out = [];
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (!n.nodeValue.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (r.width < 0.5) continue;
        const l = out.find((o) => Math.abs((o.top + o.bottom) / 2 - (r.top + r.bottom) / 2) < Math.min(o.bottom - o.top, r.height) * 0.45);
        if (l) { l.left = Math.min(l.left, r.left); l.right = Math.max(l.right, r.right); l.top = Math.min(l.top, r.top); l.bottom = Math.max(l.bottom, r.bottom); }
        else out.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
      }
    }
    return out.sort((a, b) => a.top - b.top).map((o) => box({ left: o.left, top: o.top, width: o.right - o.left, height: o.bottom - o.top }));
  };
  window.__film = { box, lines };
};

async function run() {
  fs.mkdirSync(STILLS, { recursive: true });
  fs.mkdirSync(SCRATCH, { recursive: true });
  const app = await startApp(Number(opt('port', '3981')));
  const relay = { generates: [], raws: [], other: [], leaks: [], errors: [], bank: [], bankMisses: [] };
  const hold = makeHold();
  const stills = {};
  const words = [];
  // --keep-typing: the key-by-key stills of the last take of this phase stay (same text, same box)
  const last = path.join(SCRATCH, `${PHASE}.stills.json`);
  const kept = args.includes('--keep-typing') && fs.existsSync(last) ? JSON.parse(fs.readFileSync(last, 'utf8')) : {};
  const from = { open: null, write: null, change: 'write', long: 'change', key: 'long', check: 'long', export: 'check' }[PHASE];
  const seed = from ? JSON.parse(fs.readFileSync(path.join(SCRATCH, `${from}.ls.json`), 'utf8')) : undefined;
  const usesAi = ['write', 'change', 'long'].includes(PHASE);
  const ai = await makeAi({ mode: usesAi ? MODE : 'stand-in', jobId: PHASE, take: 'take1', model: MODEL, mentorHost: MENTOR, again: args.includes('--again'), maxCalls: 6, maxCredits: 60, budget: 150 });
  let ok = false;
  const s = await openApp(app, { dpr: DPR, viewport: WIN, doc: paper(), title: TITLE, ai, relay, hold, seed, bank: BANK, answer: () => { throw new Error('no AI call is expected in this phase'); } });
  const { page, ctx } = s;
  log(`${PHASE}: app open (${app.version}, AI ${ai.mode})`);

  // ---- helpers over the open page -------------------------------------------------------------------------------------------
  await page.evaluate(MEASURE);
  const pause = (ms) => page.waitForTimeout(ms);
  const size = async (v) => { await page.setViewportSize(v); await pause(700); };
  const boxOf = async (loc) => {
    const b = await loc.first().boundingBox();
    if (!b) throw new Error('no box for a locator');
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  };
  const check = async (where) => {
    // The past papers' own words don't count. They are hidden by visibility, never by display: that would empty the list and lose its place.
    const hit = await page.evaluate((src) => {
      const re = () => new RegExp(src, 'ig');
      const cards = [...document.querySelectorAll('[data-reference-card]')];
      const keep = cards.map((c) => c.style.visibility);
      cards.forEach((c) => { c.style.visibility = 'hidden'; });
      const found = document.body.innerText.match(re()) ?? [];
      cards.forEach((c, i) => { c.style.visibility = keep[i]; });
      return found.slice(0, 5);
    }, FORBIDDEN.source);
    if (hit.length) words.push({ where, hit });
  };
  /**
   * A still: `target` = a locator, a box, or 'window'. rects: name → locator | box | array of them. `pad` px around the box.
   */
  const snap = async (id, target, rects = {}, { pad = 0, quiet = false } = {}) => {
    const v = page.viewportSize();
    const b = target === 'window' ? { x: 0, y: 0, w: v.width, h: v.height } : typeof target.first === 'function' ? await boxOf(target) : target;
    // whole CSS px, so the picture's edges fall on device pixels
    const x0 = Math.max(0, Math.floor(b.x - pad)), y0 = Math.max(0, Math.floor(b.y - pad));
    const x1 = Math.min(v.width, Math.ceil(b.x + b.w + pad)), y1 = Math.min(v.height, Math.ceil(b.y + b.h + pad));
    const measured = {};
    for (const [name, r] of Object.entries(rects)) {
      if (Array.isArray(r)) measured[name] = r;
      else if (typeof r.first === 'function') { if (await r.count()) measured[name] = await boxOf(r); } else measured[name] = r;
    }
    await page.screenshot({ path: path.join(STILLS, `${id}.png`), clip: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, scale: 'device', caret: 'initial' });
    stills[id] = { x: x0, y: y0, w: x1 - x0, h: y1 - y0, dpr: DPR, rects: measured };
    if (!quiet) { await check(id); log('still', id, `${x1 - x0}×${y1 - y0}`); }
  };
  const save = async () => {
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await pause(1600);
    const ls = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)])));
    fs.writeFileSync(path.join(SCRATCH, `${PHASE}.ls.json`), JSON.stringify(ls));
  };
  const panel = page.locator('aside [data-write-panel]');
  const composer = page.locator('aside [data-chat-composer]');
  const input = composer.locator('[data-chat-input]');
  const send = page.locator('aside [data-chat-send]').first();
  const paperEl = page.locator('#print-root .paper');
  /** The chat box itself: the rounded, bordered box around the text field. */
  const chatBox = async () => {
    const h = await input.first().evaluateHandle((el) => {
      let n = el;
      while (n.parentElement && !(parseFloat(getComputedStyle(n).borderTopWidth) > 0 && parseFloat(getComputedStyle(n).borderTopLeftRadius) >= 8)) n = n.parentElement;
      return n;
    });
    const b = await h.asElement().boundingBox();
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  };
  const openWrite = async () => {
    await page.locator('[data-sidebar-tab="write"]').first().click();
    await input.first().waitFor({ state: 'visible' });
    await pause(600);
    await dismissHint(page);
  };
  /** Types `text` one key at a time: one still of the chat box per state (`<id>-00` is the empty box). */
  const typed = async (id, text) => {
    // the browser's own red spelling marks ("LQ", "Q4") are not the app's
    await input.first().evaluate((el) => { el.spellcheck = false; });
    await input.first().click();
    await page.mouse.move(20, 880); // off the box: a resting pointer would shade the button that slides under it
    await pause(250);
    const done = `${id}-${String(text.length).padStart(2, '0')}`;
    if (kept[done]?.font) {
      await page.keyboard.insertText(text);
      await pause(500);
      for (const [k, v] of Object.entries(kept)) if (new RegExp(`^${id}-\\d\\d$`).test(k)) stills[k] = v;
      log(`typed ${id}: kept from the last take`);
      return;
    }
    // The box's height for this text is measured once with the whole text in, so every still has the same frame.
    await page.keyboard.insertText(text);
    await pause(400);
    const full = await chatBox();
    const lineRects = await page.evaluate(() => {
      const el = document.querySelector('aside [data-chat-input]');
      const cs = getComputedStyle(el);
      return { font: cs.font, lineHeight: cs.lineHeight, box: window.__film.box(el.getBoundingClientRect()), pad: [cs.paddingLeft, cs.paddingTop] };
    });
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');
    await pause(300);
    for (let i = 0; i <= text.length; i++) {
      if (i) await page.keyboard.press(text[i - 1] === ' ' ? 'Space' : text[i - 1]);
      await pause(45);
      // the row of parts under the box (Stem, Options, A …) comes and goes while a question is named, and moves it: follow the box
      const now = await chatBox();
      await snap(`${id}-${String(i).padStart(2, '0')}`, { ...full, x: now.x, y: now.y }, i === text.length ? {
        input: lineRects.box,
        send, addRef: composer.locator('[data-add-reference]'), box: full,
      } : {}, { pad: 6, quiet: true });
    }
    stills[`${id}-${String(text.length).padStart(2, '0')}`].font = lineRects;
    log(`typed ${id}: ${text.length + 1} stills`);
  };
  const nextCall = async (what, limit = 20_000) => {
    if (!(await pollUntil(async () => hold.parked() > 0, limit))) throw new Error(`${what}: no AI call arrived`);
  };
  /** Boxes of the parts of a question on the page: the text lines above the table, the cells, the lines under it, the options. */
  const questionRects = (rootSel) => page.evaluate((sel) => {
    const { box, lines } = window.__film;
    const root = document.querySelector(sel);
    if (!root) return null;
    const table = root.querySelector('table');
    const cells = table ? [...table.querySelectorAll('td,th')].map((c) => box(c.getBoundingClientRect())) : [];
    const out = { block: box(root.getBoundingClientRect()), table: table ? box(table.getBoundingClientRect()) : null, cells, lines: lines(root) };
    out.text = [...root.querySelectorAll('td,th')].map((c) => c.innerText.trim());
    return out;
  }, rootSel);
  /** Clicks the desk beside the page, as a teacher does to stop editing: the question is no longer marked as the one being edited. */
  const deselect = async () => {
    const b = await boxOf(paperEl.first());
    await page.mouse.click(b.x + b.w + 24, b.y + b.h * 0.6);
    await pause(300);
    await page.keyboard.press('Escape');
    await page.mouse.move(b.x + b.w + 30, b.y + b.h * 0.9);
    await pause(700);
  };
  const flatten = (q) => (q ? { block: q.block, ...(q.table ? { table: q.table } : {}), cells: q.cells, lines: q.lines } : {});
  /** The clean sheets (the app's own Preview), then back to Edit. One still per page. */
  const sheets = async (id) => {
    await size({ width: 1440, height: 1560 });
    await page.getByRole('button', { name: 'Preview', exact: true }).first().click().catch(async () => { await page.getByText('Preview', { exact: true }).first().click(); });
    await pause(1500);
    const pages = page.locator('#print-root .paper');
    const n = await pages.count();
    for (let i = 0; i < n; i++) {
      await pages.nth(i).scrollIntoViewIfNeeded();
      await pages.nth(i).evaluate((el) => { let b = el.parentElement; while (b && !(b.scrollHeight > b.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(b).overflowY))) b = b.parentElement; if (b) b.scrollTop += el.getBoundingClientRect().top - b.getBoundingClientRect().top - 40; });
      await pause(500);
      const rects = await pages.nth(i).evaluate((el) => {
        const { box, lines } = window.__film;
        const out = { paper: box(el.getBoundingClientRect()) };
        const qs = [...el.querySelectorAll('[data-question-id]')];
        qs.forEach((q) => { const k = `q${qs.indexOf(q) + 1}`; out[k] = box(q.getBoundingClientRect()); });
        out.lines = lines(el);
        out.dotted = [...el.querySelectorAll('*')].filter((e) => { const c = getComputedStyle(e); return c.borderBottomStyle === 'dotted' && parseFloat(c.borderBottomWidth) > 0; }).map((e) => box(e.getBoundingClientRect()));
        return out;
      });
      await snap(n > 1 ? `${id}-p${i + 1}` : id, pages.nth(i), rects);
    }
    await page.getByRole('button', { name: 'Edit', exact: true }).first().click().catch(async () => { await page.getByText('Edit', { exact: true }).first().click(); });
    await pause(700);
    await size(WIN);
    return n;
  };

  try {
    // ---- open: the paper with three questions, the app, ✦ Write ---------------------------------------------------------------
    if (PHASE === 'open') {
      await dismissHint(page);
      await size({ width: 1280, height: 720 });
      const windowRects = async () => ({
        paper: paperEl.first(), write: page.locator('[data-sidebar-tab="write"]').first(), aside: page.locator('aside').last(),
        tabs: page.locator('[data-sidebar-tab]').first(), export: page.getByRole('button', { name: /Export/ }).first(),
      });
      await snap('app-start', 'window', await windowRects());
      await openWrite();
      const b = await chatBox();
      await snap('app-write', 'window', { ...(await windowRects()), box: b, addRef: composer.locator('[data-add-reference]'), send });
      await sheets('sheet-3');
      ok = true;
    }

    // ---- write: say it, point at a past paper question, the plan, Go, the draft, Accept ------------------------------------------
    if (PHASE === 'write') {
      await dismissHint(page);
      await openWrite();
      await typed('say', SAY);
      await composer.locator('[data-add-reference]').first().click();
      const picker = page.locator('[data-reference-picker]');
      await picker.waitFor({ state: 'visible' });
      await pause(700);
      await picker.getByText('Market and Price', { exact: true }).first().click();
      await pause(400);
      await picker.locator('[data-pastpaper-topic="price-ceiling"]').first().click();
      const card = picker.locator(`[data-reference-card="${REF}"]`).first();
      await card.waitFor({ state: 'attached', timeout: 20_000 });
      await pause(900);
      // the dialog's own box (the picker element is its dimmed backdrop)
      const dialogBox = await picker.getByText('Pick a question to write like').first().evaluate((el) => { let n = el; while (n.parentElement && !(parseFloat(getComputedStyle(n).borderTopLeftRadius) >= 10 && n.getBoundingClientRect().height > 400)) n = n.parentElement; return window.__film.box(n.getBoundingClientRect()); });
      log('dialog', JSON.stringify(dialogBox));
      // the list's scroll box, and the last stretch of the list as a strip of pictures. Its sheets are drawn (and grow) as they come
      // into view, so the stretch is visited once before it is measured.
      const scroller = await card.evaluateHandle((el) => { let n = el.parentElement; while (n && !(n.scrollHeight > n.clientHeight + 20 && /(auto|scroll)/.test(getComputedStyle(n).overflowY))) n = n.parentElement; return n; });
      const sb = await scroller.asElement().boundingBox();
      const view = { x: sb.x, y: sb.y, w: sb.width, h: sb.height };
      const step = Math.floor(view.h) - 40;
      const goal = () => card.evaluate((el, s) => { const e = el.getBoundingClientRect(), b = s.getBoundingClientRect(); return Math.min(Math.round(s.scrollTop + e.top - b.top - 60), s.scrollHeight - s.clientHeight); }, scroller);
      const scrollTo = async (y) => { await scroller.evaluate((s, top) => { s.scrollTop = top; }, Math.max(0, y)); await pause(650); };
      let stop = 0;
      for (let k = 0; k < 8; k++) {
        const g = await goal();
        await scrollTo(g);
        for (const back of [2, 1]) await scrollTo(g - back * step);
        await scrollTo(await goal());
        const now = await goal();
        if (Math.abs(now - g) < 2) { stop = now; break; }
        stop = now;
      }
      for (const [i, back] of [[0, 2], [1, 1], [2, 0]]) {
        await scrollTo(stop - back * step);
        await snap(`list-${i}`, view, {});
        stills[`list-${i}`].scroll = stop - back * step;
      }
      if (Math.abs((await goal()) - stop) > 2) throw new Error('the list moved while it was pictured');
      await snap('picker', dialogBox, { view, card, use: picker.getByRole('button', { name: 'Use as reference' }), topic: picker.locator('[data-pastpaper-topic="price-ceiling"]') }, { pad: 2 });
      stills.picker.scroll = stop;
      await card.click({ position: { x: 60, y: 14 } });
      await pause(500);
      await page.mouse.move(20, 880);
      await pause(250);
      await snap('picker-on', dialogBox, { view, card, use: picker.getByRole('button', { name: 'Use as reference' }) }, { pad: 2 });
      const cardLines = await card.evaluate((el) => { const host = [...el.querySelectorAll('*')].find((e) => e.shadowRoot); return host ? window.__film.lines(host.shadowRoot.querySelector('.sheet') ?? host.shadowRoot) : []; });
      await snap('card', card, { lines: cardLines }, { pad: 6 });
      await picker.getByRole('button', { name: 'Use as reference' }).click();
      await page.mouse.move(20, 880); // off the box: a resting pointer would shade the button under it
      const chip = page.locator(`[data-ref-chip="${REF}"]`);
      await chip.first().waitFor({ state: 'visible' });
      await pause(500);
      const box1 = await chatBox();
      const chipB = await boxOf(chip);
      const both = { x: Math.min(chipB.x, box1.x), y: chipB.y, w: box1.w, h: box1.y + box1.h - chipB.y };
      await snap('say-chip', both, { chip, box: box1, send, addRef: composer.locator('[data-add-reference]') }, { pad: 6 });
      await send.click();
      await nextCall('reading');
      await pause(500);
      await snap('panel-reading', panel, { box: await chatBox() });
      hold.releaseOne();
      const planCard = page.locator('aside [data-plan-card]').last();
      if (!(await pollUntil(async () => (await page.locator('aside [data-plan-card][data-plan-state="waiting"]').count()) > 0, 30_000))) throw new Error('no plan card');
      await pause(500);
      const go = page.locator('aside [data-plan-card] [data-plan-go]').last();
      const bubble = page.locator('aside [data-write-panel]').getByText(SAY, { exact: true }).last();
      await snap('panel-plan', panel, { plan: planCard, go, bubble, box: await chatBox() });
      await snap('plan', planCard, { go, lines: await planCard.evaluate((el) => window.__film.lines(el)) }, { pad: 3 });
      await go.click();
      const steps = page.locator('aside [data-chat-steps]').last();
      const draftReady = async () => (await page.locator('aside [data-write-draft="1"]').count()) > 0 && (await page.locator('aside [data-chat-stop]').count()) === 0;
      const stepRows = () => steps.evaluate((el) => [...el.querySelectorAll('[data-step]')].map((r) => window.__film.box(r.getBoundingClientRect())));
      for (let k = 1; k <= 6; k++) {
        await pollUntil(async () => hold.parked() > 0 || (await draftReady()), 30_000);
        await pause(500);
        if (await draftReady()) break;
        await snap(`steps-${k}`, panel, { steps, rows: await stepRows() });
        hold.releaseOne();
        await pause(300);
      }
      await pause(700);
      await snap('steps-done', panel, { steps, rows: await stepRows() });
      const rowText = await steps.evaluate((el) => [...el.querySelectorAll('[data-step]')].map((r) => r.innerText.replace(/\s+/g, ' ')));
      log('steps:', JSON.stringify(rowText));
      // the draft on the page, whole (a taller window)
      await size(TALL);
      const ghost = page.locator('#print-root [data-ai-ghost]').first();
      const gq = await questionRects('#print-root [data-ai-ghost]');
      const chips = await page.evaluate(() => { const h = document.querySelector('#print-root [data-ai-ghost-head]'); return h ? [...h.querySelectorAll('button,span')].filter((e) => e.children.length === 0 || e.tagName === 'BUTTON').map((e) => ({ ...window.__film.box(e.getBoundingClientRect()), t: e.innerText.trim() })) : []; });
      await snap('page-draft', paperEl.first(), { ...flatten(gq), ghost, head: page.locator('#print-root [data-ai-ghost-head]'), accept: page.locator('#print-root [data-ghost-accept]'), chips });
      await page.locator('#print-root [data-ghost-accept]').first().click();
      await pause(1200);
      const qid = await page.evaluate(() => [...document.querySelectorAll('#print-root [data-question-id]')].map((e) => e.getAttribute('data-question-id')).at(-1));
      const qq = await questionRects(`#print-root [data-question-id="${qid}"]`);
      await snap('page-accepted', paperEl.first(), flatten(qq));
      await deselect();
      await snap('page-in', paperEl.first(), flatten(await questionRects(`#print-root [data-question-id="${qid}"]`)));
      log('question', qid, 'cells', JSON.stringify(qq?.text));
      await save();
      await sheets('sheet-4');
      await save();
      ok = relay.generates.length >= 4;
    }

    // ---- change: "make Q4 harder", only the changes show, Accept --------------------------------------------------------------------
    if (PHASE === 'change') {
      await dismissHint(page);
      await openWrite();
      await typed('harder', HARDER);
      log('line:', (await composer.innerText()).replace(/\s+/g, ' ').slice(0, 200));
      await send.click();
      await nextCall('change');
      await pause(500);
      await snap('panel-changing', panel, {});
      for (let k = 0; k < 3; k++) {
        hold.releaseOne();
        if (await pollUntil(async () => hold.parked() > 0 || (await page.locator('[data-proposal="modify"] [data-chat-accept]').count()) > 0, 30_000) && !hold.parked()) break;
        log('another call:', relay.generates.at(-1)?.feature);
      }
      await pause(700);
      await size({ width: 1440, height: 1900 });
      const change = page.locator('[data-proposal="modify"]').last();
      await change.scrollIntoViewIfNeeded();
      await pause(500);
      const marks = await change.evaluate((el) => {
        const { lines, box } = window.__film;
        const pick = (sel) => [...el.querySelectorAll(sel)].map((e) => ({ t: e.innerText.trim(), lines: lines(e) }));
        return { del: pick('del'), ins: pick('ins'), lines: lines(el), list: [...el.querySelectorAll('[data-change-list] > *')].map((e) => box(e.getBoundingClientRect())) };
      });
      const acceptBtn = change.locator('[data-chat-accept]').last();
      await snap('change', change, { accept: acceptBtn, list: marks.list, lines: marks.lines, del: marks.del.flatMap((d) => d.lines), ins: marks.ins.flatMap((d) => d.lines) }, { pad: 3 });
      log('changes:', JSON.stringify(marks.del.map((d) => d.t)), '→', JSON.stringify(marks.ins.map((d) => d.t)));
      log('card:', (await change.innerText()).replace(/\s+/g, ' ').slice(0, 900));
      await acceptBtn.click();
      await pause(1200);
      await snap('panel-changed', panel, {});
      await size(TALL);
      const qid = await page.evaluate(() => [...document.querySelectorAll('#print-root [data-question-id]')].map((e) => e.getAttribute('data-question-id')).at(-1));
      await deselect();
      await snap('page-harder', paperEl.first(), flatten(await questionRects(`#print-root [data-question-id="${qid}"]`)));
      await save();
      await sheets('sheet-4b');
      await save();
      ok = true;
    }

    // ---- long: the 8-mark question, its marking scheme, Accept, the answer lines -------------------------------------------------------
    if (PHASE === 'long') {
      await dismissHint(page);
      await openWrite();
      await typed('long', LONG);
      log('line:', (await composer.innerText()).replace(/\s+/g, ' ').slice(0, 200));
      await send.click();
      const draft = page.locator('aside [data-long-draft]').last();
      const ready = async () => (await page.locator('aside [data-long-draft]').count()) > 0 && (await page.locator('aside [data-chat-stop]').count()) === 0;
      for (let k = 1; k <= 5; k++) {
        await pollUntil(async () => hold.parked() > 0 || (await ready()), 30_000);
        await pause(500);
        if (await ready()) break;
        await snap(`panel-long-${k}`, panel, {});
        hold.releaseOne();
        await pause(300);
      }
      await pause(900);
      await size({ width: 1440, height: 2300 });
      await draft.scrollIntoViewIfNeeded();
      await pause(700);
      const sheetRects = () => draft.evaluate((el) => {
        const { box, lines } = window.__film;
        const host = [...el.querySelectorAll('[data-long-sheet] *')].find((e) => e.shadowRoot);
        const root = host?.shadowRoot?.querySelector('.sheet') ?? host?.shadowRoot;
        if (!root) return { blocks: [], lines: [] };
        const blocks = [...root.children].map((c) => ({ ...box(c.getBoundingClientRect()), t: c.textContent.replace(/\s+/g, ' ').trim().slice(0, 160), ink: /#4a30c2|rgb\(74, 48, 194\)/i.test(c.outerHTML), tag: c.tagName }));
        return { blocks, lines: lines(root) };
      });
      const closed = await sheetRects();
      const head = draft.locator('header').first();
      const accept = page.locator('aside [data-long-accept]').last();
      const toggle = page.locator('aside [data-long-scheme]').last();
      await snap('long-card', draft, { head, sheet: page.locator('aside [data-long-sheet]').last(), blocks: closed.blocks, lines: closed.lines, toggle, accept }, { pad: 3 });
      await toggle.click();
      await pause(900);
      await draft.scrollIntoViewIfNeeded();
      await pause(400);
      const opened = await sheetRects();
      const note = await draft.evaluate((el) => { const p = [...el.querySelectorAll('p')].find((e) => /HKEAA/.test(e.innerText)); return p ? window.__film.box(p.getBoundingClientRect()) : null; });
      await snap('long-scheme', draft, { head, sheet: page.locator('aside [data-long-sheet]').last(), blocks: opened.blocks, lines: opened.lines, toggle, accept, ...(note ? { note } : {}) }, { pad: 3 });
      log('scheme:', JSON.stringify(opened.blocks.filter((b) => b.t).map((b) => `${b.ink ? '*' : ' '}${b.t.slice(0, 70)}`)));
      log('card:', (await draft.innerText()).replace(/\s+/g, ' ').slice(0, 700));
      await accept.click();
      await pause(1400);
      await save();
      const n = await sheets('sheet-5');
      log('pages', n);
      await size(TALL);
      await snap('page-5', 'window', {});
      await save();
      ok = true;
    }

    // ---- key: the Marking scheme view, the paper's answers on their own sheets ---------------------------------------------------------------
    if (PHASE === 'key') {
      await dismissHint(page);
      await size({ width: 1440, height: 1560 });
      await page.getByRole('button', { name: 'Marking scheme', exact: true }).or(page.getByRole('radio', { name: 'Marking scheme', exact: true })).or(page.getByRole('tab', { name: 'Marking scheme', exact: true })).first().click();
      await pause(1500);
      const all = page.locator('.paper'), seen = [];
      for (let i = 0; i < await all.count(); i++) { const b = await all.nth(i).boundingBox(); if (b && b.width > 0 && b.x >= 0) seen.push(all.nth(i)); } // the app also keeps a copy off the window, to measure with
      const n = seen.length;
      for (let i = 0; i < n; i++) {
        await seen[i].scrollIntoViewIfNeeded();
        await pause(500);
        await snap(n > 1 ? `key-p${i + 1}` : 'key', seen[i], await seen[i].evaluate((el) => ({ paper: window.__film.box(el.getBoundingClientRect()), lines: window.__film.lines(el) })));
        log('key:', (await seen[i].innerText()).replace(/\s+/g, ' ').slice(0, 900));
      }
      ok = n > 0;
    }

    // ---- check: the Edit panel's note on a question the AI made, and the teacher's Checked on both of them ------------------------------------
    if (PHASE === 'check') {
      await dismissHint(page);
      const note = page.locator('[data-testid="ai-made-note"]').first(), press = note.getByRole('button', { name: 'Checked', exact: true });
      const q = page.locator('#print-root [data-question-id]'), n = await q.count();
      if (n !== 5) throw new Error(`the paper has ${n} questions, not five`);
      for (const i of [3, 4]) {
        await q.nth(i).scrollIntoViewIfNeeded();
        const b = await boxOf(q.nth(i));
        await page.mouse.click(b.x + 200, b.y + 9);
        await pause(500);
        await page.locator('[data-sidebar-tab="edit"]').first().click();
        await note.waitFor({ state: 'visible', timeout: 5000 });
        await page.mouse.move(20, 880);
        await pause(700);
        log(`note ${i + 1}:`, (await note.innerText()).replace(/\s+/g, ' '));
        await snap(`note-${i + 1}`, note, { checked: press, lines: await note.evaluate((el) => window.__film.lines(el)) }, { pad: 1 });
        const side = await boxOf(page.locator('aside').last());
        await snap(`panel-note-${i + 1}`, { ...side, h: Math.min(side.h, 420) }, { note, checked: press, edit: page.locator('[data-sidebar-tab="edit"]').first() });
        await press.click();
        await pause(700);
        if (await note.count()) throw new Error('the note is still there after Checked');
      }
      await save();
      ok = true;
    }

    // ---- export: the dialog, the Word file, its pages ------------------------------------------------------------------------------------
    if (PHASE === 'export') {
      await dismissHint(page);
      await size({ width: 1280, height: 720 });
      await snap('app-export', 'window', { export: page.getByRole('button', { name: /Export/ }).first(), paper: paperEl.first() });
      await page.getByRole('button', { name: /Export/ }).first().click();
      await pause(700);
      const dialog = page.getByRole('dialog').first();
      const go = dialog.getByRole('button', { name: /^Export \.docx/ }).first();
      log('dialog:', (await dialog.innerText()).replace(/\s+/g, ' ').slice(0, 400));
      await snap('export', dialog, { go, docx: dialog.getByText('.docx', { exact: true }).first(), lines: await dialog.evaluate((el) => window.__film.lines(el)) }, { pad: 2 });
      // the same dialog in a shorter window, as the app lays it out there: less of it, so it can stand bigger on the frame
      await size({ width: 1280, height: Number(opt('dialog', '600')) });
      await pause(400);
      const both = dialog.getByRole('button', { name: 'Both', exact: true }).or(dialog.getByRole('radio', { name: 'Both', exact: true })).or(dialog.getByRole('tab', { name: 'Both', exact: true })).first(), files = dialog.getByRole('button', { name: /^Export / }).last();
      const parts = async () => ({ go: files, docx: dialog.getByText('.docx', { exact: true }).first(), both, lines: await dialog.evaluate((el) => { const b = el.getBoundingClientRect(); return window.__film.lines(el).filter((r) => r.y + r.h / 2 < b.bottom); }) }); // what the dialog scrolls out of sight is not a line to read
      await snap('export-short', dialog, await parts(), { pad: 2 });
      await both.click();
      await page.mouse.move(20, 590);
      await pause(500);
      log('dialog, both:', (await dialog.innerText()).replace(/\s+/g, ' ').slice(0, 500));
      await snap('export-both', dialog, await parts(), { pad: 2 });
      await dialog.getByRole('button', { name: 'Question paper', exact: true }).or(dialog.getByRole('radio', { name: 'Question paper', exact: true })).or(dialog.getByRole('tab', { name: 'Question paper', exact: true })).first().click();
      await size({ width: 1280, height: 720 });
      await pause(300);
      const download = page.waitForEvent('download', { timeout: 120_000 });
      await go.click();
      const dl = await download;
      const docx = path.join(SCRATCH, 'export.docx');
      await dl.saveAs(docx);
      log('file', dl.suggestedFilename(), fs.statSync(docx).size);
      await pause(900);
      const toast = page.locator('[data-notice]').first();
      if (await toast.count()) await snap('toast', toast, {}, { pad: 8 });
      wordPages(docx, stills);
      ok = true;
    }
  } catch (e) {
    log('FAILED:', e.message);
    await page.screenshot({ path: path.join(SCRATCH, `${PHASE}-failed.png`) }).catch(() => {});
  } finally {
    if (ai.mode === 'live' && ai.state.calls.length) {
      const text = `${JSON.stringify(ai.fixture(), null, 1)}\n`;
      if (ai.holdsSecret(text)) throw new Error('the fixture would carry a token: not written');
      fs.writeFileSync(path.join(SCRATCH, `${PHASE}.fixture.json`), text);
    }
    const summary = await ai.finish();
    await ctx.close();
    await app.close();
    if (relay.errors.length || relay.leaks.length || words.length) ok = false;
    log(`AI ${JSON.stringify(summary)}`);
    log(`calls ${relay.generates.map((g) => g.feature).join(', ') || 'none'}; other ${[...new Set(relay.other)].join(', ') || 'none'}; leaks ${relay.leaks.length}; errors ${JSON.stringify(relay.errors.slice(0, 3))}; words that must not show ${JSON.stringify(words)}; bank misses ${relay.bankMisses.length}`);
    if (Object.keys(stills).length) fs.writeFileSync(path.join(SCRATCH, `${PHASE}.stills.json`), JSON.stringify(stills));
  }
  log(ok ? `${PHASE}: ok, ${Object.keys(stills).length} stills` : `${PHASE}: FAILED`);
  process.exit(ok ? 0 : 1);
}

/** The Word file's pages: LibreOffice → PDF → PNG at 216 dpi, with every word's box, so the scenes know where the questions are. */
function wordPages(docx, stills) {
  const out = path.join(SCRATCH, 'word');
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  execFileSync('/usr/bin/soffice', [`-env:UserInstallation=file://${out}/profile`, '--headless', '--convert-to', 'pdf', '--outdir', out, docx], { stdio: 'ignore' });
  const pdf = path.join(out, 'export.pdf');
  const pages = Number(/^Pages:\s*(\d+)/m.exec(spawnSync('pdfinfo', [pdf], { encoding: 'utf8' }).stdout ?? '')?.[1] ?? 1);
  const html = spawnSync('pdftotext', ['-bbox-layout', pdf, '-'], { encoding: 'utf8', maxBuffer: 1 << 26 }).stdout ?? '';
  const perPage = html.split('<page ').slice(1);
  for (let p = 1; p <= pages; p++) {
    execFileSync('pdftoppm', ['-r', '216', '-png', '-f', String(p), '-l', String(p), '-singlefile', pdf, path.join(STILLS, `word-${p}`)]);
    // CSS px (96 dpi) like every other still: a point is 4/3 px
    const k = 4 / 3;
    const size = /width="([\d.]+)" height="([\d.]+)"/.exec(perPage[p - 1] ?? '') ?? [0, 595.3, 841.9];
    const lines = [...(perPage[p - 1] ?? '').matchAll(/<line xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([\s\S]*?)<\/line>/g)].map((m) => ({
      x: +(m[1] * k).toFixed(2), y: +(m[2] * k).toFixed(2), w: +((m[3] - m[1]) * k).toFixed(2), h: +((m[4] - m[2]) * k).toFixed(2),
      t: [...m[5].matchAll(/>([^<]+)<\/word>/g)].map((w) => w[1]).join(' ').slice(0, 60),
    }));
    stills[`word-${p}`] = { x: 0, y: 0, w: +(size[1] * k).toFixed(2), h: +(size[2] * k).toFixed(2), dpr: 216 / 96, rects: { lines } };
  }
  const xml = execFileSync('unzip', ['-p', docx, 'word/document.xml'], { encoding: 'utf8', maxBuffer: 1 << 28 });
  log(`word: ${pages} pages, ${xml.length} bytes of document.xml`);
}

if (!['open', 'write', 'change', 'long', 'key', 'check', 'export'].includes(PHASE)) {
  console.error('states: --phase=open|write|change|long|key|check|export');
  process.exit(2);
}
void APP;
await run();
