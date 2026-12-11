import type { PendingCode, RecordsCheck, UnlockAgainOutcome } from '@/encryptedCloud/manage';
import type { CodeUnlockOutcome } from '@/encryptedCloud/setup';
import type { Messages } from '@/i18n/catalogue';
import type { CloudActions, Show } from './cloudActions';
import type { CLOUD_MESSAGES } from './cloud.messages';

/**
 * Encrypted cloud, Phase 5 (k-0858): what each action's outcome means on screen, as plain functions
 * with no React in them, so the words and the decisions are tested without a browser. The cards in
 * `CloudPasswordCards.tsx`, `RecoverySheet.tsx` and `CloudManage.tsx` only hold what is typed and
 * draw what these return.
 */

type M = Messages<typeof CLOUD_MESSAGES>;

/** A line to show: `ok` is a quiet success, `problem` the warning style. */
export interface Notice {
  tone: 'ok' | 'problem';
  text: string;
}

const problem = (text: string): Notice => ({ tone: 'problem', text });
const ok = (text: string): Notice => ({ tone: 'ok', text });

/** Which step of the change-password card goes on: back to the current password, back to the new one, or done. */
export type ChangeResult = { notice: Notice; next: 'current' | 'new' | 'done' };

export async function changePasswordFlow(actions: CloudActions, m: M, input: { current: string; next: string }): Promise<ChangeResult> {
  try {
    const out = await actions.changePassword(input);
    if (out.status === 'changed') return { notice: ok(m.passwordChanged), next: 'done' };
    if (out.status === 'same') return { notice: problem(m.samePassword), next: 'new' };
    if (out.status === 'wrong_current') return { notice: problem(m.wrongCurrent), next: 'current' };
    return { notice: problem(m.notConfirmed), next: 'new' };
  } catch {
    return { notice: problem(m.failed), next: 'new' };
  }
}

/** Forgot (a set-up computer, or right after a backup code): a new password through the website confirmation. */
export async function forgotFlow(actions: CloudActions, m: M, next: string, show: Show, signal: AbortSignal): Promise<Notice | 'aborted'> {
  try {
    const out = await actions.forgotPassword(next, show, signal);
    if (signal.aborted) return 'aborted';
    if (out.status === 'changed') return ok(m.forgotDone);
    if (out.status === 'cancelled') return problem(m.notConfirmed);
    return problem(m.failed);
  } catch {
    return signal.aborted ? 'aborted' : problem(m.failed);
  }
}

export type KeyChangeResult =
  | { kind: 'done'; code: string | null }
  /** `retry`: nothing was sent and the password step is shown again (the new password was the current one). */
  | { kind: 'stopped'; notice: Notice; retry?: boolean }
  | { kind: 'aborted' };

/** The full key change: progress goes to `progress`; the end is `done` (maybe with the new code) or a stop that changed nothing. */
export async function keyChangeFlow(
  actions: CloudActions,
  m: M,
  input: { password: string; withCode: boolean },
  show: Show,
  signal: AbortSignal,
  progress: (done: number, total: number) => void,
): Promise<KeyChangeResult> {
  try {
    const out = await actions.changeKey({ ...input, progress }, show, signal);
    if (signal.aborted) return { kind: 'aborted' };
    if (out.status === 'done') return { kind: 'done', code: out.code };
    if (out.status === 'same') return { kind: 'stopped', notice: problem(m.keyChangeSame), retry: true };
    if (out.status === 'cancelled') return { kind: 'stopped', notice: problem(m.notConfirmed) };
    if (out.status === 'busy') return { kind: 'stopped', notice: problem(m.keyChangeBusy) };
    return { kind: 'stopped', notice: problem(m.keyChangeUnreadable) };
  } catch {
    return signal.aborted ? { kind: 'aborted' } : { kind: 'stopped', notice: problem(m.failed) };
  }
}

/** A wrong or refused try: `code` says the words are about the backup code, not the password. */
export function triedText(
  m: M,
  out: { status: 'wrong'; triesLeft: { hour: number } | null } | { status: 'rate_limited' } | { status: 'locked' },
  code: boolean,
): string {
  if (out.status === 'rate_limited') return m.rateLimited;
  if (out.status === 'locked') return m.locked;
  if (code) return out.triesLeft?.hour ? m.codeWrong(out.triesLeft.hour) : m.codeWrongNoCount;
  return out.triesLeft?.hour ? m.wrong(out.triesLeft.hour) : m.wrongNoCount;
}

export type AgainResult = { kind: 'unlocked' } | { kind: 'removed' } | { kind: 'problem'; notice: Notice };

/** Sync stopped because another computer changed the key: the new password, or the backup code. */
export async function unlockAgainFlow(actions: CloudActions, m: M, input: { password: string } | { code: string }): Promise<AgainResult> {
  const code = 'code' in input;
  let out: UnlockAgainOutcome;
  try {
    out = await actions.unlockAgain(input);
  } catch {
    return { kind: 'problem', notice: problem(m.failed) };
  }
  if (out.status === 'unlocked') return { kind: 'unlocked' };
  if (out.status === 'removed') return { kind: 'removed' };
  if (out.status === 'mistyped') return { kind: 'problem', notice: problem(m.codeMistyped) };
  return { kind: 'problem', notice: problem(triedText(m, out, code)) };
}

export type CodeJoinResult = { kind: 'unlocked' } | { kind: 'noVault' } | { kind: 'problem'; notice: Notice };

/** A new computer joining with the backup code; `unlocked` leads to a new password. */
export async function codeJoinFlow(actions: CloudActions, m: M, code: string): Promise<CodeJoinResult> {
  let out: CodeUnlockOutcome;
  try {
    out = await actions.unlockByCode(code);
  } catch {
    return { kind: 'problem', notice: problem(m.failed) };
  }
  if (out.status === 'unlocked') return { kind: 'unlocked' };
  if (out.status === 'no_vault') return { kind: 'noVault' };
  if (out.status === 'mistyped') return { kind: 'problem', notice: problem(m.codeMistyped) };
  if (out.status === 'no_code') return { kind: 'problem', notice: problem(m.noCode) };
  return { kind: 'problem', notice: problem(triedText(m, out, true)) };
}

/** Start over: `deleted`, `cancelled` (not confirmed on the website), or a failure. */
export async function startOverFlow(
  actions: CloudActions,
  m: M,
  withProof: boolean,
  show: Show,
  signal: AbortSignal,
): Promise<Notice | 'aborted'> {
  try {
    const out = await actions.startOver(withProof, show, signal);
    if (signal.aborted) return 'aborted';
    return out === 'deleted' ? ok(m.startOverDone) : problem(m.notConfirmed);
  } catch {
    return signal.aborted ? 'aborted' : problem(m.failed);
  }
}

export type RememberResult = { kind: 'ok'; notice: Notice } | { kind: 'wrong'; notice: Notice } | { kind: 'gone' };

/** The 30-day check, on this computer: nothing is sent. `no_record` hides the card. */
export async function rememberFlow(actions: CloudActions, m: M, password: string): Promise<RememberResult> {
  try {
    const out = await actions.checkRemember(password);
    if (out === 'ok') return { kind: 'ok', notice: ok(m.rememberOk) };
    if (out === 'wrong') return { kind: 'wrong', notice: problem(m.rememberWrong) };
    return { kind: 'gone' };
  } catch {
    return { kind: 'wrong', notice: problem(m.failed) };
  }
}

/** The warnings a records check asks for (esv1 § 8.2), each with the button that answers it. */
export function recordsWarnings(check: RecordsCheck, m: M): { id: 'password' | 'code'; text: string }[] {
  return [
    ...(check.password ? [] : [{ id: 'password' as const, text: m.recordsPassword }]),
    ...(check.code ? [] : [{ id: 'code' as const, text: m.recordsCode }]),
  ];
}

/** The type-back: `save` says `saved` or `mismatch`; a mismatch names the two groups to look at (1-based). */
export type TypeBackResult = { kind: 'saved' } | { kind: 'mismatch'; notice: Notice } | { kind: 'failed'; notice: Notice };

export async function typeBackFlow(pending: PendingCode, m: M, typed: [string, string], saves: boolean): Promise<TypeBackResult> {
  try {
    const out = await pending.save(typed);
    if (out === 'mismatch') return { kind: 'mismatch', notice: problem(m.sheetMismatch(pending.askGroups[0] + 1, pending.askGroups[1] + 1)) };
    return { kind: 'saved' };
  } catch {
    return { kind: 'failed', notice: problem(saves ? m.backupFailed : m.failed) };
  }
}

const normGroup = (s: string) => s.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');

function randomGroups(): [number, number] {
  const r = new Uint8Array(2);
  crypto.getRandomValues(r);
  const a = r[0] % 7;
  const b = (a + 1 + (r[1] % 6)) % 7;
  return a < b ? [a, b] : [b, a];
}

/**
 * A code Mentor already holds (the key change made it): the same type-back as a new code, but only
 * a check, nothing to save. Groups compare as `manage.ts` `sameGroup` does (case, spaces, dashes
 * ignored; O/I/L read as 0/1/1), which this file can't import (the release-build rule).
 */
export function checkOnly(code: string, pick: () => [number, number] = randomGroups): PendingCode {
  const groups = code.split('-');
  const askGroups = pick();
  return {
    code,
    askGroups,
    async save(typed) {
      return normGroup(typed[0]) === normGroup(groups[askGroups[0]] ?? '') && normGroup(typed[1]) === normGroup(groups[askGroups[1]] ?? '') ? 'saved' : 'mismatch';
    },
  };
}

export type ResealResult = { kind: 'done'; notice: Notice } | { kind: 'problem'; notice: Notice } | { kind: 'aborted' };

/** Mentor lost the key that seals its records (Mentor docs/VAULT.md § 13): this computer gives them back. */
export async function resealFlow(actions: CloudActions, m: M, password: string, show: Show, signal: AbortSignal): Promise<ResealResult> {
  try {
    const out = await actions.reseal(password, show, signal);
    if (signal.aborted) return { kind: 'aborted' };
    if (out.status === 'done') return { kind: 'done', notice: ok(out.hadCode ? m.resealDone : m.resealDoneNoCode) };
    if (out.status === 'not_needed') return { kind: 'done', notice: ok(m.resealNotNeeded) };
    if (out.status === 'no_record') return { kind: 'problem', notice: problem(m.resealNoRecord) };
    if (out.status === 'cancelled') return { kind: 'problem', notice: problem(m.notConfirmed) };
    return { kind: 'problem', notice: problem(triedText(m, out, false)) };
  } catch {
    return signal.aborted ? { kind: 'aborted' } : { kind: 'problem', notice: problem(m.failed) };
  }
}
