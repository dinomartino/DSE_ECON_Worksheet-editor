import { describe, expect, it, vi } from 'vitest';
import { presetFor } from '@/ai/providers';
import type { CompletionRequest, GroundRequest } from '@/ai/types';
import { coverageQuestions } from '@/assist/verbs/coverage';
import { openScratch } from '@/platform/scratch';
import { qualityWorksheet } from '@/quality/testKit';
import { scriptedClient } from '@/translate/testKit';
import { coverageHints, groundText, hintOf } from './grounding';
import { buildRequest } from './prompt';
import { COVERAGE_HINT_RULE, systemCoverage } from './promptText';
import { runCoverage } from './run';
import type { CoverageHint } from './types';

/** k-0806: Mentor's `/ai/ground` labels as hints for Check syllabus (one paper and the whole set share `analysePaper`). */

const preset = { ...presetFor('openai'), concurrency: 1 };
const paper = () => coverageQuestions({ worksheet: qualityWorksheet(), scope: { kind: 'paper' } });
const payloadOf = (req: CompletionRequest) => JSON.parse(req.turns[0].content) as { questions: Array<{ key: string; hints?: CoverageHint }> };
const signal = () => new AbortController().signal;
const HINT: CoverageHint = { keyPoints: ['C.ped'], notRequired: ['point elasticity'], notesCover: true };

describe('hintOf', () => {
  it('real key points only (three at most), their limits once each, and whether the notes cover it', () => {
    expect(
      hintOf({
        key: 'q1',
        keyPoints: [
          { code: 'C.ped', score: 0.8, notRequired: ['point elasticity'] },
          { code: 'X.none', score: 0.7, notRequired: ['ignored'] },
          { code: 'C.ped', score: 0.6, notRequired: ['point elasticity'] },
        ],
        mcqTopics: [],
        notes: { covered: false },
      }),
    ).toEqual({ keyPoints: ['C.ped'], notRequired: ['point elasticity'], notesCover: false });
    expect(hintOf({ key: 'q1', keyPoints: [{ code: 'X.none', score: 1, notRequired: [] }], mcqTopics: [] })).toBeNull();
  });
});

describe('the request', () => {
  it('no hints, or none for these questions: exactly as before', () => {
    const qs = paper();
    const plain = buildRequest(qs, 'en', 'en', preset, signal());
    for (const hints of [undefined, new Map<string, CoverageHint>(), new Map([['q99', HINT]])]) {
      const req = buildRequest(qs, 'en', 'en', preset, signal(), hints);
      expect(req.system).toBe(plain.system);
      expect(req.turns).toEqual(plain.turns);
    }
    expect(plain.system).toBe(systemCoverage('en'));
  });

  it('a hint rides on its question, and one paragraph explains hints', () => {
    const qs = paper();
    const req = buildRequest(qs, 'en', 'en', preset, signal(), new Map([['q1', HINT]]));
    expect(req.system).toBe(`${systemCoverage('en')}\n\n${COVERAGE_HINT_RULE}`);
    expect(payloadOf(req).questions.map((q) => q.hints)).toEqual([HINT, undefined, undefined]);
  });
});

describe('coverageHints', () => {
  it("each question's printed words, 40 a call; labels kept by question key", async () => {
    const qs = paper();
    const sent: GroundRequest[] = [];
    const hints = await coverageHints(
      {
        ground: async (r) => {
          sent.push(r);
          return r.items.map((i) => ({ key: i.key, keyPoints: [{ code: 'C.ped', score: 0.8, notRequired: [] }], mcqTopics: [] }));
        },
      },
      qs,
      'en',
      signal(),
    );
    expect(sent).toHaveLength(1);
    expect(sent[0].feature).toBe('coverage');
    expect(sent[0].items.map((i) => i.key)).toEqual(qs.map((q) => q.key));
    expect(sent[0].items[0].text).toBe(groundText(qs[0], 'en'));
    expect([...hints.keys()]).toEqual(qs.map((q) => q.key));
  });

  it('no ground() or refused: no hints', async () => {
    expect((await coverageHints({}, paper(), 'en', signal())).size).toBe(0);
    expect((await coverageHints({ ground: async () => null }, paper(), 'en', signal())).size).toBe(0);
  });

  it('runCoverage sends the hints it is given', async () => {
    const qs = paper();
    const client = scriptedClient(['{"items":[]}']);
    const scratch = await openScratch('coverage-grounding-test');
    try {
      await runCoverage(qs, { client, preset, model: 'fake' }, scratch, { side: 'en', whyLanguage: 'en', signal: signal(), hints: new Map([['q2', HINT]]) });
    } finally {
      await scratch.dispose();
    }
    expect(payloadOf(client.requests[0]).questions.find((q) => q.key === 'q2')?.hints).toEqual(HINT);
    expect(client.requests[0].system).toContain(COVERAGE_HINT_RULE);
  });
});

describe('"Use my notes" off (k-0812, u-c6fd)', () => {
  /** Check syllabus on the test paper through the verb; the client asks Mentor when `withGround`. */
  async function check(withGround: boolean, notesOff = false) {
    const client = scriptedClient(['{"items":[]}']);
    let grounds = 0;
    if (withGround) {
      Object.assign(client, {
        ground: async (r: GroundRequest) => {
          grounds += 1;
          return r.items.map((i) => ({ key: i.key, keyPoints: [{ code: 'C.ped', score: 0.8, notRequired: [] }], mcqTopics: [] }));
        },
      });
    }
    vi.resetModules();
    vi.doMock('@/translate/deps', () => ({ createRunDeps: async () => ({ ok: true, deps: { client, preset, model: 'fake' } }) }));
    try {
      // The verb below is a fresh module, and so is the settings store it reads: set the switch there.
      if (notesOff) (await import('@/settings/store')).appSettings.write((await import('@/settings/grounding')).NOTES_SETTINGS, { useMyNotes: false });
      const { coverageVerb } = await import('@/assist/verbs/coverage');
      const ctx = { worksheet: qualityWorksheet(), mode: {} as never, scope: { kind: 'paper' } as const, scopeLabel: 'Whole paper' };
      const outcome = await coverageVerb.run(ctx, { signal: signal(), progress: () => {} });
      // The canned reply tags nothing, so the verb ends "nothing"; what matters here is what it sent.
      expect(outcome.kind).not.toBe('error');
      expect(client.requests.length).toBeGreaterThan(0);
    } finally {
      vi.doUnmock('@/translate/deps');
    }
    return { grounds, sent: client.requests.map((r) => ({ ...r, signal: undefined })) };
  }

  it('no /ai/ground call and no hints: every request exactly as without notes; on still asks', async () => {
    const before = await check(false);
    const on = await check(true);
    expect(on.grounds).toBeGreaterThan(0);
    expect(on.sent).not.toEqual(before.sent);
    const off = await check(true, true);
    expect(off.grounds).toBe(0);
    expect(off.sent).toEqual(before.sent);
    for (const r of off.sent) {
      expect(r).not.toHaveProperty('grounding');
      expect(r.system).not.toContain(COVERAGE_HINT_RULE);
      expect(payloadOf({ ...r, signal: signal() }).questions.some((q) => q.hints)).toBe(false);
    }
  });
});
