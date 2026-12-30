import { describe, expect, it } from 'vitest';
import { resolveMessages } from '@/i18n/catalogue';
import type { InlineRun, StructuredQuestion } from '@/model/types';
import type { StyleSide } from '../check';
import { lqStyleQuestionOf } from './adapt';
import { allTexts, checkLqStyle, type LqStyleFinding, type LqStyleQuestion } from './check';
import { commandsOf, countWords, pointsAsked } from './commands';
import CASES from './lqCases.json';
import { lqFindingText } from './findingText';
import { LQ_STYLE_MESSAGES } from './messages';

/**
 * The long-question rules are the dse-econ-wording skill's (k-0837): `lqCases.json` is its own
 * answers (dseword 0.2.1+) on cases written for it, copied by `scripts/sync-lq-style.mjs`. The port
 * must give the same commands, point counts, findings and words for every case.
 */
interface CommandCase {
  side: StyleSide;
  text: string;
  want: string[];
  fine: string[];
}
interface CountCase {
  side: StyleSide;
  text: string;
  want: string[];
}
interface FindingCase {
  model: LqStyleQuestion;
  want: LqStyleFinding[];
  text: Array<{ en: string; zh: string }>;
}
const cases = CASES as unknown as { version: string; commands: CommandCase[]; counts: CountCase[]; findings: FindingCase[] };

/**
 * The one way the editor's 中文 words differ from the skill's, by the editor's interface rule
 * (`docs/design/ui-language.md`: "Paper 2" stays English; the skill, written for teachers' chats, says 卷二).
 */
const EDITOR_TERMS: ReadonlyArray<readonly [string, string]> = [['卷二', 'Paper 2 ']];
const editorTerms = (zh: string): string => EDITOR_TERMS.reduce((t, [skill, editor]) => t.replaceAll(skill, editor), zh);

describe("the long-question rules give the skill's answers (lqCases.json)", () => {
  it('reads every command as the skill does', () => {
    expect(cases.commands.length).toBeGreaterThan(40);
    for (const c of cases.commands) {
      expect(commandsOf(c.text, c.side), c.text).toEqual(c.want);
      expect(commandsOf(c.text, c.side, true), `${c.text} (fine)`).toEqual(c.fine);
    }
  });

  it('counts the points asked as the skill does', () => {
    expect(cases.counts.length).toBeGreaterThan(15);
    for (const c of cases.counts) expect(countWords(c.text, c.side), c.text).toEqual(c.want);
  });

  it('finds the same notes, with the same words, in both languages', () => {
    expect(cases.findings.length).toBeGreaterThan(20);
    const en = resolveMessages(LQ_STYLE_MESSAGES, 'en');
    const zh = resolveMessages(LQ_STYLE_MESSAGES, 'zh-HK');
    cases.findings.forEach((c, i) => {
      const got = checkLqStyle(c.model);
      expect(got, `case ${i}`).toEqual(c.want);
      got.forEach((f, j) => {
        expect(lqFindingText(f, en), `case ${i} ${f.id} en`).toBe(c.text[j].en);
        expect(lqFindingText(f, zh), `case ${i} ${f.id} zh`).toBe(editorTerms(c.text[j].zh));
      });
    });
  });
});

describe('ordinary words are not counts (wording 0.2.1)', () => {
  it('sums only the points an instruction asks for', () => {
    expect(pointsAsked('Give TWO reasons and ONE example.', 'en')).toBe(3);
    expect(pointsAsked('Explain why no one would buy the good.', 'en')).toBe(0);
    expect(pointsAsked('舉出兩個原因及一項例子。', 'zh')).toBe(3);
    expect(pointsAsked('解釋為什麼一個國家會出口該物品。', 'zh')).toBe(0);
  });
});

const runs = (text: string, bold = false): InlineRun[] => (text ? [{ text, ...(bold ? { bold } : {}) }] : []);
const para = (en: string, zh = '') => ({ kind: 'paragraph' as const, id: `p-${en.slice(0, 8)}-${zh.slice(0, 4)}`, text: { en: runs(en), zh: runs(zh) } });

function structured(over: Partial<StructuredQuestion>): StructuredQuestion {
  return { id: 'q1', type: 'structured', blocks: [], parts: [], ...over } as StructuredQuestion;
}

describe('an editor long question as the check reads it', () => {
  it('takes the stem, the parts and their marks, never answers or marking schemes', () => {
    const q = structured({
      blocks: [para('Suppose Country A sets a minimum wage of $50 an hour.', '假設甲國訂立每小時 $50 的最低工資。')],
      parts: [
        {
          id: 'a',
          blocks: [para('With the aid of a diagram, explain how the minimum wage affects employment.', '以一幅供需圖輔助，解釋最低工資會如何影響就業。')],
          marks: 4,
          answer: { en: runs('SECRET ANSWER'), zh: runs('秘密答案') },
        },
        {
          id: 'b',
          blocks: [para('Refer to your answer in (a).')],
          subParts: [
            { id: 'b1', blocks: [para('Will wage income rise? Explain your answer.')], marks: 2 },
            { id: 'b2', blocks: [para('Give ONE reason why the government may set a minimum wage.')], marks: 2 },
          ],
        },
      ],
    } as Partial<StructuredQuestion>);
    const model = lqStyleQuestionOf(q);
    expect(model.sides).toEqual(['en', 'zh']);
    expect(model.parts.map((p) => [p.label, p.marks])).toEqual([['a', 4], ['b', null], ['b(i)', 2], ['b(ii)', 2]]);
    expect(JSON.stringify(model)).not.toMatch(/SECRET|秘密/);
    expect(model.marks).toBeNull();
    expect(checkLqStyle(model).map((f) => f.id)).toEqual([]);
  });

  it('reads sub-parts marked as one group as one leaf, with no "marks missing" note', () => {
    const q = structured({
      parts: [
        {
          id: 'a',
          blocks: [para('Explain whether the price will change in each case.')],
          marks: 4,
          subParts: [
            { id: 'a1', blocks: [para('the cost of feed rises.')] },
            { id: 'a2', blocks: [para('more people keep hens.')] },
          ],
        },
      ],
    } as Partial<StructuredQuestion>);
    const model = lqStyleQuestionOf(q);
    expect(model.parts).toHaveLength(1);
    expect(model.parts[0].marks).toBe(4);
    expect(checkLqStyle(model).map((f) => f.id)).toEqual([]);
  });

  it('writes bold as **…** and a table as rows; a question with no parts keeps its own marks', () => {
    const q = structured({
      marks: 3,
      blocks: [
        { kind: 'paragraph', id: 'p', text: { en: [{ text: 'Explain why the price is ' }, { text: 'NOT', bold: true }, { text: ' falling.' }], zh: [] } },
        { kind: 'table', id: 't', rows: [{ cells: [{ text: { en: runs('Year'), zh: [] } }, { text: { en: runs('2024'), zh: [] } }] }] },
      ],
    } as unknown as Partial<StructuredQuestion>);
    const model = lqStyleQuestionOf(q);
    expect(model.blocks[0]).toEqual({ text: { en: 'Explain why the price is **NOT** falling.', zh: '' } });
    expect(model.blocks[1]).toEqual({ lines: { en: ['Year | 2024'], zh: [' | '] } });
    expect(model.marks).toBe(3);
    expect(model.sides).toEqual(['en']);
    expect(checkLqStyle(model).map((f) => f.id)).toEqual([]);
  });

  describe('a table inside a part (k-1198)', () => {
    const table = (...rows: Array<Array<readonly [string, string]>>) =>
      ({ kind: 'table', id: 't', rows: rows.map((cells) => ({ cells: cells.map(([en, zh]) => ({ text: { en: runs(en), zh: runs(zh) } })) })) });
    const found = (parts: unknown[]) => checkLqStyle(lqStyleQuestionOf(structured({ parts } as Partial<StructuredQuestion>)));
    const output = table([['Year', '年份'], ['2023', '2023']], [['Output (tonnes)', '產量（公噸）'], ['1,500', '1 500']]);
    const comma = [{ id: 'style.thousandsComma', params: { side: 'en', example: '1,500' } }];

    it('is read for house style, in the part, its lead-in, a sub-part and a group marked once', () => {
      const ask = para('Explain ONE reason for the change in output.', '解釋產量改變的一個原因。');
      expect(found([{ id: 'a', marks: 2, blocks: [ask, output] }])).toEqual(comma);
      expect(found([{ id: 'a', marks: 2, blocksBefore: [output], blocks: [ask] }])).toEqual(comma);
      expect(found([{ id: 'a', blocks: [para('Refer to the table.')], subParts: [{ id: 'a1', marks: 2, blocks: [output, ask] }] }])).toEqual(comma);
      expect(found([{ id: 'a', marks: 2, blocks: [ask], subParts: [{ id: 'a1', blocks: [output] }] }])).toEqual(comma);
      const zh = table([['Output', '产量'], ['20', '20']]);
      expect(found([{ id: 'a', marks: 2, blocks: [ask, zh] }]).map((f) => f.id)).toEqual(['style.zhSimplified']);
    });

    it('is read in paper order, between the texts around it', () => {
      const model = lqStyleQuestionOf(
        structured({ parts: [{ id: 'a', marks: 2, blocks: [para('Study the table.'), output, para('Explain the change.')] }] } as Partial<StructuredQuestion>),
      );
      expect(allTexts(model, 'en')).toEqual(['Study the table.', 'Year | 2023', 'Output (tonnes) | 1,500', 'Explain the change.']);
      expect(model.parts[0].text.en).toBe('Study the table.\nExplain the change.');
    });

    it('never gives the part its command word or the points it asks for', () => {
      // The cells alone would read as "Calculate" and as THREE points; the part itself asks nothing.
      const cells = table([['Calculate the THREE costs.', '計算成本。']]);
      expect(found([{ id: 'a', marks: 2, blocks: [para('the cost of feed rises.'), cells] }])).toEqual([{ id: 'lq.noCommand', params: { label: '(a)' } }]);
      expect(found([{ id: 'a', marks: 2, blocks: [cells, para('Explain ONE reason for the change in output.')] }])).toEqual([]);
    });
  });
});
