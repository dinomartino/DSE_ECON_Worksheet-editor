import { mkdirSync } from 'node:fs';
import { chromium, webkit } from 'playwright-core';

/**
 * Long questions By year (k-1083, user u-lqct), in a real browser: the Past paper bank screen, the
 * editor's 題庫 tab and the studio's reference picker. What is expected is read from the bank's own
 * list, so it runs on the made-up pack or on a copy of the published one, served under
 * `public/pastpaper-bank/` (gitignored):
 *   mkdir -p public/pastpaper-bank && ln -sfn "$PWD/src/test/pastpaper-lq" public/pastpaper-bank/made
 *   node scripts/pastpaper-longyears-verify.mjs <out-dir> [--port=3000] [--bank=/pastpaper-bank/made/]
 *        [--year=DSE2091] [--only=1440|1366-zh|1024] [--webkit] [--no-drq]
 *
 * A year's questions in number order, a question's parts together, a DRQ whole; MC | LQ and By
 * topic | By year keep the teacher's choice; search and ≤ marks; a pick By year is the pick By
 * topic; the picker's reference is the same one either way. Desktop sizes only.
 */
const args = process.argv.slice(2);
const OUT = args.find((a) => !a.startsWith('--')) ?? '/tmp/pastpaper-longyears-verify';
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const APP = `http://localhost:${opt('port', '3000')}`;
const BANK = opt('bank', '/pastpaper-bank/made/');
const only = opt('only', '');
mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (ok, what, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok || !detail ? '' : `  (${detail})`}`);
  if (!ok) failures += 1;
};

// ---- what the list says ----
const { lq } = await (await fetch(`${APP}${BANK}manifest.json`)).json();
const wholes = new Map((lq.whole?.questions ?? []).map((q) => [q.source, q]));
const suffix = (parts) => (parts?.length ? parts.map((p) => p.split('/').map((x) => `(${x})`).join('')).join(',') : '');
const cardsOf = new Map();
for (const row of lq.search.questions) cardsOf.set(row.source, [...(cardsOf.get(row.source) ?? []), { ...row, key: row.source + suffix(row.parts) }]);
const tags = [...new Set([...cardsOf.keys(), ...wholes.keys()])];
const sitting = (tag) => tag.split('/')[0];
const number = (tag) => Number(/Q(\d+)$/.exec(tag)[1]);
const inYear = (year) => tags.filter((tag) => sitting(tag) === year).sort((a, b) => (a.split('/')[1] < b.split('/')[1] ? -1 : a.split('/')[1] > b.split('/')[1] ? 1 : number(a) - number(b)));
const splitIn = (year) => inYear(year).filter((tag) => !wholes.has(tag) && cardsOf.get(tag).length > 1);
const years = [...new Set(tags.map(sitting))];
/** The year walked: one with the most questions split over topics. */
const YEAR = opt('year', years.sort((a, b) => splitIn(b).length - splitIn(a).length)[0]);
const SPLIT = splitIn(YEAR)[0];
const DRQ = [...wholes.keys()].find((tag) => sitting(tag) === YEAR) ?? [...wholes.keys()][0];
console.log(`${BANK}: ${tags.length} questions, ${years.length} years; ${YEAR}: ${inYear(YEAR).length} questions, split ${SPLIT}, DRQ ${DRQ}`);

const browser = await (args.includes('--webkit') ? webkit.launch() : chromium.launch({ channel: 'chrome' }));

async function walk({ width, height, zh }) {
  const name = `${width}${zh ? '-zh' : ''}`;
  if (only && only !== name) return;
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
  context.setDefaultTimeout(30_000);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(([zhUi, bank]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('econgen.settings.pastPapers', JSON.stringify({ v: 1, mode: 'custom', url: bank }));
    localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: zhUi ? 'zh-HK' : 'en', paper: zhUi ? 'zh' : 'en' }));
    // A model that is never reached: the ✦ Write tab opens, nothing is sent.
    sessionStorage.setItem('econgen.secret.ai:custom', 'sk-mock-verify-0000');
    localStorage.setItem('econgen.settings.ai', JSON.stringify({ v: 1, provider: 'custom', models: { custom: 'none' }, baseUrls: { custom: 'http://localhost:9/v1' } }));
  }, [zh, BANK]);
  const shot = (what) => page.screenshot({ path: `${OUT}/${name}-${what}.png`, animations: 'disabled' });
  const checked = (at, view) => at.locator(`[data-pastpaper-view="${view}"]`).getAttribute('aria-checked');
  /** The cards as listed: [question, card] in order, whether drawn yet or still by the index. */
  const listed = (at) => at.locator('[data-pastpaper-card]').evaluateAll((all) => all.map((el) => el.getAttribute('data-pastpaper-card')));
  /** Opens a topic, its part unfolded first. */
  const openTopic = async (at, id) => {
    const row = at.locator(`[data-pastpaper-topic="lq:${id}"]`);
    await at.locator('[data-pastpaper-topics]').waitFor();
    for (const folded of await at.locator('[data-pastpaper-topics] [aria-controls^="pastpaper-part-"][aria-expanded="false"]').elementHandles()) await folded.click();
    await row.click();
  };
  const questionOf = (key) => key.replace(/\(.*$/, '');
  const order = (keys) => keys.map(questionOf).filter((tag, i, all) => tag !== all[i - 1]);

  await page.goto(APP);
  await page.getByRole('button', { name: zh ? /歷屆試題庫/ : /Past paper bank 歷屆試題庫/ }).first().click({ timeout: 90_000 });
  const screen = page.locator('[data-pastpaper-screen]');
  await screen.locator('[data-pastpaper-view="year"]').click();
  const rail = screen.locator('[data-pastpaper-years]');
  await rail.waitFor();
  await screen.locator('[data-pastpaper-kind="lq"]').click();
  await rail.locator(`[data-pastpaper-year="${YEAR}"]`).click();
  await screen.locator(`[data-pastpaper-question="${SPLIT}"]`).first().waitFor();
  const listedYears = await rail.locator('[data-pastpaper-year]').evaluateAll((all) => all.map((el) => el.getAttribute('data-pastpaper-year')));
  check(listedYears.length === years.length, `[${name}] the list holds every year with a long question (${years.length})`, listedYears.join());
  const want = inYear(YEAR).flatMap((tag) => (wholes.has(tag) ? [tag] : cardsOf.get(tag).map((c) => c.key).sort()));
  const got = await listed(screen);
  check(order(got).join() === inYear(YEAR).join(), `[${name}] ${YEAR} in question-number order, each question once`, order(got).join());
  check([...got].sort().join() === [...want].sort().join(), `[${name}] every part of every question, a DRQ once and whole (${got.length} cards)`, got.join());
  const status = await screen.locator('[data-pastpaper-filterbar] [role="status"]').innerText();
  check(status === (zh ? `${inYear(YEAR).length} 題` : `${inYear(YEAR).length} questions`), `[${name}] it counts questions, not cards`, status);
  const inGroup = await listed(screen.locator(`[data-pastpaper-question="${SPLIT}"]`));
  check(inGroup.length === cardsOf.get(SPLIT).length, `[${name}] ${SPLIT}: its ${inGroup.length} cards under one number`, inGroup.join());
  check((await checked(screen, 'year')) === 'true', `[${name}] still By year`);
  const spill = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(spill <= 1, `[${name}] nothing spills sideways`, String(spill));
  await screen.locator(`[data-pastpaper-question="${SPLIT}"]`).scrollIntoViewIfNeeded();
  await screen.locator(`[data-pastpaper-question="${SPLIT}"] article:not([data-pastpaper-index-card])`).first().waitFor();
  await page.waitForTimeout(900);
  await screen.locator(`[data-pastpaper-question="${SPLIT}"]`).evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(500);
  await shot('01-screen-year');

  // The switches keep the choice.
  await screen.locator('[data-pastpaper-view="topic"]').click();
  check((await screen.locator('[data-pastpaper-kind="lq"]').getAttribute('aria-checked')) === 'true', `[${name}] By topic keeps LQ`);
  await screen.locator('[data-pastpaper-view="year"]').click();
  await screen.locator('[data-pastpaper-kind="mc"]').click();
  await page.waitForTimeout(300);
  check((await checked(screen, 'year')) === 'true', `[${name}] MC keeps By year`);
  await screen.locator('[data-pastpaper-kind="lq"]').click();
  await page.waitForTimeout(300);
  check((await checked(screen, 'year')) === 'true' && order(await listed(screen)).join() === inYear(YEAR).join(), `[${name}] and back to LQ: the same year`);

  // ≤ marks and search.
  const all = inYear(YEAR).flatMap((tag) => (wholes.has(tag) ? [{ key: tag, marks: wholes.get(tag).marks }] : cardsOf.get(tag)));
  const most = [...new Set(all.map((c) => c.marks))].sort((a, b) => a - b)[1];
  await screen.locator('[data-pastpaper-marks]').selectOption(String(most));
  await page.waitForTimeout(300);
  const few = await listed(screen);
  check([...few].sort().join() === all.filter((c) => c.marks <= most).map((c) => c.key).sort().join(), `[${name}] ≤ ${most} marks keeps what is worth at most that`, few.join());
  await screen.locator('[data-pastpaper-marks]').selectOption('');
  const box = screen.locator('input[type="search"]').first();
  await box.fill(`q${number(SPLIT)}`);
  await page.waitForTimeout(300);
  const found = await listed(screen);
  check(found.length > 0 && found.some((k) => questionOf(k) === SPLIT) && found.length < got.length, `[${name}] a search inside the year`, found.join());
  await box.fill('');

  // A pick By year is the pick By topic.
  const part = cardsOf.get(SPLIT)[0];
  const card = (at) => at.locator(`article[data-pastpaper-card="${part.key}"]:not([data-pastpaper-index-card])`);
  await screen.locator(`[data-pastpaper-card="${part.key}"]`).scrollIntoViewIfNeeded();
  await card(screen).locator('input[type="checkbox"]').first().check();
  await screen.locator('[data-pastpaper-view="topic"]').click();
  await openTopic(screen, part.topic);
  await card(screen).waitFor();
  check(await card(screen).locator('input[type="checkbox"]').first().isChecked(), `[${name}] ${part.key} picked By year is picked By topic`);
  const tray = page.locator('[role="region"]');
  await screen.locator('[data-pastpaper-view="year"]').click();
  await tray.locator('select').last().selectOption('new:paper2');
  await tray.getByRole('button', { name: zh ? '加入' : 'Add', exact: true }).click();
  await page.locator('[data-page-index]').first().waitFor();

  // The editor's 題庫 tab.
  const sidebar = async (tab) => {
    const at = page.locator(`[data-sidebar-tab="${tab}"]`);
    if (!(await at.isVisible())) {
      const toggle = page.locator('[data-side-panel-place="strip"] > div > button').first();
      if (await toggle.count()) await toggle.click();
    }
    await at.click();
  };
  await sidebar('bank');
  await page.getByRole('radio', { name: zh ? '歷屆試題' : 'Past papers' }).click();
  const tab = page.locator('[data-pastpaper-tab]');
  await tab.locator(`[data-pastpaper-question="${SPLIT}"]`).waitFor();
  check((await checked(tab, 'year')) === 'true' && order(await listed(tab)).join() === inYear(YEAR).join(), `[${name}] the 題庫 tab lists the same year the same way`);
  await tab.locator(`[data-pastpaper-card="${part.key}"]`).scrollIntoViewIfNeeded();
  await card(tab).waitFor();
  check((await card(tab).innerText()).includes(zh ? '已在此試卷' : 'In this paper'), `[${name}] the part in the paper says so`);
  const other = cardsOf.get(SPLIT)[1];
  await tab.locator(`[data-pastpaper-card="${other.key}"]`).scrollIntoViewIfNeeded();
  const otherCard = tab.locator(`article[data-pastpaper-card="${other.key}"]:not([data-pastpaper-index-card])`);
  await otherCard.waitFor();
  check(!(await otherCard.innerText()).includes(zh ? '已在此試卷' : 'In this paper'), `[${name}] its other part does not`);
  await tab.locator(`[data-pastpaper-question="${SPLIT}"]`).evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(700);
  await shot('02-tab-year');

  // The reference picker: LQ and By year together, either switch first.
  await sidebar('write');
  await page.locator('[data-write-panel]').waitFor();
  const picker = page.locator('[data-reference-picker]');
  const openPicker = async () => {
    await page.locator('[data-write-panel] [data-start-pick], [data-write-panel] [data-add-reference]').first().click();
    await picker.waitFor();
    await picker.locator('[data-pastpaper-view-switch]').waitFor();
  };
  /** The long questions the open chat holds as references: the composer's own (a chat is saved only once it has a message). */
  const chip = page.locator('[data-write-panel]').getByRole('button', { name: zh ? /^移除 / : /^Remove / }).first();
  const taken = async () => {
    await picker.waitFor({ state: 'detached' });
    await chip.waitFor();
    return page.evaluate(() => {
      const el = document.querySelector('[data-write-panel] [data-add-reference]');
      let fiber = el[Object.keys(el).find((key) => key.startsWith('__reactFiber'))];
      while (fiber && !fiber.memoizedProps?.chat) fiber = fiber.return;
      // React keeps two copies of a component; the one with the reference is the newer.
      return [fiber, fiber?.alternate].flatMap((f) => f?.memoizedProps?.chat?.longRefs ?? [])[0];
    });
  };
  const dropRef = async () => {
    await chip.click();
    await chip.waitFor({ state: 'detached' });
  };
  await openPicker();
  await picker.locator('[data-picker-kind="mc"]').click();
  await picker.locator('[data-pastpaper-view="year"]').click();
  await picker.locator('[data-picker-kind="lq"]').click();
  await page.waitForTimeout(700);
  check((await checked(picker, 'year')) === 'true', `[${name}] the picker stays By year when LQ is chosen (u-lqct)`);
  await picker.locator('[data-pastpaper-view="topic"]').click();
  await picker.locator('[data-pastpaper-view="year"]').click();
  await page.waitForTimeout(500);
  check((await checked(picker, 'year')) === 'true' && (await picker.locator('[data-picker-kind="lq"]').getAttribute('aria-checked')) === 'true', `[${name}] and when By year is chosen on LQ`);
  await picker.locator(`[data-pastpaper-year="${YEAR}"]`).click();
  const group = picker.locator(`[data-pastpaper-question="${SPLIT}"]`);
  await group.scrollIntoViewIfNeeded();
  const line = await picker.locator('[data-reference-rail] ~ div [role="status"]').first().innerText();
  check(line.includes(String(inYear(YEAR).length)), `[${name}] the picker shows the year's ${inYear(YEAR).length} questions`, line);
  // Its cards, once read, in part order: the first is the first part.
  await page.waitForFunction(([tag, n]) => document.querySelectorAll(`[data-reference-picker] [data-pastpaper-question="${tag}"] [data-reference-card]`).length === n, [SPLIT, cardsOf.get(SPLIT).length]);
  await page.waitForTimeout(700);
  await group.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(400);
  await shot('03-picker-year');
  const labels = await group.locator('[data-reference-card]').evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')));
  const at = 1;
  const label = labels[at];
  await group.locator('[data-reference-card]').nth(at).click();
  await shot('04-picker-chosen');
  await picker.getByRole('button', { name: zh ? '用作參考' : 'Use as reference' }).click();
  const byYearRef = await taken();
  await dropRef();
  await openPicker();
  check((await checked(picker, 'year')) === 'true' && (await picker.locator('[data-picker-kind="lq"]').getAttribute('aria-checked')) === 'true', `[${name}] opened again, the picker is still on LQ, By year`);
  await picker.locator('[data-pastpaper-view="topic"]').click();
  const topic = cardsOf.get(SPLIT).find((c) => c.key === byYearRef.example.id).topic;
  await openTopic(picker, topic);
  const same = picker.locator(`[data-reference-card][aria-label="${label}"]`);
  await same.waitFor();
  await same.click();
  await picker.getByRole('button', { name: zh ? '用作參考' : 'Use as reference' }).click();
  const byTopicRef = await taken();
  check(JSON.stringify(byYearRef) === JSON.stringify(byTopicRef), `[${name}] ${byYearRef.example.id}: the same reference By year and By topic`, `${JSON.stringify(byYearRef).length} / ${JSON.stringify(byTopicRef).length}`);
  await dropRef();

  // A DRQ: whole, for a new DRQ, with its parts under it.
  if (DRQ) {
    await openPicker();
    await picker.locator('[data-pastpaper-view="year"]').click();
    await picker.locator(`[data-pastpaper-year="${sitting(DRQ)}"]`).click();
    const drq = picker.locator(`[data-reference-card="${DRQ}"]`).filter({ has: page.locator('[data-picker-whole-drq]') });
    await picker.locator(`[data-pastpaper-card="${DRQ}"], [data-reference-card="${DRQ}"]`).first().scrollIntoViewIfNeeded();
    await drq.waitFor();
    await drq.scrollIntoViewIfNeeded();
    await page.waitForTimeout(700);
    await drq.evaluate((el) => (el.closest('[data-pastpaper-question]') ?? el).scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(400);
    await shot('05-picker-drq');
    await drq.click({ position: { x: 60, y: 14 } });
    await picker.getByRole('button', { name: zh ? '用作參考' : 'Use as reference' }).click();
    const ref = await taken();
    check(ref.example.id === DRQ && ref.example.question.blocks.filter((b) => b.kind === 'source').length === wholes.get(DRQ).sources.length, `[${name}] ${DRQ} goes in whole, with its Sources`, ref.example.id);
    // Sent with nothing typed it is a DRQ to plan, on a card that waits (k-1092); in a build without DRQs (--no-drq), a long question.
    await page.locator('[data-write-panel] [data-chat-send]').click();
    const planned = page.locator('[data-plan-card][data-plan-state="waiting"]');
    await planned.waitFor();
    const picked = planned.locator('[data-plan-kind-option][aria-pressed="true"]');
    const want = args.includes('--no-drq') ? 'lq' : 'drq';
    check((await picked.getAttribute('data-plan-kind-option')) === want, `[${name}] an empty box with ${DRQ} attached plans ${want}`, await planned.innerText());
    await shot('06-drq-empty-box');
    await dropRef();
  }
  check(errors.length === 0, `[${name}] no page errors`, errors.join(' | '));
  await context.close();
}

const settled = await Promise.allSettled([walk({ width: 1440, height: 900, zh: false }), walk({ width: 1366, height: 768, zh: true }), walk({ width: 1024, height: 700, zh: false })]);
for (const one of settled) if (one.status === 'rejected') check(false, 'the walk ran to the end', one.reason.message.split('\n').slice(0, 3).join(' '));
await browser.close();
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
