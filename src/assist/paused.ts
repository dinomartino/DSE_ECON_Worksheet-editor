import { OWN_KEY_AI_ENABLED } from '@/platform/ownKeyAi';

/**
 * Verbs built and registered but hidden from teachers until the AI is good enough: the
 * menu never lists them and `startVerb` refuses them. Remove an id to bring it back.
 * An id pauses its family too: 'check.syllabus' pauses 'check.syllabus.set' (k-0489).
 */
export const PAUSED_VERBS: ReadonlySet<string> = new Set(['write.answers', 'create.fromSource', 'check.quality']);

/**
 * What a release build keeps while the own-key AI is hidden (k-0693, u-f1uz): rules-only
 * verbs that send nothing anywhere. They sit behind the same door, worded "Check" with no ✦
 * (`components/ai/AiButton.tsx`). The import review's rules-only Check import comes back
 * too, on its own button (`importRulesCheckShown`); the menu's Check import also asks the AI,
 * so it stays hidden.
 */
export const RELEASE_VERBS: ReadonlySet<string> = new Set(['check.terms']);

let paused: ReadonlySet<string> = PAUSED_VERBS;

export function isPaused(verbId: string): boolean {
  // The own-key AI is hidden as a whole (platform/ownKeyAi.ts), all but the rules-only checks.
  if (!OWN_KEY_AI_ENABLED) return !RELEASE_VERBS.has(verbId);
  for (let id = verbId; ; id = id.slice(0, id.lastIndexOf('.'))) {
    if (paused.has(id)) return true;
    if (!id.includes('.')) return false;
  }
}

/** The import review's Check import button (rules only, nothing sent): shown with the verb, and
 *  always in a release build, where its ✦ AI check row is not (k-0693). */
export function importRulesCheckShown(): boolean {
  return !OWN_KEY_AI_ENABLED || !isPaused('check.import');
}

/** Test seam: pause exactly `ids` (none by default) so a paused verb's own tests can run
 *  it; `null` restores `PAUSED_VERBS`. */
export function setPausedForTest(ids: Iterable<string> | null = []): void {
  paused = ids === null ? PAUSED_VERBS : new Set(ids);
}
