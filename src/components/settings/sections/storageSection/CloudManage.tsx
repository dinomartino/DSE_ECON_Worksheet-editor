'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui';
import type { CloudOverview, ComputerRow, PendingCode, RecordsCheck } from '@/encryptedCloud/manage';
import { useUiLanguage } from '@/i18n/language';
import type { CloudActions } from './cloudActions';
import { approveFlow, rememberFlow, recordsWarnings, republishFlow, resealFlow, startOverFlow, unlockAgainFlow, type Notice, type PairEnd } from './cloudFlows';
import type { PairRequestView } from '@/encryptedCloud/api';
import { BigCode, CARD, CodeCard, INPUT, LINE, NoticeLine, PairCodeField, PasswordField, Problem, Rich, type M } from './cloudParts';
import { ChangePasswordCard, ForgotCard, KeyChangeCard, type KeyChangeWhy } from './CloudPasswordCards';
import { RecoverySheet } from './RecoverySheet';

/**
 * Settings → Storage → Encrypted cloud when it is on (k-0858): the computers, the password buttons,
 * the backup code, the records warning, the 30-day reminder and, apart, Start over. Every step opens
 * inline under its button; one at a time. What an outcome says is `cloudFlows.ts`.
 */

export type ManageFlow =
  | { k: 'change' }
  | { k: 'forgot'; byCode?: boolean }
  | { k: 'key'; why: KeyChangeWhy; withCode: boolean }
  /** `required`: setup's own step (u-3ray), no way to skip. */
  | { k: 'sheet'; required?: boolean }
  | { k: 'startOver' };

/** A step to open at once (after a backup code joined this computer, or after setup), keyed so it can repeat. */
export interface ManageRequest {
  flow: ManageFlow;
  id: number;
}

/** The "no backup code" nudge is dismissed per computer (u-3ray): the Print button below stays. */
const NUDGE_KEY = 'econgen.cloud.codeNudgeDismissed';
function codeNudgeDismissed(): boolean {
  try {
    return localStorage.getItem(NUDGE_KEY) === '1';
  } catch {
    return false;
  }
}
function dismissCodeNudge(): void {
  try {
    localStorage.setItem(NUDGE_KEY, '1');
  } catch {
    // No storage (private window): the nudge simply comes back next time.
  }
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2 border-t border-line pt-3">
      <h3 className="text-[13px] font-semibold text-ink">{title}</h3>
      {children}
    </section>
  );
}

const ROW_BUTTON = 'max-sm:min-h-[44px]';

/** What the Add a computer card shows (DESIGN § 6.2): A2 waiting, A3 a request, A4 approved, or how it ended. */
export type AddScreen =
  | { phase: 'waiting' }
  | { phase: 'request'; request: PairRequestView; again: boolean; answer(typed: string | 'not_mine'): void }
  | { phase: 'approved'; codeN: string }
  | { phase: 'end'; end: PairEnd };

/** Minutes since the request's computer signed in (null when Mentor didn't say). */
function minutesSince(iso: string | null | undefined, now: number): number | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  return Number.isNaN(at) ? null : Math.max(0, Math.floor((now - at) / 60000));
}

export function AddComputerCard({ screen, m, now, onCancel, onAgain }: { screen: AddScreen; m: M; now: number; onCancel(): void; onAgain(): void }) {
  const [typed, setTyped] = useState('');
  const [sent, setSent] = useState(false);
  const [seen, setSeen] = useState<AddScreen | null>(null);
  if (screen !== seen) {
    setSeen(screen);
    if (screen.phase === 'request') setSent(false);
  }
  if (screen.phase === 'end') {
    return (
      <div className={CARD}>
        <NoticeLine notice={screen.end.notice} />
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {screen.end.again && (
            <Button variant="primary" className={ROW_BUTTON} onClick={onAgain}>
              {m.startAgain}
            </Button>
          )}
          <Button variant="subtle" className={ROW_BUTTON} onClick={onCancel}>
            {m.closeCard}
          </Button>
        </div>
      </div>
    );
  }
  if (screen.phase === 'approved') {
    return (
      <div className={CARD}>
        <p className="text-[13px] text-ink">
          <strong className="font-semibold">{m.addApprovedTitle}</strong> {m.addApprovedBody}
        </p>
        <BigCode code={screen.codeN} />
        <p role="status" className="text-[12px] text-ink-muted">
          {m.addFinishing}
        </p>
        <Button variant="subtle" className={ROW_BUTTON} onClick={onCancel}>
          {m.cancel}
        </Button>
      </div>
    );
  }
  if (screen.phase === 'waiting') {
    return (
      <div className={CARD}>
        <h4 className="text-[13px] font-semibold text-ink">{m.addComputer}</h4>
        <p className={LINE}>
          <Rich text={m.addWaitingBody} />
        </p>
        <p role="status" className="text-[12px] text-ink-muted">
          {m.addWaitingStatus}
        </p>
        <Button variant="subtle" className={ROW_BUTTON} onClick={onCancel}>
          {m.cancel}
        </Button>
      </div>
    );
  }
  const { request } = screen;
  const ready = typed.length === 6 && !sent;
  return (
    <form
      className={CARD}
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        setSent(true);
        screen.answer(typed);
      }}
    >
      <h4 className="text-[13px] font-semibold text-ink">{m.addRequestTitle}</h4>
      <p className="break-words text-[13px] text-ink">{m.addRequestLine(request.requester.label || m.addRequestUnnamed, minutesSince(request.requester.signedInAt, now))}</p>
      <PairCodeField label={m.addCodeLabel} value={typed} onChange={setTyped} autoFocus />
      {screen.again && <p role="alert" className={LINE}>{m.pairNeedsSix}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" disabled={!ready} className={ROW_BUTTON}>
          {m.addApprove}
        </Button>
        <Button className={ROW_BUTTON} onClick={() => screen.answer('not_mine')}>
          {m.addNotMine}
        </Button>
      </div>
      <p className="rounded-lg bg-warn-soft/70 px-2.5 py-2 text-[12px] leading-snug text-warn-ink">{m.addWarning}</p>
    </form>
  );
}

function Computer({ row, m, onRemove, busy }: { row: ComputerRow; m: M; onRemove(): void; busy: boolean }) {
  const lang = useUiLanguage();
  const seen = new Date(row.lastSeenAt);
  const date = Number.isNaN(seen.getTime()) ? row.lastSeenAt : seen.toLocaleDateString(lang === 'zh-HK' ? 'zh-HK' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line bg-surface px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="break-words text-[13px] font-medium text-ink">{row.name ?? m.computerUnnamed}</p>
        <p className="flex flex-wrap gap-x-2 text-[11px] text-ink-muted">
          {row.thisComputer && <span className="font-medium text-ink">{m.thisComputer}</span>}
          <span>{m.lastSeen(date)}</span>
          {row.removed && <span>{m.computerRemoved}</span>}
          {row.moved === false && <span className="text-warn-ink">{m.computerNotMoved}</span>}
          {row.moved === true && !row.thisComputer && <span>{m.computerMoved}</span>}
        </p>
      </div>
      {!row.thisComputer && !row.removed && (
        <Button size="sm" variant="danger" className={ROW_BUTTON} disabled={busy} onClick={onRemove}>
          {m.removeComputer}
        </Button>
      )}
    </li>
  );
}

function Computers({
  overview,
  failed,
  m,
  actions,
  onRemoved,
  onChangeKey,
  add,
}: {
  overview: CloudOverview | null;
  failed: boolean;
  m: M;
  actions: CloudActions;
  onRemoved(): void;
  onChangeKey(): void;
  /** The Add a computer button and its card, under the list. */
  add: React.ReactNode;
}) {
  const [asking, setAsking] = useState<ComputerRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Notice | null>(null);
  const [removedOne, setRemovedOne] = useState(false);
  return (
    <Section title={m.computersTitle}>
      {!overview && <p role="status" className={LINE}>{failed ? m.computersFailed : m.computersLoading}</p>}
      {overview && (
        <ul className="space-y-1.5">
          {overview.computers.map((row) => (
            <Computer key={row.deviceId} row={row} m={m} busy={busy} onRemove={() => { setNote(null); setAsking(row); }} />
          ))}
        </ul>
      )}
      {asking && (
        <div className={CARD}>
          <h4 className="text-[13px] font-semibold text-ink">{m.removeComputerTitle}</h4>
          <p className="text-[12px] font-medium text-ink">{asking.name ?? m.computerUnnamed}</p>
          <p className={LINE}>{m.removeComputerBody}</p>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <Button
              variant="dangerTinted"
              disabled={busy}
              className={ROW_BUTTON}
              onClick={() => {
                setBusy(true);
                actions.removeComputer(asking.deviceId).then(
                  () => {
                    setAsking(null);
                    setRemovedOne(true);
                    onRemoved();
                  },
                  () => setNote({ tone: 'problem', text: m.removeComputerFailed }),
                ).finally(() => setBusy(false));
              }}
            >
              {m.removeComputerConfirm}
            </Button>
            <Button variant="subtle" disabled={busy} className={ROW_BUTTON} onClick={() => setAsking(null)}>
              {m.cancel}
            </Button>
          </div>
        </div>
      )}
      {add}
      {note && <NoticeLine notice={note} />}
      {removedOne && (
        <div className={CARD}>
          <p className="text-[12px] leading-snug text-ink">{m.removedLine}</p>
          <Button size="sm" variant="primary" className={ROW_BUTTON} onClick={onChangeKey}>
            {m.changeKeyNow}
          </Button>
        </div>
      )}
    </Section>
  );
}

/** Loads a pending backup code and shows its recovery sheet (setup step 3, Print a new backup code). */
function BackupSheetCard({ actions, m, title, required, onSaved, onSkip }: { actions: CloudActions; m: M; title?: string; required?: boolean; onSaved(): void; onSkip(): void }) {
  const [pending, setPending] = useState<PendingCode | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    actions.makeBackupCode().then((made) => live && setPending(made), () => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [actions]);
  if (failed) return <Problem>{m.backupFailed}</Problem>;
  if (!pending) return <p role="status" className={LINE}>{m.working}</p>;
  return (
    <div className="space-y-2">
      {title && <p className="text-[12px] font-medium text-ink">{title}</p>}
      <RecoverySheet pending={pending} m={m} saves required={required} onSaved={onSaved} onSkip={onSkip} />
    </div>
  );
}

function Remember({ actions, m, onChoose }: { actions: CloudActions; m: M; onChoose(): void }) {
  const [due, setDue] = useState(false);
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [wrong, setWrong] = useState(false);
  const [busy, setBusy] = useState(false);
  const lineId = useId();
  useEffect(() => {
    let live = true;
    actions.rememberDue().then((yes) => live && setDue(yes), () => undefined);
    return () => {
      live = false;
    };
  }, [actions]);
  if (!due) return null;
  if (notice?.tone === 'ok') return <NoticeLine notice={notice} />;
  const hide = (forever: boolean) => {
    void actions.skipRemember(forever).catch(() => undefined);
    setDue(false);
  };
  return (
    <form
      className={CARD}
      onSubmit={(event) => {
        event.preventDefault();
        if (!password || busy) return;
        setBusy(true);
        void rememberFlow(actions, m, password).then((out) => {
          setBusy(false);
          if (out.kind === 'gone') return setDue(false);
          setNotice(out.notice);
          setWrong(out.kind === 'wrong');
        });
      }}
    >
      <h3 className="text-[13px] font-semibold text-ink">{m.rememberTitle}</h3>
      <p className={LINE}>{m.rememberBody}</p>
      <PasswordField label={m.passwordLabel} value={password} onChange={setPassword} autoComplete="current-password" shown={shown} onToggle={() => setShown((s) => !s)} m={m} describedBy={lineId} />
      <p id={lineId} className={LINE}>
        {m.passwordNotMentor}
      </p>
      {notice && <NoticeLine notice={notice} />}
      {wrong && (
        <div className="space-y-2">
          <p className={LINE}>{m.rememberWrongHelp}</p>
          <Button size="sm" variant="primary" className={ROW_BUTTON} onClick={onChoose}>
            {m.chooseNew}
          </Button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" disabled={!password || busy} className={ROW_BUTTON}>
          {m.rememberCheck}
        </Button>
        <Button variant="subtle" className={ROW_BUTTON} onClick={() => hide(false)}>
          {m.rememberLater}
        </Button>
        <Button variant="subtle" className={ROW_BUTTON} onClick={() => hide(true)}>
          {m.rememberNever}
        </Button>
      </div>
    </form>
  );
}

function StartOver({ actions, m, onDeleted, onCancel }: { actions: CloudActions; m: M; onDeleted(): void; onCancel?(): void }) {
  const [step, setStep] = useState<'warn' | { code: string | null; url: string | null } | 'done'>('warn');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [abort, setAbort] = useState<AbortController | null>(null);
  useEffect(() => () => abort?.abort(), [abort]);
  if (step === 'warn') {
    return (
      <div className={CARD}>
        <h4 className="text-[13px] font-semibold text-ink">{m.startOverTitle}</h4>
        <p className={LINE}>{m.startOverBody}</p>
        {notice && <NoticeLine notice={notice} />}
        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          <Button
            variant="dangerTinted"
            className={ROW_BUTTON}
            onClick={() => {
              const controller = new AbortController();
              setAbort(controller);
              setNotice(null);
              setStep({ code: null, url: null });
              void startOverFlow(actions, m, true, (start) => {
                setStep({ code: start.code, url: start.url });
                void actions.open(start.url).catch(() => undefined);
              }, controller.signal).then((out) => {
                if (out === 'aborted') return;
                setNotice(out);
                setStep('warn');
                if (out.tone === 'ok') onDeleted();
              });
            }}
          >
            {m.startOverConfirm}
          </Button>
          {onCancel && (
            <Button variant="subtle" className={ROW_BUTTON} onClick={onCancel}>
              {m.cancel}
            </Button>
          )}
        </div>
      </div>
    );
  }
  if (step === 'done') return null;
  return (
    <CodeCard
      title={m.startOverConfirmTitle}
      body={m.startOverConfirmBody}
      code={step.code}
      url={step.url}
      m={m}
      onOpen={(url) => void actions.open(url)}
      onCancel={() => {
        abort?.abort();
        setStep('warn');
      }}
    />
  );
}

export function CloudManage({
  actions,
  m,
  request,
  onTurnedOff,
  syncProblem,
}: {
  actions: CloudActions;
  m: M;
  request?: ManageRequest | null;
  /** The sync status's own words when sync is stopped: added to "can't approve". */
  syncProblem?: string | null;
  /** After Start over: this computer let go of the vault. */
  onTurnedOff?: () => void;
}) {
  const [flow, setFlow] = useState<ManageFlow | null>(request?.flow ?? null);
  const [overview, setOverview] = useState<CloudOverview | null>(null);
  const [failed, setFailed] = useState(false);
  const [records, setRecords] = useState<RecordsCheck | null>(null);
  const [saved, setSaved] = useState<Notice | null>(null);
  const [seen, setSeen] = useState(request?.id);
  const [nudgeOff, setNudgeOff] = useState(codeNudgeDismissed);
  if (request && request.id !== seen) {
    setSeen(request.id);
    setFlow(request.flow);
  }

  const load = useCallback(() => {
    actions.overview().then(
      (next) => {
        setOverview(next);
        setFailed(false);
      },
      () => setFailed(true),
    );
  }, [actions]);
  useEffect(load, [load]);
  useEffect(() => {
    let live = true;
    actions.checkRecords().then((check) => live && setRecords(check), () => undefined);
    return () => {
      live = false;
    };
  }, [actions]);

  const [addScreen, setAddScreen] = useState<AddScreen | null>(null);
  const [addNow, setAddNow] = useState(0);
  const addAbort = useRef<AbortController | null>(null);
  useEffect(() => () => addAbort.current?.abort(), []);
  const stopAdd = () => {
    addAbort.current?.abort();
    setAddScreen(null);
  };
  const startAdd = async () => {
    addAbort.current?.abort();
    const controller = new AbortController();
    addAbort.current = controller;
    const { signal } = controller;
    setAddScreen({ phase: 'waiting' });
    const run = await approveFlow(
      actions,
      m,
      {
        waiting: () => !signal.aborted && setAddScreen({ phase: 'waiting' }),
        request: (request, again, answer) => {
          if (signal.aborted) return;
          setAddNow(Date.now());
          setAddScreen({ phase: 'request', request, again, answer });
        },
        codeN: (codeN) => !signal.aborted && setAddScreen({ phase: 'approved', codeN }),
      },
      signal,
      syncProblem,
    );
    if (run.kind === 'aborted') return;
    if (run.kind === 'closed') return setAddScreen(null);
    if (run.kind === 'joined') load();
    setAddScreen({ phase: 'end', end: run.end });
  };
  const close = () => setFlow(null);
  const hasCode = overview?.hasCode ?? false;
  const open = (next: ManageFlow) => {
    setSaved(null);
    setFlow(next);
  };
  const chooseNew: ManageFlow = { k: 'forgot' };

  let card: React.ReactNode = null;
  if (flow?.k === 'change') card = <ChangePasswordCard actions={actions} m={m} onDone={() => { close(); setSaved({ tone: 'ok', text: m.passwordChanged }); }} onCancel={close} />;
  else if (flow?.k === 'forgot')
    card = <ForgotCard actions={actions} m={m} byCode={flow.byCode} onDone={() => { close(); load(); }} onCancel={close} />;
  else if (flow?.k === 'key')
    card = <KeyChangeCard actions={actions} m={m} why={flow.why} withCode={flow.withCode} onDone={load} onCancel={close} />;
  else if (flow?.k === 'sheet')
    card = (
      <BackupSheetCard
        actions={actions}
        m={m}
        required={flow.required}
        onSaved={() => {
          setSaved({ tone: 'ok', text: m.sheetSaved });
          load();
        }}
        onSkip={close}
      />
    );

  const warnings = records ? recordsWarnings(records, m) : [];
  const locked = flow !== null;

  return (
    <div className="space-y-4">
      {warnings.map((warning) => (
        <div key={warning.id} role="alert" className="flex flex-wrap items-center gap-2 rounded-lg bg-warn-soft/70 px-2.5 py-2">
          <p className="min-w-0 flex-1 text-[12px] leading-snug text-warn-ink">{warning.text}</p>
          <Button size="sm" className={ROW_BUTTON} onClick={() => open(warning.id === 'password' ? chooseNew : { k: 'sheet' })}>
            {warning.id === 'password' ? m.chooseNew : m.backupNew}
          </Button>
        </div>
      ))}
      <Remember actions={actions} m={m} onChoose={() => open(chooseNew)} />

      <Computers
        overview={overview}
        failed={failed}
        m={m}
        actions={actions}
        onRemoved={load}
        onChangeKey={() => open({ k: 'key', why: 'removed', withCode: hasCode })}
        add={
          addScreen ? (
            <AddComputerCard screen={addScreen} m={m} now={addNow} onCancel={stopAdd} onAgain={() => void startAdd()} />
          ) : (
            <Button size="sm" className={ROW_BUTTON} disabled={locked} onClick={() => void startAdd()}>
              {m.addComputer}
            </Button>
          )
        }
      />

      <Section title={m.passwordLabel}>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" className={ROW_BUTTON} disabled={locked} onClick={() => open({ k: 'change' })}>
            {m.changePassword}
          </Button>
          <Button size="sm" className={ROW_BUTTON} disabled={locked} onClick={() => open({ k: 'forgot' })}>
            {m.forgotPassword}
          </Button>
          <Button size="sm" className={ROW_BUTTON} disabled={locked} onClick={() => open({ k: 'key', why: 'leaked', withCode: hasCode })}>
            {m.leakedPassword}
          </Button>
        </div>
      </Section>

      <Section title={m.backupTitle}>
        {overview && !hasCode && !nudgeOff && !locked && (
          <div role="alert" className="space-y-2 rounded-lg bg-warn-soft/70 px-2.5 py-2">
            <p className="text-[12px] leading-snug text-warn-ink">{m.backupNudge}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="primary" className={ROW_BUTTON} disabled={locked} onClick={() => open({ k: 'sheet' })}>
                {m.backupNudgeMake}
              </Button>
              <Button size="sm" variant="subtle" className={ROW_BUTTON} onClick={() => { dismissCodeNudge(); setNudgeOff(true); }}>
                {m.backupNudgeDismiss}
              </Button>
            </div>
          </div>
        )}
        {overview && !hasCode && nudgeOff && (
          <div className="space-y-2">
            <p className={LINE}>{m.backupOffer}</p>
            <Button size="sm" className={ROW_BUTTON} disabled={locked} onClick={() => open({ k: 'sheet' })}>
              {m.backupPrint}
            </Button>
          </div>
        )}
        {overview && hasCode && (
          <div className="space-y-2">
            <p className={LINE}>{m.backupHave}</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" className={ROW_BUTTON} disabled={locked} onClick={() => open({ k: 'sheet' })}>
                {m.backupNew}
              </Button>
              <Button size="sm" className={ROW_BUTTON} disabled={locked} onClick={() => open({ k: 'key', why: 'codeSeen', withCode: true })}>
                {m.backupSeen}
              </Button>
            </div>
            <p className="text-[11px] text-ink-muted">{m.backupNewNote}</p>
          </div>
        )}
      </Section>

      {saved && <NoticeLine notice={saved} />}
      {card}

      <Section title={m.dangerTitle}>
        {flow?.k === 'startOver' ? (
          <StartOver actions={actions} m={m} onDeleted={() => onTurnedOff?.()} />
        ) : (
          <Button size="sm" variant="danger" className={`${ROW_BUTTON} -ml-2`} disabled={locked} onClick={() => open({ k: 'startOver' })}>
            {m.startOver}
          </Button>
        )}
      </Section>
    </div>
  );
}

/** Sync stopped because the key changed on another computer: the new password (or the backup code) once. */
export function RelockCard({ actions, m, onTurnOff }: { actions: CloudActions; m: M; onTurnOff(): void }) {
  const [useCode, setUseCode] = useState(false);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [shown, setShown] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [removed, setRemoved] = useState(false);
  const [busy, setBusy] = useState(false);
  const lineId = useId();
  const codeId = useId();
  if (removed) {
    return (
      <div className={CARD}>
        <Problem>{m.relockRemoved}</Problem>
        <Button size="sm" variant="dangerTinted" className={ROW_BUTTON} onClick={onTurnOff}>
          {m.turnOff}
        </Button>
      </div>
    );
  }
  const value = useCode ? code : password;
  return (
    <form
      className={CARD}
      onSubmit={(event) => {
        event.preventDefault();
        if (!value.trim() || busy) return;
        setBusy(true);
        setNotice(null);
        void unlockAgainFlow(actions, m, useCode ? { code: code.trim() } : { password }).then((out) => {
          setBusy(false);
          if (out.kind === 'removed') setRemoved(true);
          else if (out.kind === 'problem') setNotice(out.notice);
        });
      }}
    >
      <h3 className="text-[13px] font-semibold text-ink">{m.relockTitle}</h3>
      <p className={LINE}>{m.relockBody}</p>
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
        </div>
      ) : (
        <>
          <PasswordField label={m.passwordLabel} value={password} onChange={setPassword} autoComplete="current-password" shown={shown} onToggle={() => setShown((s) => !s)} m={m} describedBy={lineId} autoFocus />
          <p id={lineId} className={LINE}>
            {m.passwordNotMentor}
          </p>
        </>
      )}
      {notice && <NoticeLine notice={notice} />}
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <Button type="submit" variant="primary" disabled={!value.trim() || busy} className={ROW_BUTTON}>
          {busy ? m.unlocking : m.continue}
        </Button>
        <Button
          variant="subtle"
          disabled={busy}
          className={ROW_BUTTON}
          onClick={() => {
            setUseCode((c) => !c);
            setNotice(null);
          }}
        >
          {useCode ? m.usePassword : m.useCode}
        </Button>
      </div>
    </form>
  );
}

/**
 * Sync stopped with `reseal`: DSEcon Mentor can't open the records it keeps (a lost `VAULT_SEAL_KEY`,
 * Mentor docs/VAULT.md § 13). This computer still holds the key: the cloud storage password (checked
 * here first), then the website confirmation, then Mentor has its records back.
 */
export function ResealCard({ actions, m, onTurnedOff }: { actions: CloudActions; m: M; onTurnedOff(): void }) {
  const [password, setPassword] = useState('');
  const [startingOver, setStartingOver] = useState(false);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ code: string | null; url: string | null } | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [abort, setAbort] = useState<AbortController | null>(null);
  const lineId = useId();
  useEffect(() => () => abort?.abort(), [abort]);
  // No copy of the record here (resealNoRecord): Start over is the other way out, since the settings below are hidden.
  if (startingOver) return <StartOver actions={actions} m={m} onDeleted={onTurnedOff} onCancel={() => setStartingOver(false)} />;
  if (confirm) {
    return (
      <CodeCard
        title={m.resealTitle}
        body={m.resealConfirmBody}
        code={confirm.code}
        url={confirm.url}
        m={m}
        onOpen={(u) => void actions.open(u)}
        onCancel={() => {
          abort?.abort();
          setConfirm(null);
          setBusy(false);
        }}
      />
    );
  }
  return (
    <form
      className={CARD}
      onSubmit={(event) => {
        event.preventDefault();
        if (!password || busy) return;
        const controller = new AbortController();
        setAbort(controller);
        setBusy(true);
        setNotice(null);
        void resealFlow(
          actions,
          m,
          password,
          (start) => {
            setConfirm({ code: start.code, url: start.url });
            void actions.open(start.url).catch(() => undefined);
          },
          controller.signal,
        ).then((out) => {
          setConfirm(null);
          setBusy(false);
          if (out.kind === 'aborted') return;
          setNotice(out.notice);
          if (out.kind === 'done') {
            setPassword('');
            actions.syncNow();
          }
        });
      }}
    >
      <h3 className="text-[13px] font-semibold text-ink">{m.resealTitle}</h3>
      <p className={LINE}>{m.resealBody}</p>
      <PasswordField label={m.passwordLabel} value={password} onChange={setPassword} autoComplete="current-password" shown={shown} onToggle={() => setShown((s) => !s)} m={m} describedBy={lineId} />
      <p id={lineId} className={LINE}>
        {m.passwordNotMentor}
      </p>
      {notice && <NoticeLine notice={notice} />}
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <Button type="submit" variant="primary" disabled={!password || busy} className={ROW_BUTTON}>
          {busy ? m.resealWorking : m.resealButton}
        </Button>
        {notice?.text === m.resealNoRecord && (
          <Button variant="danger" className={ROW_BUTTON} onClick={() => setStartingOver(true)}>
            {m.startOver}
          </Button>
        )}
      </div>
    </form>
  );
}

/** Mentor's list went back to an earlier one (esv1 § 8.7, k-1132): the way on, after the website confirmation. */
export function RepublishCard({ actions, m, onDone }: { actions: CloudActions; m: M; onDone(notice: Notice): void }) {
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ code: string; url: string } | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const start = async () => {
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setNotice(null);
    const out = await republishFlow(
      actions,
      m,
      (at) => {
        setConfirm({ code: at.code, url: at.url });
        void actions.open(at.url).catch(() => undefined);
      },
      controller.signal,
    );
    if (out === 'aborted') return;
    setConfirm(null);
    setBusy(false);
    if (out.tone === 'ok') onDone(out);
    else setNotice(out);
  };

  if (confirm) {
    return (
      <CodeCard
        title={m.republishTitle}
        body={m.republishConfirmBody}
        code={confirm.code}
        url={confirm.url}
        m={m}
        onOpen={(u) => void actions.open(u)}
        onCancel={() => {
          abort.current?.abort();
          setConfirm(null);
          setBusy(false);
        }}
      />
    );
  }
  return (
    <div className={CARD}>
      <h3 className="text-[13px] font-semibold text-ink">{m.republishTitle}</h3>
      <p className={LINE}>{m.republishBody}</p>
      <p className={LINE}>{m.republishKeeps}</p>
      <p className={LINE}>{m.republishOthers}</p>
      {notice && <NoticeLine notice={notice} />}
      <Button variant="primary" disabled={busy} className={ROW_BUTTON} onClick={() => void start()}>
        {busy ? m.republishWorking : m.republishButton}
      </Button>
    </div>
  );
}
