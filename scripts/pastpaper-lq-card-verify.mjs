import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';

/**
 * A long question's card, writing room and key in a real browser (design § 3.2 items 2, 4, 9
 * and 10 of docs/design/pastpaper-bank.md § Long questions), on any LQ pack served as the
 * git-ignored `public/pastpaper-bank/` (never committed): the made-up one
 * (`ln -sfn ../src/test/pastpaper-lq public/pastpaper-bank`) or a trial export in a temp folder.
 *
 *   node scripts/pastpaper-lq-card-verify.mjs <out-dir> [--port=3000] [--pack=public/pastpaper-bank]
 *        [--topic=efficiency] [--name=Efficiency --name-zh=效率] [--draw=<topic>:<key>]
 *        [--notation=<topic>:<key>]
 *
 * `--topic` is the LQ topic opened (its names are read from the pack's own list, so a renamed
 * topic needs no change here); `--draw` names an excerpt whose part asks for a diagram of the
 * student's own (real packs: basic-supply-demand:DSE2015/P2/Q11(d)), checked for blank axes.
 *
 * At 1440 (EN and 中), 820 (touch, iPad), 390 (touch, iPhone): every drawn card's "(n marks)"
 * clear of its words; the card's paper within its frame and nothing wider than the screen; the
 * Marking scheme button folded, then the teacher version (longer, answers in), 44 px under a
 * finger; a long card's bar staying at the top while it scrolls by; on the phone the view and
 * MC | LQ switches side by side. At 1440 EN: two picks → Answer space ticked → New Paper 2: the
 * saved paper has dotted lines on its leaves (and blank axes on `--draw`'s part), its key the
 * HKEAA preset, and the Marking scheme view shows the Marks column; then the editor's 題庫 tab
 * at its 400 px with a card's scheme open. With `--notation` (an excerpt whose plain-text
 * scheme carries HKEAA's "@2; max: 4", u-6yzr; real packs: types-of-market-structures:CE2010/P1/Q4),
 * at 1440 and 390: its open scheme shows "n@" / "max: m" in the marks column, and no answer
 * line still ends in the raw notation. Screenshots in <out-dir>.
 */

const args = process.argv.slice(2);
const OUT = args.find((a) => !a.startsWith('--')) ?? '/tmp/pastpaper-lq-card-verify';
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const port = opt('port', '3000');
const packDir = opt('pack', 'public/pastpaper-bank');
const topicId = opt('topic', 'efficiency');
const draw = opt('draw', '');
const notation = opt('notation', '');
const URL = `http://localhost:${port}`;
mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (ok, what, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok || !detail ? '' : `  (${detail})`}`);
  if (!ok) failures += 1;
};

const manifest = JSON.parse(readFileSync(`${packDir}/manifest.json`, 'utf8'));
// The pack's own names; a pack that leaves them out (the made-up one) is named by the editor: pass --name / --name-zh.
const named = { en: opt('name', ''), zh: opt('name-zh', '') };
const titleOf = (id) => manifest.lq.topics.find((t) => t.id === id)?.title ?? (id === topicId && named.en ? { en: named.en, zh: named.zh || named.en } : undefined);
check(!!titleOf(topicId), `the pack lists the LQ topic ${topicId}`);
const [drawTopic, drawKey] = draw ? [draw.slice(0, draw.indexOf(':')), draw.slice(draw.indexOf(':') + 1)] : [];

const browser = await chromium.launch({ channel: 'chrome' });

/** In every drawn sheet: marks labels whose box meets their paragraph's words, and sheets wider than their frame. */
const sheetProblems = (page) =>
  page.evaluate(() => {
    const out = { overlaps: [], wide: [] };
    for (const host of document.querySelectorAll('[data-pastpaper-sheet] div')) {
      const root = host.shadowRoot;
      if (!root) continue;
      const sheet = root.querySelector('.sheet');
      if (!sheet) continue;
      const frame = host.parentElement.getBoundingClientRect();
      const box = sheet.getBoundingClientRect();
      if (box.width > frame.width + 1.5) out.wide.push(`${Math.round(box.width)}>${Math.round(frame.width)}`);
      for (const label of root.querySelectorAll('span[style^="float:right"]')) {
        const r = label.getBoundingClientRect();
        if (r.width === 0) continue;
        const p = label.parentElement;
        const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (label.contains(node)) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const t of range.getClientRects()) {
            if (t.width > 0 && t.top < r.bottom - 1 && t.bottom > r.top + 1 && t.right > r.left + 0.5 && t.left < r.right - 0.5) {
              out.overlaps.push(`${label.textContent} / ${node.textContent.slice(0, 30)}`);
            }
          }
        }
      }
    }
    return out;
  });

async function openBank(page, zh) {
  await page.addInitScript(
    ([zhUi]) => {
      if (sessionStorage.getItem('lq-card-seeded')) return;
      sessionStorage.setItem('lq-card-seeded', '1');
      localStorage.setItem('econgen.settings.pastPapers', JSON.stringify({ v: 1, mode: 'custom', url: '/pastpaper-bank/' }));
      localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: zhUi ? 'zh-HK' : 'en', paper: zhUi ? 'zh' : 'en' }));
    },
    [zh],
  );
  await page.goto(URL);
  const row = page.getByRole('button', { name: new RegExp(zh ? '歷屆試題庫' : 'Past paper bank 歷屆試題庫') }).first();
  await row.waitFor({ timeout: 120_000 });
  await row.click();
  const screen = page.locator('[data-pastpaper-screen]');
  await screen.locator('[data-pastpaper-kind-switch]').waitFor({ timeout: 30_000 });
  await screen.locator('[data-pastpaper-kind="lq"]').click();
  await page.waitForTimeout(600);
  return screen;
}

async function openTopic(page, screen, id, zh, phone) {
  const label = titleOf(id)[zh ? 'zh' : 'en'];
  if (phone) await screen.locator('[data-pastpaper-topic-bar]').click();
  const find = screen.locator('[data-pastpaper-topics] input[type="search"]');
  await find.fill(label);
  await screen.locator('[data-pastpaper-topics] li').getByText(label, { exact: true }).first().click();
  await find.fill('').catch(() => {});
  if (phone && (await screen.locator('[data-pastpaper-topic-bar]').getAttribute('aria-expanded')) === 'true') await screen.locator('[data-pastpaper-topic-bar]').click();
  await page.waitForTimeout(2000);
}

async function walk({ width, height, touch, zh }) {
  const name = `${width}${zh ? '-zh' : ''}`;
  const phone = width < 768;
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: touch, isMobile: touch && width < 500 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const screen = await openBank(page, zh);

  if (phone) {
    const [view, kind] = await Promise.all([screen.locator('[data-pastpaper-view-switch]').boundingBox(), screen.locator('[data-pastpaper-kind-switch]').boundingBox()]);
    check(view && kind && Math.abs(view.y - kind.y) < 2, `[${name}] By topic… and MC | LQ side by side on the phone`, JSON.stringify({ view, kind }));
  }
  await openTopic(page, screen, topicId, zh, phone);
  const cards = screen.locator('article[data-pastpaper-card]');
  check((await cards.count()) > 0, `[${name}] the topic's long questions are shown`);
  await page.screenshot({ path: `${OUT}/${name}-01-cards.png` });

  let problems = await sheetProblems(page);
  check(problems.overlaps.length === 0, `[${name}] every "(n marks)" is clear of its words`, problems.overlaps.slice(0, 3).join(' | '));
  check(problems.wide.length === 0, `[${name}] every paper fits its card`, problems.wide.slice(0, 3).join(' '));
  const spill = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(spill <= 1, `[${name}] nothing spills sideways`, String(spill));

  // The Marking scheme: folded, then the teacher version.
  const card = cards.filter({ has: page.locator('[data-pastpaper-scheme-button]:not([disabled])') }).first();
  const button = card.locator('[data-pastpaper-scheme-button]');
  check((await button.getAttribute('aria-expanded')) === 'false', `[${name}] the marking scheme is folded at first`);
  if (touch) {
    const box = await button.boundingBox();
    check(box && box.height >= 44, `[${name}] the Marking scheme button is 44 px tall under a finger`, JSON.stringify(box));
  }
  const textOf = () =>
    card.locator('[data-pastpaper-sheet]').evaluate((sheet) => [...sheet.querySelectorAll('div')].find((d) => d.shadowRoot)?.shadowRoot.textContent ?? '');
  const before = await textOf();
  await button.click();
  await page.waitForTimeout(900);
  const after = await textOf();
  check((await card.locator('[data-pastpaper-sheet]').getAttribute('data-pastpaper-sheet')) === 'teacher' && after.length > before.length, `[${name}] Marking scheme opens the teacher version under the parts`, `${before.length} → ${after.length}`);
  check((await button.getAttribute('aria-expanded')) === 'true', `[${name}] the button says it is open`);
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/${name}-02-scheme.png` });
  problems = await sheetProblems(page);
  check(problems.overlaps.length === 0 && problems.wide.length === 0, `[${name}] the open scheme fits too`, [...problems.overlaps, ...problems.wide].slice(0, 3).join(' | '));

  // A long card's bar stays at the top of the list while the card scrolls by.
  const scroller = card.locator('xpath=ancestor::div[contains(@class,"overflow-y-auto")][1]');
  const tall = await card.evaluate((el) => el.getBoundingClientRect().height);
  const view = await scroller.evaluate((el) => el.getBoundingClientRect().height);
  if (tall > view * 0.6) {
    await card.evaluate((el) => {
      const s = el.closest('.overflow-y-auto');
      s.scrollTop += el.getBoundingClientRect().top - s.getBoundingClientRect().top + 200;
    });
    await page.waitForTimeout(400);
    const [bar, top] = await Promise.all([card.locator('[data-pastpaper-card-bar]').boundingBox(), scroller.evaluate((el) => el.getBoundingClientRect().top)]);
    check(bar && Math.abs(bar.y - top) <= 2, `[${name}] the card's bar stays at the top while the card scrolls`, `${bar?.y} vs ${top}`);
    await page.screenshot({ path: `${OUT}/${name}-03-sticky-bar.png` });
  } else console.log(`skip [${name}] sticky bar: the card is short here`);

  if (width === 1440 && !zh) await insertFlow(page, screen, name);
  check(errors.length === 0, `[${name}] no page errors`, errors.join(' | '));
  await context.close();
}

async function insertFlow(page, screen, name) {
  const pick = async (key) => {
    const box = screen.locator(`article[data-pastpaper-card="${key}"] input[type="checkbox"]`).first();
    await box.scrollIntoViewIfNeeded();
    await box.check();
  };
  const cards = screen.locator('article[data-pastpaper-card]');
  const first = await cards.first().getAttribute('data-pastpaper-card');
  await pick(first);
  if (drawKey) {
    await openTopic(page, screen, drawTopic, false, false);
    await pick(drawKey);
  }
  const tray = page.locator('[role="region"]');
  const room = tray.locator('[data-pastpaper-writing-room] input');
  check(await room.isChecked(), `[${name}] Answer space is ticked in the tray by default`);
  await page.screenshot({ path: `${OUT}/${name}-04-tray.png` });
  await tray.locator('select').selectOption('new:paper2');
  await tray.getByRole('button', { name: 'Add', exact: true }).click();
  await page.waitForTimeout(3500);
  const paper = await page.evaluate(() => {
    const docs = Object.keys(localStorage).filter((k) => k.startsWith('econ-worksheet:')).map((k) => JSON.parse(localStorage.getItem(k) ?? '{}'));
    return docs.find((d) => (d.questions ?? []).some((q) => q.lineage?.pastPaper));
  });
  check(!!paper, `[${name}] the picks went into a new paper`);
  if (paper) {
    check(paper.answerKeyLayout?.preset === 'hkeaa', `[${name}] the new Paper 2's key is the HKEAA preset`, JSON.stringify(paper.answerKeyLayout));
    const leaves = paper.questions.flatMap((q) => (q.parts.length === 0 ? [q] : q.parts.flatMap((p) => (p.subParts?.some((s) => s.marks !== undefined) ? p.subParts : [p]))));
    const marked = leaves.filter((l) => l.marks > 0);
    check(marked.length > 0 && marked.every((l) => l.answerSpace > 0), `[${name}] every marked leaf got dotted lines`, JSON.stringify(leaves.map((l) => [l.marks, l.answerSpace])));
    if (drawKey) check(leaves.some((l) => l.answerGraph && !l.answerGraph.xTitle && !l.answerGraph.yTitle), `[${name}] ${drawKey}: blank axes, no titles, where it asks for a diagram`);
  }
  await page.screenshot({ path: `${OUT}/${name}-05-paper2.png` });
  await page.getByRole('radio', { name: 'Marking scheme', exact: true }).first().click();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${OUT}/${name}-06-key.png` });
  const keyText = (await page.locator('body').textContent()) ?? '';
  check(/Marks/.test(keyText), `[${name}] the Marking scheme view shows the HKEAA Marks column`);
  await page.getByRole('radio', { name: 'Student', exact: true }).first().click();
  await page.waitForTimeout(800);

  // The editor's 題庫 tab, its 400 px, a card's scheme open.
  await page.getByRole('tab', { name: /題庫/ }).click();
  await page.getByRole('radio', { name: 'Past papers' }).click();
  const tab = page.locator('[data-pastpaper-tab]');
  await tab.locator('[data-pastpaper-kind-switch]').waitFor({ timeout: 15_000 });
  await tab.locator('[data-pastpaper-kind="lq"]').click();
  const title = titleOf(topicId).en;
  const value = await tab.locator('select').first().locator('option', { hasText: title }).first().getAttribute('value');
  await tab.locator('select').first().selectOption(value);
  await page.waitForTimeout(1800);
  check(await tab.locator('[data-pastpaper-writing-room] input').isChecked(), '[editor tab] Answer space is offered with LQ, ticked');
  const tabCard = tab.locator('article[data-pastpaper-card]').filter({ has: page.locator('[data-pastpaper-scheme-button]:not([disabled])') }).nth(0);
  await tabCard.locator('[data-pastpaper-scheme-button]').click();
  await page.waitForTimeout(900);
  check((await tabCard.locator('[data-pastpaper-sheet]').getAttribute('data-pastpaper-sheet')) === 'teacher', '[editor tab] a card opens its marking scheme');
  const problems = await sheetProblems(page);
  check(problems.overlaps.length === 0 && problems.wide.length === 0, '[editor tab] the 400 px cards fit, marks clear of words', [...problems.overlaps, ...problems.wide].slice(0, 3).join(' | '));
  await tabCard.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/${name}-07-editor-tab.png` });
}

/** `--notation`'s card: the plain-text scheme's notation in the marks column, none left at a line's end. */
async function notationCheck({ width, height, touch }) {
  const [topic, key] = [notation.slice(0, notation.indexOf(':')), notation.slice(notation.indexOf(':') + 1)];
  const name = `${width}-notation`;
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: touch, isMobile: touch && width < 500 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const screen = await openBank(page, false);
  await openTopic(page, screen, topic, false, width < 768);
  const card = screen.locator(`article[data-pastpaper-card="${key}"]`);
  check((await card.count()) === 1, `[${name}] the card ${key} is shown`);
  await card.locator('[data-pastpaper-scheme-button]').click();
  await page.waitForTimeout(900);
  const read = await card.locator('[data-pastpaper-sheet]').evaluate((sheet) => {
    const root = [...sheet.querySelectorAll('div')].find((d) => d.shadowRoot)?.shadowRoot;
    const spans = [...(root?.querySelectorAll('span[style^="float:right"]') ?? [])];
    const labels = spans.map((span) => span.textContent);
    // Two labels on one line: a label-only paragraph that collapsed, its label beside the next words.
    const tops = spans.map((span) => Math.round(span.getBoundingClientRect().top));
    const shared = tops.filter((top, index) => tops.indexOf(top) !== index).length;
    // The words only: the labels just checked are not lines of the answer.
    const words = root?.querySelector('.sheet')?.cloneNode(true);
    words?.querySelectorAll('span[style^="float:right"]').forEach((span) => span.remove());
    const lines = (words?.textContent ?? '') && [...(words?.querySelectorAll('p') ?? [])].flatMap((p) => p.innerHTML.split(/<br\/?>/i).map((h) => h.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim()));
    return { labels, lines, shared };
  });
  check(read.labels.some((l) => /^\d+@\*?$/.test(l)) && read.labels.some((l) => /^max: \d+\*?$/.test(l)), `[${name}] "n@" and "max: m" sit in the marks column`, read.labels.join(' · '));
  check(read.shared === 0, `[${name}] every label has a line of its own`, `${read.shared} share a line`);
  const raw = read.lines.filter((line) => /(?:^|\s)(?:\d+\s*@|@\s*\d+)(?:\s*[;,]\s*max\.?\s*:?\s*\d+)?\s*\*?\s*$/i.test(line));
  check(raw.length === 0, `[${name}] no answer line still ends in the raw notation`, raw.slice(0, 3).join(' | '));
  const problems = await sheetProblems(page);
  check(problems.overlaps.length === 0 && problems.wide.length === 0, `[${name}] the labels are clear of the words`, [...problems.overlaps, ...problems.wide].slice(0, 3).join(' | '));
  await card.scrollIntoViewIfNeeded();
  const label = card.locator('[data-pastpaper-sheet]');
  await label.evaluate((sheet) => {
    const root = [...sheet.querySelectorAll('div')].find((d) => d.shadowRoot)?.shadowRoot;
    [...(root?.querySelectorAll('span[style^="float:right"]') ?? [])].find((s) => /@/.test(s.textContent))?.scrollIntoView({ block: 'center' });
  });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  check(errors.length === 0, `[${name}] no page errors`, errors.join(' | '));
  await context.close();
}

if (notation) {
  await notationCheck({ width: 1440, height: 900, touch: false });
  await notationCheck({ width: 390, height: 844, touch: true });
}
await walk({ width: 1440, height: 900, touch: false, zh: false });
await walk({ width: 1440, height: 900, touch: false, zh: true });
await walk({ width: 820, height: 1180, touch: true, zh: false });
await walk({ width: 390, height: 844, touch: true, zh: true });
await browser.close();
console.log(failures === 0 ? 'all passed' : `${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
