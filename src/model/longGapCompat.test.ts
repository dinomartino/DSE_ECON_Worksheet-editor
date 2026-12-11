import { describe, expect, it } from 'vitest';
import '@/registry';
import { createMcqQuestion, createStructuredQuestion } from '@/model/factories';
import { createWorksheetFrom } from '@/model/newWorksheet';
import { worksheetClipboardHtml } from '@/export/clipboard';
import { buildDocxParts } from '@/export/docx';
import { BLANK_LINE_PT } from '@/render/ir';
import { renderWorksheet } from '@/render/worksheet';
import { parseWorksheet, stringifyWorksheet } from '@/storage/document';
import type { Worksheet } from '@/model/types';

/**
 * Long questions got their own number in k-0835 (u-sgko): `examGapLines` spaces MC questions,
 * `longGapLines` long ones, absent = one line. Before it, one `examGapLines` spaced both, so a
 * file that holds it and no `longGapLines` must keep its long questions where they were, and a
 * file this build saves must reload exactly as it was in memory (`foldLegacyLongGap`,
 * `storeLongGap` in `migrations.ts`).
 */

/** Two MC then two structured questions, as an older build would have saved them. */
function mixed(extra: Partial<Worksheet> = {}): Worksheet {
  const questions = [createMcqQuestion(), createMcqQuestion(), createStructuredQuestion(), createStructuredQuestion()];
  return {
    ...createWorksheetFrom({ documentType: 'classroom', sections: false, seedSample: false }),
    questions,
    layout: [],
    flow: questions.map((q) => ({ type: 'question' as const, id: q.id })),
    ...extra,
  };
}

/** The blank lines above each question, as the page draws them. */
function gaps(worksheet: Worksheet): number[] {
  return renderWorksheet(worksheet, { language: 'en', version: 'student' }).questions.map((q) => {
    const node = q.nodes[0];
    return (node.kind === 'text' ? (node.format?.spaceBefore ?? 0) : 0) / BLANK_LINE_PT;
  });
}

/** A file as an older build wrote it: the JSON of a document with only `examGapLines`. */
function olderFile(examGapLines: number): string {
  const doc = mixed({ examGapLines });
  return JSON.stringify({ ...doc, longGapLines: undefined }, null, 2);
}

describe('a paper saved before long questions had their own number', () => {
  it('keeps its long questions at its one number, and the MC run too', () => {
    const opened = parseWorksheet(olderFile(3));
    expect(opened.examGapLines).toBe(3);
    expect(opened.longGapLines).toBe(3);
    expect(gaps(opened).slice(1)).toEqual([3, 1, 3]);
  });

  it('saves byte for byte when untouched', () => {
    for (const lines of [1, 2, 3, 6]) {
      const text = stringifyWorksheet(parseWorksheet(olderFile(lines)));
      expect(stringifyWorksheet(parseWorksheet(text)), String(lines)).toBe(text);
      expect(text, String(lines)).not.toContain('longGapLines');
    }
  });

  it('reads a number of one line or less as the default, so nothing is stored for it', () => {
    for (const lines of [0, 1]) expect('longGapLines' in parseWorksheet(olderFile(lines)), String(lines)).toBe(false);
  });

  it('prints as before: the render the page, the .docx and Copy for Word all read', () => {
    const before = mixed({ examGapLines: 4, longGapLines: 4 });
    const after = parseWorksheet(olderFile(4));
    expect(gaps(after)).toEqual(gaps(before));
  });
});

describe('a paper saved by this build', () => {
  it('keeps long questions at one line beside an MC number, through save and load', () => {
    const doc = mixed({ examGapLines: 3 });
    expect(gaps(doc).slice(1)).toEqual([3, 1, 1]);
    const text = stringifyWorksheet(doc);
    expect(JSON.parse(text).longGapLines).toBe(1);
    const back = parseWorksheet(text);
    expect('longGapLines' in back).toBe(false);
    expect(gaps(back)).toEqual(gaps(doc));
  });

  it('writes the same gaps into the .docx and Copy for Word as the page draws', () => {
    // Three lines (720 twips, 36pt) above the second MC only; the long questions take one line.
    const doc = mixed({ examGapLines: 3 });
    const count = (text: string, needle: string) => text.split(needle).length - 1;
    expect(count(buildDocxParts(doc, { language: 'en', version: 'student' }).documentXml, 'w:before="720"')).toBe(1);
    expect(count(worksheetClipboardHtml(doc, { language: 'en', version: 'student' }), 'margin-top:36pt;')).toBe(1);
    const wide = mixed({ examGapLines: 3, longGapLines: 3 });
    expect(count(buildDocxParts(wide, { language: 'en', version: 'student' }).documentXml, 'w:before="720"')).toBe(2);
    expect(count(worksheetClipboardHtml(wide, { language: 'en', version: 'student' }), 'margin-top:36pt;')).toBe(2);
  });

  it('round-trips every pair of numbers to the same document', () => {
    for (const examGapLines of [undefined, 1, 2, 4]) {
      for (const longGapLines of [undefined, 2, 4]) {
        const doc = mixed({
          ...(examGapLines === undefined ? {} : { examGapLines }),
          ...(longGapLines === undefined ? {} : { longGapLines }),
        });
        const back = parseWorksheet(stringifyWorksheet(doc));
        const name = `exam ${examGapLines}, long ${longGapLines}`;
        expect(back.examGapLines, name).toBe(examGapLines);
        expect(back.longGapLines, name).toBe(longGapLines);
        expect(gaps(back), name).toEqual(gaps(doc));
      }
    }
  });

  it('stores nothing new on a paper that set no number', () => {
    expect(stringifyWorksheet(mixed())).not.toContain('GapLines');
  });
});
