import { defineMessages, type Messages } from '@/i18n/catalogue';
import { DSE_STYLE_WORDS } from '../words';

/**
 * What the long-question style check found, in words (k-0837). The sentences are the dse-econ-wording
 * skill's (`LQ_WORDS`, `CMD_NAMES`), so a teacher reads the same advice in the editor and in their own
 * AI with the skill; `lqCheck.test.ts` compares them with the skill's answers in `lqCases.json` (in
 * 中文 the editor's interface terms differ by rule: "Paper 2" stays English). Each says what HKDSE
 * papers do, so the teacher can judge; none is a block. In words: `findingText.ts:lqFindingText`.
 */

const COMMAND_EN: Readonly<Record<string, string>> = {
  question_explain: 'a question + “Explain your answer.”',
  explain_whether: 'Explain whether …',
  question: 'a question',
  explain: 'Explain …',
  calculate: 'Calculate …',
  diagram_explain: 'With the aid of a diagram, explain …',
  indicate: 'Indicate … in Figure N',
  state: 'State …',
  explain_how: 'Explain how …',
  give: 'Give …',
  discuss: 'Discuss …',
  suggest: 'Suggest …',
  explain_why: 'Explain why …',
  justify: 'Justify …',
  explain_which: 'Explain which …',
  name: 'Name …',
  list: 'List …',
  agree: 'Do you agree?',
  evaluate: 'Evaluate …',
  draw: 'Draw … in Figure N',
  identify: 'Identify …',
  describe: 'Describe …',
  define: 'Define …',
};
const COMMAND_ZH: Readonly<Record<string, string>> = {
  question_explain: '問句＋「解釋你的答案。」',
  explain_whether: '解釋…是否／會否…',
  question: '問句',
  explain: '解釋…',
  calculate: '計算…',
  diagram_explain: '以圖輔助，解釋…',
  indicate: '在圖 N 標示…',
  state: '寫出…',
  explain_how: '解釋…如何…',
  give: '舉出…',
  discuss: '討論…',
  suggest: '提出…',
  explain_why: '解釋為什麼…',
  justify: '論證…',
  explain_which: '解釋哪…',
  name: '寫出…名稱',
  list: '列出…',
  agree: '你同意嗎？',
  evaluate: '評價…',
  draw: '在圖 N 畫出…',
  identify: '指出…',
  describe: '描述…',
  define: '寫出…的定義',
};

/** A command as a teacher reads it; "diagram_explain/explain_why" → "With the aid of a diagram, explain why …". */
function commandName(command: string, names: Readonly<Record<string, string>>, en: boolean): string {
  if (!command.includes('/')) return names[command] ?? command;
  const sub = names[command.split('/')[1]] ?? command;
  return en ? `With the aid of a diagram, ${sub.charAt(0).toLowerCase()}${sub.slice(1)}` : `以圖輔助，${sub}`;
}

export const LQ_STYLE_WORDS = {
  lqCommand: {
    en: (command: string) => commandName(command, COMMAND_EN, true),
    zh: (command: string) => commandName(command, COMMAND_ZH, false),
  },
  lqQuotes: {
    en: (side: string) => (side === 'zh' ? '「…」' : '‘…’'),
    zh: (side: string) => (side === 'zh' ? '「…」' : '‘…’'),
  },
  lqMarksMissing: {
    en: (label: string) => `Give the marks of every part, as HKDSE papers do: “(3 marks)”, “(1 mark)” (missing: ${label}).`,
    zh: (label: string) => `請如 HKDSE 試卷般列出每個分題的分數：「(3分)」（缺少：${label}）。`,
  },
  lqMarksTotal: {
    en: (sum: number, total: number) => `The marks of the parts add up to ${sum}, not the ${total} printed for the question.`,
    zh: (sum: number, total: number) => `各分題分數合共 ${sum} 分，與題目印出的 ${total} 分不符。`,
  },
  lqLabelOrder: {
    en: (labels: string) => `The parts should run (a), (b), (c) … and (i), (ii) … under a part, nothing skipped (${labels}).`,
    zh: (labels: string) => `分題應順序排列：(a)、(b)、(c)……，分題之下為 (i)、(ii)……，不可跳號（${labels}）。`,
  },
  lqNoCommand: {
    en: (label: string) => `Part ${label} has no instruction (Explain …, Calculate …, a question): every HKDSE part has one.`,
    zh: (label: string) => `分題 ${label} 沒有指示（解釋…、計算…、問句）：HKDSE 每個分題都有。`,
  },
  lqCommandMarks: {
    en: (label: string, command: string, low: number, high: number, median: number, marks: number) =>
      `Part ${label}: HKDSE parts that ask “${command}” carry ${low}–${high} marks (usually ${median}); this one has ${marks}.`,
    zh: (label: string, command: string, low: number, high: number, median: number, marks: number) =>
      `分題 ${label}：HKDSE 要求「${command}」的分題佔 ${low}–${high} 分（一般 ${median} 分）；此分題佔 ${marks} 分。`,
  },
  lqCountMarks: {
    en: (label: string, points: number, marks: number) => `Part ${label} asks for ${points} points but carries only ${marks}: HKDSE papers give at least 1 mark a point (about 2).`,
    zh: (label: string, points: number, marks: number) => `分題 ${label} 要求 ${points} 個要點，但只佔 ${marks} 分：HKDSE 每個要點最少 1 分（約 2 分）。`,
  },
  lqNever: {
    en: (example: string, side: string) => `“${example}” does not appear in HKDSE Paper 2 (${side}); use the paper's words: Explain …, Explain whether …, Discuss …, Evaluate ….`,
    // The editor keeps "Paper 2" in English (docs/design/ui-language.md); the skill's 中文 says 卷二.
    zh: (example: string, side: string) => `HKDSE Paper 2 不用「${example}」（${side}）；請用試卷的字眼：解釋…、解釋…是否…、討論…、評價…。`,
  },
  lqExplainCue: {
    en: (paper: string, example: string) => `Recent HKDSE papers end a question with “${paper}”, not “${example}”.`,
    zh: (paper: string, example: string) => `近年 HKDSE 試卷問句後寫「${paper}」，而非「${example}」。`,
  },
  lqQuotesText: {
    en: (quotes: string, side: string) => `HKDSE papers put a quoted claim in ${quotes} (${side}).`,
    zh: (quotes: string, side: string) => `HKDSE 試卷以 ${quotes} 標示引述的論述（${side}）。`,
  },
};

/** The long-question findings' words plus the MC check's (its rules that hold for any text run here too). */
export const LQ_STYLE_MESSAGES = defineMessages({ ...DSE_STYLE_WORDS, ...LQ_STYLE_WORDS });

export type LqStyleMessages = Messages<typeof LQ_STYLE_MESSAGES>;
