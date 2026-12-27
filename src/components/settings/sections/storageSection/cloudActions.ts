import type { ConfirmStart } from '@/encryptedCloud/api';
import type { SignInOutcome, VaultCheck } from '@/encryptedCloud/controller';
import type { ApproveHooks, ApproveOutcome, JoinHooks, JoinOutcome } from '@/encryptedCloud/pairing';
import type { CloudOverview, PasswordOutcome, PendingCode, RecordsCheck, ResealOutcome, UnlockAgainOutcome } from '@/encryptedCloud/manage';
import type { CreateOutcome, CodeUnlockOutcome, UnlockOutcome } from '@/encryptedCloud/setup';
import type { RekeyOutcome, RepublishOutcome } from '@/encryptedCloud/source';
import type { Meter } from '@/encryptedCloud/strength';

/**
 * What Settings → Storage → Encrypted cloud may ask of the cloud code (k-0857, k-0858). Types only:
 * the live wiring is `LIVE_CLOUD_ACTIONS` in `StorageChoices.tsx`, the only place that loads the
 * controller, so a release build (which stubs that file) carries none of it. Everything here is
 * `import type` for that reason (`src/encryptedCloud/flag.test.ts`).
 */

export type CreateResult = CreateOutcome | { status: 'denied' | 'expired' | 'cancelled' };

/** Shows the website confirmation's code and page (the same inline step as setup). */
export type Show = (start: ConfirmStart) => void;

export interface CloudActions {
  signIn(show: (code: string, url: string) => void, signal: AbortSignal): Promise<SignInOutcome>;
  check(): Promise<VaultCheck>;
  /** `making`: the website allowed it, the key is being made. */
  create(password: string, show: Show, making: () => void, signal: AbortSignal): Promise<CreateResult>;
  unlock(password: string): Promise<UnlockOutcome>;
  turnOff(): Promise<void>;
  syncNow(): void;
  open(url: string): Promise<void>;
  meter(): Promise<Meter>;
  suggest(): Promise<string>;

  // Phase 5 (k-0858)
  overview(): Promise<CloudOverview>;
  changePassword(input: { current: string; next: string }): Promise<PasswordOutcome>;
  forgotPassword(next: string, show: Show, signal: AbortSignal): Promise<PasswordOutcome>;
  makeBackupCode(): Promise<PendingCode>;
  removeComputer(deviceId: string): Promise<void>;
  changeKey(
    input: { password: string; withCode: boolean; progress?: (done: number, total: number) => void },
    show: Show,
    signal: AbortSignal,
  ): Promise<RekeyOutcome>;
  unlockAgain(input: { password: string } | { code: string }): Promise<UnlockAgainOutcome>;
  unlockByCode(code: string): Promise<CodeUnlockOutcome>;
  startOver(withProof: boolean, show: Show, signal: AbortSignal): Promise<'deleted' | 'cancelled'>;
  checkRecords(): Promise<RecordsCheck>;
  rememberDue(): Promise<boolean>;
  checkRemember(password: string): Promise<'ok' | 'wrong' | 'no_record'>;
  skipRemember(forever: boolean): Promise<void>;
  /** Mentor lost VAULT_SEAL_KEY (Mentor docs/VAULT.md § 13): give it back the records, after a website confirmation. */
  reseal(password: string, show: Show, signal: AbortSignal): Promise<ResealOutcome>;

  /** Mentor's list went back to an earlier one (esv1 § 8.7): make one new list from this computer's papers and Mentor's. */
  republish(show: Show, signal: AbortSignal): Promise<RepublishOutcome>;

  // k-0864: adding a computer by approval (esv1 § 11.4). The hooks are what the screens show; the promises they return end when the teacher presses Join / Approve.
  /** The new computer: no password. `joined` has turned sync on. */
  joinByApproval(hooks: Omit<JoinHooks, 'deviceName'>, signal: AbortSignal): Promise<JoinOutcome>;
  /** A set-up computer answering the account's open request. */
  approveComputer(hooks: ApproveHooks, signal: AbortSignal): Promise<ApproveOutcome>;
}
