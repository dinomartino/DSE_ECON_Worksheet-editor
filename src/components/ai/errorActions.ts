import { presetFor } from '@/ai/providers';
import type { AiErrorInfo, ProviderId, ProviderPreset } from '@/ai/types';
import { useAiRun } from '@/assist/runStore';
import { copyMessages } from '@/components/translate/text';
import { openExternal } from '@/platform';
import { peekSecret } from '@/platform/secrets';
import { ownKeyProvider } from '@/settings/aiChoice';
import { setAiChoice } from '@/settings/aiChoiceLive';
import { providerShortName } from './aiChip';
import { AI_SETTINGS } from '@/settings/aiSettings';
import { openBuyCredits } from '@/settings/mentorLive';
import { appSettings } from '@/settings/store';
import { useAppDialogs } from '@/store/appDialogs';

/** The alternatives offered when a provider refuses the location (after Try again). */
const HK_PROVIDERS: ProviderId[] = ['deepseek', 'qwen'];
const SHORT_NAME: Partial<Record<ProviderId, string>> = { deepseek: 'DeepSeek', qwen: 'Qwen', gemini: 'Gemini' };

export type ErrorAction =
  | { kind: 'useProvider'; provider: ProviderId; label: string }
  | { kind: 'keyPage' | 'billingPage' | 'fallbackModel' | 'chooseModel' | 'settings' | 'retry'; label: string }
  /** The DSEcon Mentor account (k-0519). */
  | { kind: 'signIn' | 'buyCredits' | 'useOwnKey'; label: string };

/** The buttons an error earns, in order: only the actions it names (the old ErrorPanel's rules). */
export function errorActions(error: AiErrorInfo): ErrorAction[] {
  const copy = copyMessages();
  const preset = presetFor(error.provider);
  const region = error.kind === 'region';
  const has = (action: AiErrorInfo['actions'][number]) => error.actions.includes(action);
  const out: ErrorAction[] = [];
  // Region: Try again comes first (a VPN turned on fixes Gemini), the alternatives after.
  if (region && has('retry')) out.push({ kind: 'retry', label: copy.tryAgain });
  if (region) {
    for (const provider of HK_PROVIDERS.filter((id) => id !== error.provider)) {
      out.push({ kind: 'useProvider', provider, label: copy.useProvider(SHORT_NAME[provider] ?? presetFor(provider).label) });
    }
  }
  if (has('signIn')) out.push({ kind: 'signIn', label: copy.signInAgain });
  if (has('buyCredits')) out.push({ kind: 'buyCredits', label: copy.buyCredits });
  if (has('openKeyPage') && preset.keyUrl) out.push({ kind: 'keyPage', label: copy.getNewKey });
  if (has('openBilling') && billingPage(preset)) out.push({ kind: 'billingPage', label: copy.openProvider(preset.label) });
  const fallback = preset.quotaFallbackModel;
  if (has('useFallbackModel') && fallback) {
    out.push({ kind: 'fallbackModel', label: copy.switchModel(preset.models.find((m) => m.id === fallback)?.label ?? fallback) });
  }
  if (has('chooseModel')) out.push({ kind: 'chooseModel', label: copy.chooseModel });
  if (!region && has('switchProvider')) out.push({ kind: 'settings', label: copy.switchProvider });
  if (region || has('openSettings')) out.push({ kind: 'settings', label: copy.openSettings });
  if (!region && has('retry')) out.push({ kind: 'retry', label: copy.tryAgain });
  const own = ownKeyProvider(aiSettings(), keySaved);
  // Signed out of Mentor: a saved own key is a button too, never a switch by itself (k-1109).
  if (has('useOwnKey') || (error.kind === 'signedOut' && own)) {
    out.push({ kind: 'useOwnKey', label: own ? copy.useOwnKeyNamed(providerShortName(own)) : copy.useOwnKey });
  }
  return out;
}

/** Where a billing error sends the teacher: the provider's billing page, else its key page. */
export const billingPage = (preset: ProviderPreset): string | undefined => preset.billingUrl ?? preset.keyUrl;

/** What Gemini failing to answer at all can mean in Hong Kong: no VPN (k-0499). */
const GEMINI_UNREACHED: ReadonlySet<AiErrorInfo['kind']> = new Set(['network', 'networkOrKey', 'timeout']);

/**
 * Signed out of Mentor with an own key saved: who would be paid for using it (k-1109). Else only
 * Gemini's errors about location carry a note: its region refusal (keep the VPN on)
 * and not being reached at all (Gemini needs a VPN in Hong Kong); either way DeepSeek and
 * Qwen work without one.
 */
export function errorNote(error: AiErrorInfo): string | undefined {
  if (error.kind === 'signedOut') {
    const own = ownKeyProvider(aiSettings(), keySaved);
    return own ? copyMessages().ownKeyPaidNote(providerShortName(own)) : undefined;
  }
  if (error.provider !== 'gemini') return undefined;
  const copy = copyMessages();
  if (error.kind === 'region') return `${copy.regionGeminiNote} ${copy.hkProvidersNote}`;
  if (GEMINI_UNREACHED.has(error.kind)) return `${copy.unreachedGeminiNote} ${copy.hkProvidersNote}`;
  return undefined;
}

const aiSettings = () => appSettings.read(AI_SETTINGS);
const keySaved = (provider: ProviderId) => peekSecret(`ai:${provider}`) !== null || aiSettings().keychainSaved[provider] === true;

/** What an error's buttons drive: the editor's run (`useAiRun`) or the question bank's. */
export interface RunControl {
  retry(): void;
  dismiss(): void;
}

const editorRun: RunControl = {
  retry: () => useAiRun.getState().retry(),
  dismiss: () => useAiRun.getState().dismiss(),
};

function openSettings(run: RunControl, focus: 'key' | 'model' | 'account' | 'ownKey', params?: Record<string, string>) {
  run.dismiss();
  useAppDialogs.getState().openSettings({ section: 'ai', focus, ...(params ? { params } : {}) });
}

/** Region: switch and retry when that provider's key is saved, else set it up in Settings. */
export function runErrorAction(action: ErrorAction, error: AiErrorInfo, run: RunControl = editorRun): void {
  switch (action.kind) {
    case 'useProvider':
      if (!keySaved(action.provider)) return openSettings(run, 'key', { provider: action.provider, reason: 'region' });
      appSettings.write(AI_SETTINGS, { provider: action.provider });
      return run.retry();
    case 'keyPage':
    case 'billingPage': {
      const preset = presetFor(error.provider);
      const url = action.kind === 'billingPage' ? billingPage(preset) : preset.keyUrl;
      if (url) void openExternal(url);
      return;
    }
    case 'fallbackModel': {
      const model = presetFor(error.provider).quotaFallbackModel;
      if (!model) return;
      appSettings.write(AI_SETTINGS, { models: { ...aiSettings().models, [error.provider]: model } });
      return run.retry();
    }
    case 'chooseModel':
      return openSettings(run, 'model');
    case 'settings':
      return openSettings(run, 'key');
    case 'retry':
      return run.retry();
    case 'signIn':
      return openSettings(run, 'account');
    case 'buyCredits':
      return openBuyCredits();
    case 'useOwnKey':
      // A saved own key: the choice switches to it and the job runs again on it (k-0527);
      // none saved yet: set one up in Settings.
      if (!setAiChoice('own')) return openSettings(run, 'ownKey');
      return run.retry();
  }
}
