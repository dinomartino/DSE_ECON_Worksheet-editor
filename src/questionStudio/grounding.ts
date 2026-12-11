import type { GroundingAsk } from '@/ai/types';
import { GROUND_MAX_KEY_POINTS } from '@/ai/grounding';
import { lookupCode } from '@/syllabus';
import type { StudioRequest } from './types';

/** The one request kind the studio grounds: its drafting (write, rewrite, Another / Harder / Easier / a change). */
export const STUDIO_GROUNDED_FEATURES = ['studio.write'] as const;

/** "C3 · Price elasticity of demand" in the given language (English when it has none). */
function keyPointWords(code: string, side: 'en' | 'zh'): string {
  const hit = lookupCode(code);
  const name = hit ? (hit.point ?? hit.keyPoint) : undefined;
  const words = name ? name[side] || name.en : '';
  return words ? `${code} · ${words}` : code;
}

/**
 * What the ✦ Write tab's studio drafts ask Mentor's notes with (k-0819, as Draft this question
 * does, k-0806): the teacher's words (the brief, and a change's words), the exact idea the
 * questions must test, and the key point(s) the pick settled on, named in the paper's first
 * language. The real key point codes go too (at most four). Null when there is nothing to
 * search with. Only sent where the account may ground and "Use my notes" is on; never shown.
 */
export function studioGrounding(request: StudioRequest, change = ''): GroundingAsk | null {
  const side = request.sides[0] ?? 'en';
  const codes = [request.keyPoint, ...(request.alsoKeyPoints ?? [])].filter((c) => c.length > 0);
  const concept = request.concept ? request.concept[side] || request.concept.en : '';
  const words = [change, request.note, concept, ...codes.map((c) => keyPointWords(c, side))];
  const query = words.map((w) => w.trim()).filter(Boolean).join('\n');
  if (!query) return null;
  const keyPoints: string[] = [];
  for (const code of codes) {
    const hit = lookupCode(code);
    if (hit && !keyPoints.includes(hit.keyPoint.code)) keyPoints.push(hit.keyPoint.code);
  }
  const kept = keyPoints.slice(0, GROUND_MAX_KEY_POINTS);
  return kept.length ? { query, keyPoints: kept } : { query };
}
