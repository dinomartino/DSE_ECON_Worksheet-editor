import { mkdirSync, readFileSync } from 'node:fs';
import { chromium, webkit } from 'playwright-core';

/**
 * The page rail and the header and footer rows are never stale (k-1018).
 *
 * Both used to be redone in full: every card re-cloned after each pause in typing, every
 * header and footer row laid out on every key. Now only the changed sheets' cards re-clone
 * (`railWatch.ts`) and only changed rows are laid out (`bandRow.tsx:bandRowState`). This
 * takes a paper of several pages with "Page n of N" in its footer through typing, undo/redo, page
 * count changes, header edits, settings, print preview and zoom, and after each step checks:
 *
 * - every card holds what its sheet prints now (text, element count, gaps, tab widths, and
 *   answer lines), and there is one card per sheet;
 * - laying every header and footer row out again moves nothing;
 *
 * and that typing re-clones the edited sheet's card and no other.
 *
 *   node scripts/page-chrome-verify.mjs [--url=http://localhost:3000] [--engine=chromium|webkit]
 *     [--part=edit|settings] [--out=/tmp/page-chrome-verify]
 *
 * No AI and no network beyond the server at `--url`.
 */

const opt = (name, fallback) =>
  process.argv.slice(2).find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/tmp/page-chrome-verify');
const URL_BASE = opt('url', 'http://localhost:3000');
const ENGINE = opt('engine', 'chromium');
/** `edit` (typing, undo, the header) and `settings` can run side by side. */
const PART = opt('part', 'all');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'Page chrome verify';
/** Longer than the rail's own 200 ms wait, so what one check touched is not still pending in the next. */
const RAIL = 500;
/** How long a card may take to catch up with its page. A card that is never told stays stale. */
const CATCH_UP = 10_000;

const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
function paper() {
  const base = JSON.parse(readFileSync(new URL('../test-fixtures/manual/question-gap-mix.json', import.meta.url), 'utf8'));
  // Three times over, so there are pages the typing must leave alone.
  const again = (n) => base.questions.map((q) => ({ ...structuredClone(q), id: `${q.id}-${n}`, blocks: q.blocks.map((b) => ({ ...b, id: `${b.id}-${n}` })) }));
  const more = [...again(2), ...again(3)];
  const row = (id, left, center, right) => ({ id, zones: { left, center, right } });
  return {
    ...base,
    id: 'page-chrome-verify',
    name: TITLE,
    questions: [...base.questions, ...more],
    flow: [...base.flow, ...more.map((q) => ({ type: 'question', id: q.id }))],
    pageSetup: { ...base.pageSetup, questionPerPage: undefined },
    header: {
      enabled: true,
      rule: true,
      showOnFirstPage: true,
      bands: [row('hb1', [{ kind: 'text', id: 'h-left', text: t('Economics', '經濟') }], [{ kind: 'text', id: 'h-mid', text: t('Assessment 1', '評估一') }], [{ kind: 'text', id: 'h-right', text: t('Form 5', '中五') }])],
    },
    footer: {
      enabled: true,
      rule: false,
      showOnFirstPage: true,
      bands: [row('fb1', [{ kind: 'text', id: 'f-name', text: t('Name: ____________', '姓名：____________') }], [], [{ kind: 'pageNumber', id: 'f-page', pattern: 'longForm' }])],
    },
  };
}

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

const doc = paper();
const browser =
  ENGINE === 'webkit' ? await webkit.launch() : await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
context.setDefaultTimeout(20_000);
await context.route((url) => !['localhost', '127.0.0.1'].includes(url.hostname), (route) => route.abort());
await context.addInitScript(
  ([version, index, key, body]) => {
    if (localStorage.getItem(key)) return;
    localStorage.setItem('econ-worksheet-last-seen-version', version);
    localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: 'en', paper: 'en' }));
    localStorage.setItem('econ-worksheet-index', index);
    localStorage.setItem(key, body);
  },
  [APP_VERSION, JSON.stringify([{ id: doc.id, title: TITLE, updatedAt: doc.updatedAt }]), `econ-worksheet:${doc.id}`, JSON.stringify(doc)],
);
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

/** What each card shows against what its sheet prints. Only reads. */
const rail = () =>
  page.evaluate(() => {
    const CHROME = '[data-print-hide]:not([data-bank-ghost]), [contenteditable], textarea';
    const facts = (root) => {
      const copy = root.cloneNode(true);
      copy.querySelectorAll(CHROME).forEach((node) => node.remove());
      const all = [...copy.querySelectorAll('*')];
      return {
        text: copy.textContent,
        nodes: all.length,
        gaps: all.map((e) => e.style?.marginTop).filter(Boolean).join(),
        fonts: [copy, ...all].map((e) => [e.style?.fontFamily, e.style?.fontSize].filter(Boolean).join(' ')).filter(Boolean).join(),
        tabs: all.filter((e) => e.hasAttribute('data-band-tab')).map((e) => e.style.width).join(),
        images: all.filter((e) => e.tagName === 'svg' || e.tagName === 'IMG').map((e) => e.outerHTML.replace(/ style="[^"]*"/g, '').length).join(),
      };
    };
    const sheets = [...document.querySelectorAll('#print-root > [data-page-index]')];
    // The rail's cards: a cloned `.paper` inside a button, in page order.
    const cards = [...document.querySelectorAll('ol li > button .paper')];
    const stale = [];
    sheets.forEach((sheet, i) => {
      const want = facts(sheet.querySelector('.paper'));
      const have = cards[i] ? facts(cards[i]) : undefined;
      for (const key of Object.keys(want)) {
        if (have?.[key] !== want[key]) stale.push(`card ${i + 1} ${key}: ${String(have?.[key]).slice(0, 90)} ≠ ${String(want[key]).slice(0, 90)}`);
      }
    });
    const footers = sheets.map((s) => s.querySelector('[data-band-box="footer"]')?.textContent ?? '');
    return { sheets: sheets.length, cards: cards.length, stale, footers };
  });

/** Whether laying every header and footer row out again moves anything. Writes to the rows. */
const bands = () =>
  page.evaluate(() => {
    const rows = [...document.querySelectorAll('#print-root [data-band-row]')];
    const read = (row) =>
      [...row.querySelectorAll(':scope > [data-band-tab], :scope > [data-band-tab-break]')].map((e) => e.style.width || e.style.display).join() +
      [...row.querySelectorAll('[data-field-id]')].map((e) => [e.dataset.roomBefore, e.dataset.roomAfter, e.dataset.remove].join('/')).join();
    const moved = rows.flatMap((row, i) => {
      const before = read(row);
      row.dispatchEvent(new Event('input')); // lays the row out whatever it remembers
      return read(row) === before ? [] : [`row ${i + 1}: ${before} → ${read(row)}`];
    });
    return { rows: rows.length, moved };
  });

const undo = 'ControlOrMeta+z';
const redo = 'ControlOrMeta+Shift+z';

let sheets = 0;
const step = async (name, act, expectSheets) => {
  await act();
  await page.waitForTimeout(RAIL);
  const since = Date.now();
  let s = await rail();
  const counted = () =>
    !expectSheets || (expectSheets === 'more pages' ? s.sheets > sheets : expectSheets === 'fewer pages' ? s.sheets < sheets : s.sheets === sheets);
  while ((s.stale.length > 0 || s.cards !== s.sheets || !counted()) && Date.now() - since < CATCH_UP) {
    await page.waitForTimeout(200);
    s = await rail();
  }
  const b = await bands();
  await page.waitForTimeout(RAIL);
  check(`${name}: ${s.sheets} pages, every card is its page`, s.cards === s.sheets && s.stale.length === 0, `${s.cards} cards · ${s.stale.slice(0, 3).join(' · ')}`);
  check(`${name}: all ${b.rows} header and footer rows are laid out`, b.rows > 0 && b.moved.length === 0, b.moved.slice(0, 3).join(' · '));
  if (expectSheets) check(`${name}: ${expectSheets}`, counted(), `${sheets} → ${s.sheets}`);
  sheets = s.sheets;
  return s;
};

try {
  await page.goto(URL_BASE, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: new RegExp(TITLE) }).first().click();
  await page.waitForSelector('#print-root .paper');
  await page.waitForTimeout(2500);
  await step('opened', async () => {});

  if (PART !== 'settings') {
    const stem = page.locator('#print-root [data-page-index="1"] [data-question-id]').first().locator('p, div').filter({ hasText: /\w{4,}/ }).first();
    const typeInStem = async (text) => {
      await stem.scrollIntoViewIfNeeded();
      const box = await stem.boundingBox();
      for (let i = 0; i < 2 && !(await page.evaluate(() => document.activeElement?.isContentEditable)); i += 1) {
        await page.mouse.click(box.x + box.width / 2, box.y + 8);
        await page.waitForTimeout(500);
      }
      await page.keyboard.type(text, { delay: 60 });
    };

    // Undo closes the editor, so the stem is clicked again first; one commit, one undo.
    const typeLong = async (text) => {
      await typeInStem('');
      await page.keyboard.insertText(text);
    };

    // The point of the fix: a pause in typing re-clones one card.
    await step('clicked into a stem', () => typeInStem(' a'));
    await page.evaluate(() => {
      window.__cloned = new Set();
      window.__clonedAt = performance.now();
      const cards = [...document.querySelectorAll('ol li > button')];
      window.__cards = new MutationObserver((records) => {
        for (const r of records) if ([...r.addedNodes].some((n) => n.classList?.contains('paper'))) window.__cloned.add(cards.indexOf(r.target.closest('button')) + 1);
        window.__clonedAt = performance.now();
      });
      window.__cards.observe(document.querySelector('ol'), { subtree: true, childList: true });
    });
    // The row check before this touched every page: wait until the rail is done with that.
    await page.waitForFunction(() => performance.now() - window.__clonedAt > 1000);
    await page.evaluate(() => window.__cloned.clear());
    let cloned = [];
    await step('typed in a stem', async () => {
      await page.keyboard.type(' few more words', { delay: 60 });
      await page.waitForFunction(() => window.__cloned.size > 0);
      await page.waitForTimeout(RAIL);
      cloned = await page.evaluate(() => {
        window.__cards.disconnect();
        return [...window.__cloned];
      });
    }, 'the same pages');
    check('typed in a stem: the words are on the page', await page.evaluate(() => document.querySelector('#print-root [data-page-index="1"]').textContent.includes('few more words')));
    check('typed in a stem: only its own page was copied to the rail', cloned.join() === '2', `cards ${cloned.join(', ')}`);

    await step('undo', () => page.keyboard.press(undo));
    await step('redo', () => page.keyboard.press(redo));
    await step('typed onto another page', () => typeLong(' The price of rice rises when supply falls and buyers find few close substitutes.'.repeat(60)), 'more pages');
    await step('undo back to fewer pages', () => page.keyboard.press(undo), 'fewer pages');
    await step('redo to more pages', () => page.keyboard.press(redo), 'more pages');
    await step('undo again', () => page.keyboard.press(undo), 'fewer pages');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    // The header, edited on the page: its own room, then a longer left field.
    await step('header editing opened', async () => {
      await page.locator('#print-root [data-page-index="0"] [data-band-box="header"]').dblclick();
    });
    await step('typed in the header', async () => {
      const box = await page.locator('#print-root [data-page-index="0"] [data-field-id="h-left"]').boundingBox();
      for (let i = 0; i < 2 && !(await page.evaluate(() => document.activeElement?.isContentEditable)); i += 1) {
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await page.waitForTimeout(400);
      }
      await page.keyboard.press('End');
      await page.keyboard.type(' and Business Studies, Term 2', { delay: 30 });
    });
    const headers = await page.evaluate(() => [...document.querySelectorAll('#print-root [data-band-box="header"]')].map((h) => h.textContent));
    check('typed in the header: every page has the new words', headers.every((h) => h.includes('Term 2')), headers.find((h) => !h.includes('Term 2')));
    await step('header undo', async () => {
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await page.keyboard.press(undo);
    });
    await step('header redo', () => page.keyboard.press(redo));
    await step('back to the body', () => page.locator('#print-root [data-page-index="0"] .paper-region-body').dblclick({ position: { x: 300, y: 500 } }));
    await page.screenshot({ path: `${OUT}/${ENGINE}-header.png` });

  }

  if (PART !== 'edit') {
    // Settings: each moves text in the rows or changes the page count.
    await page.getByRole('button', { name: /^Setup/ }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    await step('font → Calibri', () => dialog.locator('select').first().selectOption({ label: 'Calibri / 新細明體' }));
    await step('size → 12 pt', () => dialog.getByRole('radio', { name: '12 pt' }).click());
    await step('size → 10 pt', () => dialog.getByRole('radio', { name: '10 pt' }).click());
    await step('line spacing → Double', () => dialog.getByRole('radio', { name: 'Double' }).click(), 'more pages');
    await dialog.getByRole('tab', { name: /^Page/ }).click();
    await step('margins → Narrow', () => dialog.locator('select').nth(1).selectOption({ label: 'Narrow (1.27 cm)' }));
    await step('margins → Wide', () => dialog.locator('select').nth(1).selectOption({ label: 'Wide (2.54 / 5.08 cm)' }));
    await step('paper → A3', () => dialog.locator('select').first().selectOption({ label: 'A3 (297 × 420 mm)' }), 'fewer pages');
    await dialog.getByRole('tab', { name: /^Header/ }).click();
    await step('header off', () => dialog.getByLabel('Print a header').uncheck());
    await step('header on', () => dialog.getByLabel('Print a header').check());
    await dialog.getByRole('tab', { name: /^Cover/ }).click();
    await step('cover added', () => dialog.getByRole('button', { name: 'Add cover page' }).click(), 'more pages');
    // Adding a cover closes Setup and opens the cover for editing.
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    await page.keyboard.press('Escape');
    await step('undo all settings', async () => {
      for (let i = 0; i < 10; i += 1) {
        await page.keyboard.press(undo);
        await page.waitForTimeout(150);
      }
    });

    // Nothing in the row changes here but the stylesheet's choice of page-number text.
    const pick = (name) => page.getByRole('radio', { name, exact: true }).first().click();
    await step('Preview', () => pick('Preview'));
    await step('Edit', () => pick('Edit'));
    await step('Teacher version', () => pick('Teacher'));
    await step('zoomed in', () => page.getByRole('button', { name: 'Zoom in' }).first().click());
    await step('中文 paper', () => pick('中文'));
    const footers = (await rail()).footers;
    check('the footer counts every page', footers.length === sheets && footers.every((f, i) => f.includes(String(i + 1)) && f.includes(String(sheets))), footers.join(' | '));
    await page.screenshot({ path: `${OUT}/${ENGINE}-end.png` });
  }
  check('no page errors', errors.length === 0, errors.join(' | '));
} finally {
  await page.screenshot({ path: `${OUT}/${ENGINE}-${PART}-last.png` }).catch(() => {});
  await browser.close();
}
console.log(`\n${failures === 0 ? 'all passed' : `${failures} failed`} · ${ENGINE} ${PART} · shots in ${OUT}`);
process.exit(failures === 0 ? 0 : 1);
