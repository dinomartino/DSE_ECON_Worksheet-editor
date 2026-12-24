import { GAP_HOMES, LQ_GAP_HOMES, viewCodesOf } from '@/model/mcqView';
import { effectiveSlotTags, tagStateOf } from '@/model/tagSlots';
import { lqTag, lqTagKey, lqTopic, mcqTag, mcqTagKey, mcqTopic, type TopicSchemeId } from '@/model/topicSchemes';
import { isSubTopicCode, topicOf } from '@/model/topics';
import { inTopicScope, scopeKeyPoints, topicCodesOf } from '@/model/topicScope';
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
 * - **Not yet:** until a question (of the tab's kind) covers it, on both tabs (k-1066, u-uu0y,
 *   u-j4hq). One tagged with an in-scope key point the topic names does; so does one filed under
 *   the topic with none of its key points: by its list tag, or by the bare letter of a topic
 *   that has no key point (Interest `A`, Types of Expansion `B`), which may mean it. A question
 *   with no topic, or one outside the scope, covers nothing, and with no questions at all every
 *   in-scope topic is not yet reached (k-0882, k-0967).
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

/** The topic lists a question is filed by: each leaf part's own, or the whole question's. */
function topicLists(question: Question): string[][] {
  const state = tagStateOf(question);
  if (state.slots.length === 0) return [state.tags];
  const effective = effectiveSlotTags(state);
  return state.slots.filter((slot) => slot.leaf).map((slot) => effective.get(slot.key) ?? []);
}

/** The LQ list's key of a rail id: `@lq:tax` on My questions (k-0841), `lq:tax` on the Past paper bank (k-0849). */
const lqKeyOf = (id: string): string | undefined => lqTagKey(id) ?? (id.startsWith(LQ_TOPIC_PREFIX) ? id.slice(LQ_TOPIC_PREFIX.length) : undefined);

const homesOf = (key: string, homes: Readonly<Record<string, string>> = GAP_HOMES): string[] =>
  Object.entries(homes).flatMap(([code, home]) => (home === key ? [code] : []));

/** A rail topic's EDB codes, and whether it is a bare section row ("General"). */
function railCodes(entry: Pick<TopicEntry, 'id' | 'syllabus'>): { codes: string[]; section: boolean } {
  const key = mcqTagKey(entry.id) ?? entry.id;
  const mcq = mcqTopic(key);
  if (mcq) return { codes: [...new Set([...mcq.edb, ...homesOf(key), ...(entry.syllabus ?? [])])], section: false };
  const lqKey = lqKeyOf(entry.id);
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
  // Each topic list on the paper: its EDB codes, and the topics it is filed under in either list.
  const lists = counted.flatMap(topicLists).map((tags) => {
    const views: Record<TopicSchemeId, string[]> = { mcq: viewCodesOf(tags, 'mcq'), lq: viewCodesOf(tags, 'lq') };
    return { codes: topicCodesOf(tags), views };
  });
  const covered = (id: string, codes: string[], fine: string[]) => {
    const lqKey = lqKeyOf(id);
    const scheme = lqKey !== undefined ? 'lq' : 'mcq';
    const tag = lqKey !== undefined ? lqTag(lqKey) : mcqTag(mcqTagKey(id) ?? id);
    return lists.some((list) => {
      // One of the topic's own key points decides by the scope; its list tag beside it says no more.
      const own = list.codes.filter((code) => isSubTopicCode(code) && codes.includes(code));
      if (own.length > 0) return own.some((code) => fine.includes(code));
      return list.views[scheme].includes(tag) || (fine.length === 0 && codes.some((code) => list.views[scheme].includes(code)));
    });
  };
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
    if (!covered(entry.id, codes, fine)) gaps.add(entry.id);
  }
  if (ids.size === 0) return undefined;
  return kind ? { ids, gaps, kind } : { ids, gaps };
}
