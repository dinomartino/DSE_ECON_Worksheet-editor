import { mkdirSync, readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { chromium } from 'playwright-core';

/**
 * Prove saved worksheet settings (k-0998) in a real browser, in English and in 繁體中文 (both at
 * once, about a minute): a finished quiz is exported as `.docx`, its settings are saved from the
 * offer, a new worksheet starts from them and is exported too, and the two are compared: the saved
 * documents field by field, the `.docx` page size, margins, fonts, header, footer, watermark.
 * Then: no offer when they match, × remembered, offer switch; Setup → Saved settings: rename,
 * default, change and re-apply (one Undo), Update and Delete with Undo; the saved set untouched by
 * edits to the paper; and no overflow at the desktop sizes.
 *
 *   npx next dev -p 3941
 *   node scripts/saved-settings-verify.mjs --url=http://localhost:3941 [--out=/tmp/saved-settings-verify]
 *
 * Needs a dev server at --url and Chrome (set CHROME when it is not at /opt/google/chrome/chrome).
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/tmp/saved-settings-verify');
const URL_BASE = opt('url', 'http://localhost:3000');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const CREST =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAYAAADimHc4AAABa0lEQVR42u3dwW3DQBBDUdWTmlJZmnWQq8+BhzN8BHwX/18ZllYaP4+IiIjIe76+f17/9UHzw8AJCQVPRAD0ahmJ4CtEbAB/VsRG+CckbAa/XsQl+OskXIS/QsJl8PEimuDHSWiEHyOhGf64hA0FT0vYVuiUgO0lVh//lVN4ZY+LP+VWdbp6MbOiV8PlfGzHphtakV3bbulG9W3d2Ijp3byrNN69fVtvvL+N7WEGnioY5GD1D7MAf5AH+MNcCCCAAPCH2Fj9w3wIWCrgKQoBBBBAAAEEEEAAAQQQQAABBBBAAAEEEEAAAfYDQuETsEWAr6EANs6CYS4EENAtgIQAHp6ODmBBwDAHZ8HiN2S8Ixbyop7Vf2EVtK7+VgknRxWYFUHC/o7mBR0a2GRiVsgBmxlXKMHoSnNDswuZnBtW0OxoEoywB58Ef2UCfLGEyvvp4JeLeK4EfCI82Zcu4mkN6IUi0C7e/hQREfnLL2BQDNbul5FdAAAAAElFTkSuQmCC';

const words = (en, zh = '') => ({ en: en ? [{ text: en }] : [], zh: zh ? [{ text: zh }] : [] });
/** The teacher's finished quiz: every kind of setting changed from its default, five questions. */
const QUIZ = {
  ...JSON.parse(readFileSync(new URL('../test-fixtures/manual/page-flow-mix.json', import.meta.url), 'utf8')),
  id: 'saved-settings-quiz',
  name: 'S5 Demand quiz 3',
  title: words('Demand quiz', '需求小測'),
  instructions: words('Answer ALL questions in pencil.', '用鉛筆回答全部問題。'),
  fonts: { latin: 'Arial', eastAsia: 'Microsoft JhengHei' },
  baseFontSize: 12,
  lineSpacing: 1.15,
  pageSetup: { paper: 'A4', orientation: 'portrait', margins: { top: 1080, right: 1080, bottom: 1080, left: 1080 } },
  header: {
    enabled: true,
    rule: true,
    showOnFirstPage: true,
    bands: [
      {
        id: 'h1',
        zones: {
          left: [{ kind: 'text', id: 'h2', text: words('Example College', '示範書院') }],
          center: [],
          right: [{ kind: 'text', id: 'h3', text: words('Quiz 3: Demand', '小測三：需求') }],
        },
      },
    ],
  },
  watermark: { on: true, src: CREST, widthPx: 96, heightPx: 96, name: 'Crest', opacity: 0.2, fit: 'margins' },
};
/** What a new worksheet from the set must share with the quiz (`SETTING_KEYS`, those the quiz sets). */
const FIELDS = ['instructions', 'fonts', 'baseFontSize', 'lineSpacing', 'pageSetup', 'header', 'footer', 'watermark'];
const CHANGING = ['Quiz 3: Demand', '小測三：需求', 'Quiz 4: Supply', '小測四：供應'];
/** Without ids, and with the header's changing words blanked: what "the same settings" means. */
const bare = (value) =>
  JSON.stringify(value, (key, entry) => {
    if (key === 'id' || key === 'name') return undefined;
    if (CHANGING.includes(entry)) return '…';
    // Keys in one order: a reload may write them in another.
    return entry && typeof entry === 'object' && !Array.isArray(entry)
      ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => (a < b ? -1 : 1)))
      : entry;
  });

const WORDS = {
  en: {
    export: /Export…/, doExport: /^Export \.docx/, printPdf: /^Print/, language: 'Language', only: 'English only', offerSave: 'Save settings', dontAsk: 'Don’t ask again',
    close: 'Dismiss notification', suggested: 'S5 quiz', name: 'Name', newWorksheet: /New worksheet/, create: /Create worksheet/, header: 'Header', title: 'Title',
    standard: /^Standard/, setup: /^Setup/, tabSaved: /^Saved settings/, tabDocument: /^Worksheet/, use: 'Use on this worksheet', apply: 'Apply', update: 'Update', undo: 'Undo',
    remove: /^Delete “/, makeDefault: 'Start new worksheets with this', offerSwitch: /offer to save new settings/, spacing: 'Line spacing', double: 'Double',
    newTitle: 'Supply quiz', newHeader: 'Quiz 4: Supply', other: /Other words/,
  },
  'zh-HK': {
    export: /匯出…/, doExport: /^匯出 \.docx/, printPdf: /列印/, language: '語言', only: '只顯示中文', offerSave: '儲存設定', dontAsk: '不再詢問',
    close: '關閉通知', suggested: 'S5 quiz', name: '名稱', newWorksheet: /新增工作紙/, create: /建立工作紙/, header: '頁首', title: '標題',
    standard: /^標準/, setup: /^頁面設定/, tabSaved: /^已存設定/, tabDocument: /^工作紙/, use: '套用到這份工作紙', apply: '套用', update: '更新', undo: '復原',
    remove: /^刪除「/, makeDefault: '新增工作紙時預先選用', offerSwitch: /詢問是否儲存新的設定/, spacing: '行距', double: '雙倍',
    newTitle: '供應小測', newHeader: '小測四：供應', other: /其他文字/,
  },
};

let failures = 0;
const chromePath = process.env.CHROME ?? '/opt/google/chrome/chrome';
const browser = await chromium.launch({ executablePath: chromePath });

async function run(ui) {
  const w = WORDS[ui];
  const tag = ui === 'en' ? 'en' : 'zh';
  const check = (name, ok, detail = '') => {
    console.log(`${ok ? 'ok  ' : 'FAIL'}  [${tag}] ${name}${ok ? '' : `  ${detail}`}`);
    if (!ok) failures += 1;
  };
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, deviceScaleFactor: 2 });
  await context.addInitScript(
    ([version, language, quiz]) => {
      if (!localStorage.getItem('econ-worksheet-index')) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: language, paper: language === 'en' ? 'en' : 'zh' }));
        localStorage.setItem('econ-worksheet-index', JSON.stringify([{ id: quiz.id, title: quiz.name, updatedAt: quiz.updatedAt }]));
        localStorage.setItem(`econ-worksheet:${quiz.id}`, JSON.stringify(quiz));
      }
      delete window.showSaveFilePicker;
    },
    [APP_VERSION, ui, QUIZ],
  );
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = (name) => page.screenshot({ path: `${OUT}/${tag}-${name}.png` });
  const notice = page.locator('[data-notice-stack="app"] [data-notice]').filter({ has: page.locator('input') });
  const section = () => page.evaluate(() => JSON.parse(localStorage.getItem('econgen.settings.savedSettings') ?? '{}'));
  const docs = () =>
    page.evaluate(() => Object.keys(localStorage).filter((k) => /^econ-worksheet:/.test(k)).map((k) => JSON.parse(localStorage.getItem(k))));
  const paperReady = async () => {
    await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
    await page.waitForTimeout(1200);
  };
  const exportDocx = async (name) => {
    await page.getByRole('button', { name: w.export }).first().click();
    const exporter = page.getByRole('dialog');
    await exporter.getByText('.docx', { exact: true }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 60_000 }),
      exporter.getByRole('button', { name: w.doExport }).click(),
    ]);
    await download.saveAs(`${OUT}/${tag}-${name}.docx`);
    await exporter.waitFor({ state: 'detached', timeout: 15_000 });
    await page.waitForTimeout(500);
    return JSZip.loadAsync(readFileSync(`${OUT}/${tag}-${name}.docx`));
  };
  const openSetup = async (tab) => {
    await page.getByRole('button', { name: w.setup }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('tab', { name: tab }).click();
    await page.waitForTimeout(400);
    return dialog;
  };
  const home = async () => {
    await page.waitForTimeout(900); // the autosave
    await page.getByRole('navigation').getByRole('button', { name: /Econ Studio/ }).first().click();
    await page.getByRole('button', { name: w.newWorksheet }).first().waitFor();
  };

  await page.goto(URL_BASE, { waitUntil: 'load' });
  await page.getByRole('button', { name: /S5 Demand quiz 3/ }).first().click({ timeout: 60_000 });
  await paperReady();

  // A. Export, and the offer.
  const first = await exportDocx('1-quiz');
  await notice.waitFor({ timeout: 10_000 });
  const field = notice.locator('input');
  check('after an export the offer shows, its name filled in without the topic and number', (await field.inputValue()) === w.suggested, await field.inputValue());
  check('… and it blocks nothing: no dialog is open', (await page.getByRole('dialog').count()) === 0);
  await shot('1-offer');
  const before = await page.locator('#print-root').innerText();
  await field.click();
  await page.keyboard.type('S5 topic quiz');
  await page.waitForTimeout(200);
  check('typing a name stays in the box and leaves the paper alone', (await field.inputValue()) === 'S5 topic quiz' && (await page.locator('#print-root').innerText()) === before);
  await field.press('Enter');
  await page.waitForTimeout(400);
  const saved = Object.values((await section()).sets ?? {});
  check('Enter saves it under that name', saved.length === 1 && saved[0].name === 'S5 topic quiz', JSON.stringify(saved.map((s) => s.name)));
  check('… with no question in it', !(saved[0]?.stored.doc.questions?.length > 0) && !JSON.stringify(saved[0]).includes('private tuition'));
  await exportDocx('1-quiz-again');
  check('the same settings are not offered twice', (await notice.count()) === 0);

  // B. A new worksheet from it.
  await home();
  await page.getByRole('button', { name: w.newWorksheet }).first().click();
  let form = page.getByRole('dialog');
  await form.locator('[data-settings-choice]').first().waitFor();
  check('New worksheet opens on Standard while no set is the default', (await form.getByRole('radio', { name: w.standard }).getAttribute('aria-checked')) === 'true');
  await form.locator('[data-settings-choice]').nth(1).click();
  await page.waitForTimeout(700);
  const thumb = await form.locator('[data-settings-thumb]').first().evaluate((node) => ({
    text: node.firstElementChild.shadowRoot?.textContent ?? '',
    pictures: node.firstElementChild.shadowRoot?.querySelectorAll('img').length ?? 0,
  }));
  check('its preview draws the header and the watermark', /Example College|示範書院/.test(thumb.text) && thumb.pictures > 0, JSON.stringify(thumb).slice(0, 200));
  await shot('2-picker');
  const wordRow = (place) => form.locator('[data-picked-settings] [data-setting-word]').filter({ hasText: place }).first();
  const boxesOf = (place) => wordRow(place).locator('input').evaluateAll((boxes) => boxes.map((box) => box.value).join('|'));
  check('the title and the header’s topic wait to be retyped', (await boxesOf(w.title)) === 'Demand quiz|需求小測' && (await boxesOf(w.header)) === 'Quiz 3: Demand|小測三：需求');
  await form.getByLabel(w.name, { exact: true }).first().fill(`S5 Supply quiz 4 ${tag}`);
  for (const [place, en, zh] of [[w.title, 'Supply quiz', '供應小測'], [w.header, 'Quiz 4: Supply', '小測四：供應']]) {
    for (const box of await wordRow(place).locator('input').all()) await box.fill((await box.getAttribute('lang')) === 'en' ? en : zh);
  }
  await form.getByRole('button', { name: w.other }).click();
  await page.waitForTimeout(350);
  await shot('3-picker-words');
  await form.getByRole('button', { name: w.create }).click();
  await paperReady();
  await page.waitForTimeout(1500);
  const all = await docs();
  const made = all.find((d) => d.name === `S5 Supply quiz 4 ${tag}`);
  check('the new worksheet is saved, with no question copied', Boolean(made) && made.questions.length === 0, JSON.stringify(all.map((d) => d.name)));
  for (const key of FIELDS) check(`… same ${key}`, bare(made?.[key]) === bare(QUIZ[key]), `${bare(made?.[key])} ≠ ${bare(QUIZ[key])}`.slice(0, 600));
  const text = await page.locator('#print-root').innerText();
  check('the page prints the new title and topic, not the old', text.includes(w.newTitle) && text.includes(w.newHeader) && !/Demand|需求/.test(text), text.slice(0, 200));
  check('… and the watermark', (await page.locator('#print-root [data-watermark] img').count()) > 0);
  await shot('4-new-worksheet');

  // C. Export that one: the .docx agrees, and nothing is offered.
  const second = await exportDocx('2-new');
  check('exporting it offers nothing: its settings are saved already', (await notice.count()) === 0);
  const part = async (zip, name) => (await zip.file(name)?.async('string')) ?? '';
  const facts = async (zip) => {
    const body = await part(zip, 'word/document.xml');
    const headers = (await Promise.all(Object.keys(zip.files).filter((n) => /word\/header\d+\.xml/.test(n)).map((n) => part(zip, n)))).join('');
    const footers = (await Promise.all(Object.keys(zip.files).filter((n) => /word\/footer\d+\.xml/.test(n)).map((n) => part(zip, n)))).join('');
    return {
      size: body.match(/<w:pgSz [^>]*>/)?.[0],
      margins: body.match(/<w:pgMar [^>]*>/)?.[0],
      fonts: [...new Set([...body.matchAll(/w:ascii="([^"]+)"/g)].map((m) => m[1]))].sort().join(),
      school: /Example College|示範書院/.test(headers),
      watermark: (headers.match(/name="Watermark \d+"/g) ?? []).length > 0,
      pageNumber: /PAGE/.test(footers),
    };
  };
  const [a, b] = [await facts(first), await facts(second)];
  check('the two .docx share page size, margins, fonts, school header, watermark and page number', JSON.stringify(a) === JSON.stringify(b) && a.school && a.watermark && a.pageNumber, JSON.stringify({ a, b }));
  const secondWords = (await Promise.all(Object.keys(second.files).filter((n) => /word\/(document|header\d+)\.xml/.test(n)).map((n) => part(second, n)))).join('');
  check('… and the new one says the new topic only', /Supply|供應/.test(secondWords) && !/Demand|需求/.test(secondWords));

  // D. Setup → Saved settings.
  let setup = await openSetup(w.tabSaved);
  check('Setup says this worksheet already matches', (await setup.locator('[data-settings-match]').count()) === 1);
  const row = setup.locator('[data-saved-settings]').first();
  const rowName = row.getByLabel(w.name, { exact: true });
  await rowName.fill('S5 weekly quiz');
  await rowName.press('Enter');
  await row.getByLabel(w.makeDefault).check();
  await page.waitForTimeout(300);
  let state = await section();
  check('rename and default are kept', Object.values(state.sets)[0].name === 'S5 weekly quiz' && state.defaultId === Object.keys(state.sets)[0]);
  const storedBefore = JSON.stringify(Object.values(state.sets)[0].stored);

  // The paper changes; the set does not.
  await setup.getByRole('tab', { name: w.tabDocument }).click();
  const pickSpacing = (dialog, label) => dialog.getByRole('radiogroup', { name: w.spacing }).getByRole('radio', { name: label }).click();
  await pickSpacing(setup, '1.5');
  await setup.getByRole('tab', { name: w.tabSaved }).click();
  await page.waitForTimeout(400);
  check('changing the worksheet leaves the saved set alone', JSON.stringify(Object.values((await section()).sets)[0].stored) === storedBefore);
  await shot('5-setup');
  const spacing = async () => {
    await page.waitForTimeout(1300);
    return (await docs()).find((d) => d.name === `S5 Supply quiz 4 ${tag}`).lineSpacing;
  };
  check('… (the worksheet did change)', (await spacing()) === 1.5, String(await spacing()));
  await row.getByRole('button', { name: w.use }).click();
  await page.waitForTimeout(300);
  const applyWords = await row.locator('[data-setting-word] input').evaluateAll((boxes) => boxes.map((box) => box.value));
  check('applying shows this worksheet’s own words, not the old topic', applyWords.length > 0 && !applyWords.some((v) => /Demand|需求/.test(v)), JSON.stringify(applyWords));
  await shot('6-setup-apply');
  await row.getByRole('button', { name: w.apply, exact: true }).click();
  check('Apply puts the saved spacing back', (await spacing()) === 1.15);
  await setup.getByRole('button', { name: w.undo, exact: true }).click();
  check('… Undo takes it off in one step', (await spacing()) === 1.5);
  await row.getByRole('button', { name: w.update, exact: true }).click();
  await page.waitForTimeout(300);
  check('Update saves this worksheet’s settings into the set', Object.values((await section()).sets)[0].stored.doc.lineSpacing === 1.5);
  await setup.getByRole('button', { name: w.undo, exact: true }).click();
  await page.waitForTimeout(300);
  check('… Undo brings the old ones back', Object.values((await section()).sets)[0].stored.doc.lineSpacing === 1.15);
  await row.getByRole('button', { name: w.remove }).click();
  await page.waitForTimeout(300);
  check('Delete takes it away', Object.keys((await section()).sets).length === 0 && (await setup.locator('[data-saved-settings]').count()) === 0);
  await setup.getByRole('button', { name: w.undo, exact: true }).click();
  await page.waitForTimeout(300);
  state = await section();
  check('… Undo brings it back, still the default', Object.keys(state.sets).length === 1 && state.defaultId === Object.keys(state.sets)[0]);
  await page.keyboard.press('Escape');
  await setup.waitFor({ state: 'detached' });

  // E. × is remembered; the offer can be turned off and on.
  await exportDocx('3-changed');
  await notice.waitFor({ timeout: 10_000 });
  await notice.getByRole('button', { name: w.close }).click();
  await exportDocx('3-changed-again');
  check('closing the offer is a no for those settings', (await notice.count()) === 0);
  setup = await openSetup(w.tabDocument);
  await pickSpacing(setup, w.double);
  await page.keyboard.press('Escape');
  await setup.waitFor({ state: 'detached' });
  // As a PDF this time: the browser's own print, answered at once.
  await page.evaluate(() => {
    window.printed = 0;
    window.print = () => {
      window.printed += 1;
      window.dispatchEvent(new Event('afterprint'));
    };
  });
  await page.getByRole('button', { name: w.export }).first().click();
  await page.getByRole('dialog').getByText('PDF', { exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: w.printPdf }).click();
  await notice.waitFor({ timeout: 30_000 });
  check('a PDF export offers it too, once printed', (await page.evaluate(() => window.printed)) === 1);
  await notice.getByRole('button', { name: w.dontAsk }).click();
  check('Don’t ask again turns the offer off', (await section()).offer === false);
  setup = await openSetup(w.tabSaved);
  const offerSwitch = setup.getByLabel(w.offerSwitch);
  check('… and Setup shows it off, to turn back on', !(await offerSwitch.isChecked()));
  await offerSwitch.check();
  await page.waitForTimeout(200);
  check('… which works', (await section()).offer === true);

  // F. Desktop sizes: the tab and the form fit.
  const fits = (locator) => locator.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const wide = [...node.querySelectorAll('*')].filter((el) => el.scrollWidth > el.clientWidth + 1 && ['auto', 'scroll'].includes(getComputedStyle(el).overflowX) && el.tagName !== 'INPUT' && !el.closest('[data-settings-thumb]'));
    return box.left >= 0 && box.right <= innerWidth && box.top >= 0 && box.bottom <= innerHeight && wide.length === 0;
  });
  const SIZES = [[1024, 700], [1366, 768], [1512, 950], [1920, 1080]];
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(250);
    check(`Setup → Saved settings fits ${width}×${height}`, await fits(setup));
    if (width === 1024) await shot('7-setup-1024');
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.keyboard.press('Escape');
  await setup.waitFor({ state: 'detached' });
  await home();
  await page.getByRole('button', { name: w.newWorksheet }).first().click();
  form = page.getByRole('dialog');
  await form.locator('[data-settings-choice]').first().waitFor();
  check('New worksheet now starts on the default set', (await form.locator('[data-settings-choice]').nth(1).getAttribute('aria-checked')) === 'true');
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(250);
    check(`New worksheet fits ${width}×${height}`, await fits(form));
    if (width === 1024) await shot('8-picker-1024');
  }
  await form.getByRole('radio', { name: w.standard }).click();
  await page.waitForTimeout(200);
  check('Standard brings the whole form back', (await form.locator('[data-picked-settings]').count()) === 0 && (await form.locator('select').count()) >= 3);
  check('no page error', errors.length === 0, errors.join(' | '));
  await context.close();
}

try {
  const results = await Promise.allSettled(['en', 'zh-HK'].map(run));
  for (const result of results) {
    if (result.status === 'rejected') {
      failures += 1;
      console.error('FAIL  stopped:', result.reason?.message ?? result.reason);
    }
  }
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
