import { mkdirSync } from 'node:fs';
import { chromium, webkit } from 'playwright-core';

/**
 * HKEAA's targets on a new mock (k-1214), walked in Chrome:
 *
 *   node scripts/exam-targets-verify.mjs [--zh] [--webkit] [--port=3000] [--out=/tmp/exam-targets]
 *
 * At a MacBook and an iPad-landscape window: a new Paper 1 opens at 45 MCQ / 45 marks / 60 min and
 * a new Paper 2 at 44 / 60 / 16 = 120 marks / 150 min; Setup shows the progress without a warning;
 * two 16-mark electives read 16 of 16; a target changed in Setup, one cleared there and one
 * cleared on Section A's heading stay that way after a reload; no target is on the printed page.
 */
const args = process.argv.slice(2);
const zh = args.includes('--zh');
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const URL = `http://localhost:${opt('port', '3000')}`;
const OUT = opt('out', '/tmp/exam-targets');
mkdirSync(OUT, { recursive: true });
const W = zh
  ? { create: /^建立工作紙$/, newWs: '新增工作紙', name: '名稱', paper1: /^Paper 1 Mock · MCQ/, paper2: /^Paper 2 Mock/, hint: '關閉提示', progress: '目標進度', marks: '總分', time: '時間', section: '目標分數', a: '甲部', c: '丙部', whole: '全卷', unit: '分', anyOf: '（2 選 1）', chip: /^試卷摘要/, setup: '頁面設定', plan: /試卷規劃/ }
  : { create: /^Create worksheet$/, newWs: 'New worksheet', name: 'Name', paper1: /^Paper 1 mock/, paper2: /^Paper 2 mock/, hint: 'Dismiss hint', progress: 'Progress to the target', marks: 'Marks', time: 'Time', section: 'Target marks', a: 'Section A', c: 'Section C', whole: 'Whole paper', unit: 'marks', anyOf: '(any 1 of 2)', chip: /^Paper summary/, setup: 'Setup', plan: /Paper plan/ };
const SIZES = [{ tag: 'mac', width: 1440, height: 900 }, { tag: 'ipad', width: 1180, height: 820 }];

const failures = [];
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
};
const squash = (s) => s.replace(/\s+/g, ' ').trim();

const browser = args.includes('--webkit') ? await webkit.launch() : await chromium.launch({ channel: 'chrome' });
await Promise.all(
  SIZES.map(async (size) => {
    const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 2 });
    if (zh) await context.addInitScript(() => localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: 'zh-HK', paper: 'zh' })));
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    page.on('pageerror', (e) => check(false, `${size.tag}: page error ${e.message}`));
    const shot = (name) => page.screenshot({ path: `${OUT}/${zh ? 'zh' : 'en'}-${size.tag}-${name}.png` });
    const stored = (name) =>
      page.evaluate((wanted) => {
        for (const key of Object.keys(localStorage)) {
          if (!key.startsWith('econ-worksheet:')) continue;
          const doc = JSON.parse(localStorage.getItem(key));
          if (doc.name === wanted) return doc;
        }
        return null;
      }, name);
    const settle = () => page.waitForTimeout(1800); // autosave waits 1.2 s
    const paperUp = async () => {
      await page.locator('#print-root .paper').first().waitFor();
      const hint = page.getByRole('button', { name: W.hint });
      if (await hint.count()) await hint.first().click();
    };
    const make = async (kind, name) => {
      await page.goto(URL, { waitUntil: 'load' });
      await page.getByRole('button', { name: W.newWs, exact: true }).first().click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('radio', { name: kind }).click();
      await dialog.getByLabel(W.name, { exact: true }).fill(name);
      await page.getByRole('button', { name: W.create }).click();
      await paperUp();
      await settle();
    };
    const reopen = async (name) => {
      await page.goto(URL, { waitUntil: 'load' });
      await page.getByRole('button', { name: new RegExp(name) }).first().click();
      await paperUp();
    };
    const openPlan = async () => {
      // The summary chip opens the tab at once; a narrow window hides it, so go through Setup.
      const chip = page.getByRole('button', { name: W.chip });
      if (await chip.isVisible()) await chip.click();
      else {
        await page.getByRole('button', { name: W.setup, exact: true }).first().click();
        await page.getByRole('dialog').locator('button').filter({ hasText: W.plan }).click();
      }
      const group = page.getByRole('group', { name: W.progress });
      await group.waitFor();
      return { group, dialog: page.getByRole('dialog') };
    };
    const t = (what) => `${size.tag}: ${what}`;

    // Paper 1.
    await make(W.paper1, 'Targets P1');
    const p1 = await stored('Targets P1');
    check(JSON.stringify(p1.target) === JSON.stringify({ marks: 45, minutes: 60, counts: { mcq: 45 } }), t('a new Paper 1 aims at 45 MCQ, 45 marks, 60 min'));
    check(p1.schemaVersion === 1, t('Paper 1 is saved at version 1'));
    let plan = await openPlan();
    let text = squash(await plan.group.innerText());
    check(text.includes('MCQ 1 / 45') && text.includes(`${W.whole} 1 / 45 ${W.unit}`), t(`Paper 1 progress: ${text}`));
    check((await plan.group.locator('.text-warn-ink').count()) === 0, t('an unfinished Paper 1 has no warning'));
    await plan.group.scrollIntoViewIfNeeded();
    await shot('paper1-setup');

    // Paper 2.
    await make(W.paper2, 'Targets P2');
    const p2 = await stored('Targets P2');
    const sections = (doc) => doc.layout.filter((e) => e.kind === 'section').map((e) => [e.targetMarks ?? null, e.answerCount ?? null]);
    check(p2.target.marks === 120 && p2.target.minutes === 150, t('a new Paper 2 aims at 120 marks, 150 min'));
    check(JSON.stringify(sections(p2)) === '[[44,null],[60,null],[16,1]]', t(`Paper 2 sections ${JSON.stringify(sections(p2))}`));
    check(p2.schemaVersion === 1, t('Paper 2 is saved at version 1'));
    const printed = squash(await page.locator('#print-root').innerText());
    check(!/\b(44|60|120)\s*(marks|分)/.test(printed), t('no target is printed on the paper'));
    plan = await openPlan();
    text = squash(await plan.group.innerText());
    check(text.includes(`${W.a} 6 / 44`) && text.includes(`${W.c} 0 / 16`) && text.includes(`${W.whole} 6 / 120`), t(`Paper 2 progress: ${text}`));
    check((await plan.group.locator('.text-warn-ink').count()) === 0, t('an unfinished Paper 2 has no warning'));
    await plan.group.scrollIntoViewIfNeeded();
    await shot('paper2-setup');

    // Two 16-mark electives in Section C, written into the saved file.
    await page.evaluate((id) => {
      const key = `econ-worksheet:${id}`;
      const doc = JSON.parse(localStorage.getItem(key));
      const sample = doc.questions[0];
      const made = ['ea', 'eb'].map((q) => ({
        ...structuredClone(sample), id: q, blocks: sample.blocks.map((b, i) => ({ ...b, id: `${q}b${i}` })),
        parts: [{ ...structuredClone(sample.parts[0]), id: `${q}p`, blocks: sample.parts[0].blocks.map((b, i) => ({ ...b, id: `${q}pb${i}` })), marks: 16 }],
      }));
      doc.questions.push(...made);
      doc.flow.splice(-1, 0, ...made.map((q) => ({ type: 'question', id: q.id })));
      localStorage.setItem(key, JSON.stringify(doc));
    }, p2.id);
    await reopen('Targets P2');
    plan = await openPlan();
    text = squash(await plan.group.innerText());
    check(text.includes(`${W.c} 16 / 16 ${W.unit} ${W.anyOf}`) && text.includes(`${W.whole} 22 / 120`), t(`two electives: ${text}`));
    await plan.group.scrollIntoViewIfNeeded();
    await shot('paper2-electives');

    // Change the paper's marks, clear its time; clear Section A's own on its heading.
    await plan.dialog.getByLabel(W.marks, { exact: true }).fill('100');
    await plan.dialog.getByRole('spinbutton', { name: new RegExp(`^${W.time}`) }).fill('');
    await page.keyboard.press('Escape');
    await settle();
    await page.locator('#print-root [data-flow-id]').filter({ hasText: W.a }).first().click({ position: { x: 6, y: 6 } }); // the words, not the + in the middle
    const field = page.getByLabel(W.section, { exact: true });
    await field.waitFor();
    check((await field.inputValue()) === '44', t("Section A's heading panel shows 44"));
    await shot('section-panel');
    await field.fill('');
    await settle();
    await reopen('Targets P2');
    const after = await stored('Targets P2');
    check(JSON.stringify(after.target) === '{"marks":100}', t(`after reload the paper's target is ${JSON.stringify(after.target)}`));
    check(JSON.stringify(sections(after)) === '[[null,null],[60,null],[16,1]]', t(`after reload the sections are ${JSON.stringify(sections(after))}`));
    plan = await openPlan();
    text = squash(await plan.group.innerText());
    check(text.includes(`${W.whole} 22 / 100`) && !text.includes(W.a), t(`after reload: ${text}`));
    await context.close();
  }),
);
await browser.close();
console.log(failures.length ? `\n${failures.length} failed` : '\nall checks pass');
process.exit(failures.length ? 1 : 0);
