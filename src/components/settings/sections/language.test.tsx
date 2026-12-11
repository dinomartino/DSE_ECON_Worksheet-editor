import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { UiLanguageOverride } from '@/i18n/language';
import { settingsSections } from '@/settings/sections';
import { AppSettingsDialog } from '../AppSettingsDialog';

describe('the Language section', () => {
  it('registers after AI with an Effect, and its pane offers English and 繁體中文', async () => {
    await import('./index');
    expect(settingsSections({ desktop: false }).map((s) => s.id)).toEqual(['ai', 'language', 'watermarks', 'pastPapers', 'appearance']);
    const language = settingsSections({ desktop: false })[1];
    expect(language).toMatchObject({ label: { en: 'Language & terms 語言', zh: '語言及用詞' } });
    expect(typeof language.Effect).toBe('function');
    const Pane = (await language.load()).default;
    const html = renderToStaticMarkup(<Pane env={{ desktop: false }} setCloseGuard={() => {}} />);
    expect(html).toMatch(/role="radio" aria-checked="true" lang="en"[^>]*>.*English/);
    expect(html).toMatch(/role="radio" aria-checked="false" lang="zh-HK"[^>]*>.*繁體中文/);
  });

  it('keeps the paper language a separate group, English by default', async () => {
    await import('./index');
    const Pane = (await settingsSections({ desktop: false })[1].load()).default;
    const html = renderToStaticMarkup(<Pane env={{ desktop: false }} setCloseGuard={() => {}} />);
    const groups = html.match(/role="radiogroup" aria-label="[^"]*"/g);
    expect(groups).toEqual(['role="radiogroup" aria-label="UI language"', 'role="radiogroup" aria-label="Language of new papers"']);
    const papers = html.slice(html.indexOf('aria-label="Language of new papers"'));
    expect(papers.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(papers).toMatch(/aria-checked="true"[\s\S]*?>EN</);
    expect(papers).toContain('EN+中');
    expect(html).toContain('Each paper can still be changed in Setup.');
  });

  it('turns the Settings dialog itself into Chinese', async () => {
    await import('./index');
    const sections = settingsSections({ desktop: false });
    const dialog = (lang: 'en' | 'zh-HK') =>
      renderToStaticMarkup(
        <UiLanguageOverride.Provider value={lang}>
          <AppSettingsDialog sections={sections} env={{ desktop: false }} request={{ section: 'language' }} onClose={() => {}} />
        </UiLanguageOverride.Provider>,
      );
    const en = dialog('en');
    expect(en).toContain('Settings');
    expect(en).toContain('Language &amp; terms');
    expect(en).toContain('For every worksheet in this browser. One paper&#x27;s own settings are in Setup.');
    const zh = dialog('zh-HK');
    expect(zh).toContain('設定');
    expect(zh).toContain('語言及用詞');
    expect(zh).toContain('外觀');
    expect(zh).toContain('適用於這個瀏覽器中的所有工作紙');
    expect(zh).toContain('完成');
    expect(zh).not.toContain('Appearance');
  });
});
