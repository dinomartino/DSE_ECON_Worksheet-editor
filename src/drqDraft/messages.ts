import { defineMessages } from '@/i18n/catalogue';

/**
 * What the DRQ writer's checks say (k-1037), in both interface languages. `w` is the place, as the
 * paper prints it ("(c)(ii)", "Source B" / 「資料B」, "F3"). EDB terms: 評卷參考, 社會成本,
 * 私人成本, 論述題. A note keeps both wordings (`types.ts:DrqNote`), so a saved card follows the
 * interface language too.
 */
export const DRQ_NOTE_MESSAGES = defineMessages({
  // Letters, key points, totals: a plan and a draft alike.
  lettersTwice: { en: (l: string) => `Two sources are lettered ${l}`, zh: (l: string) => `有兩項資料都編為 ${l}` },
  lettersOrder: { en: (l: string, n: number) => `Source ${l} is source ${n}: the papers letter them A, B, C… in order`, zh: (l: string, n: number) => `資料${l}是第 ${n} 項資料：試卷按 A、B、C… 順序編號` },
  referNone: { en: (w: string) => `${w} refers to no source`, zh: (w: string) => `${w}沒有參閱任何資料` },
  referGone: { en: (w: string, l: string) => `${w} refers to Source ${l}, which is not there`, zh: (w: string, l: string) => `${w}參閱資料${l}，但沒有這項資料` },
  referNamed: { en: (w: string, l: string) => `${w} names Source ${l}, which is not there`, zh: (w: string, l: string) => `${w}提及資料${l}，但沒有這項資料` },
  keyPoint: { en: (w: string, code: string) => `${w}: "${code}" is not an EDB key point`, zh: (w: string, code: string) => `${w}：「${code}」不是 EDB 學習要點` },
  unused: { en: (l: string) => `No part refers to Source ${l}`, zh: (l: string) => `沒有分題參閱資料${l}` },
  totalAsked: { en: (n: number, asked: number) => `Totals ${n} marks (asked for ${asked})`, zh: (n: number, asked: number) => `合計 ${n} 分（要求 ${asked} 分）` },
  total: { en: (n: number, min: number, max: number) => `Totals ${n} marks; HKDSE DRQs carry ${min}–${max}`, zh: (n: number, min: number, max: number) => `合計 ${n} 分；HKDSE 資料回應題佔 ${min}–${max} 分` },
  essayMarks: { en: (n: number, min: number, max: number) => `The essay carries ${n} marks; HKDSE essays carry ${min}–${max}`, zh: (n: number, min: number, max: number) => `論述題佔 ${n} 分；HKDSE 論述題佔 ${min}–${max} 分` },
  essayRows: { en: (n: number) => `The essay's table has ${n} rows; the papers set two strategies`, zh: (n: number) => `論述題的表格有 ${n} 行；試卷設兩項策略` },

  // The essay's choice.
  noAim: { en: (w: string) => `${w} states no aim for the two strategies`, zh: (w: string) => `${w}沒有說明兩項策略的目的` },
  criteriaCount: {
    en: (w: string, n: number, min: number, max: number) => `${w} compares the strategies by ${n} ${n === 1 ? 'criterion' : 'criteria'}; it needs ${min}–${max}`,
    zh: (w: string, n: number, min: number, max: number) => `${w}以 ${n} 項準則比較策略；應有 ${min}–${max} 項`,
  },
  aimNotPrinted: { en: (w: string, aim: string) => `${w} does not print its aim: "${aim}"`, zh: (w: string, aim: string) => `${w}沒有印出其目的：「${aim}」` },
  criterionNotPrinted: { en: (w: string, name: string) => `${w} does not print the criterion "${name}"`, zh: (w: string, name: string) => `${w}沒有印出準則「${name}」` },
  strategySilent: { en: (w: string, s: string, name: string) => `${w} says nothing of ${s} under "${name}"`, zh: (w: string, s: string, name: string) => `${w}在「${name}」一項沒有談及${s}` },
  noBetter: { en: (w: string, name: string) => `${w} does not say which strategy does better under "${name}"`, zh: (w: string, name: string) => `${w}沒有說明哪項策略在「${name}」方面較佳` },
  gridSource: { en: (w: string, l: string, name: string) => `${w} uses Source ${l} under "${name}", which is not there`, zh: (w: string, l: string, name: string) => `${w}在「${name}」一項運用資料${l}，但沒有這項資料` },
  noSupport: { en: (w: string, s: string) => `${w} gives ${s} no support from any source`, zh: (w: string, s: string) => `${w}沒有以任何資料支持${s}` },
  noCase: { en: (w: string, s: string) => `${w} has no case for ${s}: the key should accept either, well argued`, zh: (w: string, s: string) => `${w}沒有支持${s}的論點：只要論據充分，評卷參考應接受任何一項策略` },
  oneSided: { en: (w: string, s: string) => `${w} is not much of a choice: ${s} does better under every criterion`, zh: (w: string, s: string) => `${w}算不上真正的選擇：${s}在每項準則都較佳` },
  strategy: { en: (n: number) => `Strategy ${n}`, zh: (n: number) => `策略${['一', '二'][n - 1] ?? n}` },
  criterion: { en: (n: number) => `criterion ${n}`, zh: (n: number) => `準則 ${n}` },

  // What a part needs from its sources.
  noNeeds: { en: (w: string) => `${w} does not say which figure or sentence of its sources it needs`, zh: (w: string) => `${w}沒有說明需要資料中的哪個數字或句子` },
  needsUnreferred: { en: (w: string, l: string) => `${w} needs something from Source ${l}, which it does not refer to`, zh: (w: string, l: string) => `${w}需要資料${l}的內容，但沒有參閱該資料` },
  needsFigures: {
    en: (w: string, figures: string, l: string, n: number) => `${w} needs ${figures} from Source ${l}, which does not print ${n === 1 ? 'it' : 'them'}`,
    zh: (w: string, figures: string, l: string, n: number) => `${w}需要資料${l}的 ${figures}，但該資料沒有印出${n === 1 ? '這個數字' : '這些數字'}`,
  },
  needsWords: { en: (w: string, l: string, words: string) => `${w} needs words Source ${l} does not print: "${words}"`, zh: (w: string, l: string, words: string) => `${w}需要的字句沒有在資料${l}印出：「${words}」` },
  keyIgnores: { en: (w: string, l: string, words: string) => `${w}: the key does not seem to use what it needs from Source ${l}: "${words}"`, zh: (w: string, l: string, words: string) => `${w}：評卷參考似乎沒有運用所需的資料${l}內容：「${words}」` },

  // Whether the key answers what is asked.
  answerLongRun: { en: (w: string) => `${w} asks about the long run; the key does not`, zh: (w: string) => `${w}問及長期情況；評卷參考沒有談及長期` },
  answerDiagram: { en: (w: string) => `${w} asks for a diagram; the key has none`, zh: (w: string) => `${w}要求繪圖；評卷參考沒有圖` },
  answerCalculation: { en: (w: string) => `${w} asks for a calculation; the key works out no figure`, zh: (w: string) => `${w}要求計算；評卷參考沒有算出任何數字` },
  answerExternality: {
    en: (w: string) => `${w} is about an externality; the key does not compare social with private cost or benefit`,
    zh: (w: string) => `${w}涉及外部效應；評卷參考沒有比較社會成本（或效益）與私人成本（或效益）`,
  },
  answerCount: {
    en: (w: string, asked: number, points: number) => `${w} asks for ${asked}; the key has ${points} point${points === 1 ? '' : 's'}`,
    zh: (w: string, asked: number, points: number) => `${w}要求 ${asked} 項；評卷參考只有 ${points} 點`,
  },

  namesOnly: { en: (w: string, n: number, words: string) => `${w} gives ${n} marks for only naming "${words}": naming usually earns 1`, zh: (w: string, n: number, words: string) => `${w}只須寫出「${words}」便得 ${n} 分：寫出名稱一般只得 1 分` },

  // Where figures come from.
  briefLacks: { en: (w: string, figures: string) => `${w} says it is from your brief, which does not state ${figures}`, zh: (w: string, figures: string) => `${w}聲稱來自你提供的資料，但當中沒有 ${figures}` },
  articleLacks: { en: (w: string, figures: string) => `${w} says it is from the article, which does not state ${figures}`, zh: (w: string, figures: string) => `${w}聲稱來自文章，但文章沒有 ${figures}` },
  factsLack: { en: (w: string, figures: string) => `${w} says it is from the article, but the facts you confirmed do not state ${figures}`, zh: (w: string, figures: string) => `${w}聲稱來自文章，但你確認的事實沒有 ${figures}` },
  official: { en: (w: string, from: string) => `${w} is from ${from}: check it there`, zh: (w: string, from: string) => `${w}來自${from}：請到該處核實` },
  officialUnnamed: { en: 'official figures (not named)', zh: '官方數據（沒有列明名稱）' },
  factNews: { en: (w: string) => `${w} is made up, but this DRQ is from the news: use real figures`, zh: (w: string) => `${w}屬虛構，但這條題目取材自新聞：請用真實數字` },
  sourceNews: { en: (l: string) => `Source ${l}'s figures are made up, but this DRQ is from the news: use real figures`, zh: (l: string) => `資料${l}的數字屬虛構，但這條題目取材自新聞：請用真實數字` },
  sourceChanged: { en: (l: string) => `Source ${l}'s figures are no longer all the article's: its credit now says they were changed for this exercise`, zh: (l: string) => `資料${l}的數字已不全是文章原有的：其來源已註明數字經改動` },
  sourceMadeUp: { en: (l: string) => `Source ${l}'s figures are made up for teaching`, zh: (l: string) => `資料${l}的數字為教學而虛構` },
  factGone: { en: (w: string, id: string) => `${w} names fact ${id}, which is not there`, zh: (w: string, id: string) => `${w}列明事實 ${id}，但沒有這項事實` },
  figureLoose: {
    en: (w: string, figures: string, n: number) => `${w}: ${figures} ${n === 1 ? 'traces' : 'trace'} to no fact it names, and it is not marked illustrative`,
    zh: (w: string, figures: string, n: number) => `${w}：${figures} ${n === 1 ? '未能' : '均未能'}追溯至所列事實，而該資料亦沒有標明為虛構`,
  },
  noCreditOfficial: { en: (w: string, from: string) => `${w} prints no credit for its official figures${from}`, zh: (w: string, from: string) => `${w}沒有印出官方數據的來源${from}` },
  noCreditArticle: { en: (w: string, from: string) => `${w} prints no credit for its article${from}`, zh: (w: string, from: string) => `${w}沒有印出文章的來源${from}` },
  creditViews: { en: (w: string) => `${w} credits its views to someone: check that they really said this, or say the views were written for this exercise`, zh: (w: string) => `${w}的意見列出了某機構或人士為來源：請核實對方確曾這樣說，或註明意見為本練習而擬寫` },
  creditNotes: { en: (w: string) => `${w} gives teaching notes as where it comes from: notes are never a source, so check its facts and change the credit`, zh: (w: string) => `${w}把教學筆記列為出處：筆記不能作為資料來源，請核實其內容並更改來源` },
  creditMadeUp: { en: (w: string) => `${w}'s figures are made up, but its credit names someone`, zh: (w: string) => `${w}的數字屬虛構，但其來源列出了某機構或人士` },

  // Whether the Sources carry what is said, and each adds something.
  repeats: { en: (l: string, other: string) => `Every figure in Source ${l} is already in Source ${other}: it adds nothing new`, zh: (l: string, other: string) => `資料${l}的所有數字在資料${other}已有：沒有提供新的內容` },
  netExports: { en: (w: string) => `${w} says how net exports or the trade balance changed, but no Source gives a figure for imports`, zh: (w: string) => `${w}談及淨出口或貿易差額的變動，但沒有任何資料提供進口的數字` },

  // Whether the data adds up.
  sum: { en: (w: string, at: string, total: string, added: string) => `${w}: the total ${at} is ${total}, but the figures add up to ${added}`, zh: (w: string, at: string, total: string, added: string) => `${w}：${at}的總數是 ${total}，但各數相加得 ${added}` },
  sumUnder: { en: (label: string) => `under "${label}"`, zh: (label: string) => `「${label}」一欄` },
  sumFor: { en: (label: string) => `for "${label}"`, zh: (label: string) => `「${label}」一行` },
  percentTable: { en: (w: string, at: string, given: string, real: string) => `${w}: ${at} is given as ${given}, but the figures give ${real}`, zh: (w: string, at: string, given: string, real: string) => `${w}：${at}寫作 ${given}，但按數字計算是 ${real}` },
  changeTo: { en: (label: string) => `the change to "${label}"`, zh: (label: string) => `至「${label}」的變化` },
  changeOf: { en: (label: string) => `the change of "${label}"`, zh: (label: string) => `「${label}」的變化` },
  percentWorking: { en: (w: string, real: string, stated: string) => `${w}: the working comes to ${real}, not ${stated}`, zh: (w: string, real: string, stated: string) => `${w}：算式的結果是 ${real}，不是 ${stated}` },
  percentWords: { en: (w: string, stated: string, a: string, b: string, real: string) => `${w}: says ${stated}%, but ${a} to ${b} is ${real}`, zh: (w: string, stated: string, a: string, b: string, real: string) => `${w}：寫作 ${stated}%，但由 ${a} 至 ${b} 是 ${real}` },
  unitsRow: { en: (w: string, label: string, units: string) => `${w}: the row "${label}" mixes units (${units})`, zh: (w: string, label: string, units: string) => `${w}：「${label}」一行混用不同單位（${units}）` },
  unitsPair: { en: (a: string, b: string, label: string, units: string) => `Sources ${a} and ${b} give "${label}" in different units (${units})`, zh: (a: string, b: string, label: string, units: string) => `資料${a}及${b}的「${label}」單位不同（${units}）` },
  clash: {
    en: (a: string, b: string, label: string, at: string, one: string, two: string) => `Sources ${a} and ${b} disagree on "${label}" for ${at}: ${one} and ${two}`,
    zh: (a: string, b: string, label: string, at: string, one: string, two: string) => `資料${a}及${b}的「${label}」（${at}）互相矛盾：${one} 與 ${two}`,
  },
  sidesDiffer: { en: (w: string, parts: string) => `${w}: ${parts}, not the other side`, zh: (w: string, parts: string) => `${w}：${parts}，另一語言則沒有` },
  englishHas: { en: (figures: string) => `English has ${figures}`, zh: (figures: string) => `英文有 ${figures}` },
  chineseHas: { en: (figures: string) => `中文 has ${figures}`, zh: (figures: string) => `中文有 ${figures}` },

  // Copied words, EDB terms, pictures, charts, schemes.
  copied: { en: (w: string, from: string, words: string) => `${w} copies words from ${from}: "${words}"`, zh: (w: string, from: string, words: string) => `${w}抄錄了${from}的字句：「${words}」` },
  notCompared: { en: 'the article is not open any more, so nobody checked whether this DRQ copies its sentences', zh: '新聞文章已不再開啟，因此未有檢查這條題目有否抄錄其句子' },
  fromArticle: { en: (label: string) => `the article (${label})`, zh: (label: string) => `文章（${label}）` },
  fromExample: { en: (id: string) => `the example ${id}`, zh: (id: string) => `參考題 ${id}` },
  nearCopy: { en: (percent: number, id: string) => `${percent}% the same words as ${id}`, zh: (percent: number, id: string) => `與${id}有 ${percent}% 的字句相同` },
  realQuestion: { en: 'a real question', zh: '一條真實題目' },
  picture: { en: (l: string, what: string) => `Source ${l} is a picture you add: ${what}`, zh: (l: string, what: string) => `資料${l}是由你加入的圖片：${what}` },
  notDescribed: { en: 'not described', zh: '沒有描述' },
  chartSeries: { en: (w: string, n: number, max: number) => `${w} has ${n} series; a chart draws ${max}`, zh: (w: string, n: number, max: number) => `${w}有 ${n} 組數列；圖表最多顯示 ${max} 組` },
  chartCategories: { en: (w: string, n: number, max: number) => `${w} has ${n} categories; a chart draws ${max}`, zh: (w: string, n: number, max: number) => `${w}有 ${n} 個類別；圖表最多顯示 ${max} 個` },
  chartValues: { en: (w: string) => `${w}: a series has missing or extra values (one per category)`, zh: (w: string) => `${w}：有數列的數值過少或過多（每個類別一個）` },
  forum: { en: (w: string, n: number) => `${w} has ${n} speakers; a forum draws 4`, zh: (w: string, n: number) => `${w}有 ${n} 名發言者；討論區最多顯示 4 名` },
  stakeholders: { en: (w: string, n: number, max: number) => `${w} has ${n} stakeholders; the diagram draws ${max}`, zh: (w: string, n: number, max: number) => `${w}有 ${n} 名持份者；圖表最多顯示 ${max} 名` },
  noScheme: { en: (w: string) => `${w} has no marking scheme`, zh: (w: string) => `${w}沒有評卷參考` },
  noPoints: { en: (w: string) => `${w} has no indicative points`, zh: (w: string) => `${w}沒有參考要點` },
  scheme: { en: (w: string, total: number, marks: number) => `${w}: the scheme awards ${total}, the part carries ${marks}`, zh: (w: string, total: number, marks: number) => `${w}：評卷參考合共 ${total} 分，分題佔 ${marks} 分` },
  noLeadIn: { en: (w: string) => `${w} has no lead-in`, zh: (w: string) => `${w}沒有引入句` },
  term: { en: (whose: string, right: string, wrong: string) => `${whose}: ${right}${wrong}`, zh: (whose: string, right: string, wrong: string) => `${whose}：${right}${wrong}` },
  termYours: { en: 'Yours', zh: '你的用詞' },
  termNot: { en: (wrong: string) => ` (not ${wrong})`, zh: (wrong: string) => `（而非${wrong}）` },

  // Why it can't be built at all.
  failNoSources: { en: 'It has no sources', zh: '沒有任何資料' },
  failNoParts: { en: 'It has no parts before the essay', zh: '論述題之前沒有分題' },
  failSourceNumber: { en: (n: number) => `Source ${n} has no letter`, zh: (n: number) => `第 ${n} 項資料沒有編號` },
  failLetter: { en: 'A source has no letter', zh: '有資料沒有編號' },
  failKind: { en: (name: string) => `Source ${name} is of an unknown kind`, zh: (name: string) => `資料${name}的種類不明` },
  failMarks: { en: (w: string) => `${w} marks are not a whole number above 0`, zh: (w: string) => `${w}的分數不是大於 0 的整數` },
  failTable: { en: (w: string) => `${w} (a table) has no rows of figures`, zh: (w: string) => `${w}（表格）沒有數據` },
  failChart: { en: (w: string) => `${w} (a chart) has no figures`, zh: (w: string) => `${w}（圖表）沒有數字` },
  failText: { en: (w: string) => `${w} (an extract) has no words`, zh: (w: string) => `${w}（節錄）沒有文字` },
  failViews: { en: (w: string) => `${w} has no views`, zh: (w: string) => `${w}沒有任何意見` },
  failEmpty: { en: (w: string) => `Part ${w} is empty`, zh: (w: string) => `分題${w}沒有內容` },
  failEssay: { en: (w: string, side: string) => `The essay ${w} has no question (${side})`, zh: (w: string, side: string) => `論述題${w}沒有題目（${side}）` },
  essayAt: { en: (w: string) => `The essay ${w}`, zh: (w: string) => `論述題${w}` },
  partAt: { en: (w: string) => `Part ${w}`, zh: (w: string) => `分題${w}` },
  english: { en: 'English', zh: '英文' },
  chinese: { en: '中文', zh: '中文' },

  // Places.
  aFact: { en: 'A fact', zh: '一項事實' },
  openingLine: { en: 'Opening line', zh: '引言' },
  sourceAt: { en: (l: string) => `Source ${l}`, zh: (l: string) => `資料${l}` },
});
