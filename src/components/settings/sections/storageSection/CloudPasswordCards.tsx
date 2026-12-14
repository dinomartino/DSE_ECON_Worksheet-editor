'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui';
import type { ConfirmStart } from '@/encryptedCloud/api';
import type { CloudActions, Show } from './cloudActions';
import { changePasswordFlow, checkOnly, forgotFlow, keyChangeFlow, type Notice } from './cloudFlows';
import { CARD, ChoosePassword, CodeCard, LINE, NoticeLine, PasswordField, type M } from './cloudParts';
import { useId } from 'react';
import { RecoverySheet } from './RecoverySheet';

/**
 * The cards behind the password buttons of Settings → Storage → Encrypted cloud (k-0858): Change
 * cloud storage password, Forgot (also right after a backup code), and the full key change. Each is
 * inline, one step at a time; what an outcome means is `cloudFlows.ts`.
 */

type Phase = { k: 'choose' } | { k: 'confirm'; code: string | null; url: string | null } | { k: 'working'; done: number; total: number | null };

/**
 * A new password (the meter, the tick, typed twice), then the website confirmation, then `run` does
 * the work and calls `progress` while it re-locks. `run` never throws (`cloudFlows.ts` catches); the
 * card that owns this swaps it for the result when `run` ends.
 */
function NewPasswordRun({
  actions,
  m,
  chooseTitle,
  chooseBody,
  continueLabel,
  confirmTitle,
  confirmBody,
  run,
  onCancel,
}: {
  actions: CloudActions;
  m: M;
  chooseTitle?: string;
  chooseBody?: React.ReactNode;
  continueLabel?: string;
  confirmTitle: string;
  confirmBody: string;
  /** A returned notice sends the card back to the password step with it shown (nothing was sent). */
  run(password: string, show: Show, signal: AbortSignal, progress: (done: number, total: number) => void): Promise<Notice | void>;
  onCancel(): void;
}) {
  const [phase, setPhase] = useState<Phase>({ k: 'choose' });
  const [retry, setRetry] = useState<Notice | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const start = (password: string) => {
    const controller = new AbortController();
    abort.current = controller;
    setPhase({ k: 'confirm', code: null, url: null });
    void run(
      password,
      (shown: ConfirmStart) => {
        setPhase({ k: 'confirm', code: shown.code, url: shown.url });
        void actions.open(shown.url).catch(() => undefined);
      },
      controller.signal,
      (done, total) => setPhase({ k: 'working', done, total }),
    ).then((back) => {
      if (back && !controller.signal.aborted) {
        setRetry(back);
        setPhase({ k: 'choose' });
      }
    });
  };
  if (phase.k === 'choose') {
    return (
      <div className="space-y-3">
        {retry && <NoticeLine notice={retry} />}
        <ChoosePassword actions={actions} m={m} title={chooseTitle} body={chooseBody} continueLabel={continueLabel} onDone={start} onBack={onCancel} />
      </div>
    );
  }
  if (phase.k === 'confirm') {
    return (
      <CodeCard
        title={confirmTitle}
        body={confirmBody}
        code={phase.code}
        url={phase.url}
        m={m}
        onOpen={(url) => void actions.open(url)}
        onCancel={() => {
          abort.current?.abort();
          onCancel();
        }}
      />
    );
  }
  return (
    <div className={CARD}>
      <p role="status" className="text-[13px] text-ink">
        {phase.total ? m.relocking(phase.done, phase.total) : m.relockingStart}
      </p>
      {phase.total ? (
        <div className="h-1.5 max-w-[360px] overflow-hidden rounded-full bg-line" aria-hidden>
          <div className="h-full rounded-full bg-accent transition-[width] duration-150" style={{ width: `${Math.round((phase.done / phase.total) * 100)}%` }} />
        </div>
      ) : null}
      <p className={LINE}>{m.keyChangeTime}</p>
    </div>
  );
}

/** Change cloud storage password: the current one, then a new one. The current one is checked before anything is sent. */
export function ChangePasswordCard({ actions, m, onDone, onCancel }: { actions: CloudActions; m: M; onDone(): void; onCancel(): void }) {
  const [step, setStep] = useState<'current' | 'new' | 'done'>('current');
  const [current, setCurrent] = useState('');
  const [shown, setShown] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const lineId = useId();

  if (step === 'done') {
    return (
      <div className={CARD}>
        {notice && <NoticeLine notice={notice} />}
        <Button size="sm" onClick={onDone}>
          {m.sheetClose}
        </Button>
      </div>
    );
  }
  if (step === 'new') {
    return (
      <div className="space-y-3">
        {notice && <NoticeLine notice={notice} />}
        <ChoosePassword
          actions={actions}
          m={m}
          onBack={onCancel}
          onDone={(next) => {
            setBusy(true);
            void changePasswordFlow(actions, m, { current, next }).then((result) => {
              setBusy(false);
              setNotice(result.notice);
              setStep(result.next);
              if (result.next === 'done') onDone();
            });
          }}
        />
        {busy && <p role="status" className={LINE}>{m.working}</p>}
      </div>
    );
  }
  return (
    <form
      className={CARD}
      onSubmit={(event) => {
        event.preventDefault();
        if (!current) return;
        setNotice(null);
        setStep('new');
      }}
    >
      <h3 className="text-[13px] font-semibold text-ink">{m.changeCurrentTitle}</h3>
      <PasswordField
        label={m.passwordLabel}
        value={current}
        onChange={setCurrent}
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
      {notice && <NoticeLine notice={notice} />}
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <Button type="submit" variant="primary" disabled={!current}>
          {m.continue}
        </Button>
        <Button variant="subtle" onClick={onCancel}>
          {m.cancel}
        </Button>
      </div>
    </form>
  );
}

/**
 * Forgot your cloud storage password? On a set-up computer (or right after a backup code, `byCode`):
 * the § 3.6 text, a new password, the website confirmation, done.
 */
export function ForgotCard({ actions, m, byCode, onDone, onCancel }: { actions: CloudActions; m: M; byCode?: boolean; onDone(): void; onCancel(): void }) {
  const [intro, setIntro] = useState(!byCode);
  const [result, setResult] = useState<Notice | null>(null);
  const [attempt, setAttempt] = useState(0);
  if (result) {
    return (
      <div className={CARD}>
        <NoticeLine notice={result} />
        <div className="flex flex-wrap items-center gap-2">
          {result.tone === 'problem' && (
            <Button size="sm" onClick={() => { setResult(null); setIntro(false); setAttempt((n) => n + 1); }}>
              {m.tryAgain}
            </Button>
          )}
          <Button size="sm" variant="subtle" onClick={result.tone === 'ok' ? onDone : onCancel}>
            {m.sheetClose}
          </Button>
        </div>
      </div>
    );
  }
  if (intro) {
    return (
      <div className={CARD}>
        <h3 className="text-[13px] font-semibold text-ink">{m.forgotPassword}</h3>
        <p className={LINE}>{m.forgotBody}</p>
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <Button variant="primary" onClick={() => setIntro(false)}>
            {m.keyChangeStart}
          </Button>
          <Button variant="subtle" onClick={onCancel}>
            {m.cancel}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <NewPasswordRun
      key={attempt}
      actions={actions}
      m={m}
      chooseBody={<p className={LINE}>{byCode ? m.forgotByCodeBody : m.chooseBody}</p>}
      confirmTitle={m.forgotConfirmTitle}
      confirmBody={m.forgotConfirmBody}
      run={async (password, show, signal) => {
        const out = await forgotFlow(actions, m, password, show, signal);
        if (out !== 'aborted') setResult(out);
      }}
      onCancel={onCancel}
    />
  );
}

export type KeyChangeWhy = 'leaked' | 'codeSeen' | 'removed';

/**
 * The full key change (esv1 § 11.3): what it does, a new password, the website confirmation, the
 * progress, and then done (with the new backup code to print when there was one) or why nothing changed.
 */
export function KeyChangeCard({
  actions,
  m,
  why,
  withCode,
  onDone,
  onCancel,
}: {
  actions: CloudActions;
  m: M;
  why: KeyChangeWhy;
  withCode: boolean;
  /** Called when the key changed (the lists reload). */
  onDone(): void;
  onCancel(): void;
}) {
  const [step, setStep] = useState<'explain' | 'run'>('explain');
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ kind: 'done'; code: string | null } | { kind: 'stopped'; notice: Notice } | null>(null);
  const [closed, setClosed] = useState(false);
  const pending = useMemo(() => (result?.kind === 'done' && result.code ? checkOnly(result.code) : null), [result]);

  if (result?.kind === 'done') {
    if (closed) return null;
    return (
      <div className="space-y-3">
        <NoticeLine notice={{ tone: 'ok', text: m.keyChangeDone }} />
        <p className={LINE}>{m.keyChangeOthers}</p>
        {pending ? (
          <>
            <p className="text-[12px] font-medium text-ink">{m.keyChangeDoneCode}</p>
            <RecoverySheet pending={pending} m={m} saves={false} onSaved={() => undefined} onSkip={() => setClosed(true)} />
          </>
        ) : (
          <Button size="sm" onClick={() => setClosed(true)}>
            {m.sheetClose}
          </Button>
        )}
      </div>
    );
  }
  if (result?.kind === 'stopped') {
    return (
      <div className={CARD}>
        <NoticeLine notice={result.notice} />
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => { setResult(null); setStep('explain'); setAttempt((n) => n + 1); }}>
            {m.tryAgain}
          </Button>
          <Button size="sm" variant="subtle" onClick={onCancel}>
            {m.sheetClose}
          </Button>
        </div>
      </div>
    );
  }
  if (step === 'explain') {
    const intro = why === 'leaked' ? m.keyChangeLeaked : why === 'codeSeen' ? m.keyChangeCodeSeen : m.keyChangeRemoved;
    return (
      <div className={CARD}>
        <h3 className="text-[13px] font-semibold text-ink">{m.keyChangeTitle}</h3>
        <p className={LINE}>{intro}</p>
        <ul className="list-disc space-y-1 pl-4 text-[12px] leading-snug text-ink-muted marker:text-ink-subtle">
          <li>{m.keyChangeAll}</li>
          <li>{m.keyChangePassword}</li>
          {withCode && <li>{m.keyChangeCode}</li>}
          <li>{m.keyChangeOthers}</li>
          <li>{m.keyChangeTime}</li>
        </ul>
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <Button variant="primary" onClick={() => setStep('run')}>
            {m.keyChangeStart}
          </Button>
          <Button variant="subtle" onClick={onCancel}>
            {m.cancel}
          </Button>
        </div>
      </div>
    );
  }
  return (
    <NewPasswordRun
      key={attempt}
      actions={actions}
      m={m}
      confirmTitle={m.forgotConfirmTitle}
      confirmBody={m.keyChangeConfirmBody}
      run={async (password, show, signal, progress) => {
        const out = await keyChangeFlow(actions, m, { password, withCode }, show, signal, progress);
        if (out.kind === 'aborted') return;
        if (out.kind === 'stopped' && out.retry) return out.notice;
        if (out.kind === 'done') onDone();
        setResult(out);
      }}
      onCancel={onCancel}
    />
  );
}
