import { afterEach, describe, expect, it, vi } from 'vitest';
import { AI_SETTINGS, readAiStatus, resolveAiConfig, keyHeldFor } from './aiSettings';

describe('AI_SETTINGS', () => {
  it('defaults to Gemini, remembers keys on desktop only, and includes teacher text', () => {
    expect(AI_SETTINGS.defaults({ desktop: false })).toMatchObject({
      provider: 'gemini',
      rememberKey: false,
      includeTeacherText: true,
    });
    expect(AI_SETTINGS.defaults({ desktop: true }).rememberKey).toBe(true);
  });

  it('accepts its own defaults field by field', () => {
    for (const env of [{ desktop: false }, { desktop: true }]) {
      const defaults = AI_SETTINGS.defaults(env);
      for (const [name, validate] of Object.entries(AI_SETTINGS.fields)) {
        expect(validate(defaults[name as keyof typeof defaults]), name).toEqual(defaults[name as keyof typeof defaults]);
      }
    }
  });

  it('holds no field that could carry key material', () => {
    const names = Object.keys(AI_SETTINGS.fields).filter((n) => n !== 'rememberKey' && n !== 'keychainSaved');
    for (const name of names) expect(name).not.toMatch(/key|token|secret|password/i);
  });

  it('drops a bad model id or base URL without losing the others', () => {
    expect(AI_SETTINGS.fields.models({ gemini: 'gemini-3.5-flash-lite', qwen: 'bad id!' })).toEqual({
      gemini: 'gemini-3.5-flash-lite',
    });
    expect(AI_SETTINGS.fields.baseUrls({ custom: 'http://example.com', ollama: 'http://localhost:11434/v1' })).toEqual({
      ollama: 'http://localhost:11434/v1',
    });
    expect(AI_SETTINGS.fields.provider('someday')).toBeUndefined();
  });
});

describe('the AI status before a provider is set up', () => {
  it('reads as unconfigured Gemini with its default model', () => {
    const status = readAiStatus();
    expect(status).toMatchObject({ provider: 'gemini', configured: false, keyStore: null });
    expect(status.model).toBe(status.preset.models[0].id);
    expect(readAiStatus()).toBe(status);
  });

  it('resolves to no key, never throwing', async () => {
    await expect(resolveAiConfig()).resolves.toMatchObject({ ok: false, reason: 'noKey' });
  });
});

// ---- With a browser or the desktop shell -------------------------------------------
// appSettings and the secrets cache are module state, so each case imports them fresh.

const invoked: Array<{ command: string; args: Record<string, unknown> }> = [];
const keychainItems = new Map<string, string>();
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (command: string, args: Record<string, unknown>) => {
    invoked.push({ command, args });
    if (command === 'secret_get') return keychainItems.get(String(args.account)) ?? null;
    return null;
  },
}));

class FakeStorage {
  data = new Map<string, string>();
  getItem = (key: string) => this.data.get(key) ?? null;
  setItem = (key: string, value: string) => void this.data.set(key, value);
  removeItem = (key: string) => void this.data.delete(key);
}

async function fresh(desktop: boolean, settings?: object) {
  vi.resetModules();
  invoked.length = 0;
  keychainItems.clear();
  const local = new FakeStorage();
  if (settings) local.setItem('econgen.settings.ai', JSON.stringify({ v: 1, ...settings }));
  vi.stubGlobal('window', {
    localStorage: local,
    sessionStorage: new FakeStorage(),
    addEventListener: () => {},
    removeEventListener: () => {},
    ...(desktop ? { __TAURI_INTERNALS__: {} } : {}),
  });
  const ai = await import('./aiSettings');
  const secrets = await import('@/platform/secrets');
  const { appSettings } = await import('./store');
  return { ...ai, ...secrets, appSettings, local };
}

afterEach(() => vi.unstubAllGlobals());

describe('the AI status in a browser', () => {
  it('is configured once a key is in this tab or this browser', async () => {
    const m = await fresh(false);
    expect(m.readAiStatus().configured).toBe(false);
    await m.writeSecret('ai:gemini', 'AIzaSyTESTKEY000000000000007Qx4', { remember: false });
    expect(m.readAiStatus()).toMatchObject({ configured: true, keyStore: 'session', keyLast4: '7Qx4' });
  });

  it('follows the saved provider, model and base URL', async () => {
    const m = await fresh(false, { provider: 'qwen', models: { qwen: 'qwen4-max' } });
    const status = m.readAiStatus();
    expect(status).toMatchObject({ provider: 'qwen', model: 'qwen4-max', configured: false });
    expect(status.baseUrl).toBe(status.preset.baseUrl);
  });

  it('counts a keyless provider as configured only with a model', async () => {
    expect((await fresh(false, { provider: 'ollama' })).readAiStatus().configured).toBe(false);
    const m = await fresh(false, { provider: 'ollama', models: { ollama: 'qwen3:8b' } });
    expect(m.readAiStatus().configured).toBe(true);
    await expect(m.resolveAiConfig()).resolves.toMatchObject({ ok: true, config: { apiKey: null, model: 'qwen3:8b' } });
  });

  it('needs a base URL for Custom', async () => {
    const m = await fresh(false, { provider: 'custom', models: { custom: 'my-model' } });
    await expect(m.resolveAiConfig()).resolves.toMatchObject({ ok: false, reason: 'noBaseUrl' });
  });

  it('resolves a saved key into a provider config', async () => {
    const m = await fresh(false, { provider: 'deepseek' });
    await m.writeSecret('ai:deepseek', 'sk-deepseek-12345678', { remember: true });
    await expect(m.resolveAiConfig()).resolves.toEqual({
      ok: true,
      preset: m.readAiStatus().preset,
      config: { provider: 'deepseek', apiKey: 'sk-deepseek-12345678', model: 'deepseek-flash', baseUrl: 'https://api.deepseek.com' },
    });
  });
});

describe('a Custom key and its address (k-1109)', () => {
  const custom = (address: string, customHost?: string) => ({ provider: 'custom', models: { custom: 'my-model' }, baseUrls: { custom: address }, ...(customHost === undefined ? {} : { customHost }) });

  it('is never given to another address, and is not configured there', async () => {
    const m = await fresh(false, custom('https://b.example/v1', 'https://a.example'));
    await m.writeSecret('ai:custom', 'fake-key-of-a-1234', { remember: false });
    await expect(m.resolveAiConfig()).resolves.toEqual({ ok: false, provider: 'custom', reason: 'noKey' });
    expect(m.readAiStatus()).toMatchObject({ configured: false, keyStore: null });
    expect(m.readAiStatus().keyLast4).toBeUndefined();
    m.appSettings.write(m.AI_SETTINGS, { baseUrls: { custom: 'https://a.example/v2' } });
    await expect(m.resolveAiConfig()).resolves.toMatchObject({ ok: true, config: { apiKey: 'fake-key-of-a-1234', baseUrl: 'https://a.example/v2' } });
    expect(m.readAiStatus().configured).toBe(true);
  });

  it('desktop: the keychain is not even read for another address', async () => {
    const m = await fresh(true, { ...custom('https://b.example/v1', 'https://a.example'), keychainSaved: { custom: true } });
    keychainItems.set('ai:custom', 'fake-key-of-a-1234');
    expect(m.readAiStatus().configured).toBe(false);
    await expect(m.resolveAiConfig()).resolves.toMatchObject({ ok: false, reason: 'noKey' });
    expect(invoked.filter((c) => c.command === 'secret_get')).toEqual([]);
    expect(m.appSettings.read(m.AI_SETTINGS).keychainSaved).toEqual({ custom: true });
  });

  it('a key saved by an earlier build, with no address noted, goes on working', async () => {
    const m = await fresh(false, custom('https://a.example/v1'));
    await m.writeSecret('ai:custom', 'fake-key-of-a-1234', { remember: false });
    await expect(m.resolveAiConfig()).resolves.toMatchObject({ ok: true, config: { apiKey: 'fake-key-of-a-1234' } });
  });

  it('another port, scheme or host is another service; a path is not; other providers have none', () => {
    const held = (address: string) => keyHeldFor({ baseUrls: { custom: address }, customHost: 'https://a.example' }, 'custom');
    expect(held('https://a.example/other/v1')).toBeNull();
    expect(held('https://A.example:443/v1')).toBeNull();
    for (const other of ['https://a.example:8443/v1', 'https://a.example.evil.test/v1', 'https://sub.a.example/v1', 'http://localhost:1234/v1']) expect(held(other), other).toBe('https://a.example');
    expect(keyHeldFor({ baseUrls: { qwen: 'https://b.example' }, customHost: 'https://a.example' }, 'qwen')).toBeNull();
  });
});

describe('Flash-Lite for simple jobs (u-zso2)', () => {
  const GEMINI_KEY = 'AIzaSyTESTKEY000000000000007Qx4';

  it('is off by default: the Gemini config carries no light model', async () => {
    const m = await fresh(false, { provider: 'gemini', models: { gemini: 'gemini-4-hydrogen' } });
    await m.writeSecret('ai:gemini', GEMINI_KEY, { remember: true });
    const resolved = await m.resolveAiConfig();
    expect(resolved).toMatchObject({ ok: true, config: { model: 'gemini-4-hydrogen' } });
    expect(resolved.ok && 'lightModel' in resolved.config).toBe(false);
  });

  it('switched on, puts Flash-Lite beside the chosen Gemini model, and is remembered', async () => {
    const m = await fresh(false, { provider: 'gemini', models: { gemini: 'gemini-4-hydrogen' }, geminiLight: true });
    await m.writeSecret('ai:gemini', GEMINI_KEY, { remember: true });
    expect(m.appSettings.read(m.AI_SETTINGS).geminiLight).toBe(true);
    await expect(m.resolveAiConfig()).resolves.toMatchObject({
      ok: true,
      config: { provider: 'gemini', model: 'gemini-4-hydrogen', lightModel: 'gemini-3.5-flash-lite' },
    });
  });

  it('never reaches another provider, even with the switch saved on', async () => {
    const m = await fresh(false, { provider: 'deepseek', geminiLight: true });
    await m.writeSecret('ai:deepseek', 'sk-deepseek-12345678', { remember: true });
    const resolved = await m.resolveAiConfig();
    expect(resolved.ok && 'lightModel' in resolved.config).toBe(false);
    expect(m.lightModelFor({ geminiLight: true }, 'mentor')).toBeUndefined();
    expect(m.lightModelFor({ geminiLight: true }, 'openrouter')).toBeUndefined();
    expect(m.lightModelFor({}, 'gemini')).toBeUndefined();
  });
});

describe('the AI status on desktop', () => {
  it('reads configured from the presence flag and never calls secret_get', async () => {
    const m = await fresh(true, { keychainSaved: { gemini: true } });
    expect(m.readAiStatus()).toMatchObject({ configured: true, keyStore: 'keychain' });
    expect(m.readAiStatus().keyLast4).toBeUndefined();
    expect(invoked).toEqual([]);
  });

  it('reads the keychain once per session', async () => {
    const m = await fresh(true, { keychainSaved: { gemini: true } });
    keychainItems.set('ai:gemini', 'AIzaSyTESTKEY000000000000007Qx4');
    await expect(m.resolveAiConfig()).resolves.toMatchObject({ ok: true, config: { apiKey: 'AIzaSyTESTKEY000000000000007Qx4' } });
    await m.resolveAiConfig();
    expect(invoked.filter((c) => c.command === 'secret_get')).toHaveLength(1);
  });

  it('clears keychainSaved when the keychain item is gone', async () => {
    const m = await fresh(true, { keychainSaved: { gemini: true, deepseek: true } });
    await expect(m.resolveAiConfig()).resolves.toMatchObject({ ok: false, reason: 'noKey' });
    expect(m.appSettings.read(m.AI_SETTINGS).keychainSaved).toEqual({ deepseek: true });
    expect(m.readAiStatus().configured).toBe(false);
  });

  it('says so when a saved key is not there any more, once, and never for a key nobody saved (k-1132)', async () => {
    const m = await fresh(true, { keychainSaved: { gemini: true } });
    const { useNoticeStore } = await import('@/store/notices');
    await m.resolveAiConfig('deepseek');
    expect(useNoticeStore.getState().notices).toEqual([]);
    await m.resolveAiConfig();
    await m.resolveAiConfig();
    const told = useNoticeStore.getState().notices;
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ id: 'ai-key-gone:gemini', tone: 'warning' });
    expect(told[0].body).toContain('Gemini');
    expect(told[0].actions).toHaveLength(1);
  });
});
