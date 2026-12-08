import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

/**
 * The made-up Past paper bank and the teacher's papers behind the reference-picker browser
 * runs (`ref-scope-verify.mjs`, k-0768; `ref-picker-phone-verify.mjs`, k-0771): every MCQ
 * topic of `src/model/mcqTopics.ts` with three questions each, and three saved papers, one
 * scoped to elasticity, government intervention and fiscal policy.
 */

const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

// ---- the bank: every MCQ topic, three questions each ----

const source = readFileSync(new URL('../src/model/mcqTopics.ts', import.meta.url), 'utf8');
export const TOPICS = [...source.matchAll(/\{ key: '([^']+)', en: '([^']*)', zh: '([^']*)', edb: \[([^\]]*)\] \}/g)].map(([, id, en, zh, edb], i) => ({
  id,
  title: { en, zh },
  file: `topics/${id}.json`,
  questions: 3,
  order: i,
  syllabus: [...edb.matchAll(/'([^']+)'/g)].map((m) => m[1]),
}));
const runs = (text) => (text ? [{ text }] : []);
const bi = (en, zh) => ({ en: runs(en), zh: runs(zh) });
const question = (topic, n, tag) => ({
  id: `pp-${topic.id}-${n}`,
  type: 'mcq',
  blocks: [{ kind: 'paragraph', id: `pp-${topic.id}-${n}-b`, text: bi(`${topic.title.en}: which of the following is correct? (${n})`, `${topic.title.zh}：以下哪項正確？（${n}）`) }],
  marks: 1,
  options: ['A', 'B', 'C', 'D'].map((l, i) => ({ id: `pp-${topic.id}-${n}-o${i}`, text: bi(`Statement ${l}`, `陳述 ${l}`) })),
  answerIndex: 0,
  tags: [...topic.syllabus.filter((c) => c.includes('.')), tag],
  lineage: { rootId: `pp:${tag}` },
});
const topicDoc = (topic, i) => {
  const questions = [1, 2, 3].map((n) => question(topic, n, `DSE${2012 + ((i + n) % 13)}/P1/Q${(i % 40) + n}`));
  return { v: 3, id: `pp-bank-${topic.id}`, kind: 'bank', name: topic.title.en, title: bi(topic.title.en, topic.title.zh), questions, layout: [], flow: questions.map((q) => ({ type: 'question', id: q.id })), createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
};
const DOCS = new Map(TOPICS.map((t, i) => [t.id, topicDoc(t, i)]));
const plain = (q, side) => [q.blocks[0].text[side], ...q.options.map((o) => o.text[side])].map((r) => r.map((x) => x.text).join('')).join(' ');
const MANIFEST = {
  version: 1,
  enabled: true,
  questions: TOPICS.length * 3,
  topics: TOPICS,
  search: { version: 1, questions: [...DOCS.entries()].flatMap(([id, d]) => d.questions.map((q) => ({ topic: id, source: q.tags.at(-1), en: plain(q, 'en'), zh: plain(q, 'zh'), pictures: 0 }))) },
};
export function startBank(port, BANK = `http://localhost:${port}/`) {
  const server = createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const path = new URL(req.url, BANK).pathname;
    if (path === '/manifest.json') return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(MANIFEST));
    const topic = path.match(/^\/topics\/(.+)\.json$/);
    if (topic && DOCS.has(topic[1])) return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(DOCS.get(topic[1])));
    res.writeHead(404).end('not found');
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

// ---- the teacher's papers: one scoped to elasticity, government intervention and fiscal policy ----

let seq = 0;
const nid = (p = 'rs') => `${p}-${(seq += 1)}`;
const mcq = (tags, en, zh) => ({
  id: nid('q'),
  type: 'mcq',
  blocks: [{ kind: 'paragraph', id: nid(), text: bi(en, zh) }],
  marks: 1,
  options: ['A', 'B', 'C', 'D'].map((l) => ({ id: nid(), text: bi(`Option ${l}`, `選項 ${l}`) })),
  answerIndex: 0,
  tags,
});
const NOW = '2026-12-07T00:00:00.000Z';
const paperDoc = (id, name, zh, questions, extra = {}) => ({
  schemaVersion: 1,
  id,
  name,
  title: bi(name, zh),
  instructions: bi('Answer ALL questions.', '回答全部問題。'),
  fonts: { latin: 'Times New Roman', eastAsia: 'PMingLiU' },
  pageSetup: { paper: 'A4', orientation: 'portrait', margins: { top: 1440, right: 1440, bottom: 1440, left: 1440 } },
  header: { enabled: true, rule: false, showOnFirstPage: true, bands: [] },
  footer: { enabled: true, rule: false, showOnFirstPage: true, bands: [] },
  questions,
  layout: [],
  flow: questions.map((q) => ({ type: 'question', id: q.id })),
  createdAt: NOW,
  updatedAt: NOW,
  ...extra,
});
const SCOPE = ['C.ped', 'C.intervention', 'I.fiscal'];
const SCOPED = paperDoc(
  'rs-scoped',
  'Test 3 · Paper 1',
  '測驗三 · 卷一',
  [
    mcq(['C.ped'], 'A 10% rise in price lowers quantity demanded by 5%. Demand is', '價格上升 10%，需求量下跌 5%。需求'),
    mcq(['C.ped'], 'Which makes demand more price elastic?', '以下哪項令需求更富價格彈性？'),
    mcq(['I.fiscal'], 'Which tax is progressive?', '以下哪項稅屬累進稅？'),
  ],
  { topicScope: SCOPE },
);
const ALL = paperDoc('rs-all', 'Mock 2026 · Paper 1', '模擬試 2026 · 卷一', [mcq(['A.scarcity'], 'Which of the following is a free good?', '以下哪項是免費物品？')]);
const QUIZ = paperDoc('rs-quiz', 'Quiz bank', '小測題庫', [
  mcq(['C.intervention', '@mcq:price-ceiling'], 'A price ceiling below equilibrium leads to', '低於均衡價格的價格上限會導致'),
  mcq(['C.intervention', '@mcq:quota'], 'A quota on imports will', '進口配額會'),
  mcq(['J.trade'], 'Hong Kong exports more when', '香港出口增加，當'),
  mcq(['H.money'], 'Which is a function of money?', '以下哪項是貨幣的功能？'),
  mcq(['B.factors'], 'Which is a factor of production?', '以下哪項是生產要素？'),
]);
const DOCS_SEED = [SCOPED, ALL, QUIZ];
export const seed = {
  'econ-worksheet-last-seen-version': VERSION,
  'econ-worksheet-index': JSON.stringify(DOCS_SEED.map((d) => ({ id: d.id, title: d.name, updatedAt: d.updatedAt }))),
  ...Object.fromEntries(DOCS_SEED.map((d) => [`econ-worksheet:${d.id}`, JSON.stringify(d)])),
};

