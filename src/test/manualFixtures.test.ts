import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { exportDocxBuffer } from '@/export/docx';
import { documentShape } from '@/model/documentShape';
import { resolveFlow } from '@/model/flow';
import { optionLayoutTally } from '@/registry/mcqLayouts';
import { parseWorksheet } from '@/storage/document';

/*
 * `test-fixtures/manual/` holds documents a person opens in the app by hand
 * (README there). They are not frozen evidence like `corpus/`; this only proves they
 * still open through the app's own load path, keep their shape, and export.
 */
const DIR = 'test-fixtures/manual';
const load = (name: string) => parseWorksheet(readFileSync(`${DIR}/${name}.json`, 'utf8'));
const shape = (name: string) =>
  resolveFlow(load(name))
    .filter((i) => i.type === 'question' || i.element.kind === 'pageBreak')
    .map((i) => (i.type === 'question' ? 'Q' : '|'))
    .join('');

describe('manual test documents', () => {
  it('lists the files', () => {
    expect(readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()).toEqual([
      'issue-4-many-breaks.json',
      'issue-4-repro.json',
      'key-line-spacing-mix.json',
      'lq-gap-answer-lines.json',
      'lq-gap-mixed.json',
      'lq-gap-paper1.json',
      'mixed-for-anonymiser.json',
      'option-layout-mix.json',
      'page-flow-mix.json',
      'question-gap-mix.json',
      'table-justify-mix.json',
      'thumb-answer-lines.json',
      'word-typing-mix.json',
    ]);
  });

  it('lq-gap-*: long questions with answer lines, MC and long questions with an MC number, an MC Paper 1 (k-0835)', () => {
    const lined = load('lq-gap-answer-lines');
    expect(lined.questions.map((q) => q.type)).toEqual(['structured', 'structured', 'structured']);
    expect(lined.layout.map((element) => element.kind)).toEqual(['answerLines']);
    const mixed = load('lq-gap-mixed');
    expect(mixed.questions.map((q) => q.type)).toEqual([...Array(6).fill('mcq'), 'structured', 'structured', 'structured']);
    expect([mixed.examGapLines, mixed.longGapLines]).toEqual([3, undefined]);
    expect(load('lq-gap-paper1').questions.every((q) => q.type === 'mcq')).toBe(true);
  });

  it('issue-4-repro: 24 MCs, breaks after Q4 and Q5', () => {
    expect(shape('issue-4-repro')).toBe(`QQQQ|Q|${'Q'.repeat(19)}`);
  });

  it('issue-4-many-breaks: break first and last, two in a row, a lone question', () => {
    expect(shape('issue-4-many-breaks')).toBe('|QQ|Q||Q|QQQ|Q|');
  });

  it('mixed-for-anonymiser: combination MC, table, image, long text, structured', () => {
    const w = load('mixed-for-anonymiser');
    const json = JSON.stringify(w.questions);
    expect(w.questions.some((q) => q.type === 'mcq' && (q.statements?.length ?? 0) === 3)).toBe(true);
    expect(w.questions.some((q) => q.type === 'structured')).toBe(true);
    expect(json).toContain('"kind":"table"');
    expect(json).toContain('"kind":"image"');
  });

  it('option-layout-mix: four MC questions, two already set by hand, one with figure options', () => {
    const w = load('option-layout-mix');
    expect(w.questions.map((q) => q.type)).toEqual(['mcq', 'mcq', 'mcq', 'mcq', 'structured']);
    expect(shape('option-layout-mix')).toBe('QQ|QQQ'); // two pages, so the thumbnail strip shows
    expect(optionLayoutTally(w)).toEqual({ total: 4, stacked: 2, inline: 1, columns2: 1 });
    const figures = w.questions[3];
    expect(figures.type === 'mcq' && figures.options.every((option) => option.blocks?.[0]?.kind === 'diagram')).toBe(true);
  });

  it('question-gap-mix: a classroom worksheet of ten MC then three structured questions, no number set', () => {
    const w = load('question-gap-mix');
    expect(documentShape(w)).toBe('classroom');
    expect(w.questions.map((q) => q.type)).toEqual([...Array(10).fill('mcq'), ...Array(3).fill('structured')]);
    // Nothing chosen yet: the paper prints one line between questions, as every saved paper does.
    expect(w.examGapLines).toBeUndefined();
    expect(w.questions.some((q) => q.gapBefore !== undefined)).toBe(false);
    expect(shape('question-gap-mix')).toBe('Q'.repeat(13));
    // What stands above each structured question: an MC (another kind), a like question, a note.
    const flow = resolveFlow(w).map((i) => (i.type === 'question' ? i.question.type : i.element.kind));
    expect(flow[0]).toBe('section');
    expect(flow.slice(-5)).toEqual(['mcq', 'structured', 'structured', 'text', 'structured']);
  });

  it('page-flow-mix: five structured questions in two sections and an MC, nothing asked of the page yet', () => {
    const w = load('page-flow-mix');
    expect(documentShape(w)).toBe('classroom');
    expect(w.questions.map((q) => q.type)).toEqual([...Array(5).fill('structured'), 'mcq']);
    // Nothing set: it prints as every paper saved before the page choices existed.
    expect(w.questions.some((q) => q.startOnNewPage !== undefined || q.keepOnOnePage !== undefined)).toBe(false);
    const flow = resolveFlow(w).map((i) => (i.type === 'question' ? 'Q' : i.element.kind === 'section' ? 'S' : '?'));
    // A heading above Q1 and one above Q4: the second goes with Q4 when it starts a page.
    expect(flow.join('')).toBe('SQQQSQQQ');
  });

  it('table-justify-mix: three tables whose cells hold sentences, every cell as saved before Justify', () => {
    const w = load('table-justify-mix');
    expect(w.questions.map((q) => q.type)).toEqual(['structured', 'structured', 'mcq']);
    const tables = w.questions.flatMap((q) => q.blocks ?? []).filter((block) => block.kind === 'table');
    expect(tables).toHaveLength(4);
    // Nothing is justified yet: a cell is flush left, centred or flush right, as ever.
    const aligns = tables.flatMap((table) => table.rows.flatMap((row) => row.cells.map((cell) => cell.align)));
    expect(aligns).not.toContain('justify');
    expect(new Set(aligns)).toEqual(new Set([undefined, 'center', 'right']));
    // The description column holds sentences long enough to wrap in its cell.
    expect(tables[0].rows[1].cells[1].text.en[0].text.length).toBeGreaterThan(120);
    expect(shape('table-justify-mix')).toBe('QQ|Q'); // two pages, so the page rail draws its thumbnails
  });

  it('key-line-spacing-mix: six MC and two structured questions, line spacing left at Single, a fraction in the key', () => {
    const w = load('key-line-spacing-mix');
    expect(w.questions.map((q) => q.type)).toEqual([...Array(6).fill('mcq'), 'structured', 'structured']);
    // Nothing chosen yet: the harness sets Line spacing through Setup, as a teacher does.
    expect(w.lineSpacing).toBeUndefined();
    // The key's notes hold k-0479's stacked fraction, and the DRQ carries k-0475's EC table.
    const json = JSON.stringify(w.questions);
    expect(json).toContain('"fraction":"den"');
    expect(json).toContain('"ec"');
  });

  it('thumb-answer-lines: a no-part LQ with 11 lines, (a) and (b)(i)/(ii), a table, a diagram, long answer spaces (k-0976)', () => {
    const w = load('thumb-answer-lines');
    expect(w.questions.map((q) => q.type)).toEqual(['structured', 'structured', 'structured']);
    const [q1, q2, q3] = w.questions;
    if (q1.type !== 'structured' || q2.type !== 'structured' || q3.type !== 'structured') throw new Error('structured');
    expect([q1.parts.length, q1.answerSpace]).toEqual([0, 11]);
    expect(q2.parts[1].subParts?.map((sub) => sub.answerSpace)).toEqual([5, 5]);
    expect(q3.parts.map((part) => part.answerSpace)).toEqual([14, 12]); // runs Q3 across pages 2–3
    const kinds = JSON.stringify(w.questions);
    expect(kinds).toContain('"kind":"table"');
    expect(kinds).toContain('"kind":"diagram"');
    expect(shape('thumb-answer-lines')).toBe('QQQ'); // no forced break: the paginator cuts Q3 itself
  });

  it('every manual document exports a .docx', async () => {
    for (const name of ['issue-4-repro', 'issue-4-many-breaks', 'key-line-spacing-mix', 'mixed-for-anonymiser', 'option-layout-mix', 'page-flow-mix', 'question-gap-mix', 'table-justify-mix', 'thumb-answer-lines', 'word-typing-mix']) {
      const bytes = await exportDocxBuffer(load(name), { language: 'bilingual', version: 'student' });
      expect(bytes.length, name).toBeGreaterThan(2000);
    }
  });
});
