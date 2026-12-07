import { describe, expect, it } from 'vitest';
import { createImageBlock, createParagraphBlock, createPart, createStructuredQuestion, createWorksheet } from '@/model/factories';
import type { BiText, ContentBlock, StructuredQuestion } from '@/model/types';
import { asksForDiagram, figureMention, refusesDiagram } from './cues';
import { triageQuestion } from './triage';

/**
 * What the k-0764 live set (real school mock Paper 2s through the app's own import) taught the
 * free reading, before any call was paid for. Wording invented here, in the papers' patterns.
 */

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==';
const bi = (en: string, zh = ''): BiText => ({ en: [{ text: en }], zh: zh ? [{ text: zh }] : [] });

describe('"without using a diagram": no drawing is made', () => {
  it('reads the refusal in English and 中文, and not in an ordinary ask', () => {
    for (const text of [
      'Explain your answer without using a diagram.',
      'Without using any diagram, explain how the policy would affect property prices.',
      'WITHOUT using a diagram, explain the change.',
      'No diagram is required.',
      'Do not draw a diagram.',
    ]) {
      expect(refusesDiagram(text), text).toBe(true);
    }
    for (const text of ['毋須繪圖，解釋政策對樓價的影響。', '試解釋你的答案（不用畫圖）。', '無須使用圖表，解釋其變化。']) {
      expect(refusesDiagram(text), text).toBe(true);
    }
    for (const text of ['With the aid of a diagram, explain the change.', 'Explain with a diagram.', '試以圖解釋價格的變化。', 'Indicate the gap in Figure 2.']) {
      expect(refusesDiagram(text), text).toBe(false);
      expect(asksForDiagram(text), text).toBe(true);
    }
  });

  it('a part that says not to draw gets no job even when its answer talks of shifts, and the figure is still copied', () => {
    const picture = { ...createImageBlock(PNG, 320, 240), pictureWords: ['Rental index', '2018', '2019', '2020'] };
    const q: StructuredQuestion = {
      ...createStructuredQuestion(),
      blocks: [createParagraphBlock(bi('The chart below shows the rental index for private housing.')), picture],
      parts: [
        { ...createPart(), blocks: [createParagraphBlock(bi('Without using a diagram, explain how the trend in rents may change the waiting time.'))], answer: bi('Rents rose, so the demand for public housing shifted to the right and the waiting time rose.') },
        { ...createPart(), blocks: [createParagraphBlock(bi('Can we conclude that demand was inelastic? Explain your answer without using a diagram.'))], answer: bi('No. The demand curve shifted to the left, as the diagram would show.') },
      ],
    };
    const ws = { ...createWorksheet(), questions: [q] };
    const t = triageQuestion(ws, q.id, ['en'])!;
    expect(t.jobs.map((j) => j.kind)).toEqual(['recreate']);
    expect(t.skips).toEqual([]);
  });
});

describe(`"Illustrate in a diagram … in the diagram": the student's own diagram, not a missing figure`, () => {
  it(`a bare "the diagram" after the ask brings one in is the student's; a pointed one still points`, () => {
    expect(figureMention('Illustrate the situation in a diagram. Indicate the changes in domestic production in the diagram.')).toBeNull();
    expect(figureMention('With the aid of a diagram, explain the change. Label the new equilibrium on the diagram.')).toBeNull();
    expect(figureMention('Draw the new equilibrium on the diagram.')).toEqual({ label: '', words: 'the diagram' });
    expect(figureMention('Illustrate the change in a diagram, using the diagram below as a start.')).toEqual({ label: '', words: 'the diagram below' });
    expect(figureMention('Draw a diagram. Then shade the loss in Figure 2.')?.label).toBe('Figure 2');
  });

  it('the question gets one model answer diagram, not a missing figure with a drawing on it', () => {
    const q: StructuredQuestion = {
      ...createStructuredQuestion(),
      blocks: [createParagraphBlock(bi('A small open economy increases the unit tariff imposed on Good X.'))],
      parts: [
        {
          ...createPart(),
          blocks: [createParagraphBlock(bi('Illustrate the situation in a diagram. Indicate the changes in domestic production and consumption in the diagram.'))],
          answer: bi('The world price plus tariff rises from Pw+T1 to Pw+T2. Domestic production rises from Q1 to Q2 and consumption falls from Q3 to Q4.'),
        },
      ],
    };
    const ws = { ...createWorksheet(), questions: [q] };
    expect(triageQuestion(ws, q.id, ['en'])!.jobs.map((j) => j.kind)).toEqual(['model']);
  });
});

describe('a part that names "Figure 2" printed in a sibling part', () => {
  const figure = () => ({ ...createImageBlock(PNG, 320, 240), pictureWords: ['Price level', 'AD', 'SRAS', 'LRAS', 'Yf', 'Real output'] });
  const part = (text: string, answer: string, blocks: ContentBlock[] = []) => ({ ...createPart(), blocks: [createParagraphBlock(bi(text)), ...blocks], answer: bi(answer) });

  it('reads the question\'s one figure: both parts draw on it, each on a copy in its own answer', () => {
    const picture = figure();
    const q: StructuredQuestion = {
      ...createStructuredQuestion(),
      blocks: [createParagraphBlock(bi('There exists a deflationary (output) gap in Country A.'))],
      parts: [
        part('Indicate the deflationary (output) gap in Figure 2.', 'Equilibrium output Y1 < full-employment output Yf on LRAS.'),
        part('Country B imposed a tariff on Country A’s exports. Explain the effect on the gap with the aid of Figure 2.', 'Exports fall, so AD shifts to the left to AD1 and the gap widens.', [picture]),
      ],
    };
    const ws = { ...createWorksheet(), questions: [q] };
    const t = triageQuestion(ws, q.id, ['en'])!;
    expect(t.jobs.map((j) => [j.kind, j.part, j.kind === 'answer' ? [j.on, j.mode] : null])).toEqual([
      ['recreate', '(b)', null],
      ['answer', '(a)', [{ kind: 'job', jobId: `recreate:${picture.id}` }, 'copy']],
      ['answer', '(b)', [{ kind: 'job', jobId: `recreate:${picture.id}` }, 'copy']],
    ]);
  });

  it('with two figures in other parts, a named one is not guessed', () => {
    const q: StructuredQuestion = {
      ...createStructuredQuestion(),
      blocks: [createParagraphBlock(bi('An economy.'))],
      parts: [
        part('Indicate the gap in Figure 2.', 'Y1 < Yf.'),
        part('Explain with the aid of Figure 3.', 'AD shifts to the left to AD1.', [figure()]),
        part('Explain with the aid of Figure 4.', 'SRAS shifts to the left to SRAS1.', [figure()]),
      ],
    };
    const ws = { ...createWorksheet(), questions: [q] };
    const t = triageQuestion(ws, q.id, ['en'])!;
    expect(t.skips.map((s) => [s.part, s.reason])).toEqual([['(a)', 'severalFigures']]);
  });
});
