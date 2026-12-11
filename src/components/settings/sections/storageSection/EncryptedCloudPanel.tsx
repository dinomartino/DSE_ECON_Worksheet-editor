'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui';
import type { ConfirmStart } from '@/encryptedCloud/api';
import type { CloudView } from '@/encryptedCloud/cloudView';
import type { SignInOutcome, VaultCheck } from '@/encryptedCloud/controller';
import type { CreateOutcome, UnlockOutcome } from '@/encryptedCloud/setup';
import type { Meter, MeterWarning, Rating } from '@/encryptedCloud/strength';
import { resolveMessages, type Messages } from '@/i18n/catalogue';
import { useMessages, useUiLanguage } from '@/i18n/language';
import { SYNC_MESSAGES } from '@/sync/messages';
import { reasonText } from '@/sync/syncNotices';
import type { SyncView } from '@/sync/syncView';
import { CLOUD_MESSAGES } from './cloud.messages';

/**
 * Settings → Storage → Encrypted cloud (k-0857, develop builds only; PLAN § 4 "Setting up" and
 * "Adding a computer"). Off: explain → sign in with DSEcon Mentor (vault scope) → the account has a
 * vault? type its Cloud storage password : choose one (meter, passphrase, tick) → confirm on the
 * website → done. On: the status line, Sync now, Sign in again when the sign-in ended, Turn off.
 * Every step is inline (a second dialog would stack on Settings). The backup code, computers list
 * and password changes are Phase 5.
 */

type M = Messages<typeof CLOUD_MESSAGES>;

export type CreateResult = CreateOutcome | { status: 'denied' | 'expired' | 'cancelled' };

export interface CloudActions {
  signIn(show: (code: string, url: string) => void, signal: AbortSignal): Promise<SignInOutcome>;
  check(): Promise<VaultCheck>;
  /** `making`: the website allowed it, the key is being made. */
  create(password: string, show: (start: ConfirmStart) => void, making: () => void, signal: AbortSignal): Promise<CreateResult>;
  unlock(password: string): Promise<UnlockOutcome>;
  turnOff(): Promise<void>;
  syncNow(): void;
  open(url: string): Promise<void>;
  meter(): Promise<Meter>;
  suggest(): Promise<string>;
}

export type CloudStep =
  | { kind: 'explain' }
  | { kind: 'signIn'; code: string | null; url: string | null }
  | { kind: 'checking' }
  | { kind: 'choose' }
  | { kind: 'confirm'; code: string | null; url: string | null }
  | { kind: 'making' }
  | { kind: 'unlock' }
  | { kind: 'unlocking' };

const INPUT =
  'h-9 w-full min-w-0 rounded-lg border border-line bg-surface px-2.5 text-[13px] text-ink outline-none transition-colors duration-150 ease-out-soft placeholder:text-ink-subtle focus:border-accent focus:ring-2 focus:ring-accent/25';
const CARD = 'space-y-3 rounded-xl border border-line bg-surface-sunken px-3 py-3';
const LINE = 'text-[12px] leading-snug text-ink-muted';

const WARNING_KEY: Record<MeterWarning, keyof M> = {
  straightRow: 'warnStraightRow',
  keyPattern: 'warnKeyPattern',
  simpleRepeat: 'warnSimpleRepeat',
  extendedRepeat: 'warnExtendedRepeat',
  sequences: 'warnSequences',
  recentYears: 'warnRecentYears',
  dates: 'warnDates',
  topTen: 'warnCommon',
  topHundred: 'warnCommon',
  common: 'warnCommon',
  similarToCommon: 'warnSimilarToCommon',
  wordByItself: 'warnWordByItself',
  namesByThemselves: 'warnNames',
  commonNames: 'warnNames',
  userInputs: 'warnUserInputs',
  other: 'warnOther',
};

const codePoints = (text: string) => [...text.normalize('NFC')].length;

function Problem({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="rounded-lg bg-warn-soft/70 px-2.5 py-2 text-[12px] leading-snug text-warn-ink">
      {children}
    </p>
  );
}

function PasswordField({
  label,
  value,
  onChange,
  autoComplete,
  shown,
  onToggle,
  m,
  describedBy,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange(value: string): void;
  autoComplete: 'new-password' | 'current-password';
  shown: boolean;
  onToggle?: () => void;
  m: M;
  describedBy?: string;
  autoFocus?: boolean;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-[12px] font-medium text-ink">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type={shown ? 'text' : 'password'}
          value={value}
          autoComplete={autoComplete}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          autoFocus={autoFocus}
          aria-describedby={describedBy}
          onChange={(event) => onChange(event.target.value)}
          className={`${INPUT} max-w-[360px] font-mono`}
        />
        {onToggle && (
          <Button size="sm" variant="subtle" onClick={onToggle} aria-pressed={shown}>
            {shown ? m.hide : m.show}
          </Button>
        )}
      </div>
    </div>
  );
}

const LEVEL_TONE = ['bg-danger', 'bg-warn', 'bg-accent', 'bg-ok'] as const;

export function StrengthMeter({ rating, m }: { rating: Rating | null; m: M }) {
  const level = rating?.level ?? 0;
  const empty = rating === null;
  const names = [m.level0, m.level1, m.level2, m.level3];
  const guesses = [m.guess0, m.guess1, m.guess2, m.guess3];
  return (
    <div className="space-y-1" aria-live="polite">
      <div className="flex max-w-[360px] items-center gap-1" aria-hidden>
        {[0, 1, 2, 3].map((step) => (
          <span key={step} className={`h-1.5 flex-1 rounded-full ${!empty && step <= level ? LEVEL_TONE[level] : 'bg-line'}`} />
        ))}
      </div>
      {!empty && (
        <p className="text-[12px] leading-snug text-ink">
          <span className="font-medium">{m.meterLine(names[level])}</span>
          <span className="text-ink-muted"> · {guesses[level]}</span>
        </p>
      )}
      {rating?.warning && level < 3 && <p className={LINE}>{m[WARNING_KEY[rating.warning]] as string}</p>}
    </div>
  );
}

function ChoosePassword({ actions, m, onDone, onBack }: { actions: CloudActions; m: M; onDone(password: string): void; onBack(): void }) {
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [shown, setShown] = useState(false);
  const [ticked, setTicked] = useState(false);
  const [meter, setMeter] = useState<Meter | null>(null);
  const [suggested, setSuggested] = useState(false);
  const lineId = useId();
  useEffect(() => {
    let live = true;
    actions.meter().then((loaded) => live && setMeter(loaded), () => undefined);
    return () => {
      live = false;
    };
  }, [actions]);
  const rating = meter && first ? meter.rate(first) : null;
  const matches = first === second;
  const ok = rating?.ok === true && matches && ticked;
  const suggest = async () => {
    const phrase = await actions.suggest().catch(() => null);
    if (!phrase) return;
    setFirst(phrase);
    setSecond(phrase);
    setShown(true);
    setSuggested(true);
  };
  return (
    <div className={CARD}>
      <h3 className="text-[13px] font-semibold text-ink">{m.chooseTitle}</h3>
      <p className={LINE}>{m.chooseBody}</p>
      <PasswordField
        label={m.passwordLabel}
        value={first}
        onChange={(value) => {
          setFirst(value);
          setSuggested(false);
        }}
        autoComplete="new-password"
        shown={shown}
        onToggle={() => setShown((s) => !s)}
        m={m}
        describedBy={lineId}
        autoFocus
      />
      <p id={lineId} className={LINE}>
        {m.passwordNotMentor}
      </p>
      <StrengthMeter rating={rating} m={m} />
      {first && codePoints(first) < 15 && <p className={LINE}>{m.tooShort(codePoints(first))}</p>}
      {rating && rating.longEnough && rating.level < 3 && <p className={LINE}>{m.notStrong}</p>}
      {rating?.fullWidth && <p className={LINE}>{m.fullWidth}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => void suggest()}>
          {m.suggest}
        </Button>
        {suggested && <span className="text-[11px] text-ink-muted">{m.suggestNote}</span>}
      </div>
      <PasswordField label={m.passwordAgain} value={second} onChange={setSecond} autoComplete="new-password" shown={shown} m={m} />
      {second && !matches && <p className={LINE}>{m.noMatch}</p>}
      <label className="flex min-h-[44px] cursor-pointer items-start gap-2 text-[12px] leading-snug text-ink sm:min-h-0">
        <input type="checkbox" checked={ticked} onChange={(event) => setTicked(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-accent" />
        <span>{m.tick}</span>
      </label>
      <p className={LINE}>{m.neverAsk}</p>
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <Button variant="primary" disabled={!ok} onClick={() => onDone(first)}>
          {m.continue}
        </Button>
        <Button variant="subtle" onClick={onBack}>
          {m.cancel}
        </Button>
      </div>
    </div>
  );
}

function Unlock({
  m,
  busy,
  problem,
  onUnlock,
  onBack,
}: {
  m: M;
  busy: boolean;
  problem: string | null;
  onUnlock(password: string): void;
  onBack(): void;
}) {
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const lineId = useId();
  return (
    <form
      className={CARD}
      onSubmit={(event) => {
        event.preventDefault();
        if (password && !busy) onUnlock(password);
      }}
    >
      <h3 className="text-[13px] font-semibold text-ink">{m.unlockTitle}</h3>
      <p className={LINE}>{m.unlockBody}</p>
      <PasswordField
        label={m.passwordLabel}
        value={password}
        onChange={setPassword}
        autoComplete="current-password"
        shown={shown}
        onToggle={() => setShown((s) => !s)}
        m={m}
        describedBy={lineId}
        autoFocus
      />
      <p id={lineId} className={LINE}>
        {m.passwordNotMentor}
      </p>
      {problem && <Problem>{problem}</Problem>}
      {problem && <p className={LINE}>{m.forgotHint}</p>}
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <Button type="submit" variant="primary" disabled={!password || busy}>
          {busy ? m.unlocking : m.continue}
        </Button>
        <Button variant="subtle" disabled={busy} onClick={onBack}>
          {m.cancel}
        </Button>
      </div>
    </form>
  );
}

function CodeCard({ title, body, code, url, m, onOpen, onCancel }: {
  title: string;
  body: string;
  code: string | null;
  url: string | null;
  m: M;
  onOpen(url: string): void;
  onCancel(): void;
}) {
  return (
    <div className={CARD}>
      <h3 className="text-[13px] font-semibold text-ink">{title}</h3>
      <p className={LINE}>{body}</p>
      {code && (
        <p className="font-mono text-[20px] font-semibold tracking-[0.18em] text-ink" aria-label={code.split('').join(' ')}>
          {code}
        </p>
      )}
      <p role="status" className="text-[12px] text-ink-muted">
        {m.signInWaiting}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {url && (
          <Button size="sm" onClick={() => onOpen(url)}>
            {m.signInOpen}
          </Button>
        )}
        <Button size="sm" variant="subtle" onClick={onCancel}>
          {m.cancel}
        </Button>
      </div>
    </div>
  );
}

function CloudStatus({ view, cloud, m, onSyncNow }: { view: SyncView; cloud: CloudView; m: M; onSyncNow(): void }) {
  const lang = useUiLanguage();
  const { status } = view;
  let tone = 'bg-line-strong';
  let text = m.statusStarting;
  let reason: string | undefined;
  if (status.state === 'running') {
    tone = 'bg-accent';
    text = m.statusSyncing;
  } else if (status.state === 'unavailable') {
    tone = 'bg-danger';
    text = m.statusPaused;
    reason = reasonText(resolveMessages(SYNC_MESSAGES, lang), status.reason);
  } else if (status.state === 'idle' && status.lastSyncedAt) {
    tone = 'bg-ok';
    text = m.statusUpToDate(Math.max(1, cloud.computers ?? 1));
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div role="status" className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-[13px] text-ink">
          <span aria-hidden className={`size-2 shrink-0 rounded-full ${tone}`} />
          {text}
        </span>
        {reason && <span className="mt-0.5 block pl-4 text-[11px] text-ink-muted">{reason}</span>}
        {cloud.papers !== null && status.state !== 'unavailable' && (
          <span className="mt-0.5 block pl-4 text-[11px] text-ink-muted">{m.papersInCloud(cloud.papers)}</span>
        )}
      </div>
      <Button size="sm" disabled={status.state === 'running' || status.state === 'stopped'} onClick={onSyncNow}>
        {m.syncNow}
      </Button>
    </div>
  );
}

export function EncryptedCloudPanel({
  view,
  cloud,
  actions,
  attention,
  initialStep = { kind: 'explain' },
  initialProblem = null,
  onLeave,
}: {
  view: SyncView;
  cloud: CloudView;
  actions: CloudActions;
  /** Needs attention, drawn by the Storage tab (shared with the folder). */
  attention?: React.ReactNode;
  initialStep?: CloudStep;
  initialProblem?: string | null;
  /** Cancel on the first step: back to the choices. */
  onLeave(): void;
}) {
  const m = useMessages(CLOUD_MESSAGES);
  const [step, setStep] = useState<CloudStep>(initialStep);
  const [problem, setProblem] = useState<string | null>(initialProblem);
  const [confirmOff, setConfirmOff] = useState(false);
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const fresh = () => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    return controller.signal;
  };

  const afterSignIn = async () => {
    setStep({ kind: 'checking' });
    const found = await actions.check().catch(() => 'failed' as const);
    if (found === 'exists') return setStep({ kind: 'unlock' });
    if (found === 'none') return setStep({ kind: 'choose' });
    setProblem(found === 'off' ? m.checkOff : m.signInFailed);
    setStep({ kind: 'explain' });
  };

  const signIn = async () => {
    setProblem(null);
    const signal = fresh();
    setStep({ kind: 'signIn', code: null, url: null });
    const out = await actions.signIn((code, url) => setStep({ kind: 'signIn', code, url }), signal);
    if (signal.aborted || out === 'cancelled') return;
    if (out === 'ok') return afterSignIn();
    setProblem({ denied: m.signInDenied, expired: m.signInExpired, keychain: m.signInKeychain, failed: m.signInFailed }[out]);
    setStep({ kind: 'explain' });
  };

  const create = async (password: string) => {
    setProblem(null);
    const signal = fresh();
    setStep({ kind: 'confirm', code: null, url: null });
    try {
      const out = await actions.create(
        password,
        (start) => {
          setStep({ kind: 'confirm', code: start.code, url: start.url });
          void actions.open(start.url).catch(() => undefined);
        },
        () => !signal.aborted && setStep({ kind: 'making' }),
        signal,
      );
      if (signal.aborted || out.status === 'cancelled') return;
      if (out.status === 'created') return;
      if (out.status === 'exists') {
        setProblem(m.exists);
        return setStep({ kind: 'unlock' });
      }
      setProblem(out.status === 'denied' ? m.confirmDenied : m.confirmExpired);
      setStep({ kind: 'choose' });
    } catch {
      if (signal.aborted) return;
      setProblem(m.failed);
      setStep({ kind: 'choose' });
    }
  };

  const unlock = async (password: string) => {
    setProblem(null);
    setStep({ kind: 'unlocking' });
    try {
      const out = await actions.unlock(password);
      if (out.status === 'unlocked') return;
      if (out.status === 'wrong') setProblem(out.triesLeft ? m.wrong(out.triesLeft.hour) : m.wrongNoCount);
      else if (out.status === 'rate_limited') setProblem(m.rateLimited);
      else if (out.status === 'locked') setProblem(m.locked);
      else {
        setProblem(m.noVault);
        return setStep({ kind: 'choose' });
      }
    } catch {
      setProblem(m.failed);
    }
    setStep({ kind: 'unlock' });
  };

  const cancel = () => {
    abort.current?.abort();
    setProblem(null);
    setStep({ kind: 'explain' });
  };

  if (cloud.on) {
    const signedOut = view.status.state === 'unavailable' && view.status.reason === 'signed_out';
    return (
      <div className="space-y-4">
        <CloudStatus view={view} cloud={cloud} m={m} onSyncNow={actions.syncNow} />
        {signedOut && (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="primary" disabled={step.kind === 'signIn'} onClick={() => void signInAgain()}>
              {m.signInAgain}
            </Button>
          </div>
        )}
        {step.kind === 'signIn' && (
          <CodeCard title={m.signInTitle} body={m.signInBody} code={step.code} url={step.url} m={m} onOpen={(u) => void actions.open(u)} onCancel={cancel} />
        )}
        {problem && <Problem>{problem}</Problem>}
        {attention}
        <div className="border-t border-line pt-3">
          {!confirmOff ? (
            <Button variant="danger" size="sm" className="-ml-2" onClick={() => setConfirmOff(true)}>
              {m.turnOff}
            </Button>
          ) : (
            <div className="space-y-2 rounded-xl border border-line bg-surface-sunken px-3 py-3">
              <h3 className="text-[13px] font-semibold text-ink">{m.turnOffTitle}</h3>
              <p className={LINE}>{m.turnOffBody}</p>
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <Button
                  variant="dangerTinted"
                  disabled={busy}
                  onClick={() => {
                    setBusy(true);
                    actions
                      .turnOff()
                      .then(() => setConfirmOff(false), () => setProblem(m.turnOffFailed))
                      .finally(() => setBusy(false));
                  }}
                >
                  {m.turnOffConfirm}
                </Button>
                <Button variant="subtle" disabled={busy} onClick={() => setConfirmOff(false)}>
                  {m.cancel}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  async function signInAgain() {
    setProblem(null);
    const signal = fresh();
    setStep({ kind: 'signIn', code: null, url: null });
    const out = await actions.signIn((code, url) => setStep({ kind: 'signIn', code, url }), signal);
    if (signal.aborted) return;
    setStep({ kind: 'explain' });
    if (out === 'ok') return actions.syncNow();
    if (out !== 'cancelled') setProblem({ denied: m.signInDenied, expired: m.signInExpired, keychain: m.signInKeychain, failed: m.signInFailed }[out]);
  }

  switch (step.kind) {
    case 'explain':
      return (
        <div className={CARD}>
          <h3 className="text-[13px] font-semibold text-ink">{m.explainTitle}</h3>
          <ul className="list-disc space-y-1 pl-4 text-[12px] leading-snug text-ink-muted marker:text-ink-subtle">
            <li className="text-ink">{m.explainWhat}</li>
            <li>{m.explainCant}</li>
            <li>{m.explainAi}</li>
            <li>{m.explainSchool}</li>
          </ul>
          {problem && <Problem>{problem}</Problem>}
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <Button variant="primary" onClick={() => void signIn()}>
              {m.explainContinue}
            </Button>
            <Button variant="subtle" onClick={onLeave}>
              {m.cancel}
            </Button>
          </div>
        </div>
      );
    case 'signIn':
      return <CodeCard title={m.signInTitle} body={m.signInBody} code={step.code} url={step.url} m={m} onOpen={(u) => void actions.open(u)} onCancel={cancel} />;
    case 'checking':
    case 'making':
      return (
        <div className={CARD}>
          <p role="status" className="text-[13px] text-ink">
            {step.kind === 'checking' ? m.checking : m.making}
          </p>
        </div>
      );
    case 'choose':
      return (
        <div className="space-y-3">
          {problem && <Problem>{problem}</Problem>}
          <ChoosePassword actions={actions} m={m} onDone={(password) => void create(password)} onBack={cancel} />
        </div>
      );
    case 'confirm':
      return (
        <CodeCard title={m.confirmTitle} body={m.confirmBody} code={step.code} url={step.url} m={m} onOpen={(u) => void actions.open(u)} onCancel={cancel} />
      );
    case 'unlock':
    case 'unlocking':
      return <Unlock m={m} busy={step.kind === 'unlocking'} problem={problem} onUnlock={(p) => void unlock(p)} onBack={cancel} />;
  }
}
