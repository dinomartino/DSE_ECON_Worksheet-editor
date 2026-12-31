import { describe, expect, it } from 'vitest';
import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { UiLanguageOverride } from '@/i18n/language';
import { createStructuredQuestion } from '@/model/factories';
import { createWorksheetFrom } from '@/model/newWorksheet';
import type { LayoutElement, StructuredQuestion, Worksheet } from '@/model/types';
import type { UiLanguage } from '@/settings/language';
import { SectionProgress, TargetProgress } from './TargetProgress';

const lq = (marks: number): StructuredQuestion => {
  const question = createStructuredQuestion();
  question.parts = [{ ...question.parts[0], marks }];
  return question;
};

/** A blank Paper 2 with `a` in Section A and `c` in Section C. */
function paper2(a: StructuredQuestion[], c: StructuredQuestion[]): Worksheet {
  const blank = createWorksheetFrom({ documentType: 'lqMock', seedSample: false });
  const entries = (questions: StructuredQuestion[]) => questions.map((q) => ({ type: 'question' as const, id: q.id }));
  const [first, ...rest] = blank.flow;
  return { ...blank, questions: [...a, ...c], flow: [first, ...entries(a), ...rest.slice(0, -1), ...entries(c), ...rest.slice(-1)] };
}

const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const show = (node: React.ReactNode, language: UiLanguage = 'en') =>
  renderToStaticMarkup(<UiLanguageOverride.Provider value={language}>{node}</UiLanguageOverride.Provider>);
const sectionC = (worksheet: Worksheet) =>
  worksheet.layout.filter((element): element is Extract<LayoutElement, { kind: 'section' }> => element.kind === 'section')[2].id;

describe('progress to the target', () => {
  it('shows each section and the whole paper, in English and Chinese', () => {
    const worksheet = paper2([lq(12)], [lq(16), lq(16)]);
    const en = text(show(<TargetProgress worksheet={worksheet} />));
    expect(en).toContain('Section A 12 / 44 marks');
    expect(en).toContain('Section B 0 / 60 marks');
    expect(en).toContain('Section C 16 / 16 marks (any 1 of 2)');
    expect(en).toContain('Whole paper 28 / 120 marks');
    const zh = text(show(<TargetProgress worksheet={worksheet} />, 'zh-HK'));
    expect(zh).toContain('甲部 12 / 44 分');
    expect(zh).toContain('丙部 16 / 16 分 （2 選 1）');
    expect(zh).toContain('全卷 28 / 120 分');
  });

  it('counts MCQs for Paper 1', () => {
    const en = text(show(<TargetProgress worksheet={createWorksheetFrom({ documentType: 'paper1' })} />));
    expect(en).toContain('MCQ 1 / 45 questions');
    expect(en).toContain('Whole paper 1 / 45 marks');
  });

  it('does not warn about an unfinished new paper, only about one over its target', () => {
    for (const documentType of ['paper1', 'lqMock'] as const) {
      expect(show(<TargetProgress worksheet={createWorksheetFrom({ documentType })} />)).not.toContain('warn');
    }
    expect(show(<TargetProgress worksheet={paper2([lq(50)], [])} />)).toContain('text-warn-ink');
  });

  it('is absent without a target', () => {
    expect(show(<TargetProgress worksheet={createWorksheetFrom({ documentType: 'classroom' })} />)).toBe('');
    const cleared = createWorksheetFrom({ documentType: 'lqMock', examTargets: false });
    expect(show(<SectionProgress worksheet={cleared} sectionId={sectionC(cleared)} />)).toBe('');
  });

  it('shows one section under its own field', () => {
    const worksheet = paper2([], [lq(16), lq(14)]);
    expect(text(show(<SectionProgress worksheet={worksheet} sectionId={sectionC(worksheet)} />))).toBe('16 / 16 marks (any 1 of 2)');
  });
});
