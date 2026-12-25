"use client";

import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { PROVIDER_IDS, type ModelInfo, type ProviderId } from "@/ai/types";
import { openExternal } from "@/platform";
import { peekSecret, subscribeSecrets } from "@/platform/secrets";
import { useMessages, useUiLanguage } from "@/i18n/language";
import { providerShortName } from "@/components/ai/aiChip";
import { routeLightFallbackNotice } from "@/components/ai/lightFallbackNotice";
import { useNotices } from "@/components/ui/NoticeLayer";
import { aiChoiceState, ownKeyToOffer, type AiChoice } from "@/settings/aiChoice";
import { setAiChoice } from "@/settings/aiChoiceLive";
import { AI_SETTINGS, useAiStatus } from "@/settings/aiSettings";
import { MENTOR_BUY_URL, MENTOR_PRICING_URL } from "@/ai/mentor";
import { MENTOR } from "@/ai/mentorOrigin";
import { mentorSession, useMentorAccount } from "@/settings/mentorAccount";
import { openBuyCredits, useMentorLive } from "@/settings/mentorLive";
import type { SettingsSectionProps } from "@/settings/sections";
import { useSettings } from "@/settings/store";
import { initialAiSetup, needsCloseGuard, savedKeys } from "./aiSetup";
import { liveDeps, secretPlatform } from "./aiSetupLive";
import { createAiSetupRunner } from "./aiSetupRunner";
import { AiSectionView } from "./AiSectionView";
import { formatCredits, type MentorCardActions } from "./MentorAccountCard";
import { TrialKitBlock } from "./TrialKitBlock";

/** The chat stores come with it: loaded when Settings → AI is shown, not with the app's settings. */
const ChatHistoryBlock = lazy(() => import("./ChatHistoryBlock"));
import { trialKitAvailable, useStudioTrial } from "@/questionStudio/trial";
import { AI_SECTION_MESSAGES } from "./messages";

/**
 * Settings → AI: DSEcon Mentor credits, your saved keys, then pick a provider, save and test
 * its key, choose a model; Your AI app (a part) and Translation below (k-0765). Nothing is sent until Test, Save & test or List my models is pressed. The state is the pure
 * `aiSetupReducer`; `createAiSetupRunner` runs its side effects and writes settings live.
 */

export { secretPlatform };

type Peek = ReturnType<typeof peekSecret>;
/** Every provider's peek (store and last4 only), as one string so a change re-renders. */
const peekAll = () =>
  JSON.stringify(PROVIDER_IDS.map((p) => peekSecret(`ai:${p}`)));
function subscribeKeys(listener: () => void): () => void {
  const off = subscribeSecrets(listener);
  // A key remembered or forgotten in another tab.
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith("econgen.secret."))
      listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    off();
    window.removeEventListener("storage", onStorage);
  };
}

export default function AiSection({
  env,
  focus,
  params,
  setCloseGuard,
  parts,
}: SettingsSectionProps) {
  const [settings, update] = useSettings(AI_SETTINGS);
  const m = useMessages(AI_SECTION_MESSAGES);
  const lang = useUiLanguage();
  const status = useAiStatus();
  const [runner] = useState(() =>
    createAiSetupRunner(
      liveDeps(env),
      initialAiSetup(settings, env, params, (p) => peekSecret(`ai:${p}`)),
    ),
  );
  const state = useSyncExternalStore(
    runner.subscribe,
    runner.current,
    runner.current,
  );
  const [listed, setListed] = useState<{
    provider: ProviderId;
    models: ModelInfo[];
  } | null>(null);
  // Read each render: after a desktop test reads the keychain, a key's last 4 is known.
  const peeks = JSON.parse(
    useSyncExternalStore(subscribeKeys, peekAll, peekAll),
  ) as Peek[];
  const keys = savedKeys(
    settings,
    env,
    (p) => peeks[PROVIDER_IDS.indexOf(p)] ?? null,
  );

  useEffect(() => () => runner.dispose(), [runner]);

  // The DSEcon Mentor account (k-0519): its credits are read when Settings opens.
  const mentor = useMentorAccount();
  const mentorPeek = peeks[PROVIDER_IDS.indexOf("mentor")];
  const mentorKept = mentorPeek ? (mentorPeek.store === "browser" ? "browser" : "tab") : null;
  const signedIn = mentor.kind === "signedIn";
  useEffect(() => {
    if (signedIn) void mentorSession().refresh();
  }, [signedIn]);
  // The card shows the credits: keep them current while Settings is open (k-0526).
  useMentorLive();
  const mentorActions: MentorCardActions = {
    signIn: (opts) => void mentorSession().signIn(opts),
    cancel: () => mentorSession().cancel(),
    reopen: (url) => void openExternal(url),
    signOut: () => void mentorSession().signOut(),
    refresh: () => void mentorSession().refresh(),
    use: () => mentorSession().use(),
    // Watches for the payment to land, so the credits update by themselves (k-0524).
    buy: (url) => openBuyCredits(url),
    openAccount: (url) => void openExternal(url || MENTOR_BUY_URL),
    prices: () => void openExternal((mentor.kind === "signedIn" && mentor.account?.pricingUrl) || MENTOR_PRICING_URL),
  };

  // Signed in AND an own key saved: the "Use for AI" choice (k-0527).
  const saved = (p: ProviderId) => peeks[PROVIDER_IDS.indexOf(p)] != null || settings.keychainSaved[p] === true;
  const both = aiChoiceState(settings, signedIn, saved);
  const choice = both && {
    using: both.using,
    own: providerShortName(both.own),
    credits: mentor.kind === "signedIn" && mentor.account ? formatCredits(mentor.account.credits, lang) : null,
    choose: (next: AiChoice) => void setAiChoice(next),
  };
  const offered = ownKeyToOffer(settings, signedIn, saved);
  const ownKeyOffer = offered ? { name: providerShortName(offered), use: () => void setAiChoice("own") } : undefined;

  const guarded = needsCloseGuard(state);
  useEffect(() => {
    setCloseGuard(
      guarded
        ? {
            message: m.unsavedKey,
            save: { label: m.saveAndTest, run: () => runner.saveAndTest() },
          }
        : null,
    );
  }, [guarded, setCloseGuard, runner, m]);
  useEffect(() => () => setCloseGuard(null), [setCloseGuard]);
  // Test is a light job (u-zso2): Google refusing Flash-Lite is said inside this dialog, not under its scrim.
  const notices = useNotices();
  useEffect(() => routeLightFallbackNotice(notices.notify), [notices]);

  const actions: AiSectionActions = {
    selectProvider: runner.selectProvider,
    draft: runner.draft,
    saveAndTest: () => void runner.saveAndTest(),
    testAnyway: () => void runner.saveAndTest(true),
    testSaved: (p) => void runner.testSaved(p),
    saveWithoutTesting: () => void runner.saveWithoutTesting(),
    useForSession: () => void runner.useForSession(),
    retryKeychain: () => void runner.retryKeychain(),
    remember: (value) => void runner.remember(value),
    forgetAsked: runner.forgetAsked,
    cancelForget: runner.cancelForget,
    forget: runner.forget,
    model: runner.model,
    baseUrl: runner.baseUrl,
    workspace: runner.workspace,
    listModels: async () => {
      const result = await runner.listModels();
      if (result) setListed(result);
    },
    includeTeacher: (value) => update({ includeTeacherText: value }),
    geminiLight: (value) => update({ geminiLight: value }),
    getKey: (url) => void openExternal(url),
  };

  // The trial kit is the maker's tool (develop builds only): no "Development tools" row for a teacher.
  const trialOn = useStudioTrial() && trialKitAvailable();
  return (
    <AiSectionView
      env={env}
      focus={focus}
      state={state}
      settings={settings}
      keys={keys}
      configured={status.configured}
      listed={listed?.provider === state.provider ? listed.models : null}
      platform={secretPlatform(env.desktop)}
      actions={actions}
      mentor={mentor}
      mentorActions={mentorActions}
      mentorKept={mentorKept}
      mentorServer={MENTOR.production ? undefined : MENTOR.label}
      choice={choice}
      ownKeyOffer={ownKeyOffer}
      parts={parts}
      devTools={trialOn ? <TrialKitBlock on /> : undefined}
      chatHistory={
        <Suspense fallback={null}>
          <ChatHistoryBlock />
        </Suspense>
      }
    />
  );
}

export interface AiSectionActions {
  selectProvider(id: ProviderId): void;
  draft(value: string): void;
  saveAndTest(): void;
  testAnyway(): void;
  /** Tests a provider's saved key; the shown card and the provider in use stay. */
  testSaved(provider: ProviderId): void;
  saveWithoutTesting(): void;
  useForSession(): void;
  retryKeychain(): void;
  remember(value: boolean): void;
  forgetAsked(which: ProviderId | "all"): void;
  cancelForget(): void;
  forget(): Promise<void>;
  model(id: string): void;
  /** False when the URL is refused (https, or http on this computer only); null blocks the test. */
  baseUrl(url: string | null): boolean;
  workspace(value: string): void;
  listModels(): Promise<void>;
  includeTeacher(value: boolean): void;
  /** Own Gemini key: easy jobs on Flash-Lite (u-zso2). */
  geminiLight(value: boolean): void;
  getKey(url: string): void;
}
