import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearDialectCache, createClient } from '@/ai/client';
import { fakeFetch, instantDeps } from '@/ai/fakeFetch';
import { groundingTally } from '@/ai/grounding';
import { readAccount } from '@/ai/mentor';
import { MENTOR_MODEL, PRESETS } from '@/ai/providers';
import { ITEMS_SCHEMA } from '@/ai/schema';
import type { CompletionRequest, ProviderConfig } from '@/ai/types';
import { NotesSwitch } from '@/components/ai/NotesToggle';
import { UiLanguageOverride } from '@/i18n/language';
import { NOTES_SETTINGS, notesClient, notesHintsDeps, notesOffered, notesWanted } from './grounding';
import type { MentorState } from './mentorAccount';
import { appSettings, createSettingsStore } from './store';

/** k-0812 (u-3mwo): "Use my notes", the teacher's own switch over k-0806's notes grounding. */

const BASE = PRESETS.mentor.baseUrl.replace(/\/+$/, '');
const allowed: ProviderConfig = { provider: 'mentor', apiKey: 'dsm_token', model: MENTOR_MODEL, baseUrl: PRESETS.mentor.baseUrl, grounding: true };
const notGrounding: ProviderConfig = { ...allowed, grounding: undefined };
const ASK = { query: 'Write an MC on price elasticity', keyPoints: ['C.ped'] };
const req = (): CompletionRequest => ({
  system: 'S',
  turns: [{ role: 'user', content: 'hi' }],
  schema: ITEMS_SCHEMA,
  maxOutputTokens: 100,
  feature: 'rewrite',
  requestKey: 'k0812-test-key',
  signal: new AbortController().signal,
});
const answer = () => ({
  status: 200,
  body: {
    response: { candidates: [{ content: { parts: [{ text: '{"items":[]}' }] }, finishReason: 'STOP' }] },
    mentor: { requestId: 'r1', model: 'gemini-4-hydrogen', charged: 3, balance: 100, estimated: false, grounding: { status: 'used', passages: 2 } },
  },
});
const account = (grounding?: unknown) => readAccount({ status: 'on', balance: 10, ...(grounding === undefined ? {} : { grounding: { status: grounding } }) }, BASE);
const signedIn = (grounding?: unknown): MentorState => ({ kind: 'signedIn', account: account(grounding), loading: false });

beforeEach(() => {
  clearDialectCache();
  appSettings.reset(NOTES_SETTINGS);
});
afterEach(() => appSettings.reset(NOTES_SETTINGS));

describe('the setting', () => {
  it('on by default; off is stored under econgen.settings.notes; anything unreadable reads as on', () => {
    expect(notesWanted()).toBe(true);
    const items = new Map<string, string>();
    const storage = { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v), removeItem: (k: string) => void items.delete(k) };
    const store = createSettingsStore(() => storage, { desktop: false });
    expect(store.read(NOTES_SETTINGS).useMyNotes).toBe(true);
    store.write(NOTES_SETTINGS, { useMyNotes: false });
    expect(JSON.parse(items.get('econgen.settings.notes')!)).toEqual({ v: 1, useMyNotes: false });
    expect(createSettingsStore(() => storage, { desktop: false }).read(NOTES_SETTINGS).useMyNotes).toBe(false);
    items.set('econgen.settings.notes', JSON.stringify({ v: 1, useMyNotes: 'nope' }));
    expect(createSettingsStore(() => storage, { desktop: false }).read(NOTES_SETTINGS).useMyNotes).toBe(true);
  });
});

describe('offered only when /ai/credits offers grounding to the account in use', () => {
  it('shown: the DSEcon Mentor account with grounding "on"', () => {
    expect(notesOffered('mentor', signedIn('on'))).toBe(true);
  });

  it('hidden: desktop_only, no grounding, junk, the account not read yet, signed out, linking, an own key', () => {
    expect(notesOffered('mentor', signedIn('desktop_only'))).toBe(false);
    expect(notesOffered('mentor', signedIn())).toBe(false);
    expect(notesOffered('mentor', signedIn('yes'))).toBe(false);
    expect(notesOffered('mentor', { kind: 'signedIn', account: null, loading: true })).toBe(false);
    expect(notesOffered('mentor', { kind: 'signedOut' })).toBe(false);
    expect(notesOffered('mentor', { kind: 'linking', code: null, verifyUrl: null })).toBe(false);
    expect(notesOffered('gemini', signedIn('on'))).toBe(false);
  });

  it('not offered renders nothing at all (no dead switch), on or off', () => {
    for (const on of [true, false]) expect(renderToStaticMarkup(<NotesSwitch offered={false} on={on} onChange={() => undefined} />)).toBe('');
  });

  it('offered: a labelled switch in English and 中文, its state on the box', () => {
    const en = renderToStaticMarkup(<NotesSwitch offered on onChange={() => undefined} />);
    expect(en).toContain('role="switch"');
    expect(en).toContain('checked=""');
    expect(en).toContain('Use my notes');
    expect(en).toContain('data-notes-toggle="on"');
    expect(en).toContain('data-print-hide');
    const zh = renderToStaticMarkup(
      <UiLanguageOverride.Provider value="zh-HK">
        <NotesSwitch offered on={false} onChange={() => undefined} />
      </UiLanguageOverride.Provider>,
    );
    expect(zh).toContain('使用我的筆記');
    expect(zh).toContain('筆記只留在 Mentor');
    expect(zh).toContain('data-notes-toggle="off"');
    expect(zh).not.toContain('checked=""');
  });
});

describe('notesClient: off sends no grounding, byte for byte as before', () => {
  it('on (the default): the request carries { query, keyPoints } and the receipt is seen', async () => {
    const { fetch, calls } = fakeFetch([answer()]);
    const tally = groundingTally();
    await notesClient(createClient(allowed, instantDeps(fetch).deps), ASK, tally.seen).complete(req());
    expect(calls[0].json).toMatchObject({ grounding: { query: ASK.query, keyPoints: ['C.ped'] } });
    expect(tally.passages()).toBe(2);
  });

  it('off, on an account that may ground: the body is exactly the body of a client that never grounded', async () => {
    const before = fakeFetch([answer()]);
    await createClient(notGrounding, instantDeps(before.fetch).deps).complete(req());
    appSettings.write(NOTES_SETTINGS, { useMyNotes: false });
    const off = fakeFetch([answer()]);
    const tally = groundingTally();
    const client = createClient(allowed, instantDeps(off.fetch).deps);
    const wrapped = notesClient(client, ASK, tally.seen);
    expect(wrapped).toBe(client);
    await wrapped.complete(req());
    expect(off.calls[0].init.body).toBe(before.calls[0].init.body);
    expect(off.calls[0].json).not.toHaveProperty('grounding');
    expect(tally.passages()).toBe(0);
  });

  it('read when the action starts: switching back on grounds the next one', async () => {
    appSettings.write(NOTES_SETTINGS, { useMyNotes: false });
    const { fetch, calls } = fakeFetch([answer(), answer()]);
    const client = createClient(allowed, instantDeps(fetch).deps);
    await notesClient(client, ASK, () => undefined).complete(req());
    appSettings.write(NOTES_SETTINGS, { useMyNotes: true });
    await notesClient(client, ASK, () => undefined).complete(req());
    expect(calls[0].json).not.toHaveProperty('grounding');
    expect(calls[1].json).toHaveProperty('grounding');
  });
});

describe('notesHintsDeps: coverage and Tag topics lose ground() when off (u-c6fd)', () => {
  it('on: the very same deps; off: the same client without ground(), everything else kept', async () => {
    const { fetch, calls } = fakeFetch([answer()]);
    const deps = { client: createClient(allowed, instantDeps(fetch).deps), model: 'm' };
    expect(deps.client.ground).toBeTypeOf('function');
    expect(notesHintsDeps(deps)).toBe(deps);
    appSettings.write(NOTES_SETTINGS, { useMyNotes: false });
    const off = notesHintsDeps(deps);
    expect(off.client).not.toHaveProperty('ground');
    expect(off.model).toBe('m');
    expect(deps.client.ground).toBeTypeOf('function');
    await off.client.complete(req());
    expect(calls).toHaveLength(1);
  });

  it('a client that cannot ground anyway is left as it is', () => {
    appSettings.write(NOTES_SETTINGS, { useMyNotes: false });
    const deps = { client: createClient(notGrounding) };
    expect(notesHintsDeps(deps)).toBe(deps);
  });
});
