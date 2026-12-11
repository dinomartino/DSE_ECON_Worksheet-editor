import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

/**
 * Balance answer key (k-0802) in a browser, on the MacBook (English and 中文), iPad, iPad Split
 * View and iPhone sizes: Setup → Worksheet's Answer key spread (Mac) or ⌘K's search (the
 * others) opens the preview; counts now → after, the questions that move, the ones held and
 * why; Try another arrangement; Apply = one commit (the dialog's Undo and one ⌘Z each put it
 * all back); the explanation's unsure label is listed with Show and ✦ Regenerate explanation,
 * which opens the ✦ Write chat on the question with New explanation ringed (k-0827 step 5; nothing sent). No AI is reached.
 *
 *   npm run dev -- -p 3282
 *   node scripts/balance-key-verify.mjs [--url=http://localhost:3282] [--out=/tmp/balance]
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const APP = opt('url', 'http://localhost:3282');
const OUT = opt('out', '/tmp/balance');
mkdirSync(OUT, { recursive: true });

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const corpus = JSON.parse(readFileSync(join(ROOT, 'src/test/corpus/v1-published.json'), 'utf8'));
const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
const PROVIDER_HOSTS = ['generativelanguage.googleapis.com', 'api.anthropic.com', 'api.openai.com', 'api.deepseek.com', 'dashscope.aliyuncs.com', 'open.bigmodel.cn'];

const t = (en, zh) => ({ en: [{ text: en }], zh: zh ? [{ text: zh }] : [] });
const WORDS4 = [['Price rises', '價格上升'], ['Price falls', '價格下降'], ['Supply rises', '供應上升'], ['Demand falls', '需求下降']];
const mcq = (id, answerIndex, extra = {}, options = WORDS4) => ({
  id,
  type: 'mcq',
  marks: 1,
  blocks: [{ kind: 'paragraph', id: `${id}-stem`, text: t(`Question ${id}: which of the following is correct?`, `第 ${id} 題：下列哪項正確？`) }],
  options: options.map((o, n) => ({ id: `${id}-o${n}`, text: t(...o) })),
  answerIndex,
  ...extra,
});

/** Twelve MC keyed D 8 · A 2 · B 1 · C 1; q1 explained with labels; q5 a ladder, q6 numbers in order. */
function fixture() {
  const doc = structuredClone(corpus);
  doc.id = 'balance-verify';
  doc.title = t('Balance verify');
  const keys = [3, 3, 3, 0, 3, 3, 1, 3, 3, 2, 3, 0];
  doc.questions = keys.map((key, i) => {
    const id = `q${i + 1}`;
    if (id === 'q1') {
      return mcq(id, key, {
        explanation: t('D is correct: the price rises. Prices at points A, B and C are lower.', '答案是D：價格上升。A點、B點及C點的價格較低。'),
        options: WORDS4.map((o, n) => ({ id: `q1-o${n}`, text: t(...o), rationale: t(n === 3 ? 'Correct, unlike A.' : 'Wrong.', '') })),
      });
    }
    if (id === 'q5') {
      return mcq(id, key, { statements: [t('one', '一'), t('two', '二'), t('three', '三')] }, [['(1) and (2) only', '只有 (1) 及 (2)'], ['(1) and (3) only', '只有 (1) 及 (3)'], ['(2) and (3) only', '只有 (2) 及 (3)'], ['(1), (2) and (3)', '(1)、(2) 及 (3)']]);
    }
    if (id === 'q6') return mcq(id, key, {}, [['$5', '$5'], ['$10', '$10'], ['$15', '$15'], ['$20', '$20']]);
    return mcq(id, key);
  });
  const layout = doc.flow.filter((item) => item.type !== 'question');
  doc.flow = [layout[0], ...doc.questions.map((q) => ({ type: 'question', id: q.id })), ...layout.slice(1)];
  return doc;
}
const DOC = fixture();

const DEVICES = {
  mac: { viewport: { width: 1440, height: 900 }, touch: false, ui: 'en' },
  zh: { viewport: { width: 1440, height: 900 }, touch: false, ui: 'zh-HK' },
  ipad: { viewport: { width: 1024, height: 1366 }, touch: true, ui: 'en' },
  split: { viewport: { width: 678, height: 1024 }, touch: true, ui: 'en' },
  iphone: { viewport: { width: 390, height: 844 }, touch: true, mobile: true, ui: 'en' },
};
const W = {
  en: {
    setup: /^Setup$/, open: 'Balance answer key…', search: 'Search commands', command: 'Balance answer key',
    now: 'Now: A 2 · B 1 · C 1 · D 8', after: 'After: A 3 · B 3 · C 3 · D 3', ladder: 'Q5: statement options', numbers: 'Q6: numbers in order',
    apply: /^Move \d+ questions?$/, another: 'Try another arrangement', undo: 'Undo', done: 'Done', even: 'Already as even', regen: '✦ Regenerate explanation', review: /explanations? needs? a look/,
  },
  'zh-HK': {
    setup: /^頁面設定$/, open: '平均答案分佈…', search: '搜尋指令', command: '平均答案分佈',
    now: '現時：A 2 · B 1 · C 1 · D 8', after: '調動後：A 3 · B 3 · C 3 · D 3', ladder: '第 5 題：「只有 (1) 及 (2)」', numbers: '第 6 題：數字按次序排列',
    apply: /^調動 \d+ 題$/, another: '換一種排法', undo: '復原', done: '完成', even: '分佈已盡量平均', regen: '✦ 重寫解釋', review: /題的解釋需要檢查/,
  },
};

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? '  ok  ' : '  FAIL'} ${name}${ok || !detail ? '' : ` — ${detail}`}`);
};

const browser = await chromium.launch({ channel: 'chrome' });

async function open(device) {
  const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 2, hasTouch: device.touch, isMobile: Boolean(device.mobile) });
  context.setDefaultTimeout(20_000);
  await context.addInitScript(
    ([ui, index, key, body, version]) => {
      if (sessionStorage.getItem('balance-seeded')) return;
      sessionStorage.setItem('balance-seeded', '1');
      localStorage.clear();
      localStorage.setItem('econ-worksheet-last-seen-version', version);
      localStorage.setItem('econ-worksheet-index', index);
      localStorage.setItem(key, body);
      localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: 'both' }));
      localStorage.setItem('econgen.settings.pastPapers', JSON.stringify({ v: 1, mode: 'custom', url: 'http://localhost:1/' }));
    },
    [device.ui, JSON.stringify([{ id: DOC.id, title: 'Balance verify', updatedAt: DOC.updatedAt }]), `econ-worksheet:${DOC.id}`, JSON.stringify(DOC), VERSION],
  );
  const leaks = [];
  await context.route((url) => PROVIDER_HOSTS.includes(url.hostname), (r) => {
    leaks.push(r.request().url());
    return r.fulfill({ status: 599, body: 'blocked' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(APP, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.getByRole('button', { name: /Balance verify/ }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  return { context, page, errors, leaks };
}

async function press(locator, touch) {
  await locator.scrollIntoViewIfNeeded();
  if (touch) await locator.tap();
  else await locator.click();
}

try {
  for (const [name, device] of Object.entries(DEVICES)) {
    const w = W[device.ui];
    const L = `[${name}]`;
    const { context, page, errors, leaks } = await open(device);
    const shot = (step) => page.screenshot({ path: join(OUT, `${name}-${step}.png`) });
    const dialog = page.locator('[data-testid="balance-key"]');
    const viaSetup = !device.touch;

    const openDialog = async () => {
      if (viaSetup) {
        await press(page.getByRole('button', { name: w.setup }).first(), device.touch);
        await page.getByTestId('balance-open').waitFor();
        await press(page.getByTestId('balance-open'), device.touch);
      } else {
        await press(page.getByRole('button', { name: w.search }).filter({ visible: true }).first(), device.touch);
        await page.getByPlaceholder(/./).filter({ visible: true }).last().fill(w.command);
        await page.waitForTimeout(300);
        await page.keyboard.press('Enter');
      }
      await dialog.waitFor();
      await page.waitForTimeout(300);
    };
    const closeAll = async () => {
      for (let i = 0; i < 3 && (await page.locator('[role="dialog"]').count()) > 0; i++) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(250);
      }
    };
    const fits = async () => {
      const box = await page.locator('[role="dialog"]').filter({ has: dialog }).first().boundingBox();
      return Boolean(box) && box.x >= 0 && box.x + box.width <= device.viewport.width + 1;
    };
    const ariaOf = (id) => page.getByTestId(id).getAttribute('aria-label');

    try {
      // 1. The door and the preview.
      if (viaSetup) {
        await press(page.getByRole('button', { name: w.setup }).first(), device.touch);
        const spread = page.getByTestId('balance-spread');
        await spread.waitFor();
        check(`${L} 1 Setup → Worksheet shows the spread now`, (await spread.innerText()).includes(w.now.split(/: |：/)[1]), await spread.innerText());
        await shot('1-setup');
        await closeAll();
      }
      await openDialog();
      check(`${L} 1 the preview opens (${viaSetup ? 'Setup' : '⌘K search'})`, (await dialog.getAttribute('data-step')) === 'preview');
      check(`${L} 1 counts now → after`, (await ariaOf('balance-before')) === w.now && (await ariaOf('balance-after')) === w.after, `${await ariaOf('balance-before')} / ${await ariaOf('balance-after')}`);
      const heldText = await page.getByTestId('balance-held').innerText();
      check(`${L} 1 held questions and why`, heldText.includes(w.ladder) && heldText.includes(w.numbers), heldText);
      check(`${L} 1 the dialog fits the screen`, await fits());

      // 2. Try another arrangement until q1 (the explained one) is among the moves.
      for (let i = 0; i < 12 && (await page.locator('[data-testid="balance-move"][data-question="q1"]').count()) === 0; i++) {
        await press(page.getByTestId('balance-another'), device.touch);
        await page.waitForTimeout(150);
      }
      const q1Row = page.locator('[data-testid="balance-move"][data-question="q1"]');
      check(`${L} 2 Try another arrangement reaches a plan that moves Q1`, (await q1Row.count()) === 1);
      check(`${L} 2 its row says the explanation letters and the unsure label`, /letter|字母/.test(await q1Row.innerText()), await q1Row.innerText());
      check(`${L} 2 another arrangement is just as even`, (await ariaOf('balance-after')) === w.after);
      await shot('2-preview');

      // 3. Apply: one commit, done step with the review row.
      await press(page.getByRole('button', { name: w.apply }), device.touch);
      await page.waitForTimeout(400);
      check(`${L} 3 Apply lands, the dialog says so`, (await dialog.getAttribute('data-step')) === 'done');
      const reviewRow = page.locator('[data-testid="balance-review-row"][data-question="q1"]');
      check(`${L} 3 Q1's unsure labels are listed with ✦ Regenerate explanation`, (await reviewRow.count()) === 1 && (await reviewRow.getByTestId('balance-regenerate').count()) === 1, (await reviewRow.count()) ? await reviewRow.innerText() : 'no row');
      check(`${L} 3 the done step fits the screen`, await fits());
      await shot('3-done');

      // 4. The dialog's Undo: back to the very same preview.
      await press(page.getByTestId('balance-undo'), device.touch);
      await page.waitForTimeout(400);
      check(`${L} 4 Undo puts it all back`, (await dialog.getAttribute('data-step')) === 'preview' && (await ariaOf('balance-before')) === w.now);

      // 5. Apply, Done, reopen: already even. Then one ⌘Z: the old spread again.
      await press(page.getByRole('button', { name: w.apply }), device.touch);
      await page.waitForTimeout(300);
      await press(page.getByRole('button', { name: w.done, exact: true }).filter({ visible: true }).last(), device.touch);
      await page.waitForTimeout(400);
      await closeAll();
      const notice = page.getByText(w.review).filter({ visible: true });
      check(`${L} 5 after Done, the explanations to check stay listed in a notice`, (await notice.count()) > 0);
      await shot('5-notice');
      await openDialog();
      check(`${L} 5 reopened: the paper is even now`, (await ariaOf('balance-before')) === w.after.replace(/^After|^調動後/, w.now.startsWith('Now') ? 'Now' : '現時') && (await dialog.innerText()).includes(w.even));
      await closeAll();
      await page.locator('#print-root').click({ position: { x: 5, y: 5 } }).catch(() => {});
      await page.keyboard.press('ControlOrMeta+z');
      await page.waitForTimeout(500);
      await openDialog();
      check(`${L} 5 one ⌘Z undoes every move`, (await ariaOf('balance-before')) === w.now, await ariaOf('balance-before'));

      // 6. ✦ Regenerate explanation from the review row: the ✦ Write chat on that question, New explanation armed, nothing sent.
      for (let i = 0; i < 12 && (await page.locator('[data-testid="balance-move"][data-question="q1"]').count()) === 0; i++) {
        await press(page.getByTestId('balance-another'), device.touch);
        await page.waitForTimeout(150);
      }
      await press(page.getByRole('button', { name: w.apply }), device.touch);
      await page.waitForTimeout(300);
      await press(page.locator('[data-testid="balance-review-row"][data-question="q1"]').getByTestId('balance-regenerate'), device.touch);
      await page.waitForTimeout(700);
      // k-0827 step 5: the ✦ Write chat opens on the question with New explanation ringed; one press (not made here) would send.
      const strip = page.locator('[data-side-panel-place="strip"] > div > button').first();
      if (await strip.isVisible().catch(() => false)) {
        await press(strip, device.touch);
        await page.waitForTimeout(400);
      }
      const armed = page.locator('aside [data-write-panel]:has([data-question-target="q1"]) [data-quick="explanation"][data-quick-armed]');
      await armed.waitFor({ timeout: 8000 }).catch(() => {});
      check(`${L} 6 ✦ Regenerate explanation opens the ✦ Write chat on the question, New explanation ringed, no dialog`, (await armed.count()) === 1 && (await dialog.count()) === 0);
      check(`${L} 6 nothing was sent: no AI turn, no AI bar`, (await page.locator('[data-turn="ai"]').count()) === 0 && (await page.getByRole('status', { name: 'AI' }).count()) === 0);
      await shot('6-regenerate');
      await closeAll();
    } catch (error) {
      await shot('error').catch(() => {});
      check(`${L} ran to the end`, false, String(error.message).split('\n').slice(0, 3).join(' / '));
    }
    check(`${L} no AI provider reached`, leaks.length === 0, leaks.join(', '));
    check(`${L} no page errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
    await context.close();
  }
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed; screenshots in ${OUT}`);
process.exit(failed.length ? 1 : 0);
