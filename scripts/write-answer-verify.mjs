import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

/**
 * Browser proof of k-0971 (u-sz5w: "the AI writes the answer of a question without answer"), Mac
 * size in English and 中文, and a small laptop:
 *
 * 1. "write the answer for Q1" (a bilingual LQ with no answers) runs Write the answer, not Modify:
 *    a Proposed answer card with each part's answer and marking points; nothing stored yet.
 * 2. The card's ✦ Write the answer button (offered while Q1 lacks an answer) asks again; the new
 *    card replaces the first; Accept writes both parts' answers and schemes and shows the
 *    teacher version; the button goes.
 * 3. "幫第2題寫答案" on an MC with no explanation: an explanation card, and the AI reading
 *    another key says so; Accept writes the explanation, the key unchanged.
 * 4. (u-ud5k) A change to Q1 (b)'s answer and scheme: the card shows Before and After, the new
 *    scheme in groups ("Any ONE of the following:", max: 2) adding up to the part; Accept replaces
 *    (b) only; Undo puts it back.
 *
 * Nothing leaves the machine: Mentor's host is answered here with stand-in replies, every
 * provider host is blocked.
 *
 *   node scripts/write-answer-verify.mjs [--out=/home/workspace/Outbox/k-0971/verify] [--port=3971] [--only=mac,zh,laptop]
 *
 * Starts `next dev` itself when the URL is not serving. Needs Chrome.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/home/workspace/Outbox/k-0971/verify');
const PORT = opt('port', '3971');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ONLY = opt('only', 'mac,zh,laptop').split(',');
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'Write answer verify';
const TOKEN = 'dsm_write_answer_verify_0123456789ab';
const MENTOR = 'dseconmentor.com';
const DOC_ID = 'write-answer-verify';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': 'GET, POST' };
const json = (body, status = 200) => ({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
const CREDITS = { status: 'on', balance: 8787, model: 'gemini-4-hydrogen', rates: { creditsPerHkd: 100, hkdPerUsd: 7.8, inputPerMillionTokens: 1170, outputPerMillionTokens: 5850 }, estimates: { studioWorksheet: 280, importCheck: 50, translate: 15, answerKey: 80 }, extraPct: 10, buyUrl: `https://${MENTOR}/account#ai-credits`, pricingUrl: `https://${MENTOR}/pricing#ai-credits` };
const BLOCKED = ['generativelanguage.googleapis.com', 'api.deepseek.com', 'dashscope-intl.aliyuncs.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', `www.${MENTOR}`, 'raw.githubusercontent.com', 'cdn.jsdelivr.net'];

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
const base = () => JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
function paper() {
  return {
    ...base(),
    id: DOC_ID,
    questions: [
      {
        id: 'lq1',
        type: 'structured',
        blocks: [{ kind: 'paragraph', id: 'l0', text: t('The government sets a rent ceiling below the equilibrium rent of flats.', '政府為住宅單位設定低於均衡租金的租金上限。') }],
        parts: [
          { id: 'pa', blocks: [{ kind: 'paragraph', id: 'la', text: t('With the aid of a diagram, explain why a shortage of flats arises.', '試以圖輔助，解釋為何會出現住宅單位短缺。') }], marks: 4 },
          { id: 'pb', blocks: [{ kind: 'paragraph', id: 'lb', text: t('Explain ONE possible effect of the rent ceiling on the quality of flats.', '解釋租金上限對住宅單位質素的一個可能影響。') }], marks: 2 },
        ],
      },
      {
        id: 'mc2',
        type: 'mcq',
        marks: 1,
        blocks: [{ kind: 'paragraph', id: 'n0', text: t('Which of the following is a public good?', '下列哪一項是公共物品？') }],
        options: [['A loaf of bread', '一條麵包'], ['Street lighting', '街燈'], ['A bus ride', '一程巴士'], ['A litre of petrol', '一公升汽油']].map(([en, zh], i) => ({ id: `no${i}`, text: t(en, zh) })),
        // Set wrong on purpose: the stand-in AI reads B.
        answerIndex: 0,
      },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'lq1' }, { type: 'question', id: 'mc2' }],
  };
}

/** The stand-in AI: Write the answer's reply for the LQ (round 1 or 2), the MC, or a change to Q1 (b). */
const pts = (pairs) => pairs.map(([en, zh, marks]) => ({ en, zh, marks, alternatives: [] }));
const NONE = { en: '', zh: '' };
const flat = (points) => ({ routes: [{ groups: [{ heading: NONE, each: 0, take: 0, firstOnly: false, max: 0, points }] }] });
const anyOne = (heading, points) => ({ routes: [{ groups: [{ heading, each: 0, take: 1, firstOnly: false, max: 2, points }] }] });
const LQ_REPLY = (round) => JSON.stringify({
  items: [
    { key: 'a1', change: true, answerEn: `${round === 2 ? '[2] ' : ''}The ceiling is below the equilibrium rent.\nQuantity demanded rises and quantity supplied falls.\nQd > Qs: a shortage.`, answerZh: '租金上限低於均衡租金。\n需求量上升，供應量下降。\n需求量大於供應量，出現短缺。', scheme: flat(pts([['Correct diagram: ceiling below equilibrium, Qs and Qd marked', '正確的圖：上限低於均衡，標示供應量及需求量', 2], ['Quantity demanded exceeds quantity supplied', '需求量大於供應量', 1], ['Hence a shortage', '因此出現短缺', 1]])), rationales: [], keyCheck: '' },
    { key: 'a2', change: true, answerEn: 'Landlords earn less rent, so they spend less on repairs and the quality of flats falls.', answerZh: '業主收取的租金減少，減少維修開支，住宅單位質素下降。', scheme: flat(pts([['Lower rent income for landlords', '業主租金收入減少', 1], ['Less maintenance, so quality falls', '減少維修，質素下降', 1]])), rationales: [], keyCheck: '' },
  ],
});
const CHANGE_REPLY = JSON.stringify({
  items: [
    { key: 'a1', change: false, answerEn: '', answerZh: '', scheme: { routes: [] }, rationales: [], keyCheck: '' },
    {
      key: 'a2', change: true,
      answerEn: 'Landlords earn less rent, so they spend less on repairs and maintenance; the quality of flats falls.',
      answerZh: '業主收取的租金減少，因而減少維修保養開支，住宅單位質素下降。',
      scheme: anyOne({ en: 'Possible effects:', zh: '可能的影響：' }, pts([
        ['Less maintenance and repair, so quality falls', '減少維修保養，質素下降', 2],
        ['Landlords convert flats to other uses, fewer flats of good quality', '業主把單位改作其他用途，優質單位減少', 2],
        ['Tenants stay longer and landlords have no incentive to renovate', '租客居住較久，業主沒有誘因翻新', 2],
      ])),
      rationales: [], keyCheck: '',
    },
  ],
});

const MC_REPLY = JSON.stringify({ items: [{ key: 'a1', change: true, answerEn: '', answerZh: '', scheme: { routes: [] }, rationales: [{ option: 'A', en: 'Street lighting is non-rival and non-excludable, so B is the public good; bread, a bus ride and petrol are private goods.', zh: '街燈具非敵對性及非排他性，所以 B 是公共物品；麵包、巴士車程及汽油都是私人物品。' }], keyCheck: 'B' }] });

const serving = (b) => fetch(b).then((r) => r.ok).catch(() => false);
const servers = [];
async function ensureServer(b, port) {
  if (await serving(b)) return;
  console.log(`dev server not running at ${b} — starting one`);
  const proc = spawn('npx', ['next', 'dev', '-p', port], { stdio: 'ignore', detached: true });
  servers.push(proc);
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline && !(await serving(b))) await new Promise((r) => setTimeout(r, 500));
  if (!(await serving(b))) {
    console.error(`dev server did not come up at ${b}`);
    stopServers();
    process.exit(1);
  }
}
function stopServers() {
  for (const proc of servers) {
    try {
      process.kill(-proc.pid, 'SIGTERM');
    } catch {
      proc.kill();
    }
  }
}

await ensureServer(URL_BASE, PORT);
const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });

const DEVICES = {
  mac: { viewport: { width: 1440, height: 900 }, lang: 'en' },
  zh: { viewport: { width: 1440, height: 900 }, lang: 'zh' },
  laptop: { viewport: { width: 1366, height: 768 }, lang: 'en' },
};

const WORDS = {
  en: { lq: 'write the answer for Q1', mc: '幫第2題寫答案', proposal: 'Proposed answer', keyCheck: 'the AI reads B as correct', change: 'change the answer for Q1: several possible effects in (b), max 2 marks each', proposalChange: 'Proposed change to the answer' },
  zh: { lq: 'write the answer for Q1', mc: '幫第2題寫答案', proposal: '建議的答案', keyCheck: 'AI 認為 B 才正確', change: '改第1題的答案：(b)要列出幾個可能的答案，每個最高2分', proposalChange: '建議修改答案' },
};

async function open(device) {
  const zh = device.lang === 'zh';
  const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 2 });
  context.setDefaultTimeout(20_000);
  const doc = paper();
  const index = JSON.stringify([{ id: doc.id, title: TITLE, updatedAt: doc.updatedAt }]);
  await context.addInitScript(
    ([version, idx, key, body, ui, token]) => {
      if (!localStorage.getItem('econ-worksheet-index')) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: 'both' }));
        localStorage.setItem('econ-worksheet-index', idx);
        localStorage.setItem(key, body);
        localStorage.setItem('econgen.secret.ai:mentor', token);
        localStorage.setItem('econgen.settings.ai', JSON.stringify({ provider: 'mentor', ownProvider: 'gemini' }));
      }
      delete window.showSaveFilePicker;
    },
    [APP_VERSION, index, `econ-worksheet:${doc.id}`, JSON.stringify(doc), zh ? 'zh-HK' : 'en', TOKEN],
  );
  const relay = { generates: [], other: [], leaks: [], lqRounds: 0 };
  await context.route((url) => url.hostname === MENTOR, (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/api/app/v1', '');
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    if (req.headers()['authorization'] !== `Bearer ${TOKEN}`) return route.fulfill(json({ error: 'unauthorized' }, 401));
    if (path === '/ai/credits') return route.fulfill(json(CREDITS));
    if (path === '/ai/generate') {
      const raw = req.postData() ?? '{}';
      let body = {};
      try {
        body = JSON.parse(raw);
      } catch {}
      const answers = raw.includes('model answers and marking schemes');
      // The payload is a JSON string inside the body: its quotes come escaped.
      const choice = answers && raw.includes('\\"type\\":\\"choice\\"');
      const change = answers && raw.includes('\\"mode\\":\\"change\\"');
      if (answers && !choice && !change) relay.lqRounds += 1;
      relay.generates.push({ feature: body.feature, modify: raw.includes('Task: question-modify.'), answers, choice, change });
      const reply = choice ? MC_REPLY : change ? CHANGE_REPLY : answers ? LQ_REPLY(relay.lqRounds) : '{}';
      const response = { candidates: [{ content: { role: 'model', parts: [{ text: reply }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 6200, candidatesTokenCount: 900 } };
      const receipt = { requestId: `req_${relay.generates.length}`, model: 'gemini-4-hydrogen', charged: 6, balance: 8775, estimated: false };
      if (body.stream) return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: `data: ${JSON.stringify(response)}\n\nevent: mentor\ndata: ${JSON.stringify(receipt)}\n\n` });
      return route.fulfill(json({ response, mentor: receipt }));
    }
    relay.other.push(path);
    return route.fulfill(json({ error: 'not_found' }, 404));
  });
  await context.route((url) => BLOCKED.includes(url.hostname), (route) => {
    relay.leaks.push(route.request().url());
    return route.fulfill({ status: 599, body: 'blocked' });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(URL_BASE, { waitUntil: 'networkidle' });
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.getByRole('button', { name: new RegExp(TITLE) }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  return { context, page, errors, relay };
}

const stored = (page) => page.evaluate((id) => JSON.parse(localStorage.getItem(`econ-worksheet:${id}`) ?? '{}'), DOC_ID);
const plainOf = (rt) => (rt ?? []).map((r) => r.text).join('');
const idle = async (page) => {
  await page.locator('[data-turn="ai"][data-status="working"]').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(600);
};

async function run(name) {
  const device = DEVICES[name];
  const w = WORDS[device.lang];
  const L = `[${name}]`;
  const shot = (step) => page.screenshot({ path: join(OUT, `${name}-${step}.png`) });
  const { context, page, errors, relay } = await open(device);
  try {
    const panel = page.locator('aside [data-write-panel]');
    const box = () => panel.locator('[data-chat-input]').last();
    const send = async (text) => {
      await box().fill(text);
      await page.waitForTimeout(700);
      await panel.locator('[data-chat-send]').last().click();
      await page.waitForTimeout(500);
      await idle(page);
    };
    const card = () => panel.locator('[data-proposal="answer"]').last();
    await page.locator('[data-sidebar-tab="write"]').first().click();
    await panel.waitFor();

    // 1. Typed: Write the answer, not Modify; a card, nothing stored.
    await send(w.lq);
    await page.locator('aside [data-question-chat="lq1"]').waitFor();
    check(`${L} 1 "${w.lq}" asked Write the answer once, never Modify`, relay.generates.filter((g) => g.answers && !g.choice).length === 1 && !relay.generates.some((g) => g.modify), JSON.stringify(relay.generates));
    check(`${L} 1 a Proposed answer card with both parts' answers and marking points`, (await card().count()) === 1 && (await card().innerText()).toLowerCase().includes(w.proposal.toLowerCase()) && (await card().locator('[data-answer-item="ok"]').count()) === 2 && (await card().locator('[data-answer-points="3"]').count()) === 1, await card().innerText().catch(() => ''));
    let doc = await stored(page);
    check(`${L} 1 nothing written before Accept`, doc.questions[0].parts.every((p) => !p.answer && !p.scheme));
    await card().scrollIntoViewIfNeeded();
    await shot('1-typed-card');

    // 2. The button: offered while Q1 lacks an answer; a new card replaces the first; Accept.
    const button = panel.locator('[data-quick="answer"]');
    check(`${L} 2 ✦ Write the answer is offered, with its cost`, (await button.count()) === 1 && (await button.locator('[data-quick-cost]').count()) === 1);
    await button.click();
    await page.waitForTimeout(500);
    await idle(page);
    check(`${L} 2 the button asked again; the first card was replaced`, relay.lqRounds === 2 && (await panel.locator('[data-proposal="answer"]').count()) === 2 && (await card().innerText()).includes('[2]'), String(relay.lqRounds));
    await card().scrollIntoViewIfNeeded();
    await shot('2-button-card');
    await card().locator('[data-chat-accept]').click();
    await page.waitForTimeout(2500);
    doc = await stored(page);
    const parts = doc.questions[0].parts;
    const sum = (p) => (p.scheme?.routes?.[0]?.groups ?? []).flatMap((g) => g.points).reduce((n, x) => n + (x.marks ?? 0), 0);
    check(`${L} 2 Accept wrote both parts' answers (EN + 中) and schemes that add up`, plainOf(parts[0].answer?.en).startsWith('[2] ') && plainOf(parts[1].answer?.zh).includes('業主') && sum(parts[0]) === 4 && sum(parts[1]) === 2, JSON.stringify(parts.map((p) => [p.answer, sum(p)])));
    check(`${L} 2 the button goes once Q1 has its answers`, (await panel.locator('[data-quick="answer"]').count()) === 0);
    const teacher = await page.locator('#print-root').innerText();
    check(`${L} 2 the page shows the teacher version with the answer`, teacher.includes('Qd > Qs') || teacher.includes('需求量大於供應量'), teacher.slice(0, 200));
    await shot('3-accepted-teacher-version');

    // 3. An MC with no explanation, in 中文: the explanation, the key check, the key kept.
    await send(w.mc);
    await page.locator('aside [data-question-chat="mc2"]').waitFor();
    check(`${L} 3 "${w.mc}" asked Write the answer for the MC`, relay.generates.some((g) => g.choice) && !relay.generates.some((g) => g.modify), JSON.stringify(relay.generates));
    const check3 = card().locator('[data-answer-key-check="B"]');
    check(`${L} 3 the card says the AI reads B, the key not changed`, (await check3.count()) === 1 && (await check3.innerText()).includes(w.keyCheck), await check3.innerText().catch(() => ''));
    await card().scrollIntoViewIfNeeded();
    await shot('4-mc-card');
    await card().locator('[data-chat-accept]').click();
    await page.waitForTimeout(2500);
    doc = await stored(page);
    const mc = doc.questions[1];
    check(`${L} 3 Accept wrote the explanation; the key is still A`, plainOf(mc.explanation?.en).startsWith('Street lighting') && mc.answerIndex === 0, JSON.stringify([mc.explanation, mc.answerIndex]));

    // 4. A change to Q1 (b): Before and After, the new groups, Accept replaces (b) only, Undo.
    const before = doc.questions[0].parts.map((p) => JSON.stringify([p.answer, p.scheme]));
    // Let Q2 go (its chip's ✕) and the "updated" notice, so the words go to the paper's chat.
    for (const close of await page.locator('[data-notice-stack] button[aria-label]').all()) await close.click().catch(() => {});
    await panel.locator('[data-chat-target] [data-draft-close]').click();
    await page.waitForTimeout(800);
    await send(w.change);
    await page.locator('aside [data-question-chat="lq1"]').waitFor();
    check(`${L} 4 "${w.change}" asked the answer engine to change, never Modify`, relay.generates.filter((g) => g.change).length === 1 && !relay.generates.some((g) => g.modify), JSON.stringify(relay.generates));
    const changeText = (await card().innerText().catch(() => '')).toLowerCase();
    check(`${L} 4 a change card: one part, before and after, the new group with Any ONE and max: 2, 2 marks in all`,
      changeText.includes(w.proposalChange.toLowerCase()) &&
        (await card().locator('[data-answer-item="ok"]').count()) === 1 &&
        (await card().locator('[data-answer-before]').count()) === 1 &&
        (await card().locator('[data-answer-before-after]').count()) === 1 &&
        (await card().locator('[data-scheme-group="3"][data-scheme-take="1"][data-scheme-max="2"]').count()) === 1 &&
        (await card().locator('[data-scheme-total="2"]').count()) === 2 &&
        changeText.includes('any one of the following:') && changeText.includes('max: 2'),
      changeText.slice(0, 600));
    doc = await stored(page);
    check(`${L} 4 nothing changed before Accept`, JSON.stringify(doc.questions[0].parts.map((p) => JSON.stringify([p.answer, p.scheme]))) === JSON.stringify(before));
    await card().scrollIntoViewIfNeeded();
    await shot('5-change-card');
    await card().locator('[data-chat-accept]').click();
    await page.waitForTimeout(2500);
    doc = await stored(page);
    const [qa, qb] = doc.questions[0].parts;
    const group = qb.scheme?.routes?.[0]?.groups?.[0];
    check(`${L} 4 Accept replaced (b) only: its prose answer and the any-ONE group`, JSON.stringify([qa.answer, qa.scheme]) === before[0] && plainOf(qb.answer?.en).includes('maintenance') && group?.take === 1 && group?.max === 2 && group?.points?.length === 3, JSON.stringify(qb.scheme));
    const printed = await page.locator('#print-root').innerText();
    check(`${L} 4 the teacher version prints the new scheme`, printed.includes('Any ONE of the following:') || printed.includes('以下任何一項：'), printed.slice(0, 300));
    await shot('6-change-accepted');
    await card().getByRole('button', { name: device.lang === 'zh' ? '復原' : 'Undo' }).click();
    await page.waitForTimeout(2500);
    doc = await stored(page);
    check(`${L} 4 Undo put (b) back`, JSON.stringify(doc.questions[0].parts.map((p) => JSON.stringify([p.answer, p.scheme]))) === JSON.stringify(before));

    check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
    check(`${L} nothing escaped to a real AI host`, relay.leaks.length === 0 && relay.other.length === 0, [...relay.leaks, ...relay.other].join(' '));
  } catch (error) {
    await page.screenshot({ path: join(OUT, `${name}-error.png`) }).catch(() => {});
    check(`${L} ran to the end`, false, String(error?.message ?? error).split('\n').slice(0, 10).join(' / '));
  } finally {
    await context.close().catch(() => {});
  }
}

for (const name of ONLY) await run(name);
await browser.close();
stopServers();
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
