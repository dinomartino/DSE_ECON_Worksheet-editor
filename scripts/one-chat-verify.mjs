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
 * window. After Accept it goes on as Modify: Reword · Change the focus · Harder ·
 * Easier above the box, no references or ⚙. Another question selected on the page is a dashed
 * chip, and its tap makes it the target while the first one's turns stay above without buttons.
 * ✕ stays in the tab, the chip
 * gone (the paper chat's own composer again), the question's turns still in the timeline.
 *
 * Step 4, several questions (✦ Rewrite selected questions' dialog gone): ⌘A and the toolbar's ✦ AI →
 * Rewrite selected questions… open this chat with the questions as chips (inside the sidebar); Reword sends one call per question and shows one card each with Accept all
 * under them; Accept all rewrites them; ✕ goes back to the paper chat, the run kept without buttons.
 *
 * Since k-0876 (the all-in-one chat): nothing attached is the paper chat's own composer
 * (`data-paper-composer`), with no "＋ New · after Qn" chip; ⚙ New questions is Auto · MC · LQ; and
 * every typed message is read first (`panel/planFlow.ts`), so words the rules are not sure of wait on
 * a plan card. The stand-in answers that read, and the script presses Go as a teacher would (`goIfPlan`).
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
 * Steps 13-16 are k-0876's own checks, one per step of that work (moved here by k-1011, desktop sizes
 * only): 13 (fc588891) the header's History, New chat and Close, the Now line, a closed question chat
 * kept over a reload; 14 (a3281c03) one composer in the same place with nothing, one or two questions
 * attached, each suggestion with its cost; 15 (d406adcf) the plan line, the read, the plan card's Go and
 * Not that, the question back; 16 (63db72a1) an answer, new explanations (several in one request since
 * k-0907, 82923680) and Improve wording from words, ⚙ Auto, the card's MC | LQ, what each reply cost.
 * 17 (k-1137): "MC" that is marginal cost never makes an MC; when it can't be told, one question first.
 *
 * Mac (1440) EN and 中文, small laptop (1366×768) EN, narrow desktop window (1024×700) EN and 中文.
 * Shots to --out.
 *
 * Nothing leaves the machine: Mentor's host is answered by a stand-in, the Past paper bank is the
 * made-up pack in `src/test/pastpaper-lq/`, every provider host is blocked, and a check fails if
 * a request escaped.
 *
 *   node scripts/one-chat-verify.mjs [--out=/home/workspace/Outbox/k-0827/step4] [--port=3827] [--only=mac,zh,laptop,narrow,narrowzh] [--steps=main,10,11,12,13,14,15,16,17] [--bank-port=8873]
 *   (parallel runs need different --bank-port values; step 10's Past paper bank is `ref-scope-fixture.mjs`)
 *
 * Starts `next dev` itself when the URL is not serving. Needs Chrome.
 */

const args = process.argv.slice(2);
const opt = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const OUT = opt('out', '/home/workspace/Outbox/k-0827/step5');
const PORT = opt('port', '3827');
const URL_BASE = opt('url', `http://localhost:${PORT}`);
const ONLY = opt('only', 'mac,zh,laptop,narrow,narrowzh').split(',');
const STEPS = opt('steps', 'main,10,11,12,13,14,15,16,17').split(',');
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
  reply: (body, raw) => (body.feature === 'studio.pick' ? (ANSWER_ASKED.test(raw) ? ANSWER_Q2 : pickOf(raw)) : raw.includes('Task: question-rewrite.') ? REWORD : viaMock(body)),
};
/** Step 17's: step 12's paper, and an LQ write is answered with a long question. */
const NEW17 = { ...NEW, reply: (body, raw) => (raw.includes('long-question-draft') ? LONG : NEW.reply(body, raw)) };
/** Step 16's paper: step 12's and a sixth question that has an explanation too, for two new explanations in one request (k-0907). */
const NEW16 = {
  ...NEW,
  docs: () => {
    const doc = newPaper();
    const rq2 = mcq('rq2', ['Which of the following is a free good?', '下列哪項是免費物品？'], [
      { text: ['Air on a mountain', '山上的空氣'] },
      { text: ['Tap water', '自來水'] },
      { text: ['A free newspaper', '免費報章'] },
      { text: ['A park bench', '公園長椅'] },
    ], 0, { explanation: t('Old: air has no price.', '舊：空氣沒有價格。') });
    return [{ ...doc, questions: [...doc.questions, rq2], flow: [...doc.flow, { type: 'question', id: 'rq2' }] }];
  },
};
/** k-0876 step 4: an answer about Q2 is the studio's turn read with intent "ask" and its reply. */
const ANSWER_ASKED = /why is the answer to Q2 B|第二題點解答案係B/;
const ANSWER_TEXT = { en: 'B is right: a change in its own price moves along the demand curve; the curve does not shift.', zh: 'B 正確：物品本身價格改變只會令需求量沿需求曲線移動，曲線不會移動。' };
const ANSWER_Q2 = JSON.stringify({ intent: 'ask', drafts: [2], how: 'change', parts: [], reply: `${ANSWER_TEXT.en} / ${ANSWER_TEXT.zh}`, concept: { en: 'demand', zh: '需求' }, picks: [] });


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
  mac: { viewport: { width: 1440, height: 900 }, lang: 'en' },
  zh: { viewport: { width: 1440, height: 900 }, lang: 'zh' },
  laptop: { viewport: { width: 1366, height: 768 }, lang: 'en' },
  narrow: { viewport: { width: 1024, height: 700 }, lang: 'en' },
  narrowzh: { viewport: { width: 1024, height: 700 }, lang: 'zh' },
};

/**
 * One paper per browser context (so each step's relay counts are its own). `fx`: the papers
 * (`docs`, the first is opened by its `title`), the Past paper bank url (`bank`; the made-up pack
 * is answered by this script when it is `bank.test`) and `reply(body, raw)`, the stand-in's answer.
 */
async function open(device, fx = MAIN) {
  const zh = device.lang === 'zh';
  const docs = fx.docs();
  const context = await browser.newContext({ viewport: device.viewport, deviceScaleFactor: 2 });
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
  const relay = { generates: [], raws: [], reads: [], decides: [], other: [], leaks: [] };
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
    // k-0876 step 3: an unsure message asks Jev first (`plan/readJev.ts`). This stand-in has no Jev (an older Mentor's 404), so the main read runs.
    if (path === '/ai/decide' && (req.postData() ?? '').includes('studio.read')) {
      relay.decides.push(req.postData() ?? '');
      return route.fulfill(json({ error: 'not_found' }, 404));
    }
    if (path === '/ai/generate') {
      const raw = req.postData() ?? '{}';
      let body = {};
      try {
        body = JSON.parse(raw);
      } catch {}
      // k-0876 step 3: the intent-only read (`plan/readMain.ts`) before a write, counted apart from the writes.
      const reading = raw.includes('Task: chat-intent-read.');
      if (reading) relay.reads.push(raw);
      else {
        relay.generates.push({ feature: body.feature, raw });
        relay.raws.push(raw);
      }
      const reply = reading ? intentOf(raw) : fx.reply(body, raw);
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

async function press(locator) {
  await locator.scrollIntoViewIfNeeded();
  await locator.click();
}

/**
 * The stand-in's read of a typed message (k-0876 step 3), in `plan/readMain.ts`'s shape: one attached
 * question is changed, several are rewritten, nothing attached writes a new question.
 */
function intentOf(raw) {
  let payload = {};
  try {
    const outer = JSON.parse(raw);
    const user = ((outer.request ?? outer).contents ?? []).at(-1)?.parts?.map((p) => p.text ?? '').join('') ?? '';
    payload = JSON.parse(user.slice(user.indexOf('{')));
  } catch {}
  const text = String(payload.request ?? '');
  const attached = payload.attached ?? [];
  const how = /instead|改考/.test(text) ? 'focus' : 'change';
  const read = (kind, extra) => JSON.stringify({ kind, targets: [], like: 0, count: 0, qkind: 'auto', how: 'change', parts: [], others: [], ...extra });
  // Steps 15 and 16: "a pie chart version" is one new MC like the first question, with two other readings; a number alone is unclear.
  const first = (payload.questions ?? [])[0]?.no ?? 1;
  if (/pie|圓形圖/i.test(text)) return read('new', { like: first, count: 1, qkind: 'mc', others: [{ kind: 'change', targets: [first], like: 0 }, { kind: 'answer', targets: [first], like: 0 }] });
  const n = Number(text.trim().match(/^(?:Q|第\s*)(\d+)\s*題?$/i)?.[1] ?? 0);
  if (n) return read('unclear', { others: [{ kind: 'change', targets: [n], like: 0 }, { kind: 'explanation', targets: [n], like: 0 }, { kind: 'new', targets: [], like: n }] });
  if (attached.length) return read(attached.length === 1 ? 'change' : 'rewrite', { targets: attached, how });
  return read('new', { count: 1, qkind: /long question|LQ|長題目|租金上限|rent ceiling/i.test(text) ? 'lq' : 'mc' });
}

/** After Send: when the read was unsure, its plan card waits for Go, on screen (k-1001); press it. A sure read has already run. */
async function goIfPlan(page, L) {
  const waiting = page.locator('aside [data-plan-card][data-plan-state="waiting"]').last();
  await page.locator('aside [data-plan-card][data-plan-state="reading"], aside [data-plan-card][data-plan-state="waiting"]').last().waitFor({ timeout: 2500 }).catch(() => {});
  await page.locator('aside [data-plan-card][data-plan-state="reading"]').waitFor({ state: 'detached', timeout: 20_000 }).catch(() => {});
  if (!(await waiting.isVisible().catch(() => false))) return;
  await page.waitForTimeout(900);
  // Playwright scrolls to what it clicks, so ask first where the card is: a teacher only presses what they see.
  const card = await waiting.boundingBox();
  const log = await page.locator('aside [data-write-panel] [role="log"]').boundingBox();
  check(`${L} the waiting plan card is on screen`, Boolean(card && log) && card.y >= log.y - 1 && card.y + card.height <= log.y + log.height + 1, `${JSON.stringify(card)} in ${JSON.stringify(log)}`);
  await press(waiting.locator('[data-plan-go]'));
}

/** Nothing attached: the paper chat's own composer, and no target chip (the "＋ New · after Qn" chip went in k-0876 step 3). */
async function paperChatOn(page) {
  const count = (selector) => page.locator(`aside ${selector}`).count();
  return (await count('[data-paper-composer]')) === 1 && (await count('[data-chat-target]')) === 0 && (await count('[data-question-target], aside [data-rewrite-target]')) === 0;
}

// --- what the ported steps share -----------------------------------------------------------------

/** How a layout reaches a question and its ✦ AI chip: on the page. */
function makeKit(page) {
  const pick = async (id) => {
    await press(page.locator(`#print-root [data-question-id="${id}"]`).first());
    await page.waitForTimeout(700);
  };
  const chipFor = (id) => page.locator(`#print-root [data-question-ai="${id}"]`).first();
  /** The ✦ AI menu is open: closes it . */
  const closeMenu = async () => {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    if (await page.locator('[data-verb]').first().isVisible().catch(() => false)) {
      const edit = page.locator('[data-sidebar-tab="edit"]').first();
      if (await edit.isVisible().catch(() => false)) await press(edit);
      await page.waitForTimeout(400);
    }
  };
  /** Nothing selected: the whole paper is the scope again. */
  const clearSelection = async () => {
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    await page.keyboard.press('Escape');
    await page.locator('#print-root .paper').first().click({ position: { x: 5, y: 5 } }).catch(() => {});
    await page.waitForTimeout(500);
  };
  /** ⌘A selects every question of the page; the toolbar's ✦ AI door then opens its menu. */
  const selectAllAndOpenDoor = async () => {
    await page.keyboard.press('Escape').catch(() => {});
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    await page.keyboard.press('ControlOrMeta+a');
    await page.waitForTimeout(700);
    await press(page.locator('[data-ai-door]:visible').first());
    await page.waitForTimeout(700);
  };
  return { pick, chipFor, closeMenu, clearSelection, selectAllAndOpenDoor };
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
  const kit = makeKit(page);
  const DOC = 'one-chat-qc';
  const panelOn = (attr, id) => page.locator(`aside [data-write-panel]:has([${attr}="${id}"])`);
  const chat = page.locator('aside [data-write-panel]:has([data-question-chat])');
  const openSettings = async (on) => {
    if (await page.locator('[data-chat-settings-pop]').count()) return;
    await press(on.locator('[data-chat-settings]'));
    await page.locator('[data-chat-settings-pop]').waitFor();
  };
  const closeSettings = async () => {
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(250);
  };
  const say = async (text) => {
    await chat.locator('[data-chat-input]').fill(text);
    await press(chat.locator('[data-chat-send]'));
    await goIfPlan(page, `${L} 10`);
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
  await press(chip);
  await page.waitForTimeout(700);
  check(`${L} 10.1 the chip's menu has one Write row, "${w.write}", highlighted and runnable`, (await writeRow.count()) === 1 && ((await writeRow.getAttribute('class')) ?? '').includes('bg-surface-hover') && (await writeRow.locator('[data-reason]').count()) === 0 && (await writeRow.innerText()).includes(w.write));
  check(`${L} 10.1 no Draft / Modify / Rewrite rows beside it`, (await goneRows(page)).length === 0, (await goneRows(page)).join());
  const menuBox = await page.getByRole('dialog').first().boundingBox();
  check(`${L} 10.1 the menu fits the screen`, Boolean(menuBox) && menuBox.x >= 0 && menuBox.x + menuBox.width <= device.viewport.width + 1, JSON.stringify(menuBox));
  await shot('10-1-menu-empty-question');

  // 2. Write with AI…: no dialog; the sidebar's ✦ Write tab opens on this question as a Draft.
  await press(writeRow);
  const pane = panelOn('data-question-draft', 'eq');
  await pane.waitFor();
  await page.waitForTimeout(500);
  check(`${L} 10.2 Write with AI… opens Draft in the ✦ Write tab`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1);
  check(`${L} 10.2 no dialog over the paper`, (await page.getByRole('dialog').count()) === 0);
  await openSettings(pane);
  check(`${L} 10.2 the settings are there: key point, level, MC form, references`, (await pane.locator('[data-draft-keypoint]').count()) === 1 && (await pane.locator('[data-draft-setting="level"]').count()) === 1 && (await pane.locator('[data-draft-setting="form"]').count()) === 1 && (await pane.locator('[data-draft-add-ref]').count()) === 1);
  await fitsPane('10.2 the Draft pane', pane);
  await shot('10-2-draft-settings');

  // 3. Change the level and add a past paper question as a reference, through the tab's own picker.
  await press(pane.locator('[data-draft-setting="level"] button').nth(2));
  check(`${L} 10.3 Harder is chosen`, (await pane.locator('[data-draft-setting="level"] button').nth(2).getAttribute('aria-pressed')) === 'true');
  await closeSettings();
  await press(pane.locator('[data-draft-add-ref]'));
  await page.locator('[data-reference-picker]').waitFor();
  const card = page.locator('[data-reference-card]').first();
  if (!(await card.waitFor({ timeout: 8_000 }).then(() => true, () => false))) {
    await press(page.locator('[data-reference-rail] [data-pastpaper-topic]:not([data-pastpaper-topic=""])').first());
    await card.waitFor({ timeout: 15_000 });
  }
  const refLabel = (await card.getAttribute('data-reference-card')) ?? '';
  await press(card);
  await press(page.locator('[data-reference-picker]').getByRole('button', { name: w.use }));
  await page.locator('[data-reference-picker]').waitFor({ state: 'detached' });
  check(`${L} 10.3 the reference is in the settings`, (await pane.locator('[data-draft-refs="1"]').count()) === 1, refLabel);
  await shot('10-3-reference-added');

  // 4. Draft with an empty box: the settings go with the request; a proposal; nothing written yet.
  const before = JSON.stringify((await doc()).questions);
  await press(pane.locator('[data-chat-send]'));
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
  await press(pane.locator('[data-chat-accept]').last());
  await waitSaved(page);
  let now = await doc();
  check(`${L} 10.6 still three questions, the same ids`, now.questions.map((q) => q.id).join() === 'eq,lq,fq', now.questions.map((q) => q.id).join());
  check(`${L} 10.6 Accept wrote the draft into it`, now.questions[0].options[0].text.en.map((r) => r.text).join('').includes('normal good'));
  await shot('10-6-accepted');
  await press(pane.getByRole('button', { name: w.undo, exact: true }));
  await waitSaved(page);
  now = await doc();
  check(`${L} 10.6 Undo empties it again`, now.questions[0].options[0].text.en.length === 0, JSON.stringify(now.questions[0].options[0].text));
  await press(pane.locator('[data-draft-close]'));
  await page.waitForTimeout(500);
  check(`${L} 10.6 ✕ ends the question chat and stays in the ✦ Write tab`, (await pane.count()) === 0 && (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1);

  // 7. The long question: Draft (⌘K's Draft this question…, since the ✦ AI chip opens Modify on a question with words) with its marks and parts.
  await kit.pick('lq');
  check(`${L} 10.7 ⌘K finds Draft this question…`, await runCommand(page, w.draftCmd, 'more:draft'));
  const lqPane = panelOn('data-question-draft', 'lq');
  await lqPane.waitFor();
  await openSettings(lqPane);
  const pressed = async (setting) => (await lqPane.locator(`[data-draft-setting="${setting}"] [aria-pressed="true"]`).innerText()).trim();
  check(`${L} 10.7 a long question's settings: its 4 marks and 2 parts, no MC form`, (await pressed('marks')) === '4' && (await pressed('parts')) === '2' && (await lqPane.locator('[data-draft-setting="form"]').count()) === 0, `${await pressed('marks')} ${await pressed('parts')}`);
  await shot('10-7-lq-draft-settings');
  await closeSettings();
  await press(lqPane.locator('[data-chat-send]'));
  await idle(page);
  check(`${L} 10.7 it asked for 4 marks in 2 parts`, (relay.raws.at(-1) ?? '').includes('\\"marks\\":4,\\"parts\\":2'), (relay.raws.at(-1) ?? '').slice(-400));
  check(`${L} 10.7 the proposal shows the long question`, (await lqPane.locator('[data-proposal="draft"] [data-draft-preview="lq"]').count()) === 1);
  await shot('10-8-lq-draft-proposal');
  await press(lqPane.locator('[data-chat-accept]').last());
  await waitSaved(page);
  now = await doc();
  check(`${L} 10.7 Accept wrote it in place`, now.questions.map((q) => q.id).join() === 'eq,lq,fq' && now.questions[1].parts[1].blocks[0].text.en.map((r) => r.text).join('').includes('allocated'));
  await press(lqPane.getByRole('button', { name: w.undo, exact: true }));
  await waitSaved(page);
  await press(lqPane.locator('[data-draft-close]'));
  await page.waitForTimeout(400);

  // 8. Write with AI… on the same long question (it has words) opens Modify in the ✦ Write tab: no dialog, its quick actions over the box.
  await kit.pick('lq');
  await press(kit.chipFor('lq'));
  await page.waitForTimeout(600);
  check(`${L} 10.8 a question with words: the chip's menu has the one Write row, highlighted`, (await writeRow.count()) === 1 && ((await writeRow.getAttribute('class')) ?? '').includes('bg-surface-hover') && (await goneRows(page)).length === 0);
  await press(writeRow);
  const modPane = panelOn('data-question-chat', 'lq');
  await modPane.waitFor();
  await page.waitForTimeout(400);
  check(`${L} 10.8 it opens Modify in the ✦ Write tab`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1 && (await modPane.locator('[data-question-target="lq"][data-target-mode="modify"]').count()) === 1);
  check(`${L} 10.8 no dialog over the paper`, (await page.getByRole('dialog').count()) === 0);
  check(`${L} 10.8 Change the focus and Reword are offered`, (await modPane.locator('button[data-quick="focus"]').count()) === 1 && (await modPane.locator('button[data-quick="reword"]').count()) === 1);
  check(`${L} 10.8 no Draft settings in Modify`, (await modPane.locator('[data-draft-settings], [data-chat-settings]').count()) === 0);
  await fitsPane('10.8 the Modify pane', modPane);
  await shot('10-9-lq-modify-pane');
  await say(device.lang === 'zh' ? '分題 (a) 要求繪圖，改為 4 分' : 'Make (a) ask for a diagram, worth 4 marks');
  check(`${L} 10.8 the request was Modify`, (relay.raws.at(-1) ?? '').includes('Task: question-modify.'));
  check(`${L} 10.8 the card shows the marks that change`, (await modPane.locator('[data-mark-change]').count()) === 3 && (await modPane.getByText(w.marks).count()) >= 1);
  await shot('10-10-lq-modify');
  await press(modPane.locator('[data-chat-accept]').last());
  await waitSaved(page);
  now = await doc();
  const pa = now.questions[1].parts[0];
  check(`${L} 10.8 Accept wrote (a)'s marks and its points'`, pa.marks === 4 && pa.scheme.routes[0].groups[0].points.map((p) => p.marks).join() === '2,2', JSON.stringify([pa.marks, pa.scheme.routes[0].groups[0].points.map((p) => p.marks)]));
  check(`${L} 10.8 and (a)'s words`, pa.blocks[0].text.en.map((r) => r.text).join('').startsWith('With the aid of a diagram'));
  await shot('10-11-lq-accepted');

  // 9. Reword: sent at once as Rewrite's request; Before / After, the warnings; nothing written before Accept.
  const beforeReword = JSON.stringify((await doc()).questions);
  await press(modPane.locator('button[data-quick="reword"]'));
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
  await press(rewordCard.locator('[data-chat-accept]'));
  await waitSaved(page);
  now = await doc();
  check(`${L} 10.9 Accept wrote the reworded (a), marks kept`, now.questions[1].parts[0].blocks[0].text.en.map((r) => r.text).join('').includes('2 kinds of flats') && now.questions[1].parts[0].marks === 4);
  await press(rewordCard.getByRole('button', { name: w.undo, exact: true }));
  await waitSaved(page);
  check(`${L} 10.9 Undo puts it back`, JSON.stringify((await doc()).questions) === beforeReword);
  // 9b. A proposal the question moved on from: Reword again, then undo step 8's accept with ⌘Z.
  await press(modPane.locator('button[data-quick="reword"]'));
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
  await press(waitingCard.locator('[data-chat-rerun]'));
  await idle(page);
  check(`${L} 10.9b Re-run asked again, and the new card can be accepted`, relay.generates.length === callsBefore + 1 && (await modPane.locator('[data-proposal="modify"]').last().locator('[data-chat-accept]').count()) === 1);
  await press(modPane.locator('[data-proposal="modify"]').last().locator('[data-chat-discard]'));
  await press(modPane.locator('[data-draft-close]'));
  await page.waitForTimeout(400);
  check(`${L} 10.9 ✕ ends the question chat and stays in the ✦ Write tab`, (await modPane.count()) === 0 && (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1);

  // 10. An MC question with words: the one Write row highlighted, no Rewrite row; Change the focus asks, sends, flags the key.
  await kit.pick('fq');
  await shot('10-13-mc-picked');
  await press(kit.chipFor('fq'));
  await page.waitForTimeout(600);
  check(`${L} 10.10 one question: the one Write row highlighted, no Draft / Modify / Rewrite row`, (await writeRow.count()) === 1 && ((await writeRow.getAttribute('class')) ?? '').includes('bg-surface-hover') && (await goneRows(page)).length === 0);
  await shot('10-13b-mc-menu');
  await press(writeRow);
  const fqPane = panelOn('data-question-chat', 'fq');
  await fqPane.waitFor();
  check(`${L} 10.10 it opens Modify on the question`, (await fqPane.locator('[data-question-target="fq"][data-target-mode="modify"]').count()) === 1);
  await press(fqPane.locator('button[data-quick="focus"]'));
  await fqPane.locator('[data-quick-asking="focus"]').waitFor();
  check(`${L} 10.10 Change the focus asks "${w.focusAsk}"`, (await fqPane.getByText(w.focusAsk, { exact: false }).count()) === 1);
  check(`${L} 10.10 the box waits for an answer`, await fqPane.locator('[data-chat-send]').isDisabled());
  await shot('10-14-mc-focus-ask');
  const beforeFocus = JSON.stringify((await doc()).questions);
  await fqPane.locator('[data-chat-input]').fill(device.lang === 'zh' ? '改考公共物品' : 'public goods instead');
  await press(fqPane.locator('[data-chat-send]'));
  await idle(page);
  const focusRaw = relay.raws.at(-1) ?? '';
  check(`${L} 10.10 it went as Rewrite's request with the new focus`, focusRaw.includes('\\"task\\":\\"focus\\"') && focusRaw.includes(device.lang === 'zh' ? '改考公共物品' : 'public goods instead'), focusRaw.slice(0, 300));
  const focusCard = fqPane.locator('[data-proposal="modify"]').last();
  check(`${L} 10.10 the card flags the key the AI now reads, and the key is not moved`, (await focusCard.locator('[data-warning="key"]').count()) === 1 && (await focusCard.getByText(w.keyWarn, { exact: false }).count()) === 1 && (await focusCard.locator('[data-answer-move]').count()) === 0);
  check(`${L} 10.10 nothing changed before Accept`, JSON.stringify((await doc()).questions) === beforeFocus);
  await fitsPane('10.10 the pane with a Change the focus card', fqPane);
  await shot('10-15-mc-focus-card');
  await press(focusCard.locator('[data-chat-discard]'));
  await waitSaved(page);
  check(`${L} 10.10 Discard writes nothing`, JSON.stringify((await doc()).questions) === beforeFocus);
  await press(fqPane.locator('[data-draft-close]'));
  await page.waitForTimeout(300);
}

// --- step 11: several questions through Write with AI… (was rewrite-verify.mjs) -------------------

async function step11({ page, relay, device, L, w, shot }) {
  const kit = makeKit(page);
  const DOC = 'one-chat-rw';
  const writeRow = page.locator('[data-verb="write.chat"]');
  const stored = () => page.evaluate((id) => localStorage.getItem(`econ-worksheet:${id}`), DOC);
  const stemOf = (qi) => page.evaluate(([id, i]) => JSON.parse(localStorage.getItem(`econ-worksheet:${id}`) ?? '{}').questions?.[i]?.blocks?.[0]?.text?.en?.map((r) => r.text).join(''), [DOC, qi]);

  // 1. Select the MC question: its ✦ AI chip appears at its corner .
  await kit.pick('mq');
  await page.waitForTimeout(700);
  const chip = kit.chipFor('mq');
  check(`${L} 11.1 the selected question shows its ✦ AI chip`, (await chip.count()) === 1 && (await chip.isVisible()));
  check(`${L} 11.1 the question's panel has its ✦ AI button too`, (await page.locator('aside [data-question-ai="mq"]').count()) === 1);
  await shot('11-1-question-chip');

  // 2. The chip opens the ✦ AI menu for this question: the one Write row, highlighted; no Rewrite row.
  await press(chip);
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
  await press(writeRow);
  const chat = page.locator('aside [data-write-panel]:has([data-rewrite-target])');
  await chat.waitFor();
  await page.waitForTimeout(500);
  check(`${L} 11.4 it opens the ✦ Write tab, no dialog`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1 && (await page.getByRole('dialog').count()) === 0);
  check(`${L} 11.4 both questions are the chat's chips`, (await chat.locator('[data-rewrite-chip="mq"]').count()) === 1 && (await chat.locator('[data-rewrite-chip="lq"]').count()) === 1);
  check(`${L} 11.4 Reword is a quick button, the box asks "${w.focusLabel}"`, (await chat.locator('button[data-quick="reword"]').count()) === 1 && (await chat.locator(`[data-chat-input][aria-label="${w.focusLabel}"]`).count()) === 1);
  check(`${L} 11.4 the caret waits in the box`, await chat.locator('[data-chat-input]').evaluate((el) => el === document.activeElement));
  await chat.locator('[data-chat-input]').fill(device.lang === 'zh' ? '改考供應而非需求' : 'supply instead of demand');
  await page.waitForTimeout(300);
  await shot('11-4-ask');

  // 5. Send (Change the focus): one card per question, each original above its rewrite; the warnings; nothing written yet.
  const before = await stored();
  await press(chat.locator('[data-chat-send]'));
  await goIfPlan(page, L);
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
  await press(review.locator('[data-rewrite-entry="mq"]').getByRole('button', { name: w.accept, exact: true }));
  await waitSaved(page);
  check(`${L} 11.6 Accept writes the rewrite`, (await stemOf(0))?.includes('supply of rice'), await stemOf(0));
  await shot('11-6-accepted');
  await press(review.locator('[data-rewrite-entry="mq"]').getByRole('button', { name: w.undo, exact: true }));
  await waitSaved(page);
  check(`${L} 11.6 Undo puts the original back`, (await stemOf(0))?.includes('demand for rice'), await stemOf(0));
  const history = await page.evaluate(() => document.querySelectorAll('[data-rewrite-entry][data-status="accepted"]').length);
  await press(review.locator('[data-rewrite-accept-all]'));
  await waitSaved(page);
  check(`${L} 11.6 Accept all writes both`, (await stemOf(0))?.includes('supply of rice') && (await review.locator('[data-rewrite-entry][data-status="accepted"]').count()) === history + 2, await stemOf(0));
  await closeToastsNow(page);
  await press(chat.locator('[data-rewrite-close]'));
  await page.waitForTimeout(500);
  check(`${L} 11.6 ✕ stays in the ✦ Write tab, the paper chat back, nothing attached`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1 && (await paperChatOn(page)));
  check(`${L} 11.6 the run stays in the timeline, its buttons gone`, (await page.locator('aside [data-rewrite-thread]').count()) === 1 && (await page.locator('aside [data-rewrite-thread] [data-rewrite-accept], aside [data-rewrite-accept-all]').count()) === 0);
  await shot('11-6-closed');

  // 7. Clear the selection (Edit tab, the panel's close button beside its ✦ AI button, Escape): the toolbar's ✦ AI on the whole paper.
  if (await page.locator('[data-sidebar-tab="edit"]').first().isVisible().catch(() => false)) {
    await press(page.locator('[data-sidebar-tab="edit"]').first());
    await page.waitForTimeout(400);
  }
  await press(page.locator('aside [data-question-ai] + button').first()).catch(() => {});
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  const door = page.locator('[data-ai-door]:visible');
  if (await door.count()) {
    await press(door.first());
    await page.waitForTimeout(700);
    check(`${L} 11.7 the toolbar's ✦ AI lists ${w.write} (scope: what is selected)`, (await writeRow.count()) === 1);
    check(`${L} 11.7 on the whole paper it is runnable, no "select first" reason on the row`, (await writeRow.locator('[data-reason]').count()) === 0 && !(await writeRow.innerText()).match(/\b2\b/), await writeRow.innerText().catch(() => 'absent'));
    await shot('11-7-toolbar-menu');
    await press(writeRow);
    await page.waitForTimeout(800);
    check(`${L} 11.7 it opens the paper chat in the ✦ Write tab: no question or rewrite target`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1 && (await paperChatOn(page)));
  } else {
    check(`${L} 11.7 the toolbar's ✦ AI button is on screen`, false, 'not visible at this width');
  }
}

// --- step 12: the ✦ AI menu's one Write row, ⌘K, the quick buttons (k-0827 step 5) ------------------

async function step12({ page, relay, device, L, w, shot }) {
  const kit = makeKit(page);
  const writeRow = page.locator('[data-verb="write.chat"]');
  const asideBox = () => page.locator('aside').first().boundingBox();
  const writeTabOn = async () => (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1;
  const placeOf = () => page.locator('[data-side-panel-place]').first().getAttribute('data-side-panel-place');
  const closeChat = async () => {
    const x = page.locator('aside [data-draft-close], aside [data-rewrite-close]').first();
    if (await x.isVisible().catch(() => false)) await press(x);
    await page.waitForTimeout(400);
  };

  // a. The ✦ AI menu: the whole paper has one Write row, write.chat, runnable; none of the old rows anywhere.
  await press(page.locator('[data-ai-door]:visible').first());
  await page.waitForTimeout(700);
  const verbsAll = await verbsInMenu(page);
  check(`${L} 12.a the whole paper: one Write row, write.chat, runnable`, verbsAll.filter((v) => v === 'write.chat').length === 1 && (await writeRow.locator('[data-reason]').count()) === 0, verbsAll.join());
  check(`${L} 12.a none of write.draft, write.modify, write.rewrite, create.studio, create.lqDraft, write.explanation is a row`, (await goneRows(page)).length === 0, verbsAll.join());
  await shot('12-a-menu-paper');
  await press(writeRow);
  await page.waitForTimeout(800);
  check(`${L} 12.a the whole paper: it opens the paper chat in the ✦ Write tab`, (await writeTabOn()) && (await paperChatOn(page)));
  // a question's chip: write.chat highlighted; an empty one opens Draft, one with words Modify.
  await kit.pick('eq');
  await press(kit.chipFor('eq'));
  await page.waitForTimeout(600);
  check(`${L} 12.a a question's chip: write.chat is highlighted, no old rows`, (await writeRow.count()) === 1 && ((await writeRow.getAttribute('class')) ?? '').includes('bg-surface-hover') && (await goneRows(page)).length === 0, (await verbsInMenu(page)).join());
  await press(writeRow);
  await page.waitForTimeout(700);
  check(`${L} 12.a an empty question: the Draft chip`, (await page.locator('aside [data-question-target="eq"][data-target-mode="draft"]').count()) === 1);
  await closeChat();
  await kit.pick('pq1');
  await press(kit.chipFor('pq1'));
  await page.waitForTimeout(600);
  await press(writeRow);
  await page.waitForTimeout(700);
  check(`${L} 12.a a question with words: the Modify chip`, (await page.locator('aside [data-question-target="pq1"][data-target-mode="modify"]').count()) === 1);
  await closeChat();

  // b. ⌘K.
  const asked = relay.generates.length;
  await kit.clearSelection();
  check(`${L} 12.b ⌘K finds ${w.writeCmd}`, await runCommand(page, w.writeCmd, 'more:writeChat'));
  check(`${L} 12.b … and it opens the paper chat in the ✦ Write tab`, (await writeTabOn()) && (await paperChatOn(page)));
  await kit.pick('eq');
  check(`${L} 12.b ⌘K finds ${w.draftCmd}`, await runCommand(page, w.draftCmd, 'more:draft'));
  check(`${L} 12.b … the Draft chip on the question`, (await page.locator('aside [data-question-target="eq"][data-target-mode="draft"]').count()) === 1);
  await closeChat();
  await kit.pick('pq1');
  check(`${L} 12.b ⌘K finds ${w.modifyCmd}`, await runCommand(page, w.modifyCmd, 'more:modify'));
  check(`${L} 12.b … the Modify chip on the question`, (await page.locator('aside [data-question-target="pq1"][data-target-mode="modify"]').count()) === 1);
  await closeChat();
  check(`${L} 12.b ⌘K finds ${w.lqCmd}…`, await runCommand(page, w.lqCmd, 'more:lqDraft'));
  check(`${L} 12.b … the chat is set to LQ`, (await writeTabOn()) && (await page.locator('aside [data-write-panel] [data-chat-settings-summary]').innerText().catch(() => '')).startsWith('LQ'));
  await closeChat();
  await kit.pick('rq1');
  check(`${L} 12.b ⌘K finds ${w.regenCmd}`, await runCommand(page, w.regenCmd, 'more:regenerateExplanation'));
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
  }
  await shot('12-c-quick-row');
  const bar = page.getByRole('status', { name: 'AI' });
  const cards = page.locator('[role="dialog"]').filter({ has: page.locator('[data-diff]') });
  const docBefore12 = JSON.stringify((await docOf(page, 'one-chat-new')).questions);
  const floating = (await placeOf()) === 'floating';
  const calls0 = relay.generates.length;
  await press(quick.locator('[data-quick="explanation"]'));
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
  await press(bar.getByRole('button', { name: w.discard, exact: true })).catch(() => {});
  await page.waitForTimeout(500);

  // Improve wording on one question (pq1).
  await kit.pick('pq1');
  await press(kit.chipFor('pq1'));
  await page.waitForTimeout(600);
  await press(writeRow);
  const chat1 = page.locator('aside [data-write-panel]:has([data-question-target="pq1"])');
  const quick1 = chat1.locator('[data-quick-actions]');
  await quick1.waitFor();
  const names1 = await quick1.locator('[data-quick]').evaluateAll((els) => els.map((el) => el.getAttribute('data-quick')));
  check(`${L} 12.c an MC without an explanation: Improve wording only (no New explanation)`, names1.includes('wording') && !names1.includes('explanation'), names1.join());
  const calls1 = relay.generates.length;
  await press(quick1.locator('[data-quick="wording"]'));
  await bar.getByText(w.wordHead).first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(600);
  check(`${L} 12.c Improve wording: one relay call, the wording enhancer's`, relay.generates.length === calls1 + 1 && relay.raws.at(-1).includes('Task: question-polish.'), `${relay.generates.length - calls1}`);
  check(`${L} 12.c its bar offers Accept all / Discard by the page`, (await bar.isVisible()) && (await bar.getByRole('button', { name: w.discard, exact: true }).count()) === 1);
  await shot('12-c-wording-bar');
  await press(bar.getByRole('button', { name: w.discard, exact: true })).catch(() => {});
  await page.waitForTimeout(500);

  // Improve wording on several questions: the rewrite composer's quick row has it too (and no New explanation).
  await kit.selectAllAndOpenDoor();
  await press(writeRow);
  const many = page.locator('aside [data-write-panel]:has([data-rewrite-target])');
  await many.waitFor();
  const quickMany = many.locator('[data-quick-actions]');
  const namesMany = await quickMany.locator('[data-quick]').evaluateAll((els) => els.map((el) => el.getAttribute('data-quick')));
  check(`${L} 12.c several questions: Improve wording is in the quick row, New explanation is not`, namesMany.includes('wording') && !namesMany.includes('explanation'), namesMany.join());
  const callsMany = relay.generates.length;
  await press(quickMany.locator('[data-quick="wording"]'));
  await bar.getByText(w.wordHead).first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(600);
  check(`${L} 12.c … one relay call for the questions together, the wording enhancer's`, relay.generates.length === callsMany + 1 && relay.raws.at(-1).includes('Task: question-polish.'), `${relay.generates.length - callsMany}`);
  await shot('12-c-wording-several');
  await press(bar.getByRole('button', { name: w.discard, exact: true })).catch(() => {});
  await page.waitForTimeout(500);

  // Neither button on a long question.
  await kit.pick('lq');
  await press(kit.chipFor('lq'));
  await page.waitForTimeout(600);
  await press(writeRow);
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

  const pickEmpty = async () => {
    await press(page.locator('#print-root [data-question-id="eq"]').first());
    await page.waitForTimeout(700);
  };

  // 1. The empty long question's Draft this question opens in the ✦ Write tab.
  await pickEmpty();
  const chip = page.locator('#print-root [data-question-ai="eq"]').first();
  await press(chip);
  await page.waitForTimeout(600);
  await press(page.locator('[data-verb="write.chat"]'));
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
  await press(pane.locator('[data-chat-settings]'));
  const qPop = page.locator('[data-chat-settings-pop]');
  await qPop.waitFor();
  check(`${L} 1 ⚙ holds Draft's settings: level, marks, parts`, (await qPop.locator('[data-draft-setting="level"]').count()) === 1 && (await qPop.locator('[data-draft-setting="marks"]').count()) === 1 && (await qPop.locator('[data-draft-setting="parts"]').count()) === 1);
  check(`${L} 1 no MC form for an LQ`, (await qPop.locator('[data-draft-setting="form"]').count()) === 0);
  {
    const box = await qPop.boundingBox();
    const vp = page.viewportSize();
    check(`${L} 1 ⚙ stays inside the window`, Boolean(box && vp) && box.x >= 0 && box.x + box.width <= vp.width + 1 && box.y >= 0, JSON.stringify(box));
  }
  await press(qPop.locator('[data-draft-setting="marks"] button').filter({ hasText: /^8$/ }));
  await shot('1-question-settings');
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(300);
  check(`${L} 1 ⚙ closes and its line says 8 marks`, (await qPop.count()) === 0 && /8/.test(await pane.locator('[data-chat-settings-summary]').innerText()), await pane.locator('[data-chat-settings-summary]').innerText());

  const picker = page.locator('[data-reference-picker]');
  const takePicked = async () => {
    await press(picker.getByRole('button', { name: w.use }));
    await picker.waitFor({ state: 'detached' });
    await page.waitForTimeout(300);
  };
  const openPicker = async () => {
    await press(pane.locator('[data-draft-add-ref]'));
    await picker.waitFor();
    await page.waitForTimeout(400);
  };

  // 2. The picker has MC | LQ and This paper; an LQ from the Past paper bank.
  await openPicker();
  check(`${L} 2 the picker has an MC | LQ switch`, (await picker.locator('[data-picker-kind="lq"]').count()) === 1);
  check(`${L} 2 and a This paper side`, (await picker.locator('[data-picker-source="paper"]').innerText()).includes(w.paper));
  await press(picker.locator('[data-picker-kind="lq"]'));
  await press(picker.locator('[data-picker-source="past"]'));
  const card = picker.locator('[data-reference-card]').first();
  if (!(await card.waitFor({ timeout: 8_000 }).then(() => true, () => false))) {
    await press(picker.locator('[data-reference-rail] [data-pastpaper-topic]:not([data-pastpaper-topic=""])').first());
    await card.waitFor({ timeout: 15_000 });
  }
  const bankLabel = (await card.getAttribute('data-reference-card')) ?? '';
  await press(card);
  await shot('2-picker-lq-bank');
  await takePicked();
  check(`${L} 2 the bank LQ is a reference, with an LQ badge`, (await pane.locator('[data-draft-refs="1"]').count()) === 1 && (await pane.locator('[data-ref-long]').count()) === 1, bankLabel);

  // 3. This paper: the long question Q2; the one being drafted is listed but can't be picked.
  await openPicker();
  await press(picker.locator('[data-picker-source="paper"]'));
  await picker.locator('[data-this-paper]').waitFor();
  check(`${L} 3 This paper stays on LQ and lists the paper's long questions`, (await picker.locator('[data-paper-card="lq"]').count()) === 1 && (await picker.locator('[data-paper-card="mc1"]').count()) === 0);
  check(`${L} 3 the question being drafted can't be picked`, (await picker.locator('[data-paper-card="eq"]').isDisabled()) === true);
  await press(picker.locator('[data-paper-card="lq"]'));
  await picker.locator('[data-paper-preview] [data-reference-long]').waitFor();
  await shot('3-picker-this-paper');
  await takePicked();
  check(`${L} 3 two references now`, (await pane.locator('[data-draft-refs="2"]').count()) === 1);

  // 4. My questions, switched to LQ: the teacher's own long question.
  await openPicker();
  await press(picker.locator('[data-picker-source="mine"]'));
  const mineCard = picker.locator('[data-my-card]').first();
  await mineCard.waitFor({ timeout: 15_000 });
  check(`${L} 4 My questions lists only the long questions`, (await picker.locator('[data-my-card]').count()) >= 1 && (await picker.locator('[data-my-list]').innerText()).includes('LQ'));
  await press(mineCard);
  await picker.locator('[data-my-preview] [data-reference-long]').waitFor({ timeout: 15_000 });
  await takePicked();
  check(`${L} 4 three references, all long questions`, (await pane.locator('[data-draft-refs="3"]').count()) === 1 && (await pane.locator('[data-ref-long]').count()) === 3);
  await shot('4-three-references');

  // 5. Draft with an empty box: all three go with the request, with their parts and schemes.
  await press(pane.locator('[data-chat-send]'));
  await page.locator('[data-turn="ai"][data-status="working"]').waitFor({ state: 'detached', timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(600);
  const sent = relay.generates.at(-1)?.raw ?? '';
  check(`${L} 5 the request carries the bank LQ`, sent.includes(bankLabel.split('/')[0]) || sent.includes('DSE'), bankLabel);
  check(`${L} 5 the request carries this paper's Q2 with its scheme`, sent.includes('rent ceiling') && sent.includes('Quantity supplied falls'));
  check(`${L} 5 the request carries the teacher's own LQ with its scheme`, sent.includes('imports rice from Thailand') && sent.includes('Specialise in the good'));
  await shot('5-proposal');
  await press(pane.getByRole('button', { name: w.accept }).last());
  await page.waitForTimeout(2500);
  const stored = (await storedDoc(page)).questions?.find((q) => q.id === 'eq');
  check(`${L} 5 Accept writes the long question in place`, stored?.parts?.length === 2, JSON.stringify(stored?.parts?.map((p) => p.marks)));

  // 5b. Step 3: after the accept the chat goes on as Modify, with the quick buttons above the box.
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
  }
  await shot('5b-modify-quick');

  // 5c. Another question selected on the page: a dashed chip, never swapped in quietly; its tap makes it the target.
  {
    await press(page.locator('#print-root [data-question-id="mc1"]').first());
    await page.waitForTimeout(600);
    const other = pane.locator('[data-draft-other="mc1"]');
    check(`${L} 5c a dashed chip offers the selected question`, (await other.count()) === 1 && (await pane.locator('[data-question-target="eq"]').count()) === 1, await other.innerText().catch(() => ''));
    await shot('5c-other-selected');
    await press(other);
    await page.waitForTimeout(600);
    const mcPane = page.locator('aside [data-write-panel]:has([data-question-chat="mc1"])');
    check(`${L} 5c its tap makes it the target, to modify`, (await mcPane.locator('[data-question-target="mc1"][data-target-mode="modify"]').count()) === 1);
    check(`${L} 5c the long question's part stays in the timeline above, its buttons gone`, (await mcPane.locator('[data-question-segment="eq"]').count()) === 1 && (await mcPane.locator('[data-question-segment="eq"] [data-chat-accept], [data-question-segment="eq"] [data-chat-discard]').count()) === 0);
  }

  // 6. ✕ takes the question away in the same chat; the paper's chat offers This paper too.
  await closeToastsNow(page);
  await press(page.locator('aside [data-draft-close]'));
  await page.waitForTimeout(400);
  check(`${L} 6 ✕ stays in the ✦ Write tab`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1);
  check(`${L} 6 the paper chat again (nothing attached), the question's turns still in the timeline`, (await paperChatOn(page)) && (await page.locator('aside [data-question-segment="eq"]').count()) === 1);
  await shot('6-back-to-new');
  const writeTab = page.locator('[data-sidebar-tab="write"]').first();
  if ((await writeTab.getAttribute('aria-selected')) !== 'true') await press(writeTab);
  await press(page.locator('aside [data-write-pick], aside [data-add-reference]').first());
  await picker.waitFor();
  check(`${L} 6 the paper's chat picker has This paper`, (await picker.locator('[data-picker-source="paper"]').count()) === 1);
  // Step 2 (k-0827): the paper's chat writes MC or LQ, so its picker has the switch too.
  check(`${L} 6 and the MC | LQ switch`, (await picker.locator('[data-picker-kinds]').count()) === 1);
  await press(picker.locator('[data-picker-source="paper"]'));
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
  check(`${L} 7 nothing attached, and the credits row has the plan line`, (await paperChatOn(page)) && (await composer.locator('[data-plan-line]').count()) === 1, await composer.innerText().catch(() => ''));
  await press(composer.locator('[data-chat-settings]'));
  const pop = page.locator('[data-chat-settings-pop]');
  await pop.waitFor();
  const kinds = await pop.locator('[data-chat-kind-option]').evaluateAll((els) => els.map((el) => el.getAttribute('data-chat-kind-option')).join());
  check(`${L} 7 ⚙ offers Auto · MC · LQ`, kinds === 'auto,mc,lq', kinds);
  await press(pop.locator('[data-chat-kind-option="lq"]'));
  await pop.locator('[data-chat-marks]').waitFor();
  check(`${L} 7 LQ: marks instead of how many and level`, (await pop.locator('[data-chat-marks-option]').count()) === 8);
  await press(pop.locator('[data-chat-marks-option="6"]'));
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
  await press(composer.locator('[data-chat-send]'));
  await goIfPlan(page, L);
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
  await lqCard.scrollIntoViewIfNeeded();
  await shot('7-lq-card');
  await press(lqCard.locator('[data-long-accept]'));
  await page.waitForTimeout(2000);
  const after = (await storedDoc(page)).questions ?? [];
  const made = after.find((q) => q.type === 'structured' && q.aiMade && (q.tags ?? []).includes('J.trade'));
  check(`${L} 7 Accept adds one AI-made long question, tagged`, after.length === questionsBefore + 1 && Boolean(made), String(after.length));
  check(`${L} 7 tagged with our LQ topic over its EDB code`, JSON.stringify(made?.tags) === JSON.stringify(['J.trade', '@lq:in-trade']), JSON.stringify(made?.tags));
  check(`${L} 7 with both parts and their schemes`, made?.parts?.length === 2 && made.parts.every((p) => p.scheme), JSON.stringify(made?.parts?.map((p) => p.marks)));
  check(`${L} 7 the lqCard says it is in the paper`, (await panel.locator('[data-long-draft][data-state="added"]').count()) === 1);
  await shot('7-accepted');

  // 8. ⌘K's Draft an LQ… (a ✦ AI menu row until step 5) opens this chat on LQ: no dialog.
  await press(composer.locator('[data-chat-settings]'));
  await press(page.locator('[data-chat-settings-pop] [data-chat-kind-option="mc"]'));
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(300);
  check(`${L} 8 ⌘K finds Draft an LQ…`, await runCommand(page, device.lang === 'zh' ? '草擬 LQ' : 'Draft an LQ', 'more:lqDraft'));
  await page.waitForTimeout(1000);
  check(`${L} 8 Draft an LQ opens no dialog`, (await page.getByRole('dialog').count()) === 0);
  check(`${L} 8 it opens the ✦ Write tab`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1);
  const summary2 = await page.locator('aside [data-write-panel] [data-chat-settings-summary]').innerText().catch(() => '');
  check(`${L} 8 on LQ`, summary2.startsWith('LQ'), summary2);
  await shot('8-menu-row');

  // 8b. u-28of: ⚙ short totals and Parts; Parts 1, 3 marks → a short LQ, the task under the stem, no (a).
  {
    await closeToasts();
    const composer8 = page.locator('aside [data-write-panel] [data-chat-composer]');
    await press(composer8.locator('[data-chat-settings]'));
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
    {
      const box = await pop8.boundingBox();
      const vp8 = page.viewportSize();
      const rows = await Promise.all(['[data-chat-topic]', '[data-chat-marks]', '[data-chat-parts]'].map((sel) => pop8.locator(sel).boundingBox()));
      const inside = Boolean(box && vp8) && rows.every((r) => r && r.x >= box.x - 1 && r.x + r.width <= box.x + box.width + 1) && box.x >= 0 && box.x + box.width <= vp8.width + 1;
      check(`${L} 8b the Topic, Marks and Parts rows fit in ⚙, inside the window`, inside, JSON.stringify({ box, rows }));
    }
    await press(pop8.locator('[data-chat-marks-option="3"]'));
    await press(pop8.locator('[data-chat-parts-option="1"]'));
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
    await press(composer8.locator('[data-chat-send]'));
    await goIfPlan(page, L);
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
    await press(card8.locator('[data-long-accept]'));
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
    await press(composer8.locator('[data-chat-settings]'));
    await press(pop8.locator('[data-chat-marks-option="any"]'));
    await press(pop8.locator('[data-chat-parts-option="any"]'));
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
  await press(door9);
  await page.waitForTimeout(700);
  const rewriteRow = page.locator('[data-verb="write.chat"]');
  const rowOk = (await rewriteRow.count()) === 1 && (await rewriteRow.locator('[data-reason]').count()) === 0;
  check(`${L} 9 ⌘A: the toolbar's ✦ AI offers Write with AI… (runnable, for the selected questions)`, rowOk && /\b[2-9]\b/.test(await rewriteRow.innerText()), (await rewriteRow.count()) ? await rewriteRow.innerText() : 'absent');
  if (rowOk) {
    const before9 = relay.generates.length;
    await press(rewriteRow);
    await page.waitForTimeout(800);
    const rw = page.locator('aside [data-write-panel]:has([data-rewrite-target])');
    await rw.waitFor({ timeout: 8000 });
    check(`${L} 9 it opens this chat, no dialog`, (await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').count()) === 1 && (await page.getByRole('dialog').count()) === 0 && (await page.locator('aside [data-chat-composer]').count()) === 1);
    const chips = await rw.locator('[data-rewrite-chip]').count();
    check(`${L} 9 the selected questions are the chips`, chips >= 2, String(chips));
    {
      const row = await rw.locator('[data-rewrite-target]').boundingBox();
      const aside = await page.locator('aside').first().boundingBox();
      check(`${L} 9 the chips wrap inside the sidebar`, Boolean(row && aside) && row.x >= aside.x - 1 && row.x + row.width <= aside.x + aside.width + 1, `${JSON.stringify(row)} in ${JSON.stringify(aside)}`);
    }
    await shot('9-rewrite-target');
    await press(rw.locator('button[data-quick="reword"]'));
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
    await press(thread.locator('[data-rewrite-accept-all]'));
    await page.waitForTimeout(2000);
    const after9 = (await storedDoc(page)).questions ?? [];
    check(`${L} 9 Accept all rewrites them`, JSON.stringify(after9) !== docBefore && JSON.stringify(after9).includes('Reworded by the stand-in AI.'));
    await closeToastsNow(page);
    await press(rw.locator('[data-rewrite-close]'));
    await page.waitForTimeout(500);
    check(`${L} 9 ✕: back to the paper chat, the run kept in the timeline without buttons`, (await page.locator('aside [data-rewrite-target]').count()) === 0 && (await page.locator('aside [data-rewrite-thread]').count()) === 1 && (await page.locator('aside [data-rewrite-accept-all]').count()) === 0);
    await shot('9-rewrite-closed');
  }

  check(`${L} no page errors`, errors.length === 0, errors.join(' | '));
  check(`${L} nothing escaped to a real AI host`, relay.leaks.length === 0, relay.leaks.join(', '));
  await context.close();
}

// --- step 13 (k-0876 step 1): the chat's header, its Now line, kept threads, History, New chat, Close ---

async function step13({ page, device, L, shot }) {
  const kit = makeKit(page);
  const panel = page.locator('aside [data-write-panel]');
  const header = panel.locator('[data-chat-header]');
  const nowTone = () => panel.locator('[data-chat-now]').getAttribute('data-chat-now');
  const fits = async (what, el) => {
    const box = await el.boundingBox();
    check(`${L} ${what} fits the window`, Boolean(box) && box.x >= -1 && box.x + box.width <= device.viewport.width + 1 && box.y + box.height <= device.viewport.height + 1, JSON.stringify(box));
  };
  const toWrite = async () => {
    const tab = page.locator('[data-sidebar-tab="write"]').first();
    if ((await tab.getAttribute('aria-selected')) !== 'true') await press(tab);
    await panel.waitFor();
    await page.waitForTimeout(400);
  };

  // 1. A question's ✦ AI → Write with AI…: the chat's header has its title, History, New chat and ✕; the Now line says what it works on.
  await kit.pick('eq');
  await press(kit.chipFor('eq'));
  await page.waitForTimeout(600);
  await press(page.locator('[data-verb="write.chat"]'));
  await panel.locator('[data-question-draft="eq"]').waitFor();
  await page.waitForTimeout(500);
  check(`${L} 13.1 the header has History, New chat and Close`, (await header.locator('[data-write-past-chats]').count()) === 1 && (await header.locator('[data-write-new-chat]').count()) === 1 && (await header.locator('[data-write-close]').count()) === 1);
  check(`${L} 13.1 New chat is greyed in a blank chat`, await header.locator('[data-write-new-chat]').isDisabled());
  check(`${L} 13.1 the Now line names the question`, (await nowTone()) === 'idle' && /1/.test(await panel.locator('[data-chat-now]').innerText()), await panel.locator('[data-chat-now]').innerText());
  await fits('13.1 the header', header);
  await shot('13-1-header');

  // 2. Draft it: a proposal waits, and the Now line says so.
  await press(panel.locator('[data-chat-send]'));
  await idle(page);
  check(`${L} 13.2 a proposal waits: the Now line says so`, (await nowTone()) === 'wait');
  await shot('13-2-waiting');

  // 3. ✕ on the question chip, then a reload: the closed question chat is still in the chat (saved, not in memory).
  await press(panel.locator('[data-draft-close]'));
  await page.waitForTimeout(800);
  await page.reload();
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(1500);
  // The browser build opens on the start screen: open the paper again.
  const card = page.getByText(/Question chat verify/).first();
  if (await card.isVisible().catch(() => false)) {
    await card.click();
    await page.locator('#print-root').first().waitFor();
    await page.waitForTimeout(1200);
  }
  await toWrite();
  check(`${L} 13.3 after a reload the closed question chat is still in the timeline`, (await panel.locator('[data-question-segment="eq"]').count()) === 1);
  check(`${L} 13.3 it has no buttons left`, (await panel.locator('[data-chat-accept], [data-chat-discard]').count()) === 0);
  const title = (await header.locator('[data-chat-title]').innerText()).trim();
  check(`${L} 13.3 the chat is named after it`, title.length > 0, title);
  check(`${L} 13.3 New chat is offered`, await header.locator('[data-write-new-chat]').isEnabled());
  await shot('13-3-after-reload');

  // 4. New chat: a blank chat, nothing going on; History lists the first one, and opening it brings its thread back.
  await press(header.locator('[data-write-new-chat]'));
  await page.waitForTimeout(500);
  check(`${L} 13.4 New chat starts blank`, (await panel.locator('[data-question-segment]').count()) === 0 && (await nowTone()) === 'idle' && (await panel.locator('[data-write-opener]').count()) === 1);
  await press(header.locator('[data-write-past-chats]'));
  const row = panel.locator('[data-past-chat]');
  await row.first().waitFor();
  check(`${L} 13.4 History lists the earlier chat`, (await row.count()) === 1);
  await fits('13.4 the History list', panel.locator('[data-past-chats-list]'));
  await shot('13-4-history');
  await press(row.first().locator('button').first());
  await page.waitForTimeout(500);
  check(`${L} 13.4 opening it brings its question chat back`, (await panel.locator('[data-question-segment="eq"]').count()) === 1);

  // 5. ✕ Close: the panel goes back to the tab before ✦ Write; where it floats over the page it steps aside.
  await press(header.locator('[data-write-close]'));
  await page.waitForTimeout(600);
  const writeShown = await page.locator('[data-sidebar-tab="write"][aria-selected="true"]').isVisible().catch(() => false);
  check(`${L} 13.5 Close puts the chat away`, !writeShown && !(await panel.isVisible().catch(() => false)));
  await shot('13-5-closed');
  // And it comes back as it was.
  await toWrite();
  check(`${L} 13.5 reopened, the chat is as it was`, (await panel.locator('[data-question-segment="eq"]').count()) === 1);
}

/**
 * k-0876 step 2: one composer for every door. Nothing attached, one question attached (its ✦ AI →
 * Write with AI…) and two attached (⌘A → Write with AI…) show the same frame in the same place:
 * the box, ＋ Reference / ⚙ / Send row and the credits row line up; the attached chip says
 * "attached"; each suggestion shows what one click costs.
 */
async function step14({ page, device, L, shot }) {
  const kit = makeKit(page);
  const panel = page.locator('aside [data-write-panel]');
  const composer = panel.locator('[data-chat-composer]');
  const zh = device.lang === 'zh';
  const toWrite = async () => {
    const tab = page.locator('[data-sidebar-tab="write"]').first();
    if ((await tab.getAttribute('aria-selected')) !== 'true') await press(tab);
    await panel.waitFor();
    await page.waitForTimeout(400);
  };
  /** Where the frame's parts sit: the same x and width for the box, whatever is attached. */
  const layout = async () => {
    const box = await composer.locator('[data-chat-input]').boundingBox();
    const send = await composer.locator('[data-chat-send]').boundingBox();
    return { x: Math.round(box?.x ?? -1), width: Math.round(box?.width ?? -1), send: Math.round(send?.x ?? -1) };
  };
  const parts = async () => ({
    composers: await composer.count(),
    box: await composer.locator('[data-chat-input]').count(),
    send: await composer.locator('[data-chat-send]').count(),
    credits: await composer.locator('[data-chat-ai-status]').count(),
  });
  const whole = (p) => p.composers === 1 && p.box === 1 && p.send === 1 && p.credits === 1;
  const fits = async (what, el) => {
    const b = await el.boundingBox();
    check(`${L} ${what} fits the window`, Boolean(b) && b.x >= -1 && b.x + b.width <= device.viewport.width + 1 && b.y + b.height <= device.viewport.height + 1, JSON.stringify(b));
  };

  // 1. Nothing attached.
  await toWrite();
  const base = await layout();
  check(`${L} 14.1 nothing attached: the whole frame`, whole(await parts()), JSON.stringify(await parts()));
  await shot('14-1-nothing-attached');

  // 2. One question with words, from its ✦ AI: attached, with suggestions and their costs.
  await kit.pick('mq');
  await press(kit.chipFor('mq'));
  await page.waitForTimeout(600);
  await press(page.locator('[data-verb="write.chat"]'));
  await panel.locator('[data-question-target="mq"]').waitFor();
  await page.waitForTimeout(500);
  const chip = (await panel.locator('[data-question-target="mq"]').innerText()).trim();
  check(`${L} 14.2 the chip says the question is attached`, zh ? /已附上/.test(chip) : /attached/.test(chip), chip);
  check(`${L} 14.2 the chip names no action`, !(zh ? /擬寫|修改/ : /Draft|Modify/).test(chip), chip);
  check(`${L} 14.2 one question: the whole frame`, whole(await parts()), JSON.stringify(await parts()));
  const one = await layout();
  check(`${L} 14.2 the box and Send sit where they did with nothing attached`, one.x === base.x && one.width === base.width && one.send === base.send, `${JSON.stringify(base)} → ${JSON.stringify(one)}`);
  const quick = composer.locator('[data-quick-actions] button[data-quick]');
  const costs = composer.locator('[data-quick-actions] [data-quick-cost]');
  const offered = await quick.evaluateAll((els) => els.map((el) => el.getAttribute('data-quick')));
  check(`${L} 14.2 Reword · Change the focus · Harder · Easier offered`, ['reword', 'focus', 'harder', 'easier'].every((id) => offered.includes(id)), offered.join());
  check(`${L} 14.2 each suggestion shows its cost`, (await costs.count()) === (await quick.count()), `${await costs.count()} of ${await quick.count()}`);
  const costText = (await costs.first().innerText().catch(() => '')).trim();
  check(`${L} 14.2 the cost reads ${zh ? '約 n' : '~n'}`, zh ? /^約 \d/.test(costText) : /^~\d/.test(costText), costText);
  await fits('14.2 the composer', composer);
  await fits('14.2 the suggestions', composer.locator('[data-quick-actions]'));
  await shot('14-2-one-attached');

  // 3. Both questions: each a chip after "Attached:", the same frame, Reword with its cost.
  await kit.selectAllAndOpenDoor();
  await press(page.locator('[data-verb="write.chat"]'));
  await panel.locator('[data-rewrite-target]').waitFor();
  await page.waitForTimeout(500);
  const label = (await panel.locator('[data-rewrite-target]').innerText()).trim();
  check(`${L} 14.3 two questions: "Attached:" and a chip each`, (zh ? /已附上/ : /Attached/).test(label) && (await panel.locator('[data-rewrite-chip]').count()) === 2, label);
  check(`${L} 14.3 two questions: the whole frame`, whole(await parts()), JSON.stringify(await parts()));
  const two = await layout();
  check(`${L} 14.3 the box and Send still in the same place`, two.x === base.x && two.width === base.width && two.send === base.send, `${JSON.stringify(base)} → ${JSON.stringify(two)}`);
  check(`${L} 14.3 Reword shows its cost`, (await composer.locator('button[data-quick="reword"] [data-quick-cost]').count()) === 1);
  await fits('14.3 the composer', composer);
  await shot('14-3-two-attached');

  // 4. ✕ takes them away: nothing attached again, the frame unchanged.
  await press(panel.locator('[data-rewrite-close]'));
  await page.waitForTimeout(500);
  check(`${L} 14.4 ✕: nothing attached again`, (await panel.locator('[data-rewrite-target], [data-question-target]').count()) === 0 && whole(await parts()));
}

/**
 * Step 15 (k-0876 step 3, read first): nothing attached, the credits row says nothing is spent
 * until Send; clear words show their plan and cost under the box before Send; unclear words are
 * read first (Jev not offered here, so the intent-only main read) and wait on a plan card with Go /
 * Not that; Go writes; a number alone gets a question back with one button per reading. No
 * "＋ New · after Qn" chip anywhere.
 */
async function step15({ page, relay, device, L, shot }) {
  const zh = device.lang === 'zh';
  const panel = page.locator('aside [data-write-panel]');
  const composer = panel.locator('[data-chat-composer]');
  const box = composer.locator('[data-chat-input]');
  const line = composer.locator('[data-plan-line]');
  const now = () => panel.locator('[data-chat-now]').innerText();
  const tab = page.locator('[data-sidebar-tab="write"]').first();
  if ((await tab.getAttribute('aria-selected')) !== 'true') await press(tab);
  await panel.waitFor();
  await page.waitForTimeout(600);

  // 1. Nothing attached: no "＋ New" chip; the credits row says nothing is spent until Send.
  check(`${L} 15.1 no "＋ New · after Qn" chip`, (await panel.locator('[data-chat-target]').count()) === 0);
  check(`${L} 15.1 the credits row: nothing is spent until you send`, (await line.getAttribute('data-plan-line')) === 'empty' && (zh ? /傳送前不會用點數/ : /Nothing is spent until you send/).test(await line.innerText()), await line.innerText().catch(() => ''));
  await shot('15-1-empty-line');

  // 2. Clear words: the plan and its cost under the box before Send, and "Not right?".
  await box.fill(zh ? '第2題太易，改難啲' : 'make Q2 harder');
  await page.waitForTimeout(700);
  const sureText = await line.innerText().catch(() => '');
  check(`${L} 15.2 the plan line says the plan before Send`, (await line.getAttribute('data-plan-line')) === 'sure' && (zh ? /→ 把第 2 題改難/ : /→ Make Q2 harder/).test(sureText), sureText);
  check(`${L} 15.2 with its cost`, (zh ? /約 \d/ : /~\d/).test(sureText), sureText);
  check(`${L} 15.2 "Not right?" offers the other readings`, (await composer.locator('[data-plan-not-right]').count()) === 1);
  await press(composer.locator('[data-plan-not-right]'));
  await page.waitForTimeout(300);
  check(`${L} 15.2 the other readings open above the line, inside the window`, (await composer.locator('[data-plan-line-others] [data-plan-line-choice]').count()) >= 1);
  const pop = await composer.locator('[data-plan-line-others]').boundingBox();
  check(`${L} 15.2 the readings fit the window`, Boolean(pop) && pop.x >= 0 && pop.x + pop.width <= device.viewport.width && pop.y >= 0, JSON.stringify(pop));
  await shot('15-2-sure-line');
  await press(composer.locator('[data-plan-not-right]'));
  check(`${L} 15.2 nothing was read or written while typing`, relay.reads.length === 0 && relay.generates.length === 0 && relay.decides.length === 0);

  // 3. Unclear words: "I'll read this first"; Send reads (no write) and a plan card waits for Go.
  await box.fill(zh ? '整一個圓形圖版本' : 'a pie chart version');
  await page.waitForTimeout(700);
  check(`${L} 15.3 the line says it will read first`, (await line.getAttribute('data-plan-line')) === 'read', await line.innerText().catch(() => ''));
  await press(composer.locator('[data-chat-send]'));
  const card = panel.locator('[data-plan-card][data-plan-state="waiting"]').last();
  await card.waitFor({ timeout: 20_000 });
  await page.waitForTimeout(500);
  const sentence = (await card.locator('[data-plan-sentence]').innerText()).trim();
  check(`${L} 15.3 the plan card says what it will do`, zh ? sentence === '仿照第 1 題擬寫 1 條新 MC' : sentence === 'Write 1 new MC like Q1', sentence);
  check(`${L} 15.3 where it goes`, (await card.locator('[data-plan-details]').count()) === 1, await card.locator('[data-plan-details]').innerText().catch(() => ''));
  const goText = (await card.locator('[data-plan-go]').innerText()).trim();
  check(`${L} 15.3 Go says its cost`, (zh ? /^開始 · 約 \d/ : /^Go · about \d/).test(goText), goText);
  check(`${L} 15.3 one read, nothing written`, relay.reads.length === 1 && relay.generates.length === 0, `${relay.reads.length} reads, ${relay.generates.length} writes`);
  check(`${L} 15.3 Jev asked first`, relay.decides.length === 1, String(relay.decides.length));
  check(`${L} 15.3 the read sent the paper list, not the syllabus`, (relay.reads[0] ?? '').includes('\\"questions\\"') && !(relay.reads[0] ?? '').includes('keyPoints'), (relay.reads[0] ?? '').slice(0, 200));
  check(`${L} 15.3 the Now line waits for you`, (zh ? /等你決定/ : /Waiting for you/).test(await now()), await now());
  check(`${L} 15.3 the credits row: what Go spends`, (await line.getAttribute('data-plan-line')) === 'waiting' && (zh ? /約用 \d/ : /Go spends about \d/).test(await line.innerText()), await line.innerText().catch(() => ''));
  check(`${L} 15.3 the box is empty again`, (await box.inputValue()) === '');
  await shot('15-3-plan-card');
  await press(card.locator('[data-plan-not-that]'));
  await page.waitForTimeout(300);
  const choices = card.locator('[data-plan-others] [data-plan-choice]');
  check(`${L} 15.4 Not that lists the other readings and Something else`, (await choices.count()) === 2 && (await card.locator('[data-plan-else]').count()) === 1, String(await choices.count()));
  check(`${L} 15.4 since step 4 an answer about the paper's Q1 runs too (not greyed)`, !(await choices.nth(1).isDisabled()));
  await shot('15-4-not-that');

  // 4. Go: it writes, and the card says what was done.
  await press(card.locator('[data-plan-go]'));
  await page.locator('aside [data-plan-card][data-plan-state="went"]').waitFor({ timeout: 10_000 }).catch(() => {});
  await idle(page);
  await page.waitForTimeout(1500);
  check(`${L} 15.5 Go: the card says it was done`, (await panel.locator('[data-plan-card][data-plan-state="went"]').count()) === 1);
  check(`${L} 15.5 Go wrote one new MC with Q1 as the reference`, relay.generates.some((g) => g.feature === 'studio.write'), relay.generates.map((g) => g.feature).join());
  check(`${L} 15.5 the words show once in the chat`, (await panel.locator('[data-chat-user]').filter({ hasText: zh ? '圓形圖' : 'pie chart' }).count()) === 1);
  await shot('15-5-went');

  // 5. A number alone: a question back, one button per reading with its cost.
  const writes = relay.generates.length;
  await box.fill(zh ? '第 2 題' : 'Q2');
  await press(composer.locator('[data-chat-send]'));
  const ask = panel.locator('[data-plan-card][data-plan-state="ask"]').last();
  await ask.waitFor({ timeout: 20_000 });
  await page.waitForTimeout(500);
  const askText = (await ask.innerText()).trim();
  check(`${L} 15.6 the question back names Q2`, (zh ? /你想對第 2 題做甚麼/ : /What would you like me to do with Q2\?/).test(askText), askText.slice(0, 160));
  check(`${L} 15.6 one button per reading`, (await ask.locator('[data-plan-choice]').count()) === 3);
  check(`${L} 15.6 nothing written, one more read`, relay.generates.length === writes && relay.reads.length === 2);
  check(`${L} 15.6 the Now line: pick what to do`, (zh ? /揀要做的事/ : /pick what to do/).test(await now()), await now());
  await shot('15-6-ask-back');
  const box6 = await ask.boundingBox();
  check(`${L} 15.6 the question back fits the panel`, Boolean(box6) && box6.x + box6.width <= device.viewport.width + 1, JSON.stringify(box6));
}

/**
 * Step 17 (k-1137, user u-ld86): "MC" that is marginal cost. A long question on P = MC says "LQ"
 * under the box and is written as one; "write something with MC" is asked about with nothing read or
 * spent, and the button pressed writes that type.
 */
async function step17({ page, relay, device, L, shot }) {
  const zh = device.lang === 'zh';
  const panel = page.locator('aside [data-write-panel]');
  const composer = panel.locator('[data-chat-composer]');
  const box = composer.locator('[data-chat-input]');
  const line = composer.locator('[data-plan-line]');
  const tab = page.locator('[data-sidebar-tab="write"]').first();
  if ((await tab.getAttribute('aria-selected')) !== 'true') await press(tab);
  await panel.waitFor();
  await page.waitForTimeout(600);
  const longWrites = () => relay.raws.filter((r) => r.includes('long-question-draft')).length;

  await box.fill(zh ? '寫啲有 MC 嘅嘢' : 'write something with MC');
  await page.waitForTimeout(700);
  check(`${L} 17.1 the line says it will ask, nothing spent`, (await line.getAttribute('data-plan-line')) === 'kind', await line.innerText().catch(() => ''));
  await shot('17-1-line');
  await press(composer.locator('[data-chat-send]'));
  const ask = panel.locator('[data-plan-card][data-plan-state="ask"]').last();
  await ask.waitFor({ timeout: 20_000 });
  await page.waitForTimeout(500);
  check(`${L} 17.2 one short question: MC or long question`, (zh ? /選擇題還是長題目/ : /multiple-choice question or a long question/).test(await ask.innerText()), await ask.innerText());
  check(`${L} 17.2 two buttons, nothing read or written`, (await ask.locator('[data-plan-choice]').count()) === 2 && !relay.reads.length && !relay.generates.length && !relay.decides.length);
  const at = await ask.boundingBox();
  check(`${L} 17.2 the question fits the panel`, Boolean(at) && at.x + at.width <= device.viewport.width + 1, JSON.stringify(at));
  await shot('17-2-ask');
  await press(ask.locator('[data-plan-choice]').nth(1));
  await page.waitForTimeout(500);
  await idle(page);
  check(`${L} 17.3 the long question's button wrote a long question`, longWrites() === 1, `${longWrites()} of ${relay.generates.length}`);

  await box.fill(zh ? '出一條新長題目，考 P = MC，價格同 MC 都變' : 'Make a new long question, testing P = MC when both price and MC change');
  await page.waitForTimeout(700);
  check(`${L} 17.4 the line names a long question before Send`, (await line.getAttribute('data-plan-line')) === 'sure' && (await line.innerText()).includes('LQ'), await line.innerText().catch(() => ''));
  await shot('17-4-line');
  await press(composer.locator('[data-chat-send]'));
  await page.waitForTimeout(500);
  await idle(page);
  await page.waitForTimeout(800);
  check(`${L} 17.5 P = MC wrote a long question, no MC`, longWrites() === 2 && !relay.reads.length, `${longWrites()} long writes, ${relay.reads.length} reads`);
  await shot('17-5-written');

  // Part B of k-1137: the Dev note box in the narrow sidebar has its own Export once there is a note.
  await page.evaluate(() => localStorage.setItem('econgen.studioReview.web', '1'));
  await box.fill('x');
  const notes = panel.locator('[data-review-note]').last();
  await notes.waitFor();
  check(`${L} 17.6 no Export before a note or a tag`, (await notes.locator('[data-review-note-export]').count()) === 0);
  await notes.locator('[data-review-note-toggle]').click();
  await notes.locator('textarea').fill(zh ? '我要長題目，唔係 MC。' : 'I asked for a long question, not an MC.');
  await notes.locator('[data-review-saved="saved"]').waitFor();
  await notes.scrollIntoViewIfNeeded();
  const outer = await notes.boundingBox();
  const inner = await notes.locator('[data-review-note-export]').boundingBox();
  check(`${L} 17.6 saved is said, and Export fits the note box`, Boolean(outer && inner) && inner.x >= outer.x && inner.x + inner.width <= outer.x + outer.width && outer.x + outer.width <= device.viewport.width, JSON.stringify([outer, inner]));
  await shot('17-6-note-box');
}

// --- step 16 (k-0876 step 4): Answer, New explanation and Improve wording from words, ⚙ Auto, the card's MC | LQ, what each reply cost ---
async function step16({ page, relay, device, L, w, shot }) {
  const zh = device.lang === 'zh';
  const panel = page.locator('aside [data-write-panel]');
  const composer = panel.locator('[data-chat-composer]');
  const box = composer.locator('[data-chat-input]');
  const line = composer.locator('[data-plan-line]');
  const bar = page.getByRole('status', { name: 'AI' });
  const tab = page.locator('[data-sidebar-tab="write"]').first();
  if ((await tab.getAttribute('aria-selected')) !== 'true') await press(tab);
  await panel.waitFor();
  await page.waitForTimeout(600);
  const doc0 = JSON.stringify((await docOf(page, 'one-chat-new')).questions);

  // 1. A question about the paper's Q2: sure, answered in the chat, nothing changes, and what it cost.
  await box.fill(zh ? '第二題點解答案係B？' : 'why is the answer to Q2 B?');
  await page.waitForTimeout(700);
  const ansLine = await line.innerText().catch(() => '');
  check(`${L} 16.1 the plan line: an answer about Q2, nothing changes`, (await line.getAttribute('data-plan-line')) === 'sure' && (zh ? /→ 解答有關第 2 題的問題/ : /→ Answer about Q2; nothing changes/).test(ansLine), ansLine);
  const g1 = relay.generates.length;
  await press(composer.locator('[data-chat-send]'));
  await panel.getByText(ANSWER_TEXT.en, { exact: false }).first().waitFor({ timeout: 20_000 });
  await idle(page);
  await page.waitForTimeout(800);
  const asked = relay.generates.slice(g1);
  check(`${L} 16.1 one studio.pick request, no read`, asked.length === 1 && asked[0].feature === 'studio.pick' && relay.reads.length === 0, asked.map((g) => g.feature).join());
  check(`${L} 16.1 it sent Q2 as the page shows it`, (asked[0]?.raw ?? '').includes('Suppose the price of Good X rises') || (asked[0]?.raw ?? '').includes('假設物品 X 的價格上升'), (asked[0]?.raw ?? '').slice(0, 200));
  check(`${L} 16.1 nothing on the paper changed`, JSON.stringify((await docOf(page, 'one-chat-new')).questions) === doc0);
  const spent1 = await panel.locator('[data-spent]').last().innerText().catch(() => '');
  check(`${L} 16.1 the reply says what it cost`, (zh ? /用了 12 點/ : /Used 12 credits/).test(spent1), spent1);
  await shot('16-1-answer');

  // 2. New explanations for two of the paper's questions, one of which has none yet: the card names it and why, Go greyed,
  //    nothing read or sent (k-0907, 82923680: several run as one request; before it the card said "one question at a time").
  const g2 = relay.generates.length;
  await box.fill(zh ? '為第 1 題和第 2 題寫新的解釋' : 'write new explanations for Q1 and Q2');
  await page.waitForTimeout(700);
  const noneYet = zh ? /第 2 題：還沒有解釋/ : /Question 2: No explanation yet/;
  const xLine = await line.innerText().catch(() => '');
  check(`${L} 16.2 the plan line: new explanations for Q1 and Q2, and that Q2 has none yet (no read)`, (await line.getAttribute('data-plan-line')) === 'notyet' && (zh ? /分別為第 1 題.*第 2 題重寫解釋/ : /Write new explanations for Q1 and Q2/).test(xLine) && noneYet.test(xLine), xLine);
  await press(composer.locator('[data-chat-send]'));
  const card2 = panel.locator('[data-plan-card][data-plan-state="waiting"]').last();
  await card2.waitFor({ timeout: 10_000 });
  await page.waitForTimeout(400);
  const card2Text = await card2.innerText();
  check(`${L} 16.2 the card says Q2 has no explanation yet`, noneYet.test(card2Text), card2Text.slice(0, 200));
  check(`${L} 16.2 Go is greyed; nothing read or sent`, (await card2.locator('[data-plan-go]').isDisabled()) && relay.generates.length === g2 && relay.reads.length === 0);
  await shot('16-2-explanations-one-missing');

  // 3. One question: New explanation runs (the AI bar's review, nothing written before Accept).
  await box.fill(zh ? '為第 1 題寫新的解釋' : 'write a new explanation for Q1');
  await page.waitForTimeout(500);
  await press(composer.locator('[data-chat-send]'));
  await bar.getByText(w.explainHead).first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(700);
  check(`${L} 16.3 New explanation from words: the answer writer's one request`, relay.generates.length === g2 + 1 && relay.raws.at(-1).includes('HKDSE Economics model answers'), `${relay.generates.length - g2}`);
  check(`${L} 16.3 nothing written before Accept`, JSON.stringify((await docOf(page, 'one-chat-new')).questions) === doc0);
  await shot('16-3-explanation-q1');
  await press(bar.getByRole('button', { name: w.discard, exact: true })).catch(() => {});
  await page.waitForTimeout(600);

  // 3b. Two questions that both have one: one request for the two, a card for each (k-0907, 82923680).
  const g3 = relay.generates.length;
  await box.fill(zh ? '為第 1 題和第 6 題寫新的解釋' : 'write new explanations for Q1 and Q6');
  await page.waitForTimeout(500);
  await press(composer.locator('[data-chat-send]'));
  await bar.getByText(w.explainHead).first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(700);
  const both = relay.generates.length - g3;
  check(`${L} 16.3 New explanations for two questions: one request, both questions in it`, both === 1 && relay.raws.at(-1).includes('HKDSE Economics model answers') && /Street lighting|街燈/.test(relay.raws.at(-1)) && /Air on a mountain|山上的空氣/.test(relay.raws.at(-1)), `${both} request(s)`);
  check(`${L} 16.3 one Accept all for the two, nothing written before it`, (await bar.getByRole('button', { name: zh ? /^全部接受/ : /^Accept all/ }).count()) === 1 && JSON.stringify((await docOf(page, 'one-chat-new')).questions) === doc0, await bar.innerText());
  await shot('16-3b-explanations-q1-q6');
  await press(bar.getByRole('button', { name: w.discard, exact: true })).catch(() => {});
  await page.waitForTimeout(600);

  // 4. Improve wording on two questions from words.
  const g4 = relay.generates.length;
  await box.fill(zh ? '改善第 2 題和第 3 題的英文' : 'polish the English in Q2 and Q3');
  await page.waitForTimeout(700);
  const wLine = await line.innerText().catch(() => '');
  check(`${L} 16.4 the plan line: Improve the wording of Q2 and Q3`, (await line.getAttribute('data-plan-line')) === 'sure' && (zh ? /→ 改善第 2 題.*第 3 題的字眼/ : /→ Improve the wording of Q2 and Q3/).test(wLine), wLine);
  await press(composer.locator('[data-chat-send]'));
  await bar.getByText(w.wordHead).first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(700);
  check(`${L} 16.4 Improve wording ran, nothing written before Accept`, relay.generates.length > g4 && JSON.stringify((await docOf(page, 'one-chat-new')).questions) === doc0, `${relay.generates.length - g4}`);
  await shot('16-4-wording-q2-q3');
  await press(bar.getByRole('button', { name: w.discard, exact: true })).catch(() => {});
  await page.waitForTimeout(600);

  // 5. ⚙ New questions: Auto · MC · LQ, Auto by default.
  await press(composer.locator('[data-chat-settings]'));
  const pop = page.locator('[data-chat-settings-pop]');
  await pop.waitFor();
  await page.waitForTimeout(300);
  const kindRow = pop.locator('[data-chat-kind]');
  check(`${L} 16.5 ⚙ New questions is Auto by default`, (await kindRow.getAttribute('data-chat-kind')) === 'auto', String(await kindRow.getAttribute('data-chat-kind')));
  check(`${L} 16.5 three choices: Auto, MC, LQ`, (await pop.locator('[data-chat-kind-option]').evaluateAll((els) => els.map((e) => e.getAttribute('data-chat-kind-option')).join())) === 'auto,mc,lq');
  const popBox = await pop.boundingBox();
  check(`${L} 16.5 ⚙ fits the window`, Boolean(popBox) && popBox.x >= 0 && popBox.x + popBox.width <= device.viewport.width + 1 && popBox.y >= 0, JSON.stringify(popBox));
  await shot('16-5-settings-auto');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  if (await pop.count()) await press(composer.locator('[data-chat-settings]'));
  await page.waitForTimeout(300);

  // 6. An unsure request: the card's MC | LQ switch flips the plan before Go; the read's cost is on the card.
  const g6 = relay.generates.length;
  await box.fill(zh ? '整一個圓形圖版本' : 'a pie chart version');
  await press(composer.locator('[data-chat-send]'));
  const card6 = panel.locator('[data-plan-card][data-plan-state="waiting"]').last();
  await card6.waitFor({ timeout: 20_000 });
  await page.waitForTimeout(500);
  const sw = card6.locator('[data-plan-kind-switch]');
  check(`${L} 16.6 the card has the MC | LQ switch, MC pressed`, (await sw.count()) === 1 && (await sw.locator('[data-plan-kind-option="mc"]').getAttribute('aria-pressed')) === 'true');
  const readCost = await card6.locator('[data-plan-read-cost]').innerText().catch(() => '');
  check(`${L} 16.6 the card says what reading it cost`, /12/.test(readCost), readCost);
  const goMc = (await card6.locator('[data-plan-go]').innerText()).trim();
  await shot('16-6-card-mc');
  await press(sw.locator('[data-plan-kind-option="lq"]'));
  await page.waitForTimeout(500);
  const sentence = (await card6.locator('[data-plan-sentence]').innerText()).trim();
  const goLq = (await card6.locator('[data-plan-go]').innerText()).trim();
  check(`${L} 16.6 LQ: the sentence says an LQ`, zh ? /LQ/.test(sentence) && !/MC/.test(sentence) : /LQ/.test(sentence) && !/MC/.test(sentence), sentence);
  check(`${L} 16.6 Go's cost follows the kind`, goLq !== goMc, `${goMc} → ${goLq}`);
  check(`${L} 16.6 nothing written before Go`, relay.generates.length === g6);
  await shot('16-6-card-lq');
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
    if (STEPS.includes('13')) await ownStep(name, '13', QC, step13);
    if (STEPS.includes('14')) await ownStep(name, '14', RW, step14);
    if (STEPS.includes('15')) await ownStep(name, '15', NEW, step15);
    if (STEPS.includes('16')) await ownStep(name, '16', NEW16, step16);
    if (STEPS.includes('17')) await ownStep(name, '17', NEW17, step17);
  }
} finally {
  await browser.close();
  bank.close();
  stopServers();
}
console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
