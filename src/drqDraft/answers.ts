import { DRQ_NOTE_MESSAGES as M } from './messages';
import { say } from './say';
import type { BiDraft } from './types';
import type { Side } from '@/model/textSlots';

/**
 * Whether a marking scheme answers the question asked (k-0830, from k-1024's lessons): rules
 * on the words, free, no AI. They catch a key that leaves out what the question names (the
 * long run, a diagram, TWO reasons, a figure to work out, social beside private cost); they
 * can't tell good economics from bad, which stays the teacher's to read. Tuned on the live
 * bank's HKEAA questions and keys, which should pass: a key for a plain AD shift never says
 * "short run", so nothing asks for that.
 */

/** Said of a place: "(b) asks for a diagram; the key has none". */
type Finding = { readonly en: (w: string) => string; readonly zh: (w: string) => string };

interface Rule {
  /** What the question asks for. */
  asks: Record<Side, RegExp>;
  /** What a key that answers it must say. */
  needs: Record<Side, RegExp>;
  /** A question that names it only to rule it out. */
  not?: Record<Side, RegExp>;
  detail: Finding;
  /** HKEAA's own keys sometimes do without: amber. */
  soft?: true;
}

const RULES: Rule[] = [
  {
    asks: { en: /\blong[- ](?:run|term)\b/i, zh: /長期|長遠/ },
    needs: { en: /\blong[- ](?:run|term)\b|\bLRAS\b|potential output|full[- ]employment|productive capacity/i, zh: /長期|長遠|LRAS|潛在產出|充分就業|生產(?:能力|潛力)/ },
    detail: M.answerLongRun,
  },
  {
    // "a supply-demand diagram", "the same diagram"; not "the diagram in Source B".
    asks: { en: /\b(?:a|an|one|your|the same)\s+(?:[\w-]+\s+){0,4}diagram\b|\b(?:draw|sketch)\b/i, zh: /(?:以|用|附|借助)[^，。；]{0,10}圖[^，。；]{0,3}(?:輔助|說明|解釋|顯示|表示)|繪[畫製出]|畫出|圖解/ },
    not: { en: /\bwithout\b[^,.;]{0,20}\bdiagram/i, zh: /(?:毋須|無須|無需|毋需|不用|不必)[^，。；]{0,8}圖/ },
    needs: { en: /\bdiagram|\bgraph|\bcurves?\b|\bshifts?\b/i, zh: /圖|曲線|向[左右上下]移/ },
    detail: M.answerDiagram,
  },
  {
    asks: { en: /\bcalculate\b|\bwork out\b/i, zh: /(?:^|[\s，。；、])試?(?:計算|求出)/ }, // 「以港元計算」 is "in terms of HK$"
    needs: { en: /\d/, zh: /\d/ },
    detail: M.answerCalculation,
  },
  {
    // Efficiency judged through an externality; naming one ("State one external cost") needs no comparison.
    asks: {
      en: /(?=[\s\S]*\bexternal(?:it| cost| benefit))(?=[\s\S]*(?:efficien|optimal|deadweight))/i,
      zh: /(?=[\s\S]*(?:界外影響|外部(?:成本|效益|利益|得益|性|效應)))(?=[\s\S]*(?:效率|最適|最優|無謂損失))/,
    },
    needs: {
      en: /(?=[\s\S]*(?:\bsocial (?:cost|benefit)|\bM?S[CB]\b|\bsocial\b))(?=[\s\S]*(?:\bprivate|\bM?P[CB]\b))/i,
      zh: /(?=[\s\S]*(?:社會|M?S[CB]))(?=[\s\S]*(?:私人|M?P[CB]))/,
    },
    detail: M.answerExternality,
    soft: true,
  },
];

const COUNT: Record<string, number> = { two: 2, three: 3, four: 4, 兩: 2, 二: 2, 三: 3, 四: 4 };
const EN_NOUN = 'reasons|effects|factors|ways|measures|costs|benefits|advantages|disadvantages|arguments|examples|functions|features|differences|impacts|consequences|policies|suggestions';
/** "TWO possible reasons"; not "the two effects", which are already named. */
const EN_COUNT = new RegExp(String.raw`(?<!\bthe\s)(?<!\bthese\s)(?<!\bthose\s)\b(two|three|four)\s+(?:[a-z-]+\s+){0,2}(?:${EN_NOUN})\b`, 'i');
const ZH_COUNT = /(?<![這該上述以下])(兩|二|三|四)(?:個|項|種|點)[^，。；]{0,6}(?:原因|理由|影響|因素|方法|措施|成本|效益|利益|好處|壞處|優點|缺點|論點|例子|功能|特徵|特點|分別|後果|政策|建議)/;

/** How many separate things the question asks for (0 = it names no number). */
export function askedCount(question: BiDraft): number {
  const word = EN_COUNT.exec(question.en)?.[1] ?? ZH_COUNT.exec(question.zh)?.[1];
  return word ? COUNT[word.toLowerCase()] : 0;
}

export interface AnswerLeaf {
  /** The words the student reads, the shared lead-in included. */
  question: BiDraft;
  /** Everything the key says. */
  key: readonly BiDraft[];
  /** How many separate points the key credits; undefined where points are not counted (the essay). */
  points?: number;
}

export interface AnswerProblem {
  /** After its place: "asks for a diagram; the key has none". */
  detail: string;
  /** The whole finding with its place, in both languages. */
  at(where: string): BiDraft;
  severity: 'warn' | 'check';
}

const problem = (at: AnswerProblem['at'], severity: AnswerProblem['severity']): AnswerProblem => ({ detail: at('').en.trim(), at, severity });

/** What the key leaves out of what the question asks. */
export function answerProblems(leaf: AnswerLeaf, sides: readonly Side[]): AnswerProblem[] {
  const out: AnswerProblem[] = [];
  const keyOf = (s: Side) => leaf.key.map((t) => t[s]).join('\n');
  if (!sides.some((s) => keyOf(s).trim())) return out; // no key at all is its own finding
  for (const rule of RULES) {
    const asked = (s: Side) => rule.asks[s].test(leaf.question[s]) && !rule.not?.[s].test(leaf.question[s]);
    if (sides.some((s) => asked(s) && !rule.needs[s].test(keyOf(s)))) out.push(problem((w) => say(rule.detail, w), rule.soft ? 'check' : 'warn'));
  }
  const asked = askedCount(leaf.question);
  if (leaf.points !== undefined && asked > leaf.points) {
    const { points } = leaf;
    out.push(problem((w) => say(M.answerCount, w, asked, points), 'warn'));
  }
  return out;
}

// ---- does the key use what the part says it needs ----

const STOP = new Set(['the', 'and', 'for', 'has', 'had', 'was', 'are', 'but', 'not', 'may', 'can', 'all', 'any', 'how', 'who', 'its', 'our', 'out', 'per', 'one', 'two', 'you', 'his', 'her', 'she', 'yes', 'make', 'that', 'this', 'with', 'from', 'have', 'been', 'were', 'will', 'would', 'than', 'their', 'they', 'said', 'says', 'more', 'most', 'some', 'source', 'which', 'while', 'when', 'into', 'over', 'also', 'could', 'should', 'average', 'because', 'very', 'many', 'each', 'other']);
/** Content words, cut to a rough stem: "restaurants raised prices" ~ "price raises". */
const stems = (text: string): string[] => [...new Set((text.toLowerCase().match(/[a-z]{3,}/g) ?? []).filter((w) => !STOP.has(w)).map((w) => w.slice(0, 5)))];
const pairs = (text: string): string[] => {
  const runs = text.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
  return [...new Set(runs.flatMap((r) => Array.from({ length: r.length - 1 }, (_, i) => r.slice(i, i + 2))))];
};

/** Whether the key takes up the words needed: a quarter of their content words, on either side printed. */
export function takesUp(needed: BiDraft, key: readonly BiDraft[]): boolean {
  const shares = (['en', 'zh'] as const).flatMap((s) => {
    const read = s === 'en' ? stems : pairs;
    const want = read(needed[s]);
    if (!want.length) return [];
    const have = new Set(read(key.map((t) => t[s]).join('\n')));
    return [want.filter((w) => have.has(w)).length / want.length];
  });
  return shares.length === 0 || shares.some((n) => n >= 0.25);
}

const squash = (text: string): string => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}%$.]/gu, '').replace(/\.(?!\d)/g, '');

/** Whether the source prints these words, spaces and punctuation aside, on any side that has them. */
export const printsWords = (needed: BiDraft, source: readonly BiDraft[]): boolean =>
  (['en', 'zh'] as const).some((s) => squash(needed[s]) !== '' && squash(source.map((t) => t[s]).join(' ')).includes(squash(needed[s])));
