'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui';
import type { CloudView } from '@/encryptedCloud/cloudView';
import { resolveMessages } from '@/i18n/catalogue';
import { useMessages, useUiLanguage } from '@/i18n/language';
import { SYNC_MESSAGES } from '@/sync/messages';
import { reasonText } from '@/sync/syncNotices';
import type { SyncView } from '@/sync/syncView';
import { CLOUD_MESSAGES } from './cloud.messages';
import type { CloudActions } from './cloudActions';
import { codeJoinFlow, joinFlow, startOverFlow, stepAfterCheck, typedPairCode, type Notice, type PairEnd } from './cloudFlows';
import { BigCode, CARD, ChoosePassword, CodeCard, INPUT, LINE, NoticeLine, PairCodeField, PasswordField, Problem, Rich, StrengthMeter, type M } from './cloudParts';
import { CloudManage, RelockCard, RepublishCard, ResealCard, type ManageRequest } from './CloudManage';

/**
 * Settings → Storage → Encrypted cloud (k-0857, develop builds only; PLAN § 4 "Setting up" and
 * "Adding a computer"). Off: explain → sign in with DSEcon Mentor (vault scope) → the account has a
 * vault? type its Cloud storage password (or the backup code, then a new password) : choose one
 * (meter, passphrase, tick) → confirm on the website → done, with the backup code offered. On: the
 * status line, the computers, the password and backup-code buttons (`CloudManage.tsx`), Turn off.
 * Every step is inline (a second dialog would stack on Settings).
 */

export type { CloudActions, CreateResult } from './cloudActions';
export { StrengthMeter };

export type CloudStep =
  | { kind: 'explain' }
  | { kind: 'signIn'; code: string | null; url: string | null }
  | { kind: 'checking' }
  | { kind: 'choose' }
  | { kind: 'confirm'; code: string | null; url: string | null }
  | { kind: 'making' }
  | { kind: 'joinChoice' }
  /** The new computer's pairing (k-0864, DESIGN § 6.1): N2 waiting, N3 code A shown, N4 receiving, or how it ended. */
  | { kind: 'pair'; screen: PairScreen }
  /** `code`: the backup-code field is already chosen (Use my backup code on N1). */
  | { kind: 'unlock'; code?: boolean }
  | { kind: 'unlocking' }
  | { kind: 'startOver' }
  | { kind: 'startOverConfirm'; code: string | null; url: string | null };

export type PairScreen =
  | { phase: 'waiting' }
  | { phase: 'code'; codeA: string; again: boolean; submit(typed: string): void }
  | { phase: 'receiving' }
  | { phase: 'end'; end: PairEnd };

const BTN = 'max-sm:min-h-[44px] pointer-coarse:min-h-11';

/** N1: a vault exists; how does this computer get the key? */
function JoinChoice({
  m,
  problem,
  onApprove,
  onPassword,
  onCode,
  onBack,
}: {
  m: M;
  problem: string | null;
  onApprove(): void;
  onPassword(): void;
  onCode(): void;
  onBack(): void;
}) {
  const option = 'block w-full rounded-lg border px-3 py-2.5 text-left transition-colors duration-150 ease-out-soft hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent pointer-coarse:min-h-11';
  return (
    <div className={CARD}>
      <h3 className="text-[13px] font-semibold text-ink">{m.joinChoiceTitle}</h3>
      <p className={LINE}>{m.joinChoiceBody}</p>
      {problem && <Problem>{problem}</Problem>}
      <div className="space-y-2">
        <button type="button" onClick={onApprove} className={`${option} cursor-pointer border-accent bg-surface`}>
          <span className="block text-[13px] font-semibold text-ink">{m.joinOptionApprove}</span>
          <span className={`${LINE} mt-0.5 block`}>{m.joinOptionApproveBody}</span>
        </button>
        <button type="button" onClick={onPassword} className={`${option} cursor-pointer border-line bg-surface`}>
          <span className="block text-[13px] font-semibold text-ink">{m.joinOptionPassword}</span>
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <button
          type="button"
          onClick={onCode}
          className="min-h-[44px] cursor-pointer text-[12px] text-ink-muted underline underline-offset-2 hover:text-ink sm:min-h-0 pointer-coarse:min-h-11"
        >
          {m.joinOptionCode}
        </button>
        <Button variant="subtle" className={BTN} onClick={onBack}>
          {m.cancel}
        </Button>
      </div>
    </div>
  );
}

/** N2 to N4 and the ends. */
function PairCard({ m, screen, onCancel, onAgain, onPassword }: { m: M; screen: PairScreen; onCancel(): void; onAgain(): void; onPassword(): void }) {
  const [typed, setTyped] = useState('');
  const [sent, setSent] = useState(false);
  const [seen, setSeen] = useState<PairScreen | null>(null);
  // A new ask for code N (the last one wasn't six digits) opens the field again.
  if (screen !== seen) {
    setSeen(screen);
    if (screen.phase === 'code') setSent(false);
  }
  if (screen.phase === 'end') {
    return (
      <div className={CARD}>
        <NoticeLine notice={screen.end.notice} />
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {screen.end.again && (
            <Button variant="primary" className={BTN} onClick={onAgain}>
              {m.startAgain}
            </Button>
          )}
          <Button className={BTN} onClick={onPassword}>
            {m.joinOptionPassword}
          </Button>
          <Button variant="subtle" className={BTN} onClick={onCancel}>
            {m.cancel}
          </Button>
        </div>
      </div>
    );
  }
  if (screen.phase === 'receiving') {
    return (
      <div className={CARD}>
        <p role="status" className="text-[13px] text-ink">
          {m.joinReceiving}
        </p>
        <Button variant="subtle" className={BTN} onClick={onCancel}>
          {m.cancel}
        </Button>
      </div>
    );
  }
  if (screen.phase === 'waiting') {
    return (
      <div className={CARD}>
        <p className={LINE}>
          <Rich text={m.joinWaitingBody} />
        </p>
        <p role="status" className="text-[12px] text-ink-muted">
          {m.joinWaitingStatus}
        </p>
        <Button variant="subtle" className={BTN} onClick={onCancel}>
          {m.cancel}
        </Button>
      </div>
    );
  }
  const ready = typed.length === 6 && !sent;
  return (
    <form
      className={CARD}
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        setSent(true);
        screen.submit(typed);
      }}
    >
      <h3 className="text-[13px] font-semibold text-ink">{m.joinCodeTitle}</h3>
      <BigCode code={screen.codeA} />
      <PairCodeField label={m.joinCodeThen} value={typed} onChange={(value) => setTyped(typedPairCode(value))} autoFocus />
      {screen.again && <p role="alert" className={LINE}>{m.pairNeedsSix}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" disabled={!ready} className={BTN}>
          {m.joinButton}
        </Button>
        <Button variant="subtle" className={BTN} onClick={onCancel}>
          {m.cancel}
        </Button>
      </div>
      <p className="text-[11px] leading-snug text-ink-muted">{m.pairSmallPrint}</p>
    </form>
  );
}

function Unlock({
  m,
  busy,
  problem,
  onUnlock,
  onCode,
  onStartOver,
  onBack,
  startWithCode,
}: {
  m: M;
  busy: boolean;
  problem: string | null;
  onUnlock(password: string): void;
  /** The backup code instead of the password: resolves with the line to show, or nothing when it worked. */
  onCode(code: string): Promise<Notice | null>;
  onStartOver(): void;
  onBack(): void;
  startWithCode?: boolean;
}) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [useCode, setUseCode] = useState(startWithCode === true);
  const [codeNotice, setCodeNotice] = useState<Notice | null>(null);
  const [codeBusy, setCodeBusy] = useState(false);
  const [shown, setShown] = useState(false);
  const lineId = useId();
  const codeId = useId();
  const working = busy || codeBusy;
  return (
    <form
      className={CARD}
      onSubmit={(event) => {
        event.preventDefault();
        if (working) return;
        if (!useCode) {
          if (password) onUnlock(password);
          return;
        }
        if (!code.trim()) return;
        setCodeBusy(true);
        setCodeNotice(null);
        void onCode(code.trim()).then((notice) => {
          setCodeBusy(false);
          setCodeNotice(notice);
        });
      }}
    >
      <h3 className="text-[13px] font-semibold text-ink">{m.unlockTitle}</h3>
      <p className={LINE}>{m.unlockBody}</p>
      {useCode ? (
        <div className="space-y-1">
          <label htmlFor={codeId} className="block text-[12px] font-medium text-ink">
            {m.codeLabel}
          </label>
          <input
            id={codeId}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
            className={`${INPUT} max-w-[420px] font-mono`}
          />
          <p className={LINE}>{m.codeHint}</p>
          <p className={LINE}>{m.codeNeedsNewPassword}</p>
        </div>
      ) : (
        <>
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
        </>
      )}
      {!useCode && problem && <Problem>{problem}</Problem>}
      {!useCode && problem && <p className={LINE}>{m.forgotHint}</p>}
      {useCode && codeNotice && <NoticeLine notice={codeNotice} />}
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <Button type="submit" variant="primary" disabled={(useCode ? !code.trim() : !password) || working}>
          {working ? m.unlocking : m.continue}
        </Button>
        <Button variant="subtle" disabled={working} onClick={() => { setUseCode((c) => !c); setCodeNotice(null); }}>
          {useCode ? m.usePassword : m.useCode}
        </Button>
        <Button variant="subtle" disabled={working} onClick={onBack}>
          {m.cancel}
        </Button>
      </div>
      <div className="border-t border-line pt-2">
        <button
          type="button"
          onClick={onStartOver}
          disabled={working}
          className="min-h-[44px] cursor-pointer text-[12px] text-ink-muted underline underline-offset-2 hover:text-danger-ink sm:min-h-0"
        >
          {m.startOver}
        </button>
      </div>
    </form>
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
  const lang = useUiLanguage();
  const [step, setStep] = useState<CloudStep>(initialStep);
  const [problem, setProblem] = useState<string | null>(initialProblem);
  const [confirmOff, setConfirmOff] = useState(false);
  const [request, setRequest] = useState<ManageRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Notice | null>(null);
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
    const next = stepAfterCheck(found);
    if (next) return setStep({ kind: next });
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
      if (out.status === 'created') {
        // Setup step 3: the backup code is required (u-3ray); no skip.
        setRequest({ flow: { k: 'sheet', required: true }, id: Date.now() });
        return;
      }
      if (out.status === 'exists') {
        setProblem(m.exists);
        return setStep({ kind: 'joinChoice' });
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

  const unlockByCode = async (code: string): Promise<Notice | null> => {
    setProblem(null);
    const out = await codeJoinFlow(actions, m, code);
    if (out.kind === 'unlocked') {
      // A backup code always leads to a new cloud storage password.
      setRequest({ flow: { k: 'forgot', byCode: true }, id: Date.now() });
      return null;
    }
    if (out.kind === 'noVault') {
      setProblem(m.noVault);
      setStep({ kind: 'choose' });
      return null;
    }
    return out.notice;
  };

  const startOver = async () => {
    setProblem(null);
    const signal = fresh();
    setStep({ kind: 'startOverConfirm', code: null, url: null });
    const out = await startOverFlow(
      actions,
      m,
      false,
      (start) => {
        setStep({ kind: 'startOverConfirm', code: start.code, url: start.url });
        void actions.open(start.url).catch(() => undefined);
      },
      signal,
    );
    if (out === 'aborted') return;
    if (out.tone === 'ok') setNote(out);
    else setProblem(out.text);
    setStep({ kind: 'explain' });
  };

  const startPair = async () => {
    setProblem(null);
    const signal = fresh();
    setStep({ kind: 'pair', screen: { phase: 'waiting' } });
    const run = await joinFlow(
      actions,
      m,
      {
        waiting: () => !signal.aborted && setStep({ kind: 'pair', screen: { phase: 'waiting' } }),
        code: (codeA, again, submit) =>
          !signal.aborted &&
          setStep({
            kind: 'pair',
            screen: {
              phase: 'code',
              codeA,
              again,
              submit: (typed) => {
                // Joining is not an attempt until it is six digits; the field's own button already waits for that.
                setStep({ kind: 'pair', screen: { phase: 'receiving' } });
                submit(typed);
              },
            },
          }),
        receiving: () => !signal.aborted && setStep({ kind: 'pair', screen: { phase: 'receiving' } }),
      },
      signal,
    );
    if (run.kind === 'aborted') return;
    if (run.kind === 'closed') return setStep({ kind: 'joinChoice' });
    if (run.kind === 'joined') {
      // The cloud view turns on by itself; its first line is that this computer is set up.
      setNote(run.end.notice);
      return setStep({ kind: 'explain' });
    }
    setStep({ kind: 'pair', screen: { phase: 'end', end: run.end } });
  };

  const cancel = () => {
    abort.current?.abort();
    setProblem(null);
    setStep({ kind: 'explain' });
  };

  if (cloud.on) {
    const signedOut = view.status.state === 'unavailable' && view.status.reason === 'signed_out';
    // The key was changed on another computer: sync stopped until the new password is typed once.
    const relock = view.status.state === 'unavailable' && view.status.reason === 'relock';
    // DSEcon Mentor can't open the records it keeps (Mentor docs/VAULT.md § 13): this computer can give them back.
    const reseal = view.status.state === 'unavailable' && view.status.reason === 'reseal';
    // Mentor's list is behind this computer's (a restored backup, esv1 § 8.7): one new list from both.
    const republish = view.status.state !== 'idle' && cloud.republish === true;
    // The sync status's own words, added to "can't approve" when this computer isn't syncing.
    const syncProblem = view.status.state === 'unavailable' ? reasonText(resolveMessages(SYNC_MESSAGES, lang), view.status.reason) : null;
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
        {relock && <RelockCard actions={actions} m={m} onTurnOff={() => setConfirmOff(true)} />}
        {reseal && <ResealCard actions={actions} m={m} onTurnedOff={() => setStep({ kind: 'explain' })} />}
        {republish && !relock && !reseal && !signedOut && <RepublishCard actions={actions} m={m} onDone={setNote} />}
        {step.kind === 'signIn' && (
          <CodeCard title={m.signInTitle} body={m.signInBody} code={step.code} url={step.url} m={m} onOpen={(u) => void actions.open(u)} onCancel={cancel} />
        )}
        {problem && <Problem>{problem}</Problem>}
        {note && <NoticeLine notice={note} />}
        {attention}
        {!relock && !reseal && !republish && <CloudManage actions={actions} m={m} request={request} syncProblem={syncProblem} onTurnedOff={() => setStep({ kind: 'explain' })} />}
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
                      .then(() => { setConfirmOff(false); setNote(null); }, () => setProblem(m.turnOffFailed))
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
            <li>{m.explainCode}</li>
            <li>{m.explainAi}</li>
            <li>{m.explainSchool}</li>
          </ul>
          {problem && <Problem>{problem}</Problem>}
          {note && <NoticeLine notice={note} />}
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
          <ChoosePassword actions={actions} m={m} acknowledge onDone={(password) => void create(password)} onBack={cancel} />
        </div>
      );
    case 'confirm':
      return (
        <CodeCard title={m.confirmTitle} body={m.confirmBody} code={step.code} url={step.url} m={m} onOpen={(u) => void actions.open(u)} onCancel={cancel} />
      );
    case 'joinChoice':
      return (
        <JoinChoice
          m={m}
          problem={problem}
          onApprove={() => void startPair()}
          onPassword={() => { setProblem(null); setStep({ kind: 'unlock' }); }}
          onCode={() => { setProblem(null); setStep({ kind: 'unlock', code: true }); }}
          onBack={cancel}
        />
      );
    case 'pair':
      return (
        <PairCard
          m={m}
          screen={step.screen}
          onCancel={() => { abort.current?.abort(); setStep({ kind: 'joinChoice' }); }}
          onAgain={() => void startPair()}
          onPassword={() => { abort.current?.abort(); setStep({ kind: 'unlock' }); }}
        />
      );
    case 'unlock':
    case 'unlocking':
      return (
        <Unlock
          m={m}
          busy={step.kind === 'unlocking'}
          problem={problem}
          onUnlock={(p) => void unlock(p)}
          onCode={unlockByCode}
          onStartOver={() => setStep({ kind: 'startOver' })}
          onBack={() => setStep({ kind: 'joinChoice' })}
          startWithCode={step.kind === 'unlock' && step.code === true}
        />
      );
    case 'startOver':
      return (
        <div className={CARD}>
          <h3 className="text-[13px] font-semibold text-ink">{m.startOverTitle}</h3>
          <p className="rounded-lg bg-warn-soft/70 px-2.5 py-2 text-[12px] leading-snug text-warn-ink">{m.startOverUnlockBody}</p>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <Button variant="dangerTinted" onClick={() => void startOver()}>
              {m.startOverConfirm}
            </Button>
            <Button variant="subtle" onClick={() => setStep({ kind: 'unlock' })}>
              {m.cancel}
            </Button>
          </div>
        </div>
      );
    case 'startOverConfirm':
      return (
        <CodeCard title={m.startOverConfirmTitle} body={m.startOverConfirmBody} code={step.code} url={step.url} m={m} onOpen={(u) => void actions.open(u)} onCancel={cancel} />
      );
  }
}
