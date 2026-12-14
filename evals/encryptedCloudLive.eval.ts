import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createMentorRelay } from '@/ai/mentor';
import { createVaultApi, type ConfirmStart } from '@/encryptedCloud/api';
import { fakeVaultServer } from '@/encryptedCloud/fakeVaultServer';
import type { NetFetch, NetRequest } from '@/encryptedCloud/net';
import { checkVault, type CloudDeps } from '@/encryptedCloud/controller';
import {
  changeKey,
  changePassword,
  checkRecords,
  checkRemember,
  forgotPassword,
  newBackupCode,
  overview,
  rememberDue,
  removeComputer,
  startOver,
  unlockAgain,
  type CloudOverview,
  type ManageDeps,
  type RememberStore,
  type VaultMemo,
} from '@/encryptedCloud/manage';
import { confirmOnWebsite, createVault, unlockVault, unlockVaultByCode } from '@/encryptedCloud/setup';
import { approveComputer, joinByApproval } from '@/encryptedCloud/pairing';
import { encryptedCloudSource, type EncryptedCloudSource } from '@/encryptedCloud/source';
import { memoryStateStore, type KeptState, type VaultStateStore } from '@/encryptedCloud/state';
import { memoryShelf, tsVaultCore, type KeptVault, type KeyShelf } from '@/encryptedCloud/tsCore';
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

type Tokens = Partial<Record<'A' | 'B' | 'C', string>>;
const readTokens = (): Tokens => (existsSync(TOKENS) ? JSON.parse(readFileSync(TOKENS, 'utf8')) : {});
function saveTokens(t: Tokens): void {
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  writeFileSync(TOKENS, JSON.stringify(t), { mode: 0o600 });
  chmodSync(TOKENS, 0o600);
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// ── Stage link ────────────────────────────────────────────────────────────

/** Vault-scope link sign-ins for the computers that have no token yet; the teacher taps Allow once for each. */
async function linkSignIns(names: readonly ('A' | 'B' | 'C')[]): Promise<Tokens> {
  const relay = createMentorRelay({ relayBase: `${API}/ai` });
  const signal = new AbortController().signal;
  const tokens = readTokens();
  const wanted = names.filter((n) => !tokens[n]);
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
  return readTokens();
}

describe.skipIf(STAGE !== 'link')('Encrypted cloud live: link sign-ins (k-0857)', () => {
  it('signs computers A and B in with the vault scope', async () => {
    const done = await linkSignIns(['A', 'B']);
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

// ── Phase 5 (k-0858): computers, passwords, backup code, full key change, start over ────────────

/**
 * Encrypted cloud phase 5, live (k-0858, PLAN § 4 / § 8 row 5; esv1 § 11) on the vault the k-0857 run
 * left, whose key for A is in `vault.json`. Skipped unless `K0858_LIVE` names a stage:
 *
 *   K0858_LIVE=link   a vault-scope sign-in for computer C (A and B kept theirs): one Allow on the website.
 *                     The run stage asks for it itself when C has none.
 *   K0858_LIVE=dry    the whole run against the fake Mentor, no browser and no website.
 *   K0858_LIVE=run    computers A (holds the key), B (joins by password) and C (joins by the backup code):
 *                     computers list, backup code (type-back), change password, the 30-day check, forgot
 *                     password (C's new password after the code: website confirmation 1), a full key change
 *                     after a leak (confirmation 2) with B moving over by password and C by the new code,
 *                     remove C, then Start over (confirmation 3).
 *                     The rehearsal also stops itself after two steps (`K0858_DRY_STOPS`) and resumes from the record.
 *
 * Every step is written to `phase5.json` (mode 600, beside the tokens) as it finishes, with the passwords
 * (all chosen before the first step), the backup codes and each computer's key as the core keeps it, so a
 * stopped run resumes at the step it stopped in and never asks for a confirmation a finished step used.
 * Codes are made only when the step that needs one starts. Reseal (Mentor docs/VAULT.md § 13) is not here:
 * simulating a lost VAULT_SEAL_KEY needs Mentor's secret or its database, so it stays with the fake (manage.test.ts).
 */

const STAGE5 = process.env.K0858_LIVE ?? '';
const PHASE5_FILE = `${DIR}/phase5.json`;
const DAY = 24 * 60 * 60 * 1000;

type Name = 'A' | 'B' | 'C';
interface Phase5 {
  /** The vault this record belongs to: a record for another vault is never resumed. */
  vaultId: string;
  startGeneration: number;
  tag: string;
  passwords: { start: string; changed: string; forgot: string; rekeyed: string };
  /** The backup code printed on A, then the one the key change made. */
  code: string | null;
  rekeyCode: string | null;
  kept: Partial<Record<Name, KeptVault | null>>;
  /** Each computer's index state (§ 8.5), as the app keeps it on disk: without it a resumed computer is a new one. */
  state: Partial<Record<Name, KeptState | null>>;
  memo: Partial<Record<Name, Record<string, VaultMemo>>>;
  devices: Partial<Record<Name, string>>;
  done: string[];
}

describe.skipIf(STAGE5 !== 'link')('Encrypted cloud live: sign-in for computer C (k-0858)', () => {
  it('signs computer C in with the vault scope', async () => {
    const done = await linkSignIns(['A', 'B', 'C']);
    expect(Boolean(done.A && done.B && done.C)).toBe(true);
  }, 20 * 60_000);
});

describe.skipIf(STAGE5 !== 'run' && STAGE5 !== 'dry')(`Encrypted cloud phase 5 ${STAGE5 === 'dry' ? 'rehearsal (fake Mentor)' : 'live'} (k-0858)`, () => {
  it('runs the phase 5 checks', async () => {
    const dry = STAGE5 === 'dry';
    const server = dry ? fakeVaultServer() : null;
    const api = server?.api ?? API;
    let tokens: Tokens = dry ? { A: 'token-A', B: 'token-B', C: 'token-C' } : readTokens();
    // C needs its own sign-in: removing C revokes every sign-in it used (Mentor ops.ts removeDevice), so it can't borrow B's.
    if (!dry && tokens.A && tokens.B && !tokens.C) tokens = await linkSignIns(['C']);
    if (!tokens.A || !tokens.B || !tokens.C) throw new Error('No sign-in for every computer: run K0857_LIVE=link (A, B) or K0858_LIVE=link (C).');
    const showCode = (start: ConfirmStart) => say(`CONFIRM ${start.code} → ${start.url} (until ${start.expiresAt})`);
    const newPassword = (role: string) => `p5-${role}-${crypto.randomUUID()}-經濟`;

    // A's key: the k-0857 run's (or, in the rehearsal, a vault made on the fake at once).
    let start: { password: string; kept: KeptVault };
    if (dry) {
      const core = tsVaultCore();
      const vaultApi = createVaultApi({ api, token: async () => tokens.A!, core, send: server!.fetchFor(tokens.A!) });
      const setup = { api: vaultApi, core, state: memoryStateStore() };
      const ok = await confirmOnWebsite(setup, 'create', () => {});
      if (ok.status !== 'approved') throw new Error('fake create not approved');
      const password = newPassword('start');
      expect((await createVault(setup, { password, deviceName: 'Live test A', confirm: ok.token })).status).toBe('created');
      start = { password, kept: core.held()! };
    } else {
      if (!existsSync(VAULT_FILE)) throw new Error('No vault.json: run the k-0857 stage first.');
      start = JSON.parse(readFileSync(VAULT_FILE, 'utf8')) as Saved;
    }

    // The record of this run, written at every step (never in the rehearsal).
    const fresh = (): Phase5 => ({
      vaultId: start.kept.vaultId,
      startGeneration: start.kept.generation,
      tag: Date.now().toString(36),
      passwords: { start: start.password, changed: newPassword('changed'), forgot: newPassword('forgot'), rekeyed: newPassword('rekeyed') },
      code: null,
      rekeyCode: null,
      kept: { A: start.kept },
      state: {},
      memo: {},
      devices: { A: start.kept.deviceId },
      done: [],
    });
    let run: Phase5 = !dry && existsSync(PHASE5_FILE) ? JSON.parse(readFileSync(PHASE5_FILE, 'utf8')) : fresh();
    if (run.vaultId !== start.kept.vaultId) throw new Error(`phase5.json is for vault ${run.vaultId}, vault.json for ${start.kept.vaultId}: move one aside.`);
    const save = () => {
      if (dry) return;
      mkdirSync(DIR, { recursive: true, mode: 0o700 });
      writeFileSync(PHASE5_FILE, JSON.stringify(run, null, 1), { mode: 0o600 });
      chmodSync(PHASE5_FILE, 0o600);
    };
    save();
    say(`P5 ${run.done.length ? `resumes after: ${run.done.join(', ')}` : 'starts'} (vault ${run.vaultId}, tag ${run.tag})`);
    class Stopped extends Error {}
    let confirmations = 0;

    /** One sitting: fresh computers (their keys and index states from the record), every step not yet done. */
    async function pass(stopAfter: string | null): Promise<void> {
      const P = run.passwords;
      const logs: Record<Name, string[]> = { A: [], B: [], C: [] };
      const transports: { close(): Promise<void> }[] = [];
      // Each computer: its own Chrome page (CORS as the app), its key on the run record, its own sync.
      async function computerFor(name: Name) {
        let send: NetFetch;
        if (server) send = server.fetchFor(tokens[name]!);
        else {
          const t = await browserTransport(name === 'B' ? 'http://localhost:3000' : 'http://tauri.localhost');
          transports.push(t);
          send = t.send;
        }
        const shelf: KeyShelf = {
          get: () => run.kept[name] ?? null,
          set: (kept) => {
            run.kept[name] = kept;
            save();
          },
        };
        const remember: RememberStore = {
          load: (vaultId) => run.memo[name]?.[vaultId] ?? { checkedAt: null, off: false, rekey: null },
          save: (vaultId, memo) => {
            run.memo[name] = { ...(run.memo[name] ?? {}), [vaultId]: memo };
            save();
          },
        };
        const state: VaultStateStore = {
          load: async () => structuredClone(run.state[name] ?? null),
          save: async (next) => {
            run.state[name] = structuredClone(next);
            save();
          },
          clear: async () => {
            run.state[name] = null;
            save();
          },
        };
        const core = tsVaultCore({ shelf });
        const vaultApi = createVaultApi({ api, token: async () => tokens[name]!, core, send: cutDoor(send, logs[name]) });
        const deviceName = () => `P5 ${name}`;
        const setup = { api: vaultApi, core, state };
        // Made on first use, once this computer holds a key (as the app makes its source after setup).
        let made: { source: EncryptedCloudSource; kit: ReturnType<typeof computer> } | null = null;
        const live = () => {
          if (!made) {
            const source = encryptedCloudSource({ api: vaultApi, core, state, base: { clear: async () => {} }, deviceName });
            made = { source, kit: computer(new MemoryCloud(), name, undefined, () => source) };
          }
          return made;
        };
        const deps: ManageDeps = {
          api: vaultApi,
          core,
          source: () => live().source,
          hold: (work) => work(),
          confirm: async (action) => {
            confirmations += 1;
            const out = await confirmOnWebsite(setup, action, showCode, { timeoutMs: 15 * 60_000 });
            say(`${name} ${action} confirmation: ${out.status}`);
            return out.status === 'approved' ? out.token : null;
          },
          remember,
          deviceName,
        };
        return { name, core, api: vaultApi, setup, deps, kit: () => live().kit, cloud: { core, api: vaultApi, deviceName } as CloudDeps };
      }

      async function step(id: string, work: () => Promise<void>) {
        if (run.done.includes(id)) return say(`P5 · ${id}: done in an earlier run`);
        say(`P5 ▶ ${id}`);
        await work();
        run.done.push(id);
        save();
        say(`P5 ✓ ${id}`);
        if (id === stopAfter) throw new Stopped(id);
      }
      const rows = (o: CloudOverview) =>
        o.computers.map((c) => `${c.name ?? '?'}${c.thisComputer ? ' (here)' : ''}${c.removed ? ' removed' : ''}${c.moved === null ? '' : c.moved ? ' moved' : ' not moved'}`).join(', ');
      const titlesOf = async (c: Awaited<ReturnType<typeof computerFor>>) => (await titles(c.kit())).live;

      try {
        const A = await computerFor('A');
        const B = await computerFor('B');
        const C = await computerFor('C');
        expect(await checkVault(A.cloud)).toBe('exists');
        const atStart = await A.api.getVault();
        say(`P5 vault: generation ${atStart.generation}, ${atStart.devices.filter((d) => !d.removed).length} computers, code ${atStart.hasCode}`);
        if (run.done.length === 0) expect(atStart.generation).toBe(run.startGeneration);
        const before = run.devices.A;
        await A.kit().sync();
        // The k-0857 run kept A's key but not its index state, so A's first sync carries on as a new computer
        // (source.ts, `index_foreign_writer` → a new device id); the old row stays in the list, never moving.
        // A resumed run has the index state on the record, so A stays the computer it was.
        const idA = (await A.core.status()).deviceId ?? undefined;
        if (run.done.length > 0) expect(idA).toBe(before);
        run.devices.A = idA;
        save();

        // 1. The computers list: names open with the key; this computer first.
        await step('list', async () => {
          const list = await overview(A.deps);
          say(`computers: ${rows(list)}`);
          expect(list.computers[0]).toMatchObject({ thisComputer: true, removed: false });
          expect(list.computers[0].name).not.toBeNull();
          expect(list.generation).toBe(run.startGeneration);
        });

        // 2. A backup code: saved only once two groups are typed back; the index names it.
        await step('backup-code', async () => {
          const pending = await newBackupCode(A.deps, () => [1, 5]);
          run.code = pending.code;
          save();
          const g = pending.code.split('-');
          const before = (await A.api.getVault()).hasCode;
          expect(await pending.save([g[1], g[4]])).toBe('mismatch');
          expect((await A.api.getVault()).hasCode).toBe(before);
          expect(await pending.save([g[1].toLowerCase(), ` ${g[5]} `])).toBe('saved');
          expect((await A.api.getVault()).hasCode).toBe(true);
          expect(await checkRecords(A.deps)).toEqual({ password: true, code: true });
          say('backup code: a wrong type-back saves nothing; the right one is saved and the records check out');
        });

        // 3. B joins by the password (a wrong one first: said plainly, nothing kept).
        await step('join-b', async () => {
          if (!(await B.core.status()).kept) {
            const wrong = await unlockVault(B.setup, { password: 'not the password', deviceName: 'P5 B' });
            say(`B wrong password: ${JSON.stringify(wrong)}`);
            expect(wrong.status).toBe('wrong');
            expect((await B.core.status()).kept).toBe(false);
            const joined = await unlockVault(B.setup, { password: P.start, deviceName: 'P5 B' });
            say(`B unlock: ${JSON.stringify(joined)}`);
            expect(joined.status).toBe('unlocked');
          }
          run.devices.B = (await B.core.status()).deviceId ?? undefined;
          save();
          const list = await overview(A.deps);
          say(`computers: ${rows(list)}`);
          expect(list.computers.find((c) => c.deviceId === run.devices.B)).toMatchObject({ name: 'P5 B', removed: false, thisComputer: false });
        });

        // 4. Papers both ways, so the later steps start from computers that sync.
        await B.kit().sync();
        await step('papers', async () => {
          const doc = paper(`P5-${run.tag}-第五階段`);
          await A.kit().store.save(doc);
          expect((await A.kit().sync()).counts.uploaded).toBe(1);
          await B.kit().sync();
          expect(await titlesOf(B)).toContain(`P5-${run.tag}-第五階段`);
          await edit(B.kit(), doc.id, `P5-FromB-${run.tag}`);
          expect((await B.kit().sync()).counts.uploaded).toBe(1);
          await A.kit().sync();
          expect(await titlesOf(A)).toContain(`P5-FromB-${run.tag}`);
          say('a paper from A reaches B, and B\'s edit reaches A');
        });

        // 5. Change the password on A: the current one is checked here; B picks up the new record.
        await step('change-password', async () => {
          if ((await A.core.checkPassword(P.changed)) !== 'ok') {
            expect(await changePassword(A.deps, { current: 'not the current one at all', next: P.changed })).toEqual({ status: 'wrong_current' });
            expect(await changePassword(A.deps, { current: P.start, next: P.start })).toEqual({ status: 'same' });
            expect(await changePassword(A.deps, { current: P.start, next: P.changed })).toEqual({ status: 'changed' });
          }
          expect(await checkRecords(B.deps)).toEqual({ password: true, code: true });
          expect(await B.core.checkPassword(P.changed)).toBe('ok');
          expect(await B.core.checkPassword(P.start)).toBe('wrong');
          expect((await B.kit().sync()).status).toBe('ok');
          say('password changed on A (wrong current and same password refused first); B adopted the new record and syncs on');
        });

        // 6. The 30-day check: on this computer only, nothing sent.
        await step('remember', async () => {
          const sent = logs.A.length;
          expect(await checkRemember(A.deps, 'surely not it')).toBe('wrong');
          expect(await checkRemember(A.deps, P.changed)).toBe('ok');
          expect(await rememberDue(A.deps)).toBe(false);
          expect(await rememberDue({ ...A.deps, now: () => Date.now() + 31 * DAY })).toBe(true);
          expect(logs.A.length).toBe(sent);
          say('30-day check: wrong / ok on this computer, no request sent; due again after 30 days');
        });

        // 7. C joins by the backup code (a typo never leaves C), then sets a new password: Forgot, confirmed on the website.
        await step('join-c-by-code', async () => {
          if (!run.code) throw new Error('No backup code on the run record.');
          if (!(await C.core.status()).kept) {
            const last = run.code.at(-1)!;
            const typo = run.code.slice(0, -1) + (last === '0' ? '1' : '0');
            const sent = logs.C.length;
            expect((await unlockVaultByCode(C.setup, { code: typo, deviceName: 'P5 C' })).status).toBe('mistyped');
            // Only Mentor's settings were read (GET); the proof never left C.
            expect(logs.C.slice(sent).some((l) => l.startsWith('POST /vault/unlock'))).toBe(false);
            const joined = await unlockVaultByCode(C.setup, { code: run.code, deviceName: 'P5 C' });
            say(`C unlock by code: ${JSON.stringify(joined)}`);
            expect(joined.status).toBe('unlocked');
          }
          run.devices.C = (await C.core.status()).deviceId ?? undefined;
          save();
          await checkRecords(A.deps);
          if ((await A.core.checkPassword(P.forgot)) !== 'ok') {
            say('NEXT: website confirmation 1 of 3 (forgot_password: Allow, no code to type)');
            expect(await forgotPassword(C.deps, { next: P.forgot })).toEqual({ status: 'changed' });
          }
          for (const X of [A, B]) {
            expect(await checkRecords(X.deps)).toEqual({ password: true, code: true });
            expect(await X.core.checkPassword(P.forgot)).toBe('ok');
          }
          expect((await C.kit().sync()).status).toBe('ok');
          expect((await titlesOf(C)).length).toBeGreaterThan(0);
          const list = await overview(A.deps);
          say(`computers: ${rows(list)}`);
          expect(list.computers.find((c) => c.deviceId === run.devices.C)).toMatchObject({ name: 'P5 C', removed: false });
          say('C joined by the backup code (a typo caught before sending) and set a new password; A and B adopted it');
        });

        // 8. "My cloud storage password may have leaked": a full key change on A (the same password refused first).
        await step('key-change', async () => {
          const now = await A.api.getVault();
          if (now.generation === run.startGeneration) {
            expect(await changeKey(A.deps, { password: P.forgot, withCode: true })).toEqual({ status: 'same' });
            say('NEXT: website confirmation 2 of 3 (rekey: type the code shown)');
            let last = 0;
            const out = await changeKey(A.deps, {
              password: P.rekeyed,
              withCode: true,
              progress: (done, total) => {
                if (done === total || done - last >= Math.max(1, Math.ceil(total / 4))) say(`key change: ${done}/${total}`);
                last = done;
              },
            });
            say(`key change: ${JSON.stringify({ ...out, code: out.status === 'done' && out.code ? '(new code)' : null })}`);
            expect(out.status).toBe('done');
            if (out.status !== 'done') return;
            run.rekeyCode = out.code;
            save();
            expect(out.generation).toBe(run.startGeneration + 1);
          }
          const after = await A.api.getVault();
          expect(after).toMatchObject({ generation: run.startGeneration + 1, hasCode: true });
          expect(await A.core.checkPassword(P.forgot)).toBe('wrong');
          const doc = paper(`P5-AfterKeyChange-${run.tag}`);
          await A.kit().store.save(doc);
          expect((await A.kit().sync()).counts.uploaded).toBe(1);
          const objectId = await A.core.objectId(documentKey(doc.id, 'live'));
          const stored = new TextDecoder().decode((await A.api.getBlob((await A.api.objectLink(objectId)).url))!);
          expect(stored).not.toContain('AfterKeyChange');
          say('key changed: a new generation, a new code; A syncs on the new key and the old password opens nothing');
        });

        // 9. B moves over: relock (never "untrusted"), the new password once, its papers kept.
        await step('b-moves', async () => {
          if ((await B.core.status()).generation !== run.startGeneration + 1) {
            const r = await B.kit().sync();
            say(`B sync after the key change: ${r.status} ${r.reason ?? ''}`);
            expect(r).toMatchObject({ status: 'unavailable', reason: 'relock' });
            const before = await overview(A.deps);
            say(`computers: ${rows(before)}`);
            expect(before.computers.find((c) => c.deviceId === run.devices.B)?.moved).toBe(false);
            expect((await unlockAgain(B.deps, { password: P.forgot })).status).toBe('wrong');
            expect(await unlockAgain(B.deps, { password: P.rekeyed })).toEqual({ status: 'unlocked' });
          }
          expect((await B.core.status()).generation).toBe(run.startGeneration + 1);
          expect((await B.kit().sync()).status).toBe('ok');
          expect(await titlesOf(B)).toContain(`P5-AfterKeyChange-${run.tag}`);
          say('B: relock, the old password refused, the new one moves it over; it reads the paper sealed under the new key');
        });

        // 10. C moves over by the key change's new backup code.
        await step('c-moves-by-code', async () => {
          if ((await C.core.status()).generation !== run.startGeneration + 1) {
            const r = await C.kit().sync();
            expect(r).toMatchObject({ status: 'unavailable', reason: 'relock' });
            const input = run.rekeyCode ? { code: run.rekeyCode } : { password: P.rekeyed };
            if (!run.rekeyCode) say('C: the new code was lost with a stopped run, so C moves by the new password');
            expect(await unlockAgain(C.deps, input)).toEqual({ status: 'unlocked' });
          }
          expect((await C.kit().sync()).status).toBe('ok');
          expect(await titlesOf(C)).toContain(`P5-AfterKeyChange-${run.tag}`);
          const list = await overview(A.deps);
          say(`computers: ${rows(list)}`);
          expect(list.generation).toBe(run.startGeneration + 1);
          for (const id of [run.devices.A, run.devices.B, run.devices.C]) expect(list.computers.find((c) => c.deviceId === id)?.moved).toBe(true);
          say('C moved over by the new backup code; the list shows A, B and C on the new key');
        });

        // 11. Remove C: marked in the index; on Mentor its sign-in is revoked too.
        await step('remove-c', async () => {
          await removeComputer(A.deps, run.devices.C!);
          const list = await overview(A.deps);
          say(`computers: ${rows(list)}`);
          expect(list.computers.find((c) => c.deviceId === run.devices.C)?.removed).toBe(true);
          expect((await A.kit().sync()).status).toBe('ok');
          expect((await B.kit().sync()).status).toBe('ok');
          const shut = await C.kit().sync();
          say(`C after removal: sync ${shut.status} ${shut.reason ?? ''}; checkVault ${await checkVault(C.cloud)}`);
          // Mentor revokes every sign-in the removed computer used (Mentor ops.ts removeDevice); the fake keeps tokens.
          if (!dry) {
            expect(shut.status).not.toBe('ok');
            expect(await checkVault(C.cloud)).toBe('signed_out');
          }
          say('C removed: marked removed in the list; A and B sync on');
        });

        // 12. Start over from A: the vault goes after the website confirmation; B finds no vault.
        await step('start-over', async () => {
          say('NEXT: website confirmation 3 of 3 (delete: type the code shown)');
          const out = await startOver(A.deps, { withProof: true, forgetHere: () => A.core.forget() });
          expect(out).toBe('deleted');
          expect(await checkVault(A.cloud)).toBe('none');
          expect((await A.core.status()).kept).toBe(false);
          const b = await B.kit().sync();
          say(`B after Start over: sync ${b.status} ${b.reason ?? ''}; checkVault ${await checkVault(B.cloud)}`);
          expect(b.status).not.toBe('ok');
          expect(await checkVault(B.cloud)).toBe('none');
          say('Start over: deleted on Mentor (kept 30 days to undo by email); B finds no vault');
        });
        say('P5 ALL PASSED');
      } finally {
        for (const name of ['A', 'B', 'C'] as const) if (logs[name].length) say(`P5 ${name} requests:\n  ${logs[name].filter((l) => !l.startsWith('GET /vault/confirm')).join('\n  ')}`);
        for (const t of transports) await t.close();
      }
    }

    // The rehearsal also stops itself and resumes from the record, as a stopped live run would.
    const stops = dry ? (process.env.K0858_DRY_STOPS ?? 'join-c-by-code,key-change').split(',').filter(Boolean) : [];
    for (const stopAfter of [...stops, null]) {
      try {
        await pass(stopAfter);
        break;
      } catch (error) {
        if (!(error instanceof Stopped)) throw error;
        run = JSON.parse(JSON.stringify(run)) as Phase5;
        say(`P5 stopped after ${stopAfter} (rehearsal): resuming from the record`);
      }
    }
    // Three website confirmations in all (forgot_password, rekey, delete): a resumed run asked for none again.
    if (dry) expect(confirmations).toBe(3);
  }, 60 * 60_000);
});

// ── Phase 7 (k-0864): adding a computer by approval, live ─────────────────────────────

/**
 * Adding a computer by approval, live (k-0864, DESIGN.md § 8 step 9; esv1 § 11.4; Mentor docs/VAULT.md § 14).
 * Skipped unless `K0864_LIVE` names a stage. Sign-ins: `K0858_LIVE=link` (A, B, C; three Allows).
 *
 *   K0864_LIVE=dry    the whole run against the fake Mentor, no browser and no website.
 *   K0864_LIVE=run    A creates a vault (website confirmation 1) and B joins it by password, then C, a computer
 *                     with no key, asks to join and the harness plays the teacher between the screens:
 *                     a wrong code typed on A, "Not mine" on A, a wrong code typed on C, a pairing left to time
 *                     out on Mentor's 10 minutes, then A and B answering the same request at once (A's answer
 *                     held until B's is ready too, then sent first): A approves, B is told it was taken, C
 *                     joins and syncs papers both ways. Last, Start over (website confirmation 2).
 *
 * The timeout step proves Mentor's own 10 minutes: once both sides wait for a code, their own clocks are set
 * back two minutes (`skew`), so Mentor's refusal comes first. The computers' own clocks are pairing.test.ts's.
 * Each finished step goes to `k0864.json` (mode 600, beside the tokens) with the password and every computer's
 * key and index state, so a stopped run resumes without a second create confirmation.
 */

const STAGE7 = process.env.K0864_LIVE ?? '';
const PHASE7_FILE = `${DIR}/k0864.json`;

interface Phase7 {
  vaultId: string | null;
  tag: string;
  password: string;
  kept: Partial<Record<Name, KeptVault | null>>;
  state: Partial<Record<Name, KeptState | null>>;
  devices: Partial<Record<Name, string>>;
  done: string[];
}

const deferred7 = <T,>() => {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
};
const never7 = <T,>() => new Promise<T>(() => {});
const otherCode = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

describe.skipIf(STAGE7 !== 'run' && STAGE7 !== 'dry')(`Encrypted cloud phase 7 ${STAGE7 === 'dry' ? 'rehearsal (fake Mentor)' : 'live'} (k-0864)`, () => {
  it('runs the phase 7 checks', async () => {
    const dry = STAGE7 === 'dry';
    const server = dry ? fakeVaultServer() : null;
    const api = server?.api ?? API;
    const tokens: Tokens = dry ? { A: 'token-A', B: 'token-B', C: 'token-C' } : readTokens();
    if (!tokens.A || !tokens.B || !tokens.C) throw new Error('No sign-in for every computer: run K0858_LIVE=link (A, B, C).');
    const showCode = (start: ConfirmStart) => say(`CONFIRM ${start.code} → ${start.url} (until ${start.expiresAt})`);

    const run: Phase7 =
      !dry && existsSync(PHASE7_FILE)
        ? JSON.parse(readFileSync(PHASE7_FILE, 'utf8'))
        : { vaultId: null, tag: Date.now().toString(36), password: `p7-${crypto.randomUUID()}-經濟`, kept: {}, state: {}, devices: {}, done: [] };
    const save = () => {
      if (dry) return;
      mkdirSync(DIR, { recursive: true, mode: 0o700 });
      writeFileSync(PHASE7_FILE, JSON.stringify(run, null, 1), { mode: 0o600 });
      chmodSync(PHASE7_FILE, 0o600);
    };
    save();
    say(`P7 ${run.done.length ? `resumes after: ${run.done.join(', ')}` : 'starts'} (tag ${run.tag})`);

    // Every computer's clock, set back (ms) only in the timeout step, once both sides wait for a code.
    let skew = 0;
    const clockNow = () => Date.now() - skew;
    const logs: Record<Name, string[]> = { A: [], B: [], C: [] };
    const transports: { close(): Promise<void> }[] = [];
    // A and B's answers to one request, held until both are ready, then A's sent first (the two-approvers step).
    let answerGate: { arrived: Map<Name, () => void>; all: () => void } | null = null;

    async function computerFor(name: Name) {
      let send: NetFetch;
      if (server) send = server.fetchFor(tokens[name]!);
      else {
        const t = await browserTransport(name === 'B' ? 'http://localhost:3000' : 'http://tauri.localhost');
        transports.push(t);
        send = t.send;
      }
      const door = cutDoor(send, logs[name]);
      const gated: NetFetch = async (url, req) => {
        if (answerGate && name !== 'C' && req.method === 'POST' && /\/vault\/pair\/[0-9a-f]+\/answer$/.test(url)) {
          const go = deferred7<void>();
          answerGate.arrived.set(name, go.resolve);
          if (answerGate.arrived.size === 2) answerGate.all();
          await go.promise;
        }
        return door(url, req);
      };
      const shelf: KeyShelf = {
        get: () => run.kept[name] ?? null,
        set: (kept) => {
          run.kept[name] = kept;
          save();
        },
      };
      const state: VaultStateStore = {
        load: async () => structuredClone(run.state[name] ?? null),
        save: async (next) => {
          run.state[name] = structuredClone(next);
          save();
        },
        clear: async () => {
          run.state[name] = null;
          save();
        },
      };
      const core = tsVaultCore({ shelf, clock: () => (performance.now() - skew) / 1000 });
      const vaultApi = createVaultApi({ api, token: async () => tokens[name]!, core, send: gated });
      const deviceName = () => `P7 ${name}`;
      let made: { source: EncryptedCloudSource; kit: ReturnType<typeof computer> } | null = null;
      const live = () => {
        if (!made) {
          const source = encryptedCloudSource({ api: vaultApi, core, state, base: { clear: async () => {} }, deviceName });
          made = { source, kit: computer(new MemoryCloud(), name, undefined, () => source) };
        }
        return made;
      };
      const deps: ManageDeps = {
        api: vaultApi,
        core,
        source: () => live().source,
        hold: (work) => work(),
        confirm: async (action) => {
          const out = await confirmOnWebsite({ api: vaultApi, core, state }, action, showCode, { timeoutMs: 15 * 60_000 });
          say(`${name} ${action} confirmation: ${out.status}`);
          return out.status === 'approved' ? out.token : null;
        },
        remember: { load: () => ({ checkedAt: null, off: false, rekey: null }), save: () => {} },
        deviceName,
      };
      return { name, core, api: vaultApi, state, setup: { api: vaultApi, core, state }, deps, kit: () => live().kit, source: () => live().source, cloud: { core, api: vaultApi, deviceName } as CloudDeps };
    }
    type Machine = Awaited<ReturnType<typeof computerFor>>;

    async function step(id: string, work: () => Promise<void>) {
      if (run.done.includes(id)) return say(`P7 · ${id}: done in an earlier run`);
      say(`P7 ▶ ${id}`);
      await work();
      run.done.push(id);
      save();
      say(`P7 ✓ ${id}`);
    }
    const intervalMs = dry ? 5 : undefined;

    /**
     * One pairing, C asking and `approvers` answering, the harness as the teacher between the screens:
     * it reads code A on C and types it on the approver (or `typeOnA` of it), then code N back on C.
     */
    async function pairing(
      C: Machine,
      approvers: Machine[],
      opts: { typeOnA?: (shown: string) => string | 'not_mine'; typeOnN?: (shown: string) => string; hang?: boolean; onBothWaiting?: () => void } = {},
    ) {
      const onN = deferred7<string>();
      const onA = deferred7<string>();
      const pairId = deferred7<string>();
      let waitingA = false;
      let waitingN = false;
      const both = () => {
        if (waitingA && waitingN) opts.onBothWaiting?.();
      };
      const ac = new AbortController();
      const options = { signal: ac.signal, now: clockNow, ...(intervalMs ? { intervalMs } : {}) };
      const joined = joinByApproval(
        { api: C.api, core: C.core, state: C.state },
        {
          deviceName: 'P7 C',
          onWaiting: (id) => pairId.resolve(id),
          codeN: async (codeA) => {
            onN.resolve(codeA);
            if (opts.hang) {
              waitingN = true;
              both();
              return never7<string>();
            }
            const shown = await onA.promise;
            return opts.typeOnN ? opts.typeOnN(shown) : shown;
          },
        },
        options,
      );
      // C can end before it opens a request (Mentor's 429 `rate_limited` after five starts in an hour):
      // fail the step with C's outcome, never wait for a request that will not come.
      const id = await Promise.race([
        pairId.promise,
        joined.then((early) => {
          throw new Error(`C ended before opening a request: ${JSON.stringify(early)}`);
        }),
      ]);
      const approved = Promise.all(
        approvers.map((X) =>
          approveComputer(
            { api: X.api, core: X.core, freshen: async () => void (await X.source().accepted()) },
            {
              codeA: async () => {
                const shown = await onN.promise;
                if (opts.hang) {
                  waitingA = true;
                  both();
                  return never7<string>();
                }
                return opts.typeOnA ? opts.typeOnA(shown) : shown;
              },
              onCodeN: (code) => onA.resolve(code),
            },
            options,
          ),
        ),
      );
      const out = { pairId: id, approved: await approved, joined: await joined };
      ac.abort();
      return out;
    }

    try {
      const A = await computerFor('A');
      const B = await computerFor('B');
      const C = await computerFor('C');
      const live = async (X: Machine) => (await X.api.getVault()).devices.filter((d) => !d.removed).length;
      const bundlesSince = (name: Name, from: number) => logs[name].slice(from).filter((l) => /^POST \/vault\/pair\/[0-9a-f]+\/bundle/.test(l)).length;

      // 0. A vault on A (website confirmation 1 of 2) with one paper, and B joined by password.
      await step('setup', async () => {
        if (!run.kept.A) {
          const check = await checkVault(A.cloud);
          say(`A checkVault: ${check}`);
          if (check === 'exists') throw new Error('This account already has a vault this run holds no key for: Start over first (not done by this run).');
          say('NEXT: website confirmation 1 of 2 (create)');
          const ok = await confirmOnWebsite(A.setup, 'create', showCode, { timeoutMs: 15 * 60_000 });
          say(`A create confirmation: ${ok.status}`);
          expect(ok.status).toBe('approved');
          if (ok.status !== 'approved') return;
          const made = await createVault(A.setup, { password: run.password, deviceName: 'P7 A', confirm: ok.token });
          say(`A create: ${JSON.stringify(made)}`);
          expect(made.status).toBe('created');
        }
        run.vaultId = (await A.core.status()).vaultId ?? null;
        run.devices.A = (await A.core.status()).deviceId ?? undefined;
        save();
        if (!(await B.core.status()).kept) {
          const joinedB = await unlockVault(B.setup, { password: run.password, deviceName: 'P7 B' });
          say(`B unlock: ${JSON.stringify(joinedB)}`);
          expect(joinedB.status).toBe('unlocked');
        }
        run.devices.B = (await B.core.status()).deviceId ?? undefined;
        save();
        const doc = paper(`P7-${run.tag}-第七階段`);
        await A.kit().store.save(doc);
        expect((await A.kit().sync()).counts.uploaded).toBe(1);
        expect((await B.kit().sync()).status).toBe('ok');
        say(`vault ${run.vaultId}: A and B on it, one paper from A`);
      });
      await A.kit().sync();
      await B.kit().sync();
      expect(await checkVault(A.cloud)).toBe('exists');
      expect((await C.core.status()).kept && !run.done.includes('two-approvers')).toBe(false);

      // After a pairing that must leave nothing: C holds no key, the vault has no new computer, no request is open.
      const nothingLeft = async (before: number) => {
        expect((await C.core.status()).kept).toBe(false);
        expect(await live(A)).toBe(before);
        expect(await A.api.pairOpen()).toBeNull();
      };

      // 1. A wrong code typed on A: one attempt, nothing sent, both sides end.
      await step('wrong-code-on-a', async () => {
        const before = await live(A);
        const from = logs.A.length;
        const out = await pairing(C, [A], { typeOnA: otherCode });
        say(`wrong code on A: A ${JSON.stringify(out.approved[0])}, C ${JSON.stringify(out.joined)}`);
        expect(out.approved[0]).toEqual({ status: 'wrong_code' });
        expect(out.joined).toEqual({ status: 'stopped', reason: 'code_mismatch' });
        expect(bundlesSince('A', from)).toBe(0);
        await nothingLeft(before);
        say('wrong code on A: nothing sent (no bundle), C kept nothing, no computer added');
      });

      // 2. "Not mine" on A: both sides end, nothing sent.
      await step('not-mine', async () => {
        const before = await live(A);
        const from = logs.A.length;
        const out = await pairing(C, [A], { typeOnA: () => 'not_mine' });
        say(`not mine: A ${JSON.stringify(out.approved[0])}, C ${JSON.stringify(out.joined)}`);
        expect(out.approved[0]).toEqual({ status: 'not_mine' });
        expect(out.joined).toEqual({ status: 'stopped', reason: 'not_mine' });
        expect(bundlesSince('A', from)).toBe(0);
        await nothingLeft(before);
        say('not mine: C is told, nothing sent, nothing added');
      });

      // 3. A wrong code typed on C: the box was sent but never opened; Mentor drops it; A says unfinished.
      await step('wrong-code-on-c', async () => {
        const before = await live(A);
        const from = logs.A.length;
        const out = await pairing(C, [A], { typeOnN: otherCode });
        say(`wrong code on C: A ${JSON.stringify(out.approved[0])}, C ${JSON.stringify(out.joined)}`);
        expect(out.joined).toEqual({ status: 'wrong_code' });
        expect(out.approved[0]).toEqual({ status: 'unfinished' });
        expect(bundlesSince('A', from)).toBe(1);
        const row = await C.api.pairStatus(out.pairId);
        say(`wrong code on C: Mentor's row ${JSON.stringify({ status: row.status, reason: row.cancelReason, box: row.box === null ? null : 'held' })}`);
        expect(row).toMatchObject({ status: 'cancelled', cancelReason: 'code_mismatch', box: null });
        await nothingLeft(before);
        say('wrong code on C: the box never opened and Mentor dropped it; A says the key left but C never joined');
      });

      // 4. Timeout: both sides wait for a code; Mentor's 10 minutes end it (their own clocks set back 2 minutes).
      await step('timeout', async () => {
        const before = await live(A);
        const started = Date.now();
        const out = await pairing(C, [A], {
          hang: true,
          onBothWaiting: () => {
            skew = 120_000;
            say('timeout: both sides wait for a code; their clocks set back 2 minutes, Mentor ends it at 10');
            if (server) server.advance(601_000);
          },
        });
        skew = 0;
        say(`timeout after ${Math.round((Date.now() - started) / 1000)} s: A ${JSON.stringify(out.approved[0])}, C ${JSON.stringify(out.joined)}`);
        expect(out.approved[0]).toEqual({ status: 'expired' });
        expect(out.joined).toEqual({ status: 'expired' });
        const late = await C.api.pairStatus(out.pairId).then(
          (r) => `200 ${r.status}`,
          (e) => `${e?.status ?? '?'} ${e?.code ?? String(e)}`,
        );
        say(`timeout: Mentor on that pairing now: ${late}`);
        expect(late).toMatch(/pair_expired|expired/);
        if (!dry) expect(Date.now() - started).toBeGreaterThanOrEqual(9.5 * 60_000);
        await nothingLeft(before);
        say('timeout: Mentor ended it at 10 minutes; both sides said so; nothing added');
      });

      // 5. Two approvers: A and B answer the same request; A's reaches Mentor first. C joins from A.
      await step('two-approvers', async () => {
        const before = await live(A);
        const all = deferred7<void>();
        answerGate = { arrived: new Map(), all: all.resolve };
        void all.promise.then(async () => {
          answerGate!.arrived.get('A')!();
          await new Promise((r) => setTimeout(r, 300));
          answerGate!.arrived.get('B')!();
        });
        const out = await pairing(C, [A, B]);
        answerGate = null;
        say(`two approvers: A ${JSON.stringify(out.approved[0])}, B ${JSON.stringify(out.approved[1])}, C ${JSON.stringify(out.joined)}`);
        expect(out.approved[0]).toEqual({ status: 'joined' });
        expect(out.approved[1]).toEqual({ status: 'taken' });
        expect(out.joined).toMatchObject({ status: 'joined', vaultId: run.vaultId });
        if (out.joined.status !== 'joined') return;
        run.devices.C = out.joined.deviceId;
        save();
        expect(await C.core.status()).toMatchObject({ kept: true, vaultId: run.vaultId, deviceId: out.joined.deviceId });
        expect(await live(A)).toBe(before + 1);
        const row = await C.api.pairStatus(out.pairId);
        expect(row).toMatchObject({ status: 'done', box: null });
        say('two approvers: Mentor took A\'s answer, told B it was taken; C joined with no password; the box is gone');
      });

      // 6. C syncs: A's paper arrives, C's own goes up and reaches A and B; A's list shows C.
      await step('c-syncs', async () => {
        const first = await C.kit().sync();
        say(`C first sync: ${first.status}, downloaded ${first.counts.downloaded}, uploaded ${first.counts.uploaded}`);
        expect(first.status).toBe('ok');
        expect((await titles(C.kit())).live).toContain(`P7-${run.tag}-第七階段`);
        const doc = paper(`P7-FromC-${run.tag}`);
        await C.kit().store.save(doc);
        expect((await C.kit().sync()).counts.uploaded).toBe(1);
        await A.kit().sync();
        await B.kit().sync();
        expect((await titles(A.kit())).live).toContain(`P7-FromC-${run.tag}`);
        expect((await titles(B.kit())).live).toContain(`P7-FromC-${run.tag}`);
        const list = await overview(A.deps);
        const rows = list.computers.map((c) => `${c.name ?? '?'}${c.thisComputer ? ' (here)' : ''}${c.removed ? ' removed' : ''}`).join(', ');
        say(`computers: ${rows}`);
        expect(list.computers.find((c) => c.deviceId === run.devices.C)).toMatchObject({ name: 'P7 C', removed: false });
        say('C syncs: A\'s paper arrived, C\'s paper reached A and B; A lists "P7 C"');
      });

      // 7. Start over (website confirmation 2 of 2): the test vault goes.
      await step('start-over', async () => {
        say('NEXT: website confirmation 2 of 2 (delete: type the code shown)');
        const out = await startOver(A.deps, { withProof: true, forgetHere: () => A.core.forget() });
        expect(out).toBe('deleted');
        expect(await checkVault(A.cloud)).toBe('none');
        say('Start over: the test vault is deleted');
      });
      say('P7 ALL PASSED');
    } finally {
      for (const name of ['A', 'B', 'C'] as const) if (logs[name].length) say(`P7 ${name} requests:\n  ${logs[name].filter((l) => !l.startsWith('GET /vault/confirm')).join('\n  ')}`);
      for (const t of transports) await t.close();
    }
  }, 60 * 60_000);
});
