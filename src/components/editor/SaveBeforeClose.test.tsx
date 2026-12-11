import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { UiLanguageOverride } from '@/i18n/language';
import type { CloseStep } from '@/desktop/closeGuard';
import { SaveBeforeCloseView } from './SaveBeforeClose';

/** The desktop app's Save / Don't Save / Cancel on closing with unsaved edits (k-0831, u-bq08). */

const render = (lang: 'en' | 'zh-HK', step: CloseStep, name?: string) =>
  renderToStaticMarkup(
    <UiLanguageOverride value={lang}>
      <SaveBeforeCloseView step={step} name={name} onSave={() => {}} onDontSave={() => {}} onCancel={() => {}} />
    </UiLanguageOverride>,
  );
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('SaveBeforeClose', () => {
  it('draws nothing unless the guard is asking', () => {
    expect(render('en', 'closed', 'Mock')).toBe('');
  });

  it('asks as Word does, naming the paper, with Save / Don\'t Save / Cancel', () => {
    const html = render('en', 'asking', 'Mock Paper 1');
    expect(text(html)).toContain('Save changes to “Mock Paper 1” before closing?');
    const choices = [...html.matchAll(/data-close-choice="([a-z-]+)"/g)].map((match) => match[1]);
    expect(choices).toEqual(['dont-save', 'cancel', 'save']);
    expect(text(html)).toContain('Don’t Save');
    expect(text(html)).toContain('If you don’t save, they will be lost.');
  });

  it('in 中文', () => {
    const html = text(render('zh-HK', 'asking', '模擬試卷'));
    expect(html).toContain('關閉前要儲存「模擬試卷」的修改嗎？');
    for (const word of ['儲存', '不儲存', '取消']) expect(html).toContain(word);
  });

  it('an unnamed paper reads Untitled / 未命名', () => {
    expect(text(render('en', 'asking'))).toContain('“Untitled”');
    expect(text(render('zh-HK', 'asking'))).toContain('「未命名」');
  });

  it('while saving, every button waits and Save says Saving…', () => {
    const html = render('en', 'saving', 'Mock');
    expect(text(html)).toContain('Saving…');
    expect(html.match(/disabled=""/g)?.length).toBe(3);
  });

  it('a failed save says so and keeps the choices', () => {
    const html = render('en', 'failed', 'Mock');
    expect(text(html)).toContain('Couldn’t save.');
    expect(html).toContain('role="alert"');
    expect(html.match(/disabled=""/g)).toBeNull();
  });
});
