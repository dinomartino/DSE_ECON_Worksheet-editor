import { useSyncExternalStore } from 'react';
import { looksLikeKey } from '@/ai/keyShape';
import { GEMINI_LIGHT_MODEL } from '@/ai/lightJobs';
import { presetFor } from '@/ai/providers';
import { PROVIDER_IDS, type ProviderConfig, type ProviderId, type ProviderPreset } from '@/ai/types';
import { isDesktop, isWindowsPlatform } from '@/platform';
import { peekSecret, readSecret, subscribeSecrets, type SecretError, type SecretStore } from '@/platform/secrets';
import { platformMessages } from '@/platform/text';
import { useAppDialogs } from '@/store/appDialogs';
import { notify } from '@/store/notices';
import { appSettings } from './store';
import type { SettingsSchema } from './types';
import { baseUrl, bool, oneOf, recordOf, text, trueFlag } from './validators';

/**
 * The AI & translation section's settings and status. It lives here, not in `src/ai/`,
 * because it is React- and platform-aware; `src/ai/` stays pure transport.
 */

export interface AiSettings {
  /** Default 'gemini'. */
  provider: ProviderId;
  /** Absent → preset.models[0]. */
  models: Partial<Record<ProviderId, string>>;
  /** Qwen region, custom, ollama. */
  baseUrls: Partial<Record<ProviderId, string>>;
  /** Default: desktop true (Keychain), web false. */
  rememberKey: boolean;
  /** Desktop presence flags only — never key material. */
  keychainSaved: Partial<Record<ProviderId, true>>;
  /** Default true. */
  includeTeacherText: boolean;
  /**
   * The own provider "My own key" means while DSEcon Mentor is chosen (k-0527, `aiChoice.ts`).
   * Absent → the first saved key. Never 'mentor'.
   */
  ownProvider?: ProviderId;
  /**
   * Own Gemini key: run the easy jobs (translation, topic tagging, test) on Gemini Flash-Lite (u-zso2,
   * `ai/lightJobs.ts`). Absent → off: every job on the chosen model.
   */
  geminiLight?: boolean;
  /**
   * The service (origin) the saved Custom credential belongs to (k-1109): its address can be
   * changed, and the old one's must never go to the new one. Absent or '' → not
   * changed since it was saved (or saved by a build before this): it belongs to the address in use.
   */
  customHost?: string;
}

const modelId = text(128, /^[A-Za-z0-9._:/@-]+$/);

export const AI_SETTINGS: SettingsSchema<AiSettings> = {
  section: 'ai',
  version: 1,
  storageKey: 'econgen.settings.ai',
  defaults: (env) => ({
    provider: 'gemini',
    models: {},
    baseUrls: {},
    rememberKey: env.desktop,
    keychainSaved: {},
    includeTeacherText: true,
  }),
  fields: {
    provider: oneOf(PROVIDER_IDS),
    // A key pasted into the model field is refused, and dropped on read if one was stored.
    models: recordOf(PROVIDER_IDS, (raw) => {
      const id = modelId(raw);
      return id === undefined || looksLikeKey(id) ? undefined : id;
    }),
    baseUrls: recordOf(PROVIDER_IDS, baseUrl),
    rememberKey: bool,
    keychainSaved: recordOf(PROVIDER_IDS, trueFlag),
    includeTeacherText: bool,
    ownProvider: oneOf(PROVIDER_IDS.filter((p) => p !== 'mentor')),
    geminiLight: bool,
    customHost: (raw) => (raw === '' ? '' : baseUrl(raw)),
  },
};

export interface AiStatus {
  provider: ProviderId;
  preset: ProviderPreset;
  model: string;
  baseUrl: string;
  /** Keyless provider, or peekSecret() finds a key, or (desktop) keychainSaved[provider]; and
   *  a model and base URL are set. Never reads the keychain. */
  configured: boolean;
  keyStore: SecretStore | null;
  /** Only from memory or web storage. */
  keyLast4?: string;
}

export type AiConfigResult =
  | { ok: true; config: ProviderConfig; preset: ProviderPreset }
  | { ok: false; provider: ProviderId; reason: 'noKey' | 'noModel' | 'noBaseUrl' }
  | { ok: false; provider: ProviderId; reason: 'secretError'; error: SecretError };

/** The model and base URL in effect for `provider`: the saved choice, else the preset's. */
export function providerChoice(settings: AiSettings, provider: ProviderId): { model: string; baseUrl: string } {
  const preset = presetFor(provider);
  // The hosted relay runs one model (k-0519) at the build's own Mentor (`ai/mentorOrigin.ts`):
  // a stored choice never overrides either, so nothing at runtime can send the sign-in elsewhere.
  if (preset.group === 'hosted') return { model: preset.models[0]?.id ?? '', baseUrl: preset.baseUrl };
  return {
    model: settings.models[provider] ?? preset.models[0]?.id ?? '',
    baseUrl: settings.baseUrls[provider] ?? preset.baseUrl,
  };
}

/** The service an address reaches: scheme, host and port. A changed path is the same service. */
export function serviceOf(address: string): string | undefined {
  try {
    return new URL(address).origin;
  } catch {
    return undefined;
  }
}

/** The other service `provider`'s saved key belongs to, or null: it goes to the address in use (k-1109). Custom only. */
export function keyHeldFor(settings: Pick<AiSettings, 'baseUrls' | 'customHost'>, provider: ProviderId): string | null {
  if (provider !== 'custom' || !settings.customHost) return null;
  return serviceOf(settings.baseUrls.custom ?? '') === settings.customHost ? null : settings.customHost;
}

/** The model `provider`'s easy jobs run on, or undefined: only an own Gemini key with the switch on (u-zso2). */
export function lightModelFor(settings: Pick<AiSettings, 'geminiLight'>, provider: ProviderId): string | undefined {
  return provider === 'gemini' && settings.geminiLight === true ? GEMINI_LIGHT_MODEL : undefined;
}

let memo: { inputs: unknown[]; status: AiStatus } | null = null;

/** Synchronous. */
export function readAiStatus(): AiStatus {
  const settings = appSettings.read(AI_SETTINGS);
  const desktop = isDesktop();
  const provider = settings.provider;
  // A key kept for another address is no key for this one.
  const held = keyHeldFor(settings, provider) !== null;
  const peek = held ? null : peekSecret(`ai:${provider}`);
  const inputs = [settings, desktop, peek?.store, peek?.last4];
  if (memo && memo.inputs.every((value, i) => value === inputs[i])) return memo.status;

  const preset = presetFor(provider);
  const { model, baseUrl } = providerChoice(settings, provider);
  const inKeychain = !held && desktop && settings.keychainSaved[provider] === true;
  const hasKey = !preset.keyRequired || peek !== null || inKeychain;
  const status: AiStatus = {
    provider,
    preset,
    model,
    baseUrl,
    configured: hasKey && model !== '' && baseUrl !== '',
    keyStore: peek?.store ?? (inKeychain ? 'keychain' : null),
    ...(peek ? { keyLast4: peek.last4 } : {}),
  };
  memo = { inputs, status };
  return status;
}

function subscribeStatus(listener: () => void): () => void {
  const offSettings = appSettings.subscribe(AI_SETTINGS, listener);
  const offSecrets = subscribeSecrets(listener);
  // A key remembered or forgotten in another tab.
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith('econgen.secret.')) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    offSettings();
    offSecrets();
    window.removeEventListener('storage', onStorage);
  };
}

let serverStatus: AiStatus | null = null;
function readServerStatus(): AiStatus {
  if (!serverStatus) {
    const preset = presetFor('gemini');
    const { model, baseUrl } = providerChoice(AI_SETTINGS.defaults({ desktop: false }), 'gemini');
    serverStatus = { provider: 'gemini', preset, model, baseUrl, configured: false, keyStore: null };
  }
  return serverStatus;
}

/** Re-renders on settings and secrets changes. */
export function useAiStatus(): AiStatus {
  return useSyncExternalStore(subscribeStatus, readAiStatus, readServerStatus);
}

function tellKeyGone(provider: ProviderId, name: string): void {
  const m = platformMessages();
  const mentor = provider === 'mentor';
  notify({
    id: `ai-key-gone:${provider}`,
    tone: 'warning',
    body: [mentor ? m.signInGone : m.keyGone(name), ...(!mentor && isWindowsPlatform() ? [m.keysStayHere] : [])].join(' '),
    actions: [
      {
        label: m.openAiSettings,
        primary: true,
        run: () =>
          useAppDialogs.getState().openSettings({ section: 'ai', focus: mentor ? 'account' : 'key', params: { provider } }),
      },
    ],
  });
}

/** Reads the secret (one keychain read per session, then cached in memory). A missing
 *  keychain item clears keychainSaved, and the teacher is told: on Windows a key an earlier build let
 *  travel with the profile stays on the first computer that opens this one (k-1132). */
export async function resolveAiConfig(provider?: ProviderId): Promise<AiConfigResult> {
  const settings = appSettings.read(AI_SETTINGS);
  const id = provider ?? settings.provider;
  const preset = presetFor(id);
  const { model, baseUrl } = providerChoice(settings, id);
  if (!model) return { ok: false, provider: id, reason: 'noModel' };
  if (!baseUrl) return { ok: false, provider: id, reason: 'noBaseUrl' };
  // Not even read: the key belongs to the address it was saved for.
  if (keyHeldFor(settings, id)) return { ok: false, provider: id, reason: 'noKey' };

  const saved = settings.keychainSaved[id] === true;
  // A keyless provider never prompts the keychain for a key it may not have.
  const read = preset.keyRequired || saved || peekSecret(`ai:${id}`) ? await readSecret(`ai:${id}`) : null;
  if (read && !read.ok) return { ok: false, provider: id, reason: 'secretError', error: read.error };
  const apiKey = read?.value ?? null;
  if (apiKey === null && saved && isDesktop()) {
    const { [id]: _gone, ...rest } = settings.keychainSaved;
    void _gone;
    appSettings.write(AI_SETTINGS, { keychainSaved: rest });
    tellKeyGone(id, preset.label);
  }
  if (apiKey === null && preset.keyRequired) return { ok: false, provider: id, reason: 'noKey' };
  const lightModel = lightModelFor(settings, id);
  return { ok: true, config: { provider: id, apiKey, model, baseUrl, ...(lightModel ? { lightModel } : {}) }, preset };
}

