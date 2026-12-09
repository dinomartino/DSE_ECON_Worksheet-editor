import { describe, expect, it } from 'vitest';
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
