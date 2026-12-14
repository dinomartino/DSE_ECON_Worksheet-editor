'use client';

import { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui';
import { MIN_NEW_PASSWORD_CODE_POINTS } from '@/vault/password';
import type { Meter, MeterWarning, Rating } from '@/encryptedCloud/strength';
import type { Messages } from '@/i18n/catalogue';
import type { CLOUD_MESSAGES } from './cloud.messages';
import type { CloudActions } from './cloudActions';
import { shownPairCode, typedPairCode, type Notice } from './cloudFlows';

/**
 * The shared pieces of Settings → Storage → Encrypted cloud (k-0857, k-0858): the card styles, the
 * Cloud storage password field with its § 3.6 line, the strength meter, choosing a new password and
 * the website-confirmation code step. Neutral: it imports only types from the cloud code, so any
 * card may use it (the release-build rule, `src/encryptedCloud/flag.test.ts`).
 */

export type M = Messages<typeof CLOUD_MESSAGES>;

export const INPUT =
  'h-9 w-full min-w-0 rounded-lg border border-line bg-surface px-2.5 text-[13px] text-ink outline-none transition-colors duration-150 ease-out-soft placeholder:text-ink-subtle focus:border-accent focus:ring-2 focus:ring-accent/25';
export const CARD = 'space-y-3 rounded-xl border border-line bg-surface-sunken px-3 py-3';
export const LINE = 'text-[12px] leading-snug text-ink-muted';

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

export const codePoints = (text: string) => [...text.normalize('NFC')].length;

export function Problem({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="rounded-lg bg-warn-soft/70 px-2.5 py-2 text-[12px] leading-snug text-warn-ink">
      {children}
    </p>
  );
}

export function PasswordField({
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

/** The password step may continue only when every box that applies is ticked (u-vis5: setup also needs the responsibility tick). */
export function passwordStepReady(x: { strong: boolean; matches: boolean; ticked: boolean; acknowledge: boolean; owned: boolean }): boolean {
  return x.strong && x.matches && x.ticked && (!x.acknowledge || x.owned);
}

const OBLIGATION_KEY = 'econgen.cloud.obligationAcceptedAt';
/** When the teacher accepted their responsibility, on this computer only (u-vis5). */
export function recordObligationAccepted(): void {
  try {
    localStorage.setItem(OBLIGATION_KEY, new Date().toISOString());
  } catch {
    // No storage: the tick still gated setup; only the time is not kept.
  }
}

export function ChoosePassword({
  actions,
  m,
  onDone,
  onBack,
  title,
  body,
  continueLabel,
  acknowledge,
}: {
  actions: Pick<CloudActions, 'meter' | 'suggest'>;
  m: M;
  onDone(password: string): void;
  onBack(): void;
  /** Defaults to § 3.6's "Choose a cloud storage password" and its text. */
  title?: string;
  body?: React.ReactNode;
  continueLabel?: string;
  /** Setup only (u-vis5): the teacher must tick that they are responsible for the password and backup code. */
  acknowledge?: boolean;
}) {
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [shown, setShown] = useState(false);
  const [ticked, setTicked] = useState(false);
  const [owned, setOwned] = useState(false);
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
  const ok = passwordStepReady({ strong: rating?.ok === true, matches, ticked, acknowledge: acknowledge === true, owned });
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
      <h3 className="text-[13px] font-semibold text-ink">{title ?? m.chooseTitle}</h3>
      {body ?? <p className={LINE}>{m.chooseBody}</p>}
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
      {first && codePoints(first) < MIN_NEW_PASSWORD_CODE_POINTS && <p className={LINE}>{m.tooShort(codePoints(first))}</p>}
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
      {acknowledge && (
        <>
          <p role="note" className="rounded-lg bg-warn-soft/70 px-2.5 py-2 text-[12px] leading-snug text-warn-ink">{m.obligationWarning}</p>
          <label className="flex min-h-[44px] cursor-pointer items-start gap-2 text-[12px] leading-snug text-ink sm:min-h-0">
            <input type="checkbox" checked={owned} onChange={(event) => setOwned(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-accent" />
            <span>{m.obligationTick}</span>
          </label>
        </>
      )}
      <p className={LINE}>{m.neverAsk}</p>
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <Button variant="primary" disabled={!ok} onClick={() => {
            if (acknowledge) recordObligationAccepted();
            onDone(first);
          }}>
          {continueLabel ?? m.continue}
        </Button>
        <Button variant="subtle" onClick={onBack}>
          {m.cancel}
        </Button>
      </div>
    </div>
  );
}

export function CodeCard({ title, body, code, url, m, onOpen, onCancel }: {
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

/** A line of outcome: quiet for a success, the warning style for a problem. */
export function NoticeLine({ notice }: { notice: Notice }) {
  if (notice.tone === 'problem') return <Problem>{notice.text}</Problem>;
  return (
    <p role="status" className="rounded-lg bg-ok-soft/70 px-2.5 py-2 text-[12px] leading-snug text-ink">
      {notice.text}
    </p>
  );
}


/** Text with `**bold**` parts (the names of buttons and menus inside an instruction). */
export function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split('**').map((part, i) =>
        i % 2 === 1 ? (
          <strong key={i} className="font-semibold text-ink">
            {part}
          </strong>
        ) : (
          part
        ),
      )}
    </>
  );
}

/** A pairing code (esv1 § 11.4) shown big, in monospace, as `418 027`; read out digit by digit. */
export function BigCode({ code }: { code: string }) {
  return (
    <p className="break-all font-mono text-[28px] font-semibold leading-tight tracking-[0.14em] text-ink" aria-label={code.split('').join(' ')}>
      {shownPairCode(code)}
    </p>
  );
}

/**
 * The six-digit field for a pairing code: numeric keypad, one-time-code hint, digits only (spaces ignored,
 * full-width digits turned ordinary), at most six. Enter submits through the surrounding form.
 */
export function PairCodeField({ label, value, onChange, autoFocus }: { label: string; value: string; onChange(value: string): void; autoFocus?: boolean }) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-[12px] font-medium text-ink">
        {label}
      </label>
      <input
        id={id}
        value={shownPairCode(value)}
        onChange={(event) => onChange(typedPairCode(event.target.value))}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        autoFocus={autoFocus}
        className={`${INPUT} max-w-[220px] font-mono text-[16px] tracking-[0.14em] pointer-coarse:h-11`}
      />
    </div>
  );
}
