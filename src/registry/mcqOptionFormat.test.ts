import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { exportDocxBuffer } from '@/export/docx';
import { questionClipboardHtml } from '@/export/clipboard';
import { createMcqQuestion, createWorksheet } from '@/model/factories';
import { applyFormatTarget, formatOfTarget } from '@/model/edits';
import { migrate, serializeWorksheet } from '@/model/migrations';
import { bi } from '@/model/text';
import type { McqQuestion, OutputMode, Worksheet } from '@/model/types';
import { renderWorksheet } from '@/render/worksheet';
import type { EditTarget } from '@/render/ir';
import { withFlow } from '@/test/fixtures';

/** k-0893: an MC option's characters format like the stem's. */

const MODE: OutputMode = { language: 'en', version: 'student' };

function paper(): { worksheet: Worksheet; question: McqQuestion } {
  const question: McqQuestion = {
    ...createMcqQuestion(),
    options: ['One', 'Two', 'Three', 'Four'].map((t, i) => ({ id: `opt-${i}`, text: bi(t, '') })),
  };
  return { worksheet: withFlow(createWorksheet(), [question]), question };
}

const target = (q: McqQuestion, i = 0): EditTarget => ({ kind: 'mcqOption', questionId: q.id, optionId: q.options[i].id });

function formatted() {
  const { worksheet, question } = paper();
  const next = applyFormatTarget(worksheet, target(question), { bold: true, italic: true, fontSize: 16, color: 'C00000' });
  return { next, question };
}

describe('MC option formatting (k-0893)', () => {
  it('formats the whole option on its characters, leaving siblings alone', () => {
    const { next, question } = formatted();
    const q = next.questions[0] as McqQuestion;
    expect(q.options[0].text.en).toEqual([{ text: 'One', bold: true, italic: true, fontSize: 16, color: 'C00000' }]);
    expect(q.options[1]).toEqual(question.options[1]);
    expect(formatOfTarget(next, target(question))).toMatchObject({ bold: true, italic: true, fontSize: 16 });
  });

  it('clears back to plain', () => {
    const { next, question } = formatted();
    const cleared = applyFormatTarget(next, target(question), { bold: undefined, italic: undefined, fontSize: undefined, color: undefined });
    expect((cleared.questions[0] as McqQuestion).options[0].text.en).toEqual([{ text: 'One' }]);
  });

  it('alignment and characters in one patch both apply', () => {
    const { worksheet, question } = paper();
    const next = applyFormatTarget(worksheet, target(question), { align: 'justify', bold: true });
    expect((next.questions[0] as McqQuestion).optionAlign).toBe('justify');
    expect((next.questions[0] as McqQuestion).options[0].text.en[0].bold).toBe(true);
  });

  it('survives save and reopen without unknown keys', () => {
    const { next } = formatted();
    const back = migrate(JSON.parse(JSON.stringify(serializeWorksheet(next))));
    expect((back.questions[0] as McqQuestion).options[0].text.en[0]).toMatchObject({ bold: true, fontSize: 16 });
    expect(back.__unknown).toBeUndefined();
  });

  it('shows in the preview IR, the clipboard and the .docx', async () => {
    const { next } = formatted();
    const nodes = renderWorksheet(next, MODE).questions[0].nodes.filter((n) => n.kind === 'text' && n.style === 'MCQ Option');
    expect(JSON.stringify(nodes[0])).toContain('"fontSize":16');
    const html = questionClipboardHtml(next, next.questions[0].id, MODE);
    expect(html).toMatch(/font-weight:\s*bold|<b>|<strong>/);
    const zip = await JSZip.loadAsync(await exportDocxBuffer(next, MODE));
    const xml = await zip.file('word/document.xml')!.async('string');
    const run = xml.match(/<w:r>(?:(?!<\/w:r>).)*<w:t[^>]*>One<\/w:t><\/w:r>/)![0];
    expect(run).toContain('<w:b/>');
    expect(run).toContain('<w:i/>');
    expect(run).toContain('<w:sz w:val="32"/>');
    expect(run).toContain('C00000');
  });

  it('a plain option opens and exports unchanged', () => {
    const { worksheet } = paper();
    const back = migrate(JSON.parse(JSON.stringify(serializeWorksheet(worksheet))));
    expect((back.questions[0] as McqQuestion).options[0].text.en).toEqual([{ text: 'One' }]);
  });
});
