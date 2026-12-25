import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { worksheetClipboardHtml } from '@/export/clipboard';
import { eastAsiaFamilies } from './fonts';
import { createWorksheet } from './factories';
import { migrate } from './migrations';
import { plainValue, withSafeValues } from './safeValues';
import type { Worksheet } from './types';

const PIXEL = 'data:image/png;base64,iVBORw0KGgo=';
const bi = (en: string) => ({ en: [{ text: en }], zh: [] });

/** A saved paper with `fields` over it, read as any file is. */
const read = (fields: Record<string, unknown>): Worksheet =>
  migrate(JSON.parse(JSON.stringify({ ...createWorksheet(), ...fields })));
const stem = (block: Record<string, unknown>) => ({
  questions: [{ id: 'q', type: 'structured', blocks: [{ id: 'b', ...block }], parts: [] }],
});
const block = (worksheet: Worksheet) => worksheet.questions[0].blocks[0] as unknown as Record<string, never>;

describe('values in a paper from outside', () => {
  it('leaves every published paper exactly as it was, the same object', () => {
    const folders = ['src/test/corpus', 'test-fixtures/manual'];
    let papers = 0;
    for (const folder of folders) {
      for (const name of readdirSync(folder).filter((file) => file.endsWith('.json'))) {
        const stored = JSON.parse(readFileSync(`${folder}/${name}`, 'utf8')) as unknown;
        if (!stored || typeof stored !== 'object' || !('questions' in stored) || !('title' in stored)) continue;
        papers += 1;
        expect(withSafeValues(stored as Worksheet), name).toBe(stored);
      }
    }
    expect(papers).toBeGreaterThan(8);
  });

  it('drops a colour, size or alignment that is not one, and keeps the words', () => {
    const bad = 'red"><b>x</b>';
    const paper = read({
      answerColor: bad,
      baseFontSize: bad,
      fonts: { latin: `Arial${bad}`, eastAsia: 'PMingLiU' },
      ...stem({ kind: 'paragraph', text: { en: [{ text: 'Kept', color: bad, fontSize: bad, vertAlign: bad }], zh: [] }, format: { align: bad, spaceAfter: '5' } }),
    });
    expect(block(paper).text).toEqual({ en: [{ text: 'Kept' }], zh: [] });
    expect(block(paper).format).toEqual({});
    expect(paper.answerColor).toBeUndefined();
    expect(paper.baseFontSize).toBeUndefined();
    expect(paper.fonts).toEqual({ latin: 'Times New Roman', eastAsia: 'PMingLiU' });
    expect(JSON.stringify(paper)).not.toContain('<b>');
  });

  it('keeps a one-word value this build does not know, which a newer build may have written', () => {
    const paper = read(stem({ kind: 'paragraph', text: bi('x'), format: { align: 'start', color: 'accent-2' } }));
    expect(block(paper).format).toEqual({ align: 'start', color: 'accent-2' });
  });

  it('keeps a picture held in the paper and empties one that is an address, in diagrams too', () => {
    const image = (src: string) => read(stem({ kind: 'image', src, widthPx: 10, heightPx: 10, altText: bi('A chart') }));
    expect(block(image(PIXEL)).src).toBe(PIXEL);
    const remote = block(image('https://example.com/a.png'));
    expect(remote.src).toBe('');
    expect(remote.altText).toEqual(bi('A chart'));
    const diagram = read(stem({ kind: 'diagram', widthPx: 10, heightPx: 10, altText: bi('x'), diagram: { forum: { image: { src: 'https://example.com/a.png' } } } }));
    expect(JSON.stringify(diagram)).not.toContain('example.com');
  });

  it('limits counts that are looped over', () => {
    const table = read(stem({ kind: 'table', rows: [{ id: 'r', cells: [{ id: 'c', text: bi('x'), colSpan: 1e9, rowSpan: 1e9 }] }] }));
    const cell = (block(table).rows as unknown as Array<{ cells: Array<{ colSpan: number; rowSpan: number }> }>)[0].cells[0];
    expect(cell.colSpan).toBeLessThanOrEqual(200);
    expect(cell.rowSpan).toBeLessThanOrEqual(1000);
    const paper = read({ layout: [{ kind: 'answerLines', id: 'l', lines: 3_000_000 }, { kind: 'answerSpace', id: 'm', lines: '9999999' }] });
    expect(paper.layout.map((element) => (element as { lines: number }).lines)).toEqual([500, 1]);
  });

  it('gives a picture with no description and a list that is not one what they are read with', () => {
    const paper = read(stem({ kind: 'image', src: PIXEL, widthPx: 'wide', heightPx: '9' }));
    expect(block(paper).altText).toEqual({ en: [], zh: [] });
    expect(read({ questions: 'none', layout: [null, 5], title: 7, name: 7 })).toMatchObject({ questions: [], layout: [], title: { en: [], zh: [] } });
    expect(read({ name: 7 }).name).toBeUndefined();
  });

  it('puts nothing but the value into markup even for a paper that skipped the check', () => {
    const bad = 'red"><b>x</b>';
    const worksheet = {
      ...createWorksheet(),
      baseFontSize: bad,
      fonts: { latin: bad, eastAsia: bad },
      flow: [{ type: 'question', id: 'q' }],
      ...stem({ kind: 'paragraph', text: { en: [{ text: 'Words', color: bad, fontSize: bad, fonts: { latin: bad, eastAsia: bad } }], zh: [] }, format: { align: bad, color: bad } }),
    } as unknown as Worksheet;
    const html = worksheetClipboardHtml(worksheet, { language: 'en', version: 'student' }, new Map());
    expect(html).toContain('Words');
    expect(html).not.toContain('<b>');
  });

  it('writes the values the app stores unchanged', () => {
    for (const value of ['FF0000', 'center', 10.5, -3, 1e-7, 'bottom', '#4A30C2']) expect(plainValue(value)).toBe(String(value));
  });

  it('reads a font named after a built-in property as a font', () => {
    expect(eastAsiaFamilies('constructor')).toEqual(['constructor']);
  });
});

describe('a paper with pieces missing', () => {
  it('opens with what is there', () => {
    const paper = read({
      title: { en: 'Typed by hand', zh: null },
      questions: [
        { id: 'a', type: 'structured', parts: null },
        { id: 'b', type: 'mcq' },
        { id: 'c', type: 'structured', blocks: [], parts: [{ id: 'p' }] },
      ],
    });
    expect(paper.title).toEqual({ en: [{ text: 'Typed by hand' }], zh: [] });
    expect(paper.questions).toMatchObject([{ blocks: [], parts: [] }, { blocks: [], options: [] }, { parts: [{ blocks: [] }] }]);
  });
});
