import { groundAll } from '@/ai/grounding';
import type { AiClient, GroundLabels } from '@/ai/types';
import { MCQ_SCHEME, mcqTag } from '@/model/topicSchemes';
import { lookupCode } from '@/syllabus';
import type { TagHint, TagQuestion } from './types';

/**
 * AI topic selection's notes hints (k-0806, plan k-0803): before each chunk (ten items at most),
 * its questions' printed words go to Mentor's `/ai/ground` (labels only). The topics of the
 * nearest past-paper MCQs and the closest key points ride with each question as hints (in the
 * Jev state or the prompt's payload), and Mentor's own top topic is shown beside the AI's pick.
 * Only where the account may ground (`client.ground`); else, or when Mentor refuses, the run is
 * exactly as before.
 */

/** Mentor's top MCQ topic is shown beside the AI's pick only when at least this many of the 8 nearest past-paper MCQs share it. */
export const MENTOR_MIN_VOTES = 2;

const BY_NAME = new Map<string, string>();
for (const topic of MCQ_SCHEME.topics) {
  BY_NAME.set(topic.en, topic.key);
  BY_NAME.set(topic.zh, topic.key);
}

/** The words of a question as the AI reads them, one entry a line. */
export const tagGroundText = (q: TagQuestion): string => q.entries.map((e) => e.text).filter(Boolean).join('\n');

/** The labels as a hint: MCQ topics the bank lists (by votes, at most 3), real key points (at most 3). Null when nothing is usable. */
export function tagHintOf(labels: GroundLabels): TagHint | null {
  const ranked = [...labels.mcqTopics].sort((a, b) => b.votes - a.votes || b.score - a.score);
  const topics: string[] = [];
  let mentor: string | undefined;
  for (const t of ranked) {
    const key = BY_NAME.get(t.topic);
    if (!key || topics.includes(key)) continue;
    if (topics.length === 0 && t.votes >= MENTOR_MIN_VOTES) mentor = mcqTag(key);
    topics.push(key);
    if (topics.length >= 3) break;
  }
  const keyPoints: string[] = [];
  for (const k of labels.keyPoints) {
    const hit = lookupCode(k.code);
    if (hit && !keyPoints.includes(hit.keyPoint.code)) keyPoints.push(hit.keyPoint.code);
    if (keyPoints.length >= 3) break;
  }
  if (!topics.length && !keyPoints.length) return null;
  return { topics, keyPoints, ...(mentor ? { mentor } : {}) };
}

/** The chunk with each question's hint added (a copy); the chunk itself when the client can't ground or Mentor refused. */
export async function withTagHints(client: Pick<AiClient, 'ground'>, chunk: TagQuestion[], signal: AbortSignal): Promise<TagQuestion[]> {
  if (!client.ground) return chunk;
  const labels = await groundAll(client, chunk.map((q) => ({ key: q.key, text: tagGroundText(q) })), 'tag', signal, 10);
  if (!labels.size) return chunk;
  return chunk.map((q) => {
    const l = labels.get(q.key);
    const hint = l ? tagHintOf(l) : null;
    return hint ? { ...q, hint } : q;
  });
}
