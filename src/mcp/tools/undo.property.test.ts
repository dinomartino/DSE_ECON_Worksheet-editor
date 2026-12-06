import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { PROPERTY_SEED } from '@/test/property';
import { computeNumbering } from '@/model/numbering';
import { collectTexts } from '@/model/textWalk';
import { stringifyWorksheet } from '@/storage/document';
import { useWorksheetStore } from '@/store/worksheetStore';
import { LQ, MC, openInStore, samplePaper } from '../testKit';
import type { McpChange, ToolContext } from '../types';
import { addQuestions } from './addQuestions';
import { editText } from './editText';
import { setTopicScope } from './setTopicScope';
import { setTopics } from './setTopics';

/**
 * u-ql9k "tes with undo": whatever the AI does, one ⌘Z per change it reported takes the paper
 * back to exactly what it was, byte for byte as saved.
 */

type Op =
  | { tool: 'add'; mc: boolean; after: number }
  | { tool: 'edit'; question: number; text: string }
  | { tool: 'topics'; question: number; codes: string[]; mode: 'replace' | 'add' | 'remove' }
  | { tool: 'scope'; codes: string[] | null };

const CODES = ['A', 'B', 'C', 'C.ped', 'D', 'E', 'F', 'EL1'];
const op: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ tool: fc.constant('add' as const), mc: fc.boolean(), after: fc.integer({ min: 0, max: 6 }) }),
  fc.record({ tool: fc.constant('edit' as const), question: fc.integer({ min: 1, max: 6 }), text: fc.string({ minLength: 1, maxLength: 30 }) }),
  fc.record({
    tool: fc.constant('topics' as const),
    question: fc.integer({ min: 1, max: 6 }),
    codes: fc.subarray(CODES, { minLength: 0, maxLength: 3 }),
    mode: fc.constantFrom('replace' as const, 'add' as const, 'remove' as const),
  }),
  fc.record({ tool: fc.constant('scope' as const), codes: fc.option(fc.subarray(CODES, { minLength: 1, maxLength: 3 }), { nil: null }) }),
);

async function run(o: Op, ctx: ToolContext) {
  const ws = useWorksheetStore.getState().worksheet;
  switch (o.tool) {
    case 'add':
      return addQuestions.run({ questions: [o.mc ? MC : LQ], ...(o.after ? { after: o.after } : {}) }, ctx);
    case 'edit': {
      const q = computeNumbering(ws).questions.find((n) => n.number === o.question);
      const slot = q && collectTexts(ws).find((s) => s.questionId === q.question.id && s.kind === 'stem');
      if (!slot) return null;
      const { fromRuns } = await import('@/generate/validate');
      return editText.run({ path: slot.path, side: 'en', expected: fromRuns(slot.text.en), text: o.text }, ctx);
    }
    case 'topics':
      return setTopics.run({ number: o.question, topics: o.codes, mode: o.mode }, ctx);
    case 'scope':
      return setTopicScope.run(o.codes ? { topics: o.codes } : { all: true }, ctx);
  }
}

describe('MCP writes and undo (property)', () => {
  it('undoing each reported change returns the paper exactly as it was', async () => {
    const runs: Array<Op[]> = fc.sample(fc.array(op, { minLength: 1, maxLength: 8 }), { seed: 759, numRuns: 40 });
    for (const ops of runs) {
      const changes: McpChange[] = [];
      const base = openInStore(samplePaper());
      const ctx: ToolContext = { ...base, onChange: (c) => changes.push(c) };
      const original = stringifyWorksheet(useWorksheetStore.getState().worksheet);
      for (const o of ops) await run(o, ctx);
      for (let i = 0; i < changes.length; i++) useWorksheetStore.getState().undo();
      expect(stringifyWorksheet(useWorksheetStore.getState().worksheet)).toBe(original);
      expect(useWorksheetStore.getState().canUndo()).toBe(false);
    }
  });

  it('a change is reported exactly when the paper changed', async () => {
    // `holds` takes sync properties only; same fixed seed.
    await fc.assert(
      fc.asyncProperty(op, async (o) => {
        const changes: McpChange[] = [];
        const ctx: ToolContext = { ...openInStore(samplePaper()), onChange: (c) => changes.push(c) };
        const before = useWorksheetStore.getState().worksheet;
        await run(o, ctx);
        const moved = useWorksheetStore.getState().worksheet !== before;
        expect(changes.length).toBe(moved ? 1 : 0);
      }),
      { seed: PROPERTY_SEED, numRuns: 60 },
    );
  });
});
