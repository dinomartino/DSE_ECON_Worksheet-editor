import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { UiLanguageOverride } from '@/i18n/language';
import { ReviewBody } from './AiBar';

/** The AI bar's cost line (k-0907): New explanation and Improve wording say what they cost, as the chat does. */

function bar(spent?: number, lang: 'en' | 'zh-HK' = 'en') {
  return renderToStaticMarkup(
    <UiLanguageOverride.Provider value={lang}>
      <ReviewBody
        outcome={{ kind: 'findings', summary: '2 new explanations', items: [] }}
        spent={spent}
        items={[]}
        undoLive={false}
        onChip={() => {}}
        onWalk={() => {}}
        onReport={() => {}}
      />
    </UiLanguageOverride.Provider>,
  );
}

describe('AI bar: what the run cost (k-0907)', () => {
  it('shows "Used n credits" from the receipts after the summary, as the chat\'s replies do', () => {
    const html = bar(3.25);
    expect(html).toContain('Used 3.3 credits');
    expect(html).toContain('data-spent="3.3"');
    expect(html.indexOf('2 new explanations')).toBeLessThan(html.indexOf('Used 3.3 credits'));
  });

  it('in 中文 too', () => {
    expect(bar(1, 'zh-HK')).toContain('用了 1 點');
  });

  it('nothing charged (an own key): no cost line', () => {
    expect(bar()).not.toContain('data-spent');
    expect(bar(0)).not.toContain('data-spent');
  });
});
