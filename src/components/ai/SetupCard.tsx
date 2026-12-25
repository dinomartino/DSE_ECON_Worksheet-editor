'use client';

import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { presetFor } from '@/ai/providers';
import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import type { ProviderId } from '@/ai/types';
import { useAiMenu } from '@/assist/menuStore';
import { Button, CheckField } from '@/components/ui';
import { canTest, TOP_PROVIDERS, type AiSetupState } from '@/components/settings/sections/aiSection/aiSetup';
import { liveDeps, secretPlatform } from '@/components/settings/sections/aiSection/aiSetupLive';
import { createAiSetupRunner } from '@/components/settings/sections/aiSection/aiSetupRunner';
import { HkNote, ProviderBadges } from '@/components/settings/sections/aiSection/providerBadges';
import {
  createSetupCardFlow,
  initialSetupCard,
  regionLine,
  type SetupCardFlow,
} from '@/components/settings/sections/aiSection/setupCardFlow';
import { useMessages, useUiLanguage } from '@/i18n/language';
import { isDesktop, openExternal } from '@/platform';
import { platformMessages } from '@/platform/text';
import { peekSecret, secretStoreLabel } from '@/platform/secrets';
import { AI_SETTINGS } from '@/settings/aiSettings';
import { setAiChoice, useOwnKeyToOffer } from '@/settings/aiChoiceLive';
import { mentorSession, useMentorAccount, type MentorState } from '@/settings/mentorAccount';
import { AI_SECTION_MESSAGES } from '@/components/settings/sections/aiSection/messages';
import { appSettings } from '@/settings/store';
import { useAppDialogs } from '@/store/appDialogs';
import { COPY_MESSAGES } from '@/components/translate/messages';
import { providerShortName } from './aiChip';
import { AI_UI_MESSAGES } from './messages';
import { providerCopy } from './providerCopy';
import { localizedErrorMessage } from './errorCopy';

/**
 * First-run AI setup inside the menu: pick a provider, paste a key, Save & continue.
 * Shares the Settings AI section's reducer and runner; nothing is sent before the click.
 * A passing test saves the key, commits the provider and calls `onReady` (the verb runs).
 */

export interface SetupCardProps {
  verb?: { id: string; label: string };
  // Optional only while the contract-step AiMenu mounts `<SetupCard />` bare.
  onReady?(): void;
  onCancel?(): void;
}

const closeMenu = () => useAiMenu.getState().close();

export function SetupCard({ verb, onReady = closeMenu, onCancel = closeMenu }: SetupCardProps) {
  const [env] = useState(() => ({ desktop: isDesktop() }));
  const [runner] = useState(() =>
    createAiSetupRunner(liveDeps(env), initialSetupCard(appSettings.read(AI_SETTINGS), env, (p) => peekSecret(`ai:${p}`))),
  );
  const state = useSyncExternalStore(runner.subscribe, runner.current, runner.current);
  const flow = useMemo(() => createSetupCardFlow(runner, onReady), [runner, onReady]);
  useEffect(() => () => runner.dispose(), [runner]);
  // Signing in to DSEcon Mentor from here (k-0519) finishes setup: the verb runs.
  const mentor = useMentorAccount();
  const [signingIn, setSigningIn] = useState(false);
  useEffect(() => {
    if (signingIn && mentor.kind === 'signedIn') onReady();
  }, [signingIn, mentor.kind, onReady]);
  // AI is on DSEcon Mentor but signed out: the saved own key is asked about, never just used (k-1109).
  const offered = useOwnKeyToOffer();

  return (
    <SetupCardView
      verbLabel={verb?.label}
      state={state}
      desktop={env.desktop}
      platform={secretPlatform(env.desktop)}
      flow={flow}
      onCancel={onCancel}
      onMore={() => {
        closeMenu();
        useAppDialogs.getState().openSettings({ section: 'ai' });
      }}
      onGetKey={(url) => void openExternal(url)}
      mentor={mentor}
      onMentorSignIn={() => {
        setSigningIn(true);
        void mentorSession().signIn();
      }}
      onMentorCancel={() => mentorSession().cancel()}
      onMentorReopen={(url) => void openExternal(url)}
      ownKey={offered ? providerShortName(offered) : undefined}
      onUseOwnKey={() => {
        if (setAiChoice('own')) onReady();
      }}
    />
  );
}

export interface SetupCardViewProps {
  verbLabel?: string;
  state: AiSetupState;
  desktop: boolean;
  platform: 'mac' | 'windows' | 'web';
  flow: SetupCardFlow;
  onCancel(): void;
  onMore(): void;
  onGetKey(url: string): void;
  /** The DSEcon Mentor account (k-0519); absent in older tests: no sign-in row. */
  mentor?: MentorState;
  onMentorSignIn?(): void;
  onMentorCancel?(): void;
  onMentorReopen?(url: string): void;
  /** AI is set to Mentor, signed out, and this own key is saved ("Gemini"): Sign in, or use it. */
  ownKey?: string;
  onUseOwnKey?(): void;
}

/** Where the key is kept, in one line under the header. */
export function keepsLine(desktop: boolean, platform: 'mac' | 'windows' | 'web'): string {
  const where = desktop ? secretStoreLabel('keychain', platform) : platformMessages().storeBrowser;
  return resolveMessages(AI_UI_MESSAGES, uiLanguage()).keeps(where);
}

/** "Gemini", "DeepSeek", "Qwen". */
const shortName = (id: ProviderId) => presetFor(id).label.replace(/^Google /, '').split(' ')[0];

export function SetupCardView(props: SetupCardViewProps) {
  const { state, flow, desktop } = props;
  const m = useMessages(AI_UI_MESSAGES);
  const lang = useUiLanguage();
  const preset = presetFor(state.provider);
  const testing = state.test.kind === 'testing';
  const refused = state.regionRefusedBy !== null;
  return (
    <div data-setup-card className="space-y-2.5 px-2.5 pb-2.5 pt-1.5">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">
            <span aria-hidden className="text-accent-ink">✦</span> {props.verbLabel ?? m.setUpAi}
          </span>
          {!props.ownKey && <span className="shrink-0 rounded-full bg-surface-hover px-1.5 py-px text-[10px] text-ink-subtle">{m.needsKey}</span>}
        </div>
        <p className="text-[11px] leading-snug text-ink-muted">{keepsLine(desktop, props.platform)}</p>
      </div>
      {props.mentor && <MentorRow {...props} mentor={props.mentor} />}
      <div role="radiogroup" aria-label={m.aiProvider} className="divide-y divide-line overflow-hidden rounded-lg border border-line">
        {TOP_PROVIDERS.map((id) => (
          <ProviderRow
            key={id}
            id={id}
            selected={id === state.provider}
            highlight={refused && presetFor(id).hk.status === 'available'}
            onPick={() => flow.pick(id)}
          />
        ))}
      </div>
      <HkNote preset={preset} />
      <div className="flex items-center justify-between gap-2 text-[11px]">
        {preset.keyUrl ? (
          <span className="min-w-0">
            <LinkButton onClick={() => props.onGetKey(preset.keyUrl!)}>{m.getKey(shortName(preset.id))}</LinkButton>
            {preset.keyHint && <span className="text-ink-muted"> · {providerCopy(preset, lang).keyHint}</span>}
          </span>
        ) : (
          <span />
        )}
        <button type="button" onClick={props.onMore} className="cursor-pointer text-ink-muted hover:text-ink hover:underline">
          {m.moreProviders}
        </button>
      </div>
      <KeyField {...props} />
      <StatusLine {...props} />
      {!desktop && <CheckField label={m.remember} checked={state.remember} onChange={flow.remember} />}
      <div className="flex items-center justify-end gap-2 pt-0.5">
        <Button size="sm" variant="subtle" onClick={props.onCancel}>
          {m.cancel}
        </Button>
        <Button size="sm" variant="primary" disabled={testing || !canTest(state)} onClick={() => void flow.submit()}>
          {testing ? m.testing : m.saveContinue}
        </Button>
      </div>
    </div>
  );
}

/** No key: sign in with DSEcon Mentor instead (k-0519). Shown above the own-key setup. */
function MentorRow({ mentor, onMentorSignIn, onMentorCancel, onMentorReopen, ownKey, onUseOwnKey }: SetupCardViewProps & { mentor: MentorState }) {
  const m = useMessages(AI_UI_MESSAGES);
  const s = useMessages(AI_SECTION_MESSAGES);
  const copy = useMessages(COPY_MESSAGES);
  const lang = useUiLanguage();
  const problem =
    mentor.kind !== 'signedOut'
      ? null
      : mentor.error
        ? localizedErrorMessage(mentor.error, lang)
        : mentor.reason === 'denied'
          ? s.mentorDenied
          : mentor.reason === 'expired'
            ? s.mentorExpired
            : mentor.reason === 'keychain'
              ? s.mentorKeychain
              : null;
  return (
    <>
      <div data-setup-mentor={mentor.kind} className="space-y-1.5 rounded-lg border border-line bg-surface-raised px-2.5 py-2">
        {mentor.kind === 'linking' ? (
          <>
            <p role="status" aria-live="polite" className="text-[11px] leading-snug text-ink">
              {mentor.code ? s.mentorWaiting(mentor.code) : s.mentorStarting}
            </p>
            {mentor.code && <p className="font-mono text-sm font-semibold tracking-widest text-ink">{mentor.code}</p>}
            <div className="flex items-center gap-2">
              {mentor.verifyUrl && (
                <Button size="sm" onClick={() => onMentorReopen?.(mentor.verifyUrl as string)}>
                  {s.mentorOpenAgain}
                </Button>
              )}
              <Button size="sm" variant="subtle" onClick={() => onMentorCancel?.()}>
                {m.cancel}
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="text-[11px] leading-snug text-ink-muted">{ownKey ? s.mentorSignInEnded(copy.ownKeyPaidNote(ownKey)) : m.mentorNoKey}</p>
            {problem && !(ownKey && mentor.kind === 'signedOut' && mentor.error?.kind === 'signedOut') && (
              <p role="alert" className="text-[11px] text-warn-ink">
                {problem}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="primary" onClick={() => onMentorSignIn?.()}>
                {s.mentorSignIn}
              </Button>
              {ownKey && (
                <Button size="sm" data-use-own-key onClick={() => onUseOwnKey?.()}>
                  {copy.useOwnKeyNamed(ownKey)}
                </Button>
              )}
            </div>
          </>
        )}
      </div>
      <p className="text-[11px] font-medium text-ink-muted">{ownKey ? m.orOtherKey : m.orOwnKey}</p>
    </>
  );
}

function ProviderRow({ id, selected, highlight, onPick }: { id: ProviderId; selected: boolean; highlight: boolean; onPick(): void }) {
  const preset = presetFor(id);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      data-provider={id}
      onClick={onPick}
      className={`flex w-full cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left transition-colors duration-150 ease-out-soft hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${highlight && !selected ? 'bg-ok-soft' : ''}`}
    >
      <span
        aria-hidden
        className={`grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full border ${selected ? 'border-accent' : 'border-line-strong'}`}
      >
        {selected && <span className="h-1.5 w-1.5 rounded-full bg-accent" />}
      </span>
      <span className="min-w-0 flex-1 truncate text-xs font-medium text-ink">{preset.label.split(' · ')[0]}</span>
      <ProviderBadges preset={preset} />
    </button>
  );
}

function KeyField({ state, flow }: SetupCardViewProps) {
  const m = useMessages(AI_UI_MESSAGES);
  const [show, setShow] = useState(false);
  const preset = presetFor(state.provider);
  return (
    <span className="flex items-center rounded-lg border border-line bg-surface focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/25">
      {/* Not a login field: no form, no name, no autofill (as in Settings). */}
      <input
        type={show ? 'text' : 'password'}
        aria-label={m.apiKeyOf(preset.label)}
        placeholder={m.pasteKey(shortName(preset.id))}
        value={state.key.kind === 'editing' ? state.key.draft : ''}
        autoFocus
        autoComplete="off"
        spellCheck={false}
        autoCapitalize="off"
        data-1p-ignore=""
        data-lpignore="true"
        onChange={(event) => flow.draft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') void flow.submit();
        }}
        className="h-8 min-w-0 flex-1 bg-transparent px-2 font-mono text-xs text-ink outline-none placeholder:font-sans placeholder:text-ink-subtle"
      />
      <button type="button" onClick={() => setShow((v) => !v)} className="h-8 shrink-0 cursor-pointer px-2 text-[11px] text-ink-muted hover:text-ink">
        {show ? m.hide : m.show}
      </button>
    </span>
  );
}

function StatusLine({ state, flow, platform }: SetupCardViewProps) {
  const m = useMessages(AI_UI_MESSAGES);
  const shape = state.key.kind === 'editing' ? state.key.shape : undefined;
  const test = state.test;
  if (test.kind === 'testing') return <p className="text-[11px] text-ink-muted">{m.testingKey}</p>;
  if (shape) {
    return (
      <p className="text-[11px] text-warn-ink">
        {shape.message} <LinkButton onClick={() => void flow.testAnyway()}>{m.testAnyway}</LinkButton>
      </p>
    );
  }
  if (state.keychainError) {
    const where = platform === 'windows' ? 'Windows' : 'macOS';
    const store = secretStoreLabel('keychain', platform);
    return (
      <p role="alert" className="text-[11px] text-warn-ink">
        {state.keychainError === 'denied' ? m.keychainDenied(where, store) : m.keychainFailed(store)}{' '}
        {m.sessionOnlyAsk} <LinkButton onClick={() => void flow.useForSession()}>{m.useForSession}</LinkButton> ·{' '}
        <LinkButton onClick={() => void flow.retryKeychain()}>{m.tryAgain}</LinkButton>
      </p>
    );
  }
  if (test.kind !== 'error') return null;
  if (test.error.kind === 'region') {
    return (
      <p role="alert" className="text-[11px] text-danger-ink">
        {regionLine(state.provider)}{' '}
        <LinkButton onClick={() => void flow.submit()}>{m.tryAgain}</LinkButton> ·{' '}
        <LinkButton onClick={() => flow.pick('deepseek')}>{m.useDeepSeek}</LinkButton> ·{' '}
        <LinkButton onClick={() => flow.pick('qwen')}>{m.useQwen}</LinkButton>
      </p>
    );
  }
  return (
    <p role="alert" className="text-[11px] text-danger-ink">
      {localizedErrorMessage(test.error)}
    </p>
  );
}

function LinkButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="cursor-pointer font-medium text-accent-ink hover:underline">
      {children}
    </button>
  );
}
