import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { chromium } from 'playwright-core';
import { reply as mockReply } from './ai-mock-server.mjs';
import { startBank } from './ref-scope-fixture.mjs';

/**
 * Browser proof of the one ✦ Write chat (k-0827, u-3s85 + u-nv71), step by step as it is built.
 *
 * Step 1, references: an empty long question's Draft this question opens in the ✦ Write tab;
 * its Add a reference picker has an MC | LQ switch and a This paper side. An LQ from the Past
 * paper bank, a long question of this paper (the one being drafted listed but not pickable) and
 * one of the teacher's own LQ are added (three, the most), shown as LQ badges, and the Draft
 * request carries all three with their parts and marking schemes. The paper's chat in ✦ Write
 * offers This paper too, with the MC | LQ switch.
 *
 * Step 2, LQ in the paper's chat (k-0797's Draft an LQ dialog gone): the composer's first chip
 * says what it works on; ⚙ → LQ with a total; a request runs the pick and one LQ write, shown as
 * a card in the reply (where it would go, the question as it prints) and a dashed LQ on the
 * page; Accept adds one AI-made, tagged long question with its schemes. The ✦ AI menu's Draft
 * an LQ… opens this chat on LQ, with no dialog.
 *
 * Step 3, one question in the same chat (the separate Draft / Modify pane gone): Draft this
 * question opens the paper's chat (its where bar, one composer) with the question as the first
 * chip and the caret in the box; Draft's settings are in ⚙ (an LQ's marks and parts), inside the
 * window, 44 px on touch. After Accept it goes on as Modify: Reword · Change the focus · Harder ·
 * Easier above the box, no references or ⚙. Another question selected on the page is a dashed
 * chip, and its tap makes it the target while the first one's turns stay above without buttons
 * (Mac and iPad: a narrow window selects through the Content tab). ✕ stays in the tab, the chip
 * back to ＋ New, the question's turns still in the timeline.
 *
 * Step 4, several questions (✦ Rewrite selected questions' dialog gone): ⌘A and the toolbar's ✦ AI →
 * Rewrite selected questions… open this chat with the questions as chips (inside the sidebar,
 * 44 px on touch); Reword sends one call per question and shows one card each with Accept all
 * under them; Accept all rewrites them; ✕ goes back to ＋ New, the run kept without buttons.
 *
 * Step 5 (the ✦ AI menu's one Write row): steps 1-9 run on the main paper; step 10 (was
 * question-chat-verify.mjs: Draft / Modify this question, Reword, Change the focus, Harder, ✕, a
 * long question's Draft and Modify with marks), step 11 (was rewrite-verify.mjs: ✦ AI chip, ⌘A,
 * several questions, Change the focus, Accept / Accept all, whole paper) and step 12 (new: the menu
 * has ONE Write row `write.chat` and none of the old rows; ⌘K's Write with AI / Draft / Modify /
 * Draft an LQ / Regenerate explanation (armed, nothing sent); the quick buttons New explanation
 * and Improve wording) each open their own paper in their own browser context. Draft / Modify /
 * Rewrite are opened through `write.chat` from the question's ✦ AI chip or the toolbar's ✦ AI
 * (⌘K for Draft on a question that has words).
 *
 * Mac (1440) EN and 中文, iPad landscape (1180) and portrait (820), Split View (678) and iPhone
 * (393) EN and 中文, all but the Mac by touch. Shots to --out.
 *
 * Nothing leaves the machine: Mentor's host is answered by a stand-in, the Past paper bank is the
 * made-up pack in `src/test/pastpaper-lq/`, every provider host is blocked, and a check fails if
 * a request escaped.
 *
 *   node scripts/one-chat-verify.mjs [--out=/home/workspace/Outbox/k-0827/step4] [--port=3827] [--only=mac,zh,ipad,ipadp,split,iphone,iphonezh] [--steps=main,10,11,12] [--bank-port=8873]
 *   (parallel runs need different --bank-port values; step 10's Past paper bank is `ref-scope-fixture.mjs`)
 *
 * Starts `next dev` itself when the URL is not serving. Needs Chrome.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/home/workspace/Outbox/k-0827/step5');
const PORT = opt('port', '3827');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ONLY = opt('only', 'mac,zh,ipad,ipadp,split,iphone,iphonezh').split(',');
const STEPS = opt('steps', 'main,10,11,12').split(',');
const BANK_PORT = Number(opt('bank-port', '8873'));
mkdirSync(OUT, { recursive: true });

const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const TITLE = 'One chat verify';
const OWN_TITLE = 'Mock 2026 own';
const TOKEN = 'dsm_one_chat_verify_0123456789abcdef';
const MENTOR = 'dseconmentor.com';
const BANK_HOST = 'bank.test';
const PACK_DIR = new URL('../src/test/pastpaper-lq/', import.meta.url).pathname;
const DOC_ID = 'one-chat-verify';
const OWN_ID = 'one-chat-own';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok ? '' : `  ${detail}`}`);
  if (!ok) failures += 1;
};

// --- the papers ----------------------------------------------------------------------------------

const t = (en, zh = en) => ({ en: [{ text: en }], zh: [{ text: zh }] });
const empty = () => ({ en: [], zh: [] });
const base = () => JSON.parse(readFileSync(new URL('../src/test/corpus/v4-answer-blocks.json', import.meta.url), 'utf8'));
const schemeOf = (points) => ({ routes: [{ id: 'r', groups: [{ id: 'g', points: points.map(([en, zh, marks], i) => ({ id: `p${i}`, text: t(en, zh), marks })) }] }] });

/** The open paper: an MC question, a long question with a scheme, and an empty long question to draft. */
function paper() {
  return {
    ...base(),
    id: DOC_ID,
    questions: [
      {
        id: 'mc1',
        type: 'mcq',
        marks: 1,
        blocks: [{ kind: 'paragraph', id: 'm0', text: t('Which of the following is a free good?', '下列哪項是免費物品？') }],
        options: ['Air on a mountain', 'Tap water', 'A public park', 'A textbook'].map((en, i) => ({ id: `mo${i}`, text: t(en) })),
        answerIndex: 0,
      },
      {
        id: 'lq',
        type: 'structured',
        tags: ['C.intervention'],
        blocks: [{ kind: 'paragraph', id: 'l0', text: t('The government sets a rent ceiling below the equilibrium rent for flats.', '政府為住宅單位設定低於均衡租金的租金上限。') }],
        parts: [{ id: 'la', blocks: [{ kind: 'paragraph', id: 'la0', text: t('Explain why a shortage of flats arises.', '解釋為何會出現住宅單位短缺。') }], marks: 3, scheme: schemeOf([['Quantity demanded rises', '需求量上升', 1], ['Quantity supplied falls', '供應量下降', 1], ['Qd > Qs at the ceiling', '在上限租金下需求量大於供應量', 1]]) }],
      },
      { id: 'eq', type: 'structured', blocks: [{ kind: 'paragraph', id: 'e0', text: empty() }], parts: [{ id: 'ea', blocks: [{ kind: 'paragraph', id: 'ea0', text: empty() }], marks: 4 }] },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'mc1' }, { type: 'question', id: 'lq' }, { type: 'question', id: 'eq' }],
  };
}

/** The teacher's own saved paper: a long question on trade, with a scheme. */
function ownPaper() {
  return {
    ...base(),
    id: OWN_ID,
    name: OWN_TITLE,
    questions: [
      {
        id: 'own1',
        type: 'structured',
        tags: ['J.trade'],
        blocks: [{ kind: 'paragraph', id: 'o0', text: t('Hong Kong imports rice from Thailand and exports financial services.', '香港從泰國進口白米，並出口金融服務。') }],
        parts: [{ id: 'oa', blocks: [{ kind: 'paragraph', id: 'oa0', text: t('Explain one gain from this trade for Hong Kong.', '解釋香港從這項貿易得到的一項好處。') }], marks: 2, scheme: schemeOf([['Specialise in the good with lower opportunity cost', '專門生產機會成本較低的物品', 1], ['Consume beyond the PPC', '可在生產可能曲線以外消費', 1]]) }],
      },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'own1' }],
  };
}

// --- the fake Mentor relay -----------------------------------------------------------------------

const LQ_DRAFT = JSON.stringify({
  stem: { en: 'The government sets a minimum wage above the equilibrium wage.', zh: '政府把最低工資定於均衡工資之上。' },
  statements: [],
  options: [],
  answer: 0,
  explanation: { en: '', zh: '' },
  parts: [
    { stem: { en: 'Explain the effect on employment.', zh: '解釋對就業的影響。' }, marks: 2, answer: { en: 'Employment falls.', zh: '就業下降。' }, points: [{ text: { en: 'Quantity of labour demanded falls', zh: '勞力需求量下降' }, marks: 2 }] },
    { stem: { en: 'Explain ONE effect on firms.', zh: '解釋對廠商的一項影響。' }, marks: 2, answer: { en: 'Costs rise.', zh: '成本上升。' }, points: [{ text: { en: 'Production costs rise', zh: '生產成本上升' }, marks: 2 }] },
  ],
  summary: { en: 'Wrote a minimum wage question like your references.', zh: '按你的參考題擬寫了最低工資題。' },
});

/** k-0827 step 2: the studio's key-point pick, and k-0797's whole-LQ write (stem, parts, schemes). */
const PICK = JSON.stringify({ concept: { en: 'gains from trade', zh: '貿易得益' }, picks: [{ code: 'J.trade', reason: 'It asks about trade.', reasonZh: '題目關於貿易。' }] });
/** k-0840: an LQ's pick is one of our LQ topics (its key). */
const TOPIC_PICK = JSON.stringify({ picks: [{ topic: 'in-trade', reason: 'It asks about trade.', reasonZh: '題目關於貿易。' }] });
const pickOf = (raw) => (raw.includes('Task: long-question-topic-pick.') ? TOPIC_PICK : PICK);
/** How many LQ topics this build lists (`src/model/lqTopics.ts`): ⚙ Topic offers them all, after "AI picks". */
const LQ_TOPIC_COUNT = (readFileSync(new URL('../src/model/lqTopics.ts', import.meta.url), 'utf8').match(/\{ key: '/g) ?? []).length;
const lqPoint = (en, zh, marks) => ({ text: { en, zh }, marks, alternatives: [] });
const lqScheme = (...points) => ({ groups: [{ heading: { en: '', zh: '' }, each: 0, take: 0, max: 0, points }] });
const LONG = JSON.stringify({
  stem: { en: 'Country A and Country B produce rice and cloth.\n| Output per worker | Rice | Cloth |\n| A | 4 | 2 |\n| B | 3 | 3 |', zh: '甲國及乙國生產米及布。\n| 每名工人產量 | 米 | 布 |\n| 甲國 | 4 | 2 |\n| 乙國 | 3 | 3 |' },
  parts: [
    { text: { en: 'Which country has a comparative advantage in cloth? Explain.', zh: '哪個國家在生產布方面有比較優勢？試解釋。' }, marks: 4, scheme: lqScheme(lqPoint('Cost of cloth in A: 2 rice', '甲國布的成本：2 單位米', 1), lqPoint('Cost of cloth in B: 1 rice', '乙國布的成本：1 單位米', 1), lqPoint('B has the lower cost', '乙國成本較低', 2)), subParts: [] },
    { text: { en: 'Explain ONE gain from trade for Country A.', zh: '解釋甲國從貿易中得到的一項好處。' }, marks: 2, scheme: lqScheme(lqPoint('Consumes beyond its PPF', '消費可超越其生產可能曲線', 2)), subParts: [] },
  ],
});

/** u-28of: the write for ⚙ Parts 1, 3 marks: one part, the task under the stem. */
const SHORT_TASK = { en: 'Explain one effect of the rent ceiling on the quantity of flats rented.', zh: '解釋租金上限對出租單位數量的一項影響。' };
const SHORT = JSON.stringify({
  stem: { en: 'The government sets a rent ceiling below the equilibrium rent.', zh: '政府把租金上限定於均衡租金之下。' },
  parts: [{ text: SHORT_TASK, marks: 3, scheme: lqScheme(lqPoint('Rent below equilibrium', '租金低於均衡水平', 1), lqPoint('Quantity supplied falls: fewer flats rented', '供應量下降：出租單位減少', 2)), subParts: [] }],
});

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, idempotency-key', 'access-control-allow-methods': 'GET, POST' };
const json = (body, status = 200) => ({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
const CREDITS = { status: 'on', balance: 8787, model: 'gemini-4-hydrogen', rates: { creditsPerHkd: 100, hkdPerUsd: 7.8, inputPerMillionTokens: 1170, outputPerMillionTokens: 5850 }, estimates: { studioWorksheet: 280, importCheck: 50, translate: 15, answerKey: 80 }, extraPct: 10, buyUrl: `https://${MENTOR}/account#ai-credits`, pricingUrl: `https://${MENTOR}/pricing#ai-credits` };
/** Rewrite selected questions' reply (k-0827 step 4): each stem said again. */
const REWORD = JSON.stringify({ fields: [{ id: 'stem1', en: 'Reworded by the stand-in AI.', zh: '由替身 AI 改寫。' }], answer: '', keyFits: 'yes', keyWhy: { en: '', zh: '' }, summary: { en: 'Said it another way.', zh: '換了個說法。' } });

const BLOCKED = ['generativelanguage.googleapis.com', 'api.deepseek.com', 'dashscope-intl.aliyuncs.com', 'openrouter.ai', 'api.openai.com', 'api.anthropic.com', `www.${MENTOR}`, 'raw.githubusercontent.com', 'cdn.jsdelivr.net'];

/** The main paper (steps 1-9). */
const MAIN = {
  title: TITLE,
  docs: () => [paper(), ownPaper()],
  bank: `https://${BANK_HOST}/pastpaper-bank/`,
  reply(body, raw) {
    if (raw.includes('long-question-draft') && /\\?"numberOfParts\\?":\s*1\b/.test(raw)) return SHORT;
    return body.feature === 'studio.pick' ? pickOf(raw) : raw.includes('Task: question-rewrite.') ? REWORD : raw.includes('long-question-draft') ? LONG : LQ_DRAFT;
  },
};

// --- the fixtures of the ported checks ------------------------------------------------------------

/**
 * Step 10 (was question-chat-verify.mjs, u-x2xl, u-qjry, u-cq0j): an empty MC question, a long
 * question with marks and a scheme, and an MC question with words.
 */
function qcPaper() {
  return {
    ...base(),
    id: 'one-chat-qc',
    questions: [
      {
        id: 'eq',
        type: 'mcq',
        marks: 1,
        blocks: [{ kind: 'paragraph', id: 'eq0', text: empty() }],
        options: ['oa', 'ob', 'oc', 'od'].map((id) => ({ id, text: empty() })),
        answerIndex: 0,
      },
      {
        id: 'lq',
        type: 'structured',
        blocks: [{ kind: 'paragraph', id: 'lq0', text: t('The government sets a rent ceiling below the equilibrium rent for flats.', '政府為住宅單位設定低於均衡租金的租金上限。') }],
        parts: [
          {
            id: 'pa',
            blocks: [{ kind: 'paragraph', id: 'pa0', text: t('Explain why a shortage of flats arises.', '解釋為何會出現住宅單位短缺。') }],
            marks: 2,
            answer: t('At the ceiling, quantity demanded exceeds quantity supplied.', '在租金上限下，需求量大於供應量。'),
            scheme: { routes: [{ id: 'r1', groups: [{ id: 'g1', points: [{ id: 'k1', text: t('Qd > Qs at the ceiling', '在上限下需求量大於供應量'), marks: 1 }, { id: 'k2', text: t('Shortage', '短缺'), marks: 1 }] }] }] },
          },
          { id: 'pb', blocks: [{ kind: 'paragraph', id: 'pb0', text: t('Explain ONE effect on landlords.', '解釋對業主的一項影響。') }], marks: 2 },
        ],
      },
      {
        id: 'fq',
        type: 'mcq',
        marks: 1,
        blocks: [{ kind: 'paragraph', id: 'fq0', text: t('Which of the following is a free good?', '下列哪項是免費物品？') }],
        options: [
          { id: 'fa', text: t('Air on a mountain', '山上的空氣') },
          { id: 'fb', text: t('Tap water', '自來水') },
          { id: 'fc', text: t('A public park', '公園') },
          { id: 'fd', text: t('A textbook', '課本') },
        ],
        answerIndex: 0,
      },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'eq' }, { type: 'question', id: 'lq' }, { type: 'question', id: 'fq' }],
  };
}
const qcDraftReply = (refined) =>
  JSON.stringify({
    stem: { en: 'Which of the following will increase the demand for rice in Hong Kong?', zh: '下列哪項會令香港的白米需求增加？' },
    statements: [],
    options: [
      { en: refined ? 'A rise in household income, if rice is a normal good.' : 'A rise in household income.', zh: refined ? '若白米是正常物品，家庭收入上升。' : '家庭收入上升。' },
      { en: 'A fall in the price of rice.', zh: '白米價格下跌。' },
      { en: 'A rise in the cost of producing rice.', zh: '生產白米的成本上升。' },
      { en: 'A subsidy to rice farmers.', zh: '政府資助米農。' },
    ],
    answer: 0,
    explanation: { en: 'Rice is a normal good: a rise in income raises its demand.', zh: '白米是正常物品：收入上升令其需求增加。' },
    parts: [],
    summary: refined ? { en: 'Option A now says rice is a normal good.', zh: '選項 A 現在註明白米是正常物品。' } : { en: 'Wrote a question on what shifts demand.', zh: '擬寫了一條關於需求移動因素的題目。' },
  });
const QC_LQ_DRAFT = JSON.stringify({
  stem: { en: 'The government sets a rent ceiling on flats in a city.', zh: '政府為某城市的住宅單位設定租金上限。' },
  statements: [],
  options: [],
  answer: 0,
  explanation: { en: '', zh: '' },
  parts: [
    { stem: { en: 'Explain why a shortage of flats arises.', zh: '解釋為何會出現住宅單位短缺。' }, marks: 2, answer: { en: 'Qd exceeds Qs at the ceiling.', zh: '在上限下需求量大於供應量。' }, points: [{ text: { en: 'Qd > Qs', zh: '需求量大於供應量' }, marks: 1 }, { text: { en: 'Shortage', zh: '短缺' }, marks: 1 }] },
    { stem: { en: 'Explain ONE way flats may then be allocated.', zh: '解釋其後分配住宅單位的一個方法。' }, marks: 2, answer: { en: 'First come, first served.', zh: '先到先得。' }, points: [{ text: { en: 'A non-price method, explained', zh: '解釋一個非價格方法' }, marks: 2 }] },
  ],
  summary: { en: 'Wrote a rent ceiling question in two parts.', zh: '擬寫了兩個分題的租金上限題目。' },
});
const QC_MODIFY = JSON.stringify({
  fields: [{ id: 'p1', en: 'With the aid of a diagram, explain why a shortage of flats arises.', zh: '試以圖解釋為何會出現住宅單位短缺。' }],
  answer: '',
  marks: [{ id: 'm1', marks: 4 }, { id: 'm2', marks: 2 }, { id: 'm3', marks: 2 }],
  summary: { en: 'Part (a) now asks for a diagram and is worth 4 marks.', zh: '分題 (a) 現在要求繪圖，佔 4 分。' },
});
const QC_REWORD = JSON.stringify({
  fields: [{ id: 'p1', en: 'With the aid of a diagram, explain why 2 kinds of flats fall short.', zh: '試以圖解釋為何兩類住宅單位會出現短缺。' }],
  answer: '',
  keyFits: 'no',
  keyWhy: { en: 'The marking points speak of one market.', zh: '評分要點只談及一個市場。' },
  summary: { en: 'Reworded part (a).', zh: '改寫了分題 (a) 的說法。' },
});
const QC_FOCUS = JSON.stringify({
  fields: [
    { id: 'stem1', en: 'Which of the following is a public good?', zh: '下列哪項是公共物品？' },
    { id: 'C', en: 'A lighthouse', zh: '燈塔' },
  ],
  answer: 'C',
  keyFits: 'none',
  keyWhy: { en: '', zh: '' },
  summary: { en: 'Now tests public goods.', zh: '改為考核公共物品。' },
});
const QC = {
  title: 'Question chat verify',
  docs: () => [qcPaper()],
  bank: `http://localhost:${BANK_PORT}/`,
  reply(body, raw) {
    if (raw.includes('Task: question-rewrite.')) return raw.includes('\\"task\\":\\"focus\\"') ? QC_FOCUS : QC_REWORD;
    if (raw.includes('Task: question-modify.')) return QC_MODIFY;
    return raw.includes('\\"type\\":\\"long\\"') ? QC_LQ_DRAFT : qcDraftReply(raw.includes('\\"draft\\":'));
  },
};

/** Step 11 (was rewrite-verify.mjs, k-0687): an MC question and a long question, English and 中文. */
function rwPaper() {
  const option = (id, en, zh) => ({ id, text: t(en, zh) });
  return {
    ...base(),
    id: 'one-chat-rw',
    questions: [
      {
        id: 'mq',
        type: 'mcq',
        blocks: [{ kind: 'paragraph', id: 'mq0', text: t('Which of the following will increase the demand for rice in Hong Kong?', '下列哪項會令香港的白米需求增加？') }],
        options: [
          option('oa', 'A rise in household income, if rice is a normal good.', '若白米是正常物品，家庭收入上升。'),
          option('ob', 'A fall in the price of rice.', '白米價格下跌。'),
          option('oc', 'A rise in the cost of producing rice.', '生產白米的成本上升。'),
          option('od', 'A subsidy to rice farmers.', '政府資助米農。'),
        ],
        answerIndex: 0,
      },
      {
        id: 'lq',
        type: 'structured',
        blocks: [{ kind: 'paragraph', id: 'lq0', text: t('The government sets a rent ceiling below the equilibrium rent for flats.', '政府為住宅單位設定低於均衡租金的租金上限。') }],
        parts: [
          { id: 'pa', blocks: [{ kind: 'paragraph', id: 'pa0', text: t('Explain why a shortage of flats arises.', '解釋為何會出現住宅單位短缺。') }], marks: 2, answer: t('At the ceiling, quantity demanded exceeds quantity supplied.', '在租金上限下，需求量大於供應量。') },
          { id: 'pb', blocks: [{ kind: 'paragraph', id: 'pb0', text: t('With the aid of a diagram, explain the deadweight loss.', '試以圖解釋效率損失。') }], marks: 4 },
        ],
      },
    ],
    layout: [],
    flow: [{ type: 'question', id: 'mq' }, { type: 'question', id: 'lq' }],
  };
}
const RW_MC = JSON.stringify({
  fields: [
    { id: 'stem1', en: 'Which of the following will increase the supply of rice in Hong Kong?', zh: '下列哪項會令香港的白米供應增加？' },
    { id: 'A', en: 'A rise in the price of fertiliser.', zh: '肥料價格上升。' },
    { id: 'C', en: 'A fall in the cost of producing rice.', zh: '生產白米的成本下降。' },
  ],
  answer: 'C',
  keyFits: 'none',
  keyWhy: { en: '', zh: '' },
  summary: { en: 'Now tests what shifts supply, with the options turned to costs.', zh: '改為考核令供應移動的因素，選項改為成本。' },
});
const RW_LQ = JSON.stringify({
  fields: [
    { id: 'stem1', en: 'The government sets a minimum wage above the equilibrium wage for cleaners.', zh: '政府為清潔工人設定高於均衡工資的最低工資。' },
    { id: 'p1', en: 'Explain why a surplus of cleaners arises.', zh: '解釋為何會出現清潔工人過剩。' },
  ],
  answer: '',
  keyFits: 'no',
  keyWhy: { en: 'The answer explains a shortage of flats, not a surplus of labour.', zh: '答案解釋的是住宅單位短缺，而非勞工過剩。' },
  summary: { en: 'Now about a price floor in a labour market.', zh: '改為考核勞工市場的價格下限。' },
});
const RW = { title: 'Rewrite verify', docs: () => [rwPaper()], bank: `https://${BANK_HOST}/pastpaper-bank/`, reply: (body, raw) => (raw.includes('rent ceiling') ? RW_LQ : RW_MC) };

/**
 * Step 12 (the ✦ AI menu's one Write row, ⌘K, the quick buttons; k-0827 step 5): an MC question
 * with an explanation and a rationale (regen-explanation-verify's), two MC questions off the house
 * style (polish-verify's), a long question and an empty MC question. The stand-in AI is the one of
 * `ai-mock-server.mjs` (its answer writer and its wording enhancer), fed what the Mentor relay got.
 */
const mcq = (id, stem, options, answerIndex, extra = {}) => ({
  id,
  type: 'mcq',
  marks: 1,
  blocks: [{ kind: 'paragraph', id: `${id}-stem`, text: t(...stem) }],
  options: options.map((o, n) => ({ id: `${id}-o${n}`, text: t(...o.text), ...(o.rationale ? { rationale: t(...o.rationale) } : {}) })),
  answerIndex,
  ...extra,
});
function newPaper() {
  return {
    ...base(),
    id: 'one-chat-new',
    questions: [
      mcq('rq1', ['Which of the following is a public good?', '下列哪項是公共財品？'], [
        { text: ['Bread', '麵包'], rationale: ['Old: bread is a free good.', '舊：麵包是免費物品。'] },
        { text: ['Street lighting', '街燈'] },
        { text: ['A bus ride', '乘搭巴士'] },
        { text: ['Petrol', '汽油'] },
      ], 1, { explanation: t('Old: bread is shared by everyone.', '舊：麵包由所有人共用。') }),
      mcq('pq1', ['Suppose the price of Good X rises. Which one of the following will not happen?', '假設物品 X 的價格上升, 下面哪一個不會出現?'], [
        { text: ['Its quantity demanded falls.', '其需求量下降。'] },
        { text: ["Its demand curve doesn't shift.", '其需求曲線不會移動。'] },
        { text: ['Its supply is not affected.', '其供應不受影響。'] },
        { text: ['Its total revenue may rise.', '其總收入可能上升。'] },
      ], 1),
      mcq('pq2', ['A firm sells 1,000 units at $20 each. Which one of the following is correct?', '一家公司以每件 $20 出售 1,000 件產品. 下面哪一個是正確的?'], [
        { text: ['Its total revenue is $20,000.', '其總收入為 $20,000。'] },
        { text: ['Its total revenue is $2,000.', '其總收入為 $2,000。'] },
        { text: ["We can't tell its total revenue.", '無法得知其總收入。'] },
        { text: ['Its total revenue is $200.', '其總收入為 $200。'] },
      ], 0),
      {
        id: 'lq',
        type: 'structured',
        blocks: [{ kind: 'paragraph', id: 'l0', text: t('The government sets a rent ceiling below the equilibrium rent for flats.', '政府為住宅單位設定低於均衡租金的租金上限。') }],
        parts: [{ id: 'la', blocks: [{ kind: 'paragraph', id: 'la0', text: t('Explain why a shortage of flats arises.', '解釋為何會出現住宅單位短缺。') }], marks: 3, scheme: schemeOf([['Quantity demanded rises', '需求量上升', 1], ['Quantity supplied falls', '供應量下降', 1], ['Qd > Qs at the ceiling', '在上限租金下需求量大於供應量', 1]]) }],
      },
      { id: 'eq', type: 'mcq', marks: 1, blocks: [{ kind: 'paragraph', id: 'eq0', text: empty() }], options: ['oa', 'ob', 'oc', 'od'].map((id) => ({ id, text: empty() })), answerIndex: 0 },
    ],
    layout: [],
    flow: ['rq1', 'pq1', 'pq2', 'lq', 'eq'].map((id) => ({ type: 'question', id })),
  };
}
/** The Mentor relay's request, said to the stand-in provider of `ai-mock-server.mjs`. */
function viaMock(outer) {
  const body = outer.request ?? outer;
  const system = (body.systemInstruction?.parts ?? []).map((p) => p.text ?? '').join('');
  const user = (body.contents ?? []).at(-1)?.parts?.map((p) => p.text ?? '').join('') ?? '';
  const completion = mockReply({ messages: [{ role: 'system', content: system }, { role: 'user', content: user }] });
  return completion.choices[0].message.content;
}
const NEW = {
  title: 'New doors verify',
  docs: () => [newPaper()],
  bank: `https://${BANK_HOST}/pastpaper-bank/`,
  reply: (body, raw) => (body.feature === 'studio.pick' ? pickOf(raw) : raw.includes('Task: question-rewrite.') ? REWORD : viaMock(body)),
};


// --- the dev server ------------------------------------------------------------------------------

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
const bank = await startBank(BANK_PORT, `http://localhost:${BANK_PORT}/`);
const browser = await chromium.launch({ channel: 'chrome', executablePath: process.env.CHROME ?? '/opt/google/chrome/chrome' });

const DEVICES = {
  mac: { viewport: { width: 1440, height: 900 }, touch: false, lang: 'en' },
  zh: { viewport: { width: 1440, height: 900 }, touch: false, lang: 'zh' },
  ipad: { viewport: { width: 1180, height: 820 }, touch: true, lang: 'en' },
  ipadp: { viewport: { width: 820, height: 1180 }, touch: true, lang: 'en' },
  split: { viewport: { width: 678, height: 1024 }, touch: true, lang: 'en' },
  iphone: { viewport: { width: 393, height: 852 }, touch: true, mobile: true, lang: 'en' },
  iphonezh: { viewport: { width: 393, height: 852 }, touch: true, mobile: true, lang: 'zh' },
};

/**
 * One paper per browser context (so each step's relay counts are its own). `fx`: the papers
 * (`docs`, the first is opened by its `title`), the Past paper bank url (`bank`; the made-up pack
 * is answered by this script when it is `bank.test`) and `reply(body, raw)`, the stand-in's answer.
 */
async function open(device, fx = MAIN) {
  const zh = device.lang === 'zh';
  const docs = fx.docs();
  const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 2, hasTouch: device.touch, isMobile: Boolean(device.mobile) });
  context.setDefaultTimeout(20_000);
  const index = JSON.stringify(docs.map((d) => ({ id: d.id, title: d.name ?? fx.title, updatedAt: d.updatedAt })));
  await context.addInitScript(
    ([version, idx, entries, ui, token, bank]) => {
      if (!localStorage.getItem('econ-worksheet-index')) {
        localStorage.setItem('econ-worksheet-last-seen-version', version);
        localStorage.setItem('econgen.settings.language', JSON.stringify({ v: 1, ui, paper: 'both' }));
        localStorage.setItem('econgen.settings.pastPapers', JSON.stringify({ v: 1, mode: 'custom', url: bank }));
        localStorage.setItem('econ-worksheet-index', idx);
        for (const [key, body] of entries) localStorage.setItem(key, body);
        localStorage.setItem('econgen.secret.ai:mentor', token);
        localStorage.setItem('econgen.settings.ai', JSON.stringify({ provider: 'mentor', ownProvider: 'gemini' }));
      }
      delete window.showSaveFilePicker;
    },
    [APP_VERSION, index, docs.map((d) => [`econ-worksheet:${d.id}`, JSON.stringify(d)]), zh ? 'zh-HK' : 'en', TOKEN, fx.bank],
  );
  const relay = { generates: [], raws: [], other: [], leaks: [] };
  await context.route((url) => url.hostname === BANK_HOST, (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^\/pastpaper-bank\//, '');
    const file = normalize(join(PACK_DIR, path));
    if (!file.startsWith(PACK_DIR) || !existsSync(file)) return route.fulfill({ status: 404, headers: CORS, body: 'not found' });
    return route.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: readFileSync(file, 'utf8') });
  });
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
      relay.generates.push({ feature: body.feature, raw });
      relay.raws.push(raw);
      const reply = fx.reply(body, raw);
      const response = { candidates: [{ content: { role: 'model', parts: [{ text: reply }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 6200, candidatesTokenCount: 900 } };
      const receipt = { requestId: `req_${relay.generates.length}`, model: 'gemini-4-hydrogen', charged: 12, balance: 8775, estimated: false };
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
  await page.getByRole('button', { name: new RegExp(fx.title) }).first().click();
  await page.waitForSelector('#print-root .paper', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  return { context, page, errors, relay };
}

const WORDS = {
  en: { draft: 'Draft this question…', use: 'Use as reference', paper: 'This paper', mine: 'My questions', accept: 'Accept', content: /^Content/ },
  zh: { draft: '擬寫這條題目…', use: '用作參考', paper: '這份試卷', mine: '我的題目', accept: '接受', content: /^內容/ },
};

const storedDoc = (page) => page.evaluate((id) => JSON.parse(localStorage.getItem(`econ-worksheet:${id}`) ?? '{}'), DOC_ID);

/** Toasts ("Question 3 updated") can sit over the composer's chips: close them first. */
async function closeToastsNow(page) {
  for (const close of await page.locator('[data-notice] button[aria-label="Dismiss notification"], [data-notice] button[aria-label="關閉通知"]').all()) await close.click({ timeout: 2000 }).catch(() => {});
  await page.waitForTimeout(300);
}

/** ⌘K: types `text` and runs command `id`; false when the palette has no such command. */
async function runCommand(page, text, id) {
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('[data-command-palette]').waitFor();
  await page.keyboard.type(text);
  await page.waitForTimeout(500);
  const option = page.locator(`[data-command="${id}"]`);
  const found = (await option.count()) === 1;
  if (found) await option.click();
  else await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
  return found;
}

async function press(locator, touch) {
  await locator.scrollIntoViewIfNeeded();
  if (touch) await locator.tap();
  else await locator.click();
}

// --- what the ported steps share -----------------------------------------------------------------

/** How a layout reaches a question and its ✦ AI chip: on the page, or (narrow) through the sidebar's Content list. */
function makeKit(page, device, rowText) {
  const narrow = device.viewport.width < 800;
  // A narrow window folds the sidebar to a strip (k-0824): open it before touching anything in it.
  const openSidebar = async () => {
    const strip = page.locator('[data-side-panel-place="strip"] > div > button').first();
    if (await strip.isVisible().catch(() => false)) {
      await press(strip, device.touch);
      await page.waitForTimeout(400);
    }
  };
  const pick = async (id) => {
    if (narrow) {
      await openSidebar();
      await press(page.locator('[data-sidebar-tab="content"]').first(), true);
      await page.waitForTimeout(400);
      await press(page.locator('aside').getByText(rowText[id]).filter({ visible: true }).first(), true);
      await page.waitForTimeout(400);
      // A question already selected: the list stays on Content, so its own tab is tapped for its panel (and its ✦ AI).
      const edit = page.locator('[data-sidebar-tab="edit"]').first();
      if ((await edit.getAttribute('aria-selected')) !== 'true') await press(edit, true);
    } else await press(page.locator(`#print-root [data-question-id="${id}"]`).first(), device.touch);
    await page.waitForTimeout(700);
  };
  const chipFor = (id) => page.locator(narrow ? `aside [data-question-ai="${id}"]` : `#print-root [data-question-ai="${id}"]`).first();
  /** The ✦ AI menu is open: closes it (a touch screen keeps it until a tap outside). */
  const closeMenu = async () => {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    if (await page.locator('[data-verb]').first().isVisible().catch(() => false)) {
      const edit = page.locator('[data-sidebar-tab="edit"]').first();
      if (await edit.isVisible().catch(() => false)) await press(edit, device.touch);
      await page.waitForTimeout(400);
    }
  };
  /** Nothing selected: the whole paper is the scope again. */
  const clearSelection = async () => {
    if (narrow) await openSidebar();
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    await page.keyboard.press('Escape');
    await page.locator('#print-root .paper').first().click({ position: { x: 5, y: 5 } }).catch(() => {});
    await page.waitForTimeout(500);
    // The Question tab's close button, beside its ✦ AI button, clears a selection the page did not (narrow windows).
    if (narrow) {
      const edit = page.locator('[data-sidebar-tab="edit"]').first();
      if (await edit.isVisible().catch(() => false)) await press(edit, device.touch);
      await page.waitForTimeout(300);
      const close = page.locator('aside [data-question-ai] + button').first();
      if (await close.isVisible().catch(() => false)) await press(close, device.touch);
      await page.waitForTimeout(400);
    }
  };
  /** ⌘A selects every question of the page; the toolbar's ✦ AI door then opens its menu. */
  const selectAllAndOpenDoor = async () => {
    await page.keyboard.press('Escape').catch(() => {});
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    await page.keyboard.press('ControlOrMeta+a');
    await page.waitForTimeout(700);
    await press(page.locator('[data-ai-door]:visible').first(), device.touch);
    await page.waitForTimeout(700);
  };
  return { narrow, openSidebar, pick, chipFor, closeMenu, clearSelection, selectAllAndOpenDoor };
}

/** The verbs that were the ✦ AI menu's writing rows before k-0827 step 5 (and Regenerate explanation, now a chat button). */
const GONE_ROWS = ['write.draft', 'write.modify', 'write.rewrite', 'create.studio', 'create.lqDraft', 'write.explanation'];
const verbsInMenu = (page) => page.locator('[data-verb]').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-verb')));
const goneRows = async (page) => (await verbsInMenu(page)).filter((v) => GONE_ROWS.includes(v));

const WORDS2 = {
  en: { write: 'Write with AI…', undo: 'Undo', accept: 'Accept', replaced: 'Replaced by the next proposal', marks: '4 marks', use: 'Use as reference', fromSettings: 'Draft it from the settings', focusAsk: 'What should it test instead?', keyWarn: 'The AI reads C as the answer now, not A', answerWarn: 'The answer or marking scheme may no longer fit', numbersWarn: 'a number changed', before: 'Before', after: 'After', focusLabel: 'What should it focus on?', rwKey: 'The AI reads C as the answer now', rwAnswer: 'The answer or marking scheme may no longer fit', draftCmd: 'Draft this question', modifyCmd: 'Modify this question', lqCmd: 'Draft an LQ', writeCmd: 'Write with AI', regenCmd: 'Regenerate explanation', explainHead: 'new explanations', wordHead: 'suggested changes', discard: 'Discard' },
  zh: { write: '用 AI 擬題…', undo: '復原', accept: '接受', replaced: '已由下一個建議取代', marks: '4 分', use: '用作參考', fromSettings: '按設定擬寫', focusAsk: '要改為考核甚麼？', keyWarn: 'AI 認為答案現在是 C，而非 A', answerWarn: '答案或評分準則可能已不適用', numbersWarn: '數字有改動', before: '原文', after: '修改後', focusLabel: '要考核甚麼？', rwKey: 'AI 認為答案現在是 C', rwAnswer: '答案或評分準則可能已不適用', draftCmd: '擬寫這條題目', modifyCmd: '修改這條題目', lqCmd: '草擬 LQ', writeCmd: '用 AI 擬題', regenCmd: '重寫解釋', explainHead: '段新的解釋', wordHead: '項建議修改', discard: '捨棄' },
};

const docOf = (page, id) => page.evaluate((d) => JSON.parse(localStorage.getItem(`econ-worksheet:${d}`) ?? '{}'), id);
const waitSaved = (page) => page.waitForTimeout(2500);
const idle = async (page) => {
  await page.locator('[data-turn="ai"][data-status="working"]').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(500);
};

/** A step with its own paper and browser context: a failure is one check, the next step still runs. */
async function ownStep(name, label, fixture, body) {
  const device = DEVICES[name];
  const L = `[${name}]`;
  let page;
  try {
    const opened = await open(device, fixture);
    page = opened.page;
    const shot = (step) => page.screenshot({ path: join(OUT, `${name}-${step}.png`) });
    await body({ ...opened, device, L, w: WORDS2[device.lang], shot, name });
    check(`${L} ${label} no page errors`, opened.errors.length === 0, opened.errors.join(' | '));
    check(`${L} ${label} nothing escaped to a real AI host`, opened.relay.leaks.length === 0 && opened.relay.other.length === 0, [...opened.relay.leaks, ...opened.relay.other].join(' '));
  } catch (error) {
    await page?.screenshot({ path: join(OUT, `${name}-${label}-error.png`) }).catch(() => {});
    check(`${L} ${label} ran to the end`, false, String(error?.message ?? error).split('\n').slice(0, 14).join(' / '));
  } finally {
    await page?.context().close().catch(() => {});
  }
}

// --- step 10: Draft and Modify this question (was question-chat-verify.mjs) -----------------------

async function step10({ page, relay, device, L, w, shot }) {
  const kit = makeKit(page, device, { eq: /^Untitled question|^未命名題目/, lq: /^The government sets a re|^政府為住宅/, fq: /^Which of the following is a fr|^下列哪項是免/ });
  const narrow = kit.narrow;
  const DOC = 'one-chat-qc';
  const panelOn = (attr, id) => page.locator(`aside [data-write-panel]:has([${attr}="${id}"])`);
  const chat = page.locator('aside [data-write-panel]:has([data-question-chat])');
  const openSettings = async (on) => {
    if (await page.locator('[data-chat-settings-pop]').count()) return;
    await press(on.locator('[data-chat-settings]'), device.touch);
    await page.locator('[data-chat-settings-pop]').waitFor();
  };
  const closeSettings = async () => {
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(250);
  };
  const say = async (text) => {
    await chat.locator('[data-chat-input]').fill(text);
    await press(chat.locator('[data-chat-send]'), device.touch);
    await idle(page);
  };
  const doc = () => docOf(page, DOC);
  const writeRow = page.locator('[data-verb="write.chat"]');
  const fitsPane = async (what, el) => {
    const box = await el.boundingBox();
    check(`${L} ${what} fits the window`, Boolean(box) && box.x >= -1 && box.x + box.width <= device.viewport.width + 1 && box.y + box.height <= device.viewport.height + 1, JSON.stringify(box));
  };

  // 1. The empty MC question's ✦ AI: its menu has one Write row, highlighted (was: Draft highlighted, Modify greyed).
  await kit.pick('eq');
  const chip = kit.chipFor('eq');
  check(`${L} 10.1 the empty question shows its ✦ AI`, (await chip.count()) === 1 && (await chip.isVisible()));
  await press(chip, device.touch);
  await page.waitForTimeout(700);
  check(`${L} 10.1 the chip's menu has one Write row, "${w.write}", highlighted and runnable`, (await writeRow.count()) === 1 && ((await writeRow.getAttribute('class')) ?? '').includes('bg-surface-hover') && (await writeRow.locator('[data-reason]').count()) === 0 && (await writeRow.innerText()).includes(w.write));
  check(`${L} 10.1 no Draft / Modify / Rewrite rows beside it`, (await goneRows(page)).length === 0, (await goneRows(page)).join());
  const menuBox = await page.getByRole('dialog').first().boundingBox();
  check(`${L} 10.1 the menu fits the screen`, Boolean(menuBox) && menuBox.x >= 0 && menuBox.x + menuBox.width <= device.viewport.width + 1, JSON.stringify(menuBox));
  await shot('10-1-menu-empty-question');

  // 2. Write with AI…: no dialog; the sidebar's ✦ Write tab opens on this question as a Draft.
  await press(writeRow, device.touch);
  const pane = panelOn('data-question-draft', 'eq');
  await pane.waitFor();
  await page.waitForTimeout(500);
  check(`${L} 10.2 Write with AI… opens Draft in the ✦ Write tab`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1);
  check(`${L} 10.2 no dialog over the paper`, (await page.getByRole('dialog').count()) === 0);
  await openSettings(pane);
  check(`${L} 10.2 the settings are there: key point, level, MC form, references`, (await pane.locator('[data-draft-keypoint]').count()) === 1 && (await pane.locator('[data-draft-setting="level"]').count()) === 1 && (await pane.locator('[data-draft-setting="form"]').count()) === 1 && (await pane.locator('[data-draft-add-ref]').count()) === 1);
  await fitsPane('10.2 the Draft pane', pane);
  if (device.touch) {
    const small = await pane.locator('[data-draft-setting] button, [data-draft-add-ref], [data-draft-close], [data-chat-send]').evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => `${el.textContent?.trim()} ${Math.round(el.getBoundingClientRect().height)}`));
    check(`${L} 10.2 its controls are 44 px tall on touch`, small.length === 0, small.join(', '));
  }
  await shot('10-2-draft-settings');

  // 3. Change the level and add a past paper question as a reference, through the tab's own picker.
  await press(pane.locator('[data-draft-setting="level"] button').nth(2), device.touch);
  check(`${L} 10.3 Harder is chosen`, (await pane.locator('[data-draft-setting="level"] button').nth(2).getAttribute('aria-pressed')) === 'true');
  await closeSettings();
  await press(pane.locator('[data-draft-add-ref]'), device.touch);
  await page.locator('[data-reference-picker]').waitFor();
  const card = page.locator('[data-reference-card]').first();
  if (!(await card.waitFor({ timeout: 8_000 }).then(() => true, () => false))) {
    await press(page.locator('[data-reference-rail] [data-pastpaper-topic]:not([data-pastpaper-topic=""])').first(), device.touch);
    await card.waitFor({ timeout: 15_000 });
  }
  const refLabel = (await card.getAttribute('data-reference-card')) ?? '';
  await press(card, device.touch);
  await press(page.locator('[data-reference-picker]').getByRole('button', { name: w.use }), device.touch);
  await page.locator('[data-reference-picker]').waitFor({ state: 'detached' });
  check(`${L} 10.3 the reference is in the settings`, (await pane.locator('[data-draft-refs="1"]').count()) === 1, refLabel);
  await shot('10-3-reference-added');

  // 4. Draft with an empty box: the settings go with the request; a proposal; nothing written yet.
  const before = JSON.stringify((await doc()).questions);
  await press(pane.locator('[data-chat-send]'), device.touch);
  await idle(page);
  check(`${L} 10.4 one AI call, tagged rewrite`, relay.generates.length === 1 && relay.generates[0].feature === 'rewrite', `${relay.generates.length} ${relay.generates[0]?.feature}`);
  const raw = relay.raws[0] ?? '';
  check(`${L} 10.4 it carried the settings: Harder and the reference`, raw.includes('\\"level\\":\\"harder\\"') && raw.includes(refLabel), raw.slice(0, 300));
  check(`${L} 10.4 the empty box reads "${w.fromSettings}"`, (await pane.getByText(w.fromSettings).count()) === 1);
  check(`${L} 10.4 the proposal shows the whole question in the tab`, (await pane.locator('[data-proposal="draft"] [data-draft-preview="mc"]').count()) === 1);
  check(`${L} 10.4 nothing changed before Accept`, JSON.stringify((await doc()).questions) === before);
  await fitsPane('10.4 the pane with a proposal', pane);
  await shot('10-4-draft-proposal');

  // 5. A follow-up refines it; the first proposal is marked replaced.
  await say(device.lang === 'zh' ? '選項 A 註明白米是正常物品' : 'Say in A that rice is a normal good');
  check(`${L} 10.5 the follow-up sent the waiting draft`, relay.generates.length === 2 && (relay.raws[1] ?? '').includes('\\"draft\\":'));
  check(`${L} 10.5 the first proposal reads "${w.replaced}"`, (await pane.getByText(w.replaced, { exact: true }).count()) === 1);
  await shot('10-5-follow-up');

  // 6. Accept writes this question in place (no new question); Undo puts it back; ✕ ends it.
  await press(pane.locator('[data-chat-accept]').last(), device.touch);
  await waitSaved(page);
  let now = await doc();
  check(`${L} 10.6 still three questions, the same ids`, now.questions.map((q) => q.id).join() === 'eq,lq,fq', now.questions.map((q) => q.id).join());
  check(`${L} 10.6 Accept wrote the draft into it`, now.questions[0].options[0].text.en.map((r) => r.text).join('').includes('normal good'));
  await shot('10-6-accepted');
  await press(pane.getByRole('button', { name: w.undo, exact: true }), device.touch);
  await waitSaved(page);
  now = await doc();
  check(`${L} 10.6 Undo empties it again`, now.questions[0].options[0].text.en.length === 0, JSON.stringify(now.questions[0].options[0].text));
  await press(pane.locator('[data-draft-close]'), device.touch);
  await page.waitForTimeout(500);
  check(`${L} 10.6 ✕ ends the question chat and stays in the ✦ Write tab`, (await pane.count()) === 0 && (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1);

  // 7. The long question: Draft (⌘K's Draft this question…, since the ✦ AI chip opens Modify on a question with words) with its marks and parts.
  await kit.pick('lq');
  check(`${L} 10.7 ⌘K finds Draft this question…`, await runCommand(page, w.draftCmd, 'more:draft'));
  if (narrow) await kit.openSidebar();
  const lqPane = panelOn('data-question-draft', 'lq');
  await lqPane.waitFor();
  await openSettings(lqPane);
  const pressed = async (setting) => (await lqPane.locator(`[data-draft-setting="${setting}"] [aria-pressed="true"]`).innerText()).trim();
  check(`${L} 10.7 a long question's settings: its 4 marks and 2 parts, no MC form`, (await pressed('marks')) === '4' && (await pressed('parts')) === '2' && (await lqPane.locator('[data-draft-setting="form"]').count()) === 0, `${await pressed('marks')} ${await pressed('parts')}`);
  await shot('10-7-lq-draft-settings');
  await closeSettings();
  await press(lqPane.locator('[data-chat-send]'), device.touch);
  await idle(page);
  check(`${L} 10.7 it asked for 4 marks in 2 parts`, (relay.raws.at(-1) ?? '').includes('\\"marks\\":4,\\"parts\\":2'), (relay.raws.at(-1) ?? '').slice(-400));
  check(`${L} 10.7 the proposal shows the long question`, (await lqPane.locator('[data-proposal="draft"] [data-draft-preview="lq"]').count()) === 1);
  await shot('10-8-lq-draft-proposal');
  await press(lqPane.locator('[data-chat-accept]').last(), device.touch);
  await waitSaved(page);
  now = await doc();
  check(`${L} 10.7 Accept wrote it in place`, now.questions.map((q) => q.id).join() === 'eq,lq,fq' && now.questions[1].parts[1].blocks[0].text.en.map((r) => r.text).join('').includes('allocated'));
  await press(lqPane.getByRole('button', { name: w.undo, exact: true }), device.touch);
  await waitSaved(page);
  await press(lqPane.locator('[data-draft-close]'), device.touch);
  await page.waitForTimeout(400);

  // 8. Write with AI… on the same long question (it has words) opens Modify in the ✦ Write tab: no dialog, its quick actions over the box.
  await kit.pick('lq');
  await press(kit.chipFor('lq'), device.touch);
  await page.waitForTimeout(600);
  check(`${L} 10.8 a question with words: the chip's menu has the one Write row, highlighted`, (await writeRow.count()) === 1 && ((await writeRow.getAttribute('class')) ?? '').includes('bg-surface-hover') && (await goneRows(page)).length === 0);
  await press(writeRow, device.touch);
  const modPane = panelOn('data-question-chat', 'lq');
  await modPane.waitFor();
  await page.waitForTimeout(400);
  check(`${L} 10.8 it opens Modify in the ✦ Write tab`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1 && (await modPane.locator('[data-question-target="lq"][data-target-mode="modify"]').count()) === 1);
  check(`${L} 10.8 no dialog over the paper`, (await page.getByRole('dialog').count()) === 0);
  check(`${L} 10.8 Change the focus and Reword are offered`, (await modPane.locator('button[data-quick="focus"]').count()) === 1 && (await modPane.locator('button[data-quick="reword"]').count()) === 1);
  check(`${L} 10.8 no Draft settings in Modify`, (await modPane.locator('[data-draft-settings], [data-chat-settings]').count()) === 0);
  if (device.touch) {
    const small = await modPane.locator('[data-quick], [data-draft-close], [data-chat-send]').evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => `${el.textContent?.trim()} ${Math.round(el.getBoundingClientRect().height)}`));
    check(`${L} 10.8 its controls are 44 px tall on touch`, small.length === 0, small.join(', '));
  }
  await fitsPane('10.8 the Modify pane', modPane);
  await shot('10-9-lq-modify-pane');
  await say(device.lang === 'zh' ? '分題 (a) 要求繪圖，改為 4 分' : 'Make (a) ask for a diagram, worth 4 marks');
  check(`${L} 10.8 the request was Modify`, (relay.raws.at(-1) ?? '').includes('Task: question-modify.'));
  check(`${L} 10.8 the card shows the marks that change`, (await modPane.locator('[data-mark-change]').count()) === 3 && (await modPane.getByText(w.marks).count()) >= 1);
  await shot('10-10-lq-modify');
  await press(modPane.locator('[data-chat-accept]').last(), device.touch);
  await waitSaved(page);
  now = await doc();
  const pa = now.questions[1].parts[0];
  check(`${L} 10.8 Accept wrote (a)'s marks and its points'`, pa.marks === 4 && pa.scheme.routes[0].groups[0].points.map((p) => p.marks).join() === '2,2', JSON.stringify([pa.marks, pa.scheme.routes[0].groups[0].points.map((p) => p.marks)]));
  check(`${L} 10.8 and (a)'s words`, pa.blocks[0].text.en.map((r) => r.text).join('').startsWith('With the aid of a diagram'));
  await shot('10-11-lq-accepted');

  // 9. Reword: sent at once as Rewrite's request; Before / After, the warnings; nothing written before Accept.
  const beforeReword = JSON.stringify((await doc()).questions);
  await press(modPane.locator('button[data-quick="reword"]'), device.touch);
  await idle(page);
  const rewordRaw = relay.raws.at(-1) ?? '';
  check(`${L} 10.9 Reword went as Rewrite's request, task reword, tagged rewrite`, rewordRaw.includes('Task: question-rewrite.') && rewordRaw.includes('\\"task\\":\\"reword\\"') && relay.generates.at(-1)?.feature === 'rewrite', rewordRaw.slice(0, 200));
  check(`${L} 10.9 the answer and scheme went read-only`, rewordRaw.includes('\\"key\\":['), rewordRaw.slice(-300));
  check(`${L} 10.9 the bubble names Reword`, (await modPane.locator('[data-turn="teacher"] [data-quick="reword"]').count()) === 1);
  const rewordCard = modPane.locator('[data-proposal="modify"]').last();
  check(`${L} 10.9 the card shows ${w.before} / ${w.after}`, (await rewordCard.locator('[data-before-after]').count()) >= 1 && (await rewordCard.getByText(w.before, { exact: true }).count()) >= 1 && (await rewordCard.getByText(w.after, { exact: true }).count()) >= 1);
  check(`${L} 10.9 the number and answer warnings show`, (await rewordCard.locator('[data-warning="numbers"]').count()) === 1 && (await rewordCard.getByText(w.numbersWarn, { exact: false }).count()) === 1 && (await rewordCard.getByText(w.answerWarn, { exact: false }).count()) === 1);
  check(`${L} 10.9 nothing changed before Accept`, JSON.stringify((await doc()).questions) === beforeReword);
  await fitsPane('10.9 the pane with a Reword card', modPane);
  await shot('10-12-lq-reword');
  await press(rewordCard.locator('[data-chat-accept]'), device.touch);
  await waitSaved(page);
  now = await doc();
  check(`${L} 10.9 Accept wrote the reworded (a), marks kept`, now.questions[1].parts[0].blocks[0].text.en.map((r) => r.text).join('').includes('2 kinds of flats') && now.questions[1].parts[0].marks === 4);
  await press(rewordCard.getByRole('button', { name: w.undo, exact: true }), device.touch);
  await waitSaved(page);
  check(`${L} 10.9 Undo puts it back`, JSON.stringify((await doc()).questions) === beforeReword);
  // 9b. A proposal the question moved on from: Reword again, then undo step 8's accept with ⌘Z.
  await press(modPane.locator('button[data-quick="reword"]'), device.touch);
  await idle(page);
  const waitingCard = modPane.locator('[data-proposal="modify"]').last();
  check(`${L} 10.9b a second Reword waits with its Accept`, (await waitingCard.locator('[data-chat-accept]').count()) === 1);
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.keyboard.press('ControlOrMeta+z');
  await page.waitForTimeout(800);
  check(`${L} 10.9b the undo took (a) back to before Modify`, (await doc()).questions[1].parts[0].marks === 2 || (await waitSaved(page), (await doc()).questions[1].parts[0].marks === 2));
  check(`${L} 10.9b the card says the question changed, Re-run and Discard, no Accept`, (await waitingCard.locator('[data-proposal-changed]').count()) === 1 && (await waitingCard.locator('[data-chat-accept]').count()) === 0 && (await waitingCard.locator('[data-chat-rerun]').count()) === 1);
  await shot('10-12b-changed-since');
  const callsBefore = relay.generates.length;
  await press(waitingCard.locator('[data-chat-rerun]'), device.touch);
  await idle(page);
  check(`${L} 10.9b Re-run asked again, and the new card can be accepted`, relay.generates.length === callsBefore + 1 && (await modPane.locator('[data-proposal="modify"]').last().locator('[data-chat-accept]').count()) === 1);
  await press(modPane.locator('[data-proposal="modify"]').last().locator('[data-chat-discard]'), device.touch);
  await press(modPane.locator('[data-draft-close]'), device.touch);
  await page.waitForTimeout(400);
  check(`${L} 10.9 ✕ ends the question chat and stays in the ✦ Write tab`, (await modPane.count()) === 0 && (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1);

  // 10. An MC question with words: the one Write row highlighted, no Rewrite row; Change the focus asks, sends, flags the key.
  await kit.pick('fq');
  await shot('10-13-mc-picked');
  await press(kit.chipFor('fq'), device.touch);
  await page.waitForTimeout(600);
  check(`${L} 10.10 one question: the one Write row highlighted, no Draft / Modify / Rewrite row`, (await writeRow.count()) === 1 && ((await writeRow.getAttribute('class')) ?? '').includes('bg-surface-hover') && (await goneRows(page)).length === 0);
  await shot('10-13b-mc-menu');
  await press(writeRow, device.touch);
  const fqPane = panelOn('data-question-chat', 'fq');
  await fqPane.waitFor();
  check(`${L} 10.10 it opens Modify on the question`, (await fqPane.locator('[data-question-target="fq"][data-target-mode="modify"]').count()) === 1);
  await press(fqPane.locator('button[data-quick="focus"]'), device.touch);
  await fqPane.locator('[data-quick-asking="focus"]').waitFor();
  check(`${L} 10.10 Change the focus asks "${w.focusAsk}"`, (await fqPane.getByText(w.focusAsk, { exact: false }).count()) === 1);
  check(`${L} 10.10 the box waits for an answer`, await fqPane.locator('[data-chat-send]').isDisabled());
  await shot('10-14-mc-focus-ask');
  const beforeFocus = JSON.stringify((await doc()).questions);
  await fqPane.locator('[data-chat-input]').fill(device.lang === 'zh' ? '改考公共物品' : 'public goods instead');
  await press(fqPane.locator('[data-chat-send]'), device.touch);
  await idle(page);
  const focusRaw = relay.raws.at(-1) ?? '';
  check(`${L} 10.10 it went as Rewrite's request with the new focus`, focusRaw.includes('\\"task\\":\\"focus\\"') && focusRaw.includes(device.lang === 'zh' ? '改考公共物品' : 'public goods instead'), focusRaw.slice(0, 300));
  const focusCard = fqPane.locator('[data-proposal="modify"]').last();
  check(`${L} 10.10 the card flags the key the AI now reads, and the key is not moved`, (await focusCard.locator('[data-warning="key"]').count()) === 1 && (await focusCard.getByText(w.keyWarn, { exact: false }).count()) === 1 && (await focusCard.locator('[data-answer-move]').count()) === 0);
  check(`${L} 10.10 nothing changed before Accept`, JSON.stringify((await doc()).questions) === beforeFocus);
  await fitsPane('10.10 the pane with a Change the focus card', fqPane);
  await shot('10-15-mc-focus-card');
  await press(focusCard.locator('[data-chat-discard]'), device.touch);
  await waitSaved(page);
  check(`${L} 10.10 Discard writes nothing`, JSON.stringify((await doc()).questions) === beforeFocus);
  await press(fqPane.locator('[data-draft-close]'), device.touch);
  await page.waitForTimeout(300);
}

// --- step 11: several questions through Write with AI… (was rewrite-verify.mjs) -------------------

async function step11({ page, relay, device, L, w, shot }) {
  const kit = makeKit(page, device, { mq: /^Which of the following will inc|^下列哪項會令香/, lq: /^The government sets a re|^政府為住宅/ });
  const narrow = kit.narrow;
  const DOC = 'one-chat-rw';
  const writeRow = page.locator('[data-verb="write.chat"]');
  const stored = () => page.evaluate((id) => localStorage.getItem(`econ-worksheet:${id}`), DOC);
  const stemOf = (qi) => page.evaluate(([id, i]) => JSON.parse(localStorage.getItem(`econ-worksheet:${id}`) ?? '{}').questions?.[i]?.blocks?.[0]?.text?.en?.map((r) => r.text).join(''), [DOC, qi]);

  // 1. Select the MC question: its ✦ AI chip appears at its corner (the panel's button on a narrow screen).
  await kit.pick('mq');
  await page.waitForTimeout(700);
  const chip = kit.chipFor('mq');
  check(`${L} 11.1 the selected question shows its ✦ AI ${narrow ? 'button in its panel' : 'chip'}`, (await chip.count()) === 1 && (await chip.isVisible()));
  check(`${L} 11.1 the question's panel has its ✦ AI button too`, (await page.locator('aside [data-question-ai="mq"]').count()) === 1);
  await shot('11-1-question-chip');

  // 2. The chip opens the ✦ AI menu for this question: the one Write row, highlighted; no Rewrite row.
  await press(chip, device.touch);
  await page.waitForTimeout(700);
  const menu = page.getByRole('dialog', { name: /AI/ });
  check(`${L} 11.2 one question: no Rewrite row (nor Draft / Modify)`, (await goneRows(page)).length === 0, (await goneRows(page)).join());
  check(`${L} 11.2 "${w.write}" is the one Write row, highlighted (preselected)`, (await writeRow.count()) === 1 && ((await writeRow.getAttribute('class')) ?? '').includes('bg-surface-hover'));
  const box = await menu.first().boundingBox();
  check(`${L} 11.2 the menu fits the screen`, Boolean(box) && box.x >= 0 && box.x + box.width <= device.viewport.width + 1, JSON.stringify(box));
  await shot('11-2-menu-one-question');
  await kit.closeMenu();

  // 3-6. Several questions: ⌘A selects both (the page's multi-select); the toolbar's ✦ AI offers Write with AI… for them.
  await kit.selectAllAndOpenDoor();
  check(`${L} 11.3 two questions: "${w.write}" is offered and runnable, counting 2`, (await writeRow.count()) === 1 && (await writeRow.innerText()).includes(w.write) && /\b2\b/.test(await writeRow.innerText()) && (await writeRow.locator('[data-reason]').count()) === 0, (await writeRow.count()) ? await writeRow.innerText() : 'absent');
  check(`${L} 11.3 no Draft / Modify / Rewrite rows for two`, (await goneRows(page)).length === 0, (await goneRows(page)).join());
  await shot('11-3-menu-two-questions');

  // 4. The ✦ Write chat with both questions as its target.
  await press(writeRow, device.touch);
  if (narrow) await kit.openSidebar();
  const chat = page.locator('aside [data-write-panel]:has([data-rewrite-target])');
  await chat.waitFor();
  await page.waitForTimeout(500);
  check(`${L} 11.4 it opens the ✦ Write tab, no dialog`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1 && (await page.getByRole('dialog').count()) === 0);
  check(`${L} 11.4 both questions are the chat's chips`, (await chat.locator('[data-rewrite-chip="mq"]').count()) === 1 && (await chat.locator('[data-rewrite-chip="lq"]').count()) === 1);
  check(`${L} 11.4 Reword is a quick button, the box asks "${w.focusLabel}"`, (await chat.locator('button[data-quick="reword"]').count()) === 1 && (await chat.locator(`[data-chat-input][aria-label="${w.focusLabel}"]`).count()) === 1);
  check(`${L} 11.4 the caret waits in the box`, await chat.locator('[data-chat-input]').evaluate((el) => el === document.activeElement));
  if (device.touch) {
    const small = await chat.locator('[data-quick], [data-rewrite-close], [data-chat-send]').evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => `${el.textContent?.trim()} ${Math.round(el.getBoundingClientRect().height)}`));
    check(`${L} 11.4 its controls are 44 px tall on touch`, small.length === 0, small.join(', '));
  }
  await chat.locator('[data-chat-input]').fill(device.lang === 'zh' ? '改考供應而非需求' : 'supply instead of demand');
  await page.waitForTimeout(300);
  await shot('11-4-ask');

  // 5. Send (Change the focus): one card per question, each original above its rewrite; the warnings; nothing written yet.
  const before = await stored();
  await press(chat.locator('[data-chat-send]'), device.touch);
  const review = chat.locator('[data-rewrite-thread][data-rewrite-current]');
  await review.locator('[data-rewrite-entry="lq"]').waitFor({ timeout: 30_000 });
  await page.waitForTimeout(800);
  check(`${L} 11.5 two AI calls tagged rewrite`, relay.generates.length === 2 && relay.generates.every((g) => g.feature === 'rewrite'), `${relay.generates.length}`);
  check(`${L} 11.5 the request shows as the teacher's turn`, (await review.locator('[data-rewrite-request="focus"]').count()) === 1);
  check(`${L} 11.5 both questions have a card`, (await review.locator('[data-rewrite-entry="mq"]').count()) === 1 && (await review.locator('[data-rewrite-entry="lq"]').count()) === 1);
  check(`${L} 11.5 the key that moved is flagged`, (await review.getByText(w.rwKey, { exact: false }).count()) === 1);
  check(`${L} 11.5 the long question's answer that no longer fits is flagged`, (await review.getByText(w.rwAnswer, { exact: false }).count()) === 1);
  const cols = await review.locator('[data-rewrite-entry="mq"] [data-column]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [Math.round(r.x), Math.round(r.y)]));
  check(`${L} 11.5 original above rewrite in the sidebar`, cols.length === 2 && cols[0][1] < cols[1][1], JSON.stringify(cols));
  {
    const card = await review.locator('[data-rewrite-entry="mq"]').boundingBox();
    const aside = await page.locator('aside').first().boundingBox();
    check(`${L} 11.5 the cards fit the sidebar`, Boolean(card && aside) && card.x >= aside.x - 1 && card.x + card.width <= aside.x + aside.width + 1, `${JSON.stringify(card)} in ${JSON.stringify(aside)}`);
  }
  check(`${L} 11.5 Accept all is offered for the two`, (await review.locator('[data-rewrite-accept-all]').count()) === 1);
  check(`${L} 11.5 nothing changed before Accept`, (await stored()) === before);
  await shot('11-5-review');

  // 6. Accept one: one undo step; then Accept all; ✕ ends it, the run kept in the timeline.
  await press(review.locator('[data-rewrite-entry="mq"]').getByRole('button', { name: w.accept, exact: true }), device.touch);
  await waitSaved(page);
  check(`${L} 11.6 Accept writes the rewrite`, (await stemOf(0))?.includes('supply of rice'), await stemOf(0));
  await shot('11-6-accepted');
  await press(review.locator('[data-rewrite-entry="mq"]').getByRole('button', { name: w.undo, exact: true }), device.touch);
  await waitSaved(page);
  check(`${L} 11.6 Undo puts the original back`, (await stemOf(0))?.includes('demand for rice'), await stemOf(0));
  const history = await page.evaluate(() => document.querySelectorAll('[data-rewrite-entry][data-status="accepted"]').length);
  await press(review.locator('[data-rewrite-accept-all]'), device.touch);
  await waitSaved(page);
  check(`${L} 11.6 Accept all writes both`, (await stemOf(0))?.includes('supply of rice') && (await review.locator('[data-rewrite-entry][data-status="accepted"]').count()) === history + 2, await stemOf(0));
  await closeToastsNow(page);
  await press(chat.locator('[data-rewrite-close]'), device.touch);
  await page.waitForTimeout(500);
  if (narrow) await kit.openSidebar();
  check(`${L} 11.6 ✕ stays in the ✦ Write tab, the chip back to ＋ New`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1 && (await page.locator('aside [data-rewrite-target]').count()) === 0 && (await page.locator('aside [data-chat-target]').count()) === 1);
  check(`${L} 11.6 the run stays in the timeline, its buttons gone`, (await page.locator('aside [data-rewrite-thread]').count()) === 1 && (await page.locator('aside [data-rewrite-thread] [data-rewrite-accept], aside [data-rewrite-accept-all]').count()) === 0);
  await shot('11-6-closed');

  // 7. Clear the selection (Edit tab, the panel's close button beside its ✦ AI button, Escape): the toolbar's ✦ AI on the whole paper.
  if (narrow) await kit.openSidebar();
  if (await page.locator('[data-sidebar-tab="edit"]').first().isVisible().catch(() => false)) {
    await press(page.locator('[data-sidebar-tab="edit"]').first(), device.touch);
    await page.waitForTimeout(400);
  }
  await press(page.locator('aside [data-question-ai] + button').first(), device.touch).catch(() => {});
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  const door = page.locator('[data-ai-door]:visible');
  if (await door.count()) {
    await press(door.first(), device.touch);
    await page.waitForTimeout(700);
    check(`${L} 11.7 the toolbar's ✦ AI lists ${w.write} (scope: what is selected)`, (await writeRow.count()) === 1);
    check(`${L} 11.7 on the whole paper it is runnable, no "select first" reason on the row`, (await writeRow.locator('[data-reason]').count()) === 0 && !(await writeRow.innerText()).match(/\b2\b/), await writeRow.innerText().catch(() => 'absent'));
    await shot('11-7-toolbar-menu');
    await press(writeRow, device.touch);
    await page.waitForTimeout(800);
    if (narrow) await kit.openSidebar();
    check(`${L} 11.7 it opens ＋ New in the ✦ Write tab: no question or rewrite target`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1 && (await page.locator('aside [data-question-target], aside [data-rewrite-target]').count()) === 0 && /New|新題目/.test(await page.locator('aside [data-chat-target]').innerText().catch(() => '')));
  } else {
    check(`${L} 11.7 the toolbar's ✦ AI button is on screen`, false, 'not visible at this width');
  }
}

// --- step 12: the ✦ AI menu's one Write row, ⌘K, the quick buttons (k-0827 step 5) ------------------

async function step12({ page, relay, device, L, w, shot }) {
  const kit = makeKit(page, device, { rq1: /^Which of the following is a pu|^下列哪項是公/, pq1: /^Suppose the price of Go|^假設物品/, eq: /^Untitled question|^未命名題目/, lq: /^The government sets a re|^政府為住宅/ });
  const narrow = kit.narrow;
  const writeRow = page.locator('[data-verb="write.chat"]');
  const asideBox = () => page.locator('aside').first().boundingBox();
  const writeTabOn = async () => (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1;
  const placeOf = () => page.locator('[data-side-panel-place]').first().getAttribute('data-side-panel-place');
  const closeChat = async () => {
    if (narrow) await kit.openSidebar();
    const x = page.locator('aside [data-draft-close], aside [data-rewrite-close]').first();
    if (await x.isVisible().catch(() => false)) await press(x, device.touch);
    await page.waitForTimeout(400);
  };
  const newTarget = async () => (await page.locator('aside [data-question-target], aside [data-rewrite-target]').count()) === 0 && /New|新題目/.test(await page.locator('aside [data-chat-target]').first().innerText().catch(() => ''));

  // a. The ✦ AI menu: the whole paper has one Write row, write.chat, runnable; none of the old rows anywhere.
  await press(page.locator('[data-ai-door]:visible').first(), device.touch);
  await page.waitForTimeout(700);
  const verbsAll = await verbsInMenu(page);
  check(`${L} 12.a the whole paper: one Write row, write.chat, runnable`, verbsAll.filter((v) => v === 'write.chat').length === 1 && (await writeRow.locator('[data-reason]').count()) === 0, verbsAll.join());
  check(`${L} 12.a none of write.draft, write.modify, write.rewrite, create.studio, create.lqDraft, write.explanation is a row`, (await goneRows(page)).length === 0, verbsAll.join());
  await shot('12-a-menu-paper');
  await press(writeRow, device.touch);
  await page.waitForTimeout(800);
  if (narrow) await kit.openSidebar();
  check(`${L} 12.a the whole paper: it opens ＋ New in the ✦ Write tab`, (await writeTabOn()) && (await newTarget()));
  // a question's chip: write.chat highlighted; an empty one opens Draft, one with words Modify.
  await kit.pick('eq');
  await press(kit.chipFor('eq'), device.touch);
  await page.waitForTimeout(600);
  check(`${L} 12.a a question's chip: write.chat is highlighted, no old rows`, (await writeRow.count()) === 1 && ((await writeRow.getAttribute('class')) ?? '').includes('bg-surface-hover') && (await goneRows(page)).length === 0, (await verbsInMenu(page)).join());
  await press(writeRow, device.touch);
  await page.waitForTimeout(700);
  check(`${L} 12.a an empty question: the Draft chip`, (await page.locator('aside [data-question-target="eq"][data-target-mode="draft"]').count()) === 1);
  await closeChat();
  await kit.pick('pq1');
  await press(kit.chipFor('pq1'), device.touch);
  await page.waitForTimeout(600);
  await press(writeRow, device.touch);
  await page.waitForTimeout(700);
  check(`${L} 12.a a question with words: the Modify chip`, (await page.locator('aside [data-question-target="pq1"][data-target-mode="modify"]').count()) === 1);
  await closeChat();

  // b. ⌘K.
  const asked = relay.generates.length;
  await kit.clearSelection();
  check(`${L} 12.b ⌘K finds ${w.writeCmd}`, await runCommand(page, w.writeCmd, 'more:writeChat'));
  if (narrow) await kit.openSidebar();
  check(`${L} 12.b … and it opens ＋ New in the ✦ Write tab`, (await writeTabOn()) && (await newTarget()));
  await kit.pick('eq');
  check(`${L} 12.b ⌘K finds ${w.draftCmd}`, await runCommand(page, w.draftCmd, 'more:draft'));
  if (narrow) await kit.openSidebar();
  check(`${L} 12.b … the Draft chip on the question`, (await page.locator('aside [data-question-target="eq"][data-target-mode="draft"]').count()) === 1);
  await closeChat();
  await kit.pick('pq1');
  check(`${L} 12.b ⌘K finds ${w.modifyCmd}`, await runCommand(page, w.modifyCmd, 'more:modify'));
  if (narrow) await kit.openSidebar();
  check(`${L} 12.b … the Modify chip on the question`, (await page.locator('aside [data-question-target="pq1"][data-target-mode="modify"]').count()) === 1);
  await closeChat();
  check(`${L} 12.b ⌘K finds ${w.lqCmd}…`, await runCommand(page, w.lqCmd, 'more:lqDraft'));
  if (narrow) await kit.openSidebar();
  check(`${L} 12.b … the chat is set to LQ`, (await writeTabOn()) && (await page.locator('aside [data-write-panel] [data-chat-settings-summary]').innerText().catch(() => '')).startsWith('LQ'));
  await closeChat();
  await kit.pick('rq1');
  check(`${L} 12.b ⌘K finds ${w.regenCmd}`, await runCommand(page, w.regenCmd, 'more:regenerateExplanation'));
  if (narrow) await kit.openSidebar();
  const armed = page.locator('aside [data-quick="explanation"][data-quick-armed]');
  await armed.waitFor({ timeout: 8000 }).catch(() => {});
  check(`${L} 12.b … the chat opens on the question with New explanation ringed`, (await page.locator('aside [data-question-target="rq1"]').count()) === 1 && (await armed.count()) === 1);
  check(`${L} 12.b … and nothing was sent`, relay.generates.length === asked, `${relay.generates.length - asked} call(s)`);
  await shot('12-b-armed');

  // c. The quick buttons (on rq1, an MC with an explanation, the chat already on it).
  const chat = page.locator('aside [data-write-panel]:has([data-question-target="rq1"])');
  const quick = chat.locator('[data-quick-actions]');
  const names = await quick.locator('[data-quick]').evaluateAll((els) => els.map((el) => el.getAttribute('data-quick')));
  check(`${L} 12.c the quick row: Reword, Change the focus, Harder, Easier, New explanation, Improve wording`, names.join() === 'reword,focus,harder,easier,explanation,wording', names.join());
  {
    const row = await quick.boundingBox();
    const aside = await asideBox();
    check(`${L} 12.c the quick row stays inside the sidebar`, Boolean(row && aside) && row.x >= aside.x - 1 && row.x + row.width <= aside.x + aside.width + 1, `${JSON.stringify(row)} in ${JSON.stringify(aside)}`);
    if (device.touch) {
      const small = await quick.locator('[data-quick="explanation"], [data-quick="wording"]').evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).map((el) => `${el.textContent?.trim()} ${Math.round(el.getBoundingClientRect().height)}`));
      check(`${L} 12.c New explanation and Improve wording are 44 px targets`, small.length === 0, small.join(', '));
    }
  }
  await shot('12-c-quick-row');
  const bar = page.getByRole('status', { name: 'AI' });
  const cards = page.locator('[role="dialog"]').filter({ has: page.locator('[data-diff]') });
  const docBefore12 = JSON.stringify((await docOf(page, 'one-chat-new')).questions);
  const floating = (await placeOf()) === 'floating';
  const calls0 = relay.generates.length;
  await press(quick.locator('[data-quick="explanation"]'), device.touch);
  await bar.getByText(w.explainHead).first().waitFor({ timeout: 30_000 });
  await cards.first().waitFor({ timeout: 10_000 });
  await page.waitForTimeout(700);
  check(`${L} 12.c New explanation: one relay call, the answer writer's`, relay.generates.length === calls0 + 1 && relay.raws.at(-1).includes('HKDSE Economics model answers'), `${relay.generates.length - calls0}`);
  check(`${L} 12.c the AI bar and the cards are by the page, with old words out and new in`, (await bar.isVisible()) && (await cards.locator('[data-diff-op="del"]').count()) > 0 && (await cards.locator('[data-diff-op="ins"]').count()) > 0);
  check(`${L} 12.c nothing written before Accept`, JSON.stringify((await docOf(page, 'one-chat-new')).questions) === docBefore12);
  if (floating) check(`${L} 12.c where the sidebar floats over the page it closed as the run started`, (await placeOf()) !== 'floating' && !(await quick.isVisible().catch(() => false)), await placeOf());
  else check(`${L} 12.c the docked sidebar stays open`, (await placeOf()) === 'column' && (await quick.isVisible()));
  {
    const cardBox = await cards.first().boundingBox();
    check(`${L} 12.c the card fits the screen`, Boolean(cardBox) && cardBox.x >= 0 && cardBox.x + cardBox.width <= device.viewport.width + 1, JSON.stringify(cardBox));
  }
  await shot('12-c-explanation-cards');
  await press(bar.getByRole('button', { name: w.discard, exact: true }), device.touch).catch(() => {});
  await page.waitForTimeout(500);

  // Improve wording on one question (pq1).
  await kit.pick('pq1');
  await press(kit.chipFor('pq1'), device.touch);
  await page.waitForTimeout(600);
  await press(writeRow, device.touch);
  if (narrow) await kit.openSidebar();
  const chat1 = page.locator('aside [data-write-panel]:has([data-question-target="pq1"])');
  const quick1 = chat1.locator('[data-quick-actions]');
  await quick1.waitFor();
  const names1 = await quick1.locator('[data-quick]').evaluateAll((els) => els.map((el) => el.getAttribute('data-quick')));
  check(`${L} 12.c an MC without an explanation: Improve wording only (no New explanation)`, names1.includes('wording') && !names1.includes('explanation'), names1.join());
  const calls1 = relay.generates.length;
  await press(quick1.locator('[data-quick="wording"]'), device.touch);
  await bar.getByText(w.wordHead).first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(600);
  check(`${L} 12.c Improve wording: one relay call, the wording enhancer's`, relay.generates.length === calls1 + 1 && relay.raws.at(-1).includes('Task: question-polish.'), `${relay.generates.length - calls1}`);
  check(`${L} 12.c its bar offers Accept all / Discard by the page`, (await bar.isVisible()) && (await bar.getByRole('button', { name: w.discard, exact: true }).count()) === 1);
  await shot('12-c-wording-bar');
  await press(bar.getByRole('button', { name: w.discard, exact: true }), device.touch).catch(() => {});
  await page.waitForTimeout(500);

  // Improve wording on several questions: the rewrite composer's quick row has it too (and no New explanation).
  await kit.selectAllAndOpenDoor();
  await press(writeRow, device.touch);
  if (narrow) await kit.openSidebar();
  const many = page.locator('aside [data-write-panel]:has([data-rewrite-target])');
  await many.waitFor();
  const quickMany = many.locator('[data-quick-actions]');
  const namesMany = await quickMany.locator('[data-quick]').evaluateAll((els) => els.map((el) => el.getAttribute('data-quick')));
  check(`${L} 12.c several questions: Improve wording is in the quick row, New explanation is not`, namesMany.includes('wording') && !namesMany.includes('explanation'), namesMany.join());
  if (device.touch) {
    const small = await quickMany.locator('[data-quick="wording"]').evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).length);
    check(`${L} 12.c … a 44 px target`, small === 0, String(small));
  }
  const callsMany = relay.generates.length;
  await press(quickMany.locator('[data-quick="wording"]'), device.touch);
  await bar.getByText(w.wordHead).first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(600);
  check(`${L} 12.c … one relay call for the questions together, the wording enhancer's`, relay.generates.length === callsMany + 1 && relay.raws.at(-1).includes('Task: question-polish.'), `${relay.generates.length - callsMany}`);
  await shot('12-c-wording-several');
  await press(bar.getByRole('button', { name: w.discard, exact: true }), device.touch).catch(() => {});
  await page.waitForTimeout(500);

  // Neither button on a long question.
  await kit.pick('lq');
  await press(kit.chipFor('lq'), device.touch);
  await page.waitForTimeout(600);
  await press(writeRow, device.touch);
  if (narrow) await kit.openSidebar();
  const lqChat = page.locator('aside [data-write-panel]:has([data-question-target="lq"])');
  await lqChat.locator('[data-quick-actions]').waitFor();
  const namesLq = await lqChat.locator('[data-quick]').evaluateAll((els) => els.map((el) => el.getAttribute('data-quick')));
  check(`${L} 12.c a long question: neither New explanation nor Improve wording`, !namesLq.includes('explanation') && !namesLq.includes('wording') && namesLq.length > 0, namesLq.join());
}


async function run(name) {
  const device = DEVICES[name];
  let page;
  try {
    return await steps(name, device, (p) => (page = p));
  } catch (error) {
    await page?.screenshot({ path: join(OUT, `${name}-error.png`) }).catch(() => {});
    throw error;
  } finally {
    await page?.context().close().catch(() => {});
  }
}

async function steps(name, device, expose) {
  const w = WORDS[device.lang];
  const L = `[${name}]`;
  const { context, page, errors, relay } = await open(device);
  expose(page);
  const shot = (step) => page.screenshot({ path: join(OUT, `${name}-${step}.png`) });
  const narrow = device.viewport.width < 800;

  // A narrow window folds the sidebar to a strip (k-0824): open it, then pick the empty
  // question from the Content list, where its ✦ AI sits in the Question tab's header.
  const openSidebar = async () => {
    const strip = page.locator('[data-side-panel-place="strip"] > div > button').first();
    if (await strip.isVisible().catch(() => false)) {
      await press(strip, device.touch);
      await page.waitForTimeout(400);
    }
  };
  const pickEmpty = async () => {
    if (narrow) {
      await openSidebar();
      await press(page.locator('[data-sidebar-tab="content"]').first(), true);
      await page.waitForTimeout(400);
      await press(page.locator('aside [data-outline-question="eq"], aside [data-question-row="eq"]').first().or(page.locator('aside').getByText(/Untitled question|未命名題目/).first()), true);
    } else await press(page.locator('#print-root [data-question-id="eq"]').first(), device.touch);
    await page.waitForTimeout(700);
  };

  // 1. The empty long question's Draft this question opens in the ✦ Write tab.
  await pickEmpty();
  const chip = page.locator(narrow ? 'aside [data-question-ai="eq"]' : '#print-root [data-question-ai="eq"]').first();
  await press(chip, device.touch);
  await page.waitForTimeout(600);
  await press(page.locator('[data-verb="write.chat"]'), device.touch);
  // Step 3 (k-0827): the ✦ Write tab is always the paper's chat; the question is its target.
  const pane = page.locator('aside [data-write-panel]:has([data-question-draft="eq"])');
  await pane.waitFor();
  await page.waitForTimeout(500);
  check(`${L} 1 Draft opens in the ✦ Write tab`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1);
  check(`${L} 1 the same chat: the paper's where bar and one composer`, (await pane.locator('[data-write-where]').count()) === 1 && (await page.locator('aside [data-chat-composer]').count()) === 1);
  const target = pane.locator('[data-chat-target][data-question-target="eq"]');
  check(`${L} 1 the first chip is the question, to draft`, (await target.count()) === 1 && (await target.getAttribute('data-target-mode')) === 'draft', await target.innerText().catch(() => ''));
  check(`${L} 1 the caret waits in the box`, await pane.locator('[data-chat-input]').evaluate((el) => el === document.activeElement));
  // Draft's settings are ⚙'s: an LQ's marks and parts, its key point, the examples tick.
  await press(pane.locator('[data-chat-settings]'), device.touch);
  const qPop = page.locator('[data-chat-settings-pop]');
  await qPop.waitFor();
  check(`${L} 1 ⚙ holds Draft's settings: level, marks, parts`, (await qPop.locator('[data-draft-setting="level"]').count()) === 1 && (await qPop.locator('[data-draft-setting="marks"]').count()) === 1 && (await qPop.locator('[data-draft-setting="parts"]').count()) === 1);
  check(`${L} 1 no MC form for an LQ`, (await qPop.locator('[data-draft-setting="form"]').count()) === 0);
  {
    const box = await qPop.boundingBox();
    const vp = page.viewportSize();
    check(`${L} 1 ⚙ stays inside the window`, Boolean(box && vp) && box.x >= 0 && box.x + box.width <= vp.width + 1 && box.y >= 0, JSON.stringify(box));
    if (device.touch) {
      const small = await qPop.locator('[data-draft-setting] button').evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).length);
      check(`${L} 1 ⚙'s choices are 44 px targets`, small === 0, String(small));
    }
  }
  await press(qPop.locator('[data-draft-setting="marks"] button').filter({ hasText: /^8$/ }), device.touch);
  await shot('1-question-settings');
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(300);
  check(`${L} 1 ⚙ closes and its line says 8 marks`, (await qPop.count()) === 0 && /8/.test(await pane.locator('[data-chat-settings-summary]').innerText()), await pane.locator('[data-chat-settings-summary]').innerText());

  const picker = page.locator('[data-reference-picker]');
  const takePicked = async () => {
    await press(picker.getByRole('button', { name: w.use }), device.touch);
    await picker.waitFor({ state: 'detached' });
    await page.waitForTimeout(300);
  };
  const openPicker = async () => {
    await press(pane.locator('[data-draft-add-ref]'), device.touch);
    await picker.waitFor();
    await page.waitForTimeout(400);
  };

  // 2. The picker has MC | LQ and This paper; an LQ from the Past paper bank.
  await openPicker();
  check(`${L} 2 the picker has an MC | LQ switch`, (await picker.locator('[data-picker-kind="lq"]').count()) === 1);
  check(`${L} 2 and a This paper side`, (await picker.locator('[data-picker-source="paper"]').innerText()).includes(w.paper));
  await press(picker.locator('[data-picker-kind="lq"]'), device.touch);
  await press(picker.locator('[data-picker-source="past"]'), device.touch);
  const card = picker.locator('[data-reference-card]').first();
  if (!(await card.waitFor({ timeout: 8_000 }).then(() => true, () => false))) {
    await press(picker.locator('[data-reference-rail] [data-pastpaper-topic]:not([data-pastpaper-topic=""])').first(), device.touch);
    await card.waitFor({ timeout: 15_000 });
  }
  const bankLabel = (await card.getAttribute('data-reference-card')) ?? '';
  await press(card, device.touch);
  await shot('2-picker-lq-bank');
  await takePicked();
  check(`${L} 2 the bank LQ is a reference, with an LQ badge`, (await pane.locator('[data-draft-refs="1"]').count()) === 1 && (await pane.locator('[data-ref-long]').count()) === 1, bankLabel);

  // 3. This paper: the long question Q2; the one being drafted is listed but can't be picked.
  await openPicker();
  await press(picker.locator('[data-picker-source="paper"]'), device.touch);
  await picker.locator('[data-this-paper]').waitFor();
  check(`${L} 3 This paper stays on LQ and lists the paper's long questions`, (await picker.locator('[data-paper-card="lq"]').count()) === 1 && (await picker.locator('[data-paper-card="mc1"]').count()) === 0);
  check(`${L} 3 the question being drafted can't be picked`, (await picker.locator('[data-paper-card="eq"]').isDisabled()) === true);
  await press(picker.locator('[data-paper-card="lq"]'), device.touch);
  await picker.locator('[data-paper-preview] [data-reference-long]').waitFor();
  await shot('3-picker-this-paper');
  await takePicked();
  check(`${L} 3 two references now`, (await pane.locator('[data-draft-refs="2"]').count()) === 1);

  // 4. My questions, switched to LQ: the teacher's own long question.
  await openPicker();
  await press(picker.locator('[data-picker-source="mine"]'), device.touch);
  const mineCard = picker.locator('[data-my-card]').first();
  await mineCard.waitFor({ timeout: 15_000 });
  check(`${L} 4 My questions lists only the long questions`, (await picker.locator('[data-my-card]').count()) >= 1 && (await picker.locator('[data-my-list]').innerText()).includes('LQ'));
  await press(mineCard, device.touch);
  await picker.locator('[data-my-preview] [data-reference-long]').waitFor({ timeout: 15_000 });
  await takePicked();
  check(`${L} 4 three references, all long questions`, (await pane.locator('[data-draft-refs="3"]').count()) === 1 && (await pane.locator('[data-ref-long]').count()) === 3);
  await shot('4-three-references');

  // 5. Draft with an empty box: all three go with the request, with their parts and schemes.
  await press(pane.locator('[data-chat-send]'), device.touch);
  await page.locator('[data-turn="ai"][data-status="working"]').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(600);
  const sent = relay.generates.at(-1)?.raw ?? '';
  check(`${L} 5 the request carries the bank LQ`, sent.includes(bankLabel.split('/')[0]) || sent.includes('DSE'), bankLabel);
  check(`${L} 5 the request carries this paper's Q2 with its scheme`, sent.includes('rent ceiling') && sent.includes('Quantity supplied falls'));
  check(`${L} 5 the request carries the teacher's own LQ with its scheme`, sent.includes('imports rice from Thailand') && sent.includes('Specialise in the good'));
  await shot('5-proposal');
  await press(pane.getByRole('button', { name: w.accept }).last(), device.touch);
  await page.waitForTimeout(2500);
  const stored = (await storedDoc(page)).questions?.find((q) => q.id === 'eq');
  check(`${L} 5 Accept writes the long question in place`, stored?.parts?.length === 2, JSON.stringify(stored?.parts?.map((p) => p.marks)));

  // 5b. Step 3: after the accept the chat goes on as Modify, with the quick buttons above the box.
  if (narrow) await openSidebar();
  const quick = pane.locator('[data-quick-actions]');
  await quick.waitFor({ timeout: 5_000 }).catch(() => {});
  const quickNames = await quick.locator('[data-quick]').evaluateAll((els) => els.map((el) => el.getAttribute('data-quick')));
  check(`${L} 5b quick buttons: Reword, Change the focus, Harder, Easier`, quickNames.join(',') === 'reword,focus,harder,easier', quickNames.join(','));
  check(`${L} 5b the chip now says Modify`, (await pane.locator('[data-question-target="eq"][data-target-mode="modify"]').count()) === 1, await pane.locator('[data-chat-target]').innerText().catch(() => ''));
  check(`${L} 5b no references or ⚙ while it modifies`, (await pane.locator('[data-draft-add-ref]').count()) === 0 && (await pane.locator('[data-chat-settings]').count()) === 0);
  {
    const row = await quick.boundingBox();
    const aside = await page.locator('aside').first().boundingBox();
    check(`${L} 5b the quick row stays inside the sidebar`, Boolean(row && aside) && row.x >= aside.x - 1 && row.x + row.width <= aside.x + aside.width + 1, `${JSON.stringify(row)} in ${JSON.stringify(aside)}`);
    if (device.touch) {
      const small = await quick.locator('[data-quick]').evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).length);
      check(`${L} 5b quick buttons are 44 px targets`, small === 0, String(small));
    }
  }
  await shot('5b-modify-quick');

  // 5c. Another question selected on the page: a dashed chip, never swapped in quietly; its tap makes it the target.
  if (!narrow) {
    await press(page.locator('#print-root [data-question-id="mc1"]').first(), device.touch);
    await page.waitForTimeout(600);
    const other = pane.locator('[data-draft-other="mc1"]');
    check(`${L} 5c a dashed chip offers the selected question`, (await other.count()) === 1 && (await pane.locator('[data-question-target="eq"]').count()) === 1, await other.innerText().catch(() => ''));
    await shot('5c-other-selected');
    await press(other, device.touch);
    await page.waitForTimeout(600);
    const mcPane = page.locator('aside [data-write-panel]:has([data-question-chat="mc1"])');
    check(`${L} 5c its tap makes it the target, to modify`, (await mcPane.locator('[data-question-target="mc1"][data-target-mode="modify"]').count()) === 1);
    check(`${L} 5c the long question's part stays in the timeline above, its buttons gone`, (await mcPane.locator('[data-question-segment="eq"]').count()) === 1 && (await mcPane.locator('[data-question-segment="eq"] [data-chat-accept], [data-question-segment="eq"] [data-chat-discard]').count()) === 0);
  } else console.log(`  · ${L} 5c skipped: a narrow window selects a question through the Content tab, which leaves the ✦ Write tab`);

  // 6. ✕ gives the chip back to ＋ New in the same chat; the paper's chat offers This paper too.
  await closeToastsNow(page);
  await press(page.locator('aside [data-draft-close]'), device.touch);
  await page.waitForTimeout(400);
  if (narrow) await openSidebar();
  check(`${L} 6 ✕ stays in the ✦ Write tab`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1);
  check(`${L} 6 the chip is ＋ New again, the question's turns still in the timeline`, (await page.locator('aside [data-question-target]').count()) === 0 && /New|新題目/.test(await page.locator('aside [data-chat-target]').innerText().catch(() => '')) && (await page.locator('aside [data-question-segment="eq"]').count()) === 1);
  await shot('6-back-to-new');
  const writeTab = page.locator('[data-sidebar-tab="write"]').first();
  if ((await writeTab.getAttribute('aria-selected')) !== 'true') await press(writeTab, device.touch);
  await press(page.locator('aside [data-write-pick], aside [data-add-reference]').first(), device.touch);
  await picker.waitFor();
  check(`${L} 6 the paper's chat picker has This paper`, (await picker.locator('[data-picker-source="paper"]').count()) === 1);
  // Step 2 (k-0827): the paper's chat writes MC or LQ, so its picker has the switch too.
  check(`${L} 6 and the MC | LQ switch`, (await picker.locator('[data-picker-kinds]').count()) === 1);
  await press(picker.locator('[data-picker-source="paper"]'), device.touch);
  await picker.locator('[data-paper-card="mc1"]').waitFor();
  await shot('6-studio-this-paper');
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(300);

  // 7. Step 2: ⚙ → LQ in the paper's chat, write one, a lqCard and a dashed LQ on the page, Accept.
  const panel = page.locator('aside [data-write-panel]');
  const composer = panel.locator('[data-chat-composer]');
  // Close the toasts left from step 5 ("Question 3 updated"): they sit over the composer's ⚙.
  const closeToasts = async () => {
    for (const close of await page.locator('[data-notice] button[aria-label="Dismiss notification"], [data-notice] button[aria-label="關閉通知"]').all()) await close.click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(300);
  };
  await closeToasts();
  check(`${L} 7 the composer's first chip says what it works on`, (await composer.locator('[data-chat-target]').count()) === 1, await composer.locator('[data-chat-target]').innerText().catch(() => ''));
  await press(composer.locator('[data-chat-settings]'), device.touch);
  const pop = page.locator('[data-chat-settings-pop]');
  await pop.waitFor();
  check(`${L} 7 ⚙ offers MC | LQ`, (await pop.locator('[data-chat-kind-option]').count()) === 2);
  await press(pop.locator('[data-chat-kind-option="lq"]'), device.touch);
  await pop.locator('[data-chat-marks]').waitFor();
  check(`${L} 7 LQ: marks instead of how many and level`, (await pop.locator('[data-chat-marks-option]').count()) === 8);
  await press(pop.locator('[data-chat-marks-option="6"]'), device.touch);
  const popBox = await pop.boundingBox();
  const vp = page.viewportSize();
  check(`${L} 7 ⚙ stays inside the window`, Boolean(popBox && vp) && popBox.x >= 0 && popBox.x + popBox.width <= vp.width + 1, JSON.stringify(popBox));
  await shot('7-settings-lq');
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(300);
  const summary = await composer.locator('[data-chat-settings-summary]').innerText();
  check(`${L} 7 the summary says LQ · 6 marks`, summary.startsWith('LQ') && summary.includes('6'), summary);
  const lqBefore = relay.generates.length;
  const questionsBefore = ((await storedDoc(page)).questions ?? []).length;
  await composer.locator('[data-chat-input]').fill(device.lang === 'zh' ? '一條關於比較優勢的長題目，要有表格' : 'A long question on comparative advantage with a table');
  await press(composer.locator('[data-chat-send]'), device.touch);
  const lqCard = panel.locator('[data-long-draft]').first();
  await lqCard.waitFor({ timeout: 20_000 });
  await page.waitForTimeout(800);
  const lqSent = relay.generates.slice(lqBefore);
  check(`${L} 7 one pick, one LQ write`, lqSent.length === 2 && lqSent[0].feature === 'studio.pick' && lqSent[1].feature === 'studio.write', lqSent.map((g) => g.feature).join(','));
  check(`${L} 7 the write asks for 6 marks`, /"totalMarks":\s*6/.test(lqSent[1]?.raw.replace(/\\"/g, '"') ?? ''));
  check(`${L} 7 the reply lists its steps`, (await panel.locator('[data-chat-ai]').last().locator('[data-step]').count()) >= 3);
  check(`${L} 7 the lqCard says where it would go`, (await lqCard.locator('[data-long-number]').count()) === 1, await lqCard.locator('[data-long-number]').innerText().catch(() => ''));
  check(`${L} 7 the lqCard shows the question as it prints`, (await lqCard.locator('[data-long-sheet]').count()) === 1);
  // k-0840: the AI picked one of our LQ topics; the card names it in the paper's language.
  const topic7 = await lqCard.locator('[data-long-topic]').first().innerText().catch(() => '');
  check(`${L} 7 the lqCard names our LQ topic`, (await lqCard.locator('[data-long-topic="@lq:in-trade"]').count()) === 1 && /In-trade|國際貿易/.test(topic7), topic7);
  check(`${L} 7 the reply's pick line is our LQ topic`, (await panel.locator('[data-pick="@lq:in-trade"]').count()) >= 1);
  check(`${L} 7 a dashed LQ on the page`, (await page.locator('#print-root [data-ai-ghost][data-ai-ghost-status]').count()) >= 1);
  check(`${L} 7 nothing in the paper yet`, ((await storedDoc(page)).questions ?? []).length === questionsBefore);
  const cardBox = await lqCard.boundingBox();
  const asideBox = await page.locator('aside').first().boundingBox();
  check(`${L} 7 the lqCard fits the sidebar`, Boolean(cardBox && asideBox) && cardBox.x >= asideBox.x - 1 && cardBox.x + cardBox.width <= asideBox.x + asideBox.width + 1, `${JSON.stringify(cardBox)} in ${JSON.stringify(asideBox)}`);
  if (device.touch) check(`${L} 7 Accept is a 44 px target`, ((await lqCard.locator('[data-long-accept]').boundingBox())?.height ?? 0) >= 44);
  await lqCard.scrollIntoViewIfNeeded();
  await shot('7-lq-card');
  await press(lqCard.locator('[data-long-accept]'), device.touch);
  await page.waitForTimeout(2000);
  const after = (await storedDoc(page)).questions ?? [];
  const made = after.find((q) => q.type === 'structured' && q.aiMade && (q.tags ?? []).includes('J.trade'));
  check(`${L} 7 Accept adds one AI-made long question, tagged`, after.length === questionsBefore + 1 && Boolean(made), String(after.length));
  check(`${L} 7 tagged with our LQ topic over its EDB code`, JSON.stringify(made?.tags) === JSON.stringify(['J.trade', '@lq:in-trade']), JSON.stringify(made?.tags));
  check(`${L} 7 with both parts and their schemes`, made?.parts?.length === 2 && made.parts.every((p) => p.scheme), JSON.stringify(made?.parts?.map((p) => p.marks)));
  check(`${L} 7 the lqCard says it is in the paper`, (await panel.locator('[data-long-draft][data-state="added"]').count()) === 1);
  await shot('7-accepted');

  // 8. ⌘K's Draft an LQ… (a ✦ AI menu row until step 5) opens this chat on LQ: no dialog.
  await press(composer.locator('[data-chat-settings]'), device.touch);
  await press(page.locator('[data-chat-settings-pop] [data-chat-kind-option="mc"]'), device.touch);
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(300);
  check(`${L} 8 ⌘K finds Draft an LQ…`, await runCommand(page, device.lang === 'zh' ? '草擬 LQ' : 'Draft an LQ', 'more:lqDraft'));
  await page.waitForTimeout(1000);
  check(`${L} 8 Draft an LQ opens no dialog`, (await page.getByRole('dialog').count()) === 0);
  if (narrow) await openSidebar();
  check(`${L} 8 it opens the ✦ Write tab`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1);
  const summary2 = await page.locator('aside [data-write-panel] [data-chat-settings-summary]').innerText().catch(() => '');
  check(`${L} 8 on LQ`, summary2.startsWith('LQ'), summary2);
  await shot('8-menu-row');

  // 8b. u-28of: ⚙ short totals and Parts; Parts 1, 3 marks → a short LQ, the task under the stem, no (a).
  {
    await closeToasts();
    const composer8 = page.locator('aside [data-write-panel] [data-chat-composer]');
    await press(composer8.locator('[data-chat-settings]'), device.touch);
    const pop8 = page.locator('[data-chat-settings-pop]');
    await pop8.locator('[data-chat-parts]').waitFor();
    const optionsOf = (sel, attr) => pop8.locator(sel).evaluateAll((els, a) => els.map((el) => el.getAttribute(a)).join(','), attr);
    const marksOpts = await optionsOf('[data-chat-marks-option]', 'data-chat-marks-option');
    check(`${L} 8b ⚙ totals start at 2 marks`, marksOpts === 'any,2,3,4,6,8,10,12', marksOpts);
    const partsOpts = await optionsOf('[data-chat-parts-option]', 'data-chat-parts-option');
    check(`${L} 8b ⚙ offers Parts: Any, 1 to 4`, partsOpts === 'any,1,2,3,4', partsOpts);
    // k-0840: ⚙ Topic: "AI picks" first, then every one of our LQ topics.
    const topicSel = pop8.locator('[data-chat-topic]');
    const topicValues = await topicSel.locator('option').evaluateAll((els) => els.map((el) => el.getAttribute('value')));
    check(`${L} 8b ⚙ Topic: AI picks, then our ${LQ_TOPIC_COUNT} LQ topics`, LQ_TOPIC_COUNT > 40 && topicValues.length === LQ_TOPIC_COUNT + 1 && topicValues[0] === '' && topicValues.slice(1).every((v) => /^@lq:[a-z0-9-]+$/.test(v)), `${topicValues.length}: ${topicValues.slice(0, 3)}`);
    check(`${L} 8b ⚙ Topic starts on AI picks`, (await topicSel.inputValue()) === '');
    if (device.touch) check(`${L} 8b ⚙ Topic is a 44 px target`, ((await topicSel.boundingBox())?.height ?? 0) >= 44);
    {
      const box = await pop8.boundingBox();
      const vp8 = page.viewportSize();
      const rows = await Promise.all(['[data-chat-topic]', '[data-chat-marks]', '[data-chat-parts]'].map((sel) => pop8.locator(sel).boundingBox()));
      const inside = Boolean(box && vp8) && rows.every((r) => r && r.x >= box.x - 1 && r.x + r.width <= box.x + box.width + 1) && box.x >= 0 && box.x + box.width <= vp8.width + 1;
      check(`${L} 8b the Topic, Marks and Parts rows fit in ⚙, inside the window`, inside, JSON.stringify({ box, rows }));
    }
    await press(pop8.locator('[data-chat-marks-option="3"]'), device.touch);
    await press(pop8.locator('[data-chat-parts-option="1"]'), device.touch);
    await topicSel.selectOption('@lq:government-intervention');
    await shot('8b-settings-size');
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(300);
    const summary8 = await composer8.locator('[data-chat-settings-summary]').innerText();
    check(`${L} 8b the summary says 3 marks and 1 part`, summary8.includes('3') && (device.lang === 'zh' ? summary8.includes('1 個分題') : summary8.includes('1 part')), summary8);
    check(`${L} 8b the summary names the ⚙ topic in the paper's language`, /Government Intervention|政府干預/.test(summary8), summary8);
    const before8 = relay.generates.length;
    const questions8 = ((await storedDoc(page)).questions ?? []).length;
    const cards8 = await page.locator('aside [data-long-draft]').count();
    await composer8.locator('[data-chat-input]').fill(device.lang === 'zh' ? '租金上限' : 'Rent ceiling');
    await press(composer8.locator('[data-chat-send]'), device.touch);
    await page.waitForFunction((n) => document.querySelectorAll('aside [data-long-draft]').length > n, cards8, { timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(800);
    const write8 = relay.generates.slice(before8).find((g) => g.feature === 'studio.write');
    const raw8 = write8?.raw.replace(/\\"/g, '"') ?? '';
    check(`${L} 8b the write asks for 3 marks in 1 part`, /"totalMarks":\s*3\b/.test(raw8) && /"numberOfParts":\s*1\b/.test(raw8), raw8.match(/"totalMarks":[^,]*,"numberOfParts":[^,]*/)?.[0] ?? 'no write');
    check(`${L} 8b ⚙ topic: no pick request, the write is on it`, !relay.generates.slice(before8).some((g) => g.feature === 'studio.pick') && /"topic":\{"en":"Government Intervention","zh":"政府干預"\}/.test(raw8), raw8.match(/"topic":\{[^}]*\}/)?.[0] ?? 'no topic');
    const card8 = page.locator('aside [data-long-draft][data-state="open"]').first();
    // The sheet is laid out in a shadow root (PastPaperSheet) and fills in a moment after the card appears.
    const sheetText = () =>
      card8.locator('[data-long-sheet]').evaluate((el) => [el, ...el.querySelectorAll('*')].map((n) => n.shadowRoot?.textContent ?? '').join(' ') || el.textContent || '').catch(() => '');
    let cardText = '';
    for (let i = 0; i < 40 && !cardText.trim(); i += 1) {
      cardText = await sheetText();
      if (!cardText.trim()) await page.waitForTimeout(200);
    }
    check(`${L} 8b the card shows the task under the stem, no (a)`, // The card prints in the paper's language, whatever the interface's.
      [SHORT_TASK.en, SHORT_TASK.zh].some((t) => cardText.includes(t.slice(0, 12))) && !/\(a\)/.test(cardText), cardText.slice(-200));
    check(`${L} 8b the size fits what was asked: no note`, (await card8.locator('[data-long-note]').count()) === 0);
    check(`${L} 8b the card names the ⚙ topic`, (await card8.locator('[data-long-topic="@lq:government-intervention"]').count()) === 1);
    await card8.scrollIntoViewIfNeeded();
    await shot('8b-short-card');
    await press(card8.locator('[data-long-accept]'), device.touch);
    await page.waitForTimeout(2000);
    const after8 = (await storedDoc(page)).questions ?? [];
    const made8 = after8.find((q) => q.type === 'structured' && q.aiMade && (q.parts ?? []).length === 0);
    check(`${L} 8b Accept adds it with no parts: 3 marks and its scheme on the question`, after8.length === questions8 + 1 && made8?.marks === 3 && Boolean(made8?.scheme), JSON.stringify(made8 ? { marks: made8.marks, parts: made8.parts.length } : after8.length));
    check(`${L} 8b tagged with the ⚙ topic's EDB code (it says the topic alone)`, JSON.stringify(made8?.tags) === JSON.stringify(['C.intervention']), JSON.stringify(made8?.tags));
    if (made8) {
      const onPage = page.locator(`#print-root [data-question-id="${made8.id}"]`).first();
      await onPage.scrollIntoViewIfNeeded().catch(() => {});
      const printed = await onPage.innerText().catch(() => '');
      check(`${L} 8b on the page: the task with its marks, no (a)`, !/\(a\)/.test(printed) && /\(3\s*(marks|分)\)/.test(printed), printed.slice(0, 200));
      await shot('8b-short-on-page');
    }
    // Undo it, so step 9's ⌘A finds the paper as before.
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForTimeout(1500);
    check(`${L} 8b ⌘Z takes it out again`, ((await storedDoc(page)).questions ?? []).length === questions8);
    // Back to Any for the rest.
    await press(composer8.locator('[data-chat-settings]'), device.touch);
    await press(pop8.locator('[data-chat-marks-option="any"]'), device.touch);
    await press(pop8.locator('[data-chat-parts-option="any"]'), device.touch);
    await pop8.locator('[data-chat-topic]').selectOption('');
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(300);
  }

  // 9. Step 4: several questions (⌘A, the toolbar's ✦ AI → Rewrite selected questions…) in the same chat.
  await page.keyboard.press('Escape').catch(() => {});
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.locator('#print-root .paper').first().click({ position: { x: 5, y: 5 } }).catch(() => {});
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.keyboard.press('ControlOrMeta+a');
  await page.waitForTimeout(700);
  const door9 = page.locator('[data-ai-door]:visible').first();
  await press(door9, device.touch);
  await page.waitForTimeout(700);
  const rewriteRow = page.locator('[data-verb="write.chat"]');
  const rowOk = (await rewriteRow.count()) === 1 && (await rewriteRow.locator('[data-reason]').count()) === 0;
  check(`${L} 9 ⌘A: the toolbar's ✦ AI offers Write with AI… (runnable, for the selected questions)`, rowOk && /\b[2-9]\b/.test(await rewriteRow.innerText()), (await rewriteRow.count()) ? await rewriteRow.innerText() : 'absent');
  if (rowOk) {
    const before9 = relay.generates.length;
    await press(rewriteRow, device.touch);
    await page.waitForTimeout(800);
    if (narrow) await openSidebar();
    const rw = page.locator('aside [data-write-panel]:has([data-rewrite-target])');
    await rw.waitFor({ timeout: 8000 });
    check(`${L} 9 it opens this chat, no dialog`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1 && (await page.getByRole('dialog').count()) === 0 && (await page.locator('aside [data-chat-composer]').count()) === 1);
    const chips = await rw.locator('[data-rewrite-chip]').count();
    check(`${L} 9 the selected questions are the chips`, chips >= 2, String(chips));
    {
      const row = await rw.locator('[data-rewrite-target]').boundingBox();
      const aside = await page.locator('aside').first().boundingBox();
      check(`${L} 9 the chips wrap inside the sidebar`, Boolean(row && aside) && row.x >= aside.x - 1 && row.x + row.width <= aside.x + aside.width + 1, `${JSON.stringify(row)} in ${JSON.stringify(aside)}`);
      if (device.touch) {
        const small = await rw.locator('[data-quick], [data-rewrite-close], [data-chat-send]').evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 43.5).length);
        check(`${L} 9 its controls are 44 px targets`, small === 0, String(small));
      }
    }
    await shot('9-rewrite-target');
    await press(rw.locator('button[data-quick="reword"]'), device.touch);
    const thread = rw.locator('[data-rewrite-thread][data-rewrite-current]');
    await thread.locator('[data-rewrite-accept-all]').waitFor({ timeout: 30_000 });
    await page.waitForTimeout(600);
    const asked9 = relay.generates.slice(before9);
    check(`${L} 9 one rewrite call per question`, asked9.length === chips && asked9.every((g) => g.feature === 'rewrite'), `${asked9.length} for ${chips}`);
    check(`${L} 9 one card per question, Accept all under them`, (await thread.locator('[data-rewrite-entry]').count()) === chips && (await thread.locator('[data-rewrite-accept-all]').count()) === 1);
    {
      const card = await thread.locator('[data-rewrite-entry]').first().boundingBox();
      const aside = await page.locator('aside').first().boundingBox();
      check(`${L} 9 the cards fit the sidebar`, Boolean(card && aside) && card.x >= aside.x - 1 && card.x + card.width <= aside.x + aside.width + 1, `${JSON.stringify(card)} in ${JSON.stringify(aside)}`);
    }
    await thread.locator('[data-rewrite-entry]').first().scrollIntoViewIfNeeded();
    await shot('9-rewrite-cards');
    const docBefore = JSON.stringify((await storedDoc(page)).questions);
    await press(thread.locator('[data-rewrite-accept-all]'), device.touch);
    await page.waitForTimeout(2000);
    const after9 = (await storedDoc(page)).questions ?? [];
    check(`${L} 9 Accept all rewrites them`, JSON.stringify(after9) !== docBefore && JSON.stringify(after9).includes('Reworded by the stand-in AI.'));
    await closeToastsNow(page);
    await press(rw.locator('[data-rewrite-close]'), device.touch);
    await page.waitForTimeout(500);
    if (narrow) await openSidebar();
    check(`${L} 9 ✕: back to ＋ New, the run kept in the timeline without buttons`, (await page.locator('aside [data-rewrite-target]').count()) === 0 && (await page.locator('aside [data-rewrite-thread]').count()) === 1 && (await page.locator('aside [data-rewrite-accept-all]').count()) === 0);
    await shot('9-rewrite-closed');
  }

  check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
  check(`${L} nothing escaped to a real AI host`, relay.leaks.length === 0, relay.leaks.join(', '));
  await context.close();
}

try {
  for (const name of ONLY) {
    try {
      if (STEPS.includes('main')) await run(name);
    } catch (error) {
      check(`[${name}] ran to the end`, false, String(error?.message ?? error).split('\n').slice(0, 14).join(' / '));
    }
    if (STEPS.includes('10')) await ownStep(name, '10', QC, step10);
    if (STEPS.includes('11')) await ownStep(name, '11', RW, step11);
    if (STEPS.includes('12')) await ownStep(name, '12', NEW, step12);
  }
} finally {
  await browser.close();
  bank.close();
  stopServers();
}
console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
