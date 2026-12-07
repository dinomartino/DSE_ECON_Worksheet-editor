import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { chromium } from 'playwright-core';

/**
 * Prove the watermark (k-0242) in a real browser, in English and in 繁體中文, on
 * `test-fixtures/manual/page-flow-mix.json` (three sheets): the toolbar's button with nothing
 * saved opens Settings → Watermarks; a picture (`watermark-logo.svg`, a made-up crest) and a
 * line of text are saved and named there; one click puts the last used on every sheet; the
 * arrow picks the other; one page is turned off and on again beside it; Setup → Page's
 * strength slider; Undo / Redo one step each; a reload keeps the paper's and the library's
 * state; a second, new paper gets the saved watermark in one click without importing again;
 * print shows the pictures and hides the switches; and the `.docx` the real Export dialog
 * writes (English): the picture at the head of each sheet that has it when pages differ, in
 * the running header when every page has it.
 *
 *   node scripts/watermark-verify.mjs [--out=/tmp/watermark-verify] [--url=http://localhost:3000]
 *
 * Starts `npm run dev` itself when the URL is not serving. Needs Chrome (set CHROME on Linux).
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const OUT = opt('out', '/tmp/watermark-verify');
const URL_BASE = opt('url', 'http://localhost:3000');
mkdirSync(OUT, { recursive: true });

const LOGO = new URL('../test-fixtures/manual/watermark-logo.svg', import.meta.url).pathname;
const fixtureText = readFileSync(new URL('../test-fixtures/manual/page-flow-mix.json', import.meta.url), 'utf8');
const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const document_ = JSON.parse(fixtureText);
const TITLE = 'Page flow mix';

let devServer;
if (!(await fetch(URL_BASE).then((r) => r.ok).catch(() => false))) {
  console.log(`dev server not running at ${URL_BASE} — starting one`);
  devServer = spawn('npm', ['run', 'dev'], { stdio: 'ignore' });
  const deadline = Date.now() + 60_000;
  let up = false;
  while (Date.now() < deadline && !up) {
    up = await fetch(URL_BASE).then((r) => r.ok).catch(() => false);
    if (!up) await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (!up) {
    console.error('dev server did not come up within 60s');
    devServer.kill();
    process.exit(1);
  }
}

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const WORDS = {
  en: {
    button: 'Watermark',
    choose: 'Choose a watermark',
    settings: 'Watermarks',
    addText: 'Add text',
    textLabel: 'Watermark text',
    save: 'Save',
    name: 'Name',
    school: 'Example School',
    text: 'SAMPLE',
    lastUsed: 'Used by the Watermark button',
    turnOff: 'Turn the watermark off on this page',
    turnOn: 'Turn the watermark on for this page',
    setup: /^Setup/,
    tabPage: /^Page/,
    strength: 'Strength',
    undo: /^Undo/,
    redo: /^Redo/,
    home: /Econ Studio/,
    markingScheme: 'Marking scheme',
    student: 'Student',
    newWorksheet: 'New worksheet',
    classroom: /^Classroom worksheet/,
    docName: 'Name',
    create: /Create worksheet/,
    exportButton: /Export…/,
  },
  'zh-HK': {
    button: '浮水印',
    choose: '選擇浮水印',
    settings: '浮水印',
    addText: '加入文字',
    textLabel: '浮水印文字',
    save: '儲存',
    name: '名稱',
    school: '示範學校',
    text: '樣本',
    lastUsed: '工具列「浮水印」按鈕會用這個',
    turnOff: '在此頁關閉浮水印',
    turnOn: '在此頁開啟浮水印',
    setup: /^頁面設定/,
    tabPage: /^頁面/,
    strength: '深淺',
    undo: /^復原/,
    redo: /^重做/,
    home: /Econ Studio/,
    markingScheme: '評卷參考',
    student: '學生版',
    newWorksheet: '新增工作紙',
    classroom: /^課堂工作紙/,
    docName: '名稱',
    create: /建立工作紙/,
    exportButton: /匯出…/,
  },
};

const chromePath = process.env.CHROME ?? '/opt/google/chrome/chrome';
const browser = await chromium.launch({ channel: 'chrome', ...(chromePath ? { executablePath: chromePath } : {}) });
try {
  for (const ui of ['en', 'zh-HK']) {
    const w = WORDS[ui];
    const tag = ui === 'en' ? 'en' : 'zh';
    console.log(`\n— interface: ${ui}`);
    const context = await browser.newContext({ viewport: { width: 1512, height: 1000 }, acceptDownloads: true, deviceScaleFactor: 2 });
    await context.addInitScript(
      ([version, language, indexJson, key, body]) => {
        if (!window.localStorage.getItem(key)) {
          window.localStorage.setItem('econ-worksheet-last-seen-version', version);
          window.localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: language, paper: 'en' }));
          window.localStorage.setItem('econ-worksheet-index', indexJson);
          window.localStorage.setItem(key, body);
        }
        delete window.showSaveFilePicker;
      },
      [APP_VERSION, ui, JSON.stringify([{ id: document_.id, title: TITLE, updatedAt: document_.updatedAt }]), `econ-worksheet:${document_.id}`, fixtureText],
    );
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(URL_BASE, { waitUntil: 'networkidle' });
    const settle = () => page.waitForTimeout(1300);
    const openPaper = async (title = TITLE) => {
      await page.getByRole('button', { name: new RegExp(title) }).first().click();
      await page.waitForSelector('#print-root .paper', { timeout: 30_000 });
      await page.waitForTimeout(2500);
    };
    await openPaper();

    const toolbar = page.getByTestId('watermark-button');
    const mainButton = toolbar.getByRole('button', { name: w.button, exact: true });
    /** Per sheet: the watermark picture's src prefix and opacity, or null. */
    const marks = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('#print-root .paper')].map((sheet) => {
          const img = sheet.querySelector('[data-watermark] img');
          const src = img?.getAttribute('src') ?? '';
          return img ? { src: `${src.length}:${src.slice(-24)}`, opacity: Number(img.style.opacity) } : null;
        }),
      );
    const onOff = async () => (await marks()).map(Boolean);
    const switches = () =>
      page.evaluate(() => [...document.querySelectorAll('#print-root [data-watermark-toggle]')].map((b) => b.getAttribute('data-watermark-toggle')));

    // A. Nothing saved yet: the button opens Settings → Watermarks.
    check(`[${tag}] a saved paper opens with no watermark and no page switches`, same(await onOff(), [false, false, false]) && (await switches()).length === 0);
    await mainButton.click();
    const settings = page.getByRole('dialog');
    await settings.waitFor();
    // The pane loads on demand (React.lazy): wait for it rather than count at once.
    const pane = await settings.getByTestId('watermarks-section').waitFor({ timeout: 15_000 }).then(() => true, () => false);
    check(`[${tag}] with nothing saved, the button opens Settings at Watermarks`, pane);

    // B. Save a picture and a line of text, and name the picture.
    await settings.getByTestId('watermark-file').setInputFiles(LOGO);
    await settings.getByTestId('watermark-entry').first().waitFor();
    const nameBox = settings.getByTestId('watermark-entry').first().getByLabel(w.name, { exact: true });
    await nameBox.fill(w.school);
    await nameBox.press('Enter');
    await settings.getByRole('button', { name: w.addText }).click();
    await settings.getByLabel(w.textLabel, { exact: true }).fill(w.text);
    await settings.getByRole('button', { name: w.save, exact: true }).click();
    await page.waitForTimeout(500);
    const entries = await settings.getByTestId('watermark-entry').evaluateAll((cards) =>
      cards.map((card) => ({ name: card.querySelector('input').value, text: card.textContent })),
    );
    check(`[${tag}] two saved, the newest first`, same(entries.map((e) => e.name), [w.text, w.school]), JSON.stringify(entries));
    check(`[${tag}] … the newest is the one-click button's`, entries[0].text.includes(w.lastUsed));
    await page.screenshot({ path: `${OUT}/${tag}-settings.png` });
    await page.keyboard.press('Escape');
    await settings.waitFor({ state: 'detached' });

    // C. One click: the last used on every sheet. Undo / Redo one step each.
    await mainButton.click();
    await settle();
    const textOn = await marks();
    check(`[${tag}] one click puts the watermark on every sheet`, same(textOn.map(Boolean), [true, true, true]), JSON.stringify(textOn));
    check(`[${tag}] … faint by default (15%)`, textOn.every((m) => m && Math.abs(m.opacity - 0.15) < 1e-6));
    check(`[${tag}] … and each sheet has its switch, on`, same(await switches(), ['on', 'on', 'on']));
    await page.getByRole('button', { name: w.undo }).first().click();
    await settle();
    check(`[${tag}] Undo takes it off in one step`, same(await onOff(), [false, false, false]));
    await page.getByRole('button', { name: w.redo }).first().click();
    await settle();
    check(`[${tag}] Redo puts it back`, same(await onOff(), [true, true, true]));

    // D. The arrow picks the other saved one.
    await toolbar.getByRole('button', { name: w.choose }).click();
    await page.screenshot({ path: `${OUT}/${tag}-menu.png` });
    await page.getByRole('menuitem', { name: w.school }).click();
    await settle();
    const logoOn = await marks();
    check(`[${tag}] the menu swaps the picture on every sheet`, logoOn.every((m) => m && m.src !== textOn[0].src), JSON.stringify(logoOn));
    await page.screenshot({ path: `${OUT}/${tag}-on.png` });

    // E. Page 2 off beside the page, then on again.
    await page.locator('[data-page-index="1"] [data-watermark-toggle]').scrollIntoViewIfNeeded();
    await page.getByRole('button', { name: w.turnOff }).nth(1).click();
    await settle();
    check(`[${tag}] page 2's switch takes it off that page only`, same(await onOff(), [true, false, true]), JSON.stringify(await onOff()));
    check(`[${tag}] … and the switch says so`, same(await switches(), ['on', 'off', 'on']));
    await page.screenshot({ path: `${OUT}/${tag}-page2-off.png` });
    await page.getByRole('button', { name: w.undo }).first().click();
    await settle();
    check(`[${tag}] Undo puts page 2's back`, same(await onOff(), [true, true, true]));
    await page.getByRole('button', { name: w.redo }).first().click();
    await settle();

    // F. Setup → Page: the strength slider.
    await page.getByRole('button', { name: w.setup }).first().click();
    const setup = page.getByRole('dialog');
    await setup.waitFor();
    await setup.getByRole('tab', { name: w.tabPage }).click();
    const field = setup.getByTestId('watermark-field');
    await field.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/${tag}-setup.png` });
    const slider = field.getByLabel(w.strength);
    await slider.focus();
    for (let i = 0; i < 3; i += 1) await slider.press('ArrowRight');
    await page.keyboard.press('Escape');
    await setup.waitFor({ state: 'detached' });
    await settle();
    const stronger = await marks();
    check(`[${tag}] the strength slider darkens it (15% → 30%)`, stronger.filter(Boolean).every((m) => Math.abs(m.opacity - 0.3) < 1e-6), JSON.stringify(stronger));

    // G. Print: the pictures print, the switches do not.
    await page.emulateMedia({ media: 'print' });
    const printed = await page.evaluate(() => ({
      pictures: [...document.querySelectorAll('#print-root [data-watermark] img')].filter((img) => img.getBoundingClientRect().width > 0).length,
      switches: [...document.querySelectorAll('#print-root [data-watermark-toggle]')].filter((b) => b.getBoundingClientRect().width > 0).length,
    }));
    await page.emulateMedia({ media: 'screen' });
    check(`[${tag}] in print the two pictures show and no switch does`, printed.pictures === 2 && printed.switches === 0, JSON.stringify(printed));

    const exportDocx = async (name) => {
      await page.getByRole('button', { name: w.exportButton }).first().click();
      const exporter = page.getByRole('dialog');
      await exporter.getByText('.docx', { exact: true }).click();
      await exporter.getByRole('radiogroup', { name: 'Language' }).getByTitle('English only', { exact: true }).click();
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 60_000 }),
        exporter.getByRole('button', { name: /^Export \.docx/ }).click(),
      ]);
      await download.saveAs(`${OUT}/${name}.docx`);
      const zip = await JSZip.loadAsync(readFileSync(await download.path()));
      await exporter.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => page.keyboard.press('Escape'));
      return zip;
    };
    const count = (xml) => (xml.match(/name="Watermark \d+"\/><wp:cNvGraphicFramePr>/g) ?? []).length;

    // H. The .docx (English).
    if (ui === 'en') {
      const zip = await exportDocx('watermark-page2-off-en');
      const xml = await zip.file('word/document.xml').async('string');
      const header = (await zip.file('word/header1.xml')?.async('string')) ?? '';
      const breaks = [...xml.matchAll(/w:br w:type="page"/g)].map((m) => m.index);
      const at = [...xml.matchAll(/name="Watermark \d+"\/><wp:cNvGraphicFramePr>/g)].map((m) => m.index);
      check(`[en] page 2 off: the .docx anchors two pictures in the body, none in the header`, count(xml) === 2 && count(header) === 0, `${count(xml)} / ${count(header)}`);
      check(`[en] … one on sheet 1, one on sheet 3 (after the second page break)`, breaks.length === 2 && at[0] < breaks[0] && at[1] > breaks[1], JSON.stringify({ at, breaks }));
      check(`[en] … behind the text, its 30% drawn into the picture (no Word-only transparency)`, xml.includes('behindDoc="1"') && !xml.includes('alphaModFix'));

      await page.getByRole('button', { name: w.turnOn }).first().click();
      await settle();
      const every = await exportDocx('watermark-every-page-en');
      const everyXml = await every.file('word/document.xml').async('string');
      const everyHeader = await every.file('word/header1.xml').async('string');
      const rels = await every.file('word/_rels/header1.xml.rels')?.async('string');
      check(`[en] every page on: one picture in the running header, none in the body`, count(everyHeader) === 1 && count(everyXml) === 0);
      check(`[en] … with the header's own image relationship`, Boolean(rels && /Target="media\/image\d+\.png"/.test(rels)), rels ?? 'no rels');
      await page.getByRole('button', { name: w.turnOff }).nth(1).click();
      await settle();
    }


    // K. Move and resize on the page: mouse, touch and keys; one undo step per drag; print and Word follow.
    const boxes = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('#print-root .paper')].map((sheet) => {
          const img = sheet.querySelector('[data-watermark] img');
          if (!img) return null;
          const mm = (v) => Math.round(parseFloat(v) * 100) / 100;
          return { left: mm(img.style.left), top: mm(img.style.top), width: mm(img.style.width), height: mm(img.style.height) };
        }),
      );
    const start = (await boxes())[0];
    // k-0557: a picture placed starts as large as the margins allow, in the middle of the
    // margin box (A4, 25.4 mm margins, a square crest: 159.2 mm from margin to margin).
    check(
      `[${tag}] a placed watermark starts fitted to the margins, in the middle`,
      Math.abs(start.left - 25.4) < 0.2 && Math.abs(start.width - 159.2) < 0.2 && Math.abs(start.top + start.height / 2 - 148.5) < 0.2,
      JSON.stringify(start),
    );
    await page.locator('[data-page-index="0"] [data-watermark-adjust]').click();
    await page.waitForTimeout(300);
    const adjusters = await page.locator('#print-root [data-watermark-adjuster]').count();
    check(`[${tag}] Move or resize puts a frame on each page that has the watermark`, adjusters === 2, String(adjusters));
    const frame = page.locator('[data-page-index="0"] [data-watermark-frame]');
    await frame.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/${tag}-adjusting.png` });
    const drag = async (locator, dx, dy) => {
      await locator.scrollIntoViewIfNeeded();
      const b = await locator.boundingBox();
      const x = b.x + b.width / 2;
      const y = b.y + b.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let i = 1; i <= 8; i += 1) await page.mouse.move(x + (dx * i) / 8, y + (dy * i) / 8);
      await page.mouse.up();
      await page.waitForTimeout(400);
    };
    await drag(frame, -120, 160);
    const moved = await boxes();
    check(`[${tag}] dragging the frame with the mouse moves it left and down`, moved[0].left < start.left - 20 && moved[0].top > start.top + 25 && moved[0].width === start.width, JSON.stringify({ start, now: moved[0] }));
    check(`[${tag}] … on every watermarked page alike`, same(moved[0], moved[2]));
    await drag(page.locator('[data-page-index="0"] [data-watermark-corner="se"]'), 60, 60);
    const grown = (await boxes())[0];
    check(`[${tag}] dragging a corner resizes it, keeping its shape and its top-left corner`, grown.width > moved[0].width + 10 && Math.abs(grown.width / grown.height - start.width / start.height) < 0.01 && Math.abs(grown.left - moved[0].left) < 0.2 && Math.abs(grown.top - moved[0].top) < 0.2, JSON.stringify(grown));
    await page.getByRole('button', { name: w.undo }).first().click();
    await settle();
    check(`[${tag}] Undo takes back the resize alone`, same((await boxes())[0], moved[0]), JSON.stringify((await boxes())[0]));
    await page.getByRole('button', { name: w.redo }).first().click();
    await settle();

    // Touch, as on an iPad: Chrome's touch emulation turns these into touch pointer events.
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    const tb = await frame.boundingBox();
    const tx = tb.x + tb.width / 2;
    const ty = tb.y + tb.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: tx, y: ty }] });
    for (let i = 1; i <= 8; i += 1) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: tx + 10 * i, y: ty - 6 * i }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(500);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    const touched = (await boxes())[0];
    check(`[${tag}] a finger drag moves it too (right and up)`, touched.left > grown.left + 10 && touched.top < grown.top - 6 && touched.width === grown.width, JSON.stringify({ grown, touched }));

    await frame.focus();
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(300);
    const keyed = (await boxes())[0];
    check(`[${tag}] ← moves it a step with the keyboard`, keyed.left < touched.left - 1, JSON.stringify(keyed));

    await page.emulateMedia({ media: 'print' });
    const printedFrames = await page.evaluate(() => [...document.querySelectorAll('#print-root [data-watermark-adjuster]')].filter((e) => e.getBoundingClientRect().width > 0).length);
    await page.emulateMedia({ media: 'screen' });
    check(`[${tag}] the frame and handles never print`, printedFrames === 0, String(printedFrames));
    await page.screenshot({ path: `${OUT}/${tag}-moved.png` });
    await page.locator('[data-page-index="0"] [data-watermark-adjust="done"]').click();
    await page.waitForTimeout(300);
    check(`[${tag}] Done takes the frames away`, (await page.locator('#print-root [data-watermark-adjuster]').count()) === 0);
    const placed = (await boxes())[0];

    if (ui === 'en') {
      const zip = await exportDocx('watermark-moved-en');
      const xml = await zip.file('word/document.xml').async('string');
      const pos = (axis) => Number(new RegExp(`<wp:position${axis} relativeFrom="page"><wp:posOffset>(\\d+)<`).exec(xml)?.[1] ?? NaN) / 635;
      const extent = /<wp:extent cx="(\d+)" cy="(\d+)"\/><wp:effectExtent l="0" t="0" r="0" b="0"\/><wp:wrapNone\/><wp:docPr id="\d+" name="Watermark/.exec(xml);
      const twips = (mm) => (mm * 1440) / 25.4;
      const near = (a, b) => Math.abs(a - b) < 6;
      check(
        `[en] the .docx places it where the page draws it (left, top, width)`,
        near(pos('H'), twips(placed.left)) && near(pos('V'), twips(placed.top)) && extent && near(Number(extent[1]) / 635, twips(placed.width)),
        JSON.stringify({ docx: [pos('H'), pos('V'), extent && Number(extent[1]) / 635], page: [twips(placed.left), twips(placed.top), twips(placed.width)] }),
      );
    }

    // I. Saved with the paper; the library survives a reload.
    await page.waitForTimeout(1500);
    await page.reload({ waitUntil: 'networkidle' });
    await openPaper();
    check(`[${tag}] after a reload: on, off, on`, same(await onOff(), [true, false, true]), JSON.stringify(await onOff()));
    check(`[${tag}] … and where it was moved to, at its new size`, same((await boxes())[0], placed), JSON.stringify((await boxes())[0]));

    // M. The marking scheme follows the paper: its sheets take the state their questions have on the
    // paper (page 2, Section B's Q4 and Q5, is off), at the paper's moved position and size.
    await page.getByRole('radio', { name: w.markingScheme, exact: true }).first().click();
    await page.waitForSelector('#print-root[data-answer-key] .paper', { timeout: 15_000 });
    await page.waitForTimeout(2500);
    const [, , , Q4, Q5] = document_.questions.map((q) => q.id);
    const keySheets = await page.evaluate(() =>
      [...document.querySelectorAll('#print-root[data-answer-key] .paper')].map((sheet) => {
        const img = sheet.querySelector('[data-watermark] img');
        const mm = (v) => Math.round(parseFloat(v) * 100) / 100;
        return {
          owner: sheet.querySelector('[data-question-id]')?.getAttribute('data-question-id') ?? null,
          box: img ? { left: mm(img.style.left), top: mm(img.style.top), width: mm(img.style.width), height: mm(img.style.height) } : null,
        };
      }),
    );
    let previous = true;
    const expected = keySheets.map((sheet) => (previous = sheet.owner ? ![Q4, Q5].includes(sheet.owner) : previous));
    check(`[${tag}] the marking scheme's pages follow the paper's (${keySheets.length} pages)`, keySheets.length > 0 && same(keySheets.map((sheet) => Boolean(sheet.box)), expected), JSON.stringify({ keySheets: keySheets.map((k) => [k.owner, Boolean(k.box)]), expected }));
    check(`[${tag}] … at the paper's position and size`, keySheets.filter((sheet) => sheet.box).every((sheet) => same(sheet.box, placed)), JSON.stringify(keySheets.map((sheet) => sheet.box)));
    check(`[${tag}] … and no switches or frames on the key`, (await page.locator('#print-root [data-watermark-toggle], #print-root [data-watermark-adjuster]').count()) === 0);
    await page.locator('#print-root[data-answer-key] .paper [data-watermark]').first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/${tag}-marking-scheme.png` });
    if (ui === 'en') {
      await page.getByRole('button', { name: w.exportButton }).first().click();
      const exporter = page.getByRole('dialog');
      await exporter.getByText('.docx', { exact: true }).click();
      await exporter.getByRole('radiogroup', { name: 'What to export' }).getByText('Answer key', { exact: true }).click();
      await exporter.getByRole('radiogroup', { name: 'Language' }).getByTitle('English only', { exact: true }).click();
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 60_000 }),
        exporter.getByRole('button', { name: /^Export / }).click(),
      ]);
      await download.saveAs(`${OUT}/watermark-marking-scheme-en.docx`);
      const zip = await JSZip.loadAsync(readFileSync(await download.path()));
      await exporter.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => page.keyboard.press('Escape'));
      const xml = await zip.file('word/document.xml').async('string');
      const header = (await zip.file('word/header1.xml')?.async('string')) ?? '';
      const marked = expected.filter(Boolean).length;
      check(`[en] the marking scheme's .docx anchors the picture on its pages that have it, none in the header`, count(xml) >= 1 && count(xml) <= marked && count(header) === 0, `${count(xml)} of ${marked} / header ${count(header)}`);
      check(`[en] … behind the text, faint, at the paper's position`, xml.includes('behindDoc="1"') && !xml.includes('alphaModFix') && xml.includes(`<wp:posOffset>${Math.round((placed.left * 1440) / 25.4) * 635}`) || Math.abs(Number(/<wp:positionH relativeFrom="page"><wp:posOffset>(\d+)</.exec(xml)?.[1]) / 635 - (placed.left * 1440) / 25.4) < 6, /<wp:positionH relativeFrom="page"><wp:posOffset>(\d+)</.exec(xml)?.[1]);
    }
    await page.getByRole('radio', { name: w.student, exact: true }).first().click();
    await page.waitForSelector('#print-root .paper [data-watermark]', { timeout: 15_000 });
    await settle();
    // Page 1 off on the paper (Q1–Q3 start there): the key's page with Q1 goes without too.
    await page.locator('[data-page-index="0"] [data-watermark-toggle]').click();
    await settle();
    await page.getByRole('radio', { name: w.markingScheme, exact: true }).first().click();
    await page.waitForSelector('#print-root[data-answer-key] .paper', { timeout: 15_000 });
    await page.waitForTimeout(2500);
    const keyOff = await page.evaluate(() =>
      [...document.querySelectorAll('#print-root[data-answer-key] .paper')].map((sheet) => [
        sheet.querySelector('[data-question-id]')?.getAttribute('data-question-id') ?? null,
        Boolean(sheet.querySelector('[data-watermark]')),
      ]),
    );
    const [Q1] = document_.questions.map((q) => q.id);
    check(`[${tag}] … and when the paper's page 1 goes without, so does the key's page holding Q1`, keyOff.length > 0 && keyOff.every(([owner, on]) => (owner === Q1 ? !on : true)) && keyOff.some(([owner]) => owner === Q1), JSON.stringify(keyOff));
    await page.getByRole('radio', { name: w.student, exact: true }).first().click();
    await page.waitForSelector('#print-root .paper', { timeout: 15_000 });
    await settle();
    await page.locator('[data-page-index="0"] [data-watermark-toggle]').click();
    await settle();

    // L0. Center: from the page (beside Done) and from Setup; keeps the size, centres on the page.
    {
      const pageBox = await page.evaluate(() => {
        const sheet = document.querySelector('#print-root .paper');
        const r = sheet.getBoundingClientRect();
        const i = sheet.querySelector('[data-watermark] img').getBoundingClientRect();
        return { dx: (i.left + i.width / 2 - (r.left + r.width / 2)) / r.width, dy: (i.top + i.height / 2 - (r.top + r.height / 2)) / r.height };
      });
      check(`[${tag}] before Center the watermark sits off the page's middle`, Math.abs(pageBox.dx) > 0.02 || Math.abs(pageBox.dy) > 0.02, JSON.stringify(pageBox));
    }
    const beforeCenter = (await boxes())[0];
    await page.locator('[data-page-index="0"] [data-watermark-adjust]').click();
    await page.waitForTimeout(300);
    const centerChip = page.locator('[data-page-index="0"] [data-watermark-center]');
    check(`[${tag}] Center shows beside Done while adjusting`, (await centerChip.count()) === 1);
    check(`[${tag}] … and Auto beside it, the size being the teacher's now`, (await page.locator('[data-page-index="0"] [data-watermark-fit]').count()) === 1);
    await page.locator('[data-page-index="0"] [data-watermark-fit]').hover();
    await page.screenshot({ path: `${OUT}/${tag}-adjusting-auto.png` });
    await centerChip.click();
    await settle();
    const centred = await page.evaluate(() =>
      [...document.querySelectorAll('#print-root .paper')].map((sheet) => {
        const img = sheet.querySelector('[data-watermark] img');
        if (!img) return null;
        const r = sheet.getBoundingClientRect();
        const i = img.getBoundingClientRect();
        return { dx: (i.left + i.width / 2 - (r.left + r.width / 2)) / r.width, dy: (i.top + i.height / 2 - (r.top + r.height / 2)) / r.height, width: i.width / r.width };
      }),
    );
    check(`[${tag}] Center puts it in the middle of every watermarked page`, centred.filter(Boolean).length === 2 && centred.filter(Boolean).every((c) => Math.abs(c.dx) < 0.002 && Math.abs(c.dy) < 0.002), JSON.stringify(centred));
    check(`[${tag}] … at the size the teacher set`, Math.abs((await boxes())[0].width - beforeCenter.width) < 0.2, JSON.stringify({ beforeCenter, now: (await boxes())[0] }));
    if (ui === 'en') {
      const zip = await exportDocx('watermark-centered-en');
      const xml = await zip.file('word/document.xml').async('string');
      const at = (axis) => Number(new RegExp(`<wp:position${axis} relativeFrom="page"><wp:posOffset>(\\d+)<`).exec(xml)?.[1] ?? NaN) / 635;
      const extent = /<wp:extent cx="(\d+)" cy="(\d+)"/.exec(xml);
      const pg = /<w:pgSz w:w="(\d+)" w:h="(\d+)"/.exec(xml);
      check(
        `[en] the .docx centres it on the page too, at the same size`,
        Boolean(extent && pg) && Math.abs(at('H') + Number(extent[1]) / 1270 - Number(pg[1]) / 2) < 8 && Math.abs(at('V') + Number(extent[2]) / 1270 - Number(pg[2]) / 2) < 8,
        JSON.stringify({ h: at('H'), v: at('V'), extent: extent?.slice(1), pg: pg?.slice(1) }),
      );
    }
    await page.getByRole('button', { name: w.undo }).first().click();
    await settle();
    const undone = (await boxes())[0];
    check(`[${tag}] Undo takes Center back in one step`, Math.abs(undone.left - beforeCenter.left) < 0.2 && Math.abs(undone.top - beforeCenter.top) < 0.2, JSON.stringify({ beforeCenter, undone }));

    // L. Setup → Page → Auto (k-0557, renamed k-0565).
    await page.getByRole('button', { name: w.setup }).first().click();
    const resetDialog = page.getByRole('dialog');
    await resetDialog.waitFor();
    await resetDialog.getByRole('tab', { name: w.tabPage }).click();
    const reset = resetDialog.getByTestId('watermark-fit');
    await reset.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/${tag}-setup-fit.png` });
    const setupCenter = resetDialog.getByTestId('watermark-center');
    check(`[${tag}] Setup offers Center while it is off the middle`, (await setupCenter.count()) === 1);
    await setupCenter.click();
    await page.waitForTimeout(300);
    check(`[${tag}] … and hides it once it is centred (Auto stays: the size is the teacher's)`, (await resetDialog.getByTestId('watermark-center').count()) === 0 && (await resetDialog.getByTestId('watermark-fit').count()) === 1);
    await reset.click();
    await page.waitForTimeout(300);
    check(`[${tag}] … Auto is offered once it was resized, and hides once used`, (await resetDialog.getByTestId('watermark-fit').count()) === 0);
    await page.keyboard.press('Escape');
    await resetDialog.waitFor({ state: 'detached' });
    await settle();
    const back = (await boxes())[0];
    check(`[${tag}] Auto puts it back as large as fits, in the middle`, Math.abs(back.left - start.left) < 0.2 && Math.abs(back.top - start.top) < 0.2 && Math.abs(back.width - start.width) < 0.2, JSON.stringify({ start, back }));

    // J. A new paper: one click, no importing again.
    await page.getByRole('link', { name: w.home }).or(page.getByRole('button', { name: w.home })).first().click();
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: w.newWorksheet, exact: true }).click();
    const form = page.getByRole('dialog');
    await form.getByRole('radio', { name: w.classroom }).click();
    await form.getByLabel(w.docName, { exact: true }).fill('Second paper');
    await page.getByRole('button', { name: w.create }).click();
    await page.waitForSelector('#print-root .paper', { timeout: 15_000 });
    await settle();
    check(`[${tag}] a new paper starts without a watermark`, (await onOff()).every((on) => !on));
    await mainButton.click();
    await settle();
    const second = await marks();
    check(`[${tag}] … and one click gives it the last used (the school's), no import`, second.length > 0 && second.every((m) => m && m.src === logoOn[0].src), JSON.stringify(second));
    await page.screenshot({ path: `${OUT}/${tag}-second-paper.png` });

    check(`[${tag}] no page errors`, errors.length === 0, errors.join(' | '));
    await context.close();
  }
  console.log(failures === 0 ? `\nall checks passed; shots in ${OUT}` : `\n${failures} check(s) FAILED`);
} finally {
  await browser.close();
  devServer?.kill();
}
process.exit(failures === 0 ? 0 : 1);
