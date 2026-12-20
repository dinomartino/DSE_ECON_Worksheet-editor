import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { keepTogetherRuns } from '@/components/preview/AnswerKeyPreview';
import { exportAnswerKeyDocxBuffer } from '@/export/docx';
import {
  ANSWER_KEY_PRESET_IDS,
  hasAnswerKeyChanges,
  normalizeAnswerKeyLayout,
  resolveAnswerKeyLayout,
  withAnswerKeySetting,
} from '@/model/answerKeyLayout';
import { plain } from '@/model/text';
import type { AnswerKeyLayout, AnswerKeyPreset, LanguageMode, Worksheet } from '@/model/types';
import { buildKeyLineSpacingPaper } from '@/test/keyLineSpacingFixture';
import { answerKeyView, renderAnswerKey } from './answerKey';
import type { RenderNode } from './ir';
import { renderMarkScheme } from './markScheme';

/**
 * Blank lines in the answer key by default (u-a25c, the user's screenshots of 評卷參考: "add
 * an empty blank by default" so it is easier to read): a blank line between numbered MC
 * explanations; under a long question's number; between its parts and sub-parts; above a
 * marking scheme's second and later group headings ("Advantage:" / "Disadvantage:") and
 * "Levels of performance". On in every style, saved keys included; Layout → "Blank lines
 * between answers" turns it off (`AnswerKeyLayout.blankLines: false`), and then the key is
 * the one it printed before. The paper's teacher version is not touched.
 */

const LANGUAGES: LanguageMode[] = ['en', 'zh', 'bilingual'];

const keyed = (preset: AnswerKeyPreset, extra: AnswerKeyLayout = {}): Worksheet => ({
  ...buildKeyLineSpacingPaper(),
  answerKeyLayout: { preset, ...extra },
});

/** One line per node: a blank line as `---` (`--- keep` keeps with the next), text by its English. */
function outline(nodes: RenderNode[]): string[] {
  return nodes.map((node) => {
    if (node.kind === 'spacer') return node.keepNext ? '--- keep' : '---';
    if (node.kind === 'text') return plain(node.text.en).slice(0, 24).trim();
    if (node.kind === 'columns') return node.cells.map((cell) => plain(cell.text.en)).join(' ').slice(0, 24).trim();
    return `[${node.kind}]`;
  });
}

/** The lines from `from` up to (not including) `to`. */
function slice(lines: string[], from: string, to?: string): string[] {
  const start = lines.indexOf(from);
  expect(start, from).toBeGreaterThanOrEqual(0);
  const end = to === undefined ? lines.length : lines.indexOf(to, start + 1);
  return lines.slice(start, end < 0 ? lines.length : end);
}

const spacers = (nodes: RenderNode[]) => nodes.filter((node) => node.kind === 'spacer').length;

describe('the setting', () => {
  it('is on in every style, for a new paper and a saved one with no layout at all', () => {
    expect(resolveAnswerKeyLayout(undefined).blankLines).toBe(true);
    for (const preset of ANSWER_KEY_PRESET_IDS) {
      expect(resolveAnswerKeyLayout({ preset }).blankLines, preset).toBe(true);
    }
  });

  it('stores only the change: off is a delta Reset drops, on again stores nothing', () => {
    const off = withAnswerKeySetting({ preset: 'hkeaa' }, 'blankLines', false);
    expect(off).toEqual({ preset: 'hkeaa', blankLines: false });
    expect(hasAnswerKeyChanges(off)).toBe(true);
    expect(resolveAnswerKeyLayout(off).blankLines).toBe(false);
    expect(withAnswerKeySetting(off, 'blankLines', true)).toEqual({ preset: 'hkeaa' });
  });

  it('survives a save and reload; a value of the wrong type reads as on', () => {
    expect(normalizeAnswerKeyLayout({ blankLines: false })).toEqual({ blankLines: false });
    expect(normalizeAnswerKeyLayout({ blankLines: 'no' })).toBeUndefined();
    expect(resolveAnswerKeyLayout({ blankLines: 'no' } as unknown as AnswerKeyLayout).blankLines).toBe(true);
  });
});

describe('the key it prints', () => {
  it('HKEAA: a blank line under the number, between parts and sub-parts, above a second heading', () => {
    const lines = outline(renderAnswerKey(keyed('hkeaa'), 'en'));
    expect(slice(lines, 'Question 8', '(Total: 25 marks)')).toEqual([
      'Question 8',
      '--- keep',
      '(a)',
      'Possible reasons:',
      'Any TWO of the following',
      '[Mark the FIRST TWO poin',
      'Profits tax and salaries',
      'Government spending rise',
      'Land sales revenue falls',
      '', // max: 4
      '---',
      '(b)',
      'Verbal elaboration:',
      'The subsidy lowers firms',
      '---',
      'Indicate in the figure:',
      'S shifts rightward to S₁',
      'New equilibrium: lower p',
      '---',
      '(c)',
      'Marks for effective comm',
      '[table]',
      'The maximum mark for con',
      'How the objective may be',
      'Demand for car travel is',
      'A higher tax shifts some',
      '---',
      'Possible factors that ma',
      'The tax raises revenue f',
      'Low-income drivers are h',
    ]);
    // A part that only heads its sub-parts runs straight into the first: "(b) (i)" is one heading.
    expect(slice(lines, '(b)', '(ii)')).toEqual(expect.arrayContaining(['(b)', '(i)']));
    expect(lines[lines.indexOf('(i)') - 1]).toBe('(b)');
    expect(lines[lines.indexOf('(ii)') - 1]).toBe('---');
    // "Levels of performance" stands apart from the points above it.
    expect(lines[lines.indexOf('Levels of performance') - 1]).toBe('---');
  });

  it('Classic: a blank line between numbered explanations, none inside one question\u2019s notes', () => {
    const lines = outline(renderAnswerKey(keyed('classic'), 'en'));
    const notes = slice(lines, 'Explanations', 'Question 7');
    const numbered = notes.filter((line) => /^\d+\. /.test(line));
    expect(numbered.length).toBeGreaterThan(1);
    for (const line of numbered.slice(1)) expect(notes[notes.indexOf(line) - 1], line).toBe('---');
    expect(notes[1]).toMatch(/^1\. /); // the heading, then the first explanation at once
    // The first question's reasons ("A. …", the letter a marker) follow its explanation at once.
    expect(notes[2]).toMatch(/^A is wrong/);
  });

  it('Suggested answers: the same rhythm, bullets and headings included', () => {
    const lines = outline(renderAnswerKey(keyed('suggested'), 'en'));
    const q8 = slice(lines, 'Question 8');
    expect(q8[2]).toBe('--- keep');
    expect(q8[3]).toBe('(a)');
    expect(q8[q8.indexOf('(b)') - 1]).toBe('---');
    expect(q8[q8.indexOf('Indicate in the figure:') - 1]).toBe('---');
    expect(q8[q8.indexOf('Possible reasons:') - 1]).not.toBe('---');
  });

  it('off: the key prints with none of them, in every style and language', () => {
    for (const preset of ANSWER_KEY_PRESET_IDS) {
      for (const language of LANGUAGES) {
        const on = renderAnswerKey(keyed(preset), language);
        const off = renderAnswerKey(keyed(preset, { blankLines: false }), language);
        const added = spacers(on) - spacers(off);
        expect(on.length - off.length, `${preset} ${language}`).toBe(added);
        expect(added, `${preset} ${language}`).toBeGreaterThan(preset === 'detailed' ? -1 : 0);
        const lines = outline(off);
        expect(lines[lines.indexOf('Question 8') + 1], `${preset} ${language}`).not.toMatch(/^---/);
      }
    }
  });

  it('a heading never ends a sheet: the number keeps with its blank line and its first part', () => {
    for (const preset of ANSWER_KEY_PRESET_IDS) {
      const nodes = renderAnswerKey(keyed(preset), 'en');
      for (const { to } of keepTogetherRuns(nodes)) {
        const last = nodes[to];
        if (last.kind !== 'text') continue;
        expect(plain(last.text.en), preset).not.toMatch(/^(Question \d+|\([a-z]+\)|\([ivx]+\))$/);
      }
    }
  });

  it('the .docx key carries the same blank lines: one more paragraph for each', async () => {
    const xml = async (worksheet: Worksheet) =>
      (await JSZip.loadAsync(await exportAnswerKeyDocxBuffer(worksheet, 'en', [], new Map())))
        .file('word/document.xml')!
        .async('string');
    const paragraphs = (body: string) => (body.match(/<w:p[ >]/g) ?? []).length;
    const on = keyed('hkeaa');
    const off = keyed('hkeaa', { blankLines: false });
    const added = spacers(renderAnswerKey(on, 'en')) - spacers(renderAnswerKey(off, 'en'));
    expect(added).toBeGreaterThan(5);
    expect(paragraphs(await xml(on)) - paragraphs(await xml(off))).toBe(added);
  });
});

describe('the paper', () => {
  it('a marking scheme on the teacher version prints as before: no blank lines unless the key asks', () => {
    const paper = buildKeyLineSpacingPaper();
    for (const question of paper.questions) {
      if (question.type !== 'structured') continue;
      for (const part of question.parts) {
        for (const leaf of [part, ...(part.subParts ?? [])]) {
          if (!leaf.scheme) continue;
          expect(renderMarkScheme(leaf.scheme, { teacherOnly: true }).some((node) => node.kind === 'spacer')).toBe(false);
        }
      }
    }
  });
});

describe('the editing page', () => {
  it('puts the blank lines where the export does: places to type never decide them', () => {
    for (const preset of ANSWER_KEY_PRESET_IDS) {
      const worksheet = keyed(preset);
      const printed = outline(renderAnswerKey(worksheet, 'en'));
      const editing = answerKeyView(worksheet, 'en', { editing: true }).nodes.filter(
        (node) => !(node.kind === 'text' && node.editOnly),
      );
      expect(outline(editing), preset).toEqual(printed);
    }
  });
});
