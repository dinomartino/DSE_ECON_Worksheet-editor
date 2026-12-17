import type { Question, Worksheet } from '@/model/types';
import { derivedTags } from '@/model/tagSlots';
import { SYLLABUS, type SyllabusKeyPoint, type SyllabusTopic } from '@/syllabus';

/**
 * The ✦ Write panel's opener (k-0516 B): how many of the paper's questions are tagged with each
 * compulsory topic, from the tags alone (no AI, nothing sent), and what to write next.
 *
 * Two kinds of paper (k-0920, u-w6pn). A **spread** paper (a mock, a mixed test) should span
 * the syllabus, so it is offered its first compulsory topic with no question. A **topic quiz**
 * (nearly every tagged question in one to three topics) is never offered an unrelated topic:
 * it is offered a key point of its own topic it does not cover yet, else one more question
 * on it, else nothing. Nothing is offered until enough of the paper is tagged to say.
 */
export interface TopicCount {
  topic: SyllabusTopic;
  count: number;
}

export type Suggestion =
  /** A spread paper's first compulsory topic with no question. */
  | { kind: 'topic'; topic: SyllabusTopic }
  /** A topic quiz's first key point (guide order) of its own topic with no question. */
  | { kind: 'keyPoint'; topic: SyllabusTopic; keyPoint: SyllabusKeyPoint }
  /** A topic quiz with no key point known to be missing: one more on its topic. */
  | { kind: 'more'; topic: SyllabusTopic };

export interface PaperCoverage {
  topics: TopicCount[];
  /** Questions with at least one topic tag. */
  tagged: number;
  total: number;
  /** A spread paper's first compulsory topic with no question (the `topic` suggestion's). */
  gap?: SyllabusTopic;
  /** A topic quiz's one to three topics, most questions first; absent on a spread paper. */
  focus?: SyllabusTopic[];
  /** What the opener offers to write, when the paper is tagged enough to say. */
  suggestion?: Suggestion;
}

/** Fewer tagged questions than this, and an empty topic says nothing about the paper. */
export const MIN_TAGGED = 3;

/**
 * A paper is a topic quiz when its one, two or three biggest topics wholly hold at least this share
 * of its tagged questions (a question tagged B and C is inside {B, C}, not inside {B}). 80 %
 * lets one stray question in five (a recap question, a slip of the tagger) leave a quiz a
 * quiz, while a real Paper 1 — 45 questions over all ten compulsory topics, the biggest two
 * near a third — is nowhere near it. At the 3-question floor it means all three.
 */
export const FOCUS_SHARE = 0.8;
export const FOCUS_MAX_TOPICS = 3;

const topicsOf = (question: Question): Set<string> =>
  new Set(derivedTags(question).flatMap((tag) => (/^[A-Z](?:\.|$)/.test(tag) ? [tag.split('.')[0]] : [])));

/** The key-point codes (`B.costs`) among the question's tags. */
const keyPointsOf = (question: Question): Set<string> => new Set(derivedTags(question).filter((tag) => /^[A-Z]\.[a-z0-9-]+$/.test(tag)));

export function paperCoverage(worksheet: Pick<Worksheet, 'questions'>): PaperCoverage {
  const compulsory = SYLLABUS.topics.filter((t) => t.part === 'compulsory');
  const counts = new Map(compulsory.map((t) => [t.code, 0]));
  const tagSets: Array<{ topics: Set<string>; keyPoints: Set<string> }> = [];
  for (const question of worksheet.questions) {
    const all = topicsOf(question);
    if (all.size === 0) continue;
    const topics = new Set([...all].filter((code) => counts.has(code)));
    tagSets.push({ topics, keyPoints: keyPointsOf(question) });
    for (const code of topics) counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  const tagged = tagSets.length;
  const topics = compulsory.map((topic) => ({ topic, count: counts.get(topic.code) ?? 0 }));
  const base = { topics, tagged, total: worksheet.questions.length };
  if (tagged < MIN_TAGGED) return base;

  const focus = focusOf(topics, tagSets, tagged);
  if (!focus) {
    const gap = topics.find((t) => t.count === 0)?.topic;
    return { ...base, ...(gap ? { gap, suggestion: { kind: 'topic', topic: gap } } : {}) };
  }
  const suggestion = quizSuggestion(focus, topics, tagSets);
  return { ...base, focus, ...(suggestion ? { suggestion } : {}) };
}

/** The one to three biggest topics (ties in syllabus order) when they hold the focus share. */
function focusOf(topics: TopicCount[], tagSets: Array<{ topics: Set<string> }>, tagged: number): SyllabusTopic[] | undefined {
  const ranked = topics.filter((t) => t.count > 0).sort((a, b) => b.count - a.count);
  for (let size = 1; size <= FOCUS_MAX_TOPICS && size <= ranked.length; size += 1) {
    // A third topic needs two questions: one lone question is a stray, not a topic (B2/A1/C1/D1 is spread).
    if (size === FOCUS_MAX_TOPICS && size > 2 && ranked[size - 1].count < 2) break;
    const set = ranked.slice(0, size).map((t) => t.topic);
    const codes = new Set(set.map((t) => t.code));
    // Wholly inside: a question that also reaches another topic shows the paper reaching it too.
    const inside = tagSets.filter((q) => q.topics.size > 0 && [...q.topics].every((code) => codes.has(code))).length;
    if (inside >= FOCUS_SHARE * tagged) return set;
  }
  return undefined;
}

/**
 * A topic quiz's next question: in its biggest topic first, the first key point no question
 * carries — offered only once at least MIN_TAGGED of that topic's questions carry a key
 * point of it (a question tagged just "B" may well be on the missing one). Else one more on
 * the topic (a multi-topic quiz: the one topic with the fewest questions; if the fewest is shared, nothing to offer).
 */
function quizSuggestion(focus: SyllabusTopic[], topics: TopicCount[], tagSets: Array<{ keyPoints: Set<string> }>): Suggestion | undefined {
  for (const topic of focus) {
    const own = tagSets.filter((q) => [...q.keyPoints].some((code) => code.startsWith(`${topic.code}.`)));
    if (own.length < MIN_TAGGED) continue;
    const keyPoint = topic.keyPoints.find((kp) => !own.some((q) => q.keyPoints.has(kp.code)));
    if (keyPoint) return { kind: 'keyPoint', topic, keyPoint };
  }
  if (focus.length === 1) return { kind: 'more', topic: focus[0] };
  // The quiz topic with the fewest questions; a shared fewest (2/2, 2/2/2, 3/1/1) is level: nothing.
  const counts = focus.map((topic) => ({ topic, count: topics.find((t) => t.topic.code === topic.code)?.count ?? 0 }));
  const least = Math.min(...counts.map((c) => c.count));
  const lowest = counts.filter((c) => c.count === least);
  return lowest.length === 1 ? { kind: 'more', topic: lowest[0].topic } : undefined;
}
