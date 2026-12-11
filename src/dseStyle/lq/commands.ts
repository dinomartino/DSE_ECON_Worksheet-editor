import type { StyleSide } from '../check';

/**
 * Reading a long question's instructions (k-0837): which command each sentence gives and how many
 * points it asks for. A port of the dse-econ-wording skill's `commands_of` / `count_words` (0.2.1),
 * pinned to it by `lqCases.json` (the skill's own answers, `lqCheck.test.ts`). The command ids are the
 * skill's measured ones (`lqStyle.json` → `commands`).
 *
 * Input is plain text per side with `**bold**`, as the MC check reads (`../check.ts`).
 */

/** Plain words: bold marks and sub/superscript marks dropped. */
export const plainOf = (s: string): string => s.replace(/\*\*/g, '').replace(/[_^]\{([^}]*)\}/g, '$1');

// An instruction may open with a lead-in clause ("With the aid of a diagram, explain …"); the command comes after it.
const LEAD_EN =
  /^(?:with the aid of|with reference to|in terms of|apart from|from the (?:viewpoint|perspective|point of view) of|based on|without using|using|under|given|according to|for each of|in each of|briefly)\b[^,]*,\s*/i;
const CUE_EN = /^(?:briefly\s+)?explain(?:\s+your\s+answers?)?\s*\.?$/i;
// (?!-): "State-owned …", "Name-brand …" are words of a sentence, not the commands State, Name.
const NO_HYPHEN = '(?![-\\u2010\\u2011])';
const CMD_EN: ReadonlyArray<readonly [string, RegExp]> = (
  [
    ['agree', '(?:do you agree|explain whether you agree)\\b'],
    ['explain_whether', '(?:briefly )?explain whether\\b'],
    ['explain_how', '(?:briefly )?explain how\\b'],
    ['explain_why', '(?:briefly )?explain why\\b'],
    ['explain_which', '(?:briefly )?explain which\\b'],
    ['explain', '(?:briefly )?explain\\b'],
    ['calculate', '(?:calculate|find|compute)\\b'],
    ['indicate', 'indicate\\b'],
    ['draw', '(?:draw|construct|sketch)\\b'],
    ['state', 'state\\b'],
    ['give', 'give\\b'],
    ['discuss', 'discuss\\b'],
    ['suggest', 'suggest\\b'],
    ['justify', '(?:justify|defend)\\b'],
    ['name', 'name\\b'],
    ['list', 'list\\b'],
    ['evaluate', 'evaluate\\b'],
    ['identify', 'identify\\b'],
    ['describe', 'describe\\b'],
    ['define', 'define\\b'],
  ] as const
).map(([id, p]) => [id, new RegExp(`^(?:${p})${NO_HYPHEN}`, 'i')] as const);
const ASK_EN = /^(?:what|which|how|why|who|whose|when|where|is|are|was|were|will|would|can|could|should|does|do|did|has|have|had|may|might)\b/i;

const LEAD_ZH = /^(?:以[^，,。？]*輔助|以[^，,。？]*為依據|依據[^，,。？]*|參考[^，,。？]*|根據[^，,。？]*|從[^，,。？]*角度|除了[^，,。？]*外|毋須[^，,。？]*|不(?:須|需)[^，,。？]*|就[^，,。？]*)[，,]\s*/;
const CUE_ZH = /^(?:試加以?解釋|(?:簡單)?解釋你的答案)[。.]?$/;
const CMD_ZH_SRC: ReadonlyArray<readonly [string, string]> = [
  ['agree', '你(?:是否)?同意'],
  ['explain_why', '(?:簡單)?解釋(?:為什麼|為甚麼|為何)'],
  ['explain_whether', '(?:簡單)?解釋[^。？]*?(?:是否|會否|能否|可否)'],
  ['explain_how', '(?:簡單)?解釋[^。？]*?如何'],
  ['explain_which', '(?:簡單)?解釋[^。？]*?哪'],
  ['explain', '(?:簡單)?解釋'],
  ['calculate', '(?:計算|找出)'],
  ['indicate', '在圖[^。？]*?標示'],
  ['draw', '在圖[^。？]*?(?:畫出|繪畫|繪出)'],
  ['name', '寫出[^。？]*?名稱'],
  ['define', '(?:寫出[^。？]*?定義|定義)'],
  ['state', '寫出'],
  ['give', '舉出'],
  ['identify', '指出'],
  ['discuss', '(?:討論|提出正反論點)'],
  ['suggest', '提出'],
  ['justify', '(?:論證|為[^。？]*?辯護)'],
  ['list', '列出'],
  ['evaluate', '評價'],
  ['describe', '描述'],
];
const CMD_ZH = CMD_ZH_SRC.map(([id, p]) => [id, new RegExp(`^(?:${p})`)] as const);
const CMD_ZH_ANYWHERE = CMD_ZH_SRC.filter(([id]) => id === 'indicate' || id === 'draw').map(([id, p]) => [id, new RegExp(p)] as const);

/** A quoted claim; it is no instruction and asks for no points. */
const QUOTED = /‘[^’]*’|“[^”]*”|「[^」]*」|(?<![A-Za-z])'[^'\n]{8,}'(?![A-Za-z])|"[^"\n]*"/g;

/** The sentences of a text, quoted claims replaced by "[claim]". */
export function instructions(text: string, side: StyleSide): string[] {
  const t = plainOf(text || '').replace(QUOTED, '[claim]').replace(/\n/g, ' ');
  const parts = side === 'zh' ? t.split(/(?<=[。？！?])/) : t.split(/(?<=[.?!])\s+/);
  return parts.map((x) => x.trim()).filter(Boolean);
}

/**
 * The command of each instruction in a text, in order ("diagram_explain", "question_explain", "calculate" …).
 * "? Explain your answer." after a question makes it "question_explain"; after another command it adds
 * nothing. `fine`: a diagram-aided explanation keeps its kind ("diagram_explain/explain_why"), for a guard.
 */
export function commandsOf(text: string, side: StyleSide, fine = false): string[] {
  const out: string[] = [];
  for (const sent of instructions(text, side)) {
    let core = sent.replace(/^\[claim\][\s.。]*/, '');
    let aided = false;
    if (side === 'zh') {
      core = core.replace(/^[（(]([^）)]*)[）)]\s*/, '$1');
      core = core.replace(/^試(?!加)/, ''); // 試解釋… / 試以圖解釋…: older papers
      if (/^以[^，,。？]*圖解釋/.test(core)) {
        // 以圖解釋… = 以圖輔助，解釋…
        core = core.slice(core.indexOf('圖解釋') + 1);
        aided = true;
      }
    }
    for (let i = 0; i < 3; i += 1) {
      const m = (side === 'zh' ? LEAD_ZH : LEAD_EN).exec(core);
      if (!m) break;
      aided = aided || (side === 'zh' ? /輔助/.test(m[0]) : /^with the aid of|^using/i.test(m[0]));
      core = core.slice(m[0].length);
    }
    if ((side === 'zh' ? CUE_ZH : CUE_EN).test(core)) {
      if (out.length && out[out.length - 1] === 'question') out[out.length - 1] = 'question_explain';
      continue;
    }
    let found: string | null = (side === 'zh' ? CMD_ZH : CMD_EN).find(([, rx]) => rx.test(core))?.[0] ?? null;
    // 「在圖 N 以 X 標示…」: the command word is not first.
    if (found === null && side === 'zh') found = CMD_ZH_ANYWHERE.find(([, rx]) => rx.test(core))?.[0] ?? null;
    if (found && found.startsWith('explain') && aided) found = fine ? `diagram_explain/${found}` : 'diagram_explain';
    if (found === null && /[?？]\s*$/.test(core) && (side === 'zh' || ASK_EN.test(core))) found = 'question';
    if (found) out.push(found);
  }
  return out;
}

// A count word asks for points only where it is the object of a command: "Give one reason", "State TWO
// features", "explain one advantage and one disadvantage"; 「舉出兩個原因及一項例子」「寫出該公司的兩項特點」.
// Elsewhere it is ordinary prose: "no one", "how one of the reasons …", 「為什麼一個國家……」.
const COUNT_VERB_EN = /\b(?:give|giving|state|name|list|identify|suggest|explain|describe|discuss|evaluate|define|justify|provide|outline|draw|indicate)\s+$/i;
const COUNT_AND_EN = /(?:\band|\bor|,)\s+$/i;
const COUNT_EN = /\b(one|two|three|four)\b(?![-‐‑])/gi;
// Older and never-used verbs too (試述, 簡述 …): a reword that replaces one must keep its count.
const COUNT_VERB_ZH = '(?:舉出|寫出|提出|指出|列出|列舉|說出|解釋|討論|描述|說明|評價|論證|試述|簡述|闡述|評述)';
const COUNT_ZH = /[一兩二三四](?=[項個種點])/g;
const ASK_ZH = /為什麼|為甚麼|為何|如何|是否|會否|能否|可否|哪/;

/** How many points each count word asks for. */
export const POINTS_EN: Readonly<Record<string, number>> = { one: 1, two: 2, three: 3, four: 4 };
export const POINTS_ZH: Readonly<Record<string, number>> = { 一: 1, 兩: 2, 二: 2, 三: 3, 四: 4 };

/**
 * The number of points a part asks for: ONE / TWO / THREE in capitals anywhere in an instruction; in lower
 * case only right after a command word ("Give one reason") or after "and" / "or" following such a count;
 * 中文 一項 / 兩個 … right after a command word (舉出兩個, 寫出另一項), after 及 / 和 / 、 following such a
 * count, or after 的 when nothing asks a question between the command and it (寫出該公司的兩項特點).
 * English words come back lower case ("one", "two"); 中文 as the numeral ("一", "兩").
 */
export function countWords(text: string, side: StyleSide): string[] {
  const out: string[] = [];
  for (const sent of instructions(text, side)) {
    let counted = false;
    if (side === 'zh') {
      for (const m of sent.matchAll(COUNT_ZH)) {
        const before = sent.slice(0, m.index);
        const verbs = [...before.matchAll(new RegExp(COUNT_VERB_ZH, 'g'))];
        const last = verbs[verbs.length - 1];
        const ok =
          new RegExp(`${COUNT_VERB_ZH}(?:另|其中)?$`).test(before) ||
          (counted && /(?:及|和|與|或|、)$/.test(before)) ||
          (before.endsWith('的') && !!last && !ASK_ZH.test(before.slice((last.index ?? 0) + last[0].length)));
        if (ok) {
          out.push(m[0]);
          counted = true;
        }
      }
      continue;
    }
    for (const m of sent.matchAll(COUNT_EN)) {
      const before = sent.slice(0, m.index);
      const word = m[1];
      if (word === word.toUpperCase() || COUNT_VERB_EN.test(before) || (counted && COUNT_AND_EN.test(before))) {
        out.push(word.toLowerCase());
        counted = true;
      }
    }
  }
  return out;
}

/** The number of points a text asks for, summed. */
export const pointsAsked = (text: string, side: StyleSide): number =>
  countWords(text, side).reduce((n, w) => n + ((side === 'zh' ? POINTS_ZH : POINTS_EN)[w] ?? 0), 0);
