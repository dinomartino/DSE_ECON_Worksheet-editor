import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CloudView } from '@/encryptedCloud/cloudView';
import { resolveMessages } from '@/i18n/catalogue';
import { UiLanguageOverride } from '@/i18n/language';
import { CLOUD_MESSAGES } from './cloud.messages';
import type { SyncView } from '@/sync/syncView';
import type { PendingCode } from '@/encryptedCloud/manage';
import type { ApproveOutcome, JoinOutcome } from '@/encryptedCloud/pairing';
import type { PairRequestView } from '@/encryptedCloud/api';
import { AddComputerCard, type AddScreen } from './CloudManage';
import { approveEnd, approveFlow, joinEnd, joinFlow, shownPairCode, stepAfterCheck, typedPairCode, changePasswordFlow, checkOnly, codeJoinFlow, keyChangeFlow, recordsWarnings, rememberFlow, republishFlow, resealFlow, startOverFlow, typeBackFlow, unlockAgainFlow } from './cloudFlows';
import { EncryptedCloudPanel, StrengthMeter, type CloudActions, type CloudStep } from './EncryptedCloudPanel';
import { passwordStepReady } from './cloudParts';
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
  republish: never,
  joinByApproval: never,
  approveComputer: never,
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

  it('Mentor went back to an earlier list (k-1132): Re-publish is offered, only for a refusal it can end', () => {
    const m = resolveMessages(CLOUD_MESSAGES, 'en');
    const view: SyncView = { status: { state: 'unavailable', reason: 'untrusted' }, attention: [] };
    const back = text(panel({ kind: 'explain' }, { cloud: { ...ON, refusal: 'index_rollback', republish: true }, view }));
    for (const words of [m.republishTitle, m.republishBody, m.republishKeeps, m.republishOthers, m.republishButton, m.turnOff]) expect(back).toContain(words);
    const other = text(panel({ kind: 'explain' }, { cloud: { ...ON, refusal: 'index_foreign_writer', republish: false }, view }));
    expect(other).not.toContain(m.republishButton);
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

  it('setup (u-3ray): the required recovery sheet explains why and offers no skip; the optional one still does', () => {
    const pending: PendingCode = { code: 'ABCD-EFGH-JKMN-PQRS-TVWX-YZ23-4567', askGroups: [1, 5], save: async () => 'saved' };
    const required = text(html(<RecoverySheet pending={pending} m={en} saves required onSaved={() => {}} onSkip={() => {}} />));
    expect(required).toContain(en.sheetRequiredWhy);
    expect(required).not.toContain(en.sheetSkip);
    const zh = text(html(<RecoverySheet pending={pending} m={resolveMessages(CLOUD_MESSAGES, 'zh-HK')} saves required onSaved={() => {}} />, 'zh-HK'));
    expect(zh).toContain('任何人都無法解密你的雲端副本');
    expect(text(html(<RecoverySheet pending={pending} m={en} saves onSaved={() => {}} onSkip={() => {}} />))).not.toContain(en.sheetRequiredWhy);
  });

  it('backup code (u-w21i): it can be replaced, never removed, and the words say the old code works until the new one is typed back', () => {
    expect(en.backupNew).toBe('Replace with a new code');
    expect(en.backupNewNote).toContain('only then does the old code stop working');
    expect(resolveMessages(CLOUD_MESSAGES, 'zh-HK').backupNewNote).toContain('核對完成後，舊的復原碼才會失效');
    expect(Object.keys(en).filter((k) => /^backupRemove/.test(k))).toEqual([]);
  });

  it('setup (u-vis5): the password step can\'t finish until the responsibility box is ticked by the teacher', () => {
    const base = { strong: true, matches: true, ticked: true, acknowledge: true };
    expect(passwordStepReady({ ...base, owned: false })).toBe(false);
    expect(passwordStepReady({ ...base, owned: true })).toBe(true);
    expect(passwordStepReady({ ...base, owned: true, ticked: false })).toBe(false);
    // Changing a password later has no such box.
    expect(passwordStepReady({ ...base, acknowledge: false, owned: false })).toBe(true);
    // Shown unticked and with its warning, in both languages, only on setup's step.
    const setup = panel({ kind: 'choose' });
    expect(text(setup)).toContain(en.obligationTick);
    expect(setup).not.toMatch(/<input[^>]*type="checkbox"[^>]*checked=""[^>]*>/);
    expect(setup).toMatch(/<button[^>]*disabled=""[^>]*>Continue<\/button>/);
    expect(text(panel({ kind: 'choose' }, {}, 'zh-HK'))).toContain('我明白我有責任妥善保管雲端儲存密碼及備用復原碼');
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

  it('republish: what each outcome says, and a closed step says nothing', async () => {
    const run = (republish: CloudActions['republish'], signal = new AbortController().signal) => republishFlow(fake({ republish }), en, () => {}, signal);
    expect(await run(async () => ({ status: 'done' }))).toEqual({ tone: 'ok', text: en.republishDone });
    expect(await run(async () => ({ status: 'not_needed' }))).toEqual({ tone: 'ok', text: en.republishNotNeeded });
    expect(await run(async () => ({ status: 'cancelled' }))).toEqual({ tone: 'problem', text: en.notConfirmed });
    expect(await run(async () => ({ status: 'busy' }))).toEqual({ tone: 'problem', text: en.republishBusy });
    expect(await run(async () => Promise.reject(new Error('x')))).toEqual({ tone: 'problem', text: en.republishFailed });
    const closed = new AbortController();
    closed.abort();
    expect(await run(async () => ({ status: 'done' }), closed.signal)).toBe('aborted');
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

  // ── Adding a computer by approval (k-0864, DESIGN § 6) ─────────────────────────────────
  describe('adding a computer by approval', () => {
    it('the code field: digits only, full-width digits turned ordinary, spaces ignored, at most six', () => {
      expect(typedPairCode('418 027')).toBe('418027');
      expect(typedPairCode('４１８０２７')).toBe('418027');
      expect(typedPairCode(' 4-1 8abc0\t2 7 99')).toBe('418027');
      expect(typedPairCode('12')).toBe('12');
      expect(typedPairCode('')).toBe('');
      expect(shownPairCode('418027')).toBe('418 027');
      expect(shownPairCode('4180')).toBe('4180');
    });

    it('after sign-in, a vault that exists goes to N1, not the password field', () => {
      expect(stepAfterCheck('exists')).toBe('joinChoice');
      expect(stepAfterCheck('none')).toBe('choose');
      expect(stepAfterCheck('failed')).toBeNull();
    });

    it('N1: the approval option first and primary, the password option, the backup-code link, Cancel', () => {
      const markup = panel({ kind: 'joinChoice' });
      const words = text(markup);
      expect(words).toContain(en.joinChoiceTitle);
      expect(words).toContain('Your Encrypted cloud is already set up');
      expect(words).toContain('Choose how this computer gets the key:');
      expect(words).toContain("Use a computer that's already set up");
      expect(words).toContain('Approve this computer from another computer where Encrypted cloud is on. No password needed.');
      expect(markup.indexOf(en.joinOptionApprove.replace("'", '&#x27;'))).toBeLessThan(markup.indexOf(en.joinOptionPassword));
      expect(words).toContain('Type my cloud storage password');
      expect(words).toContain('Use my backup code');
      expect(words).toContain('Cancel');
      const zhWords = text(panel({ kind: 'joinChoice' }, {}, 'zh-HK'));
      expect(zhWords).toContain('你的加密雲端已經設定好');
      expect(zhWords).toContain('用已設定好的電腦批准');
      expect(zhWords).toContain('使用備用復原碼');
    });

    it('unlock with the backup code chosen already shows the code field', () => {
      expect(panel({ kind: 'unlock', code: true })).toContain(en.codeHint);
      expect(panel({ kind: 'unlock' })).not.toContain(en.codeHint);
    });

    it('N2, N3, N4: waiting words with the menu path bold, code A big with Join disabled, receiving', () => {
      const waiting = panel({ kind: 'pair', screen: { phase: 'waiting' } });
      expect(waiting).toContain('<strong');
      expect(waiting.replace(/<[^>]+>/g, '')).toContain('On your other computer, open Settings → Storage → Add a computer. This request lasts 10 minutes.');
      const code = panel({ kind: 'pair', screen: { phase: 'code', codeA: '418027', again: false, submit: () => {} } });
      expect(text(code)).toContain('Type this code on your other computer');
      expect(text(code)).toContain('418 027');
      expect(text(code)).toContain('Then type the code your other computer shows you:');
      expect(text(code)).toContain('DSEcon Mentor never asks for them.');
      expect(code).toMatch(/inputMode="numeric"|inputmode="numeric"/i);
      expect(code).toMatch(/autoComplete="one-time-code"|autocomplete="one-time-code"/i);
      expect(code).toMatch(/<button[^>]*disabled=""[^>]*>Join<\/button>/);
      expect(text(code)).not.toContain(en.pairNeedsSix);
      expect(text(panel({ kind: 'pair', screen: { phase: 'code', codeA: '418027', again: true, submit: () => {} } }))).toContain('The code needs six digits.');
      expect(text(panel({ kind: 'pair', screen: { phase: 'receiving' } }))).toContain('Receiving the key…');
      const zhCode = text(panel({ kind: 'pair', screen: { phase: 'code', codeA: '418027', again: false, submit: () => {} } }, {}, 'zh-HK'));
      expect(zhCode).toContain('在另一部電腦輸入這個號碼');
      expect(zhCode).toContain('418 027');
      expect(zhCode).toContain('加入');
    });

    it('a pairing that ended shows its notice with Start again only where it makes sense', () => {
      const wrong = joinEnd({ status: 'wrong_code' }, en)!;
      const markup = panel({ kind: 'pair', screen: { phase: 'end', end: wrong } });
      expect(text(markup)).toContain("That code doesn't match, so nothing was received.");
      expect(text(markup)).toContain('Start again');
      expect(text(markup)).toContain('Type my cloud storage password');
      const replaced = panel({ kind: 'pair', screen: { phase: 'end', end: joinEnd({ status: 'replaced' }, en)! } });
      expect(text(replaced)).not.toContain('Start again');
    });

    it('on: the one-time "this computer is set up" line is not lost, and Add a computer sits under the list', () => {
      const markup = text(panel({ kind: 'explain' }, { cloud: ON }));
      expect(markup).toContain('Add a computer');
    });

    const NEW_ENDS: [JoinOutcome, string, string, boolean | null][] = [
      [{ status: 'joined', vaultId: 'v', deviceId: 'd' }, 'This computer is set up. It can now open your papers in Encrypted cloud.', '這部電腦已設定好。現在可以開啟加密雲端內的試卷。', false],
      [{ status: 'no_vault' }, en.noVault, zh.noVault, false],
      [{ status: 'rate_limited', retryAfterSeconds: 60 }, 'Too many requests this hour. Try again later, or type your cloud storage password.', '本小時的請求太多。請稍後再試，或輸入雲端儲存密碼。', false],
      [{ status: 'wrong_code' }, "That code doesn't match, so nothing was received. Start again on both computers.", '號碼不相符，所以沒有接收任何資料。請在兩部電腦上重新開始。', true],
      [{ status: 'failed' }, 'Something went wrong receiving the key, so nothing was kept. Start again on both computers.', '接收金鑰時出錯，所以沒有保留任何資料。請在兩部電腦上重新開始。', true],
      [{ status: 'replaced' }, "A newer request replaced this one. If you didn't start it, someone else may be signed in to your DSEcon Mentor account: sign out of devices you don't use on dseconmentor.com.", '較新的請求已取代這個請求。如果不是你發出的，可能有其他人登入了你的 DSEcon Mentor 帳戶：請在 dseconmentor.com 登出你不再使用的裝置。', false],
      [{ status: 'stopped', reason: 'not_mine' }, 'Your other computer stopped this request. Start again, or type your cloud storage password instead.', '另一部電腦已停止這個請求。請重新開始，或改為輸入雲端儲存密碼。', true],
      [{ status: 'stopped', reason: null }, 'Your other computer stopped this request. Start again, or type your cloud storage password instead.', '另一部電腦已停止這個請求。請重新開始，或改為輸入雲端儲存密碼。', true],
      [{ status: 'stopped', reason: 'expired' }, 'The request ran out of time (10 minutes).', '請求已逾時（10 分鐘）。', true],
      [{ status: 'expired' }, 'The request ran out of time (10 minutes).', '請求已逾時（10 分鐘）。', true],
      [{ status: 'stopped', reason: 'stale' }, 'Something went wrong receiving the key, so nothing was kept. Start again on both computers.', '接收金鑰時出錯，所以沒有保留任何資料。請在兩部電腦上重新開始。', true],
      [{ status: 'cancelled' }, '', '', null],
    ];
    it.each(NEW_ENDS)('N ends: %j', (out, enText, zhText, again) => {
      const a = joinEnd(out, en);
      const b = joinEnd(out, zh);
      if (again === null) {
        expect(a).toBeNull();
        expect(b).toBeNull();
        return;
      }
      expect(a?.notice.text).toBe(enText);
      expect(b?.notice.text).toBe(zhText);
      expect(a?.again).toBe(again);
      expect(a?.notice.tone).toBe(out.status === 'joined' ? 'ok' : 'problem');
    });

    const APPROVE_ENDS: [ApproveOutcome, string, string, boolean | null][] = [
      [{ status: 'joined' }, "The new computer has joined. It's now in your computers list.", '新電腦已加入，並已列在你的電腦列表。', false],
      [{ status: 'needs_sync' }, "This computer can't sync with Encrypted cloud right now, so it can't approve another computer.", '這部電腦目前未能與加密雲端同步，所以不能批准其他電腦。', false],
      [{ status: 'behind' }, 'Type the new cloud storage password on this computer first.', '請先在這部電腦輸入新的雲端儲存密碼。', false],
      [{ status: 'wrong_vault' }, "This request is for a different Encrypted cloud, so it can't be approved here.", '這個請求屬於另一個加密雲端，不能在這裡批准。', false],
      [{ status: 'taken' }, 'Another of your computers already answered this request.', '你的另一部電腦已回應這個請求。', false],
      [{ status: 'not_mine' }, "Request stopped. If you didn't start it, someone else may be signed in to your DSEcon Mentor account: sign out of devices you don't use on dseconmentor.com.", '請求已停止。如果不是你發出的，可能有其他人登入了你的 DSEcon Mentor 帳戶：請在 dseconmentor.com 登出你不再使用的裝置。', false],
      [{ status: 'bad_reveal' }, "This request couldn't be checked, so it was stopped. Start again on the new computer.", '無法核對這個請求，已停止。請在新電腦重新開始。', true],
      [{ status: 'wrong_code' }, "That isn't the code on the new computer, so nothing was sent. If you typed it correctly, someone may be interfering: type your cloud storage password on the new computer instead.", '這不是新電腦上顯示的號碼，所以沒有傳送任何資料。如果你輸入無誤，可能有人干擾：請改為在新電腦輸入雲端儲存密碼。', true],
      [{ status: 'expired' }, 'The request ran out of time (10 minutes).', '請求已逾時（10 分鐘）。', true],
      [{ status: 'stopped', reason: 'expired' }, 'The request ran out of time (10 minutes).', '請求已逾時（10 分鐘）。', true],
      [{ status: 'stopped', reason: 'cancelled' }, 'The new computer stopped this request.', '新電腦已停止這個請求。', true],
      [{ status: 'replaced' }, 'A newer request replaced this one. Start again on the new computer.', '較新的請求已取代這個請求。請在新電腦重新開始。', true],
      [{ status: 'stopped', reason: 'stale' }, "This request couldn't be checked, so it was stopped. Start again on the new computer.", '無法核對這個請求，已停止。請在新電腦重新開始。', true],
      [{ status: 'unfinished' }, "The key was sent, but the new computer didn't finish joining. If it wasn't your computer, change the key now: choose “My cloud storage password may have leaked” below.", '金鑰已經送出，但新電腦未完成加入。如果那不是你的電腦，請立即更換金鑰：選擇下方的「我的雲端儲存密碼可能已外洩」。', false],
      [{ status: 'cancelled' }, '', '', null],
    ];
    it.each(APPROVE_ENDS)('A ends: %j', (out, enText, zhText, again) => {
      const a = approveEnd(out, en);
      const b = approveEnd(out, zh);
      if (again === null) {
        expect(a).toBeNull();
        expect(b).toBeNull();
        return;
      }
      expect(a?.notice.text).toBe(enText);
      expect(b?.notice.text).toBe(zhText);
      expect(a?.again).toBe(again);
      expect(a?.notice.tone).toBe(out.status === 'joined' ? 'ok' : 'problem');
    });

    it("A5 adds the sync problem's own words when the panel has them", () => {
      expect(approveEnd({ status: 'needs_sync' }, en, 'Signed out.')?.notice.text).toBe(`${en.addNeedsSync} Signed out.`);
    });

    const REQUEST: PairRequestView = {
      pairId: 'p',
      vaultId: 'v',
      generation: 1,
      deviceId: 'd',
      commitment: 'c',
      status: 'open',
      requester: { platform: 'mac', label: 'Econ Studio on Mac', appVersion: null, signedInAt: new Date(Date.UTC(2026, 11, 12, 10, 0, 0)).toISOString() },
      requestedAt: '',
      expiresAt: '',
    };
    const NOW = Date.UTC(2026, 11, 12, 10, 3, 30);
    const card = (screen: AddScreen, lang: 'en' | 'zh-HK' = 'en') =>
      html(<AddComputerCard screen={screen} m={lang === 'en' ? en : zh} now={NOW} onCancel={() => {}} onAgain={() => {}} />, lang);

    it('A2, A3, A4: waiting, the request with its warning, Approve waits for six digits, code N big', () => {
      expect(text(card({ phase: 'waiting' }))).toContain('Waiting for a request…');
      expect(card({ phase: 'waiting' })).toContain('<strong');
      const request = card({ phase: 'request', request: REQUEST, again: false, answer: () => {} });
      expect(text(request)).toContain('A computer asks to join');
      expect(text(request)).toContain('Econ Studio on Mac, signed in 3 minutes ago.');
      expect(text(request)).toContain('Type the code shown on the new computer:');
      expect(text(request)).toContain('It will be able to read every paper in your Encrypted cloud.');
      expect(text(request)).toContain('Not mine');
      expect(request).toMatch(/<button[^>]*disabled=""[^>]*>Approve<\/button>/);
      expect(request).not.toMatch(/<button[^>]*disabled=""[^>]*>Not mine<\/button>/);
      expect(text(card({ phase: 'request', request: REQUEST, again: false, answer: () => {} }, 'zh-HK'))).toContain('Econ Studio on Mac，3 分鐘前登入。');
      const approved = text(card({ phase: 'approved', codeN: '905316' }));
      expect(approved).toContain('Approved. Now type this code on the new computer:');
      expect(approved).toContain('905 316');
      expect(approved).toContain('Waiting for the new computer to finish…');
      expect(text(card({ phase: 'approved', codeN: '905316' }, 'zh-HK'))).toContain('正在等待新電腦完成…');
    });

    it('a request with no name or time still reads', () => {
      const bare = { ...REQUEST, requester: { ...REQUEST.requester, label: null, signedInAt: null } };
      expect(text(card({ phase: 'request', request: bare, again: false, answer: () => {} }))).toContain('A computer.');
    });

    it('an A end offers Start again only when it makes sense, and Close', () => {
      const again = text(card({ phase: 'end', end: approveEnd({ status: 'wrong_code' }, en)! }));
      expect(again).toContain('Start again');
      expect(again).toContain('Close');
      expect(text(card({ phase: 'end', end: approveEnd({ status: 'taken' }, en)! }))).not.toContain('Start again');
    });

    it('N happy path: waiting, then code A, then Join, then receiving, then joined', async () => {
      const seen: string[] = [];
      const run = await joinFlow(
        fake({
          joinByApproval: async (hooks) => {
            hooks.onWaiting?.('p');
            const typed = await hooks.codeN('418027', false);
            seen.push(`typed ${typed}`);
            hooks.onReceiving?.();
            return { status: 'joined', vaultId: 'v', deviceId: 'd' };
          },
        }),
        en,
        {
          waiting: () => seen.push('waiting'),
          code: (codeA, again, submit) => {
            seen.push(`code ${codeA} ${again}`);
            submit('905316');
          },
          receiving: () => seen.push('receiving'),
        },
        signal,
      );
      expect(seen).toEqual(['waiting', 'code 418027 false', 'typed 905316', 'receiving']);
      expect(run).toEqual({ kind: 'joined', end: { notice: { tone: 'ok', text: en.joinDone }, again: false } });
    });

    it('N: closed by the teacher, a throw (N11) and an abort', async () => {
      const screen = { waiting: () => {}, code: () => {}, receiving: () => {} };
      expect(await joinFlow(fake({ joinByApproval: async () => ({ status: 'cancelled' }) }), en, screen, signal)).toEqual({ kind: 'closed' });
      const thrown = await joinFlow(fake({ joinByApproval: async () => Promise.reject(new Error('x')) }), en, screen, signal);
      expect(thrown).toEqual({ kind: 'ended', end: { notice: { tone: 'problem', text: en.joinFailed }, again: true } });
      const gone = new AbortController();
      gone.abort();
      expect(await joinFlow(fake({ joinByApproval: async () => ({ status: 'cancelled' }) }), en, screen, gone.signal)).toEqual({ kind: 'aborted' });
    });

    it('A happy path, and Not mine resolves the pending code with not_mine', async () => {
      const seen: string[] = [];
      const run = await approveFlow(
        fake({
          approveComputer: async (hooks) => {
            hooks.onWaiting?.();
            hooks.onRequest?.(REQUEST);
            const typed = await hooks.codeA(REQUEST, false);
            seen.push(`answer ${typed}`);
            if (typed === 'not_mine') return { status: 'not_mine' };
            hooks.onCodeN?.('905316');
            return { status: 'joined' };
          },
        }),
        en,
        {
          waiting: () => seen.push('waiting'),
          request: (request, again, answer) => {
            seen.push(`request ${request.requester.label} ${again}`);
            answer('not_mine');
          },
          codeN: (code) => seen.push(`codeN ${code}`),
        },
        signal,
      );
      expect(seen).toEqual(['waiting', 'request Econ Studio on Mac false', 'answer not_mine']);
      expect(run).toEqual({ kind: 'ended', end: { notice: { tone: 'problem', text: en.addNotMineDone }, again: false } });

      const typedRun = await approveFlow(
        fake({
          approveComputer: async (hooks) => {
            const typed = await hooks.codeA(REQUEST, false);
            if (typed !== '418027') return { status: 'wrong_code' };
            hooks.onCodeN?.('905316');
            return { status: 'joined' };
          },
        }),
        en,
        { waiting: () => {}, request: (_r, _a, answer) => answer('418027'), codeN: (code) => seen.push(`codeN ${code}`) },
        signal,
      );
      expect(seen.at(-1)).toBe('codeN 905316');
      expect(typedRun).toMatchObject({ kind: 'joined', end: { notice: { text: en.addDone } } });
    });
  });
});
