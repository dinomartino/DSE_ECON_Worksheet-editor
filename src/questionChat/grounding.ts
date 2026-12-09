import type { GroundingAsk } from '@/ai/types';
import { questionText } from '@/rewrite/prompt';
import { lookupCode } from '@/syllabus';
import type { ChatAsk, ChatMode, ChatQuestion } from './types';

/**
 * What Draft this question and Modify this question ask Mentor's notes with (k-0806, plan
 * k-0803 "Each editor action"): the teacher's message, then for Draft the key point it is on
 * (named), for Modify the question as it stands. The key point's code goes too, when it is a
 * real one. Null when there is nothing to search with. Only sent where the account may ground
 * (`ai/grounding.ts`); never shown.
 */
export function chatGrounding(mode: ChatMode, ask: ChatAsk, question: ChatQuestion, keyPoint?: { code: string; line?: string }): GroundingAsk | null {
  const words = mode === 'modify' ? [ask.message, question.rewrite ? questionText(question.rewrite) : ''] : [ask.message, keyPoint?.line ?? '', question.rewrite ? questionText(question.rewrite) : ''];
  const query = words.map((w) => w.trim()).filter(Boolean).join('\n');
  if (!query) return null;
  const hit = keyPoint ? lookupCode(keyPoint.code) : undefined;
  return hit ? { query, keyPoints: [hit.keyPoint.code] } : { query };
}

/** The syllabus key points a question's tags name (a point stands for its key point), first four, no repeats. */
export function tagKeyPoints(tags: readonly string[] | undefined): string[] {
  const out: string[] = [];
  for (const tag of tags ?? []) {
    const hit = lookupCode(tag.split('::')[0]);
    if (hit && !out.includes(hit.keyPoint.code)) out.push(hit.keyPoint.code);
    if (out.length >= 4) break;
  }
  return out;
}
