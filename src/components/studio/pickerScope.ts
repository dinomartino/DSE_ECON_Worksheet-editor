import { GAP_HOMES, LQ_GAP_HOMES, viewCodesOf } from '@/model/mcqView';
import { derivedTags } from '@/model/tagSlots';
import { lqTagKey, lqTopic, mcqTag, mcqTagKey, mcqTopic } from '@/model/topicSchemes';
import { isSubTopicCode, topicOf } from '@/model/topics';
import { inTopicScope, questionTopicCodes, scopeKeyPoints, scopeTagReport } from '@/model/topicScope';
import type { Question, Worksheet } from '@/model/types';
import { LQ_TOPIC_PREFIX, type TopicEntry } from '@/pastpapers/pack';
import { typeIdOf, type RefKind } from './longReference';

/**
 * The reference picker's rail with the paper's topics first (k-0768, u-wtop): which of the
 * rail's topics fall inside the open paper's topic scope (k-0689), and which of those no
 * question in the paper is tagged with yet. From the tags alone: no AI, nothing sent.
 *
 * A rail topic is read by its EDB codes: an MCQ topic's own (`@mcq:quota` on My questions,
 * `quota` on Past papers) or an LQ topic's (`@lq:tax` on My questions' LQ side, k-0841; `lq:tax`
 * on the Past paper bank's, k-0849) plus the gaps it is home to, else the bank list's
 * `syllabus` codes, else the id itself (My questions' section "General" rows and `pick`/`edb` codes).
 *
 * - **In scope:** one of its key points is in the scope, or a whole topic letter it names is
 *   chosen whole (Interest names only `A`: it is in when all of A is). A section's "General"
 *   row is in when any of that section is (as `inTopicScope` reads a question tagged "C").
 * - **Not yet:** every in-scope key point it names is untagged on the paper. Only from key
 *   points: once one of them is tagged, a topic known by its letter alone is never called a
 *   gap. With no questions (of the tab's kind) at all, every in-scope topic is not yet
 *   reached, a letter-alone one too (k-0882; per kind and every topic, k-0967, u-2zcd).
 *   Questions with no in-scope key point reach nothing either, so they take no badge off but
 *   a topic's own (k-1066, u-uu0y: the MC tab). The LQ tab still marks nothing then (k-0849).
 * - **Per kind (k-0849, u-7cem):** given the picker's MC | LQ tab, only the paper's questions
 *   of that kind count (MC = `mcq`, LQ = `structured`, read through every part's tags), so a
 *   long question's topic never takes Not yet off an MC topic, nor the other way round.
 */
export interface PickerScope {
  /** Rail ids in the paper's scope. */
  ids: ReadonlySet<string>;
  /** Of those, the ones the paper's questions (of `kind`, when given) have not reached yet. */
  gaps: ReadonlySet<string>;
  /** The kind of question `gaps` counted; absent = every question. */
  kind?: RefKind;
}

const homesOf = (key: string, homes: Readonly<Record<string, string>> = GAP_HOMES): string[] =>
  Object.entries(homes).flatMap(([code, home]) => (home === key ? [code] : []));

/** A rail topic's EDB codes, and whether it is a bare section row ("General"). */
function railCodes(entry: Pick<TopicEntry, 'id' | 'syllabus'>): { codes: string[]; section: boolean } {
  const key = mcqTagKey(entry.id) ?? entry.id;
  const mcq = mcqTopic(key);
  if (mcq) return { codes: [...new Set([...mcq.edb, ...homesOf(key), ...(entry.syllabus ?? [])])], section: false };
  // `@lq:tax` on My questions' LQ side (k-0841), `lq:tax` on the Past paper bank's (k-0849): one LQ list.
  const lqKey = lqTagKey(entry.id) ?? (entry.id.startsWith(LQ_TOPIC_PREFIX) ? entry.id.slice(LQ_TOPIC_PREFIX.length) : undefined);
  const lq = lqKey !== undefined ? lqTopic(lqKey) : undefined;
  if (lq) return { codes: [...new Set([...lq.edb, ...homesOf(lq.key, LQ_GAP_HOMES), ...(entry.syllabus ?? [])])], section: false };
  if (entry.syllabus && entry.syllabus.length > 0) return { codes: entry.syllabus, section: false };
  const own = topicOf(entry.id);
  if (own) return { codes: [entry.id], section: !own.parent };
  return { codes: [], section: false };
}

/**
 * The picker's scope for these rail topics; undefined when the paper is on all topics, or
 * none of the rail's topics is in its scope (the rail keeps today's order then). `kind`: the
 * tab's MC | LQ, whose questions alone count for Not yet.
 */
export function pickerScope(
  worksheet: Pick<Worksheet, 'topicScope' | 'questions'> | undefined,
  topics: ReadonlyArray<Pick<TopicEntry, 'id' | 'syllabus'>>,
  kind?: RefKind,
): PickerScope | undefined {
  if (!worksheet) return undefined;
  const keyPoints = scopeKeyPoints(worksheet.topicScope);
  if (!keyPoints) return undefined;
  const counted = kind ? worksheet.questions.filter((question: Question) => question.type === typeIdOf(kind)) : worksheet.questions;
  const report = scopeTagReport(worksheet, counted.map((question: Question, i) => ({ question, number: i + 1 })));
  const untagged = new Set(report?.untagged ?? []);
  const anyTagged = (report?.tagged.length ?? 0) > 0;
  // No questions of the tab's kind = nothing reached: every in-scope topic is Not yet, the LQ tab
  // of an MC-only paper too (k-0882, u-u1sn; per kind, k-0967, u-2zcd).
  const none = counted.length === 0;
  // MC questions with no topic in scope cover none of them: each badge stays until a question
  // covers that topic (k-1066, u-uu0y). A letter-alone topic (Interest) is covered by its own
  // list tag, or by its bare letter, which may mean it.
  const uncovered = !none && !anyTagged && kind !== 'lq';
  const listed = new Set(uncovered ? counted.flatMap((question: Question) => viewCodesOf(derivedTags(question))) : []);
  const tagged = new Set(uncovered ? counted.flatMap((question: Question) => questionTopicCodes(question)) : []);
  const covers = (id: string, codes: string[], fine: string[]) =>
    listed.has(mcqTag(mcqTagKey(id) ?? id)) || (fine.length === 0 && codes.some((code) => tagged.has(code)));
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
    if (none || (uncovered && !covers(entry.id, codes, fine))) gaps.add(entry.id);
    else if (anyTagged && fine.length > 0 && fine.every((code) => untagged.has(code))) gaps.add(entry.id);
  }
  if (ids.size === 0) return undefined;
  return kind ? { ids, gaps, kind } : { ids, gaps };
}
