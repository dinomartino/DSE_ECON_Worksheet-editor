import type { Glossary } from '@/glossary/types';
import { enTokens, zhChars } from '@/questionStudio/nearCopy';

/**
 * Which words of a text are not an article's own (k-1038, u-7b8u): "the unemployment rate rose to
 * 3.9% in the third quarter" can hardly be said another way, so matching an article there is no
 * copying. Left out: figures, names, EDB terms of two words (two 中文 characters) or more, and the
 * linking and statistical words below. What is left is what the journalist chose.
 */

const words = (list: string): ReadonlySet<string> => new Set(list.trim().split(/\s+/));

const LINKING = words(`a an the of in on at to for from by with and or as is are was were be been it its this that these
  those than then which while whereas also both respectively over under into per`);

const STATISTICAL = words(`rose rise risen rising increased increase increases fell fall fallen decreased decrease declined
  decline grew grow growth expanded expansion contracted edged picked went up down higher lower slightly further faster
  slower same compared comparison preceding previous earlier later year years quarter quarters month months half first
  second third fourth full whole period review round forecast forecasts figure figures rate rates level total overall
  combined headline underlying revised provisional latest seasonally adjusted real nominal terms term average median
  monthly annual percent percentage point points cent million billion thousand hk us january february march april may june
  july august september october november december q1 q2 q3 q4 excluding including between`);

const STATISTICAL_ZH = `按年 按季 同比 上升 下跌 下降 增加 減少 增長 上調 下調 升幅 跌幅 增幅 加幅 減幅 實質 名義 整體 基本 經季節性調整
  季節性調整 季度 季 上半年 下半年 全年 首三季 第一 第二 第三 第四 較 比 至 由 為 達 及 和 的 在 於 與 而 則 同期 去年 今年 明年 上月
  百分點 百分之 個 元 港幣 港元 億 萬 千 百 年 月 日 分別 預測 最新 修訂 合計 總 約 近 逾 每月 平均 中位數`.split(/\s+/);

/** EDB terms: English by first word, 中文 as characters. The teacher's own terms are not EDB's. */
interface Terms {
  en: Map<string, string[][]>;
  zh: string[];
}
const read = new WeakMap<Glossary, Terms>();

function termsOf(glossary: Glossary): Terms {
  const known = read.get(glossary);
  if (known) return known;
  const en = new Map<string, string[][]>();
  const zh = new Set<string>();
  for (const entry of glossary.entries) {
    if (entry.custom) continue;
    for (const form of entry.enForms) {
      const term = enTokens(form);
      if (term.length > 1) en.set(term[0], [...(en.get(term[0]) ?? []), term]);
    }
    for (const sense of entry.senses) for (const rank of sense.ranks) for (const form of rank) if (zhChars(form).length > 1) zh.add(zhChars(form));
  }
  const made = { en, zh: [...zh] };
  read.set(glossary, made);
  return made;
}

/** Words with a capital inside a sentence. One also written small somewhere is no name: a headline capitalises every word. */
export function namesIn(texts: readonly string[]): ReadonlySet<string> {
  const names = new Set<string>();
  const small = new Set<string>();
  for (const text of texts) {
    for (const [word] of text.matchAll(/(?<=[a-z0-9,;:]\s)[A-Z][A-Za-z'’-]+/g)) for (const token of enTokens(word.replace(/['’]s$/, ''))) names.add(token);
    for (const [word] of text.matchAll(/(?<![A-Za-z])[a-z]+/g)) small.add(word);
  }
  return new Set([...names].filter((name) => !small.has(name)));
}

/** For each English word of `tokens`: is it left out? With no glossary its terms count as own words, so the check is stricter. */
export function commonEn(tokens: readonly string[], names: ReadonlySet<string>, glossary: Glossary | null): boolean[] {
  const common = tokens.map((t) => t === '#' || LINKING.has(t) || STATISTICAL.has(t) || names.has(t));
  const terms = glossary && termsOf(glossary).en;
  tokens.forEach((first, i) => {
    for (const term of terms?.get(first) ?? []) if (term.every((t, j) => tokens[i + j] === t)) common.fill(true, i, i + term.length);
  });
  return common;
}

/** The same for each 中文 character. */
export function commonZh(chars: string, glossary: Glossary | null): boolean[] {
  const common = Array<boolean>(chars.length).fill(false);
  for (const term of [...STATISTICAL_ZH, ...(glossary ? termsOf(glossary).zh : [])]) {
    for (let at = chars.indexOf(term); at >= 0; at = chars.indexOf(term, at + 1)) common.fill(true, at, at + term.length);
  }
  return common;
}
