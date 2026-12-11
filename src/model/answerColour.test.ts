import { describe, expect, it } from 'vitest';
import '@/registry';
import v1Corpus from '@/test/corpus/v1-published.json';
import v4AnswerCorpus from '@/test/corpus/v4-answer-blocks.json';
import { buildAnswerKeyDocxParts, buildDocxParts } from '@/export/docx';
import { worksheetClipboardHtml } from '@/export/clipboard';
import { buildStylesXml } from '@/export/docx/styles';
import { renderWorksheet } from '@/render/worksheet';
import { buildAcceptanceWorksheet } from '@/test/fixtures';
import { DEFAULT_FONTS } from './factories';
import { plain } from './text';
import { migrate, serializeWorksheet } from './migrations';
import {
  ANSWER_COLOUR_CHOICES,
  answerColourCss,
  answerColourOf,
  answerColourStyle,
  DEFAULT_ANSWER_COLOUR,
  normaliseAnswerColour,
  withAnswerColour,
} from './answerColour';
import type { OutputMode, Worksheet } from './types';
import type { RenderNode } from '@/render/ir';

/** u-7vm4: the teacher picks the colour answers print in; absent stays the page's blue. */

const TEACHER: OutputMode = { language: 'en', version: 'teacher' };
const STUDENT: OutputMode = { language: 'en', version: 'student' };

/** The `w:style` Word reads for answers. */
const markingSchemeStyle = (stylesXml: string) =>
  stylesXml.match(/<w:style w:type="paragraph" w:styleId="MarkingScheme">.*?<\/w:style>/)?.[0] ?? '';

const schemeNodes = (worksheet: Worksheet, mode: OutputMode): RenderNode[] =>
  renderWorksheet(worksheet, mode).items.flatMap((item) =>
    (item.type === 'question' ? item.question.nodes : item.layout.nodes).filter(
      (node) => node.kind === 'text' && node.style === 'Marking Scheme',
    ),
  );

describe('answer colour, the model', () => {
  it('reads absent or unreadable as the standard blue, the colour the page showed before', () => {
    expect(DEFAULT_ANSWER_COLOUR).toBe('4A30C2');
    expect(ANSWER_COLOUR_CHOICES[0]).toBe(DEFAULT_ANSWER_COLOUR);
    expect(answerColourOf({})).toBe('4A30C2');
    for (const bad of ['', 'blue', '#12345', '12345G', 42]) {
      expect(answerColourOf({ answerColor: bad as string })).toBe('4A30C2');
    }
    expect(answerColourCss({})).toBe('#4A30C2');
    expect(answerColourStyle({ answerColor: 'c00000' })).toEqual({ '--answer-colour': '#C00000' });
  });

  it('stores six upper-case digits, and nothing for the default', () => {
    expect(normaliseAnswerColour('#2e7d32')).toBe('2E7D32');
    const base = buildAcceptanceWorksheet();
    const red = withAnswerColour(base, '#c00000');
    expect(red.answerColor).toBe('C00000');
    expect(withAnswerColour(red, 'C00000')).toBe(red);
    const back = withAnswerColour(red, '#4a30c2');
    expect('answerColor' in back).toBe(false);
    expect(withAnswerColour(base, 'not a colour')).toBe(base);
  });

  it('survives save and reload (KNOWN_KEYS), and an old document has none', () => {
    const saved = JSON.stringify(serializeWorksheet(withAnswerColour(buildAcceptanceWorksheet(), '2E7D32')));
    expect(migrate(JSON.parse(saved)).answerColor).toBe('2E7D32');
    const old = migrate(structuredClone(v1Corpus));
    expect(old.answerColor).toBeUndefined();
    expect(old.__unknown).toBeUndefined();
  });
});

describe('answer colour reaches every backend', () => {
  it('Word: the Marking Scheme style takes the document’s colour, the standard blue when unset', () => {
    expect(markingSchemeStyle(buildStylesXml(DEFAULT_FONTS))).toContain('<w:color w:val="4A30C2"/>');
    const plain = buildAcceptanceWorksheet();
    expect(markingSchemeStyle(buildDocxParts(plain, TEACHER).stylesXml)).toContain('<w:color w:val="4A30C2"/>');
    const green = withAnswerColour(plain, '2E7D32');
    const style = markingSchemeStyle(buildDocxParts(green, TEACHER).stylesXml);
    expect(style).toContain('<w:color w:val="2E7D32"/>');
    expect(style).not.toContain('4A30C2');
    expect(markingSchemeStyle(buildAnswerKeyDocxParts(green, 'en').stylesXml)).toContain('<w:color w:val="2E7D32"/>');
  });

  it('Word: a combined key takes the first paper’s colour, at every body size', () => {
    const first = withAnswerColour(buildAcceptanceWorksheet(), 'C00000');
    const second = { ...withAnswerColour(buildAcceptanceWorksheet(), '2E7D32'), id: 'second', baseFontSize: 10 };
    const styles = buildAnswerKeyDocxParts(first, 'en', [second]).stylesXml;
    const colours = [...styles.matchAll(/w:styleId="MarkingScheme[^"]*">.*?<w:color w:val="([0-9A-F]{6})"\/>/g)].map((m) => m[1]);
    expect(colours.length).toBeGreaterThan(1);
    expect(new Set(colours)).toEqual(new Set(['C00000']));
  });

  it('Copy to Word: answers carry the colour and no placeholder is left', () => {
    const worksheet = withAnswerColour(buildAcceptanceWorksheet(), '6A1B9A');
    const html = worksheetClipboardHtml(worksheet, TEACHER);
    expect(schemeNodes(worksheet, TEACHER).length).toBeGreaterThan(0);
    expect(html).toContain('color:#6A1B9A;');
    expect(html).not.toContain('ANSWER-COLOUR');
    expect(worksheetClipboardHtml(buildAcceptanceWorksheet(), TEACHER)).toContain('color:#4A30C2;');
  });

  it('the student copy prints no answer, whatever the colour', () => {
    const worksheet = withAnswerColour(buildAcceptanceWorksheet(), '6A1B9A');
    expect(schemeNodes(worksheet, STUDENT)).toEqual([]);
    expect(worksheetClipboardHtml(worksheet, STUDENT)).not.toContain('#6A1B9A');
  });

  it('a colour the teacher gave a run stays on that run', () => {
    const worksheet = withAnswerColour(buildAcceptanceWorksheet(), '2E7D32');
    const question = worksheet.questions.find((q) => q.type === 'structured' && q.parts.length > 0);
    if (!question || question.type !== 'structured') throw new Error('fixture has a structured question');
    question.parts[0].answer = { en: [{ text: 'Supply falls.', color: 'C00000' }], zh: [{ text: '供應下降。' }] };
    const xml = buildDocxParts(worksheet, TEACHER).documentXml;
    const paragraph = xml.split('</w:p>').find((p) => p.includes('Supply falls.')) ?? '';
    expect(paragraph).toContain('<w:pStyle w:val="MarkingScheme"/>');
    expect(paragraph).toContain('<w:color w:val="C00000"/>');
  });
});

describe('published documents open with their answers intact (u-7vm4)', () => {
  it.each([
    ['v1', v1Corpus],
    ['v4 answer blocks', v4AnswerCorpus],
  ])('the %s corpus keeps every answer and scheme, and prints them in the standard blue', (_name, corpus) => {
    const before = JSON.stringify(corpus);
    const worksheet = migrate(structuredClone(corpus));
    // Nothing is converted: each leaf's answer and marking points load as saved, and print.
    const leaves = worksheet.questions.flatMap((q) =>
      q.type === 'structured' ? [q, ...q.parts.flatMap((part) => [part, ...(part.subParts ?? [])])] : [],
    );
    const answered = leaves.filter((leaf) => leaf.answer && plain(leaf.answer.en).trim());
    expect(answered.length).toBeGreaterThan(0);
    const printed = schemeNodes(worksheet, TEACHER)
      .map((node) => (node.kind === 'text' ? plain(node.text.en) : ''))
      .join('\n');
    for (const leaf of answered) {
      for (const line of plain(leaf.answer!.en).split('\n').filter((l) => l.trim())) expect(printed).toContain(line);
    }
    const raw = JSON.parse(before) as { questions: Array<{ scheme?: unknown; parts?: Array<{ scheme?: unknown }> }> };
    const rawSchemes = raw.questions.flatMap((q) => [q.scheme, ...(q.parts ?? []).map((p) => p.scheme)]).filter(Boolean).length;
    const schemes = leaves.filter((leaf) => leaf.scheme).length;
    expect(schemes).toBeGreaterThanOrEqual(rawSchemes);
    expect(markingSchemeStyle(buildDocxParts(worksheet, TEACHER).stylesXml)).toContain('<w:color w:val="4A30C2"/>');
    expect(JSON.stringify(corpus)).toBe(before);
  });
});
