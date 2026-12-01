import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

/**
 * k-0664: the editor's 題庫 tab shows its 題型 select straight away (no Topic chosen, a section,
 * an MCQ topic), grouped by kind, each 題型 taking only its own kind. Same seed as k-0651.
 *
 *   npx next dev -p 3664 &
 *   node scripts/bank-tab-pattern-verify.mjs --url=http://localhost:3664 --out=/tmp/bank-tab-pattern-verify [--only=map]
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const APP = opt('url', 'http://localhost:3000');
const OUT = opt('out', '/tmp/bank-tab-pattern-verify');
const ONLY = opt('only', '');
mkdirSync(OUT, { recursive: true });

const results = [];
async function check(name, fn) {
  if (ONLY && !ONLY.split(',').some((only) => name.startsWith(only))) return;
  try {
    const detail = await fn();
    results.push({ ok: true, name });
    console.log(`  ok   ${name}${detail ? ` — ${detail}` : ''}`);
  } catch (e) {
    results.push({ ok: false, name });
    console.log(`  FAIL ${name} — ${e.message.split('\n')[0]}`);
  }
}
const expect = (cond, message) => {
  if (!cond) throw new Error(message);
};

// ---- seed ----

const runs = (text) => (text ? [{ text }] : []);
const bi = (en, zh = '') => ({ en: runs(en), zh: runs(zh) });
let seq = 0;
const nid = (p = 'pk') => `${p}-${(seq += 1)}`;
const para = (en) => ({ kind: 'paragraph', id: nid('b'), text: bi(en) });
const mc = (stem, options, tags) => ({
  id: nid('q'),
  type: 'mcq',
  blocks: [para(stem)],
  options: options.map((en) => ({ id: nid('o'), text: bi(en) })),
  marks: 1,
  answerIndex: 0,
  tags,
});
const lq = (stem, parts, tags) => ({
  id: nid('q'),
  type: 'structured',
  blocks: [para(stem)],
  parts: parts.map(([en, marks]) => ({ id: nid('p'), blocks: [para(en)], marks })),
  tags,
});

const QUESTIONS = [
  mc('The price of good X rises from $10 to $12 and the quantity demanded falls from 100 to 90 units. The price elasticity of demand is', ['0.5', '1', '1.5', '2'], ['C.ped', 'C.ped::Calculate PED']),
  mc('A 20% fall in price raises the quantity demanded by 10%. The price elasticity of demand is', ['0.5', '2', '10', '20'], ['C.ped', 'C.ped::Calculate PED']),
  mc('If the demand for a good is price elastic, a fall in its price will', ['raise total revenue', 'lower total revenue', 'leave total revenue unchanged', 'lower the quantity demanded'], ['C.ped', 'C.ped::PED and total revenue']),
  lq('Company X raised the price of its drinks by 10%.', [['Its total revenue rose. What does this tell you about the price elasticity of demand for its drinks? Explain.', 3]], ['C.ped', 'C.ped::PED and total revenue']),
  lq('The government sets a maximum rent below the equilibrium rent.', [['With the aid of a diagram, explain why there will be a shortage of flats.', 4]], ['C.intervention', 'C.intervention::Price ceiling and shortage']),
  mc('A price ceiling set below the equilibrium price will lead to', ['a shortage', 'a surplus', 'a higher price', 'no change'], ['C.intervention']),
  lq('Good Y is a necessity.', [['Explain why the demand for good Y is price inelastic.', 3]], ['C.ped']),
];
const DOC = {
  schemaVersion: 1,
  id: 'k0651-kinds',
  name: 'S5 Market and Price test',
  title: bi('S5 Market and Price test'),
  instructions: bi('Answer ALL questions.'),
  fonts: { latin: 'Times New Roman', eastAsia: 'PMingLiU' },
  pageSetup: { paper: 'A4', orientation: 'portrait', margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 } },
  header: { enabled: true, rule: false, showOnFirstPage: true, bands: [] },
  footer: { enabled: true, rule: false, showOnFirstPage: true, bands: [] },
  questions: QUESTIONS,
  layout: [],
  flow: QUESTIONS.map((q) => ({ type: 'question', id: q.id })),
  createdAt: '2026-11-20T00:00:00.000Z',
  updatedAt: '2026-11-20T00:00:00.000Z',
};
const INDEX = [{ id: DOC.id, title: DOC.name, updatedAt: DOC.updatedAt, questionCount: QUESTIONS.length }];
/** An empty LQ 題型 (registered, no question yet), in the registry's stored shape. */
const REGISTRY = {
  format: 1,
  patterns: [{ topic: 'C.ped', typeId: 'structured', name: 'Factors affecting PED', createdAt: '2026-11-20T00:00:00.000Z' }],
};

// ---- browser ----

const browser = await chromium.launch({ channel: 'chrome' });

/** The same paper with no 題型 yet: what a teacher meets first. */
const BARE = { ...DOC, questions: QUESTIONS.map((q) => ({ ...q, tags: q.tags.filter((tag) => !tag.includes('::')) })) };

async function newPage({ lang = 'en', level = { kind: 'patterns' }, viewport = { width: 1280, height: 900 }, bare = false } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  context.setDefaultTimeout(15_000);
  await context.addInitScript(
    ([indexJson, doc, registry, language, levelJson]) => {
      if (sessionStorage.getItem('k0651-seeded')) return;
      sessionStorage.setItem('k0651-seeded', '1');
      localStorage.clear();
      localStorage.setItem('econ-worksheet-index', indexJson);
      localStorage.setItem(`econ-worksheet:${JSON.parse(doc).id}`, doc);
      localStorage.setItem('econ-worksheet-patterns', registry);
      localStorage.setItem('econ-worksheet-last-seen-version', '99.0.0');
      localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui: language, paper: 'en' }));
      localStorage.setItem('econgen.bankLevel', levelJson);
    },
    [JSON.stringify(INDEX), JSON.stringify(bare ? BARE : DOC), JSON.stringify(bare ? { format: 1, patterns: [] } : REGISTRY), lang, JSON.stringify(level)],
  );
  const page = await context.newPage();
  page.on('pageerror', (err) => console.log(`  PAGE ERR: ${err.message}`));
  return { context, page };
}

const shot = (page, name) => page.screenshot({ path: join(OUT, `${name}.png`), fullPage: true });


async function openTab(page) {
  await page.goto(APP, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /New worksheet|新增/ }).first().click();
  await page.getByRole('textbox').first().fill('Other paper');
  await page.getByRole('button', { name: /Create worksheet|建立/ }).click();
  await page.getByRole('tab', { name: /題庫/ }).click({ timeout: 30_000 });
  await page.waitForTimeout(800);
}

for (const lang of ['en', 'zh-HK']) {
  await check(`straight away ${lang}`, async () => {
    const { context, page } = await newPage({ lang });
    await openTab(page);
    const select = page.locator('select').filter({ has: page.locator('optgroup[label^="MCQ"], optgroup[label^="選擇題"]') }).first();
    expect((await select.count()) === 1, 'the 題型 select is there with no row link clicked and no Topic chosen');
    const groups = await select.locator('optgroup').evaluateAll((els) => els.map((el) => el.label));
    await shot(page, `tab-${lang}`);
    // Pick the LQ 題型: Type follows, only LQ rows remain.
    const lqOption = await select.locator('optgroup').nth(1).locator('option').first().getAttribute('value');
    await select.selectOption(lqOption);
    await page.waitForTimeout(300);
    const shown = await page.locator('[data-row-pattern]').count();
    expect(shown === 1, `one LQ question shown (${shown})`);
    await shot(page, `tab-lq-${lang}`);
    await context.close();
    return groups.join(' / ');
  });
}

await check('section topic keeps it', async () => {
  const { context, page } = await newPage();
  await openTab(page);
  const topic = page.locator('select[aria-label="Topic"]').first();
  await topic.selectOption('C');
  await page.waitForTimeout(300);
  const select = page.locator('select').filter({ has: page.locator('optgroup[label^="MCQ"]') }).first();
  expect((await select.count()) === 1, '題型 select under section C');
  await topic.selectOption('D');
  await page.waitForTimeout(300);
  expect((await page.locator('select').filter({ has: page.locator('optgroup[label^="MCQ"]') }).count()) === 0, 'none under a section with no 題型');
  await context.close();
});

await check('narrow window', async () => {
  const { context, page } = await newPage({ viewport: { width: 390, height: 800 } });
  await openTab(page);
  await shot(page, 'tab-narrow-en');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(!overflow, 'no horizontal overflow');
  await context.close();
});

console.log(`\n${results.filter((r) => r.ok).length}/${results.length} passed; screenshots in ${OUT}`);
await browser.close();
