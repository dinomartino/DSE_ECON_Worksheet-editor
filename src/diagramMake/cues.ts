/**
 * The words that call for a diagram, read by code with no AI (k-0764 plan §1, choice 2a):
 * in a part's question, in its answer and marking points, and in a stem that points at a
 * figure. English and Hong Kong Chinese. Silence is no opinion: a cue only adds a job, and
 * the AI call that follows may still answer "nothing to draw".
 */

/**
 * The student is asked to draw, or to work on a figure: "with the aid of a diagram",
 * "illustrate", "draw", "indicate in Figure 2", "label the new equilibrium", 試以圖解釋,
 * 在圖中標示, 繪畫.
 */
const ASK_EN = [
  /\bwith the (?:aid|help) of (?:an? |the |appropriate |suitable |a suitable )?(?:diagrams?|graphs?|figures?|demand[- ]and[- ]supply diagrams?)\b/,
  /\bwith (?:an? )?(?:diagrams?|graphs?)\b/,
  /\b(?:draw|sketch|plot)\b/,
  /\billustrate\b[^.?!]{0,40}\b(?:diagrams?|graphs?|graphically)\b/,
  /\b(?:indicate|show|label|mark|shade|identify)\b[^.?!]{0,60}\b(?:in|on) (?:the |your |this )?(?:figure|fig\.|diagram|graph)\b/,
  /\b(?:in|on) (?:the |your )?(?:figure|fig\.|diagram|graph)\s*\d*\s*,?\s*(?:indicate|show|label|mark|shade)\b/,
];
const ASK_ZH = [
  /以圖|圖解|繪畫|繪製|繪圖|畫出|畫圖|作圖|在圖[中上內]|於圖[中上內]|在.{0,6}圖.{0,4}[中上]標示|標示|標出|陰影/,
  // "以一幅圖2輔助說明", "借助圖1", "利用圖2" (k-0764 live set); never "以下圖" / "以上圖", the figure below / above.
  /以(?![下上])[^，。；]{0,4}圖|借助[^，。；]{0,3}圖|利用[^，。；]{0,3}圖|輔以[^，。；]{0,3}圖/,
];

/** "with the aid of a diagram" without a figure of the question's own: the student draws the whole diagram. */
const DRAW_WHOLE_EN = /\bwith the (?:aid|help) of (?:an? |appropriate |suitable |a suitable )(?:diagrams?|graphs?)|\bwith (?:an? )?(?:diagrams?|graphs?)\b|\b(?:draw|sketch)\b|\billustrate\b[^.?!]{0,40}\b(?:diagrams?|graphs?|graphically)\b/;
const DRAW_WHOLE_ZH = /以圖|以一幅圖(?![\d一二三四五六七八九十])|圖解|繪畫|繪製|繪圖|畫出|畫圖|作圖/;

/** What an answer or marking point says about a drawing: shifts, a new equilibrium, shading, a figure. */
const ANSWER_EN = [
  /\bshift(?:s|ed|ing)?\b/,
  /\bnew equilibrium\b/,
  /\bshad(?:e|ed|ing)\b/,
  /\b(?:see|refer to|as shown in|shown in|in) (?:the |your )?(?:figure|diagram|graph)\b/,
  /\b(?:diagram|graph)\b/,
];
/** A curve named with its number, as a drawing names it: D1, S_2, SRAS1, MC_1 (case kept). */
const ANSWER_LABEL = /\b(?:D|S|AD|AS|SRAS|LRAS|MC|MR|Ms|Md|MSC|MSB|MPC|MPB|PPF|PPC|CPF)\s*_?\{?[\d₀-₉]\}?(?![\w.])/;
const ANSWER_ZH = [/右移|左移|上移|下移|向右移|向左移|向上移|向下移|移動|新均衡|陰影|見圖|如圖|圖示|曲線|圖表|圖中/];

/** A figure the stem or a part points at: "Figure 1 shows", "the diagram below", 下圖, 圖一. Not "a diagram" (the student's) nor a table. */
const FIGURE_REF_EN = [
  /\b(?:figure|fig\.)\s*\(?\d+[a-z]?\)?/i,
  /\b(?:figure|fig\.)\s+[A-Z]\b/,
  /\b(?:the|this) (?:following |above |below )?(?:figure|diagram|graph|chart)(?: below| above)?\b/i,
  /\b(?:figure|diagram|graph|chart) (?:below|above)\b/i,
];
const FIGURE_REF_ZH = [/圖\s*[一二三四五六七八九十\d]+|下圖|上圖|以下圖|以下的圖|附圖|下列圖|下面的圖|下表圖/];

/**
 * The question says not to draw ("without using a diagram", "no diagram is required", 毋須繪圖,
 * 不用畫圖): no drawing is made for it, whatever its answer's words (real mock papers, k-0764 step 3).
 */
const NO_DIAGRAM_EN =
  /\bwithout (?:using |drawing |the (?:aid|help|use) of )?(?:an? |any )?(?:diagrams?|graphs?)\b|\bno (?:diagrams?|graphs?) (?:is |are )?(?:required|needed)\b|\b(?:diagrams?|graphs?) (?:is |are )?not (?:required|needed)\b|\bdo not (?:draw|use) (?:an? |any )?(?:diagrams?|graphs?)\b/;
const NO_DIAGRAM_ZH = /(?:毋須|無須|無需|不須|不需|不用|不必|不得|切勿|不要)(?:使用|繪畫|繪製|繪|畫|用)?(?:任何)?(?:圖表|圖像|圖)|不使用(?:任何)?(?:圖表|圖)/;

/** The question says not to draw a diagram. */
export function refusesDiagram(text: string): boolean {
  return NO_DIAGRAM_EN.test(text.toLowerCase()) || NO_DIAGRAM_ZH.test(text);
}

/** Words that sit inside the ask but mean the student's own diagram ("the diagram you draw"). */
const OWN_DIAGRAM = /\b(?:the|your) (?:diagram|graph) (?:you|that you) (?:draw|have drawn|drew)\b/;
/**
 * The ask brings in a diagram of the student's own ("Illustrate the situation in a diagram.
 * Indicate the changes in the diagram."): a bare "the diagram" after it is that one, not a
 * printed figure (a real mock paper, k-0764 step 3). "the diagram below" or "Figure 2" still point.
 */
const OWN_INTRO = /\b(?:in|with|on|using|draw|sketch|plot) (?:an?|your own) (?:diagrams?|graphs?)\b|\bwith the (?:aid|help) of (?:an?|appropriate|suitable|a suitable) (?:diagrams?|graphs?)\b/;
const BARE_MENTION = /^(?:the|this) (?:diagram|graph)$/i;

const anyOf = (patterns: readonly RegExp[], text: string) => patterns.some((p) => p.test(text));

/** The question (part) asks the student to draw or to work on a figure. */
export function asksForDiagram(text: string): boolean {
  const lower = text.toLowerCase();
  return anyOf(ASK_EN, lower) || anyOf(ASK_ZH, text);
}

/** The ask is to draw a diagram of the student's own (no printed figure needed). */
export function asksToDrawWhole(text: string): boolean {
  const lower = text.toLowerCase();
  return DRAW_WHOLE_EN.test(lower) || DRAW_WHOLE_ZH.test(text);
}

/** The answer or a marking point describes a drawing. */
export function answerDescribesDrawing(text: string): boolean {
  return anyOf(ANSWER_EN, text.toLowerCase()) || ANSWER_LABEL.test(text) || anyOf(ANSWER_ZH, text);
}

/**
 * The first words that point at a printed figure, or null. "Figure 2" keeps its number so
 * two mentions of one figure make one; an unnumbered "the diagram below" is "".
 */
export function figureMention(text: string): { label: string; words: string } | null {
  if (OWN_DIAGRAM.test(text.toLowerCase())) return null;
  for (const p of FIGURE_REF_EN) {
    const m = p.exec(text);
    if (m && BARE_MENTION.test(m[0]) && OWN_INTRO.test(text.toLowerCase())) continue;
    if (m) {
      const num = /(?:figure|fig\.)\s*\(?(\d+[a-z]?|[A-Z])\)?/i.exec(m[0]);
      return { label: num ? `Figure ${num[1]}` : '', words: m[0] };
    }
  }
  for (const p of FIGURE_REF_ZH) {
    const m = p.exec(text);
    if (m) {
      const num = /圖\s*([一二三四五六七八九十\d]+)/.exec(m[0]);
      return { label: num ? `Figure ${zhNumber(num[1])}` : '', words: m[0] };
    }
  }
  return null;
}

const ZH_DIGITS: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
function zhNumber(s: string): string {
  if (/^\d+$/.test(s)) return s;
  if (s.length === 1) return String(ZH_DIGITS[s] ?? s);
  if (s.startsWith('十')) return String(10 + (ZH_DIGITS[s[1]] ?? 0));
  return s;
}

/** Diagram words or numbered curves in an answer: with no figure in the question, the answer is a drawing. */
const NAMES_EN = /\b(?:diagram|graph|figure)\b/;
const NAMES_ZH = /圖/;
export function answerNamesDiagram(text: string): boolean {
  return NAMES_EN.test(text.toLowerCase()) || NAMES_ZH.test(text) || ANSWER_LABEL.test(text);
}
