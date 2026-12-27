import type { Level } from '@/questionStudio/types';
import type { TurnPart } from '@/questionStudio/understand';
import { readKind, readKindOnly, spellOutCost } from '@/questionStudio/questionKind';
import { asksNewFigures } from '@/questionStudio/sameQuestion';
import { toTraditional } from '@/translate/simplified';
import { ALL, BARE_PLACE, EASIER, EDIT, EN_ORD, HARDER, isQuantity, LAST, LIKE, NEW, num, PARTS, QUESTION, WITH_DIAGRAM, WITH_TABLE } from '../chat/intent';

/**
 * The reader's rules (k-0876 step 3, DESIGN § 3): what a message asks the ✦ chat to do, read on
 * this computer (free, instant, run as the teacher types). There is no default action: with no
 * drafts a message is no longer "new questions, sure".
 *
 * The rules are *sure* only when the words name the action and the target ("make Q3 harder",
 * "write 3 new MC"), or name the action while exactly one thing is attached or in focus. A sure
 * plan shows under the box before Send and runs on Send. Anything else is read by Jev or the main
 * model (`read.ts`) and comes back as a plan card (Go) or a question back.
 *
 * This module works on the page's printed numbers (`Item.no`), which is what the words name;
 * `read.ts` turns its plans into the contract's `Target`s (`plan/types.ts`).
 */

export type ItemKind = 'mc' | 'lq';

/** A question on the page as the rules see it (from the contract's `PaperItem`, `read.ts:itemsOf`). */
export interface Item {
  /** The number it prints as (the number space the teacher types in). */
  no: number;
  kind: ItemKind;
  /** No printed words yet (a blank question to draft into). */
  empty: boolean;
  /** Its first printed words. */
  start: string;
  keyPoint?: string;
  /** A draft on the page, not in the paper yet. */
  draft?: true;
  table?: true;
  figure?: true;
}

export type NumPlanKind = 'new' | 'change' | 'rewrite' | 'explanation' | 'answer' | 'wording';
export type How = 'harder' | 'easier' | 'reword' | 'focus' | 'change';

/** A plan by page numbers (`read.ts:plansOf` makes the contract's `Plan`s of it). */
export interface NumPlan {
  /**
   * - `new`: new questions (MC or LQ, how many; `like` = one more like that question);
   * - `change`: one question, a paper question or a draft (an empty one is drafted into);
   * - `rewrite`: several questions, each its own card;
   * - `explanation`: a new explanation for MC question(s);
   * - `answer`: a short reply about the question(s), nothing changes;
   * - `wording`: Improve wording on the question(s) (the paper-wide Check, u-ilht 2a).
   */
  kind: NumPlanKind;
  /** The page numbers it works on; [] for `new`. */
  targets: number[];
  /** `new`: one more like this page number. */
  like?: number;
  /** `new`: how many the words asked for. */
  count?: number;
  /** `new`: MC or LQ when the words (or Paper 1) say; absent = ⚙ / Auto decides. */
  qkind?: ItemKind;
  /** `new`: a data-response question (k-1029), always with `qkind: 'lq'`. */
  drq?: true;
  /** `new`: the marks the words asked for ("an 8-mark LQ"). */
  marks?: number;
  /** `new`: easier or harder when the words say ("for my weaker students", "淺一點"); absent = ⚙'s level. */
  level?: Exclude<Level, 'same'>;
  /** `change` / `rewrite`: harder, easier, reword, a new focus, else a change in words. */
  how: How;
  /** `change` / `rewrite`: what it touches, [] when unclear. */
  parts: TurnPart[];
  /** `change` / `rewrite`: the options the words name, 0 = A (k-0964). */
  options?: number[];
}

export interface NumContext {
  items: readonly Item[];
  /** The numbers attached as chips. */
  attached?: readonly number[];
  /** The question selected on the page while the chat is open: a hint, not an attachment. */
  hint?: number;
  /** What the chat is on now: the numbers the last plan worked on or wrote. */
  focus?: readonly number[];
  /** ⚙ (or ⌘K "Draft an LQ") pinned long questions. */
  lqHint?: boolean;
  /** ⚙ pinned MC: an unclear "MC" (the question, or marginal cost?) needs no asking (k-1137). */
  mcHint?: boolean;
  /** Paper 1: new questions are always MC. */
  paper1?: boolean;
  /** DRQs can be planned (k-1029, develop builds): the words for one are read. */
  drq?: boolean;
  /** How many references are picked for this message (they leave the box at Go): what its "this" means (u-e05m). */
  refs?: number;
}

export type ReadBy = 'rules' | 'jev' | 'main';

/** What a message means. No `plan`: a question back, one button per reading in `others`. */
export interface Reading {
  plan?: NumPlan;
  /** The other readings: "Not that ▾", or the question back's buttons. */
  others: NumPlan[];
  /** The rules alone are sure: show it under the box; Send runs it. */
  sure: boolean;
  /** Sure of the question and the action, not of the part (k-0964 D): a plan card, nothing read. */
  confirm?: boolean;
  /** MC or LQ can't be told from the words (k-1137): `others` holds one of each, asked before anything is spent. */
  askKind?: boolean;
  by: ReadBy;
}

// ── words ────────────────────────────────────────────────────────────────

/** Improve wording, as the quick button and the Check say it. */
const WORDING = /\b(improve|polish|tidy|check)\b.{0,20}\b(wording|language|english|grammar)\b|\bwording\b.{0,12}\b(better|improve)|改善.{0,16}(字眼|用字|英文|中文|語文|文法|文句)|(字眼|用字|英文|文法).{0,4}要?改善|潤飾|修飾字眼|執下啲字/i;
/** A new explanation: regenerate it, not edit it in words. */
const EXPLAIN_NEW = /\b(regenerate|new|another|fresh|redo|re-do|write)\b.{0,24}\bexpla[a-z]*ations?\b|\bexpla[a-z]*ations?\b.{0,16}\b(again|anew|from scratch)\b|\bexpla[a-z]*ations?\b.{0,40}\b(write|give me|make)\s+(a\s+)?(new|fresh)\s+one\b|重新(寫|生成|整|做)?.{0,4}(解釋|解說|題解)|新(嘅|的)?(解釋|解說)/i;
/**
 * Edit verbs strong enough to outweigh a question mark ("can you make Q2 harder?") or an
 * "explain" inside the request ("Help me to modify the option D text … explain of producer
 * good", the 18 Dec export, k-0964). No adjectives ("correct", "wrong"): "is B correct?" asks.
 */
const DOES = /\b(make|change|rewrite|reword|rephrase|replace|use|add|remove|fix|modify|edit|revise|rethink|rework|swap|tweak|alter|amend|shorten|simplify|delete)\b|改|換|加|刪|(?<![費效作信引])用/i;
/**
 * Marks alone lean to a long question ("a 10-mark question"). MC or LQ by name is
 * `questionKind.ts:readKind`: a bare "MC" is usually marginal cost (k-1137).
 */
const MARKS_WORDS = /\b\d+\s*-?\s*marks?\b|\d+\s*分(?!鐘|之|析|工|店|類|別|配)/i;
/** A data-response question by any of its names. */
export const DRQ_WORDS = /\bDRQs?\b|\bdata[- ]?(?:response|based) (?:questions?|q)\b|資料回應(?:題目|題)?|數據回應題|資料題/gi;
export const saysDrq = (text: string): boolean => new RegExp(DRQ_WORDS.source, 'i').test(toTraditional(text.normalize('NFKC')));
/**
 * A message that asks for a DRQ with no article or count ("draft DRQ on the minimum wage", "DRQ about
 * tourism", 「寫個資料回應題」), read after `DRQ_WORDS` became "LQ".
 */
const DRQ_NEW = new RegExp(
  [
    String.raw`^\s*(?:please\s+|(?:can|could) you\s+(?:please\s+)?|help me\s+(?:to\s+)?|i(?:'d| would)? (?:want|need|like)\s+(?:to\s+)?)?(?:(?:write|draft|make|set|create|generate|plan|design|prepare|give me)\s+(?:me\s+)?)?(?:(?:an?|one|new|another|whole|full|complete)\s+)*LQs?\s*(?:$|[.,:]|\b(?:on|about|with|for|like|from|using|based|that|where)\b)`,
    String.raw`^\s*(?:請|麻煩|唔該)?\s*(?:幫我|幫手)?\s*(?:擬寫|撰寫|草擬|設計|出|擬|寫|設|作|做|整)\s*(?:一|1)?\s*(?:條|題|道|份|個|套)?\s*(?:新|完整|全新)?(?:的|嘅)?\s*(?:有關|關於)?[^。，,]{0,24}LQ`,
  ].join('|'),
  'i',
);
/**
 * Words that may ask for a DRQ without its name (k-1037): several sources, "Source A", a news
 * article. Not sure enough to plan one, so a new question said this way is read
 * by the AI instead of being taken for an LQ. "The sources of monopoly power" is a topic.
 */
const MAYBE_DRQ =
  /\bsources\b(?!\s+of\b)|\bsource[- ]based\b|\bsources?\s+[A-F]\b|\b(?:news|newspaper)\s+(?:article|report|extract|story|cutting)s?\b|[一二兩三四五六幾多\d]\s*(?:項|則|份|段|個|種)\s*(?:不同(?:的|嘅)?)?\s*資料|資料\s*[A-F](?![A-Za-z])|(?:根據|參考|參閱|按|用)(?:以下|下列|這些|呢啲|一些|啲)?資料|(?:新聞|報章|剪報|報道)/i;
export const saysMc = (text: string): boolean => readKind(text).kind === 'mc';
/** Two strategies to weigh: a DRQ's essay, unless the words call it an LQ. */
const TWO_STRATEGIES =
  /\b(?:two|2|competing|different)\s+(?:\w+\s+)?(?:strategies|policies|measures|proposals)\b|[兩二2]\s*(?:項|個|種)\s*(?:策略|政策|措施|方案|建議)/i;
/** DRQs can be planned here: this build has them, and the paper is no Paper 1. What the AI readers are told of one hangs on it. */
export const canPlanDrq = (ctx: Pick<NumContext, 'drq' | 'paper1'>): boolean => ctx.drq === true && !ctx.paper1;
/** A DRQ's total said outright; a smaller number is one part's ("with a 6-mark part"). */
const DRQ_MARKS_FROM = 15;
export const drqMarksOf = (text: string): number | undefined => {
  const marks = marksOf(text);
  return marks !== undefined && marks >= DRQ_MARKS_FROM ? marks : undefined;
};
/** "On a topic": a new request that names what to write about. */
const TOPIC = /\b(on|about|for|testing|covering)\b\s+\S|關於|有關|講|考/i;
/** "New numbers", "new options": a change to a question, not new questions. */
const NEW_PART = /\bnew\s+(numbers?|options?|choices?|distractors?|values?|figures?|data|table|diagram|graph|stem|wording|explanation|context|scenario|answer|key|statements?)\b/i;
/**
 * "Change option D into another wrong answer distractor", "add one more option", "a different
 * distractor" (k-0964): another of a question's parts, not another question. A part word within
 * three words of "another" / "one more" / "a different" / "an extra".
 */
const ANOTHER_PART = /\b(another|one more|a different|different|an extra|extra)\s+(?:[a-z'-]+\s+){0,3}?(options?|choices?|distractors?|wrong answers?|answers?|keys?|explanations?|stems?|statements?|numbers?|values?|examples?|scenarios?|contexts?|wording)\b|(另一個|另外一個|多一個|再加一個)(錯誤)?(選項|干擾項|答案|解釋|例子|情境)/i;
/**
 * Dictated option letters (k-0964 F, the 18 Dec export: "option dot" for option D): "option
 * dot / dee", "option bee", "option cee" read as the letter. Only after "option" or "choice".
 */
const DICTATED: Array<[RegExp, string]> = [
  [/\b(options?|choices?)\s+(?:dot|dee|d\.)(?![a-z])/gi, '$1 D'],
  [/\b(options?|choices?)\s+bee\b/gi, '$1 B'],
  [/\b(options?|choices?)\s+(?:cee|see)\b(?!\s+(?:the|it|if|how|why|what|that|below|above)\b)/gi, '$1 C'],
];
export const undictated = (text: string): string => DICTATED.reduce((t, [re, to]) => t.replace(re, to), text);

/**
 * The options the words name, 0 = A (k-0964 B): "option A", "options B and D", "swap option C
 * and option D", "選項 A、D", "D 項", "(C)". Letters past D are not options on an HKDSE MC.
 */
export function optionLettersOf(text: string): number[] {
  const out = new Set<number>();
  const add = (letters: string) => {
    for (const l of letters.match(/(?<![A-Za-z])[A-D](?![A-Za-z])/g) ?? []) out.add('ABCD'.indexOf(l));
  };
  const LIST = String.raw`\(?[A-D]\)?(?:\s*(?:,|and|&|or|\/|、|和|及|同|與)\s*(?:(?:options?|choices?|選項)\s*)?\(?[A-D]\)?)*`;
  for (const m of text.matchAll(new RegExp(String.raw`\b(?:options?|choices?|distractors?)\s+(` + LIST + String.raw`)(?![A-Za-z])`, 'g'))) add(m[1]);
  for (const m of text.matchAll(new RegExp(String.raw`選項\s*(` + LIST + ')', 'g'))) add(m[1]);
  for (const m of text.matchAll(/(?<![A-Za-z])\(?([A-D])\)?\s*(?:選項|項|嗰項|那項)/g)) add(m[1]);
  return [...out].sort((a, b) => a - b);
}

/**
 * New questions said in so many words (k-0964 A): with one question in view, anything less is a
 * change to it. "a new question", "another MC", "write two questions", "write 2 on tariffs",
 * "two more", "再出一題", "新題".
 */
/**
 * A change of a long question's layout (k-0970 follow-up): merge, split, move, swap, reorder,
 * remove its parts, "no (i)(ii)", "only (a) and (b)". With a part named (a label, "part", 分題)
 * it is an edit of the question, never a new one (`questionChat/layout.ts` and
 * `lqDraft/layoutEdit.ts` make it). Words that ask for a new question say so (`EXPLICIT_NEW`).
 */
const LAYOUT_VERB =
  /\b(?:merge|merging|combine|join|split|divide|break\s+up|separate|move|put|place|swap|switch|exchange|re-?order|re-?arrange|reverse|remove|delete|drop|only|no|without|lift|nest|flatten|open\s+out)\b|合併|合埋|併成|分拆|拆開|拆成|分成|對調|調換|互換|搬|移到|移去|放(?:在|喺|去)|刪除|刪去|刪走|去掉|唔要|不要|只要|只留|只有/i;
/** A part of a long question named: "(b)", "(b)(i)", "（ii）", "part c", "the parts", 分題, 小題. */
const PART_LABEL = /[(（]\s*(?:[a-h]|i{1,3}|iv|vi?)\s*[)）]|\bparts?\s+[a-h]\b|\b(?:sub-?)?parts\b|分題|小題/;
const EXPLICIT_NEW = new RegExp(
  [
    String.raw`\b(?:new|another|more|extra|other|similar|different|fresh)\s+(?:(?:easier|harder|simpler|\d{1,2}\s*-?\s*marks?)\s+)?(?:questions?|q|mcq?s?|lqs?|ones?|long questions?|structured questions?)\b`,
    String.raw`\b(?:write|give me|generate|create|draft|make|set)\s+(?:me\s+)?(?:an?|one|two|three|four|five|six|seven|eight|nine|ten|\d{1,2}|some|several|more)\s+(?:(?:new|more|easier|harder|similar|\d{1,2}\s*-?\s*marks?)\s+)*(?:questions?|mcq?s?|lqs?|ones?|long questions?|structured questions?)\b`,
    String.raw`\b(?:write|give me|generate|create)\s+(?:\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)\b`,
    String.raw`\b(?:one|two|three|four|five|\d{1,2})\s+more\b`,
    '新題|新嘅題|新的題|再出|再擬|再寫|另一題|多[幾一兩三]?題',
    String.raw`(?:出|擬|寫)\s*[0-9一二兩三四五六七八九十]+\s*(?:條|題|道)`,
  ].join('|'),
  'i',
);

/**
 * A part named so it could be two (k-0964 D, the export's "rethink the explanation of the
 * distracted option D"): an option's words or the explanation? Read as the option's words, asked
 * first.
 */
const OPTION_EXPLANATION = /\bexpla[a-z]*\s+(?:of|for|about|in)\s+(?:the\s+)?(?:[a-z'-]+\s+){0,2}?(?:options?|choices?|distractors?)\b|\b(?:options?|choices?|distractors?)\s+\(?[A-D]?\)?'?s?\s*expla[a-z]*\b|選項\s*[A-D]?\s*(?:的|嘅)\s*解釋/i;

/** Words in double quotes or 「」『』: the question's wording, not the teacher's instruction. */
const QUOTED = /"[^"\n]*"|“[^”\n]*”|「[^」\n]*」|『[^』\n]*』/g;
/** "Like" pointing at the question in view: "like this one", "similar to it", "仿照呢題", "咁嘅". */
const LIKE_THIS = /\b(?:like|similar to|based on|same as)\s+(?:this|that|it|these|those|the (?:one|question|draft|LQ|MC)s?)\b|(?:仿照|像|似|跟)\s*(?:這|呢|此|那|嗰)|咁嘅|這樣的/i;
/** "Like the second one", "same as the third question": an ordinal as the model of new questions. */
const ORDINAL_LIKE = /\b(?:like|similar to|same as|based on|modell?ed on)\s+(?:the\s+)?(?:first|second|third|fourth|fifth|sixth|1st|2nd|3rd|4th|5th|6th)\b/i;
/** A quoted span that only names options ("option D", "選項 A"): kept in the reading. */
const QUOTED_OPTION = /^\s*(?:(?:options?|choices?)\s+[A-D](?:\s*(?:,|and|&|or)\s*[A-D])*|選項\s*[A-D](?:\s*[、和及]\s*[A-D])*)\s*$/i;
/**
 * The teacher's own reasoning to be checked ("check if my explanation is correct", the 18 Dec
 * export, k-0964): about their idea, not the question's explanation part.
 */
const OWN_REASONING = /\b(?:check|see|tell me|confirm|verify)\b[^.?!]{0,24}?\bmy\s+(?:own\s+)?(?:explanation|reasoning|answer|idea|thinking|understanding|logic)\b|\bmy\s+(?:own\s+)?(?:explanation|reasoning|idea|thinking|understanding|logic)\s+(?:is|was)\s+(?:correct|right|ok|okay|valid|sound)\b/gi;
/** "Same style as Q3": modelled on it. */
const LIKE_MORE = /\b(same (style|format|type|kind|idea) as|in the same (style|format) as|in the style of|modelled on|modeled on)\b|同.{0,4}一樣|跟.{0,4}(風格|格式)/i;
/** A yes/no question about a question ("Is Q3 too hard for Form 5?"): answered, even with difficulty words. */
const YES_NO = /^\s*(is|are|was|does|do|would|could|will|isn'?t|aren'?t)\b|係咪|會唔會|是否|是不是|嗎[?？]?\s*$/i;
/**
 * "An LQ on why firms stop at P = MC", 「一條長題目，解釋為何…」: a type of question and its topic, with no verb,
 * asks for a new one whatever its topic says ("why" there is no question to answer, "a change in demand" no edit; k-1137).
 * Without "an" or a number only when nothing is to be changed ("LQ on tax is too hard").
 */
const KIND_NAME = String.raw`(?:mcqs?|mcs?|multiple[- ]choice(?:\s+questions?)?|lqs?|drqs?|long[- ]q(?:s|ns?|ues|uestions?)?|structured[- ]questions?)`;
const KIND_ABOUT = String.raw`\s+(?:on|about|explaining|testing|asking|covering|(?:that|which)\s+(?:asks?|tests?|explains?))\b`;
const A_KIND_ABOUT = new RegExp(String.raw`^\s*(?:please\s+)?(?:an?|one|two|three|four|five|\d{1,2})\s+(?:[\w-]+\s+){0,3}?${KIND_NAME}${KIND_ABOUT}|^\s*(?:請|唔該)?\s*[一兩三四五\d]\s*[條題道]\s*新?(?:的|嘅)?\s*(?:${KIND_NAME}|長題目?|選擇題|結構題|資料回應題)\s*[,，、:：]?\s*(?:關於|有關|考|講|解釋|測試|問)`, 'i');
const KIND_FIRST = new RegExp(String.raw`^\s*${KIND_NAME}${KIND_ABOUT}`, 'i');
/** "Make me an LQ where P = MC", "I need a 6-mark LQ": a new one, never a change to the draft open (k-1137). */
const MAKE_KIND = new RegExp(String.raw`\b(?:make|do|set|design|prepare|need|want|like|have|get)\s+(?:me\s+|us\s+)?(?:an?|one|two|three|four|five|\d{1,2})\s+(?:(?!(?:for|of|in|at|to|from|on|with|and|or|the|this|that|these|those|my|your|its?)\b)[\w-]+\s+){0,3}?${KIND_NAME}(?![\w-]|\s+(?:options?|choices?|stems?|answers?|distractors?|explanations?|keys?|marks?|tables?|diagrams?)\b)`, 'i');
/** "The table question", "the diagram one". */
const TABLE_Q = /\b(the )?table (question|one|mc|draft)s?\b|表格(嘅|的)?題/i;
const FIGURE_Q = /\b(the )?(diagram|graph|chart|figure|curve) (question|one|mc|draft)s?\b|圖(表)?(嘅|的)?題/i;

/** Edit verbs in other forms than `EDIT` holds ("while changing Q3"). */
const EDITING = /\b(changing|changed|rewriting|rewording|editing|fixing|making|replacing|adjusting|simplifying)\b/i;
/** "An 8-mark LQ", "8分題": the marks asked for. */
export const marksOf = (text: string): number | undefined => Number(text.match(/\b(\d{1,2})\s*-?\s*marks?\b|(\d{1,2})\s*分(?!鐘|之|析|工|店|類|別|配)/i)?.slice(1).find(Boolean) ?? 0) || undefined;

/** "把第 2 題改難", "調淺啲": difficulty said with a change verb (beside `intent.ts`'s HARDER / EASIER). */
const HARDER_MORE = /改難|改深|調難|調深|加難|整難|整深|難少少|深少少/;
const EASIER_MORE = /改易|改淺|改容易|改簡單|調易|調淺|整易|整淺|整簡單|易少少|淺少少|容易少少|簡單少少/;
/**
 * Who the questions are for (k-0908): "for my weaker students", "能力較弱嘅學生" ask for easier
 * ones, "my top class", "尖子班" for harder. They set the level (and a change's how), but are no
 * edit verb on their own ("Q2 for weaker students" still asks back).
 */
const PUPILS = String.raw`(?:students?|class(?:es)?|pupils?|learners?|groups?|candidates?|sets?)\b`;
const WEAKER = new RegExp(String.raw`\b(?:weak(?:er|est)?|less (?:able|capable|strong)|lower[- ]?(?:ability|achieving|band)|low[- ]?(?:ability|achieving|achievers?)|struggling|slower|foundation)\s+(?:\w+\s+)?` + PUPILS + String.raw`|\blow achievers\b|能力(?:較|比較|稍|相對)?(?:弱|低|差|遜)|程度(?:較|比較|稍)?(?:弱|低|淺|差)|(?:較|比較)?(?:弱|差)(?:啲|的|嘅|一點)?(?:學生|同學|班)|基礎班|補底`, 'i');
const STRONGER = new RegExp(String.raw`\b(?:strong(?:er|est)?|more (?:able|capable)|abler|high(?:er)?[- ]?(?:ability|achieving|band)|top|advanced|gifted|elite|best)\s+(?:\w+\s+)?` + PUPILS + String.raw`|\bhigh achievers\b|能力(?:較|比較|相對)?(?:高|強|好)|程度(?:較|比較)?(?:高|深)|(?:較|比較)?(?:強|好|叻)(?:啲|的|嘅)?(?:學生|同學|班)|尖子|精英班|拔尖`, 'i');

/**
 * The level the words ask for (k-0908): easier ("easier", "淺一點", "for my weaker students") or
 * harder ("more challenging", "深啲", "my top class"); undefined when they don't say, or say both.
 * Harder or easier said outright wins over who it is for ("make Q2 harder for my weaker students").
 */
export function levelOf(textIn: string): Exclude<Level, 'same'> | undefined {
  const text = toTraditional(textIn.normalize('NFKC'));
  const up = HARDER.test(text) || HARDER_MORE.test(text);
  const down = EASIER.test(text) || EASIER_MORE.test(text);
  if (up !== down) return up ? 'harder' : 'easier';
  if (up) return undefined;
  const strong = STRONGER.test(text);
  const weak = WEAKER.test(text);
  return strong && !weak ? 'harder' : weak && !strong ? 'easier' : undefined;
}
/** An option by its letter ("in A", never demand in "an increase in D", k-1137; "option B", "(C)", "選項 D", "A 項"): the options. */
const OPTION_LETTER = /(?<!\b(?:increase|decrease|rise|fall|shift|change|drop|movement|reduction)s?\s+)\b(?:in|option|choice)\s*\(?[A-D]\)?(?![A-Za-z])|選項\s*\(?[A-D]\)?|(?<![A-Za-z])\(?[A-D]\)?\s*(?:選項|項|嗰項|那項)/;
/** An instruction of what a question should say ("say in A that…", "state that…", "mention…"). */
const SAY = /\b(say|says|state|mention|put|show|let it say|have it say)\b[^.?!]{0,40}?\b(that|in (?:option |choice )?\(?[A-D]\)?(?![A-Za-z]))/i;

/** Reword it (the rewrite engine's reword, the question chat's Reword). */
const REWORD = /\b(reword|rephrase|paraphrase|plainer words|simpler words|other words)\b|改寫字眼|換個講法|換種講法|重新表述|用第二啲字/i;
/** A new focus (the question chat's Change the focus). */
const FOCUS = /\b(change|different|another|new|shift) (the )?(focus|key point|angle|concept)\b|\bfocus on (another|a different)\b|換.{0,3}(重點|焦點|考點|角度)/i;
/** The draft itself named ("change the numbers in the draft"), never the verb ("draft one like this"). */
const THE_DRAFT = /\b(?:the|this|that|these|those|your|my|both)\s+(?:(?:last|first|second|new|lq|mc)\s+)?drafts?\b|草稿|擬稿/i;
const ANOTHER = /\b(another|one more)\b|再出|再擬|再寫|多一題/i;
/** "出一條長題目", "擬兩條 MC": a count of new questions in Chinese (`NEW` holds "出兩題" only). */
const NEW_ZH = /(出|擬|寫)\s*[0-9一二兩三四五六七八九十]+\s*(條|題|道)/;
/** "An LQ like Q5", "two MC similar to Q3": new questions of a kind, modelled on one. */
const KIND_LIKE = /\b(an?|one|two|three|\d{1,2})\s+(MCQ?s?|LQs?|long questions?|structured questions?)\s+(like|similar to|based on|modelled on|modeled on)\b/i;
/** "An easier one like Q2", "two harder questions like Q3" (k-0908): new ones at a level, modelled on one. */
const LEVEL_LIKE = /\b(an?|one|two|three|\d{1,2})\s+(easier|simpler|harder|tougher|more (difficult|challenging))\s+(ones?|questions?|MCQ?s?|LQs?|versions?)\s+(like|similar to|based on|modelled on|modeled on)\b/i;

const EN_COUNT: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, a: 1, an: 1 };

/** "3 MC", "two more", "出三題". */
export function countOf(text: string): number | undefined {
  const en = text.match(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:(?:more|new|extra|other|similar|\d{1,2}\s*-?\s*marks?)\s+)*(?:MCQ?s?|LQs?|questions?|long questions?|ones?|more)\b/i);
  if (en) return /^\d+$/.test(en[1]) ? Number(en[1]) : EN_COUNT[en[1].toLowerCase()];
  // "write 2 on tariffs".
  const verb = text.match(/\b(?:write|give me|generate|create)\s+(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten)\b/i);
  if (verb) return /^\d+$/.test(verb[1]) ? Number(verb[1]) : EN_COUNT[verb[1].toLowerCase()];
  const zh = text.match(/(?<!第\s*)(\d{1,2}|十?[一二兩三四五六七八九十])\s*(?:條|題|道)/);
  if (zh) return num(zh[1]) || undefined;
  if (ANOTHER.test(text)) return 1;
  return undefined;
}

/**
 * Page numbers written out: "Q2", "Q2 and Q5", "questions 4, 5 and 7", "第二題", "#3", "2號",
 * "draft 2" (a draft by the number it shows). An ordinal with a question word ("the second
 * question", "the third draft", "第二題") comes back negative, placed later. A bare ordinal ("the
 * second one", "the first", "第二個") names no question at all, among the page, the drafts or the
 * chips (u-n9ez: "…the second one is paying time rate plus equity" read as Q2; u-ay7u: never).
 */
export function pageNumbers(text: string): number[] {
  const out: number[] = [];
  const add = (n: number) => Number.isInteger(n) && n !== 0 && !out.includes(n) && out.push(n);
  const list = /(?:drafts?|草稿|questions?|\bq|no\.?|#)\s*(\d+(?:\s*(?:,|and|&|、|同|和|及|與|or|\/|to|-|–)\s*q?\s*\d+)*)/gi;
  for (const m of text.matchAll(list)) {
    // "2025 Q5", "DSE 2019 Q12": a past paper's question (a reference), not one on this page.
    if (PAST_PAPER.test(text.slice(0, m.index))) continue;
    if (isQuantity(text, m.index, m[0])) continue;
    const nos = (m[1].match(/\d+/g) ?? []).map(Number);
    // "Q4 to Q7", "questions 4-7": the range.
    if (nos.length === 2 && /\bto\b|-|–/.test(m[1]) && nos[1] > nos[0] && nos[1] - nos[0] <= 20) for (let n = nos[0]; n <= nos[1]; n += 1) add(n);
    else for (const n of nos) add(n);
  }
  for (const m of text.matchAll(/第\s*([0-9]+|十?[一二兩三四五六七八九十])\s*(?:題|條|道|號)/g)) add(num(m[1]));
  // "第一同第三題", "第一、二題": the numbers before the one 題.
  for (const m of text.matchAll(/第\s*([0-9]+|十?[一二兩三四五六七八九十])\s*(?:同|和|及|與|、|,|，)\s*(?:第\s*)?([0-9]+|十?[一二兩三四五六七八九十])\s*(?:題|條|道)/g)) {
    add(num(m[1]));
    add(num(m[2]));
  }
  for (const m of text.matchAll(/(\d+)\s*(?:號)(?:題)?/g)) add(Number(m[1]));
  for (const n of ordinalsOf(text)) add(-n);
  return out;
}

/**
 * Ordinals that name a question: with a question word only ("the second question", "the third
 * draft", "2nd MC"). A bare one ("the second one", "the first", "second") is never a question
 * (u-n9ez, u-ay7u): the words around it decide, or the AI reads them.
 */
export function ordinalsOf(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/\b(first|second|third|fourth|fifth|sixth|1st|2nd|3rd|4th|5th|6th)\s+(?:questions?|q|drafts?|mcq?s?|lqs?|long questions?)\b/gi)) {
    const n = EN_ORD[m[1].toLowerCase()];
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}

/** A year (and paper) just before a question number: a past paper's question. */
const PAST_PAPER = /\b(?:19|20)\d{2}\s*(?:HKDSE|DSE|CE|AL|PP|SP|Paper\s*[12]|卷[一二])?\s*(?:'s\s*)?$/i;
/** Words that write into an empty question ("draft Q5", "fill in Q5", "擬第五題"). */
const FILL = /\b(draft|fill|write|complete)\b|擬|寫|出/i;

const uniq = (xs: readonly number[]) => [...new Set(xs)];
const withoutLetters = (plan: NumPlan): NumPlan => {
  const { options: letters, ...rest } = plan;
  void letters;
  return rest;
};

/** The most buttons a question back offers. */
export const MAX_CHOICES = 6;

/**
 * The rules' reading of one message. Pure; cheap enough to run on every keystroke. The type of a
 * new question is never guessed or switched in silence (k-1137): an "MC" that may be marginal cost,
 * or both types named, is asked about; a type this paper can't hold, and a question turned into the
 * other type, wait on a card.
 */
export function readRules(textIn: string, ctx: NumContext): Reading {
  const r = readWords(textIn, ctx);
  const plan = r.plan;
  if (!plan) return r;
  const { kind, both, unclear, into } = readKind(textIn);
  // The writer keeps a question's type, so "turn it into an LQ" is a new one modelled on it.
  const item = plan.kind === 'change' ? ctx.items.find((i) => i.no === plan.targets[0]) : undefined;
  if (item && into && into !== item.kind) {
    if (ctx.paper1 && into === 'lq') return { ...r, sure: false, confirm: true };
    const drq = into === 'lq' && ctx.drq === true && saysDrq(textIn);
    const fresh: NumPlan = { kind: 'new', targets: [], how: 'change', parts: [], count: 1, qkind: into, ...(drq ? { drq: true as const } : {}), ...(item.empty ? {} : { like: item.no }) };
    return { plan: fresh, others: [plan, ...r.others.filter((o) => o.kind !== 'new')], sure: false, confirm: true, by: 'rules' };
  }
  if (plan.kind !== 'new' || plan.drq) return r;
  if (!ctx.paper1 && (both || (unclear && plan.like === undefined && plan.qkind === undefined && !ctx.mcHint))) {
    const of = (qkind: ItemKind): NumPlan => {
      const { marks, count: _count, ...rest } = plan;
      void _count;
      const count = both ? countOf(readKindOnly(textIn, qkind)) : plan.count;
      return { ...rest, qkind, ...(count !== undefined ? { count } : {}), ...(qkind === 'lq' && marks ? { marks } : {}), ...(both && qkind === 'lq' && ctx.drq && saysDrq(textIn) ? { drq: true as const } : {}) };
    };
    return { others: [of('mc'), of('lq')], sure: false, askKind: true, by: 'rules' };
  }
  // Paper 1 (and the full-screen studio) holds MC only; a build without DRQs writes an LQ instead.
  if (r.sure && ((ctx.paper1 && kind === 'lq') || (!ctx.drq && !ctx.paper1 && kind === 'lq' && saysDrq(textIn)))) return { ...r, sure: false, confirm: true };
  return r;
}

function readWords(textIn: string, ctx: NumContext): Reading {
  // Simplified Chinese reads as Traditional (the rules hold Traditional words only).
  // Quoted words are what the question should say, not what to do ('option A to be "make them
  // into"', the 18 Dec export, k-0964: its "them" read as "all of them"): left out of the reading.
  // A quoted option name is the teacher's pointer, not wording ('change "option dot" into…'): kept.
  // "P = MC" is marginal cost, spelt out so that every rule below finds "MC" only as the question (k-1137).
  const said = spellOutCost(undictated(toTraditional(textIn.normalize('NFKC'))))
    .replace(QUOTED, (q) => (QUOTED_OPTION.test(q.slice(1, -1)) ? q.slice(1, -1) : ' '))
    .trim();
  // A DRQ (k-1029) is read as the long question it is: "a DRQ" as "an LQ", new ones marked `drq`.
  const { kind: type, both } = readKind(said);
  const drq = ctx.drq === true && saysDrq(said) && type !== 'mc';
  const text = drq ? said.replace(DRQ_WORDS, 'LQ') : said;
  // The parts are read without the teacher's own reasoning ("check if my explanation is correct").
  // A "wrong answer" is a distractor: an option, not the key.
  const partText = text.replace(OWN_REASONING, ' ').replace(/\bwrong answers?\b/gi, 'distractor');
  const items = ctx.items;
  const onPage = items.map((i) => i.no);
  const drafts = items.filter((i) => i.draft).map((i) => i.no);
  const attached = uniq((ctx.attached ?? []).filter((n) => onPage.includes(n)));
  const focus = uniq((ctx.focus ?? []).filter((n) => onPage.includes(n)));
  const isMc = (n: number) => items.find((i) => i.no === n)?.kind === 'mc';

  const parts = PARTS.filter(([part, re]) => re.test(partText) || (part === 'options' && OPTION_LETTER.test(partText))).map(([part]) => part);
  const letters = parts.includes('options') ? optionLettersOf(partText) : [];
  const harder = HARDER.test(text) || HARDER_MORE.test(text);
  const easier = EASIER.test(text) || EASIER_MORE.test(text);
  const asked = levelOf(text);
  const how: How = asked ?? (FOCUS.test(text) ? 'focus' : REWORD.test(text) && !parts.length ? 'reword' : 'change');
  const level = harder || easier;
  // A layout change ("merge (b) and (c)", "只要 (a) 同 (b)"): an edit, never new questions (k-0970).
  const layout = LAYOUT_VERB.test(text) && PART_LABEL.test(text) && !EXPLICIT_NEW.test(text);
  const verb = level || layout || EDIT.test(text) || EDITING.test(text) || SAY.test(text);
  // A part named without a verb ("Q3 的 diagram 要 shift supply") is a change only of a question
  // named in words: topic words name parts too ("price elasticity of supply" → numbers).
  // A bare place word (`BARE_PLACE`, "the second one"): one of the drafts or chips in view, never which (u-ay7u).
  const placeInView = (drafts.length > 0 || attached.length > 1) && BARE_PLACE.test(text);
  const nosEarly = pageNumbers(text).length > 0 || placeInView || LAST.test(text) || WITH_TABLE.test(text) || WITH_DIAGRAM.test(text) || TABLE_Q.test(text) || FIGURE_Q.test(text);
  const edits = verb || (parts.length > 0 && nosEarly);
  const makeKind = MAKE_KIND.test(text);
  const kindAbout = (QUESTION.test(text) || verb) && (A_KIND_ABOUT.test(text) || (KIND_FIRST.test(text) && !verb));
  const asks = !kindAbout && QUESTION.test(text) && !DOES.test(text) && (!level || YES_NO.test(text));
  // "More challenging", "more concise": a change, not more questions.
  const newWords = text.replace(/\bmore\s+(?!questions?\b|mcq?s?\b|lqs?\b|on\b|about\b|like\b|of\b|ones?\b|please\b|[.,!?]|$)[a-z]+/gi, '');
  // A layout change is never new questions ("give me only (a) and (b)"); "a new LQ with only (a) and (b)" is not a layout change.
  const wantsNew = !layout && (kindAbout || makeKind || NEW.test(newWords) || (drq && DRQ_NEW.test(text)) || NEW_ZH.test(text) || KIND_LIKE.test(text) || LEVEL_LIKE.test(text)) && !EXPLAIN_NEW.test(text) && !NEW_PART.test(text.replace(/\bnew\s+(?:one|ones|question|questions|mc|mcs|lq|lqs)\b/gi, ''));
  const wording = WORDING.test(text);
  const explainNew = EXPLAIN_NEW.test(text);

  /** MC or LQ said in the words (not Paper 1's or ⚙'s: they say nothing about what the message wants). */
  const saysKind = type !== undefined || both === true || MARKS_WORDS.test(text);
  /** Another of a question's parts with an edit verb ("change D into another distractor", k-0964). */
  const anotherPart = edits && ANOTHER_PART.test(text);
  const qkind: ItemKind | undefined = drq ? 'lq' : ctx.paper1 ? 'mc' : (type ?? (MARKS_WORDS.test(text) || ctx.lqHint ? 'lq' : undefined));
  const count = countOf(text);
  const marks = drq ? drqMarksOf(text) : marksOf(text);
  const plan = (kind: NumPlanKind, targets: number[], extra: Partial<NumPlan> = {}): NumPlan => ({
    kind,
    targets: kind === 'new' ? [] : targets,
    how: kind === 'change' || kind === 'rewrite' ? how : 'change',
    parts: kind === 'change' || kind === 'rewrite' ? parts : [],
    ...((kind === 'change' || kind === 'rewrite') && letters.length ? { options: letters } : {}),
    ...(kind === 'new' && count !== undefined ? { count } : {}),
    ...(kind === 'new' && qkind ? { qkind } : {}),
    ...(kind === 'new' && drq ? { drq: true as const } : {}),
    ...(kind === 'new' && marks ? { marks } : {}),
    ...(kind === 'new' && asked ? { level: asked } : {}),
    ...extra,
  });
  const reading = (best: NumPlan | undefined, others: NumPlan[], sure: boolean, confirm = false): Reading => ({
    ...(best ? { plan: best } : {}),
    others: others.filter((o) => !best || o.kind !== best.kind || o.targets.join() !== best.targets.join() || o.like !== best.like || o.parts.join() !== best.parts.join()),
    sure: Boolean(best) && sure,
    ...(best && confirm ? { confirm: true } : {}),
    by: 'rules',
  });

  // ── which questions the words point at ──
  let targets: number[] = [];
  /** How they were named: in words (sure), by the chips or the chat's focus (sure with one), or a guess. */
  let named: 'words' | 'context' | 'none' = 'none';
  /** Numbers named that are not on the page. */
  let missing = false;
  /** Named in words, but more than one question could be meant: the candidates. */
  let maybe: number[] = [];

  const nos = pageNumbers(text);
  const numbered = nos.filter((n) => n > 0);
  // A request for new questions uses ordinals for its own content ("comparing time rate only with
  // the second one, time rate plus equity", u-9cx5 / u-n9ez, 18 Dec: read as Q2): there an ordinal
  // names a question only as the model, "like the second question". A bare ordinal ("the second one")
  // names none (`ordinalsOf`).
  const ordinalsOk = !EXPLICIT_NEW.test(text) || ORDINAL_LIKE.test(text);
  const ordinals = ordinalsOk ? nos.filter((n) => n < 0).map((n) => -n) : [];
  if (numbered.length) {
    missing = numbered.some((n) => !onPage.includes(n));
    targets = numbered.filter((n) => onPage.includes(n)).sort((a, b) => a - b);
    named = 'words';
    // Numbering restarts by section: a number printed twice is two questions.
    if (targets.some((n) => onPage.filter((x) => x === n).length > 1)) maybe = targets;
  } else if (ordinals.length) {
    // "The second one": among the drafts (as before), else among the chips; "the second question": else the page.
    const among = drafts.length ? drafts : attached.length > 1 ? attached : onPage;
    targets = ordinals.map((o) => among[o - 1]).filter((n): n is number => n !== undefined);
    missing = targets.length < ordinals.length;
    named = 'words';
  } else if (WITH_TABLE.test(text) || WITH_DIAGRAM.test(text) || TABLE_Q.test(text) || FIGURE_Q.test(text)) {
    // "The one with the table", "the table question and the diagram question": each must name one.
    const wants: Array<(i: Item) => boolean | undefined> = [];
    if (WITH_TABLE.test(text) || TABLE_Q.test(text)) wants.push((i) => i.table);
    if (WITH_DIAGRAM.test(text) || FIGURE_Q.test(text)) wants.push((i) => i.figure);
    const each = wants.map((has) => {
      const inDrafts = items.filter((i) => i.draft && has(i)).map((i) => i.no);
      return inDrafts.length ? inDrafts : items.filter(has).map((i) => i.no);
    });
    if (each.every((hits) => hits.length === 1)) {
      targets = uniq(each.flat()).sort((a, b) => a - b);
      named = 'words';
    } else maybe = uniq(each.flat()).length ? uniq(each.flat()) : drafts;
  } else if (ALL.test(text) && (edits || asks || wording || explainNew)) {
    targets = attached.length > 1 ? attached : focus.length > 1 ? focus : drafts;
    named = targets.length ? 'words' : 'none';
    // "Them" with nothing plural in view ("make them shorter", Q16 attached): what is in view.
    if (!targets.length && (attached.length || focus.length === 1)) {
      targets = attached.length ? attached : focus;
      named = 'context';
    }
  } else if (LAST.test(text) && !/\b(last|latest) (time|reply|message)\b/i.test(text)) {
    const among = drafts.length ? drafts : onPage;
    targets = among.slice(-1);
    named = targets.length ? 'words' : 'none';
  } else if (placeInView) {
    // "The second one" among drafts or chips: one of them, never which (u-ay7u): asked, or read.
    maybe = attached.length > 1 ? attached : drafts;
  } else if (layout && !attached.length && !(focus.length === 1 && !isMc(focus[0]))) {
    // Part labels with no question named ("merge (b) and (c)"): the long question in focus (the
    // branch below), else the one selected on the page, else which long question is asked
    // (k-0970 follow-up). An MC has no (a), (b): its focus gives way to the long question selected.
    const longs = items.filter((i) => i.kind !== 'mc' && !i.empty).map((i) => i.no);
    const hint = ctx.hint !== undefined && longs.includes(ctx.hint) ? ctx.hint : undefined;
    if (hint !== undefined) {
      targets = [hint];
      named = 'context';
    } else maybe = focus.some((n) => longs.includes(n)) ? focus.filter((n) => longs.includes(n)) : longs;
  } else {
    // "it", "this one" (`THIS`), or nothing named: what is attached, else the chat's focus.
    if (attached.length) {
      targets = attached;
      named = 'context';
    } else if (focus.length === 1) {
      targets = focus;
      named = 'context';
    } else maybe = focus.length ? focus : ctx.hint !== undefined && onPage.includes(ctx.hint) ? [ctx.hint] : [];
  }

  const one = targets.length === 1;
  const sureTargets = !missing && !maybe.length && targets.length > 0 && (named === 'words' || (named === 'context' && one));
  /**
   * Candidates for a question back: what the words half-named, else what is in view (chips, focus,
   * the page selection, the drafts), else a short paper's every question. Never an empty "which?"
   * when the page has something to offer (the export's dead end); on a long paper with nothing in
   * view the list is empty and the teacher is asked for a number.
   */
  const inView = uniq([...attached, ...focus, ...(ctx.hint !== undefined && onPage.includes(ctx.hint) ? [ctx.hint] : []), ...drafts]);
  const fallback = inView.length ? inView : onPage.length <= MAX_CHOICES ? onPage : [];
  const candidates = (maybe.length ? maybe : missing ? fallback : targets.length ? targets : fallback).slice(0, MAX_CHOICES);
  /** One button per reading of a bare "Q2" (mock 5): change it, answer about it, a new explanation (MC), one more like it. */
  const readingsOf = (n: number): NumPlan[] => [plan('change', [n]), plan('answer', [n]), ...(isMc(n) ? [plan('explanation', [n])] : []), plan('new', [], { like: n })];

  // ── what it asks for ──
  // A question picked as the reference for this message (u-e05m) is what "one more like this",
  // "another one" and "the same question, change the numbers" are about, not the draft the chat
  // wrote last or the question selected on the page. Those stay one tap away; and with one in view
  // and no word for a new question ("change the numbers"), the plan card asks before anything runs.
  if (ctx.refs && !attached.length && !nosEarly && !layout && !wording && !explainNew && !asks && !anotherPart && !THE_DRAFT.test(text)) {
    const another = wantsNew && (LIKE_THIS.test(text) || LIKE_MORE.test(text) || ((LIKE.test(text) || (ANOTHER.test(text) && !edits)) && !TOPIC.test(text)));
    if (another || asksNewFigures(textIn)) {
      const sure = wantsNew || !inView.length;
      // What "this" would have meant without it: one more like the question in view, or a change to it.
      const model = focus.length === 1 ? focus : inView.length === 1 ? inView : [];
      return reading(plan('new', []), [...model.map((n) => plan('new', [], { like: n })), ...inView.map((n) => plan('change', [n]))].slice(0, MAX_CHOICES), sure, !sure);
    }
  }
  if (wording && !wantsNew) {
    if (sureTargets) return reading(plan('wording', targets), [plan(one ? 'change' : 'rewrite', targets)], true);
    return reading(undefined, candidates.map((n) => plan('wording', [n])), false);
  }
  if (explainNew) {
    const mc = targets.filter(isMc);
    if (sureTargets && mc.length === targets.length) return reading(plan('explanation', mc), [plan(one ? 'change' : 'rewrite', mc, { parts: ['explanation'] })], true);
    return reading(undefined, candidates.filter(isMc).map((n) => plan('explanation', [n])), false);
  }
  if (asks && !wantsNew) {
    if (sureTargets) return reading(plan('answer', targets), [plan(one ? 'change' : 'rewrite', targets)], true);
    return reading(undefined, candidates.map((n) => plan('answer', [n])), false);
  }
  // Words that write into the one empty question named ("draft Q5 on monopoly"): drafting into it.
  const empty = targets.length === 1 && !missing && items.find((i) => i.no === targets[0])?.empty;
  // "Draft a NEW long question about…" with an empty question only in view writes a new one (u-n9ez): its own number in the words drafts into it.
  if (empty && FILL.test(text) && !LIKE.test(text) && count === undefined && !(EXPLICIT_NEW.test(text) && named !== 'words')) return reading(plan('change', targets), [plan('new', [])], named === 'words');
  if (wantsNew) {
    // One more like a question named: a new one beside it.
    // A question in view only (not named in the words) is the model when "like" points at it
    // ("like this one", "仿照呢題") or the words name no topic of their own: "…on wage payment
    // methods. Like the explanation is just like profit sharing" (u-9cx5) is a new LQ, no model.
    const likeWords = named === 'words' ? LIKE.test(text) : LIKE_THIS.test(text) || (LIKE.test(text) && !TOPIC.test(text));
    const likeOne = targets.length === 1 && !missing && (likeWords || LIKE_MORE.test(text) || (ANOTHER.test(text) && !edits && !TOPIC.test(text)));
    if (likeOne) return reading(plan('new', [], { like: targets[0] }), [plan('change', targets)], named === 'words' || named === 'context');
    // Another of a question's parts on the question in view ("change option D into another wrong
    // answer distractor" with Q16 attached, k-0964): a change to it, never a new question.
    if (anotherPart && targets.length && !missing && !saysKind) return reading(plan(one ? 'change' : 'rewrite', targets), one ? [plan('answer', targets), plan('new', [], { like: targets[0] })] : [], sureTargets);
    // Working on one question (k-0964 A): a change to it unless the words say new in so many
    // words ("a new question", "write two MC", "再出一題"); with no edit verb, ask.
    if (!EXPLICIT_NEW.test(text) && targets.length === 1 && !missing && !saysKind) {
      if (edits) return reading(plan('change', targets), [plan('new', []), plan('answer', targets)], sureTargets);
      return reading(undefined, [plan('change', targets), plan('new', []), plan('answer', targets)], false);
    }
    // A change named on a question ("add a new option to Q3"): not new questions. The type the
    // words say only: on Paper 1 every new question is MC, which says nothing here (k-0964).
    if (edits && named === 'words' && targets.length && !count && !saysKind) return reading(plan(one ? 'change' : 'rewrite', targets), [plan('new', [])], false);
    // "The second one is too wordy" (drafts in view): about one of them, never a new question; which is asked or read (u-ay7u).
    if (placeInView && !EXPLICIT_NEW.test(text) && !LIKE.test(text) && !count) return reading(undefined, [...maybe.map((n) => plan('change', [n])), plan('new', [])], false);
    // "Two more like the first one": like which is not said (u-ay7u), so never sure.
    if (placeInView && LIKE.test(text)) return reading(plan('new', []), maybe.map((n) => plan('new', [], { like: n })), false);
    // A DRQ with a question of the paper named, not as its model (k-1029): the card first, since only the words go to the writer.
    if (drq && named === 'words' && targets.length) return reading(plan('new', []), targets.length === 1 ? [plan('new', [], { like: targets[0] }), plan('change', targets)] : [], false, true);
    // It may be a DRQ in other words (k-1037): the AI reads it, never a sure LQ.
    const maybeDrq = !drq && canPlanDrq(ctx) && type !== 'mc' && (MAYBE_DRQ.test(text) || (TWO_STRATEGIES.test(text) && type !== 'lq' && !MARKS_WORDS.test(text)));
    const asksNew = count !== undefined || (qkind !== undefined && !ctx.paper1 && !ctx.lqHint) || /\bnew\b|新題|新嘅題|新的題/i.test(text) || TOPIC.test(text);
    return reading(plan('new', []), targets.length === 1 ? [plan('new', [], { like: targets[0] }), plan('change', targets)] : [], asksNew && !missing && !maybeDrq);
  }
  if (edits) {
    // "The explanation of option D" (k-0964 D): its words or the explanation? The option's
    // words first, the other parts one tap away; asked on a card, nothing read or spent.
    if (sureTargets && one && parts.includes('options') && parts.includes('explanation') && OPTION_EXPLANATION.test(partText)) {
      const rest = parts.filter((p) => p !== 'options' && p !== 'explanation');
      return reading(
        plan('change', targets, { parts: ['options', ...rest] }),
        [withoutLetters(plan('change', targets, { parts: ['explanation', ...rest] })), plan('change', targets, { parts: ['options', 'explanation', ...rest] }), plan('answer', targets)],
        false,
        true,
      );
    }
    if (sureTargets) return reading(plan(one ? 'change' : 'rewrite', targets), one ? [plan('answer', targets), plan('new', [], { like: targets[0] })] : [], true);
    // An edit whose question can't be told: never new questions; ask which.
    return reading(undefined, [...candidates.map((n) => plan('change', [n])), ...(candidates.length > 1 && !missing ? [plan('rewrite', candidates)] : [])], false);
  }
  // No action named.
  // "Q2" on its own asks back with each reading; several named, the readings on them all.
  if (targets.length === 1 && !missing) return reading(undefined, readingsOf(targets[0]), false);
  if (targets.length > 1 && !missing) return reading(undefined, [plan('rewrite', targets), plan('answer', targets), ...targets.map((n) => plan('change', [n]))].slice(0, MAX_CHOICES), false);
  if (numbered.length && missing) return reading(undefined, candidates.map((n) => plan('change', [n])), false);
  // "The second one is too wordy": one of the drafts or chips in view, never which, never new (u-ay7u).
  if (placeInView) return reading(undefined, candidates.map((n) => plan('change', [n])), false);
  return reading(plan('new', []), candidates.length === 1 ? readingsOf(candidates[0]) : [], false);
}
