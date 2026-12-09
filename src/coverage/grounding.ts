import { groundAll } from '@/ai/grounding';
import type { AiClient, GroundLabels } from '@/ai/types';
import type { Side } from '@/model/textSlots';
import { anchorEmpty, anchorText } from '@/quality/collect';
import { lookupCode } from '@/syllabus';
import type { CoverageHint, CoverageQuestion } from './types';

/**
 * The syllabus checks' notes hints (k-0806, plan k-0803): before the run, every question's
 * printed words go to Mentor's `/ai/ground` (40 a call, labels only), and what comes back is
 * added to its request as hints. Only where the account may ground (`client.ground`); else, or
 * when Mentor refuses, no hints and every request exactly as before.
 */

/** A question's printed words on its lead side (the other where it has none), one line each. */
export function groundText(q: CoverageQuestion, side: Side): string {
  const other: Side = side === 'en' ? 'zh' : 'en';
  return q.question.anchors
    .filter((a) => !anchorEmpty(a))
    .map((a) => anchorText(a, side) || anchorText(a, other))
    .filter(Boolean)
    .join('\n');
}

/** The labels as hints: real key points only (best first, three at most), their limits, notes coverage. */
export function hintOf(labels: GroundLabels): CoverageHint | null {
  const keyPoints: string[] = [];
  const notRequired: string[] = [];
  for (const k of labels.keyPoints) {
    const hit = lookupCode(k.code);
    if (!hit || keyPoints.includes(hit.keyPoint.code)) continue;
    keyPoints.push(hit.keyPoint.code);
    for (const n of k.notRequired) if (!notRequired.includes(n)) notRequired.push(n);
    if (keyPoints.length >= 3) break;
  }
  if (!keyPoints.length) return null;
  return { keyPoints, notRequired: notRequired.slice(0, 6), ...(labels.notes ? { notesCover: labels.notes.covered } : {}) };
}

/** Hints for a paper's questions, by question key; empty when the client can't ground or Mentor refused. */
export async function coverageHints(client: Pick<AiClient, 'ground'>, questions: readonly CoverageQuestion[], side: Side, signal: AbortSignal): Promise<Map<string, CoverageHint>> {
  const hints = new Map<string, CoverageHint>();
  if (!client.ground) return hints;
  const labels = await groundAll(client, questions.map((q) => ({ key: q.key, text: groundText(q, side) })), 'coverage', signal);
  for (const [key, l] of labels) {
    const hint = hintOf(l);
    if (hint) hints.set(key, hint);
  }
  return hints;
}
