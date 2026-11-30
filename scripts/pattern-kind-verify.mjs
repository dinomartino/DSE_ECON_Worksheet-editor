import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

/**
 * k-0651 (u-w3o7, u-tfki): a 題型 is for MCQ or for LQ. Seeds one saved paper of tagged MCQs and
 * structured questions, a 題型 name used by both kinds and an empty registered LQ 題型, then
 * shows the 題型 map, the sort board, the question list and the editor's 題庫 tab, in English and
 * 中文, and checks each groups or filters by kind.
 *
 *   npx next dev -p 3651 &
 *   node scripts/pattern-kind-verify.mjs --url=http://localhost:3651 --out=/tmp/pattern-kind-verify [--only=map]
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const APP = opt('url', 'http://localhost:3000');
const OUT = opt('out', '/tmp/pattern-kind-verify');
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

async function openBank(page) {
  await page.goto(APP, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Question bank 題庫|題庫/ }).first().click();
  await page.waitForTimeout(800);
}

const shot = (page, name) => page.screenshot({ path: join(OUT, `${name}.png`), fullPage: true });

for (const lang of ['en', 'zh-HK']) {
  await check(`map ${lang}`, async () => {
    const { context, page } = await newPage({ lang });
    await openBank(page);
    await shot(page, `map-${lang}`);
    await context.close();
  });
}

for (const lang of ['en', 'zh-HK']) {
  await check(`first ${lang}`, async () => {
    const { context, page } = await newPage({ lang, bare: true });
    await openBank(page);
    await shot(page, `first-${lang}`);
    await context.close();
  });
  await check(`board ${lang}`, async () => {
    const { context, page } = await newPage({ lang, level: { kind: 'sort', topic: 'C' } });
    await openBank(page);
    await shot(page, `board-${lang}`);
    await context.close();
  });
}

// ---- interactions (English) ----

await check('map filter', async () => {
  const { context, page } = await newPage();
  await openBank(page);
  await page.locator('[data-kind-choice="map"] [data-kind="mcq"]').click();
  const kinds = await page.locator('[data-pattern-type]').evaluateAll((els) => els.map((el) => el.getAttribute('data-pattern-type')));
  expect(kinds.length === 2 && kinds.every((kind) => kind === 'mcq'), `MCQ only, got ${kinds}`);
  // C.ped's not-sorted count is its MCQs only (0), so no "Not sorted" line there.
  expect((await page.locator('[data-pattern-topic="C.ped"] [data-pattern-none]').count()) === 0, 'C.ped shows no MCQ left to sort');
  await shot(page, 'map-mcq-en');
  await page.locator('[data-kind-choice="map"] [data-kind="structured"]').click();
  const lq = await page.locator('[data-pattern-type]').evaluateAll((els) => els.map((el) => el.getAttribute('data-pattern-type')));
  expect(lq.length === 3 && lq.every((kind) => kind === 'structured'), `LQ only, got ${lq}`);
  await context.close();
  return `${kinds.length} MCQ, ${lq.length} LQ`;
});

await check('retype empty', async () => {
  const { context, page } = await newPage();
  await openBank(page);
  // One with questions offers no change of kind.
  await page.getByRole('button', { name: 'Rename, merge or delete Calculate PED' }).click();
  expect((await page.getByRole('button', { name: /^Make it/ }).count()) === 0, 'a 題型 with questions keeps its kind');
  await page.getByRole('group', { name: 'Rename, merge or delete Calculate PED' }).getByRole('button', { name: 'Cancel' }).click();
  // The empty LQ one does.
  await page.getByRole('button', { name: 'Rename, merge or delete Factors affecting PED' }).click();
  await shot(page, 'retype-actions-en');
  await page.getByRole('button', { name: 'Make it MCQ' }).click();
  await page.waitForTimeout(500);
  const type = await page.locator('[data-pattern-name="Factors affecting PED"]').getAttribute('data-pattern-type');
  expect(type === 'mcq', `now ${type}`);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('econ-worksheet-patterns')).patterns);
  expect(stored.length === 1 && stored[0].typeId === 'mcq', `registry ${JSON.stringify(stored)}`);
  await context.close();
});

await check('new here', async () => {
  const { context, page } = await newPage();
  await openBank(page);
  await page.locator('[data-kind-choice="map"] [data-kind="structured"]').click();
  await page.getByRole('button', { name: 'New 題型 in Price elasticity of demand' }).click();
  const on = await page.locator('[data-kind-choice="new"] [aria-checked="true"]').getAttribute('data-kind');
  expect(on === 'structured', `a new one starts on the shown kind, got ${on}`);
  await page.getByRole('textbox', { name: '題型 name' }).fill('Calculate PED');
  await page.locator('[data-kind-choice="new"] [data-kind="mcq"]').click();
  // An MCQ "Calculate PED" exists: Add waits.
  expect(await page.getByRole('button', { name: 'Add', exact: true }).isDisabled(), 'the same name and kind cannot be added twice');
  await page.locator('[data-kind-choice="new"] [data-kind="structured"]').click();
  expect(!(await page.getByRole('button', { name: 'Add', exact: true }).isDisabled()), 'an LQ one of that name can');
  await shot(page, 'new-here-en');
  await context.close();
});

await check('board kinds', async () => {
  const { context, page } = await newPage({ level: { kind: 'sort', topic: 'C' } });
  await openBank(page);
  const lqCard = page.locator('[data-board-section="C.ped"] [data-board-card]').first();
  await lqCard.click();
  const mcqBucket = page.locator('[data-board-section="C.ped"] [data-board-bucket="Calculate PED"]');
  const lqBucket = page.locator('[data-board-section="C.ped"] [data-board-bucket="Factors affecting PED"]');
  expect(await mcqBucket.isDisabled(), 'an MCQ bucket refuses an LQ selection');
  expect(!(await lqBucket.isDisabled()), 'an LQ bucket takes it');
  expect((await page.locator('[data-board-tray-kind]').getAttribute('data-board-tray-kind')) === 'structured', 'the tray names the kind');
  await shot(page, 'board-lq-selected-en');
  // Key 1 is the MCQ bucket: refused, said.
  await page.keyboard.press('1');
  const said = await page.locator('[data-board-said]').textContent();
  expect(/is for MCQ questions/.test(said ?? ''), `said: ${said}`);
  // An MCQ card in C.intervention's section is another sub-topic; use one in C.ped? It has only LQ left: check across.
  await page.locator('[data-board-section="C.intervention"] [data-board-card]').first().click();
  // Into the LQ bucket of the same name with an MCQ selection: none here; type a name used by an LQ 題型.
  await page.getByRole('textbox', { name: 'Name this 題型' }).fill('Price ceiling and shortage');
  const button = await page.locator('[data-board-tray] button[type="submit"]').textContent();
  expect(button === 'Create', `an MCQ selection makes a new MCQ 題型, not “Add to” the LQ one: ${button}`);
  await page.locator('[data-board-tray] button[type="submit"]').click();
  await page.waitForTimeout(600);
  const buckets = await page.locator('[data-board-section="C.intervention"] [data-board-bucket]').evaluateAll((els) =>
    els.map((el) => `${el.getAttribute('data-board-bucket-type')}:${el.getAttribute('data-board-bucket')}`),
  );
  expect(buckets.includes('mcq:Price ceiling and shortage') && buckets.includes('structured:Price ceiling and shortage'), `buckets ${buckets}`);
  await shot(page, 'board-two-kinds-en');
  await context.close();
  return buckets.join(', ');
});

await check('board switch kind', async () => {
  const { context, page } = await newPage({ level: { kind: 'sort', topic: 'C' }, bare: true });
  await openBank(page);
  const cards = page.locator('[data-board-section="C.ped"] [data-board-card]');
  const kinds = await cards.evaluateAll((els) => els.map((el) => el.textContent.slice(0, 4)));
  const mcqAt = kinds.findIndex((t) => t.includes('MCQ'));
  const lqAt = kinds.findIndex((t) => t.includes('LQ'));
  await cards.nth(mcqAt).click();
  await cards.nth(lqAt).click();
  const pressed = await cards.evaluateAll((els) => els.filter((el) => el.getAttribute('aria-pressed') === 'true').length);
  expect(pressed === 1, `a card of the other kind starts a new selection (${pressed} selected)`);
  const said = await page.locator('[data-board-said]').textContent();
  expect(/starts a new selection/.test(said ?? ''), `said: ${said}`);
  // Shift-click across kinds selects only the selection's kind.
  await cards.nth(kinds.length - 1).click({ modifiers: ['Shift'] });
  const picked = await cards.evaluateAll((els) => els.filter((el) => el.getAttribute('aria-pressed') === 'true').map((el) => el.textContent.slice(0, 4)));
  expect(picked.every((t) => t.includes('LQ')), `run kept to LQ: ${picked}`);
  await shot(page, 'board-switch-en');
  await context.close();
});

await check('first create', async () => {
  const { context, page } = await newPage({ bare: true });
  await openBank(page);
  await page.locator('[data-kind-choice="first"] [data-kind="structured"]').click();
  const cards = page.locator('[data-board-card]');
  expect((await cards.count()) === 2, 'only the two LQ questions');
  await cards.nth(0).click();
  await cards.nth(1).click();
  await page.getByRole('textbox', { name: 'Name this 題型' }).fill('Explain PED');
  await shot(page, 'first-lq-en');
  await page.getByRole('button', { name: 'Create 題型' }).click();
  await page.waitForTimeout(800);
  const line = page.locator('[data-pattern-name="Explain PED"]');
  expect((await line.getAttribute('data-pattern-type')) === 'structured', 'made an LQ 題型');
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('econ-worksheet-patterns')).patterns);
  expect(stored.length === 1 && stored[0].typeId === 'structured', `registry ${JSON.stringify(stored)}`);
  await context.close();
});

await check('editor tab', async () => {
  const { context, page } = await newPage();
  await page.goto(APP, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'New worksheet' }).first().click();
  await page.getByPlaceholder(/Demand and supply quiz/).fill('Other paper');
  await page.getByRole('button', { name: 'Create worksheet' }).click();
  await page.getByRole('tab', { name: /題庫/ }).click({ timeout: 30_000 });
  await page.waitForTimeout(800);
  // The 題型 select shows under an EDB sub-topic, reached from a row's 題型 link (the Topic
  // select lists MCQ-view codes since k-0569, which hold no 題型).
  const lqLink = page.locator('[data-row-pattern="PED and total revenue"] button');
  expect((await lqLink.count()) === 2, `two rows carry the name (${await lqLink.count()})`);
  // The second is the LQ one (rows list newest first; find by the row's type badge instead).
  const linkKinds = await lqLink.evaluateAll((els) => els.map((el) => el.closest('[draggable], li, [data-bank-row]')?.textContent ?? ''));
  const lqAt = linkKinds.findIndex((text) => /LQ|Structured/.test(text));
  await lqLink.nth(lqAt < 0 ? 1 : lqAt).click();
  await page.waitForTimeout(400);
  const typeSelect = page.locator('select').filter({ has: page.locator('option', { hasText: 'Any type' }) }).first();
  const type = await typeSelect.inputValue();
  const shown = await page.locator('[data-row-pattern]').count();
  await shot(page, 'tab-lq-en');
  expect(shown === 1, `one question shown (${shown})`);
  // Any type: the 題型 select groups by kind.
  await typeSelect.selectOption('');
  await page.waitForTimeout(300);
  const select = page.locator('select').filter({ has: page.locator('option', { hasText: 'Any 題型' }) }).first();
  const groups = await select.locator('optgroup').evaluateAll((els) => els.map((el) => `${el.label}: ${[...el.querySelectorAll('option')].map((o) => o.textContent).join(' | ')}`));
  expect(groups.length === 2 && groups[0].startsWith('MCQ') && groups[1].startsWith('LQ'), `groups ${groups}`);
  await select.selectOption({ label: 'PED and total revenue · MCQ' });
  await page.waitForTimeout(300);
  expect((await typeSelect.inputValue()) === 'mcq', 'picking the MCQ 題型 sets Type to MCQ');
  expect((await page.locator('[data-row-pattern]').count()) === 1, 'one MCQ question shown');
  await select.click();
  await shot(page, 'tab-groups-en');
  expect(type === 'structured', `the row link set Type to the row's kind: ${type}`);
  await context.close();
  return groups.join(' / ');
});

console.log(`\n${results.filter((r) => r.ok).length}/${results.length} passed; screenshots in ${OUT}`);
await browser.close();
process.exit(results.every((r) => r.ok) ? 0 : 1);
