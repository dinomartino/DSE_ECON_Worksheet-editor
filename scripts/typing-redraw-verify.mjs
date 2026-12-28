import { mkdirSync, readFileSync } from 'node:fs';
import { chromium, webkit } from 'playwright-core';

/**
 * Typing redraws only the question typed in, and the page breaks stay exact (k-1131).
 *
 * Every question's frame (grip, chevrons, gap pill, insert button), every header, footer and
 * rail card used to be drawn again on each key, and the page-break probe read every line of
 * every question. Now an item is skipped unless something it draws changed (`Preview.tsx:FlowItem`),
 * and the probe reads only the blocks that changed (`preview/blockMeasure.ts`). Two ways that
 * can go wrong, so two checks on a paper of several pages, in both engines:
 *
 * - typing in a stem draws that question and no other: React gives an element it draws again
 *   new props, so the props object on an untouched question's frame is the same one after a key;
 * - after typing, undo, a gap, a picture's size and settings, the sheets hold what a page opened
 *   afresh on the same document holds. A page just opened remembers nothing.
 *
 * It also clicks and drags a question that was not drawn again, which must act on the page as
 * it is now.
 *
 *   node scripts/typing-redraw-verify.mjs [--url=http://localhost:3000] [--engine=chromium|webkit]
 *     [--part=typing|page] [--out=/tmp/typing-redraw-verify]
 *
 * No AI and no network beyond the server at `--url`.
 */

const opt = (name, fallback) =>
  process.argv.slice(2).find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/tmp/typing-redraw-verify');
const URL_BASE = opt('url', 'http://localhost:3000');
const ENGINE = opt('engine', 'chromium');
/** `typing` (typing, undo, a table) and `page` (settings, preview, a click, a drag) can run side by side. */
const PART = opt('part', 'all');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'Typing redraw verify';
const fixture = (name) => JSON.parse(readFileSync(new URL(`../test-fixtures/manual/${name}.json`, import.meta.url), 'utf8'));

/** The gap paper three times over, then the long tables, whose rows are measured one by one. */
function paper() {
  const base = fixture('question-gap-mix');
  const tables = fixture('table-justify-mix');
  const copy = (questions, n) =>
    questions.map((q) => JSON.parse(JSON.stringify(q).replace(/"id":"([^"]+)"/g, `"id":"$1-${n}"`)));
  const more = [...copy(base.questions, 2), ...copy(base.questions, 3), ...copy(tables.questions, 't')];
  return {
    ...base,
    id: 'typing-redraw-verify',
    name: TITLE,
    // No footer of its own: the default one was made anew, with new ids, on every key.
    footer: undefined,
    questions: [...base.questions, ...more],
    flow: [...base.flow, ...more.map((q) => ({ type: 'question', id: q.id }))],
  };
}

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

const doc = JSON.parse(JSON.stringify(paper()));
const KEY = `econ-worksheet:${doc.id}`;
const browser = ENGINE === 'webkit' ? await webkit.launch() : await chromium.launch({ channel: 'chrome' });
const errors = [];

/** A window of its own on `body`. */
async function open(body) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  context.setDefaultTimeout(20_000);
  await context.route((url) => !['localhost', '127.0.0.1'].includes(url.hostname), (route) => route.abort());
  await context.addInitScript(
    ([version, index, key, text]) => {
      if (localStorage.getItem(key)) return;
      localStorage.setItem('econ-worksheet-last-seen-version', version);
      localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: 'en', paper: 'en' }));
      localStorage.setItem('econ-worksheet-index', index);
      localStorage.setItem(key, text);
    },
    [APP_VERSION, JSON.stringify([{ id: doc.id, title: TITLE, updatedAt: doc.updatedAt }]), KEY, body],
  );
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL_BASE);
  await page.getByRole('button', { name: new RegExp(TITLE) }).first().click();
  await page.waitForSelector('#print-root .paper');
  // The page count holds once the probe has measured.
  await page.waitForFunction(() => document.querySelectorAll('#print-root > [data-page-index]').length > 1);
  await page.waitForTimeout(700);
  return { page, context };
}

/** Which nodes of which item each sheet draws, and how tall: the page breaks, as drawn. */
const sheets = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('#print-root > [data-page-index]')].map((sheet) =>
      [...sheet.querySelectorAll('[data-flow-id]')]
        .map((item) => {
          const body = item.querySelector('[data-question-id],[data-layout-id]');
          const rows = body.querySelectorAll('tr').length;
          // Not the ✦ chip and labels of the question being worked on: chrome, not nodes.
          const nodes = body.querySelectorAll(':scope > :not([data-item-chrome])').length;
          return `${item.dataset.flowId}:${nodes}:${rows}:${Math.round(item.offsetHeight)}`;
        })
        .join(' '),
    ),
  );

const { page } = await open(JSON.stringify(doc));

/** The page now, against the same document opened in a window that has measured nothing yet. */
async function asOpenedAfresh(name) {
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1800); // autosave waits 1.2 s
  const saved = await page.evaluate((key) => localStorage.getItem(key), KEY);
  const fresh = await open(saved);
  const [have, want] = [await sheets(page), await sheets(fresh.page)];
  const at = want.findIndex((sheet, i) => sheet !== have[i]);
  check(`${name}: ${have.length} sheets, as a page opened afresh`, have.length === want.length && at < 0, `sheet ${at + 1}: ${have[at]} ≠ ${want[at]}`);
  await fresh.context.close();
  return have;
}

const enter = async (id, nth = 0) => {
  const field = page.locator(`#print-root [data-question-id="${id}"] [role=textbox]`).nth(nth);
  await field.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(300);
  const box = await field.boundingBox();
  for (let i = 0; i < 2 && !(await page.evaluate(() => document.activeElement?.isContentEditable)); i += 1) {
    await page.mouse.click(box.x + Math.min(40, box.width / 2), box.y + Math.min(8, box.height / 2));
    await page.waitForTimeout(500);
  }
  await page.keyboard.press('End');
};

/** Mark every frame, header and footer drawn now; then ask which have been drawn again. */
const mark = () =>
  page.evaluate(() => {
    const props = (e) => e[Object.keys(e).find((key) => key.startsWith('__reactProps'))];
    // The page and the probe; the rail's cards are plain copies, and the edited page's is made again.
    const all = ['#print-root', '[data-measure-probe]'].flatMap((root) => [
      ...document.querySelectorAll(`${root} [data-flow-id], ${root} [data-band-rows]`),
    ]);
    window.__drawn = all.map((element) => ({ element, was: props(element) }));
    window.__again = () =>
      window.__drawn
        .filter(({ element, was }) => !element.isConnected || props(element) !== was)
        .map(({ element }) => element.dataset.flowId ?? 'a header or footer');
    return all.length;
  });
const again = () => page.evaluate(() => window.__again());

try {
  const mid = doc.questions[20].id;
  if (PART !== 'page') {
    await enter(mid);
    await page.keyboard.type('a', { delay: 60 });
    await page.waitForTimeout(800);
    const marked = await mark();
    await page.keyboard.type('bcd', { delay: 90 });
    await page.waitForTimeout(800);
    const drawn = await again();
    // Twice: on the sheet, and in the probe that finds the page breaks.
    check(`typing in question 21: of ${marked} frames, headers and footers, only its own two were drawn`, drawn.length === 2 && drawn.every((id) => id === mid), `${drawn.length}: ${[...new Set(drawn)].slice(0, 6).join(', ')}`);
    await asOpenedAfresh('typed in a stem');

    // Heights that move, then come back, with everything below on another sheet meanwhile.
    await enter(mid);
    await page.keyboard.insertText(' The price of rice rises when supply falls and buyers find few close substitutes.'.repeat(25));
    const long = await asOpenedAfresh('typed onto another page');
    await page.keyboard.press('ControlOrMeta+z');
    const undone = await asOpenedAfresh('undone');
    check('the long text moved the page breaks', long.join('\n') !== undone.join('\n'));
    const table = doc.questions[doc.questions.length - 1].id;
    await enter(table);
    await page.keyboard.insertText(' Study the table and answer the question below it.'.repeat(6));
    await asOpenedAfresh('typed above a table');

  }

  if (PART !== 'typing') {
    // What moves lines without a change to the blocks' own markup.
    await page.getByRole('button', { name: /^Setup/ }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    await dialog.locator('select').first().selectOption({ label: 'Calibri / 新細明體' });
    await dialog.getByRole('radio', { name: '10 pt' }).click();
    await page.keyboard.press('Escape');
    await asOpenedAfresh('another font and size');
    await page.getByRole('radio', { name: 'Preview', exact: true }).first().click();
    await page.waitForTimeout(500);
    await page.getByRole('radio', { name: 'Edit', exact: true }).first().click();
    await asOpenedAfresh('print preview and back');

    // A question that was not drawn again still acts on the page as it is now.
    const [first, second] = [doc.questions[0].id, doc.questions[1].id];
    const at = (id) => page.locator(`#print-root [data-question-id="${id}"]`).first();
    await enter(mid);
    await page.keyboard.type('e');
    await at(first).evaluate((e) => e.scrollIntoView({ block: 'center' }));
    // On the box itself, which is what no finer target in it claimed.
    await at(first).dispatchEvent('click');
    await page.waitForTimeout(400);
    check('clicking another question selects it', (await at(first).getAttribute('aria-current')) === 'true');
    check('and only it', (await page.locator('#print-root [data-question-id][aria-current="true"]').count()) === 1);
    const order = () => page.evaluate(() => [...document.querySelectorAll('#print-root [data-flow-id]')].map((e) => e.dataset.flowId));
    await page.evaluate(([from, to]) => {
      const item = (id) => document.querySelector(`#print-root [data-flow-id="${id}"]`);
      const dataTransfer = new DataTransfer();
      const fire = (element, type) => {
        const r = element.getBoundingClientRect();
        element.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, clientX: r.left + 5, clientY: r.top + 2 }));
      };
      const wait = () => new Promise((done) => setTimeout(done, 200));
      return (async () => {
        const grip = item(from).querySelector('[draggable=true]');
        fire(grip, 'dragstart');
        await wait();
        fire(item(to), 'dragover');
        await wait();
        fire(item(to), 'drop');
        fire(grip, 'dragend');
        await wait();
      })();
    }, [second, first]);
    const now = (await order()).filter((id) => id === first || id === second);
    check('dragging a question above another moves it', now.join() === [second, first].join(), now.join());
    await asOpenedAfresh('dragged');
  }

  check('no page errors', errors.length === 0, errors.join(' | '));
} finally {
  await page.screenshot({ path: `${OUT}/${ENGINE}-${PART}-last.png` }).catch(() => {});
  await browser.close();
}
console.log(`\n${failures === 0 ? 'all passed' : `${failures} failed`} · ${ENGINE} ${PART} · shots in ${OUT}`);
process.exit(failures === 0 ? 0 : 1);
