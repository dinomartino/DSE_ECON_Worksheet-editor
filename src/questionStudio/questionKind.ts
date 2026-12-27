import { toTraditional } from '@/translate/simplified';

/**
 * What "MC" means in a teacher's message (k-1137): in economics it is usually marginal cost, so
 * "P = MC" in a request for a long question must never make it a multiple-choice one. Each bare
 * "MC" is read by the words around it: a question ("an MC", "3 MCs", 「出一條 MC」, "turn it into
 * MC"), marginal cost ("P = MC", "the MC curve", 「MC 線」, 「邊際成本 (MC)」), or unclear, and then
 * the teacher is asked. "MCQ" and "multiple choice" are always the question.
 *
 * `spellOutCost` writes marginal cost out in full, so every other rule that looks for "MC"
 * (`plan/rules.ts`, `chat/intent.ts`, `sameQuestion.ts`) only ever finds the question.
 */

export type McSense = 'question' | 'cost' | 'unclear';

const MC = /(?<![A-Za-z0-9_])MC(?:s|['’]s)?(?![A-Za-z0-9_])/gi;

/** The other short names a cost diagram has: beside one of these, "MC" is a curve. */
const SYMBOL = String.raw`(?:MR|MB|AC|ATC|AVC|AFC|TC|TR|AR|TVC|TFC|MSC|MSB|MPC|MPB|MU|marginal\s+(?:revenue|benefits?)|average\s+(?:total\s+|variable\s+|fixed\s+)?(?:costs?|revenue)|total\s+(?:costs?|revenue)|price(?!\s+(?:elasticity|ceilings?|floors?|controls?|mechanism|discrimination))|邊際(?:收益|利益|私人|社會)[^\s，,。]{0,2}|平均(?:總|可變|固定)?成本|總成本|總收益|價格(?!彈性|上限|下限|管制|歧視)|P)(?![A-Za-z0-9])`;
const JOIN = String.raw`\s*(?:,|、|&|\/|-|\band\b|\bor\b|\bvs\.?|\bversus\b|\bwith\b|\bto\b|和|同|與|及|跟|對|或)\s*`;
const ZH_ADVERB = '(?:會|都|也|亦|又|將|同時|一齊|正在|持續|不斷|先|再|就|同樣|嘅|的|隨|隨着|產量|逐漸)*';
const MODAL = String.raw`(?:\s+(?:both|also|then|first|always|usually|will|would|should|must|may|might|can|could|does|doesn['’]?t|do|don['’]?t|to|not|only|eventually|keeps?|starts?))*`;

/** After it: sure to be marginal cost, whatever comes before. */
const COST_AFTER_SURE = new RegExp(
  [
    String.raw`^\s*(?:=|≠|<|>|≤|≥|≈|\+|×|÷|−)`,
    String.raw`^\s*(?:curves?|lines?|schedules?|functions?|columns?|row|slopes?|shifts?)\b`,
    String.raw`^\s*(?:曲線|線|函數|欄|斜率)`,
    String.raw`^\s*[(（]\s*(?:marginal\s+cost|邊際成本)`,
    String.raw`^\s*(?:,\s*)?(?:即係|即是|即|i\.e\.|meaning)\s*(?:marginal\s+cost|邊際成本)`,
    String.raw`^\s+of\s+(?:HK)?\$?\s*\d+(?!\s*-?\s*marks?)`,
    // "MC, MR and AR", 「MC 同 AR」: named in a row with other curves.
    String.raw`^\s*(?:,|、|&|\/|\band\b|和|同|與|及)\s*(?:MR|MB|AC|ATC|AVC|AFC|TC|TR|AR|TVC|TFC|MSC|MSB|MPC|MPB|MU)(?![A-Za-z0-9])`,
  ].join('|'),
  'i',
);
/** Before it: the same. */
const COST_BEFORE_SURE = new RegExp(
  [
    String.raw`(?:=|≠|<|>|≤|≥|≈|\+|×|÷|−)\s*(?:the\s+)?$`,
    String.raw`(?:marginal\s+costs?|邊際成本)\s*[(（]\s*$`,
    String.raw`\b(?:equals?|equal\s+to|equalling|intersects?|cuts?|crosses|exceeds?|greater\s+than|less\s+than|(?:higher|lower)\s+than|above|below)\s+(?:the\s+|its\s+)?$`,
    '(?:等於|大於|小於|高於|低於|相等於|多於|少於)\\s*$',
  ].join('|'),
  'i',
);
/** After it: what a cost does, once no count or "this" said it is a question. */
const COST_AFTER = new RegExp(
  [
    `^${MODAL}` +
      String.raw`\s+(?:rises?|rising|rose|falls?|falling|fell|increases?|increasing|increased|decreases?|decreasing|decreased|drops?|dropping|goes\s+(?:up|down)|going\s+(?:up|down)|equals?|intersects?|cuts?|crosses|exceeds?|changes?|changing|slopes|remains?|stays?|varies)\b`,
    String.raw`^\s+(?:is|are|was|be|being|becomes?)\s+(?:both\s+|always\s+|also\s+)?(?:constant|rising|falling|increasing|decreasing|zero|positive|upward|equal|above|below|greater|less|higher|lower|high|low|fixed|horizontal|the\s+(?:same|supply|cost)|(?:HK)?\$?\s*\d)`,
    String.raw`^\s+(?:pricing|per\s+unit|at\s+(?:output|each|every|the\s+\w+\s+unit|Q))\b`,
    String.raw`^\s+(?:of|for)\s+(?:the\s+|a\s+|an\s+|each\s+|every\s+)?(?:\w+\s+)?(?:producing|production|output|units?|goods?|firms?|producers?|sellers?|monopol\w*|factory|labour)\b`,
    `^${JOIN}(?:the\\s+|its\\s+)?${SYMBOL}`,
    `^\\s*${ZH_ADVERB}\\s*(?:上升|下降|下跌|上移|下移|遞增|遞減|不變|固定|等於|大於|小於|高於|低於|相等|轉變|變動|變化|向上|向下|升|跌|定價|係\\s*\\$?\\d|是\\s*\\$?\\d)`,
    // 「MC 增加」 is a cost; 「MC 增加難度」 is a change to a question.
    `^\\s*${ZH_ADVERB}\\s*(?:增加|減少|改變)(?!\\s*(?:難度|選項|題|字|情境|考|圖|表|數字|答案|陳述|一|\\d))`,
  ].join('|'),
  'i',
);
/** Before it: what one says of a cost, or a topic ("about MC", 「關於 MC」). */
const COST_BEFORE = new RegExp(
  [
    String.raw`(?<![A-Za-z0-9])${SYMBOL}${JOIN}(?:the\s+|its\s+|both\s+)?$`,
    String.raw`\b(?:about|on|understanding|concepts?\s+of|definition\s+of|meaning\s+of|value\s+of|level\s+of|role\s+of|law\s+of|behaviou?r\s+of|between|testing|tests?|covering|using|where|when|if|because|since|why|how|that|what|whether|as\s+long\s+as|until)\s+(?:the\s+)?$`,
    String.raw`\b(?:increases?|decreases?|rises?|falls?|changes?|drops?|shifts?|reductions?|movements?|differences?)\s+(?:in|of)\s+(?:the\s+|its\s+)?$`,
    String.raw`\b(?:constant|rising|increasing|falling|decreasing|diminishing|higher|lower|high|low|zero|positive|private|social|external|own|its|their|short-run|long-run|upward[- ]sloping|(?:firm|producer|monopolist|seller|company|factory|shop|farmer|plant)s?['’]s?)\s+$`,
    String.raw`\bwith\s+(?:different|the\s+same|equal|identical)\s+$`,
    String.raw`\b(?:define|calculate|compute|derive|draw|label|plot|sketch|find|explain|compare|interpret)\s+(?:the\s+)?$`,
    '(?:關於|有關|講|考核|考|測試|計算|計|解釋|定義|畫|標示|比較|利用|當|若|如果|因為|因|由於|為何|為什麼|為甚麼|點解|概念|廠商(?:的|嘅)|企業(?:的|嘅)|公司(?:的|嘅)|令|使)\\s*$',
    '(?:社會|私人|外部|固定|遞增|遞減|上升|較高|較低|更高|更低)(?:的|嘅)?\\s*$',
  ].join('|'),
  'i',
);

const TYPE_AFTER = String.raw`(?:LQs?|long[- ]questions?|structured\s+questions?|DRQs?|data[- ]response|長題|資料回應)`;
/** After it: a question's own words ("MC question", 「MC 題」), or another type of question. */
const QUESTION_AFTER = new RegExp(
  [
    String.raw`^\s*-?\s*(?:questions?|q|items?|formats?|form|style|types?|sections?|papers?|options?|stems?|versions?|quiz|quizzes|drafts?|exercises?)\b`,
    '^\\s*(?:試題|題|卷|選項|形式|格式|版本|部分|練習|測驗)',
    `^\\s*(?:,|、|/|&|\\band\\b|\\bor\\b|\\bnot\\b|和|同|與|及|或|定|還是|定係)\\s*(?:an?\\s+|\\d+\\s*|one\\s+|two\\s+|three\\s+)?(?:[條題道]\\s*)?${TYPE_AFTER}`,
  ].join('|'),
  'i',
);
/** Before it: a count, "this", "another", a level: one or more questions. "The MC" may be either. */
const COUNTED = String.raw`(?:an?|one|two|three|four|five|six|seven|eight|nine|ten|some|several|few|more|another|new|extra|other|this|these|those|my|your|first|second|third|fourth|fifth|last|latest|next|1st|2nd|3rd|\d+th|similar|easy|easier|simple|simpler|hard|harder|tough|tougher|difficult|challenging|bilingual|short|DSE|HKDSE|DSE-style|HKDSE-style|single|quick)`;
const NUMBER = String.raw`(?<![$=.\d]\s*)\b\d{1,2}`;
const QUESTION_BEFORE = new RegExp(
  [
    String.raw`(?:\b${COUNTED}|${NUMBER})\s*$`,
    // "a 2-mark MC", "3 elasticity MC", "an easy monopoly MC": words between that lead nowhere else.
    String.raw`(?:\b(?:an?|another|one|two|three|four|five|six|seven|eight|nine|ten|some|several|more|new)|${NUMBER})\s+(?:(?!(?:about|on|of|for|with|where|when|that|which|whose|is|are|to|and|or|but|not|the|its|their|questions?|lqs?|drqs?|long|using|testing|like|from|in|at|if|how|why|explain\w*|show\w*|includ\w*|contain\w*|has|have|having|asking|comparing|constant|rising|increasing|falling|decreasing|higher|lower|high|low|zero|positive|private|social|external|marginal|price)\b)[a-z0-9-]+\s+){1,3}$`,
    String.raw`[條題道份]\s*(?:更|較|比較)?\s*(?:[新淺深難易]|簡單|容易|類似|相似)*(?:啲|些|一點|少少)?(?:的|嘅)?\s*$`,
    // 「三條關於稅項嘅 MC」: counted, with its topic between.
    String.raw`(?:[0-9一二兩三四五六七八九十幾多]|呢|這|那|嗰)\s*[條題道][^條題道，,。；;：:=]{1,14}(?:的|嘅)\s*$`,
    '(?:呢|這|那|嗰|啲|些|幾|新|多)\\s*$',
  ].join('|'),
  'i',
);
/** A verb of asking straight before it ("write MC on tax", 「出 MC」), or the type it should become. */
const QUESTION_ASKED = new RegExp(
  [
    String.raw`\b(?:write|give\s+me|generate|create|draft|make|set|need|want|produce|prepare|design|add|do|prefer)\s+(?:me\s+)?$`,
    String.raw`\b(?:into|as|become|in|to)\s+$`,
    String.raw`\b(?:not|no|instead\s+of|rather\s+than|like|from)\s+$`,
    '(?:出|擬|寫|擬寫|設計|設|作|整|做|要|想要|加|生成|轉|成|為|改|不要|唔要|唔係|不是|而非)\\s*$',
    String.raw`\bquestions?\s*[(:]\s*$`,
    `${TYPE_AFTER}\\s*(?:,|、|/|&|\\band\\b|\\bor\\b|\\bnot\\b|和|同|與|及|或|定|還是|定係)\\s*$`,
  ].join('|'),
  'i',
);
/** "MC on price ceilings", "MC: tariffs", 「MC 關於稅」: the message opens with the type. */
const QUESTION_OPENS = /^\s*(?:[:：,，]|(?:on|about|testing|關於|有關)(?![A-Za-z]))/i;
/** "Three on tariffs, MC": the type as a label at the end. */
const LABEL_BEFORE = /[,，;；]\s*$/;
const LABEL_AFTER = /^\s*(?:please|pls|唔該)?\s*[.!。！]?\s*$/i;

function senseAt(text: string, start: number, end: number): McSense {
  const before = text.slice(0, start);
  const after = text.slice(end);
  if (COST_AFTER_SURE.test(after) || COST_BEFORE_SURE.test(before)) return 'cost';
  if (QUESTION_AFTER.test(after) || QUESTION_BEFORE.test(before)) return 'question';
  if (COST_AFTER.test(after) || COST_BEFORE.test(before)) return 'cost';
  if (QUESTION_ASKED.test(before) || (before.trim() === '' && QUESTION_OPENS.test(after)) || (LABEL_BEFORE.test(before) && LABEL_AFTER.test(after))) return 'question';
  return 'unclear';
}

/** Every bare "MC" of a message, in order, with what it means. */
export function mcSenses(text: string): McSense[] {
  return [...text.matchAll(MC)].map((m) => senseAt(text, m.index, m.index + m[0].length));
}

/** The message with every "MC" that means marginal cost written out, so what is left names a question. */
export function spellOutCost(text: string): string {
  return text.replace(MC, (word: string, at: number) => (senseAt(text, at, at + word.length) === 'cost' ? 'marginal cost' : word));
}

// ── the type of question a message names ─────────────────────────────────

export type NamedKind = 'mc' | 'lq';

export interface KindRead {
  /** The one type the message asks for; undefined when it names none, or two. */
  kind?: NamedKind;
  /** It asks for both ("3 MC and 2 LQs"). */
  both?: true;
  /** A bare "MC" that may be the question or marginal cost, and no type named: ask. */
  unclear?: true;
  /** The type a question is to be turned into ("turn it into an LQ", 「改成 MC」). */
  into?: NamedKind;
}

const MC_NAME = /(?<![A-Za-z0-9_])MCQ(?:s|['’]s)?(?![A-Za-z0-9_])|multiple[- ]choice|多項選擇|選擇題/gi;
/** A long question by any of its names; a DRQ is one (`plan/rules.ts` reads which). */
const LQ_NAME =
  /(?<![A-Za-z0-9_])(?:LQs?|DRQs?)(?![A-Za-z0-9_])|\blong[- ]q(?:s|ns?|ues|uestions?)?\b(?!\s+stem)|\bstructured[- ]questions?\b|\bdata[- ]?(?:response|based) (?:questions?|q)\b|長題|長答題|長問題|結構(?:式)?(?:題|問題)|問答題|資料回應|數據回應題|資料題/gi;

const FILLER = String.raw`(?:(?:an?|any|one|another|the|this|that|these|those|my|your|new|last|first|above|same|\d{1,2})\s+)*(?:呢|這|那|嗰|一|另)?\s*[條題道]?\s*`;
/** "Not an MC", "instead of MC", 「唔要 MC」. */
const NEGATED = new RegExp(String.raw`(?:\bnot\s+|\bno\s+|\binstead\s+of\s+|\brather\s+than\s+|\bdon['’]?t\s+(?:want|need|make|write|give|do)\s+(?:it\s+|me\s+|this\s+)?|(?:唔要|不要|唔係|不是|唔好(?:出|寫|做)?|而非|並非)\s*)${FILLER}$`, 'i');
/** "Like the MC", "based on this MC", 「根據呢條 MC」, "turn the MC into…": where it starts from, not what is wanted. */
const MODEL = new RegExp(String.raw`(?:\b(?:like|based\s+on|similar\s+to|modell?ed\s+on|same\s+as|from|turn|convert|change|switch|rewrite)\s+|(?:仿照|參考|根據|按照|似|像|跟|將|把)\s*)${FILLER}$`, 'i');
const INTO = new RegExp(String.raw`(?:\b(?:into|to|as|become)\s+|\bmake\s+(?:it|this\s+one|that\s+one|q\s*\d+|draft\s+\d+|(?:this|that)(?=\s+an?\s))\s+|(?:[改轉變換](?:第?[^，,。；;]{1,7}?)(?:做|成|為)|變成|改成|轉成|換成|整成|變做|改做|轉做|轉為|改為|變為|成為)\s*)(?:(?:an?|one|\d{1,2}|new|proper|full)\s+)*(?:一)?\s*[條題道]?\s*$`, 'i');
/** "In the MC section": where, not what. */
const PLACE_AFTER = /^\s*(?:section|part|paper|部分|部|卷)(?![A-Za-z])/i;

/** The message with the other type's names left out: "3 MC and 2 LQs" → "3 MC and 2" (to count each). */
export function readKindOnly(textIn: string, kind: NamedKind): string {
  const text = toTraditional(textIn.normalize('NFKC'));
  return kind === 'mc' ? text.replace(LQ_NAME, ' ') : spellOutCost(text).replace(MC, ' ').replace(MC_NAME, ' ');
}

/** The type of question a message asks for, read from its own words alone. */
export function readKind(textIn: string): KindRead {
  const text = toTraditional(textIn.normalize('NFKC'));
  const senses = [...text.matchAll(MC)].map((m) => ({ at: m.index, end: m.index + m[0].length, sense: senseAt(text, m.index, m.index + m[0].length) }));
  const named: Array<{ kind: NamedKind; at: number; end: number }> = [
    ...senses.filter((s) => s.sense === 'question').map(({ at, end }) => ({ kind: 'mc' as const, at, end })),
    ...[...text.matchAll(MC_NAME)].map((m) => ({ kind: 'mc' as const, at: m.index, end: m.index + m[0].length })),
    ...[...text.matchAll(LQ_NAME)].map((m) => ({ kind: 'lq' as const, at: m.index, end: m.index + m[0].length })),
  ].sort((a, b) => a.at - b.at);
  const other = (k: NamedKind): NamedKind => (k === 'mc' ? 'lq' : 'mc');
  const one = (list: typeof named): NamedKind | undefined => (list.length && list.every((n) => n.kind === list[0].kind) ? list[0].kind : undefined);

  const negated = named.filter((n) => NEGATED.test(text.slice(0, n.at)));
  const meant = named.filter((n) => !negated.includes(n));
  const into = one(meant.filter((n) => INTO.test(text.slice(0, n.at))));
  if (into) return { kind: into, into };
  const wanted = meant.filter((n) => !MODEL.test(text.slice(0, n.at)) && !PLACE_AFTER.test(text.slice(n.end)));
  const list = wanted.length ? wanted : meant;
  const kind = one(list);
  if (kind) return { kind };
  if (list.length) return { both: true };
  const ruledOut = one(negated);
  if (ruledOut) return { kind: other(ruledOut) };
  return senses.some((s) => s.sense === 'unclear') ? { unclear: true } : {};
}
