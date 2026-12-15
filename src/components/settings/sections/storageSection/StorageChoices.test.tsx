import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CloudView } from '@/encryptedCloud/cloudView';
import { UiLanguageOverride } from '@/i18n/language';
import type { SyncView } from '@/sync/syncView';
import type { CloudActions } from './EncryptedCloudPanel';
import { StorageChoices, type Phase, type StorageChoice } from './StorageChoices';
import type { Switched } from './storageSwitch';

/** Settings → Storage's three choices (k-0857, PLAN § 1): one copy elsewhere at a time. */

const never = () => new Promise<never>(() => {});
const actions = new Proxy({}, { get: () => never }) as CloudActions;
const OFF: CloudView = { on: false, papers: null, computers: null, refusal: null };
const NONE: SyncView = { location: { deviceId: 'd', root: null, status: 'none' }, status: { state: 'stopped' }, attention: [] };
const FOLDER: SyncView = { ...NONE, location: { deviceId: 'd', root: '/Drive/Econ Studio', status: 'ok' } };

const html = (
  view: SyncView,
  cloud: CloudView,
  choice?: StorageChoice,
  lang: 'en' | 'zh-HK' = 'en',
  more: { asking?: StorageChoice; switched?: Switched; phase?: Phase } = {},
) =>
  renderToStaticMarkup(
    (
      <UiLanguageOverride.Provider value={lang}>
        <StorageChoices
          view={view}
          cloud={cloud}
          cloudActions={actions}
          folderPane={<p>FOLDER PANE</p>}
          stopFolder={never}
          syncFolder={never}
          attention={null}
          initialChoice={choice}
          initialAsking={more.asking}
          initialSwitched={more.switched}
          initialPhase={more.phase}
        />
      </UiLanguageOverride.Provider>
    ) as ReactElement,
  );
const ON: CloudView = { on: true, papers: 3, computers: 2, refusal: null };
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
    expect(zh).toContain('加密雲端（我們無法查閱）');
  });

  it('a folder in use: its pane; the others are greyed but can still be chosen (k-0903)', () => {
    const en = html(FOLDER, OFF);
    expect(en).toContain('FOLDER PANE');
    expect(radios(en).map((r) => [r.value, r.checked, r.disabled])).toEqual([
      ['device', false, false],
      ['folder', true, false],
      ['cloud', false, false],
    ]);
    expect(en).toContain('One copy at a time: choosing another stops the one in use on this computer first.');
    expect(en.match(/opacity-55/g)).toHaveLength(2);
  });

  it('the cloud in use: its status; the folder is greyed but can still be chosen (k-0903)', () => {
    const en = html(NONE, ON);
    expect(en).not.toContain('FOLDER PANE');
    expect(en).toContain('Turn off on this computer');
    expect(radios(en).map((r) => [r.value, r.checked, r.disabled])).toEqual([
      ['device', false, false],
      ['folder', false, false],
      ['cloud', true, false],
    ]);
  });

  it('picking Encrypted cloud with nothing on opens its first step; nothing starts by itself', () => {
    const en = html(NONE, OFF, 'cloud');
    expect(en).toContain('Sign in with DSEcon Mentor');
    expect(en).not.toContain('Turn off on this computer');
  });

  it('folder → Encrypted cloud opens a pop-up naming what is on now and the folder; nothing starts before Turn off and switch (k-0903, u-apzt)', () => {
    const en = html(FOLDER, OFF, undefined, 'en', { asking: 'cloud' });
    expect(en).toContain('role="alertdialog"');
    expect(en).toContain('Switch to Encrypted cloud?');
    expect(en).toMatch(/On now:<\/span> <span[^>]*>My own cloud folder</);
    expect(en).toContain(
      'Syncing with “Econ Studio” stops on this computer. The folder and your papers on this computer stay as they are. Then set up Encrypted cloud.',
    );
    expect(en).toContain('>Turn off and switch<');
    expect(en).toContain('>Cancel<');
    // The pop-up sits over the folder's own pane; the cloud's setup has not opened.
    expect(en).toContain('FOLDER PANE');
    expect(en).not.toContain('Sign in with DSEcon Mentor');
    const zh = html(FOLDER, OFF, undefined, 'zh-HK', { asking: 'cloud' });
    expect(zh).toContain('轉用「加密雲端」？');
    // Chinese pieces join with no space after the full stop or colon.
    expect(zh).toContain('這部電腦會停止與「Econ Studio」同步。該資料夾和這部電腦上的試卷都會保持原狀。然後設定「加密雲端」。');
    expect(zh).toMatch(/現正使用：<\/span><span[^>]*>我自己的雲端資料夾</);
    expect(zh).toContain('現正使用：');
    expect(zh).toContain('>關閉並轉用<');
  });

  it('folder → This device and cloud → folder ask too, each saying what stops (k-0903)', () => {
    const device = html(FOLDER, OFF, undefined, 'en', { asking: 'device' });
    expect(device).toContain('Switch to This device?');
    expect(device).toContain('Syncing with “Econ Studio” stops on this computer.');
    expect(device).not.toContain('Then ');
    const folder = html(NONE, ON, undefined, 'en', { asking: 'folder' });
    expect(folder).toContain('Switch to My own cloud folder?');
    expect(folder).toContain('Encrypted cloud stops syncing on this computer and forgets its key.');
    expect(folder).toMatch(/On now:<\/span> <span[^>]*>Encrypted cloud \(we can&#x27;t read it\)</);
    expect(folder).toContain('Then choose the folder to use.');
    expect(folder).not.toContain('FOLDER PANE');
  });

  it('after Switch: Encrypted cloud’s setup opens, with a line that the folder has stopped (k-0903)', () => {
    const switched: Switched = { from: 'folder', folder: 'Econ Studio', to: 'cloud' };
    const en = html(NONE, OFF, 'cloud', 'en', { switched });
    expect(en).toContain('Syncing with “Econ Studio” has stopped on this computer. For now your papers are kept only on this computer.');
    expect(en).toContain('Sign in with DSEcon Mentor');
    expect(radios(en).find((r) => r.checked)?.value).toBe('cloud');
    expect(en).not.toContain('opacity-55');
    expect(en).not.toContain('alertdialog');
  });

  it('setup cancelled after Switch: This device, with that plain line in place of the usual one (k-0903)', () => {
    const switched: Switched = { from: 'folder', folder: 'Econ Studio', to: 'cloud' };
    const en = html(NONE, OFF, 'device', 'en', { switched });
    expect(radios(en).find((r) => r.checked)?.value).toBe('device');
    expect(en).toContain('Syncing with “Econ Studio” has stopped on this computer. For now your papers are kept only on this computer.');
    expect(en).not.toContain('Your papers are kept only on this computer.');
    const zh = html(NONE, OFF, 'device', 'zh-HK', { switched: { from: 'cloud', folder: '', to: 'folder' } });
    expect(zh).toContain('這部電腦已停止「加密雲端」同步。你的試卷暫時只儲存在這部電腦。');
  });

  it('Turn off and switch from the folder syncs it first, and says so in the pop-up (u-g0n1)', () => {
    const en = html(FOLDER, OFF, undefined, 'en', { asking: 'cloud', phase: { kind: 'syncing' } });
    expect(en).toContain('Syncing with “Econ Studio” first, so papers from your other computers come along…');
    expect(en).toContain('>Switching…<');
    expect(en).not.toContain('Switch anyway');
    const zh = html(FOLDER, OFF, undefined, 'zh-HK', { asking: 'cloud', phase: { kind: 'syncing' } });
    expect(zh).toContain('正在先與「Econ Studio」同步，讓其他電腦的試卷一併帶過來…');
  });

  it('the folder’s sync failed: said plainly, with Try again / Switch anyway / Cancel and what Switch anyway leaves behind (u-g0n1)', () => {
    const en = html(FOLDER, OFF, undefined, 'en', { asking: 'cloud', phase: { kind: 'syncFailed', reason: 'io' } });
    expect(en).toContain('Couldn&#x27;t sync with “Econ Studio” first');
    expect(en).toContain('The folder could not be read. Nothing was switched.');
    expect(en).toContain("Switch anyway stops syncing now: papers that are only in the folder won&#x27;t come along to this computer. They stay in the folder.");
    expect([...en.matchAll(/<button[^>]*>([^<]+)<\/button>/g)].map((b) => b[1]).slice(-3)).toEqual(['Try again', 'Switch anyway', 'Cancel']);
    expect(en).not.toContain('Turn off and switch');
    const late = html(FOLDER, OFF, undefined, 'en', { asking: 'cloud', phase: { kind: 'syncFailed', reason: 'timeout' } });
    expect(late).toContain('The sync took too long. Nothing was switched.');
    const zh = html(FOLDER, OFF, undefined, 'zh-HK', { asking: 'cloud', phase: { kind: 'syncFailed', reason: 'root-missing' } });
    expect(zh).toContain('未能先與「Econ Studio」同步');
    expect(zh).toContain('或仍在啟動。沒有轉用任何設定。');
    expect(zh).toContain('>再試一次<');
    expect(zh).toContain('>仍然轉用<');
    expect(zh).toContain('只在資料夾內的試卷不會帶到這部電腦');
  });
});
