import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CloudView } from '@/encryptedCloud/cloudView';
import { resolveMessages } from '@/i18n/catalogue';
import { UiLanguageOverride } from '@/i18n/language';
import { CLOUD_MESSAGES } from './cloud.messages';
import type { SyncView } from '@/sync/syncView';
import type { PendingCode } from '@/encryptedCloud/manage';
import { changePasswordFlow, checkOnly, codeJoinFlow, keyChangeFlow, recordsWarnings, rememberFlow, resealFlow, startOverFlow, typeBackFlow, unlockAgainFlow } from './cloudFlows';
import { EncryptedCloudPanel, StrengthMeter, type CloudActions, type CloudStep } from './EncryptedCloudPanel';
import { RecoverySheet } from './RecoverySheet';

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
  overview: never,
  changePassword: never,
  forgotPassword: never,
  makeBackupCode: never,
  removeBackupCode: never,
  removeComputer: never,
  changeKey: never,
  unlockAgain: never,
  unlockByCode: never,
  startOver: never,
  checkRecords: never,
  rememberDue: never,
  checkRemember: never,
  skipRemember: never,
  reseal: never,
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

  // ── Phase 5 (k-0858) ────────────────────────────────────────────────────────────────
  const en = resolveMessages(CLOUD_MESSAGES, 'en');
  const zh = resolveMessages(CLOUD_MESSAGES, 'zh-HK');
  const fake = (over: Partial<CloudActions>): CloudActions => ({ ...actions, ...over });
  const signal = new AbortController().signal;

  it('on: the three password buttons use § 3.6 words, the computers and backup sections are there, Start over apart', () => {
    const markup = text(panel({ kind: 'explain' }, { cloud: ON }));
    expect(markup).toContain('Change cloud storage password');
    expect(markup).toContain('Forgot your cloud storage password?');
    expect(markup).toContain('My cloud storage password may have leaked');
    expect(markup).toContain(en.computersTitle);
    expect(markup).toContain(en.backupTitle);
    expect(markup).toContain(en.startOver);
    expect(text(panel({ kind: 'explain' }, { cloud: ON }, 'zh-HK'))).toContain('我的雲端儲存密碼可能已外洩');
  });

  it('relock: sync stopped by a key change elsewhere shows the new-password card, not the manage sections', () => {
    const view: SyncView = { status: { state: 'unavailable', reason: 'relock' }, attention: [] };
    const markup = text(panel({ kind: 'explain' }, { cloud: { ...ON, refusal: 'unknown_generation' }, view }));
    expect(markup).toContain(en.relockBody);
    expect(markup).toContain(en.passwordLabel);
    expect(markup).toContain(en.passwordNotMentor);
    expect(markup).toContain(en.useCode);
    expect(markup).not.toContain(en.computersTitle);
  });

  it('reseal (k-0858, Mentor docs/VAULT.md § 13): Mentor lost its seal key, the restore card replaces the manage sections', () => {
    const view: SyncView = { status: { state: 'unavailable', reason: 'reseal' }, attention: [] };
    const markup = text(panel({ kind: 'explain' }, { cloud: ON, view }));
    expect(markup).toContain(en.resealTitle);
    expect(markup).toContain(en.resealBody);
    expect(markup).toContain(en.passwordNotMentor);
    expect(markup).toContain(en.resealButton);
    expect(markup).not.toContain(en.computersTitle);
  });

  it('unlock step: backup code instead, and a quiet Start over', () => {
    const markup = text(panel({ kind: 'unlock' }));
    expect(markup).toContain(en.useCode);
    expect(markup).toContain(en.startOver);
    expect(text(panel({ kind: 'startOver' }))).toContain(en.startOverUnlockBody);
  });

  it('change password: changed, same as the current one, and a wrong current one', async () => {
    const input = { current: 'a', next: 'b' };
    const changed = await changePasswordFlow(fake({ changePassword: async () => ({ status: 'changed' }) }), en, input);
    expect(changed).toEqual({ notice: { tone: 'ok', text: en.passwordChanged }, next: 'done' });
    const same = await changePasswordFlow(fake({ changePassword: async () => ({ status: 'same' }) }), en, input);
    expect(same).toEqual({ notice: { tone: 'problem', text: 'That is your current cloud storage password. Choose a new one.' }, next: 'new' });
    const wrong = await changePasswordFlow(fake({ changePassword: async () => ({ status: 'wrong_current' }) }), zh, input);
    expect(wrong).toEqual({ notice: { tone: 'problem', text: zh.wrongCurrent }, next: 'current' });
    const broke = await changePasswordFlow(fake({ changePassword: async () => Promise.reject(new Error('x')) }), en, input);
    expect(broke.notice.text).toBe(en.failed);
  });

  it('recovery sheet: seven groups, Print first, the warning, and two groups asked with the code hidden', () => {
    const pending: PendingCode = { code: 'ABCD-EFGH-JKMN-PQRS-TVWX-YZ23-4567', askGroups: [1, 5], save: async () => 'saved' };
    const markup = html(<RecoverySheet pending={pending} m={en} saves onSaved={() => {}} onSkip={() => {}} />);
    for (const group of pending.code.split('-')) expect(markup).toContain(group);
    expect(markup.indexOf(`>${en.sheetPrint}<`)).toBeGreaterThan(0);
    expect(markup.indexOf(`>${en.sheetPrint}<`)).toBeLessThan(markup.indexOf(`>${en.sheetPdf}<`));
    expect(markup.indexOf(`>${en.sheetPdf}<`)).toBeLessThan(markup.indexOf(`>${en.sheetCopy}<`));
    expect(text(markup)).toContain(en.sheetWarning);
    expect(text(markup)).toContain('Group 2');
    expect(text(markup)).toContain('Group 6');
    expect(markup).toMatch(/type="password"/);
    expect(text(markup)).toContain(en.sheetSkip);
  });

  it('type-back: a mismatch names the two groups to look at, then the right groups save', async () => {
    let saved = false;
    const pending: PendingCode = {
      code: 'ABCD-EFGH-JKMN-PQRS-TVWX-YZ23-4567',
      askGroups: [1, 5],
      save: async (typed) => {
        if (typed[0] !== 'EFGH' || typed[1] !== 'YZ23') return 'mismatch';
        saved = true;
        return 'saved';
      },
    };
    const bad = await typeBackFlow(pending, en, ['EFGH', 'WRONG'], true);
    expect(bad).toEqual({ kind: 'mismatch', notice: { tone: 'problem', text: "That doesn't match. Look at group 2 and group 6 on the sheet again." } });
    expect(saved).toBe(false);
    expect(await typeBackFlow(pending, en, ['EFGH', 'YZ23'], true)).toEqual({ kind: 'saved' });
    expect(saved).toBe(true);
  });

  it('a code Mentor already holds is only checked: dashes, case and look-alikes are forgiven, nothing is saved', async () => {
    const pending = checkOnly('ABCD-EFGH-JKMN-PQRS-TVWX-YZ23-4567', () => [0, 6]);
    expect(await pending.save(['abcd', '45-67'])).toBe('saved');
    expect(await pending.save(['abcd', '4568'])).toBe('mismatch');
  });

  it('key change: progress is reported, a done change hands back the new code, and every stop says nothing changed', async () => {
    const seen: [number, number][] = [];
    const done = await keyChangeFlow(
      fake({
        changeKey: async (input) => {
          input.progress?.(1, 3);
          input.progress?.(3, 3);
          return { status: 'done', generation: 2, revision: 9, code: 'ABCD-EFGH-JKMN-PQRS-TVWX-YZ23-4567' };
        },
      }),
      en,
      { password: 'new', withCode: true },
      () => {},
      signal,
      (a, b) => seen.push([a, b]),
    );
    expect(done).toEqual({ kind: 'done', code: 'ABCD-EFGH-JKMN-PQRS-TVWX-YZ23-4567' });
    expect(seen).toEqual([[1, 3], [3, 3]]);
    expect(en.relocking(1, 3)).toBe('Re-locking papers: 1 of 3');
    const stop = (status: 'busy' | 'unreadable' | 'cancelled' | 'same') =>
      keyChangeFlow(fake({ changeKey: async () => (status === 'unreadable' ? { status, key: 'k' } : { status }) }), en, { password: 'p', withCode: false }, () => {}, signal, () => {});
    expect(await stop('busy')).toEqual({ kind: 'stopped', notice: { tone: 'problem', text: 'Other computers kept saving; nothing changed. Try again in a few minutes.' } });
    expect(await stop('unreadable')).toEqual({ kind: 'stopped', notice: { tone: 'problem', text: "One paper in the cloud couldn't be read, so nothing was changed. Try again later." } });
    expect(await stop('cancelled')).toMatchObject({ kind: 'stopped', notice: { text: en.notConfirmed } });
    expect(await stop('same')).toEqual({ kind: 'stopped', retry: true, notice: { tone: 'problem', text: 'That is your current cloud storage password. A key change needs a new one.' } });
    const thrown = await keyChangeFlow(fake({ changeKey: async () => Promise.reject(new Error('x')) }), en, { password: 'p', withCode: false }, () => {}, signal, () => {});
    expect(thrown).toEqual({ kind: 'stopped', notice: { tone: 'problem', text: en.failed } });
  });

  it('restoring Mentor\'s records: done (with or without a code), not needed, no record, cancelled, wrong, thrown', async () => {
    const via = (out: Awaited<ReturnType<CloudActions['reseal']>>) => fake({ reseal: async () => out });
    const run = (out: Awaited<ReturnType<CloudActions['reseal']>>) => resealFlow(via(out), en, 'p', () => {}, signal);
    expect(await run({ status: 'done', hadCode: true })).toEqual({ kind: 'done', notice: { tone: 'ok', text: en.resealDone } });
    expect(await run({ status: 'done', hadCode: false })).toEqual({ kind: 'done', notice: { tone: 'ok', text: en.resealDoneNoCode } });
    expect(await run({ status: 'not_needed' })).toEqual({ kind: 'done', notice: { tone: 'ok', text: en.resealNotNeeded } });
    expect(await run({ status: 'no_record' })).toEqual({ kind: 'problem', notice: { tone: 'problem', text: en.resealNoRecord } });
    expect(await run({ status: 'cancelled' })).toEqual({ kind: 'problem', notice: { tone: 'problem', text: en.notConfirmed } });
    expect(await run({ status: 'wrong', triesLeft: { hour: 4, day: 19 } })).toEqual({ kind: 'problem', notice: { tone: 'problem', text: en.wrong(4) } });
    expect(await run({ status: 'locked' })).toMatchObject({ notice: { text: en.locked } });
    const thrown = await resealFlow(fake({ reseal: async () => Promise.reject(new Error('x')) }), en, 'p', () => {}, signal);
    expect(thrown).toEqual({ kind: 'problem', notice: { tone: 'problem', text: en.failed } });
  });

  it('unlock again after a key change elsewhere: unlocked, wrong with tries left, a typo in the code, removed', async () => {
    const via = (out: Awaited<ReturnType<CloudActions['unlockAgain']>>) => fake({ unlockAgain: async () => out });
    expect(await unlockAgainFlow(via({ status: 'unlocked' }), en, { password: 'p' })).toEqual({ kind: 'unlocked' });
    expect(await unlockAgainFlow(via({ status: 'wrong', triesLeft: { hour: 3, day: 10 } }), en, { password: 'p' })).toEqual({ kind: 'problem', notice: { tone: 'problem', text: en.wrong(3) } });
    expect(await unlockAgainFlow(via({ status: 'wrong', triesLeft: { hour: 2, day: 10 } }), en, { code: 'x' })).toEqual({ kind: 'problem', notice: { tone: 'problem', text: en.codeWrong(2) } });
    expect(await unlockAgainFlow(via({ status: 'mistyped' }), en, { code: 'x' })).toEqual({ kind: 'problem', notice: { tone: 'problem', text: en.codeMistyped } });
    expect(await unlockAgainFlow(via({ status: 'rate_limited', retryAfterSeconds: 60 }), en, { password: 'p' })).toMatchObject({ notice: { text: en.rateLimited } });
    expect(await unlockAgainFlow(via({ status: 'locked' }), en, { password: 'p' })).toMatchObject({ notice: { text: en.locked } });
    expect(await unlockAgainFlow(via({ status: 'removed' }), en, { password: 'p' })).toEqual({ kind: 'removed' });
    expect(en.relockRemoved).toBe('This computer was removed from Encrypted cloud on another computer.');
  });

  it('joining with a backup code: unlocked leads on, and every refusal has its own line', async () => {
    const via = (out: Awaited<ReturnType<CloudActions['unlockByCode']>>) => fake({ unlockByCode: async () => out });
    expect(await codeJoinFlow(via({ status: 'unlocked', vaultId: 'v' }), en, 'c')).toEqual({ kind: 'unlocked' });
    expect(await codeJoinFlow(via({ status: 'no_vault' }), en, 'c')).toEqual({ kind: 'noVault' });
    expect(await codeJoinFlow(via({ status: 'no_code' }), en, 'c')).toMatchObject({ notice: { text: 'This account has no backup code.' } });
    expect(await codeJoinFlow(via({ status: 'mistyped' }), en, 'c')).toMatchObject({ notice: { text: en.codeMistyped } });
    expect(await codeJoinFlow(via({ status: 'wrong', triesLeft: null }), en, 'c')).toMatchObject({ notice: { text: en.codeWrongNoCount } });
  });

  it('remember check: right, wrong (suggests a new one), and no record hides the card', async () => {
    const via = (out: 'ok' | 'wrong' | 'no_record') => fake({ checkRemember: async () => out });
    expect(await rememberFlow(via('ok'), en, 'p')).toEqual({ kind: 'ok', notice: { tone: 'ok', text: en.rememberOk } });
    expect(await rememberFlow(via('wrong'), en, 'p')).toEqual({ kind: 'wrong', notice: { tone: 'problem', text: "That doesn't match." } });
    expect(await rememberFlow(via('no_record'), en, 'p')).toEqual({ kind: 'gone' });
    expect(en.rememberWrongHelp).toBe('Choose a new one while this computer still can.');
  });

  it('records check: only what failed is warned about, in its own words', () => {
    expect(recordsWarnings({ password: true, code: true }, en)).toEqual([]);
    expect(recordsWarnings({ password: false, code: true }, en)).toEqual([{ id: 'password', text: 'Your cloud storage password may not work on a new computer any more.' }]);
    expect(recordsWarnings({ password: true, code: false }, zh)).toEqual([{ id: 'code', text: zh.recordsCode }]);
    expect(recordsWarnings({ password: false, code: false }, en).map((w) => w.id)).toEqual(['password', 'code']);
  });

  it('start over: cancelling on the website changes nothing; deleting says so', async () => {
    const asked: boolean[] = [];
    const via = (out: 'deleted' | 'cancelled') => fake({ startOver: async (withProof) => (asked.push(withProof), out) });
    expect(await startOverFlow(via('cancelled'), en, true, () => {}, signal)).toEqual({ tone: 'problem', text: en.notConfirmed });
    expect(await startOverFlow(via('deleted'), en, false, () => {}, signal)).toEqual({ tone: 'ok', text: en.startOverDone });
    expect(asked).toEqual([true, false]);
    const aborted = new AbortController();
    aborted.abort();
    expect(await startOverFlow(via('cancelled'), en, true, () => {}, aborted.signal)).toBe('aborted');
  });
});
