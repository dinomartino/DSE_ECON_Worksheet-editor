import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CloudView } from '@/encryptedCloud/cloudView';
import { UiLanguageOverride } from '@/i18n/language';
import type { SyncView } from '@/sync/syncView';
import type { CloudActions } from './EncryptedCloudPanel';
import { StorageChoices, type StorageChoice } from './StorageChoices';

/** Settings → Storage's three choices (k-0857, PLAN § 1): one copy elsewhere at a time. */

const never = () => new Promise<never>(() => {});
const actions = new Proxy({}, { get: () => never }) as CloudActions;
const OFF: CloudView = { on: false, papers: null, computers: null, refusal: null };
const NONE: SyncView = { location: { deviceId: 'd', root: null, status: 'none' }, status: { state: 'stopped' }, attention: [] };
const FOLDER: SyncView = { ...NONE, location: { deviceId: 'd', root: '/Drive/Econ Studio', status: 'ok' } };

const html = (view: SyncView, cloud: CloudView, choice?: StorageChoice, lang: 'en' | 'zh-HK' = 'en') =>
  renderToStaticMarkup(
    (
      <UiLanguageOverride.Provider value={lang}>
        <StorageChoices view={view} cloud={cloud} cloudActions={actions} folderPane={<p>FOLDER PANE</p>} attention={null} initialChoice={choice} />
      </UiLanguageOverride.Provider>
    ) as ReactElement,
  );
const radios = (markup: string) =>
  [...markup.matchAll(/<input type="radio"[^>]*>/g)].map((m) => ({
    value: /value="(\w+)"/.exec(m[0])![1],
    checked: m[0].includes('checked'),
    disabled: m[0].includes('disabled'),
  }));

describe('StorageChoices', () => {
  it('names the three choices in both languages, This device chosen when nothing else is on', () => {
    const en = html(NONE, OFF);
    expect(en).toContain('Where your papers are kept');
    expect(en).toContain('This device');
    expect(en).toContain('My own cloud folder');
    expect(en).toContain('Encrypted cloud (we can&#x27;t read it)');
    expect(en).toContain('Your papers are kept only on this computer.');
    expect(radios(en)).toEqual([
      { value: 'device', checked: true, disabled: false },
      { value: 'folder', checked: false, disabled: false },
      { value: 'cloud', checked: false, disabled: false },
    ]);
    const zh = html(NONE, OFF, undefined, 'zh-HK');
    expect(zh).toContain('只在這部電腦');
    expect(zh).toContain('我自己的雲端資料夾');
    expect(zh).toContain('加密雲端（我們無法閱讀）');
  });

  it('a folder in use: its pane, and the cloud waits until it is stopped', () => {
    const en = html(FOLDER, OFF);
    expect(en).toContain('FOLDER PANE');
    expect(radios(en).map((r) => [r.value, r.checked, r.disabled])).toEqual([
      ['device', false, true],
      ['folder', true, false],
      ['cloud', false, true],
    ]);
    expect(en).toContain('One copy at a time: stop the one in use first.');
  });

  it('the cloud in use: its status, and the folder waits', () => {
    const en = html(NONE, { on: true, papers: 3, computers: 2, refusal: null });
    expect(en).not.toContain('FOLDER PANE');
    expect(en).toContain('Turn off on this computer');
    expect(radios(en).map((r) => [r.value, r.checked, r.disabled])).toEqual([
      ['device', false, true],
      ['folder', false, true],
      ['cloud', true, false],
    ]);
  });

  it('picking Encrypted cloud with nothing on opens its first step; nothing starts by itself', () => {
    const en = html(NONE, OFF, 'cloud');
    expect(en).toContain('Sign in with DSEcon Mentor');
    expect(en).not.toContain('Turn off on this computer');
  });
});
