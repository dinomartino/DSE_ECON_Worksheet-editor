import { describe, expect, it, vi } from 'vitest';
// The registry loads first: the model modules below reach back into it and need it whole.
import '@/registry';
import { renderToStaticMarkup } from 'react-dom/server';
import { UiLanguageOverride } from '@/i18n/language';
import { rt } from '@/model/text';
import type { McqQuestion } from '@/model/types';
import type { UiLanguage } from '@/settings/language';

const store = { readOnly: false };
vi.mock('@/store/worksheetStore', () => ({
  useWorksheetStore: (select: (s: typeof store) => unknown) => select(store),
}));

const { AiMadeNote, CHECKED_PATCH } = await import('./AiMadeNote');
const { AiMadeChip } = await import('@/components/preview/AiMadeChip');
const { QuestionTopMarks } = await import('@/components/preview/QuestionTopMarks');

const mcq = (extra: Partial<McqQuestion> = {}): McqQuestion => ({
  id: 'q1',
  type: 'mcq',
  blocks: [{ id: 'b1', kind: 'paragraph', text: { en: rt('Stem'), zh: [] } }],
  options: [1, 2, 3, 4].map((n) => ({ id: `o${n}`, text: { en: rt(`o${n}`), zh: [] } })),
  answerIndex: 0,
  marks: 1,
  ...extra,
});

const note = (question: McqQuestion, ui: UiLanguage = 'en', readOnly = false) => {
  store.readOnly = readOnly;
  return renderToStaticMarkup(
    <UiLanguageOverride.Provider value={ui}>
      <AiMadeNote question={question} onChange={() => {}} />
    </UiLanguageOverride.Provider>,
  );
};

describe('the AI-made note in the Edit panel', () => {
  it('says nothing about a question nobody asked the AI to write', () => {
    expect(note(mcq())).toBe('');
  });

  it('labels a question the studio wrote, with the one button that clears it', () => {
    const html = note(mcq({ aiMade: true }));
    expect(html).toContain('data-testid="ai-made-note"');
    expect(html).toContain('AI-made, not checked yet');
    expect(html).toContain('>Checked</button>');
  });

  it('is in Hong Kong Chinese for a Chinese interface', () => {
    const html = note(mcq({ aiMade: true }), 'zh-HK');
    expect(html).toContain('AI 擬題，尚未核對');
    expect(html).toContain('>已核對</button>');
  });

  it('tells a read-only file’s reader but offers no button there', () => {
    const html = note(mcq({ aiMade: true }), 'en', true);
    expect(html).toContain('AI-made, not checked yet');
    expect(html).not.toContain('<button');
  });

  it('clears by absence, never by false: the checked question is the question it would have been', () => {
    const checked = { ...mcq({ aiMade: true }), ...CHECKED_PATCH };
    expect(JSON.stringify(checked)).toBe(JSON.stringify(mcq()));
    expect(JSON.stringify(checked)).not.toContain('aiMade');
  });
});

describe('the AI-made chip on the page', () => {
  const chip = (ui: UiLanguage = 'en') =>
    renderToStaticMarkup(
      <UiLanguageOverride.Provider value={ui}>
        <AiMadeChip />
      </UiLanguageOverride.Provider>,
    );

  // k-0847 (u-j63x): the label moved out of the box to just above its top edge. The row it sits in
  // takes the room (absolute, above the box); the label takes its own click, which reaches the
  // box (its ancestor) and selects the question — let through, the click would land in the gap
  // above the box, not on the question. Class pins: the browser proof is
  // scripts/question-top-marks-verify.mjs.
  it('never prints, takes no room above the box, and a click on it reaches the question', () => {
    const row = renderToStaticMarkup(<QuestionTopMarks questionId="q1" aiMade review={false} />);
    const rowClass = /^<div[^>]*class="([^"]*)"/.exec(row)?.[1]?.split(/\s+/) ?? [];
    expect(row).toMatch(/^<div data-print-hide=""/);
    expect(rowClass).toEqual(expect.arrayContaining(['absolute', 'bottom-full', 'pointer-events-none']));
    const html = chip();
    expect(html).toContain('data-print-hide=""');
    expect(row).toContain(html);
    expect(html).toContain('pointer-events-auto');
    expect(html).not.toContain('pointer-events-none');
    expect(html).toContain('AI-made · not checked');
  });

  it('is in Hong Kong Chinese for a Chinese interface', () => {
    expect(chip('zh-HK')).toContain('AI 擬題 · 未核對');
  });
});
