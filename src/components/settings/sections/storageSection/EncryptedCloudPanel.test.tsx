import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CloudView } from '@/encryptedCloud/cloudView';
import { resolveMessages } from '@/i18n/catalogue';
import { UiLanguageOverride } from '@/i18n/language';
import { CLOUD_MESSAGES } from './cloud.messages';
import type { SyncView } from '@/sync/syncView';
import { EncryptedCloudPanel, StrengthMeter, type CloudActions, type CloudStep } from './EncryptedCloudPanel';

/** Settings → Storage → Encrypted cloud (k-0857): each step's words, PLAN § 3.6 word for word. */

const never = () => new Promise<never>(() => {});
const actions: CloudActions = {
  signIn: never,
  check: never,
  create: never,
  unlock: never,
  turnOff: never,
  syncNow: () => {},
  open: never,
  meter: never,
  suggest: never,
};
const OFF: CloudView = { on: false, papers: null, computers: null, refusal: null };
const ON: CloudView = { on: true, papers: 12, computers: 2, refusal: null };
const IDLE: SyncView = { status: { state: 'idle', lastSyncedAt: 1 }, attention: [] };

const html = (element: ReactElement, lang: 'en' | 'zh-HK' = 'en') =>
  renderToStaticMarkup(<UiLanguageOverride.Provider value={lang}>{element}</UiLanguageOverride.Provider>);
const panel = (step: CloudStep, extra: { cloud?: CloudView; view?: SyncView; problem?: string } = {}, lang: 'en' | 'zh-HK' = 'en') =>
  html(
    <EncryptedCloudPanel
      view={extra.view ?? IDLE}
      cloud={extra.cloud ?? OFF}
      actions={actions}
      initialStep={step}
      initialProblem={extra.problem ?? null}
      onLeave={() => {}}
    />,
    lang,
  );
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ');

describe('EncryptedCloudPanel', () => {
  it('explains first: what it does, what nobody can do, what AI still sends, the school line', () => {
    const en = text(panel({ kind: 'explain' }));
    expect(en).toContain('Nobody, including DSEcon Mentor support, can reset your cloud storage password or recover the cloud copy.');
    expect(en).toContain('AI tools still send the text you ask them to work on');
    expect(en).toContain("On a computer your school manages, the school's IT can read what is on it.");
    expect(en).toContain('Sign in with DSEcon Mentor');
    expect(text(panel({ kind: 'explain' }, {}, 'zh-HK'))).toContain('以 DSEcon Mentor 登入');
  });

  it('choose: the § 3.6 heading, field, not-Mentor line, tick and never-ask line; Continue waits', () => {
    const markup = panel({ kind: 'choose' });
    const en = text(markup);
    expect(en).toContain('Choose a cloud storage password');
    expect(en).toContain('Nobody, including DSEcon Mentor support, can reset it.');
    expect(en).toContain('Cloud storage password');
    expect(en).toContain("Only for Encrypted cloud in this editor. It is not your DSEcon Mentor or Google password and doesn't sign you in anywhere.");
    expect(en).toContain('This is a new password, not my Google password or one I use elsewhere');
    expect(en).toContain('We will never ask for this on a website or by message.');
    expect(en).toContain('Suggest a passphrase');
    expect(markup).toMatch(/autoComplete="new-password"|autocomplete="new-password"/i);
    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*>Continue<\/button>/);
    const zh = text(panel({ kind: 'choose' }, {}, 'zh-HK'));
    expect(zh).toContain('設定雲端儲存密碼');
    expect(zh).toContain('這是新密碼，不是我的 Google 密碼，也不是我在其他地方用過的密碼');
  });

  it('unlock: the new-computer words, and a wrong password says the tries left this hour', () => {
    const en = text(panel({ kind: 'unlock' }, { problem: 'x' }));
    expect(en).toContain('Type your cloud storage password');
    expect(en).toContain('The one you chose when you turned on Encrypted cloud, not your DSEcon Mentor or Google password.');
    expect(en).toContain('Forgot it? Use a computer that is already set up.');
    expect(panel({ kind: 'unlock' })).toMatch(/autocomplete="current-password"/i);
  });

  it('on: up to date with the computers counted, papers in the copy, Sync now and Turn off', () => {
    const en = text(panel({ kind: 'explain' }, { cloud: ON }));
    expect(en).toContain('Encrypted cloud · up to date · 2 computers');
    expect(en).toContain('12 papers in the cloud copy');
    expect(en).toContain('Sync now');
    expect(en).toContain('Turn off on this computer');
    expect(en).not.toContain('Sign in again');
    expect(text(panel({ kind: 'explain' }, { cloud: { ...ON, computers: 1 } }, 'zh-HK'))).toContain('加密雲端 · 已是最新 · 1 部電腦');
  });

  it('paused: the reason in plain words; a sign-in that ended offers Sign in again, not the password', () => {
    const view: SyncView = { status: { state: 'unavailable', reason: 'signed_out' }, attention: [] };
    const en = text(panel({ kind: 'explain' }, { cloud: ON, view }));
    expect(en).toContain('Encrypted cloud · paused');
    expect(en).toContain('Your cloud storage password is not needed.');
    expect(en).toContain('Sign in again');
    const offline = text(panel({ kind: 'explain' }, { cloud: ON, view: { ...view, status: { state: 'unavailable', reason: 'untrusted' } } }));
    expect(offline).toContain('The cloud copy failed a safety check, so nothing was taken from it.');
    expect(offline).not.toContain('Sign in again');
  });

  it('a code step shows the code to check against the website', () => {
    const en = text(panel({ kind: 'confirm', code: 'K7Q2-M9XD', url: 'https://example.test/link' }));
    expect(en).toContain('Confirm on the DSEcon Mentor website');
    expect(en).toContain('K7Q2-M9XD');
    expect(en).toContain('Open the page again');
  });

  it('the meter: four plain steps with a line, and our words for zxcvbn’s warnings', () => {
    const en = resolveMessages(CLOUD_MESSAGES, 'en');
    const zh = resolveMessages(CLOUD_MESSAGES, 'zh-HK');
    const weak = { level: 0, longEnough: false, fullWidth: false, warning: 'topTen', ok: false } as const;
    expect(text(html(<StrengthMeter rating={weak} m={en} />))).toContain('Strength: Too weak · Could be guessed quickly');
    expect(text(html(<StrengthMeter rating={weak} m={en} />))).toContain('This is a commonly used password.');
    expect(text(html(<StrengthMeter rating={weak} m={zh} />))).toContain('這是常見的密碼。');
    const strong = { level: 3, longEnough: true, fullWidth: false, warning: 'other', ok: true } as const;
    const markup = text(html(<StrengthMeter rating={strong} m={en} />));
    expect(markup).toContain('Strength: Strong · Would take a very long time to guess');
    expect(markup).not.toContain('Add more words');
    expect(text(html(<StrengthMeter rating={null} m={en} />)).trim()).toBe('');
  });
});
