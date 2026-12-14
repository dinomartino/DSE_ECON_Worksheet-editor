import { describe, expect, it } from 'vitest';
import { spentClient, spentRounded } from './spent';
import type { AiClient, CompletionResult, DecideResult } from './types';

/** What a reply actually cost (k-0876 step 4): Mentor's receipts, counted as they come back. */

const result = (charged?: number): CompletionResult => ({ text: 'x', finish: 'stop', dialect: 'gemini-jsonSchema', model: 'm', ms: 1, ...(charged === undefined ? {} : { charged }) });

describe('spentClient', () => {
  it('hands each completion, stream and Jev read\'s charge to `add`, and the results through unchanged', async () => {
    const seen: number[] = [];
    const client = {
      complete: async () => result(2.5),
      stream: async (_req: unknown, onText: (t: string) => void) => {
        onText('x');
        return result(1);
      },
      decide: async () => ({ answers: {}, model: 'jev', fallback: false, ms: 1, charged: 0.05 }) as DecideResult,
      listModels: async () => [],
    } as unknown as AiClient;
    const counted = spentClient(client, (c) => seen.push(c));
    expect(await counted.complete({} as never)).toEqual(result(2.5));
    const texts: string[] = [];
    await counted.stream!({} as never, (t) => texts.push(t));
    await counted.decide!({} as never);
    expect(seen).toEqual([2.5, 1, 0.05]);
    expect(texts).toEqual(['x']);
    expect(counted.listModels).toBe(client.listModels);
  });

  it('an own key has no receipts: nothing is added; a member the client lacks stays absent (the reader asks Jev only where `decide` is)', async () => {
    const seen: number[] = [];
    const counted = spentClient({ complete: async () => result(), listModels: async () => [] } as unknown as AiClient, (c) => seen.push(c));
    await counted.complete({} as never);
    expect(seen).toEqual([]);
    expect(counted.decide).toBeUndefined();
    expect(counted.stream).toBeUndefined();
  });

  it('a failing call adds nothing and still fails; a throwing `add` never takes the run down', async () => {
    const failing = spentClient({ complete: async () => Promise.reject(new Error('no')) } as unknown as AiClient, () => undefined);
    await expect(failing.complete({} as never)).rejects.toThrow('no');
    const loud = spentClient({ complete: async () => result(3) } as unknown as AiClient, () => {
      throw new Error('full');
    });
    expect((await loud.complete({} as never)).charged).toBe(3);
  });
});

describe('spentRounded', () => {
  it('one decimal under 10 (never 0), whole numbers above', () => {
    expect(spentRounded(0.052)).toBe(0.1);
    expect(spentRounded(4.75)).toBe(4.8);
    expect(spentRounded(38.4)).toBe(38);
  });
});
