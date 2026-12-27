import type { PairRequestView } from '@/encryptedCloud/api';
import type { ApproveHooks, ApproveOutcome, JoinOutcome } from '@/encryptedCloud/pairing';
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
    if (out.status === 'unknown') return { notice: problem(m.passwordUnknown), next: 'current' };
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
    if (out.status === 'unknown') return problem(m.passwordUnknown);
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
    if (out.status === 'unknown') return { kind: 'stopped', notice: problem(m.keyChangeUnknown) };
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
    if (out === 'unknown') return { kind: 'failed', notice: problem(m.backupUnknown) };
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

/** Mentor's list went back (esv1 § 8.7): `ok` when sync can go on, else why nothing changed. */
export async function republishFlow(actions: CloudActions, m: M, show: Show, signal: AbortSignal): Promise<Notice | 'aborted'> {
  try {
    const out = await actions.republish(show, signal);
    if (signal.aborted) return 'aborted';
    if (out.status === 'done') return ok(m.republishDone);
    if (out.status === 'not_needed') return ok(m.republishNotNeeded);
    return problem(out.status === 'busy' ? m.republishBusy : m.notConfirmed);
  } catch {
    return signal.aborted ? 'aborted' : problem(m.republishFailed);
  }
}

// ── Adding a computer by approval (k-0864, DESIGN § 6) ────────────────────────────────────

/** What a teacher typed into a code field: digits only (full-width ones turned ordinary), spaces ignored, at most six. */
export function typedPairCode(raw: string): string {
  let out = '';
  for (const ch of raw.normalize('NFKC')) if (ch >= '0' && ch <= '9') out += ch;
  return out.slice(0, 6);
}

/** A six-digit code as shown: `418 027`. */
export const shownPairCode = (code: string): string => (code.length === 6 ? `${code.slice(0, 3)} ${code.slice(3)}` : code);

/** How a pairing ended on screen: `again` says a Start again button makes sense. `null`: the teacher closed it. */
export type PairEnd = { notice: Notice; again: boolean };

/** N (the new computer): what each end says. `joined` is N5 (ok), shown once on the cloud view. */
export function joinEnd(out: JoinOutcome, m: M): PairEnd | null {
  switch (out.status) {
    case 'cancelled':
      return null;
    case 'joined':
      return { notice: ok(m.joinDone), again: false };
    case 'no_vault':
      return { notice: problem(m.noVault), again: false };
    case 'rate_limited':
      return { notice: problem(m.joinRateLimited), again: false };
    case 'wrong_code':
      return { notice: problem(m.joinWrongCode), again: true };
    case 'failed':
      return { notice: problem(m.joinFailed), again: true };
    case 'replaced':
      return { notice: problem(m.joinReplaced), again: false };
    case 'expired':
      return { notice: problem(m.pairExpired), again: true };
    case 'stopped':
      if (out.reason === 'stale') return { notice: problem(m.joinFailed), again: true };
      return out.reason === 'expired' ? { notice: problem(m.pairExpired), again: true } : { notice: problem(m.joinStopped), again: true };
  }
}

/** A (the computer that approves). `syncProblem` is the sync status's own words, added to A5 when the panel has them. */
export function approveEnd(out: ApproveOutcome, m: M, syncProblem?: string | null): PairEnd | null {
  switch (out.status) {
    case 'cancelled':
      return null;
    case 'joined':
      return { notice: ok(m.addDone), again: false };
    case 'needs_sync':
      return { notice: problem(syncProblem ? `${m.addNeedsSync} ${syncProblem}` : m.addNeedsSync), again: false };
    case 'behind':
      return { notice: problem(m.addBehind), again: false };
    case 'wrong_vault':
      return { notice: problem(m.addWrongVault), again: false };
    case 'taken':
      return { notice: problem(m.addTaken), again: false };
    case 'not_mine':
      return { notice: problem(m.addNotMineDone), again: false };
    case 'bad_reveal':
      return { notice: problem(m.addBadReveal), again: true };
    case 'wrong_code':
      return { notice: problem(m.addWrongCode), again: true };
    case 'expired':
      return { notice: problem(m.pairExpired), again: true };
    case 'replaced':
      return { notice: problem(m.addReplaced), again: true };
    case 'unfinished':
      return { notice: problem(m.addUnfinished), again: false };
    case 'stopped':
      if (out.reason === 'stale') return { notice: problem(m.addBadReveal), again: true };
      return out.reason === 'expired' ? { notice: problem(m.pairExpired), again: true } : { notice: problem(m.addStopped), again: true };
  }
}

/** What the new computer's screen draws while the pairing runs; `submit` is what Join does with the typed digits. */
export interface JoinScreen {
  waiting(): void;
  code(codeA: string, again: boolean, submit: (typed: string) => void): void;
  receiving(): void;
}

export type JoinRun = { kind: 'joined'; end: PairEnd } | { kind: 'ended'; end: PairEnd } | { kind: 'closed' } | { kind: 'aborted' };

/** The whole new-computer pairing: the hooks draw `screen`, the end is what to show. A throw is N11. */
export async function joinFlow(actions: CloudActions, m: M, screen: JoinScreen, signal: AbortSignal): Promise<JoinRun> {
  try {
    const out = await actions.joinByApproval(
      {
        onWaiting: () => screen.waiting(),
        codeN: (codeA, again) => new Promise<string>((resolve) => screen.code(codeA, again, resolve)),
        onReceiving: () => screen.receiving(),
      },
      signal,
    );
    if (signal.aborted) return { kind: 'aborted' };
    const end = joinEnd(out, m);
    if (!end) return { kind: 'closed' };
    return { kind: out.status === 'joined' ? 'joined' : 'ended', end };
  } catch {
    return signal.aborted ? { kind: 'aborted' } : { kind: 'ended', end: { notice: problem(m.joinFailed), again: true } };
  }
}

/** What the approving computer's card draws while the pairing runs; `answer` takes the typed digits or `'not_mine'`. */
export interface ApproveScreen {
  waiting(): void;
  request(request: PairRequestView, again: boolean, answer: (typed: string | 'not_mine') => void): void;
  codeN(codeN: string): void;
}

export type ApproveRun = { kind: 'joined'; end: PairEnd } | { kind: 'ended'; end: PairEnd } | { kind: 'closed' } | { kind: 'aborted' };

export async function approveFlow(actions: CloudActions, m: M, screen: ApproveScreen, signal: AbortSignal, syncProblem?: string | null): Promise<ApproveRun> {
  const hooks: ApproveHooks = {
    onWaiting: () => screen.waiting(),
    codeA: (request, again) => new Promise<string | 'not_mine'>((resolve) => screen.request(request, again, resolve)),
    onCodeN: (codeN) => screen.codeN(codeN),
  };
  try {
    const out = await actions.approveComputer(hooks, signal);
    if (signal.aborted) return { kind: 'aborted' };
    const end = approveEnd(out, m, syncProblem);
    if (!end) return { kind: 'closed' };
    return { kind: out.status === 'joined' ? 'joined' : 'ended', end };
  } catch {
    return signal.aborted ? { kind: 'aborted' } : { kind: 'ended', end: { notice: problem(m.failed), again: true } };
  }
}

/** After sign-in: a vault exists → N1 (how this computer gets the key); none → choose a password; else the check failed (`null`). */
export function stepAfterCheck(found: string): 'joinChoice' | 'choose' | null {
  if (found === 'exists') return 'joinChoice';
  if (found === 'none') return 'choose';
  return null;
}
