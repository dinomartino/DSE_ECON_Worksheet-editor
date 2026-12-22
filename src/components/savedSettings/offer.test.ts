import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@/registry';
import { createWorksheetFrom } from '@/model/newWorksheet';
import { bi } from '@/model/text';
import type { Worksheet } from '@/model/types';
import { sameSettings, settingsOf } from '@/model/worksheetSettings';
import { listSettings, MAX_SAVED_SETTINGS, openSettings, SAVED_SETTINGS, saveSettings } from '@/settings/savedSettings';
import { LANGUAGE_SETTINGS } from '@/settings/language';
import { appSettings } from '@/settings/store';
import type { NoticeInput } from '@/store/notices';
import { memoryStorage } from '@/test/memoryStorage';
import { offerToSaveSettings } from './offer';

const quiz = (patch: Partial<Worksheet> = {}): Worksheet => ({
  ...createWorksheetFrom({ documentType: 'classroom', name: 'S5 Demand quiz 3' }),
  title: bi('Demand quiz', '需求小測'),
  baseFontSize: 12,
  ...patch,
});
const section = () => appSettings.read(SAVED_SETTINGS);

let shown: NoticeInput[];
const offer = (worksheet: Worksheet) => {
  shown = [];
  offerToSaveSettings(worksheet, 'zh', (input) => shown.push(input));
  return shown[0];
};
const press = (notice: NoticeInput, label: string) => notice.actions!.find((action) => action.label === label)!.run();

beforeEach(() => {
  vi.stubGlobal('window', { localStorage: memoryStorage() });
  appSettings.reset(SAVED_SETTINGS);
  return () => {
    appSettings.reset(SAVED_SETTINGS);
    appSettings.reset(LANGUAGE_SETTINGS);
    vi.unstubAllGlobals();
  };
});

describe('the offer after an export', () => {
  it('is one notice with a name filled in, topic and number left out', () => {
    const notice = offer(quiz());
    expect(shown).toHaveLength(1);
    expect(notice.field?.value).toBe('S5 quiz');
    expect(notice.actions?.filter((action) => action.primary)).toHaveLength(1);
  });

  it('saves the exported paper’s settings under the typed name, with its language', () => {
    const paper = quiz();
    const notice = offer(paper);
    notice.field!.onChange('  Weekly quiz ');
    press(notice, 'Save settings');
    const [entry] = listSettings(section());
    expect(entry).toMatchObject({ name: 'Weekly quiz', language: 'zh' });
    expect(sameSettings(settingsOf(paper), openSettings(section(), entry)!)).toBe(true);
    expect(shown[1]).toMatchObject({ id: notice.id, tone: 'success' });
    expect(shown[1].body).toContain('Weekly quiz');
  });

  it('a name cleared by the teacher falls back to the suggested one', () => {
    const notice = offer(quiz());
    notice.field!.onChange('   ');
    press(notice, 'Save settings');
    expect(listSettings(section())[0].name).toBe('S5 quiz');
  });

  it('stays quiet for saved settings, on another topic too, and for untouched ones', () => {
    saveSettings('S5 quiz', settingsOf(quiz()), 'en');
    expect(offer(quiz())).toBeUndefined();
    expect(offer(quiz({ name: 'S5 Supply quiz 4', title: bi('Supply quiz', '') }))).toBeUndefined();
    expect(offer(createWorksheetFrom({ documentType: 'classroom', name: 'Plain' }))).toBeUndefined();
    expect(offer(quiz({ baseFontSize: 13 }))).toBeDefined();
  });

  it('closing it is a no for those settings only', () => {
    offer(quiz()).onDismiss!();
    expect(offer(quiz())).toBeUndefined();
    expect(offer(quiz({ baseFontSize: 13 }))?.field?.value).toBe('S5 quiz');
  });

  it('Don’t ask again turns it off and says where to turn it back on', () => {
    press(offer(quiz()), 'Don’t ask again');
    expect(section().offer).toBe(false);
    expect(shown[1].body).toContain('Setup → Saved settings');
    expect(offer(quiz())).toBeUndefined();
  });

  it('says so when the list filled up before Save was pressed', () => {
    const notice = offer(quiz());
    for (let n = 0; n < MAX_SAVED_SETTINGS; n += 1) saveSettings(`Set ${n}`, settingsOf(quiz({ baseFontSize: 14 })), 'en');
    press(notice, 'Save settings');
    expect(shown[1]).toMatchObject({ tone: 'error' });
    expect(listSettings(section())).toHaveLength(MAX_SAVED_SETTINGS);
  });

  it('is in Chinese when the interface is', () => {
    appSettings.write(LANGUAGE_SETTINGS, { ui: 'zh-HK' });
    expect(offer(quiz()).actions?.map((action) => action.label)).toEqual(['儲存設定', '不再詢問']);
  });
});
