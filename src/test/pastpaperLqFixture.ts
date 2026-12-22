import { createHash } from 'node:crypto';
import { searchRows } from '../../scripts/pastpaper-index.mjs';

/**
 * A made-up Past paper bank pack with long questions (k-0738, step 1 of the long-question
 * design; the format is docs/design/pastpaper-bank.md § Long questions). Every question,
 * name and number here is invented, and the sittings (DSE2090, DSE2091, CE2090) do not
 * exist, so nothing in it can be mistaken for a real paper or its official marking scheme.
 *
 * It is what an export writes: `manifest.json` (MC `topics` + `search`, and an `lq` block
 * with `lq.topics` + `lq.search`), two MC topic files and five long-question topic files.
 * The search blocks come from the reference index (`scripts/pastpaper-index.mjs`) and the
 * fingerprints from the files' bytes. The files are committed under
 * `src/test/pastpaper-lq/` (the bank verify scripts serve them); `lqPack.test.ts` fails when
 * they drift from this builder. To write them again after changing it:
 *   EMIT_LQ_FIXTURE=1 npx vitest run src/pastpapers/lqPack.test.ts
 *
 * Shapes it carries, one each at least:
 *  - a whole question: a stem table, two parts (DSE2090/P2/Q1);
 *  - one question in two topics: Q4(a) under Opportunity cost, Q4(b), (c) under Market
 *    structures, with a lead-in before (b) and a scheme of `each` / `max` / `take` /
 *    `firstOnly` / `alternatives` / an unmarked "any other relevant point";
 *  - a sub-part taken alone: DSE2091/P2/Q5(b)(ii), its part's lead line kept;
 *  - no parts, a figure, headed groups, a picture under a point, and HKEAA's own arithmetic
 *    left alone (7 points' worth against 6 marks; nothing added);
 *  - a part with sub-parts, a table in a part, a table under a scheme point;
 *  - a data-response question whole (`lq.whole`, k-0830): three Sources (a table with a footnote,
 *    a picture, two speakers), a part with sub-parts, parts of three topics;
 *  - an elective topic with OR routes; an HKCEE third level folded into its sub-part.
 */

type Bi = { en: { text: string; italic?: boolean }[]; zh: { text: string }[] };
type Json = Record<string, unknown>;

const T = (en: string, zh: string): Bi => ({ en: en ? [{ text: en }] : [], zh: zh ? [{ text: zh }] : [] });
const para = (id: string, en: string, zh: string) => ({ kind: 'paragraph', id, text: T(en, zh) });

/** A table: rows of [en, zh] cells. */
function table(id: string, rows: [string, string][][], extra: Json = {}) {
  return {
    kind: 'table',
    id,
    ...extra,
    rows: rows.map((cells, r) => ({
      id: `${id}-r${r + 1}`,
      cells: cells.map(([en, zh], c) => ({ id: `${id}-r${r + 1}-c${c + 1}`, text: T(en, zh) })),
    })),
  };
}

/** A 1 × 1 PNG: the fixture needs a picture's shape, not its pixels. */
const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

function image(id: string, en: string, zh: string) {
  return { kind: 'image', id, src: PIXEL, srcZh: PIXEL, widthPx: 320, heightPx: 220, caption: T(en, zh), altText: T(en, zh) };
}

interface PointSpec {
  marks?: number;
  en: string;
  zh: string;
  alternatives?: [string, string][];
  blocks?: Json[];
}
interface GroupSpec {
  heading?: [string, string];
  each?: number;
  max?: number;
  take?: number;
  firstOnly?: boolean;
  points: PointSpec[];
}

/** An HKEAA-style scheme: one route of groups, or several routes (printed with OR between). */
function scheme(base: string, routes: GroupSpec[][]) {
  return {
    routes: routes.map((groups, r) => ({
      id: `${base}-ms-r${r + 1}`,
      groups: groups.map((group, g) => ({
        id: `${base}-ms-r${r + 1}-g${g + 1}`,
        ...(group.heading ? { heading: T(...group.heading) } : {}),
        ...(group.each !== undefined ? { each: group.each } : {}),
        ...(group.take !== undefined ? { take: group.take } : {}),
        ...(group.firstOnly ? { firstOnly: true } : {}),
        ...(group.max !== undefined ? { max: group.max } : {}),
        points: group.points.map((point, p) => ({
          id: `${base}-ms-r${r + 1}-g${g + 1}-p${p + 1}`,
          text: T(point.en, point.zh),
          ...(point.marks !== undefined ? { marks: point.marks } : {}),
          ...(point.alternatives ? { alternatives: point.alternatives.map(([en, zh]) => T(en, zh)) } : {}),
          ...(point.blocks ? { blocks: point.blocks } : {}),
        })),
      })),
    })),
  };
}

const ZH_DIGIT = ['', '一', '二', '三'];

/** The source line an export writes: "HKDSE 2090 Paper 2 Q4(b), (c)" / "香港中學文憑考試 2090 卷二 第 4(b)、(c) 題". */
function provenance(exam: 'DSE' | 'CE', year: number, paper: number, number: number, parts: string[] = []) {
  const suffix = (sep: string) => parts.map((part) => part.split('/').map((p) => `(${p})`).join('')).join(sep);
  const en = `${exam === 'DSE' ? 'HKDSE' : 'HKCEE'} ${year} Paper ${paper} Q${number}${suffix(', ')}`;
  const zh = `${exam === 'DSE' ? '香港中學文憑考試' : '香港中學會考'} ${year} 卷${ZH_DIGIT[paper]} 第 ${number}${suffix('、')} 題`;
  return T(en, zh);
}

/** The ids and identity of one excerpt (design § 1.4, § 1.8). */
function excerpt(exam: 'DSE' | 'CE', year: number, paper: number, number: number, parts: string[] = []) {
  const tag = `${exam}${year}/P${paper}/Q${number}`;
  const suffix = parts.length ? `_${parts.map((p) => p.replace('/', '')).join('_')}` : '';
  return {
    id: `pp-${exam}${year}_P${paper}_Q${number}${suffix}`,
    tag,
    root: `pp:${tag}`,
    provenance: provenance(exam, year, paper, number, parts),
  };
}

function longQuestion(
  who: ReturnType<typeof excerpt>,
  body: { blocks: Json[]; parts?: Json[]; marks?: number; scheme?: Json; tags?: string[] },
) {
  return {
    id: who.id,
    type: 'structured',
    blocks: body.blocks,
    parts: body.parts ?? [],
    ...(body.marks !== undefined ? { marks: body.marks } : {}),
    ...(body.scheme ? { scheme: body.scheme } : {}),
    tags: [who.tag, ...(body.tags ?? [])],
    provenance: who.provenance,
    lineage: { rootId: who.root },
  };
}

/** A part (or sub-part) of an excerpt: ids `<question>-<letter>`, root `pp:<tag>/<letter>`. */
function part(who: ReturnType<typeof excerpt>, letter: string, body: Json) {
  const local = letter.replace('/', '-');
  return { id: `${who.id}-${local}`, rootId: `${who.root}/${letter}`, ...body };
}

// ── MC topics (as today: unchanged by long questions) ──────────────────────────────────

function mcQuestion(year: number, number: number, code: string, en: string, zh: string, options: [string, string][], answerIndex: number) {
  const who = excerpt('DSE', year, 1, number);
  return {
    id: who.id,
    type: 'mcq',
    blocks: [para(`${who.id}-s-1`, en, zh)],
    marks: 1,
    options: options.map(([oen, ozh], i) => ({ id: `${who.id}-o${i + 1}`, text: T(oen, ozh) })),
    answerIndex,
    tags: [who.tag, code],
    provenance: who.provenance,
    lineage: { rootId: who.root },
  };
}

const MC_TOPICS = [
  {
    id: 'opportunity-cost',
    syllabus: ['A.scarcity'],
    questions: [
      mcQuestion(2090, 1, 'A.scarcity', 'Mei has one free evening. Which of the following is the cost of her going to the cinema?', '阿美有一個空閒的晚上。下列哪項是她去看電影的成本？', [
        ['The ticket price only', '只有戲票價錢'],
        ['The most valued other use of that evening', '那個晚上價值最高的其他用途'],
        ['Every other use of that evening', '那個晚上所有其他用途'],
        ['Nothing, as the evening is free', '沒有，因為那個晚上是空閒的'],
      ], 1),
      mcQuestion(2090, 2, 'A.scarcity', 'A good is scarce when', '當以下情況出現時，物品是稀少的：', [
        ['its price is high.', '它的價格高昂。'],
        ['people want more of it than is available at zero price.', '在零價格時，人們想要的數量多於可得到的數量。'],
        ['the government rations it.', '政府對它實行配給。'],
        ['few people buy it.', '很少人購買它。'],
      ], 1),
    ],
  },
  {
    id: 'efficiency',
    syllabus: ['E.efficiency'],
    questions: [
      mcQuestion(2091, 5, 'E.efficiency', 'Output is efficient when, at the last unit produced,', '當生產最後一個單位時，若以下情況出現，產量便有效率：', [
        ['marginal benefit equals marginal cost.', '邊際利益等於邊際成本。'],
        ['total benefit equals total cost.', '總利益等於總成本。'],
        ['price equals average cost.', '價格等於平均成本。'],
        ['marginal cost is lowest.', '邊際成本最低。'],
      ], 0),
    ],
  },
];

// ── Long-question topics ───────────────────────────────────────────────────────────────

const q1 = excerpt('DSE', 2090, 2, 1);
const q4a = excerpt('DSE', 2090, 2, 4, ['a']);
const q4bc = excerpt('DSE', 2090, 2, 4, ['b', 'c']);
const q5bii = excerpt('DSE', 2091, 2, 5, ['b/ii']);
const q3 = excerpt('DSE', 2091, 2, 3);
const q7 = excerpt('DSE', 2091, 2, 7);
const ce9 = excerpt('CE', 2090, 1, 9);
const q12c = excerpt('DSE', 2090, 2, 12, ['c']);

const Q4_STEM = [para(`pp-DSE2090_P2_Q4-s-1`, 'Kwan runs a small bakery in a housing estate.', '阿君在一個屋邨經營一間小麵包店。')];

const LQ_TOPICS = [
  {
    id: 'opportunity-cost',
    syllabus: ['A.scarcity'],
    questions: [
      longQuestion(q1, {
        blocks: [
          para(`${q1.id}-s-1`, 'Wing has finished school and is choosing what to do next year. Her order of preference is:', '阿穎剛畢業，正在選擇明年做甚麼。她的優先次序如下：'),
          table(`${q1.id}-s-2`, [
            [['First preference:', '第一選擇：'], ['to work as a trainee chef', '當見習廚師']],
            [['Second preference:', '第二選擇：'], ['to study design', '修讀設計']],
            [['Third preference:', '第三選擇：'], ['to travel for a year', '旅遊一年']],
          ], { borders: 'none' }),
          para(`${q1.id}-s-3`, 'Explain whether the cost to Wing of working as a trainee chef changes if', '在以下情況中，解釋阿穎當見習廚師的成本會否改變：'),
        ],
        parts: [
          part(q1, 'a', {
            tags: ['A.scarcity'],
            marks: 2,
            blocks: [para(`${q1.id}-a-1`, 'the restaurant raises the trainee wage.', '餐廳提高見習廚師的工資。')],
            scheme: scheme(`${q1.id}-a`, [[{ points: [
              { marks: 1, en: 'No.', zh: '不會。' },
              { marks: 1, en: 'A higher wage changes the value of the option chosen, not of the best option given up.', zh: '較高工資改變的是已選選項的價值，而非放棄了的最佳選項的價值。' },
            ] }]]),
          }),
          part(q1, 'b', {
            tags: ['A.scarcity'],
            marks: 3,
            blocks: [para(`${q1.id}-b-1`, 'the design school offers her a full scholarship.', '設計學校向她提供全額獎學金。')],
            scheme: scheme(`${q1.id}-b`, [[{ points: [
              { marks: 1, en: 'Yes, it may rise.', zh: '會，可能上升。' },
              { marks: 2, en: 'The scholarship raises the value of studying design, her best option given up.', zh: '獎學金提高了修讀設計的價值，而這是她放棄了的最佳選項。' },
            ] }]]),
          }),
        ],
      }),
      longQuestion(q4a, {
        blocks: Q4_STEM.map((block) => ({ ...block, id: `${q4a.id}-s-1` })),
        parts: [
          part(q4a, 'a', {
            tags: ['A.scarcity'],
            marks: 2,
            blocks: [para(`${q4a.id}-a-1`, 'Kwan left an office job to open the bakery. Explain one cost of this choice.', '阿君辭去文職工作開設麵包店。解釋這個選擇的一項成本。')],
            scheme: scheme(`${q4a.id}-a`, [[{ points: [
              { marks: 1, en: 'The office salary she gave up', zh: '她放棄了的文職薪金' },
              { marks: 1, en: 'is the highest-valued option forgone.', zh: '是被放棄選項中價值最高者。' },
            ] }]]),
          }),
        ],
      }),
    ],
  },
  {
    id: 'types-of-market-structures',
    syllabus: ['D.structure'],
    questions: [
      longQuestion(q4bc, {
        blocks: Q4_STEM.map((block) => ({ ...block, id: `${q4bc.id}-s-1` })),
        parts: [
          part(q4bc, 'b', {
            tags: ['D.structure'],
            marks: 2,
            blocksBefore: [para(`${q4bc.id}-b-lead`, 'Suppose three new bakeries open in the estate.', '假設屋邨內新開了三間麵包店。')],
            blocks: [para(`${q4bc.id}-b-1`, 'State one change Kwan may see in her daily sales.', '指出阿君的每日銷售量可能出現的一項變化。')],
            scheme: scheme(`${q4bc.id}-b`, [[{ points: [{ marks: 2, en: 'Her daily sales may fall as buyers have more choices.', zh: '由於買家有更多選擇，她的每日銷售量可能下跌。' }] }]]),
          }),
          part(q4bc, 'c', {
            tags: ['D.structure'],
            marks: 3,
            blocks: [para(`${q4bc.id}-c-1`, 'Identify the market structure of bakeries in the estate. Give TWO reasons.', '指出屋邨內麵包店的市場結構。舉出兩個理由。')],
            scheme: scheme(`${q4bc.id}-c`, [[
              { points: [{ marks: 1, en: 'Monopolistic competition', zh: '壟斷性競爭' }] },
              { heading: ['Reasons:', '理由：'], each: 1, take: 2, firstOnly: true, max: 2, points: [
                { en: 'many sellers', zh: '有很多賣家', alternatives: [['no dominant seller', '沒有具支配力的賣家']] },
                { en: 'each sells a slightly different product', zh: '各自售賣略有不同的產品' },
                { en: 'free entry into the market', zh: '自由進入市場' },
                { en: 'any other relevant point', zh: '任何其他相關論點' },
              ] },
            ]]),
          }),
        ],
      }),
      longQuestion(q5bii, {
        blocks: [para(`${q5bii.id}-s-1`, 'A ferry company is the only one serving an outlying island.', '一間渡輪公司是唯一服務某離島的公司。')],
        parts: [
          part(q5bii, 'b', {
            blocks: [para(`${q5bii.id}-b-1`, 'Explain whether the company', '解釋該公司是否')],
            subParts: [
              part(q5bii, 'b/ii', {
                tags: ['D.structure'],
                marks: 3,
                blocks: [para(`${q5bii.id}-b-ii-1`, 'can set its fare without losing all of its passengers.', '能夠自行定價而不會失去所有乘客。')],
                scheme: scheme(`${q5bii.id}-b-ii`, [[{ points: [
                  { marks: 1, en: 'Yes.', zh: '能夠。' },
                  { marks: 2, en: 'It faces a downward-sloping demand curve, so a higher fare loses only some passengers.', zh: '它面對向下傾斜的需求曲線，所以較高票價只會失去部分乘客。' },
                ] }]]),
              }),
            ],
          }),
        ],
      }),
    ],
  },
  {
    id: 'efficiency',
    syllabus: ['E.efficiency'],
    questions: [
      longQuestion(q3, {
        blocks: [
          para(`${q3.id}-s-1`, 'Figure 1 shows the market for Good Y. Suppose the government sets a quota below the free-market quantity.', '圖一顯示物品 Y 的市場。假設政府設定的配額低於自由市場數量。'),
          image(`${q3.id}-s-2`, 'Figure 1', '圖一'),
          para(`${q3.id}-s-3`, 'With the aid of Figure 1, explain whether the quota is efficient.', '以圖一輔助，解釋該配額是否有效率。'),
        ],
        marks: 6,
        tags: ['E.efficiency'],
        scheme: scheme(q3.id, [[
          { points: [{ marks: 1, en: 'No.', zh: '否。' }] },
          { heading: ['Verbal elaboration:', '文字解說：'], points: [
            { marks: 1, en: 'At the quota quantity, marginal benefit is higher than marginal cost', zh: '在配額數量下，邊際利益高於邊際成本' },
            { marks: 1, en: 'so there is a deadweight loss.', zh: '所以出現效率損失。' },
          ] },
          { heading: ['Indicate on the diagram:', '在圖中顯示：'], points: [
            { marks: 1, en: 'Correct quota line', zh: '正確的配額線', blocks: [image(`${q3.id}-ms-fig`, 'Marking scheme diagram', '評卷參考圖')] },
            { marks: 1, en: 'Correct new price', zh: '正確的新價格' },
            { marks: 1, en: 'Correct deadweight loss', zh: '正確的效率損失' },
            { marks: 1, en: 'Correct labels', zh: '正確的標示' },
          ] },
        ]]),
      }),
    ],
  },
  {
    id: 'in-trade-calculation',
    syllabus: ['J.trade'],
    questions: [
      longQuestion(q7, {
        blocks: [
          para(`${q7.id}-s-1`, 'Country P and Country Q each use half of their resources for rice and half for cloth. Their output is shown below.', '甲國和乙國各用一半資源生產米，一半生產布。它們的產量如下：'),
          table(`${q7.id}-s-2`, [
            [['', ''], ['Rice (units)', '米（單位）'], ['Cloth (units)', '布（單位）']],
            [['Country P', '甲國'], ['60', '60'], ['30', '30']],
            [['Country Q', '乙國'], ['40', '40'], ['40', '40']],
          ]),
        ],
        parts: [
          part(q7, 'a', {
            blocks: [para(`${q7.id}-a-1`, 'Explain whether Country Q', '解釋乙國是否')],
            subParts: [
              part(q7, 'a/i', {
                tags: ['J.trade'],
                marks: 2,
                blocks: [para(`${q7.id}-a-i-1`, 'has an absolute advantage in producing cloth.', '在生產布方面享有絕對優勢。')],
                scheme: scheme(`${q7.id}-a-i`, [[{ points: [{ marks: 2, en: 'Uncertain: the two countries’ total resources are not known.', zh: '不確定：兩國的資源總量未知。' }] }]]),
              }),
              part(q7, 'a/ii', {
                tags: ['J.trade'],
                marks: 3,
                blocks: [para(`${q7.id}-a-ii-1`, 'will export cloth.', '會出口布。')],
                scheme: scheme(`${q7.id}-a-ii`, [[{ points: [
                  { en: 'Output if each country used all its resources for one good:', zh: '若各國把全部資源用於生產一種物品，產量如下：', blocks: [
                    table(`${q7.id}-a-ii-ms-t`, [
                      [['', ''], ['Rice', '米'], ['Cloth', '布']],
                      [['Country P', '甲國'], ['120', '120'], ['60', '60']],
                      [['Country Q', '乙國'], ['80', '80'], ['80', '80']],
                    ]),
                  ] },
                  { marks: 1, en: 'Cost of 1 cloth in P = 2 rice', zh: '甲國每單位布的成本 = 2 單位米' },
                  { marks: 1, en: 'Cost of 1 cloth in Q = 1 rice', zh: '乙國每單位布的成本 = 1 單位米' },
                  { marks: 1, en: 'Q has the lower cost, so it exports cloth.', zh: '乙國成本較低，所以出口布。' },
                ] }]]),
              }),
            ],
          }),
          part(q7, 'b', {
            tags: ['J.trade'],
            marks: 3,
            blocks: [
              para(`${q7.id}-b-1`, 'They trade at the ratio below. Calculate Country Q’s gain per unit of cloth exported.', '它們按下列比率貿易。計算乙國每出口一單位布的貿易得益。'),
              table(`${q7.id}-b-2`, [[['Exchange ratio', '交換比率'], ['2 cloth : 3 rice', '2 布 : 3 米']]]),
            ],
            scheme: scheme(`${q7.id}-b`, [[{ points: [
              { marks: 1, en: 'Terms of trade = 3/2 = 1.5 rice per cloth', zh: '貿易條件 = 3/2 = 每單位布 1.5 單位米' },
              { marks: 1, en: 'Gain = 1.5 − 1', zh: '得益 = 1.5 − 1' },
              { marks: 1, en: '= 0.5 rice per cloth', zh: '= 每單位布 0.5 單位米' },
            ] }]]),
          }),
        ],
      }),
      longQuestion(ce9, {
        blocks: [para(`${ce9.id}-s-1`, 'Island R and Island S produce fish and fruit.', '甲島和乙島生產魚和水果。')],
        parts: [
          part(ce9, 'a', {
            blocks: [para(`${ce9.id}-a-1`, 'Explain whether the islands gain from trade if', '在以下情況中，解釋兩島能否從貿易中獲益：')],
            subParts: [
              part(ce9, 'a/ii', {
                tags: ['J.trade'],
                marks: 6,
                blocks: [
                  para(`${ce9.id}-a-ii-1`, 'they trade one fish for one fruit, and', '它們以一條魚交換一個水果，而且'),
                  para(`${ce9.id}-a-ii-2`, '(I) shipping costs nothing.', '(I) 運輸不需成本。'),
                  para(`${ce9.id}-a-ii-3`, '(II) shipping costs one fruit per fish.', '(II) 每條魚的運輸成本為一個水果。'),
                ],
                scheme: scheme(`${ce9.id}-a-ii`, [[
                  { heading: ['(I)', '(I)'], points: [{ marks: 3, en: 'Yes: each island gets the good at less than its own cost.', zh: '能：每個島都以低於本身成本的代價得到物品。' }] },
                  { heading: ['(II)', '(II)'], points: [{ marks: 3, en: 'No: the shipping cost uses up the gain.', zh: '不能：運輸成本抵銷了得益。' }] },
                ]]),
              }),
            ],
          }),
        ],
      }),
    ],
  },
  {
    id: 'elective-1',
    syllabus: ['EL1'],
    title: { en: 'Elective 1: Monopoly pricing and competition policy', zh: '選修單元一：壟斷定價及競爭政策' },
    questions: [
      longQuestion(q12c, {
        blocks: [para(`${q12c.id}-s-1`, 'A theme park sells a day ticket for $300 and a two-day ticket for $450.', '一間主題公園的一天門票售 $300，兩天門票售 $450。')],
        parts: [
          part(q12c, 'c', {
            tags: ['EL1'],
            marks: 3,
            blocks: [para(`${q12c.id}-c-1`, 'Is this an example of price discrimination? Explain.', '這是價格歧視的例子嗎？試加以解釋。')],
            scheme: scheme(`${q12c.id}-c`, [
              [{ max: 3, points: [{ en: 'No: every visitor faces the same prices for the same number of days.', zh: '不是：每位遊客就相同日數面對相同價格。' }] }],
              [{ max: 3, points: [{ en: 'Yes: the second day is sold at a lower price than the first.', zh: '是：第二天以低於第一天的價格出售。' }] }],
            ]),
          }),
        ],
      }),
    ],
  },
];

// ── A whole data-response question (`lq.whole`, k-0830) ────────────────────────────────

const q12 = excerpt('DSE', 2091, 2, 12);

/** A lettered Source: the export leaves `framed` out, so the editor decides. */
function source(letter: string, label: [string, string], blocks: (id: string) => Json[], footnote?: [string, string]) {
  const id = `${q12.id}-src-${letter.toLowerCase()}`;
  return { kind: 'source', id, label: T(`Source ${letter}: ${label[0]}`, `資料${letter}：${label[1]}`), blocks: blocks(id), ...(footnote ? { footnote: T(...footnote) } : {}) };
}

const WHOLE_DRQ = longQuestion(q12, {
  blocks: [
    para(`${q12.id}-s-1`, 'Pier Town plans to open a night market by the sea.', '碼頭鎮計劃在海邊開設夜市。'),
    source('A', ['Visitors to Pier Town', '碼頭鎮的遊客人數'], (id) => [
      table(`${id}-1`, [
        [['', ''], ['2090', '2090'], ['2091', '2091']],
        [['Visitors* (thousand)', '遊客*（千人）'], ['40', '40'], ['52', '52']],
      ]),
    ], ['* Visitors staying for at least one night.', '* 逗留至少一晚的遊客。']),
    source('B', ['Rent of seaside stalls', '海邊攤位的租金'], (id) => [image(`${id}-1`, 'Rent of seaside stalls', '海邊攤位的租金')]),
    source('C', ['Views of two residents', '兩名居民的意見'], (id) => [
      para(`${id}-1`, 'A stall owner:', '一名攤主：'),
      para(`${id}-2`, 'More visitors means more business for all of us.', '遊客增加，我們所有人的生意也會增加。'),
      para(`${id}-3`, 'A fisherman:', '一名漁民：'),
      para(`${id}-4`, 'I will lose the place where I dry my nets.', '我會失去曬漁網的地方。'),
    ]),
  ],
  parts: [
    part(q12, 'a', {
      blocks: [para(`${q12.id}-a-1`, 'Refer to Source A.', '參考資料 A。')],
      subParts: [
        part(q12, 'a/i', {
          tags: ['C.equilibrium'],
          marks: 2,
          blocks: [para(`${q12.id}-a-i-1`, 'Describe the change in the number of visitors.', '描述遊客人數的變化。')],
          scheme: scheme(`${q12.id}-a-i`, [[{ points: [{ marks: 2, en: 'It rises by 12 thousand.', zh: '增加了 12 千人。' }] }]]),
        }),
        part(q12, 'a/ii', {
          tags: ['C.equilibrium'],
          marks: 4,
          blocks: [para(`${q12.id}-a-ii-1`, 'Explain how the change affects the price of hotel rooms.', '解釋這個變化如何影響酒店房間的價格。')],
          scheme: scheme(`${q12.id}-a-ii`, [[{ points: [
            { marks: 2, en: 'The demand for hotel rooms rises.', zh: '對酒店房間的需求上升。' },
            { marks: 2, en: 'The price of hotel rooms rises.', zh: '酒店房間的價格上升。' },
          ] }]]),
        }),
      ],
    }),
    part(q12, 'b', {
      tags: ['A.scarcity'],
      marks: 3,
      blocks: [para(`${q12.id}-b-1`, 'Refer to Source C. Explain the cost of the night market to the fisherman.', '參考資料 C。解釋夜市對該漁民的成本。')],
      scheme: scheme(`${q12.id}-b`, [[{ points: [{ marks: 3, en: 'The best use of the space he gives up: drying his nets.', zh: '他所放棄的空間的最佳用途：曬漁網。' }] }]]),
    }),
    part(q12, 'c', {
      tags: ['D.structure'],
      marks: 9,
      blocks: [para(`${q12.id}-c-1`, 'With reference to Sources A to C, discuss whether the town should open the night market.', '參考資料 A 至資料 C，討論該鎮應否開設夜市。')],
      scheme: scheme(`${q12.id}-c`, [[{ each: 3, max: 9, points: [
        { en: 'More sellers compete.', zh: '更多賣家競爭。' },
        { en: 'Stall owners earn more.', zh: '攤主收入增加。' },
        { en: 'Fishermen lose space.', zh: '漁民失去空間。' },
        { en: 'any other relevant point', zh: '任何其他相關論點' },
      ] }]]),
    }),
  ],
});

/** Which LQ topic each of its leaves is filed under, as the export's row says. */
const WHOLE_TOPICS = { 'a/i': 'basic-supply-demand', 'a/ii': 'basic-supply-demand', b: 'opportunity-cost', c: 'types-of-market-structures' };

/** A topic file as an export writes it: an editor bank document, one question per flow item. */
function topicDoc(docId: string, name: string, schemaVersion: number, questions: Json[]) {
  return {
    schemaVersion,
    id: docId,
    kind: 'bank',
    name,
    questions,
    layout: [],
    flow: questions.map((q) => ({ type: 'question', id: q.id })),
  };
}

const text = (value: unknown) => `${JSON.stringify(value, null, 1)}\n`;
const sha256 = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');

/** The pack: path inside it → the file's text. */
export function buildLqPack(): Record<string, string> {
  const files: Record<string, string> = {};
  const rows = (kind: 'mc' | 'lq') => (kind === 'mc' ? MC_TOPICS : LQ_TOPICS).map((topic, index) => {
    const file = kind === 'mc' ? `topics/${topic.id}.json` : `lq/${topic.id}.json`;
    const doc = topicDoc(kind === 'mc' ? `pp-bank-${topic.id}` : `pp-lq-${topic.id}`, topic.id, kind === 'mc' ? 1 : 4, topic.questions);
    files[file] = text(doc);
    const title = 'title' in topic ? topic.title : undefined;
    return {
      row: {
        id: topic.id,
        ...(title ? { title } : {}),
        syllabusOrder: index + 1,
        syllabus: topic.syllabus,
        questions: topic.questions.length,
        file,
        bytes: Buffer.byteLength(files[file]),
        sha256: sha256(files[file]),
      },
      search: searchRows(topic.id, doc),
    };
  });
  const mc = rows('mc');
  const lq = rows('lq');
  const wholeFile = `lq/whole/${q12.tag.replaceAll('/', '_')}.json`;
  const wholeDoc = topicDoc(`pp-lq-whole-${q12.tag.replaceAll('/', '_')}`, 'whole', 4, [WHOLE_DRQ]);
  files[wholeFile] = text(wholeDoc);
  const { en, zh, marks, pictures } = searchRows('', wholeDoc)[0] as Json;
  const manifest = {
    version: 1,
    enabled: true,
    order: 'year',
    editorSchemaVersion: 1,
    topics: mc.map((t) => t.row),
    questions: mc.reduce((n, t) => n + t.row.questions, 0),
    search: { version: 1, questions: mc.flatMap((t) => t.search) },
    lq: {
      version: 1,
      editorSchemaVersion: 4,
      questions: lq.reduce((n, t) => n + t.row.questions, 0),
      topics: lq.map((t) => t.row),
      search: { version: 1, questions: lq.flatMap((t) => t.search) },
      whole: {
        version: 1,
        questions: [{
          source: q12.tag, kind: 'drq', marks, sources: ['A', 'B', 'C'], topics: WHOLE_TOPICS, en, zh, pictures,
          file: wholeFile, bytes: Buffer.byteLength(files[wholeFile]), sha256: sha256(files[wholeFile]),
        }],
      },
    },
  };
  files['manifest.json'] = text(manifest);
  return files;
}

/** The same manifest with no `lq` block: what a list without long questions says. */
export function withoutLq(manifestText: string): unknown {
  const rest = JSON.parse(manifestText) as Json;
  delete rest.lq;
  return rest;
}

/** Where the files are committed. */
export const LQ_PACK_DIR = 'src/test/pastpaper-lq';
