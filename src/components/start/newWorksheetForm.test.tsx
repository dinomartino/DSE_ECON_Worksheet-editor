/**
 * The new-worksheet form asks for a name first, and will not create without one.
 * The name is `Worksheet.name` (filing only); the factory side is in newWorksheet.test.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { DocumentType } from '@/model/newWorksheet';
import {
  NAME_REQUIRED_MESSAGE,
  NewWorksheetForm,
  namePlaceholder,
  newWorksheetName,
} from './NewWorksheetForm';
import { START_KINDS } from './startKinds';
import { UiLanguageOverride } from '@/i18n/language';
import { LANGUAGE_SETTINGS } from '@/settings/language';
import { appSettings } from '@/settings/store';
import { createWorksheetFrom } from '@/model/newWorksheet';
import { bi } from '@/model/text';
import { settingsOf } from '@/model/worksheetSettings';
import { SAVED_SETTINGS, saveSettings, setDefaultSettings } from '@/settings/savedSettings';
import { memoryStorage } from '@/test/memoryStorage';

// A server render reads the settings' defaults; read the live ones so a saved set shows.
vi.mock('@/settings/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/settings/store')>();
  const useSettings: typeof real.useSettings = (schema) => [real.appSettings.read(schema), (patch) => void real.appSettings.write(schema, patch)];
  return { ...real, useSettings };
});

const TYPES: DocumentType[] = ['classroom', 'lqWorksheet', 'paper1', 'lqMock'];
const render = (initialType?: DocumentType) =>
  renderToStaticMarkup(<NewWorksheetForm initialType={initialType} onCreate={() => {}} />);

describe('the Name field', () => {
  it('comes first, focused, and says it does not print', () => {
    const markup = render();
    const input = markup.match(/<input[^>]*aria-label="Name"[^>]*>/)?.[0] ?? '';
    expect(input).not.toBe('');
    expect(markup.indexOf('aria-label="Name"')).toBeLessThan(markup.indexOf('Document type'));
    expect(markup).toContain('doesn&#x27;t print on the paper');
    // No message until Create is pressed with it empty.
    expect(markup).not.toContain(NAME_REQUIRED_MESSAGE);
    expect(input).toContain('aria-invalid="false"');
  });

  it.each(TYPES)('offers a realistic example for %s', (type) => {
    expect(render(type)).toContain(`placeholder="${namePlaceholder(type)}"`);
  });

  it('derives the mock papers’ year rather than hard-coding one', () => {
    const october2026 = new Date(2026, 9, 1);
    expect(namePlaceholder('paper1', october2026)).toBe('S6 Mock Paper 1 2026-27');
    expect(namePlaceholder('lqMock', october2026)).toBe('S6 Mock Paper 2 2026-27');
  });

  it('has no em dash in its teacher-facing copy', () => {
    for (const type of TYPES) expect(render(type)).not.toContain('—');
  });
});

describe('the required name', () => {
  it('refuses blank and whitespace, and trims what it keeps', () => {
    expect(newWorksheetName('')).toBeUndefined();
    expect(newWorksheetName('   \t ')).toBeUndefined();
    expect(newWorksheetName('  S5 Demand quiz ')).toBe('S5 Demand quiz');
  });
});

/** The gallery's cards: the radios that draw a page (the language switch draws none). */
const cards = (markup: string) =>
  (markup.match(/<button[^>]*role="radio"[\s\S]*?<\/button>/g) ?? []).filter((radio) =>
    radio.includes('<svg'),
  );

describe('the document type gallery', () => {
  it('draws every kind as its page, in START_KINDS order', () => {
    const radios = cards(render());
    expect(radios).toHaveLength(START_KINDS.length);
    radios.forEach((radio, i) => expect(radio).toContain(`>${START_KINDS[i].title}<`));
  });

  it.each(TYPES)('selects %s when preselected, and says what it includes', (type) => {
    const markup = render(type);
    const checked = cards(markup).filter((card) => card.includes('aria-checked="true"'));
    const kind = START_KINDS.find((k) => k.type === type)!;
    expect(checked).toHaveLength(1);
    expect(checked[0]).toContain(`>${kind.title}<`);
    expect(markup).toContain(`>${kind.hint}<`);
  });
});

describe('the Language switch', () => {
  afterEach(() => appSettings.reset(LANGUAGE_SETTINGS));
  /** The pressed segment's label (EN / 中文 / EN+中). */
  const chosen = (markup: string) =>
    markup.match(/aria-label="(?:Language|語言)"[\s\S]*?role="radio" aria-checked="true"[^>]*>(EN\+中|EN|中文)</)?.[1];

  it('starts in English by default', () => {
    expect(chosen(render())).toBe('EN');
  });

  it('starts in the paper language setting, whatever the interface language', () => {
    appSettings.write(LANGUAGE_SETTINGS, { paper: 'zh' });
    expect(chosen(render())).toBe('中文');
    const zhChrome = renderToStaticMarkup(
      <UiLanguageOverride.Provider value="zh-HK">
        <NewWorksheetForm onCreate={() => {}} />
      </UiLanguageOverride.Provider>,
    );
    expect(chosen(zhChrome)).toBe('中文');
    appSettings.write(LANGUAGE_SETTINGS, { paper: 'bilingual' });
    expect(chosen(render())).toBe('EN+中');
    expect(appSettings.read(LANGUAGE_SETTINGS).ui).toBe('en');
  });
});

describe('the Topics field (k-0689)', () => {
  it('starts on all topics, for one paper and for a mock set, and says it is not printed', () => {
    for (const type of TYPES) {
      const markup = render(type);
      expect(markup).toContain('data-topic-scope');
      expect(markup).toContain('All topics');
      expect(markup).toContain('Not printed.');
      expect(markup).not.toContain('data-scope-picker');
    }
  });
});

describe('starting from saved settings (k-0998)', () => {
  beforeEach(() => {
    vi.stubGlobal('window', { localStorage: memoryStorage() });
    appSettings.reset(SAVED_SETTINGS);
    return () => {
      appSettings.reset(SAVED_SETTINGS);
      vi.unstubAllGlobals();
    };
  });
  const saved = () => {
    const paper = { ...createWorksheetFrom({ documentType: 'classroom', name: 'S5 Demand quiz 3' }), title: bi('Demand quiz', '需求小測') };
    const result = saveSettings('S5 quiz', settingsOf(paper), 'bilingual');
    if (!result.ok) throw new Error(result.reason);
    return result.entry.id;
  };
  const choices = (markup: string) => [...markup.matchAll(/aria-checked="(true|false)" data-settings-choice="([^"]+)"/g)].map(([, on, id]) => [id, on]);

  it('is not mentioned while nothing is saved', () => {
    expect(render()).not.toContain('data-settings-choice');
  });

  it('offers Standard, picked, beside the saved sets when none is the default', () => {
    const id = saved();
    const markup = render();
    expect(choices(markup)).toEqual([['standard', 'true'], [id, 'false']]);
    expect(cards(markup)).toHaveLength(START_KINDS.length + 1);
  });

  it('opens on the default set: its words to retype, no kind, paper or margins to choose', () => {
    const id = saved();
    setDefaultSettings(id);
    const markup = render();
    expect(choices(markup)).toEqual([['standard', 'false'], [id, 'true']]);
    expect(markup).toContain('value="Demand quiz"');
    expect(markup).toContain('value="需求小測"');
    expect(markup).not.toContain('Document type');
    expect(markup).not.toContain('<select');
    expect(markup).toContain('data-topic-scope');
  });

  it('a kind pressed on the desk wins over the default set', () => {
    setDefaultSettings(saved());
    const markup = renderToStaticMarkup(<NewWorksheetForm initialType="paper1" kindChosen onCreate={() => {}} />);
    expect(choices(markup)[0]).toEqual(['standard', 'true']);
    expect(markup).toContain('Document type');
  });
});
