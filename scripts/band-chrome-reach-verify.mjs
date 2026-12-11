import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, webkit } from 'playwright-core';

/**
 * Browser proof that a header/footer field's ✕ can be reached and pressed (k-0828, u-e36v).
 *
 * The bug: the ✕ shows only while its field is hovered but sits outside the field, so moving
 * the pointer to it left the field and the ✕ vanished (`display: none`) before it could be
 * clicked. This walks the pointer from the field to its ✕ in small steps and checks every step
 * still hovers the field, then clicks; the same for the row ✕. Keyboard: a selected chip goes
 * on Delete / Backspace (and an open field's Backspace still types). Touch: a tap selects the
 * chip (the "Page n of N" one by its number), its ✕ shows as a 44 px target above the field
 * that covers none of its text, and a tap on it removes the field; an unselected field's ✕
 * takes no tap. Every removal is undone by one Undo.
 *
 * Mac 1440 (EN, 中), iPad 1180 (touch, EN), iPad 820 (touch, 中), iPhone 393 (touch, EN, 中).
 * No AI and no network beyond the dev server.
 *
 *   node scripts/band-chrome-reach-verify.mjs [--port=3828] [--out=/tmp/band-chrome-reach]
 *     [--only=mac,zh,ipad,ipad820,iphone,iphonezh] [--engine=chromium|webkit]
 *
 * Needs a dev server of this checkout on `--port` (`npx next dev -p 3828`).
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/tmp/band-chrome-reach');
const URL_BASE = opt('url', `http://localhost:${opt('port', '3828')}`);
const ONLY = opt('only', 'mac,zh,ipad,ipad820,iphone,iphonezh').split(',');
const ENGINE = opt('engine', 'chromium');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'Band chrome reach verify';
const DOC_ID = 'band-chrome-reach-verify';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
function paper() {
  const base = JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
  return {
    ...base,
    id: DOC_ID,
    // The user's footer: a name line on the left, "Page n of N" against the right margin, so
    // its ✕ goes to the left past the field's `+` (the screenshot's case).
    footer: {
      enabled: true,
      rule: false,
      showOnFirstPage: true,
      bands: [
        {
          id: 'fb1',
          zones: {
            left: [{ kind: 'text', id: 'f-name', text: t('Name: ____________') }],
            center: [],
            right: [{ kind: 'pageNumber', id: 'f-page', pattern: 'longForm' }],
          },
        },
        { id: 'fb2', zones: { left: [{ kind: 'text', id: 'f-class', text: t('Class: ______') }], center: [], right: [] } },
      ],
    },
  };
}

const DEVICES = {
  mac: { viewport: { width: 1440, height: 900 }, touch: false, lang: 'en' },
  zh: { viewport: { width: 1440, height: 900 }, touch: false, lang: 'zh' },
  ipad: { viewport: { width: 1180, height: 820 }, touch: true, lang: 'en' },
  ipad820: { viewport: { width: 820, height: 1180 }, touch: true, lang: 'zh' },
  iphone: { viewport: { width: 393, height: 852 }, touch: true, mobile: true, lang: 'en' },
  iphonezh: { viewport: { width: 393, height: 852 }, touch: true, mobile: true, lang: 'zh' },
};
const WORDS = {
  en: { removeField: 'Remove field', removeRow: 'Remove this row' },
  zh: { removeField: '移除欄位', removeRow: '移除此行' },
};

const browser = ENGINE === 'webkit' ? await webkit.launch() : await chromium.launch({ executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });

async function open(device) {
  const doc = paper();
  const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 2, hasTouch: device.touch, ...(ENGINE === 'chromium' && device.mobile ? { isMobile: true } : {}) });
  context.setDefaultTimeout(20_000);
  await context.addInitScript(
    ([version, index, key, body, ui]) => {
      if (!localStorage.getItem(key)) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: 'en' }));
        localStorage.setItem('econ-worksheet-index', index);
        localStorage.setItem(key, body);
      }
    },
    [APP_VERSION, JSON.stringify([{ id: doc.id, title: TITLE, updatedAt: doc.updatedAt }]), `econ-worksheet:${doc.id}`, JSON.stringify(doc), device.lang === 'zh' ? 'zh-HK' : 'en'],
  );
  const leaks = [];
  await context.route((url) => !['localhost', '127.0.0.1'].includes(url.hostname), (route) => {
    leaks.push(route.request().url());
    return route.fulfill({ status: 599, body: 'blocked' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL_BASE, { waitUntil: 'networkidle', timeout: 180_000 });
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  return { context, page, errors, leaks };
}

const FOOTER = '#print-root [data-page-index="0"] [data-band-box="footer"]';
const field = (id) => `${FOOTER} [data-field-id="${id}"]`;
const fieldCount = (page, id) => page.locator(field(id)).count();
const rowCount = (page) => page.locator(`${FOOTER} [data-band-row]`).count();

/** Screen geometry of a field, its ✕ and what the ✕ looks like now. */
const geometry = (page, id, label) =>
  page.evaluate(
    ([sel, label]) => {
      const el = document.querySelector(sel);
      if (!el) return undefined;
      const rects = [...el.getClientRects()].filter((r) => r.width > 0);
      const box = el.getBoundingClientRect();
      const button = [...el.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === label);
      const b = button?.getBoundingClientRect();
      const style = button && getComputedStyle(button);
      return {
        field: { left: box.left, right: box.right, top: box.top, bottom: box.bottom, cx: (rects[0].left + rects[0].right) / 2, cy: (rects[0].top + rects[0].bottom) / 2 },
        remove: el.dataset.remove,
        selected: el.hasAttribute('data-selected'),
        button: b && { left: b.left, right: b.right, top: b.top, bottom: b.bottom, w: b.width, h: b.height, cx: b.left + b.width / 2, cy: b.top + b.height / 2 },
        shown: Boolean(style && style.display !== 'none' && Number(style.opacity) > 0.9),
      };
    },
    [field(id), label],
  );

/** Is the element under (x, y) inside `sel`? */
const hits = (page, x, y, sel) =>
  page.evaluate(([x, y, sel]) => Boolean(document.elementFromPoint(x, y)?.closest(sel)), [x, y, sel]);

/**
 * Walk the mouse from `from` to `to` one pixel at a time, as a real pointer reports, and
 * return the first point not inside `sel` (a coarser walk jumps a 2 px gap and passes).
 */
async function walk(page, from, to, sel) {
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y)));
  await page.mouse.move(from.x, from.y);
  await page.waitForTimeout(250);
  let lost;
  for (let i = 1; i <= steps; i += 1) {
    const x = from.x + ((to.x - from.x) * i) / steps;
    const y = from.y + ((to.y - from.y) * i) / steps;
    await page.mouse.move(x, y);
    if (lost === undefined && !(await hits(page, x, y, sel))) lost = { step: i, x: Math.round(x), y: Math.round(y) };
  }
  await page.waitForTimeout(250);
  return lost;
}

const undo = (page) => page.keyboard.press('ControlOrMeta+z');

async function shotAround(page, path, box, pad = 90) {
  const viewport = page.viewportSize();
  const x = Math.max(0, box.left - pad);
  const y = Math.max(0, box.top - pad);
  await page.screenshot({ path, clip: { x, y, width: Math.min(viewport.width - x, box.right - box.left + pad * 2), height: Math.min(viewport.height - y, box.bottom - box.top + pad * 2) } });
}

async function run(name) {
  const device = DEVICES[name];
  const w = WORDS[device.lang];
  const L = `[${name}]`;
  const { context, page, errors, leaks } = await open(device);

  const title = page.getByRole('button', { name: new RegExp(TITLE) }).first();
  if (device.touch) await title.tap();
  else await title.click();
  await page.waitForSelector('#print-root [data-page-index="0"]', { timeout: 60_000 });
  await page.waitForTimeout(1500);

  // Into the footer: Word's double-click (the wake button takes it on every device).
  const wake = page.locator(`${FOOTER} .paper-region-wake`).first();
  await wake.scrollIntoViewIfNeeded();
  await wake.dblclick();
  await page.waitForSelector(`${field('f-page')}`, { timeout: 20_000 });
  await page.locator(field('f-page')).scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  // Keep the footer clear of the viewport's bottom edge so a ✕ above it is on screen.
  await page.evaluate((sel) => document.querySelector(sel)?.scrollIntoView({ block: 'center' }), FOOTER);
  await page.waitForTimeout(400);
  check(`${L} footer open for editing, two fields and two rows`, (await fieldCount(page, 'f-page')) === 1 && (await fieldCount(page, 'f-name')) === 1 && (await rowCount(page)) === 2);

  if (!device.touch) {
    // 1. Pointer from "Page n of N" to its ✕: every step keeps the field hovered, and the click lands.
    await page.mouse.move(5, 5);
    const g0 = await geometry(page, 'f-page', w.removeField);
    check(`${L} 1 the field's ✕ is hidden until the field is hovered`, g0 && !g0.shown, JSON.stringify(g0));
    await page.mouse.move(g0.field.cx, g0.field.cy);
    await page.waitForTimeout(300);
    const g1 = await geometry(page, 'f-page', w.removeField);
    check(`${L} 1 hovering the field shows its ✕ (${g1?.remove})`, g1?.shown && g1.button, JSON.stringify(g1));
    check(`${L} 1 the ✕ sits outside the field's text (the reported layout)`, g1?.button && (g1.button.right <= g1.field.left + 1 || g1.button.left >= g1.field.right - 1), JSON.stringify(g1));
    const lost = await walk(page, { x: g1.field.cx, y: g1.field.cy }, { x: g1.button.cx, y: g1.button.cy }, field('f-page'));
    check(`${L} 1 every step from the field to the ✕ keeps the field hovered`, lost === undefined, JSON.stringify(lost));
    const g2 = await geometry(page, 'f-page', w.removeField);
    check(`${L} 1 on arrival the ✕ is still shown`, g2?.shown, JSON.stringify(g2));
    check(`${L} 1 the ✕ is what is under the pointer`, await hits(page, g1.button.cx, g1.button.cy, `${field('f-page')} button[aria-label="${w.removeField}"]`));
    await shotAround(page, join(OUT, `${name}-1-pointer-on-x.png`), g1.field);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(600);
    check(`${L} 1 clicking it removes the field`, (await fieldCount(page, 'f-page')) === 0);
    await undo(page);
    await page.waitForTimeout(600);
    check(`${L} 1 one Undo brings it back`, (await fieldCount(page, 'f-page')) === 1);

    // 1b. The same for "Name: …", whose ✕ sits just past its end.
    await page.mouse.move(5, 5);
    await page.waitForTimeout(250);
    const n0 = await geometry(page, 'f-name', w.removeField);
    await page.mouse.move(n0.field.cx, n0.field.cy);
    await page.waitForTimeout(300);
    const n1 = await geometry(page, 'f-name', w.removeField);
    const lostName = n1?.button ? await walk(page, { x: n1.field.right - 4, y: n1.field.cy }, { x: n1.button.cx, y: n1.button.cy }, field('f-name')) : { missing: true };
    check(`${L} 1b every step from "Name" to its ✕ (${n1?.remove}) keeps the field hovered`, lostName === undefined, JSON.stringify(lostName));
    check(`${L} 1b on arrival its ✕ is shown and under the pointer`, (await geometry(page, 'f-name', w.removeField))?.shown && n1?.button && (await hits(page, n1.button.cx, n1.button.cy, `${field('f-name')} button[aria-label="${w.removeField}"]`)));
    await shotAround(page, join(OUT, `${name}-1b-pointer-on-name-x.png`), n1.field);

    // 2. The same walk to the row ✕ in the margin.
    const rowSel = `${FOOTER} [data-band-row]`;
    const row = await page.evaluate((sel) => {
      const el = document.querySelectorAll(sel)[1];
      const r = el.getBoundingClientRect();
      const b = el.querySelector('[data-row-remove] button, :scope > span > button')?.getBoundingClientRect();
      return { left: r.left, top: r.top, bottom: r.bottom, right: r.right, b: b && { cx: b.left + b.width / 2, cy: b.top + b.height / 2 } };
    }, rowSel);
    const rowStart = { x: row.left + 6, y: (row.top + row.bottom) / 2 };
    const lostRow = row.b ? await walk(page, rowStart, { x: row.b.cx, y: row.b.cy }, rowSel) : { missing: true };
    check(`${L} 2 every step from the row to its ✕ keeps the row hovered`, lostRow === undefined, JSON.stringify(lostRow));
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(600);
    check(`${L} 2 clicking the row ✕ removes that row`, (await rowCount(page)) === 1 && (await fieldCount(page, 'f-class')) === 0);
    await undo(page);
    await page.waitForTimeout(600);
    check(`${L} 2 one Undo brings it back`, (await rowCount(page)) === 2);

    // 3. Keyboard: a selected chip goes on Delete (Backspace in 中); an open one types.
    const key = device.lang === 'zh' ? 'Backspace' : 'Delete';
    await page.locator(field('f-name')).getByText('Name').click();
    await page.mouse.move(5, 5);
    await page.waitForTimeout(300);
    const g3 = await geometry(page, 'f-name', w.removeField);
    check(`${L} 3 a click selects the chip and its ✕ stays shown off hover`, g3?.selected && g3.shown, JSON.stringify(g3));
    await shotAround(page, join(OUT, `${name}-3-selected.png`), g3.field);
    await page.keyboard.press(key);
    await page.waitForTimeout(600);
    check(`${L} 3 ${key} removes the selected chip`, (await fieldCount(page, 'f-name')) === 0);
    await undo(page);
    await page.waitForTimeout(600);
    check(`${L} 3 one Undo brings it back`, (await fieldCount(page, 'f-name')) === 1);
    await page.locator(field('f-name')).getByText('Name').click();
    await page.waitForTimeout(200);
    await page.locator(field('f-name')).getByText('Name').click();
    await page.waitForTimeout(300);
    await page.keyboard.press('End');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    const text = await page.locator(field('f-name')).innerText().catch(() => '');
    check(`${L} 3 Backspace in an open field types (deletes a letter), the field stays`, (await fieldCount(page, 'f-name')) === 1 && text.includes('Name: ___________') && !text.includes('Name: ____________'), JSON.stringify(text));

    // 4. Selecting "Page n of N" by its number shows its ✕; Delete removes it.
    await page.locator(`${field('f-page')} [data-band-value]`).first().click();
    await page.mouse.move(5, 5);
    await page.waitForTimeout(300);
    const g4 = await geometry(page, 'f-page', w.removeField);
    check(`${L} 4 clicking the page number selects the chip, its ✕ shown`, g4?.selected && g4.shown, JSON.stringify(g4));
    await page.keyboard.press(key);
    await page.waitForTimeout(600);
    check(`${L} 4 ${key} removes it`, (await fieldCount(page, 'f-page')) === 0);
    await undo(page);
    await page.waitForTimeout(600);
  } else {
    // 1. Touch: the unselected field's ✕ takes no tap; a tap on the number selects the chip.
    const g0 = await geometry(page, 'f-page', w.removeField);
    check(`${L} 1 no ✕ shown before a tap`, g0 && !g0.shown, JSON.stringify(g0));
    await page.locator(`${field('f-page')} [data-band-value]`).first().tap();
    await page.waitForTimeout(400);
    const g1 = await geometry(page, 'f-page', w.removeField);
    check(`${L} 1 a tap on "Page n of N" selects the chip and shows its ✕`, g1?.selected && g1.shown, JSON.stringify(g1));
    check(`${L} 1 the ✕ is a 44 px target on screen (${g1?.button?.w.toFixed(0)} × ${g1?.button?.h.toFixed(0)})`, g1?.button && g1.button.w >= 43.5 && g1.button.h >= 43.5, JSON.stringify(g1?.button));
    check(`${L} 1 it covers none of the field (sits above it)`, g1?.button && g1.button.bottom <= g1.field.top + 0.5, JSON.stringify(g1));
    check(`${L} 1 it is on screen`, g1?.button && g1.button.top >= 0 && g1.button.left >= 0 && g1.button.right <= device.viewport.width, JSON.stringify(g1?.button));
    const other = await geometry(page, 'f-name', w.removeField);
    check(`${L} 1 the other field's ✕ stays hidden`, other && !other.shown, JSON.stringify(other));
    await shotAround(page, join(OUT, `${name}-1-touch-selected.png`), { left: Math.min(g1.field.left, g1.button.left), right: Math.max(g1.field.right, g1.button.right), top: g1.button.top, bottom: g1.field.bottom }, 60);
    await page.touchscreen.tap(g1.button.cx, g1.button.cy);
    await page.waitForTimeout(600);
    check(`${L} 1 a tap on the ✕ removes the field`, (await fieldCount(page, 'f-page')) === 0);
    await undo(page);
    await page.waitForTimeout(600);
    check(`${L} 1 one Undo brings it back`, (await fieldCount(page, 'f-page')) === 1);

    // 2. The ✕ of a selected chip stays while it is open for typing, and a tap on it still lands.
    await page.locator(field('f-name')).getByText('Name').tap();
    await page.waitForTimeout(300);
    await page.locator(field('f-name')).getByText('Name').tap();
    await page.waitForTimeout(400);
    const g2 = await geometry(page, 'f-name', w.removeField);
    const open = await page.evaluate((sel) => Boolean(document.querySelector(sel)?.querySelector('[contenteditable="true"]')), field('f-name'));
    check(`${L} 2 a second tap opens the field and its ✕ stays`, open && g2?.shown, JSON.stringify({ open, g2 }));
    await page.touchscreen.tap(g2.button.cx, g2.button.cy);
    await page.waitForTimeout(600);
    check(`${L} 2 a tap on the ✕ of the open field removes it`, (await fieldCount(page, 'f-name')) === 0);
    await undo(page);
    await page.waitForTimeout(600);
    check(`${L} 2 one Undo brings it back`, (await fieldCount(page, 'f-name')) === 1);

    // 3. The row ✕ shows without hover and takes a tap.
    const rowX = await page.evaluate((sel) => {
      const b = document.querySelectorAll(sel)[1]?.querySelector('[data-row-remove] button')?.getBoundingClientRect();
      const s = b && getComputedStyle(b.parentElement ? document.querySelectorAll(sel)[1].querySelector('[data-row-remove]') : document.body);
      return b && { cx: b.left + b.width / 2, cy: b.top + b.height / 2, w: b.width, shown: Number(s.opacity) > 0.9 };
    }, `${FOOTER} [data-band-row]`);
    check(`${L} 3 the row ✕ is shown on a touch screen, 44 px wide`, rowX?.shown && rowX.w >= 43.5, JSON.stringify(rowX));
    if (rowX) {
      await page.touchscreen.tap(rowX.cx, rowX.cy);
      await page.waitForTimeout(600);
      check(`${L} 3 a tap on it removes that row`, (await rowCount(page)) === 1 && (await fieldCount(page, 'f-class')) === 0);
      await undo(page);
      await page.waitForTimeout(600);
      check(`${L} 3 one Undo brings it back`, (await rowCount(page)) === 2);
    }
  }

  // Editing chrome only: none of it reaches print.
  await page.emulateMedia({ media: 'print' });
  const printed = await page.evaluate((sel) => [...document.querySelectorAll(`${sel} [data-field-remove], ${sel} [data-row-remove]`)].filter((el) => getComputedStyle(el).display !== 'none').length, FOOTER);
  check(`${L} no ✕ when printing`, printed === 0, String(printed));
  await page.emulateMedia({ media: 'screen' });

  check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
  check(`${L} no network beyond the dev server`, leaks.length === 0, leaks.join(' '));
  await context.close();
}

for (const name of ONLY) {
  try {
    await run(name);
  } catch (error) {
    check(`[${name}] ran to the end`, false, String(error).split('\n')[0]);
  }
}
await browser.close();
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures ? 1 : 0);
