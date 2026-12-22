import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import '@/registry';
import { resolveMessages } from '@/i18n/catalogue';
import { UiLanguageOverride } from '@/i18n/language';
import { DOCUMENT_SETTINGS_MESSAGES } from '@/components/editor/DocumentSettings.messages';
import { createWorksheetFrom } from '@/model/newWorksheet';
import { MARGIN_PRESETS } from '@/model/page';
import type { Worksheet } from '@/model/types';
import { settingsOf } from '@/model/worksheetSettings';
import { SAVED_SETTINGS, saveSettings } from '@/settings/savedSettings';
import { appSettings } from '@/settings/store';
import { memoryStorage } from '@/test/memoryStorage';
import { describeSettings } from './describe';
import { SAVED_SETTINGS_MESSAGES } from './messages';

// A server render reads the settings' defaults; read the live ones so a saved set shows.
vi.mock('@/settings/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/settings/store')>();
  const useSettings: typeof real.useSettings = (schema) => [real.appSettings.read(schema), (patch) => void real.appSettings.write(schema, patch)];
  return { ...real, useSettings };
});
// A server render reads zustand's initial state; read the live one so setState shows.
vi.mock('@/store/worksheetStore', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/store/worksheetStore')>();
  const store = real.useWorksheetStore;
  const live = <T,>(select: (s: ReturnType<typeof store.getState>) => T): T => select(store.getState());
  return { ...real, useWorksheetStore: Object.assign(live, store) };
});
const { useWorksheetStore } = await import('@/store/worksheetStore');
const { SavedSettingsTab } = await import('./SavedSettingsTab');

const PAPER: Worksheet = { ...createWorksheetFrom({ documentType: 'classroom', name: 'S5 Demand quiz 3' }), baseFontSize: 12 };
const initial = useWorksheetStore.getState();

beforeEach(() => {
  vi.stubGlobal('window', { localStorage: memoryStorage() });
  appSettings.reset(SAVED_SETTINGS);
  useWorksheetStore.setState({ worksheet: PAPER, readOnly: false });
  return () => {
    appSettings.reset(SAVED_SETTINGS);
    useWorksheetStore.setState(initial, true);
    vi.unstubAllGlobals();
  };
});

const zh = resolveMessages(SAVED_SETTINGS_MESSAGES, 'zh-HK');
const en = resolveMessages(SAVED_SETTINGS_MESSAGES, 'en');

describe('the Saved settings tab', () => {
  it('offers to save with a name filled in, and says nothing is saved yet', () => {
    const markup = renderToStaticMarkup(<SavedSettingsTab />);
    expect(markup).toMatch(/<input[^>]*aria-label="Name"[^>]*value="S5 quiz"/);
    expect(markup).toContain(en.empty);
    expect(markup).toContain(en.onThisComputer);
  });

  it('says which set this worksheet already matches, and then offers nothing to apply or update', () => {
    saveSettings('S5 quiz', settingsOf(PAPER), 'en');
    const matching = renderToStaticMarkup(<SavedSettingsTab />);
    expect(matching).toContain('data-settings-match');
    expect(matching).not.toContain(`>${en.apply}<`);
    useWorksheetStore.setState({ worksheet: { ...PAPER, baseFontSize: 13 } });
    const other = renderToStaticMarkup(<SavedSettingsTab />);
    expect(other).not.toContain('data-settings-match');
    expect(other).toContain(`>${en.apply}<`);
    expect(other).toContain(`>${en.update}<`);
  });

  it('is in Chinese when the interface is', () => {
    saveSettings('S5 quiz', settingsOf({ ...PAPER, baseFontSize: 13 }), 'zh');
    const markup = renderToStaticMarkup(
      <UiLanguageOverride.Provider value="zh-HK">
        <SavedSettingsTab />
      </UiLanguageOverride.Provider>,
    );
    for (const words of [zh.saveHeading, zh.listHeading, zh.apply, zh.update, zh.makeDefault, zh.offerSwitch]) expect(markup).toContain(words);
    expect(markup).not.toContain(en.saveHeading);
  });
});

describe('the line describing a set', () => {
  const setup = resolveMessages(DOCUMENT_SETTINGS_MESSAGES, 'en');
  const line = (paper: Worksheet) => describeSettings(settingsOf(paper), en, setup);

  it('names the margins’ preset, and only what is set', () => {
    const plain = line({ ...PAPER, pageSetup: { ...PAPER.pageSetup!, margins: MARGIN_PRESETS[0].margins } });
    expect(plain).toContain(`Worksheet · A4 · ${setup.marginPreset0}`);
    expect(plain).not.toContain(en.hasWatermark);
    expect(plain).not.toContain(en.hasCover);
  });

  it('names a watermark, odd margins, spacing and versions', () => {
    const full = line({
      ...PAPER,
      lineSpacing: 1.5,
      versions: { count: 3, seed: 1 },
      pageSetup: { ...PAPER.pageSetup!, margins: { top: 999, right: 999, bottom: 999, left: 999 } },
      watermark: { on: true, src: 'data:image/png;base64,iVBORw0KGgo=', widthPx: 9, heightPx: 9 },
    });
    for (const words of [en.customMargins, '1.5 line spacing', '3 versions', en.hasWatermark]) expect(full).toContain(words);
  });

  it('a mock paper is named, its fixed margins are not', () => {
    const mock = line(createWorksheetFrom({ documentType: 'paper1', name: 'Mock' }));
    expect(mock).toContain(en.kindPaper1);
    expect(mock).toContain(en.hasCover);
    expect(mock).not.toContain(en.customMargins);
  });
});
