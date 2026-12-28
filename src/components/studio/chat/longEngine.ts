import { aiErrorInfo, unresolvedErrorInfo } from '@/ai/errors';
import { groundAll, groundingTally } from '@/ai/grounding';
import type { AiErrorInfo, GroundLabels } from '@/ai/types';
import { draftLongQuestion, findExamples, pickLqTopic, topicOfCode, topicsOfKeyPoints, type FindOptions, type LqBank, type LqDraftDeps, type LqDraftOutcome, type LqDraftRequest, type LqExample, type MarksTarget, type OwnPapers, type TopicReference } from '@/lqDraft';
import { usePastPaperBank } from '@/pastpapers/bank';
import type { CorpusIndex } from '@/questionStudio/nearCopy';
import { readAiStatus } from '@/settings/aiSettings';
import { notesClient, notesWanted } from '@/settings/grounding';
import { lookupCode } from '@/syllabus';
import type { KeyPick } from './engine';

/**
 * A long question written in the ✦ Write chat (k-0827: k-0797's Draft an LQ, moved out of its
 * dialog into the one chat). Three steps, each an engine call the chat store runs and shows as
 * a line: the AI picks one of our LQ topics (k-0840, `lqDraft/topic.ts`; the teacher may set it
 * in ⚙ or change it after), real long questions on it are found (its bank topic file first, then
 * the teacher's own, u-qjry), and one request writes the question with its HKEAA-notation scheme. Only the write is grounded in the teacher's notes
 * (k-0806, k-0819: the pick reads Mentor's closest key points as hints). Swapped in tests.
 */
export interface LongEngine {
  resolve(): Promise<{ ok: true; deps: LqDraftDeps } | { ok: false; error: AiErrorInfo }>;
  /** `references`: the questions the teacher picked, read with the words (u-e05m); the answer then says whether they want one of them again with new figures. */
  pick(text: string, deps: LqDraftDeps, signal: AbortSignal, references?: readonly TopicReference[]): Promise<{ ok: true; picks: KeyPick[]; sameQuestion?: boolean } | { ok: false; error: AiErrorInfo }>;
  examples(keyPoints: string[], marks: MarksTarget, opts: FindOptions & { signal: AbortSignal; exclude: ReadonlySet<string> }): Promise<LqExample[]>;
  write(request: LqDraftRequest, deps: LqDraftDeps, signal: AbortSignal): Promise<{ out: LqDraftOutcome; grounded: number }>;
}

/** What the long-question steps need from the app: the AI client, the bank, the teacher's papers, the near-copy corpus. */
export interface LongEnv {
  resolve(): Promise<{ ok: true; deps: LqDraftDeps } | { ok: false; error: AiErrorInfo }>;
  bank: LqBank;
  own: OwnPapers;
  corpus(): Promise<CorpusIndex | null>;
}

export const liveLongEnv: LongEnv = {
  async resolve() {
    const provider = readAiStatus().provider;
    try {
      const { createRunDeps } = await import('@/translate/deps');
      const resolved = await createRunDeps();
      if (!resolved.ok) return { ok: false, error: unresolvedErrorInfo(resolved) };
      const { client, preset, glossary } = resolved.deps;
      return { ok: true, deps: { client, preset, glossary } };
    } catch {
      return { ok: false, error: aiErrorInfo('notConfigured', provider) };
    }
  },
  bank: {
    open: () => usePastPaperBank.getState().open(),
    lq: () => usePastPaperBank.getState().manifest?.lq,
    items: async (topicId) => {
      const state = await usePastPaperBank.getState().topic(topicId);
      return state?.state === 'ready' ? state.data.items : undefined;
    },
  },
  own: {
    rows: async () => (await import('@/library/useBank')).bankRowsNow(),
    load: async (docId) => (await import('@/storage')).worksheetStore.load(docId),
  },
  async corpus() {
    try {
      const [{ studioCorpus }, { bankRowsNow }] = await Promise.all([import('@/questionStudio/corpus'), import('@/library/useBank')]);
      return studioCorpus(usePastPaperBank.getState().manifest?.lq?.search, await bankRowsNow()).index;
    } catch {
      return null;
    }
  },
};

/** What the write step asks Mentor's notes with (k-0806): the teacher's words, the LQ topic (k-0840) and the key points, named. */
export function writeGrounding(text: string, keyPoints: readonly string[], topic?: string): { query: string; keyPoints: string[] } | null {
  const codes = keyPoints.flatMap((code) => {
    const hit = lookupCode(code);
    return hit ? [hit.keyPoint] : [];
  });
  const query = [text.trim(), topicOfCode(topic)?.en ?? '', ...codes.map((k) => k.en)].filter(Boolean).join('\n');
  return query ? { query, keyPoints: codes.map((k) => k.code).slice(0, 4) } : null;
}

/** The three steps over an environment (the live one, or a test's fake bank and papers). */
export function longEngineOf(env: LongEnv): LongEngine {
  return {
    resolve: () => env.resolve(),
    async pick(text, deps, signal, references = []) {
      // Mentor's closest key points lead the pick's list where the account may and "Use my notes"
      // is on (k-0812); off, no `/ai/ground` call at all.
      // The references' words are searched with too: "change the number" alone finds nothing to the point.
      const asked = [text, ...references.map((r) => Object.values(r.text)[0] ?? '')].filter((t) => t.trim()).join('\n\n');
      const labels = notesWanted() ? await groundAll(deps.client, [{ key: 'request', text: asked }], 'studio.pick', signal) : new Map<string, GroundLabels>();
      if (signal.aborted) return { ok: false, error: aiErrorInfo('cancelled', deps.preset.id) };
      // k-0840: their key points lead to the LQ topics that hold them.
      const hints = topicsOfKeyPoints((labels.get('request')?.keyPoints ?? []).map((k) => k.code));
      const picked = await pickLqTopic({ text, ...(references.length ? { references } : {}), ...(hints.length ? { hints } : {}) }, deps, signal);
      return picked.ok ? { ok: true, picks: picked.picks, ...(picked.sameQuestion !== undefined ? { sameQuestion: picked.sameQuestion } : {}) } : { ok: false, error: picked.error };
    },
    examples: (keyPoints, marks, opts) => findExamples({ bank: env.bank, own: env.own }, keyPoints, marks, opts),
    async write(request, deps, signal) {
      const corpus = await env.corpus();
      const tally = groundingTally();
      const writer = { ...deps, client: notesClient(deps.client, writeGrounding(request.text, request.keyPoints, request.topic), tally.seen) };
      const out = await draftLongQuestion(request, writer, { corpus }, signal);
      return { out, grounded: tally.passages() };
    },
  };
}

let envNow: LongEnv = liveLongEnv;
/** Test seam: the paper chat's long questions on a fake bank and provider. */
export function setLongEnv(next: LongEnv | null): void {
  envNow = next ?? liveLongEnv;
}
const now = () => longEngineOf(envNow);

/** The paper chat's engine: the live environment, or a test's (`setLongEnv`). */
export const liveLongEngine: LongEngine = {
  resolve: () => now().resolve(),
  pick: (text, deps, signal, references) => now().pick(text, deps, signal, references),
  examples: (keyPoints, marks, opts) => now().examples(keyPoints, marks, opts),
  write: (request, deps, signal) => now().write(request, deps, signal),
};
