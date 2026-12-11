import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createMentorRelay } from '@/ai/mentor';
import { createVaultApi, type ConfirmStart } from '@/encryptedCloud/api';
import { fakeVaultServer } from '@/encryptedCloud/fakeVaultServer';
import type { NetFetch, NetRequest } from '@/encryptedCloud/net';
import { checkVault, type CloudDeps } from '@/encryptedCloud/controller';
import { confirmOnWebsite, createVault, unlockVault } from '@/encryptedCloud/setup';
import { encryptedCloudSource, type EncryptedCloudSource } from '@/encryptedCloud/source';
import { memoryStateStore } from '@/encryptedCloud/state';
import { memoryShelf, tsVaultCore, type KeptVault } from '@/encryptedCloud/tsCore';
import { documentKey } from '@/sync/keys';
import { MemoryCloud } from '@/sync/memorySource';
import { computer, edit, library, paper, titles } from '@/sync/testKit';
import pkg from '../package.json';

/**
 * Encrypted cloud, live two-computer run (k-0857, PLAN § 8 phase 4 "Proves it") against Mentor's
 * development Preview and the dev R2 bucket. Never part of `npm test`, and skipped unless
 * `K0857_LIVE` names a stage, because it needs the teacher on Mentor's website:
 *
 *   K0857_LIVE=link   two vault-scope link sign-ins (computers A and B); the teacher taps Allow twice.
 *   K0857_LIVE=dry    the same run against the in-memory fake Mentor (`fakeVaultServer.ts`), no browser:
 *                     rehearse the harness before spending the teacher's time.
 *   K0857_LIVE=run    A creates the vault (the teacher confirms on the website), B joins after two
 *                     wrong passwords, then papers, a forced conflict, a withheld and a swapped
 *                     object, a lost commit answer, and a delete, all through the real sync engine.
 *
 * Each computer is the app's own code (api, setup, source, the sync engine) with the TypeScript
 * vault core (the Rust core's twin, both pinned to the esv1 vectors) in place of the keychain.
 * Every request of A leaves from a real Chromium page whose origin is `http://tauri.localhost`
 * (the Windows app's origin) and every request of B from `http://localhost:3000` (`desktop:dev`),
 * so R2 and Mentor answer the browser's CORS checks exactly as they would the app.
 *
 * A run keeps the vault's password and A's key in `vault.json` beside the tokens, so a rerun resumes
 * without the website; a vault this run holds no key for is Started over first (one more confirmation).
 * Tokens live only in `K0857_DIR` (default `/root/.config/econ-k0857-live`, mode 600).
 * Mentor production is never reached: the origin below is the development Preview's alias.
 */

const STAGE = process.env.K0857_LIVE ?? '';
const ORIGIN = process.env.K0857_MENTOR ?? 'https://dse-mentor-git-development-tinos-projects-1d19fa91.vercel.app';
const API = `${ORIGIN}/api/app/v1`;
const DIR = process.env.K0857_DIR ?? '/root/.config/econ-k0857-live';
const TOKENS = `${DIR}/tokens.json`;
const LOG = `${DIR}/log.txt`;

if (/dseconmentor\.com/.test(ORIGIN)) throw new Error('Not against Mentor production.');

function say(line: string): void {
  const stamped = `${new Date().toISOString().slice(11, 19)} ${line}`;
  console.log(stamped);
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  writeFileSync(LOG, `${stamped}\n`, { flag: 'a' });
}

type Tokens = Partial<Record<'A' | 'B', string>>;
const readTokens = (): Tokens => (existsSync(TOKENS) ? JSON.parse(readFileSync(TOKENS, 'utf8')) : {});
function saveTokens(t: Tokens): void {
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  writeFileSync(TOKENS, JSON.stringify(t), { mode: 0o600 });
  chmodSync(TOKENS, 0o600);
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// ── Stage link ────────────────────────────────────────────────────────────

describe.skipIf(STAGE !== 'link')('Encrypted cloud live: link sign-ins (k-0857)', () => {
  it('signs computers A and B in with the vault scope', async () => {
    const relay = createMentorRelay({ relayBase: `${API}/ai` });
    const signal = new AbortController().signal;
    const tokens = readTokens();
    const wanted = (['A', 'B'] as const).filter((n) => !tokens[n]);
    const starts = await Promise.all(
      wanted.map(async (name) => {
        const start = await relay.startLink(
          { platform: 'desktop', deviceLabel: `Econ Studio live test ${name}`, appVersion: pkg.version, scopes: ['vault'] },
          signal,
        );
        say(`LINK ${name} code ${start.code} → ${start.verifyUrl}`);
        return { name, start };
      }),
    );
    await Promise.all(
      starts.map(async ({ name, start }) => {
        while (Date.now() < start.expiresAt) {
          await sleep(start.intervalMs);
          const poll = await relay.pollLink(start.pollToken, signal);
          if (poll.status === 'pending') {
            if (poll.retryAfterMs) await sleep(poll.retryAfterMs);
            continue;
          }
          if (poll.status === 'approved') {
            saveTokens({ ...readTokens(), [name]: poll.token });
            say(`LINK ${name} approved`);
          } else {
            say(`LINK ${name} ${poll.status}`);
          }
          return;
        }
        say(`LINK ${name} expired`);
      }),
    );
    const done = readTokens();
    expect(Boolean(done.A && done.B)).toBe(true);
  }, 20 * 60_000);
});

// ── Stage run (and its rehearsal, dry) ─────────────────────────────────────

type Cut = (url: string, req: NetRequest) => 'withhold' | 'swap' | 'drop-answer' | null;

const isR2 = (url: string) => {
  const u = new URL(url);
  return u.host.endsWith('r2.cloudflarestorage.com') || u.origin === 'https://r2.test';
};
// R2 keys end in <objectId>/<revision> (Mentor docs/VAULT.md § 1: vault/<userId>/<vaultRef>/<objectId>/<revision>).
const objectIdOf = (url: string) => (isR2(url) ? new URL(url).pathname.match(/\/([0-9a-f]{64})\//)?.[1] : undefined);

/** A real Chrome page at `origin`: every request of one computer leaves from it, under the browser's CORS rules. */
async function browserTransport(origin: string): Promise<{ send: NetFetch; close(): Promise<void> }> {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage();
  await page.route(`${origin}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>door</title>' }));
  await page.goto(`${origin}/`);
  if ((await page.evaluate(() => location.origin)) !== origin) throw new Error(`page origin is not ${origin}`);
  const send: NetFetch = async (url, req) => {
    const body = req.body === undefined ? null : typeof req.body === 'string' ? { text: req.body } : { b64: Buffer.from(req.body).toString('base64') };
    const out = await page.evaluate(
      async ({ url, method, headers, body }: { url: string; method: string; headers: Record<string, string>; body: { text: string } | { b64: string } | null }) => {
        try {
          // As net.ts browserFetch: headers a browser refuses from script are left to it.
          const drop = new Set(['content-length', 'host', 'connection']);
          const h: Record<string, string> = {};
          for (const [k, v] of Object.entries(headers)) if (!drop.has(k.toLowerCase())) h[k] = v;
          const payload = body === null ? undefined : 'text' in body ? body.text : Uint8Array.from(atob(body.b64), (c) => c.charCodeAt(0));
          const res = await fetch(url, { method, headers: h, body: payload, credentials: 'omit', redirect: 'error', cache: 'no-store' });
          const buf = new Uint8Array(await res.arrayBuffer());
          let s = '';
          for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
          return { ok: true as const, status: res.status, headers: Object.fromEntries(res.headers.entries()), b64: btoa(s) };
        } catch (e) {
          return { ok: false as const, error: String(e) };
        }
      },
      { url, method: req.method, headers: req.headers, body },
    );
    if (!out.ok) throw new TypeError(`browser refused: ${out.error}`);
    const bytes: Uint8Array<ArrayBuffer> = new Uint8Array(Buffer.from(out.b64, 'base64'));
    return { status: out.status, header: (n) => out.headers[n.toLowerCase()] ?? null, text: async () => new TextDecoder().decode(bytes), bytes: async () => bytes };
  };
  return { send, close: () => browser.close() };
}

/** Logs every request and lets the test withhold, swap or drop one answer, as Mentor or the line might. */
function cutDoor(inner: NetFetch, log: string[], cut?: Cut): NetFetch {
  return async (url, req) => {
    const what = cut?.(url, req) ?? null;
    const where = isR2(url) ? 'r2' : new URL(url).pathname.replace('/api/app/v1', '');
    if (what === 'withhold') {
      log.push(`${req.method} ${where} → 404 (withheld by the test)`);
      return { status: 404, header: () => null, text: async () => '', bytes: async () => new Uint8Array(0) };
    }
    let res;
    try {
      res = await inner(url, req);
    } catch (error) {
      log.push(`${req.method} ${where} → ${String(error)}`);
      throw error;
    }
    log.push(`${req.method} ${where} → ${res.status}${what ? ` (${what} by the test)` : ''}`);
    if (what === 'drop-answer') throw new TypeError('connection reset (answer dropped by the test)');
    if (what === 'swap') {
      const n = (await res.bytes()).length || 400;
      const other = new Uint8Array(n);
      return { status: res.status, header: (h) => res.header(h), text: async () => '', bytes: async () => other };
    }
    return res;
  };
}

interface Saved {
  password: string;
  kept: KeptVault;
}
const VAULT_FILE = `${DIR}/vault.json`;

describe.skipIf(STAGE !== 'run' && STAGE !== 'dry')(`Encrypted cloud ${STAGE === 'dry' ? 'rehearsal (fake Mentor)' : 'live'}: two computers (k-0857)`, () => {
  it('runs the phase 4 checks', async () => {
    const dry = STAGE === 'dry';
    const server = dry ? fakeVaultServer() : null;
    const api = server?.api ?? API;
    const tokens: Tokens = dry ? { A: 'token-A', B: 'token-B' } : readTokens();
    if (!tokens.A || !tokens.B) throw new Error('Run K0857_LIVE=link first.');
    let saved: Saved | null = !dry && existsSync(VAULT_FILE) ? JSON.parse(readFileSync(VAULT_FILE, 'utf8')) : null;
    const keep = (s: Saved) => {
      saved = s;
      if (!dry) writeFileSync(VAULT_FILE, JSON.stringify(s), { mode: 0o600 });
    };

    const plan: { withhold?: string; swap?: string; dropCommitAnswer?: boolean } = {};
    const cutB: Cut = (url, req) => {
      const id = objectIdOf(url);
      if (req.method === 'GET' && id && id === plan.withhold) return 'withhold';
      if (req.method === 'GET' && id && id === plan.swap) return 'swap';
      if (plan.dropCommitAnswer && req.method === 'POST' && url.endsWith('/vault/index/commit')) {
        plan.dropCommitAnswer = false;
        return 'drop-answer';
      }
      return null;
    };
    const transports: { close(): Promise<void> }[] = [];
    const logs: Record<'A' | 'B', string[]> = { A: [], B: [] };
    const sends: Partial<Record<'A' | 'B', NetFetch>> = {};
    async function transport(name: 'A' | 'B'): Promise<NetFetch> {
      if (sends[name]) return sends[name]!;
      if (server) return (sends[name] = server.fetchFor(tokens[name]!));
      const t = await browserTransport(name === 'A' ? 'http://tauri.localhost' : 'http://localhost:3000');
      transports.push(t);
      return (sends[name] = t.send);
    }
    async function machineFor(name: 'A' | 'B', kept: KeptVault | null) {
      const core = tsVaultCore(kept ? { shelf: memoryShelf(kept) } : {});
      const send = cutDoor(await transport(name), logs[name], name === 'B' ? cutB : undefined);
      const vaultApi = createVaultApi({ api, token: async () => tokens[name]!, core, send });
      const deps: CloudDeps = { core, api: vaultApi, deviceName: () => `Live test ${name}` };
      return { name, core, api: vaultApi, deps, state: memoryStateStore() };
    }

    try {
      if (server && process.env.K0857_DRY_STALE) {
        // Rehearses the Start-over path: a vault made by a run that then lost its key.
        const lostCore = tsVaultCore();
        const lostApi = createVaultApi({ api, token: async () => tokens.A!, core: lostCore, send: server.fetchFor(tokens.A!) });
        const ok = await confirmOnWebsite({ api: lostApi, core: lostCore, state: memoryStateStore() }, 'create', () => {});
        if (ok.status === 'approved') await createVault({ api: lostApi, core: lostCore, state: memoryStateStore() }, { password: 'lost', deviceName: 'lost', confirm: ok.token });
      }

      // 1. A: the vault, made after a website confirmation, or the one an earlier run left.
      let a = await machineFor('A', saved?.kept ?? null);
      let check = await checkVault(a.deps);
      say(`A checkVault: ${check}${saved ? ' (a saved key from an earlier run)' : ''}`);
      const setupA = () => ({ api: a.api, core: a.core, state: a.state });
      const showCode = (start: ConfirmStart) => say(`CONFIRM ${start.code} → ${start.url} (until ${start.expiresAt})`);
      if (check === 'exists' && !saved) {
        // An earlier run made a vault and lost its key: Start over (confirmed on the website), then create.
        say('A: a vault exists whose key this run does not hold → Start over first');
        const deleteConfirm = await confirmOnWebsite(setupA(), 'delete', showCode, { timeoutMs: 15 * 60_000 });
        say(`A delete confirm: ${deleteConfirm.status}`);
        expect(deleteConfirm.status).toBe('approved');
        if (deleteConfirm.status !== 'approved') return;
        await a.api.deleteVault(deleteConfirm.token, false);
        check = await checkVault(a.deps);
        say(`A after Start over: ${check}`);
      }
      if (check === 'exists' && saved) {
        say('A: resumes with the saved key');
      } else {
        expect(check).toBe('none');
        if (saved) a = await machineFor('A', null);
        const password = process.env.K0857_PASSWORD ?? `live-${crypto.randomUUID()}-經濟`;
        const confirm = await confirmOnWebsite(setupA(), 'create', showCode, { timeoutMs: 15 * 60_000 });
        say(`A create confirm: ${confirm.status}`);
        expect(confirm.status).toBe('approved');
        if (confirm.status !== 'approved') return;
        const made = await createVault(setupA(), { password, deviceName: 'Live test A', confirm: confirm.token });
        say(`A create: ${JSON.stringify(made)}`);
        expect(made.status).toBe('created');
        keep({ password, kept: a.core.held()! });
        expect(await checkVault(a.deps)).toBe('exists');
      }
      const password = saved!.password;

      // 2. B: wrong passwords (tries left said plainly, nothing kept), then the right one.
      const b = await machineFor('B', null);
      const setupB = { api: b.api, core: b.core, state: b.state };
      for (const wrong of ['not the password', 'Not The Password 2'].slice(0, Number(process.env.K0857_WRONG ?? 2))) {
        const out = await unlockVault(setupB, { password: wrong, deviceName: 'Live test B' });
        say(`B wrong password: ${JSON.stringify(out)}`);
        expect(out.status).toBe('wrong');
        expect((await b.core.status()).kept).toBe(false);
      }
      const joined = await unlockVault(setupB, { password, deviceName: 'Live test B' });
      say(`B unlock: ${JSON.stringify(joined)}`);
      expect(joined.status).toBe('unlocked');
      const computers = (await b.api.getVault()).devices.filter((d) => !d.removed).length;
      say(`computers on the vault: ${computers}`);
      expect(computers).toBeGreaterThanOrEqual(2);

      const machine = (c: Awaited<ReturnType<typeof machineFor>>) => {
        const source: EncryptedCloudSource = encryptedCloudSource({ api: c.api, core: c.core, state: c.state, base: { clear: async () => {} }, deviceName: c.deps.deviceName });
        return { ...computer(new MemoryCloud(), c.name, undefined, () => source), source };
      };
      const A = machine(a);
      const B = machine(b);
      // Papers an earlier run left on the vault come down first; the checks below look only at their own.
      await A.sync();
      await B.sync();
      const has = async (c: typeof A, row: string) => (await library(c)).includes(row);
      const count = async (c: typeof A, title: string) => (await titles(c)).live.filter((t) => t === title).length;
      const tag = Date.now().toString(36);

      // 3. A paper on A reaches B; R2 holds only sealed bytes.
      const doc = paper(`Secret-${tag} 保密`);
      await A.store.save(doc);
      const up = await A.sync();
      say(`A sync: ${up.status}, uploaded ${up.counts.uploaded}`);
      expect(up.counts.uploaded).toBe(1);
      const down = await B.sync();
      say(`B sync: ${down.status}, downloaded ${down.counts.downloaded}`);
      expect(await has(B, `live ${doc.id} Secret-${tag} 保密`)).toBe(true);
      const objectId = await a.core.objectId(documentKey(doc.id, 'live'));
      const stored = new TextDecoder().decode((await a.api.getBlob((await a.api.objectLink(objectId)).url))!);
      expect(stored).not.toContain(`Secret-${tag}`);
      expect(stored).not.toContain(doc.id);
      say('R2 copy of the paper: neither its title nor its id in the bytes');

      // 4. An edit on A reaches B; a run with nothing new uploads nothing.
      await edit(A, doc.id, `EditedOnA-${tag}`);
      expect((await A.sync()).counts.uploaded).toBe(1);
      expect((await B.sync()).counts.downloaded).toBe(1);
      expect(await count(B, `EditedOnA-${tag}`)).toBe(1);
      expect((await A.sync()).counts.uploaded).toBe(0);
      say('edit on A reaches B; a quiet run uploads 0');

      // 5. Forced conflict: both edit the same paper; both computers keep both versions.
      await edit(A, doc.id, `FromA-${tag}`);
      await edit(B, doc.id, `FromB-${tag}`);
      expect((await A.sync()).counts.uploaded).toBe(1);
      const clash = await B.sync();
      say(`forced conflict: B saw ${clash.conflicts.length} conflict(s)`);
      expect(clash.conflicts).toHaveLength(1);
      await A.sync();
      await B.sync();
      for (const c of [A, B]) {
        expect(await count(c, `FromA-${tag}`)).toBe(1);
        expect(await count(c, `FromB-${tag}`)).toBe(1);
      }
      say('forced conflict: both computers keep FromA and FromB');

      // 6. A withheld paper: B holds it as unreadable and never trashes it; A keeps it; served later, it arrives.
      const held = paper(`Withheld-${tag}`);
      await A.store.save(held);
      await A.sync();
      plan.withhold = await a.core.objectId(documentKey(held.id, 'live'));
      const w = await B.sync();
      say(`withheld: B run ${w.status}, held ${JSON.stringify(w.held.map((h) => h.reason))}`);
      expect(w.status).toBe('ok');
      expect(w.held.map((h) => h.reason)).toContain('unreadable');
      expect(await count(B, `Withheld-${tag}`)).toBe(0);
      expect((await titles(B)).trash).not.toContain(`Withheld-${tag}`);
      await A.sync();
      expect(await has(A, `live ${held.id} Withheld-${tag}`)).toBe(true);
      plan.withhold = undefined;
      expect((await B.sync()).counts.downloaded).toBe(1);
      expect(await has(B, `live ${held.id} Withheld-${tag}`)).toBe(true);
      say('withheld: arrives on B once served; A never lost it');

      // 7. A paper served with other bytes: unreadable, not opened.
      const swapped = paper(`Swapped-${tag}`);
      await A.store.save(swapped);
      await A.sync();
      plan.swap = await a.core.objectId(documentKey(swapped.id, 'live'));
      const s = await B.sync();
      say(`swapped bytes: B held ${JSON.stringify(s.held.map((h) => h.reason))}`);
      expect(s.held.map((h) => h.reason)).toContain('unreadable');
      expect(await count(B, `Swapped-${tag}`)).toBe(0);
      plan.swap = undefined;
      expect((await B.sync()).counts.downloaded).toBe(1);
      say('swapped bytes: refused, then the real paper arrives');

      // 8. A commit whose answer is lost: recognised as B's own on the next read, no duplicate.
      const lost = paper(`LostAnswer-${tag}`);
      await B.store.save(lost);
      plan.dropCommitAnswer = true;
      const dropped = await B.sync();
      say(`lost commit answer: B run ${dropped.status} ${dropped.reason ?? ''}`);
      const again = await B.sync();
      say(`lost commit answer: next run ${again.status}, uploaded ${again.counts.uploaded}`);
      await A.sync();
      expect(await count(A, `LostAnswer-${tag}`)).toBe(1);
      expect(await count(B, `LostAnswer-${tag}`)).toBe(1);
      say('lost commit answer: one copy on each computer');

      // 9. A delete on A reaches B as Trash, never as gone.
      await A.store.trash(held.id);
      await A.sync();
      await B.sync();
      expect(await has(B, `trash ${held.id} Withheld-${tag}`)).toBe(true);
      say('delete on A arrives on B as Trash');

      const info = await a.api.getVault();
      say(`vault: revision ${info.indexRevision}, ${info.devices.filter((d) => !d.removed).length} computers, ${info.usage.bytes} bytes in ${info.usage.objects} objects`);
      say('ALL PASSED');
    } finally {
      say(`A requests:\n  ${logs.A.join('\n  ')}`);
      say(`B requests:\n  ${logs.B.join('\n  ')}`);
      for (const t of transports) await t.close();
    }
  }, 40 * 60_000);
});
