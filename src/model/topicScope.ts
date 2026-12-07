import { parsePatternTag } from './patterns';
import { derivedTags } from './tagSlots';
import { isSubTopicCode, isTopicCode, parentCode, stringTags, topicOf, TOPICS } from './topics';
import type { Question, Worksheet } from './types';

/**
 * A paper's topic scope (k-0689, u-pym3): which parts of the syllabus the paper is meant to
 * cover, so the checks and the coverage report measure it against what the teacher meant
 * rather than the whole syllabus.
 *
 * - **Stored per paper** as topic codes (`Worksheet.topicScope`): `C` = the whole topic,
 *   `C.ped` = one sub-topic (an EDB key point), the same codes questions are tagged with and
 *   the coverage skill's `--scope` reads. A paper set's papers each hold a copy, written
 *   together by Set details (`model/setDetails.ts`), like the school and date.
 * - **Absent = all topics.** Every older file, every new worksheet, every mock set. `All`
 *   clears the field. There is no empty scope stored: a stored `[]` reads as all topics,
 *   here and in every released build.
 * - **Nothing ticked is not all topics** (k-0766). In the picker, after Clear all, nothing
 *   ticked is a step on the way to a pick: the field reports `[]`, the callers hold back
 *   (`components/topicScope/TopicScopeField.tsx`), and `withTopicScope` refuses to turn an
 *   empty list into all topics. The MCP tools refuse an empty list too.
 * - **Never printed, never raises the written version.** An older build keeps it in
 *   `__unknown` and writes it back unchanged.
 * - **A later build's codes survive**: a code in the topic grammar that this build does not
 *   list is kept as it is, and counted as outside nothing (it is never called out of scope).
 */

export type TopicScope = readonly string[];

const COARSE = TOPICS.map((topic) => topic.code);
const COARSE_INDEX = new Map(COARSE.map((code, i) => [code, i]));
const KEY_POINT_INDEX = new Map(TOPICS.flatMap((topic) => topic.children.map((child, i) => [child.code, i] as const)));

/** The Compulsory Part: topics A–J. */
export const COMPULSORY_SCOPE: readonly string[] = TOPICS.filter((topic) => !topic.code.startsWith('EL')).map((topic) => topic.code);
/** Every key point this build lists, in guide order. */
export const ALL_KEY_POINTS: readonly string[] = TOPICS.flatMap((topic) => topic.children.map((child) => child.code));

const isSub = (code: string): boolean => isSubTopicCode(code);

const order = (code: string): number => {
  const coarse = parentCode(code) ?? code;
  const base = (COARSE_INDEX.get(coarse) ?? COARSE.length) * 1000;
  return base + (isSub(code) ? 1 + (KEY_POINT_INDEX.get(code) ?? 900) : 0);
};

/**
 * A stored scope as this build reads it: topic codes only (by grammar), each once, a
 * sub-topic dropped when its whole topic is there, in guide order. Nothing left, or not a
 * list at all, is absent: all topics.
 */
export function normalizeTopicScope(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const codes = [...new Set(raw.filter((code): code is string => isTopicCode(code)))];
  const whole = new Set(codes.filter((code) => !isSub(code)));
  const kept = codes.filter((code) => !isSub(code) || !whole.has(parentCode(code) ?? ''));
  if (kept.length === 0) return undefined;
  const scope = kept.sort((a, b) => order(a) - order(b) || a.localeCompare(b));
  return isEveryTopic(scope) ? undefined : scope;
}

/** Every topic this build lists is chosen whole: the same as no scope. */
function isEveryTopic(scope: readonly string[]): boolean {
  return COARSE.every((code) => scope.includes(code)) && scope.every((code) => COARSE_INDEX.has(code));
}

/** The paper's scope; undefined = all topics. */
export function topicScopeOf(worksheet: Pick<Worksheet, 'topicScope'>): string[] | undefined {
  return normalizeTopicScope(worksheet.topicScope);
}

/** Two scopes that mean the same (both all, or the same codes). */
export function sameScope(a: TopicScope | undefined, b: TopicScope | undefined): boolean {
  const x = normalizeTopicScope(a);
  const y = normalizeTopicScope(b);
  return (x ?? []).join(',') === (y ?? []).join(',');
}

/**
 * `worksheet` with this scope (undefined = all topics); the same object when nothing changes.
 * An empty list is nothing picked yet, not all topics (k-0766): the paper keeps its scope.
 */
export function withTopicScope<T extends Pick<Worksheet, 'topicScope'>>(worksheet: T, scope: TopicScope | undefined): T {
  if (scope && scope.length === 0) return worksheet;
  const next = normalizeTopicScope(scope);
  const stored = worksheet.topicScope;
  if (next ? JSON.stringify(stored) === JSON.stringify(next) : stored === undefined) return worksheet;
  const copy = { ...worksheet };
  if (next) copy.topicScope = next;
  else delete copy.topicScope;
  return copy;
}

/**
 * The key points a scope covers (a whole topic = all its key points), in guide order;
 * null = all topics. A later build's code adds nothing here.
 */
export function scopeKeyPoints(scope: TopicScope | undefined): Set<string> | null {
  const codes = normalizeTopicScope(scope);
  if (!codes) return null;
  const out = new Set<string>();
  for (const code of codes) {
    const topic = topicOf(code);
    if (!topic) continue;
    if (topic.parent) out.add(topic.code);
    else for (const child of topic.children) out.add(child.code);
  }
  return out;
}

/**
 * The scope that holds exactly these key points: a topic with every key point chosen is
 * stored as its letter; all of them is undefined (all topics). `keep`: codes this build does
 * not list (a later build's), carried through a teacher's edit.
 */
export function scopeFromKeyPoints(keyPoints: Iterable<string>, keep: readonly string[] = []): string[] | undefined {
  const chosen = new Set(keyPoints);
  const codes: string[] = [];
  for (const topic of TOPICS) {
    const picked = topic.children.filter((child) => chosen.has(child.code));
    if (picked.length === 0) continue;
    if (picked.length === topic.children.length) codes.push(topic.code);
    else codes.push(...picked.map((child) => child.code));
  }
  const unknown = keep.filter((code) => isTopicCode(code) && !topicOf(code));
  return normalizeTopicScope([...codes, ...unknown]);
}

/** Codes in the scope this build does not list (a later syllabus's), kept through edits. */
export function unknownScopeCodes(scope: TopicScope | undefined): string[] {
  return (normalizeTopicScope(scope) ?? []).filter((code) => !topicOf(code));
}

/**
 * Whether a topic code falls inside the scope. All topics: always. A sub-topic: its own
 * code or its whole topic chosen. A topic letter: the topic or any of its sub-topics
 * chosen (a question tagged only "C" is not called outside a scope holding C.ped). A code
 * this build does not list is never called outside: it may be a later build's.
 */
export function inTopicScope(scope: TopicScope | undefined, code: string): boolean {
  const codes = normalizeTopicScope(scope);
  if (!codes || !isTopicCode(code)) return true;
  if (!topicOf(code)) return true;
  if (codes.includes(code)) return true;
  if (isSubTopicCode(code)) return codes.includes(parentCode(code)!);
  return codes.some((c) => parentCode(c) === code);
}

/** The topic codes a tag list tests: codes, and the sub-topic a 題型 sits in. */
export function topicCodesOf(tags: readonly string[]): string[] {
  const out = new Set<string>();
  for (const tag of tags) {
    if (isTopicCode(tag)) out.add(tag);
    else {
      const pattern = parsePatternTag(tag);
      if (pattern) out.add(pattern.topic);
    }
  }
  return [...out];
}

/** The topic codes in `tags` that fall outside the scope, each once, in guide order. */
export function outsideScope(scope: TopicScope | undefined, tags: unknown): string[] {
  if (!normalizeTopicScope(scope)) return [];
  return topicCodesOf(stringTags(tags))
    .filter((code) => !inTopicScope(scope, code))
    .sort((a, b) => order(a) - order(b));
}

/** Every topic code a question tests: its own list or, per part, every part's. */
export function questionTopicCodes(question: Question): string[] {
  return topicCodesOf(derivedTags(question));
}

/** A whole set's scope: every paper's together; any paper on all topics makes it all. */
export function unionScope(scopes: ReadonlyArray<TopicScope | undefined>): string[] | undefined {
  const read = scopes.map(normalizeTopicScope);
  if (read.length === 0 || read.some((scope) => !scope)) return undefined;
  return normalizeTopicScope(read.flat());
}

/** One topic as a scope summary shows it: its letter, and how many of its key points are chosen. */
export interface ScopePart {
  code: string;
  picked: number;
  total: number;
}

/** The topics a scope touches, in guide order, each with its chosen key points. */
export function scopeParts(scope: TopicScope | undefined): ScopePart[] {
  const keyPoints = scopeKeyPoints(scope);
  if (!keyPoints) return [];
  return TOPICS.flatMap((topic) => {
    const picked = topic.children.filter((child) => keyPoints.has(child.code)).length;
    return picked > 0 ? [{ code: topic.code, picked, total: topic.children.length }] : [];
  });
}

/**
 * A short, language-free summary: "A–C, E (2/3), EL1". Runs of three or more whole topics
 * next to each other in the guide read as a range. Undefined for all topics (the reader
 * words that one).
 */
export function scopeCodesText(scope: TopicScope | undefined): string | undefined {
  const parts = scopeParts(scope);
  if (parts.length === 0) return normalizeTopicScope(scope)?.join(', ');
  const pieces: string[] = [];
  let run: string[] = [];
  const flush = () => {
    if (run.length >= 3) pieces.push(`${run[0]}–${run[run.length - 1]}`);
    else pieces.push(...run);
    run = [];
  };
  for (const part of parts) {
    const whole = part.picked === part.total;
    const compulsory = !part.code.startsWith('EL');
    const last = run[run.length - 1];
    const follows = last !== undefined && COARSE_INDEX.get(part.code) === COARSE_INDEX.get(last)! + 1;
    if (whole && compulsory) {
      if (!follows) flush();
      run.push(part.code);
      continue;
    }
    flush();
    pieces.push(whole ? part.code : `${part.code} (${part.picked}/${part.total})`);
  }
  flush();
  return pieces.join(', ');
}

/** Whether a scope is the Compulsory Part exactly. */
export const isCompulsoryScope = (scope: TopicScope | undefined): boolean => sameScope(scope, COMPULSORY_SCOPE);

/** What the questions' own topic tags say against the scope (no AI): the Topics row's counts. */
export interface ScopeTagReport {
  /** Key points in scope, in guide order. */
  inScope: string[];
  /** Those some question (or part) is tagged with, directly or through a 題型. */
  tagged: string[];
  /** The rest, in guide order: the gaps by the tags. */
  untagged: string[];
  /** Questions tagged with a topic outside the scope, in print order. */
  outside: Array<{ questionId: string; number: number; codes: string[] }>;
}

/**
 * The paper's tags measured against its scope; null when the paper is on all topics (the
 * count would be against the whole syllabus, which says nothing about this paper). A topic
 * letter alone tags no key point (it is not called a gap filled), but is never outside a
 * scope holding part of it.
 */
export function scopeTagReport(worksheet: Pick<Worksheet, 'topicScope'>, questions: ReadonlyArray<{ question: Question; number: number }>): ScopeTagReport | null {
  const keyPoints = scopeKeyPoints(worksheet.topicScope);
  if (!keyPoints) return null;
  const scope = topicScopeOf(worksheet);
  const hit = new Set<string>();
  const outside: ScopeTagReport['outside'] = [];
  for (const { question, number } of questions) {
    const codes = questionTopicCodes(question);
    for (const code of codes) if (keyPoints.has(code)) hit.add(code);
    const out = outsideScope(scope, codes);
    if (out.length > 0) outside.push({ questionId: question.id, number, codes: out });
  }
  const inScope = ALL_KEY_POINTS.filter((code) => keyPoints.has(code));
  return {
    inScope,
    tagged: inScope.filter((code) => hit.has(code)),
    untagged: inScope.filter((code) => !hit.has(code)),
    outside,
  };
}
