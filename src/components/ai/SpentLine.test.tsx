import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { resolveMessages } from '@/i18n/catalogue';
import { AI_UI_MESSAGES } from './messages';
import { SpentLine, spentWords } from './SpentLine';

const EN = resolveMessages(AI_UI_MESSAGES, 'en');
const ZH = resolveMessages(AI_UI_MESSAGES, 'zh-HK');

describe('what a reply cost (k-0876 steps 4–5)', () => {
  it('says the receipts\' credits rounded as the footer shows them; one credit is singular', () => {
    expect(EN.spent(spentWords(7.24, 'en'))).toBe('Used 7.2 credits');
    expect(EN.spent(spentWords(38.4, 'en'))).toBe('Used 38 credits');
    expect(EN.spent(spentWords(1, 'en'))).toBe('Used 1 credit');
    expect(EN.spent(spentWords(1.04, 'en'))).toBe('Used 1 credit');
    expect(EN.spent(spentWords(0.5, 'en'))).toBe('Used 0.5 credits');
    expect(ZH.spent(spentWords(1, 'zh-HK'))).toBe('用了 1 點');
  });

  it('shows nothing when nothing was charged (an own key has no receipts)', () => {
    expect(renderToStaticMarkup(<SpentLine credits={0} />)).toBe('');
    expect(renderToStaticMarkup(<SpentLine />)).toBe('');
    expect(renderToStaticMarkup(<SpentLine credits={2.5} />)).toContain('data-spent="2.5"');
  });
});
