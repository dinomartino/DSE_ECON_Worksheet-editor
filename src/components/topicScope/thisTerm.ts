import { normalizeTopicScope } from '@/model/topicScope';

/**
 * The teacher's "This term" quick pick (k-0689): a topic scope they saved once to reuse on
 * the next papers. Kept on this device only, like the coverage report's language: it is the
 * teacher's habit, not a paper's content. Absent = never saved.
 */
export const THIS_TERM_KEY = 'econ-topic-scope-this-term';

export function readThisTerm(): string[] | undefined {
  try {
    const raw = window.localStorage.getItem(THIS_TERM_KEY);
    return raw ? normalizeTopicScope(JSON.parse(raw)) : undefined;
  } catch {
    return undefined;
  }
}

export function writeThisTerm(scope: readonly string[] | undefined): void {
  try {
    const clean = normalizeTopicScope(scope);
    if (clean) window.localStorage.setItem(THIS_TERM_KEY, JSON.stringify(clean));
    else window.localStorage.removeItem(THIS_TERM_KEY);
  } catch {
    // Private mode or blocked storage: the pick just doesn't outlive the visit.
  }
}
