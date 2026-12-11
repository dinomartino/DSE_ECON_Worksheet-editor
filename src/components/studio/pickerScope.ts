import { GAP_HOMES, LQ_GAP_HOMES } from '@/model/mcqView';
import { lqTagKey, lqTopic, mcqTagKey, mcqTopic } from '@/model/topicSchemes';
import { isSubTopicCode, topicOf } from '@/model/topics';
import { inTopicScope, scopeKeyPoints, scopeTagReport } from '@/model/topicScope';
import type { Question, Worksheet } from '@/model/types';
import type { TopicEntry } from '@/pastpapers/pack';

/**
 * The reference picker's rail with the paper's topics first (k-0768, u-wtop): which of the
 * rail's topics fall inside the open paper's topic scope (k-0689), and which of those no
 * question in the paper is tagged with yet. From the tags alone: no AI, nothing sent.
 *
 * A rail topic is read by its EDB codes: an MCQ topic's own (`@mcq:quota` on My questions,
 * `quota` on Past papers) or an LQ topic's (`@lq:tax` on My questions' LQ side, k-0841) plus
 * the gaps it is home to, else the bank list's `syllabus` codes,
 * else the id itself (My questions' section "General" rows and `pick`/`edb` codes).
 *
 * - **In scope:** one of its key points is in the scope, or a whole topic letter it names is
 *   chosen whole (Interest names only `A`: it is in when all of A is). A section's "General"
 *   row is in when any of that section is (as `inTopicScope` reads a question tagged "C").
 * - **Not yet:** every in-scope key point it names is untagged on the paper. Only from key
 *   points: a topic known by its letter alone is never called a gap. Nothing is marked
 *   while no in-scope key point is tagged at all (every topic would be).
 */
export interface PickerScope {
  /** Rail ids in the paper's scope. */
  ids: ReadonlySet<string>;
  /** Of those, the ones the paper's questions have not reached yet. */
  gaps: ReadonlySet<string>;
}

const homesOf = (key: string, homes: Readonly<Record<string, string>> = GAP_HOMES): string[] =>
  Object.entries(homes).flatMap(([code, home]) => (home === key ? [code] : []));

/** A rail topic's EDB codes, and whether it is a bare section row ("General"). */
function railCodes(entry: Pick<TopicEntry, 'id' | 'syllabus'>): { codes: string[]; section: boolean } {
  const key = mcqTagKey(entry.id) ?? entry.id;
  const mcq = mcqTopic(key);
  if (mcq) return { codes: [...new Set([...mcq.edb, ...homesOf(key), ...(entry.syllabus ?? [])])], section: false };
  const lqKey = lqTagKey(entry.id);
  const lq = lqKey !== undefined ? lqTopic(lqKey) : undefined;
  if (lq) return { codes: [...new Set([...lq.edb, ...homesOf(lq.key, LQ_GAP_HOMES)])], section: false };
  if (entry.syllabus && entry.syllabus.length > 0) return { codes: entry.syllabus, section: false };
  const own = topicOf(entry.id);
  if (own) return { codes: [entry.id], section: !own.parent };
  return { codes: [], section: false };
}

/**
 * The picker's scope for these rail topics; undefined when the paper is on all topics, or
 * none of the rail's topics is in its scope (the rail keeps today's order then).
 */
export function pickerScope(
  worksheet: Pick<Worksheet, 'topicScope' | 'questions'> | undefined,
  topics: ReadonlyArray<Pick<TopicEntry, 'id' | 'syllabus'>>,
): PickerScope | undefined {
  if (!worksheet) return undefined;
  const keyPoints = scopeKeyPoints(worksheet.topicScope);
  if (!keyPoints) return undefined;
  const report = scopeTagReport(worksheet, worksheet.questions.map((question: Question, i) => ({ question, number: i + 1 })));
  const untagged = new Set(report?.untagged ?? []);
  const anyTagged = (report?.tagged.length ?? 0) > 0;
  const ids = new Set<string>();
  const gaps = new Set<string>();
  for (const entry of topics) {
    const { codes, section } = railCodes(entry);
    if (section) {
      if (codes.some((code) => inTopicScope(worksheet.topicScope, code))) ids.add(entry.id);
      continue;
    }
    const fine = codes.filter((code) => isSubTopicCode(code) && keyPoints.has(code));
    const whole = codes.some((code) => {
      const topic = topicOf(code);
      return topic !== undefined && !topic.parent && topic.children.length > 0 && topic.children.every((child) => keyPoints.has(child.code));
    });
    if (fine.length === 0 && !whole) continue;
    ids.add(entry.id);
    if (anyTagged && fine.length > 0 && fine.every((code) => untagged.has(code))) gaps.add(entry.id);
  }
  return ids.size > 0 ? { ids, gaps } : undefined;
}
