/**
 * One file holding Paper 1 and Paper 2 (u-wcy1): a school's whole mock exam printed into a
 * single PDF, each paper with its own cover ("ECONOMICS PAPER 2 Question-Answer Book"), and
 * often each paper's answers after it ("Paper 2 (Suggested Answers)"). The import offers such
 * a file as two papers. A file of both papers' answers stays whole: `matchAnswers` already
 * gives each paper its own section of it.
 *
 * Only a title that names the paper cuts: "Section A … Section B" in one test is one paper.
 * Pure; `examineFile` calls it once per file.
 */
import type { ReadPaste } from './index';
import { splitAnswers } from './answerFiles';
import { solve } from './solve';
import type { SourceLine } from './types';

export type PaperNumber = 1 | 2;

/** One paper of a bundle: its questions, and its answers when the file has them. */
export interface BundlePaper {
  paper: PaperNumber;
  questions: ReadPaste;
  /** Lines renumbered from 0; `offset`: the first answer line's index in the whole file. */
  answers?: ReadPaste & { offset: number };
  /** Pages of the file this paper covers (questions and answers). */
  pages: number;
}

// ---- titles ----

const NUMBER: Record<string, PaperNumber> = { '1': 1, '2': 2, i: 1, ii: 2, one: 1, two: 2, 一: 1, 二: 2 };
/**
 * "ECONOMICS PAPER 2", "PAPER 2 Name:", "2020-21 S6 Economics Mock Exam Paper 1",
 * "Paper 2 (Suggested Answers)", "Paper 1 (MC) (Suggested Answers)", 經濟 卷二. A few words
 * may come first (school, year, exam); little may follow.
 */
const PAPER_TITLE = /^(?:[^\s.。]+\s+){0,8}?paper\s*[-–:]?\s*(1|2|ii|i|one|two)\b(?![.\d])(.{0,40})$/i;
const PAPER_TITLE_ZH = /^.{0,24}?卷\s*([一二12])(?![\d一二三])(.{0,24})$/;
const ANSWER_WORD = /\b(?:answers?|keys?|marking\s+schemes?|mark\s+scheme|solutions?|explanations?)\b|答案|評卷參考|評分準則|題解/i;
const NOT_ANSWER = /question[-\s]+answer/i;

interface Title {
  line: number;
  paper: PaperNumber;
  answers: boolean;
}

/** Text as a running header repeats it on page after page: digits and spaces gone. */
const runKey = (raw: string) => raw.toLowerCase().replace(/[\d\s]+/g, '');

function titleOf(line: SourceLine): Omit<Title, 'line'> | undefined {
  const text = line.raw.replace(/\t/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text || text.length > 80 || line.labelInfo || /[.。;；]$/.test(text) || /^[a-z]/.test(text)) return undefined;
  // "Paper 1: 30% Paper 2: 70%" names both papers: a weighting, not a title.
  const named = new Set([...text.matchAll(/paper\s*[-–:]?\s*(1|2|ii|i)\b/gi)].map((m) => NUMBER[m[1].toLowerCase()]));
  if (named.size > 1) return undefined;
  const m = PAPER_TITLE.exec(text) ?? PAPER_TITLE_ZH.exec(text);
  if (!m) return undefined;
  const paper = NUMBER[m[1].toLowerCase()];
  if (!paper) return undefined;
  return { paper, answers: ANSWER_WORD.test(text) && !NOT_ANSWER.test(text) };
}

/** Page of each line: the reader's page, else counted from page breaks (pasted text). */
function pagesOf(lines: readonly SourceLine[]): number[] {
  let page = 1;
  return lines.map((l, k) => {
    if (l.page !== undefined) return l.page;
    if (k > 0 && l.pageBreak) page++;
    return page;
  });
}

/** Titles that open a part: running headers (the same text on three pages or more) never do. */
function titles(lines: readonly SourceLine[], pages: readonly number[]): Title[] {
  const seen = new Map<string, Set<number>>();
  for (const [k, line] of lines.entries()) {
    const key = runKey(line.raw);
    if (key) seen.set(key, (seen.get(key) ?? new Set()).add(pages[k]));
  }
  const out: Title[] = [];
  for (const [k, line] of lines.entries()) {
    const title = titleOf(line);
    if (title && (seen.get(runKey(line.raw))?.size ?? 0) < 3) out.push({ line: k, ...title });
  }
  // A cover's marks table ("Paper 2" over "Paper 1  Total"): the other paper named a line or
  // two away on the same page is a table's rows, not two titles.
  const near = (a: Title, b: Title) => a.paper !== b.paper && pages[a.line] === pages[b.line] && Math.abs(a.line - b.line) <= 3;
  return out.filter((t) => !out.some((u) => near(t, u)));
}

// ---- parts ----

interface Part {
  start: number;
  end: number;
  paper?: PaperNumber;
  answers: boolean;
}

const renumber = (part: readonly SourceLine[]) => part.map((l, k) => ({ ...l, i: k }));

/**
 * The file cut at each title that names another paper (or turns from questions to answers).
 * A cut on a cover page goes to the top of that page, so the cover's other lines go too.
 */
function parts(read: ReadPaste): Part[] {
  const { lines } = read;
  const pages = pagesOf(lines);
  const found = titles(lines, pages);
  if (!found.length) return [];
  const starts = new Set(solve(lines, { source: read.source }).outline.questions.map((q) => q.start));
  const out: Part[] = [{ start: 0, end: lines.length, answers: false }];
  for (const title of found) {
    const current = out[out.length - 1];
    const asked = [...starts].some((s) => s >= current.start && s < title.line);
    if (!asked && current.paper === undefined) {
      // A title above the part's first question names that part.
      current.paper = title.paper;
      current.answers = title.answers;
      continue;
    }
    if (current.paper === title.paper && current.answers === title.answers) continue;
    // Back to the top of the title's page, unless a question opens on it before the title.
    let cut = title.line;
    while (cut > current.start && pages[cut - 1] === pages[title.line] && !starts.has(cut - 1)) cut--;
    if (cut <= current.start || [...starts].some((s) => s >= cut && s < title.line)) cut = title.line;
    if (cut <= current.start) {
      current.paper = title.paper;
      current.answers = title.answers;
      continue;
    }
    current.end = cut;
    out.push({ start: cut, end: lines.length, paper: title.paper, answers: title.answers });
  }
  return out;
}

/** Numbered questions in some lines, and how many of them are MC. */
function asked(lines: readonly SourceLine[], source: ReadPaste['source']) {
  const questions = solve(renumber(lines), { source }).outline.questions.filter((q) => q.number !== undefined);
  return { count: questions.length, mc: questions.filter((q) => q.kind === 'mc' && q.options.length >= 3).length };
}

/**
 * An untitled first part is Paper 1 when it is mostly MC and Paper 2 when mostly written,
 * as the HKDSE papers are.
 */
function guessPaper(lines: readonly SourceLine[], source: ReadPaste['source']): PaperNumber | undefined {
  const { count, mc } = asked(lines, source);
  if (count < 3) return undefined;
  return mc >= count / 2 ? 1 : 2;
}

const pageCount = (lines: readonly SourceLine[]) => new Set(pagesOf(lines)).size;

/**
 * A question paper holding Paper 1 and Paper 2: the two papers in the order they first
 * appear, each with its answers. Undefined unless both papers have three numbered
 * questions or more.
 */
export function splitBundle(read: ReadPaste): [BundlePaper, BundlePaper] | undefined {
  const cut = parts(read);
  if (cut.length < 2) return undefined;
  const slice = (p: Part) => read.lines.slice(p.start, p.end);
  if (cut[0].paper === undefined) cut[0].paper = guessPaper(slice(cut[0]), read.source);
  const papers: PaperNumber[] = [];
  for (const p of cut) if (p.paper && !p.answers && !papers.includes(p.paper)) papers.push(p.paper);
  if (papers.length !== 2) return undefined;
  const out = papers.map((paper): BundlePaper | undefined => {
    const mine = cut.filter((p) => p.paper === paper);
    const asking = mine.filter((p) => !p.answers);
    const questionLines = asking.flatMap(slice);
    // Answers printed right after the paper's questions, without a title naming the paper.
    const own = splitAnswers({ lines: renumber(questionLines), source: read.source });
    const questions = own.answers ? own.questions.lines : questionLines;
    if (asked(questions, read.source).count < 3) return undefined;
    const answerLines = [...(own.answers ? questionLines.slice(own.answers.offset) : []), ...mine.filter((p) => p.answers).flatMap(slice)];
    const first = answerLines[0];
    return {
      paper,
      questions: { lines: renumber(questions), source: read.source },
      ...(first ? { answers: { lines: renumber(answerLines), source: read.source, offset: first.i } } : {}),
      pages: pageCount([...questionLines, ...answerLines]),
    };
  });
  return out[0] && out[1] ? [out[0], out[1]] : undefined;
}
