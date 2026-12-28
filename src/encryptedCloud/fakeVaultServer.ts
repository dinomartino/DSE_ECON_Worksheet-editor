import { concat, constantTimeEqual, fromHex, readU32, toHex } from '@/vault/bytes';
import { hmacSha256, sha256 } from '@/vault/kdf';
import { pairCommitment } from '@/vault/pair';
import { fromBase64, toBase64 } from './core';
import type { NetFetch, NetRequest, NetResponse } from './net';

/**
 * A stand-in for Mentor's vault API (k-0857) in tests: the routes, codes and rules of Mentor
 * `docs/VAULT.md` (§ 3 proof MAC + single-use nonces, § 4 confirmations, § 5 unlock tries,
 * § 6 uploads, commit compare-and-swap, labels, history) and presigned R2 URLs on a fake host.
 * It checks the proof MAC from the description (as Mentor's own test does), so a framing slip
 * in the editor fails here. Faults for the hostile-server tests: `withhold`, `corrupt`,
 * `rollbackIndex`, `offline`, `failNextCommit`, and for the pairing (k-0864, docs/VAULT.md § 14) the
 * `pairing` overrides. Shipped code never imports it.
 */

const API = 'https://mentor.test/api/app/v1';
const R2 = 'https://r2.test';
const encoder = new TextEncoder();

interface Revision {
  bytes: Uint8Array<ArrayBuffer> | null;
  size: number;
  committed: boolean;
}

interface StoredObject {
  generation: number;
  revisions: Map<number, Revision>;
  current: number | null;
  last: number;
  deleted: boolean;
}

interface Vault {
  vaultId: string;
  generation: number;
  indexObjectId: string;
  proofKey: Uint8Array<ArrayBuffer>;
  passwordWrap: string;
  passwordProof: string;
  codeWrap: string | null;
  codeProof: string | null;
  /** `tokens`: the sign-ins that registered it (Mentor's appSessionId + pastSessionIds). */
  devices: Map<string, { name: string; removed: boolean; generation: number; tokens: string[] }>;
  indexRevision: number;
  /** label → the index object (its id changes with a key change) and its upload revision */
  history: Map<number, { objectId: string; upload: number }>;
  wrongTries: number;
}

/** k-0864: one pairing, as Mentor's `VaultPairing` row holds it. */
interface Pairing {
  pairId: string;
  vaultId: string;
  generation: number;
  deviceId: string;
  commitment: string;
  status: 'open' | 'answered' | 'revealed' | 'sealed' | 'done' | 'cancelled' | 'replaced' | 'expired';
  newToken: string;
  newKey: string | null;
  approverTokens: string[];
  approverDeviceId: string | null;
  approverKey: string | null;
  box: string | null;
  cancelReason: string | null;
  createdAt: number;
  expiresAt: number;
}

/** What a hostile Mentor serves in place of the real pairing messages (k-0864 tests). */
export interface PairingOverrides {
  /** Served to the new computer instead of the approver's answer. */
  answer?: { key: string; deviceId: string };
  /** Served to the approver instead of the new computer's key. */
  reveal?: string;
  /** Served to the new computer instead of the approver's box. */
  box?: string;
  /** Shown to approvers instead of the new computer's commitment (Mentor playing the new computer). */
  requestCommitment?: string;
  /** Shown to approvers instead of the new computer's device id. */
  requestDeviceId?: string;
  /** Approvers never see the open request (dropped). */
  hide?: boolean;
  /** Every answer is taken, not only the first (a Mentor telling two approvers "yes"). */
  everyAnswer?: boolean;
  /** Skip the commitment check on reveal (a Mentor that doesn't bother). */
  skipCommitCheck?: boolean;
}

interface Confirm {
  action: string;
  status: 'pending' | 'approved' | 'used';
}

export interface FakeVaultServer {
  readonly api: string;
  /** A fetch for one computer (its own token). */
  fetchFor(token: string): NetFetch;
  addToken(token: string): void;
  approveAll: boolean;
  /** Approve a pending confirmation by token (the teacher taps Allow on the website). */
  approve(token: string): void;
  /** Mentor serves a 404 for this object's bytes (a withheld paper). */
  withhold(objectId: string, on?: boolean): void;
  /** Mentor serves these bytes instead of the object's current revision. */
  corrupt(objectId: string, bytes: Uint8Array<ArrayBuffer> | null): void;
  /** Mentor's head goes back to an earlier label (a database restore, or a hostile server). */
  rollbackIndex(label: number): void;
  /**
   * A database backup taken now; calling the result restores it (k-1132). R2's files are not in it: the
   * ones newer than the backup stay, at revision numbers handed out again, unless `sweep` (Mentor's daily
   * cleanup) has taken them.
   */
  backup(): (sweep: boolean) => void;
  offline: boolean;
  /** The next commit answers 409 conflict as if another computer had just committed. */
  failNextCommit(): void;
  vault(): {
    indexRevision: number;
    devices: number;
    objects: number;
    wrongTries: number;
    generation: number;
    hasCode: boolean;
    passwordWrap: string;
    removed: string[];
    deleted: boolean;
  } | null;
  /** Mentor's current records, for a test to swap one (a hostile or restored server). */
  setRecords(records: { passwordWrap?: string; codeWrap?: string | null }): void;
  /** Mentor lost VAULT_SEAL_KEY (its docs/VAULT.md § 13): the stored records and proof key no longer open. */
  loseSealKey(): void;
  /** Every request seen: method + route (no query), for asserting what left the computer. */
  log: string[];
  /** k-0864: what a hostile Mentor swaps into the pairing; empty = honest. */
  pairing: PairingOverrides;
  /** k-0864: Mentor's view of a pairing (status, reason, whether keys/box are still held). */
  pairingRow(pairId: string): { status: string; cancelReason: string | null; holdsBox: boolean; holdsKeys: boolean } | null;
  /** k-0864: Mentor cancels a pairing on its own. */
  cancelPairing(pairId: string, reason: string): void;
  /** k-0864: moves Mentor's clock (ms) for expiry. */
  advance(ms: number): void;
}

function response(status: number, body: unknown, headers: Record<string, string> = {}): NetResponse {
  const text = body === undefined ? '' : JSON.stringify(body);
  return {
    status,
    header: (name) => headers[name.toLowerCase()] ?? null,
    text: async () => text,
    bytes: async () => encoder.encode(text),
  };
}

function blob(bytes: Uint8Array<ArrayBuffer>): NetResponse {
  return { status: 200, header: () => null, text: async () => '', bytes: async () => bytes.slice() };
}

const err = (status: number, error: string, extra: Record<string, unknown> = {}) => response(status, { error, ...extra });

export function fakeVaultServer(): FakeVaultServer {
  const tokens = new Set<string>();
  const nonces = new Set<string>();
  const confirms = new Map<string, Confirm>();
  const objects = new Map<string, StoredObject>();
  const withheld = new Set<string>();
  /** What R2 holds, by path: it outlives a restored database. */
  const files = new Map<string, Uint8Array<ArrayBuffer>>();
  const corrupted = new Map<string, Uint8Array<ArrayBuffer>>();
  let vault: Vault | null = null;
  let deletedVault = false;
  let nonceCounter = 0;
  let failCommit = false;
  const log: string[] = [];
  const pairings = new Map<string, Pairing>();
  const starts: number[] = [];
  let clockOffset = 0;
  const now = () => Date.now() + clockOffset;

  const newNonce = () => {
    nonceCounter += 1;
    const nonce = toHex(encoder.encode(`nonce-${String(nonceCounter).padStart(26, '0')}`)).slice(0, 64).padEnd(64, '0');
    nonces.add(nonce);
    return { nonce, expiresAt: new Date(Date.now() + 300_000).toISOString() };
  };

  const view = (v: Vault) => ({
    vaultId: v.vaultId,
    generation: v.generation,
    indexObjectId: v.indexObjectId,
    indexRevision: v.indexRevision,
    kdf: kdfOf(v.passwordWrap),
    hasCode: v.codeWrap !== null,
    locked: false,
    recordsReadable: sealed,
    createdAt: new Date(0).toISOString(),
    usage: { bytes: 0, quotaBytes: 1 << 30, objects: objects.size },
    devices: [...v.devices].map(([deviceId, d]) => ({
      deviceId,
      name: d.name,
      generation: d.generation,
      createdAt: new Date(0).toISOString(),
      lastSeenAt: new Date(0).toISOString(),
      removed: d.removed,
    })),
  });

  function kdfOf(wrapB64: string) {
    const r = fromBase64(wrapB64);
    return { memoryKib: readU32(r, 28), passes: readU32(r, 32), lanes: readU32(r, 36), salt: toHex(r.subarray(40, 72)) };
  }

  /** False once the seal key is lost: the records are kept here only to model what the editor sends back. */
  let sealed = true;

  async function checkProof(req: NetRequest, method: string, pathAndQuery: string): Promise<NetResponse | null> {
    if (!vault) return err(404, 'no_vault');
    const header = req.headers['x-vault-proof'];
    const m = header ? /^v1\.([0-9a-f]{64})\.([0-9a-f]{64})$/.exec(header) : null;
    if (!m) return err(403, 'proof_required');
    if (!nonces.has(m[1])) return err(403, 'proof_nonce');
    nonces.delete(m[1]); // spent before the MAC is compared, as Mentor does
    if (!sealed) return err(403, 'records_unreadable');
    const body = typeof req.body === 'string' ? encoder.encode(req.body) : (req.body ?? new Uint8Array());
    const mac = await hmacSha256(
      vault.proofKey,
      concat(encoder.encode('esv1 request\0'), fromHex(m[1]), encoder.encode(`${method}\0${pathAndQuery}\0`), await sha256(body)),
    );
    if (!constantTimeEqual(mac, fromHex(m[2]))) return err(403, 'proof_invalid');
    return null;
  }

  const spendConfirm = (req: NetRequest, action: string): NetResponse | null => {
    const token = req.headers['x-vault-confirm'];
    const c = token ? confirms.get(token) : undefined;
    if (!c || c.action !== action || c.status !== 'approved') return err(403, 'confirm_required', { action });
    c.status = 'used';
    return null;
  };

  const objectOf = (id: string, generation: number): StoredObject => {
    let o = objects.get(id);
    if (!o) {
      o = { generation, revisions: new Map(), current: null, last: 0, deleted: false };
      objects.set(id, o);
    }
    return o;
  };

  const indexLink = (label: number) => {
    const { objectId, upload } = vault!.history.get(label)!;
    const rev = objects.get(objectId)!.revisions.get(upload)!;
    return { revision: label, upload, size: rev.size, url: `${R2}/${objectId}/${upload}`, expiresAt: '' };
  };

  /** Mentor's check of an upload list before a swap (docs/VAULT.md § 6). */
  const checkUploads = (all: { objectId: string; revision: number }[], generation: number, indexObjectId: string) => {
    for (const o of all) {
      const so = objects.get(o.objectId);
      const r = so?.revisions.get(o.revision);
      if (!so || !r || !r.bytes) return err(409, 'upload_missing', { objectId: o.objectId, revision: o.revision });
      if (r.bytes.length !== r.size) return err(409, 'size_mismatch', { objectId: o.objectId, revision: o.revision });
      if (so.generation !== generation) return err(409, 'generation_mismatch', { generation: vault!.generation });
      if (r.committed && o.objectId === indexObjectId) return err(409, 'stale_revision');
    }
    return null;
  };

  const ENDED = new Set(['done', 'cancelled', 'replaced', 'expired']);
  const wipe = (p: Pairing) => {
    p.newKey = null;
    p.approverKey = null;
    p.box = null;
  };
  /** A key change or Start over ends every pairing still going, wiped at once (reason `stale`). */
  const endStale = (p: Pairing) => {
    p.status = 'cancelled';
    p.cancelReason = 'stale';
    wipe(p);
  };
  const endAllStale = () => {
    for (const p of pairings.values()) if (!ENDED.has(p.status)) endStale(p);
  };
  const pairingView = (p: Pairing, token: string) => {
    const o = server.pairing;
    const creator = token === p.newToken;
    const realAnswer = p.approverKey && p.approverDeviceId ? { key: p.approverKey, deviceId: p.approverDeviceId } : null;
    return {
      pairId: p.pairId,
      status: p.status,
      generation: p.generation,
      expiresAt: new Date(p.expiresAt).toISOString(),
      answer: creator ? (o.answer && realAnswer ? o.answer : realAnswer) : null,
      reveal: !creator ? (o.reveal && p.newKey ? { key: o.reveal } : p.newKey ? { key: p.newKey } : null) : null,
      box: creator ? (o.box && p.box ? o.box : p.box) : null,
      cancelReason: p.cancelReason,
    };
  };

  /** docs/VAULT.md § 14 (k-0864): the eight pairing routes, or null for another path. */
  async function handlePairing(method: string, path: string, req: NetRequest, body: Record<string, unknown>, token: string, pathAndQuery: string): Promise<NetResponse | null> {
    if (!path.startsWith('/vault/pair')) return null;
    const v = vault!;
    const live = (p: Pairing) => {
      if (!ENDED.has(p.status) && now() >= p.expiresAt) {
        p.status = 'expired';
        wipe(p);
      }
    };
    if (path === '/vault/pair' && method === 'POST') {
      if (body.vaultId !== v.vaultId || body.generation !== v.generation) return err(409, 'pair_stale');
      // A new computer's id is 16 fresh random bytes: one the vault already has (live or removed) is refused.
      if (v.devices.has(String(body.deviceId))) return err(409, 'device_exists');
      const hour = now() - 3_600_000;
      if (starts.filter((t) => t > hour).length >= 5) return err(429, 'rate_limited');
      starts.push(now());
      for (const p of pairings.values()) {
        live(p);
        if (!ENDED.has(p.status)) {
          p.status = 'replaced';
          wipe(p);
        }
      }
      const p: Pairing = {
        pairId: String(body.pairId),
        vaultId: v.vaultId,
        generation: v.generation,
        deviceId: String(body.deviceId),
        commitment: String(body.commitment),
        status: 'open',
        newToken: token,
        newKey: null,
        approverTokens: [],
        approverDeviceId: null,
        approverKey: null,
        box: null,
        cancelReason: null,
        createdAt: now(),
        expiresAt: now() + 600_000,
      };
      pairings.set(p.pairId, p);
      return response(200, { pairing: pairingView(p, token) });
    }
    if (path === '/vault/pair' && method === 'GET') {
      // Mentor shows the open request to the account's other sign-ins, never to the one that made it.
      const open = [...pairings.values()].find((p) => (live(p), p.status === 'open'));
      if (!open || open.newToken === token || server.pairing.hide) return response(200, { request: null });
      return response(200, {
        request: {
          pairId: open.pairId,
          vaultId: open.vaultId,
          generation: open.generation,
          deviceId: server.pairing.requestDeviceId ?? open.deviceId,
          commitment: server.pairing.requestCommitment ?? open.commitment,
          status: open.status,
          requester: { platform: 'desktop', label: 'Econ Studio on Mac', appVersion: '1.0.0', signedInAt: new Date(open.createdAt).toISOString() },
          requestedAt: new Date(open.createdAt).toISOString(),
          expiresAt: new Date(open.expiresAt).toISOString(),
        },
      });
    }
    const m = /^\/vault\/pair\/([0-9a-f]{32})(?:\/(answer|reveal|bundle|cancel|done))?$/.exec(path);
    if (!m) return err(404, 'not_found');
    const p = pairings.get(m[1]);
    const step = m[2];
    if (!p) return err(404, 'not_found');
    const creator = token === p.newToken;
    const answerer = p.approverTokens.includes(token);
    // The answer is the one step another sign-in may take; everything else is this pairing's two sides only.
    if (!(creator || answerer || (step === 'answer' && !creator))) return err(404, 'not_found');
    live(p);
    if (p.status === 'replaced') return err(409, 'pair_replaced');
    if (p.status === 'expired') return err(410, 'pair_expired');
    const withNonce = (extra: Record<string, unknown> = {}) => response(200, { pairing: pairingView(p, token), ...extra, nextNonce: newNonce() });
    if (!step && method === 'GET') return response(200, { pairing: pairingView(p, token) });
    if (method !== 'POST') return err(404, 'not_found');
    // A pairing still going stops at a key change or Start over (everything but its cancel).
    if (step !== 'cancel' && !ENDED.has(p.status) && (p.vaultId !== v.vaultId || p.generation !== v.generation)) {
      endStale(p);
      return err(409, 'pair_stale');
    }
    if (step === 'cancel') {
      if (ENDED.has(p.status)) return err(409, 'pair_state');
      p.status = 'cancelled';
      p.cancelReason = String(body.reason);
      wipe(p);
      return response(200, { pairing: pairingView(p, token) });
    }
    if (step === 'answer') {
      const refused = await checkProof(req, method, pathAndQuery);
      if (refused) return refused;
      if (creator) return err(404, 'not_found');
      const taken = p.status !== 'open';
      if (taken && !(server.pairing.everyAnswer && (p.status === 'answered' || p.status === 'revealed'))) {
        return err(409, p.approverTokens.length ? 'pair_taken' : 'pair_state');
      }
      const d = v.devices.get(String(body.deviceId));
      if (!d) return err(422, 'unknown_device');
      if (d.removed) return err(409, 'device_removed');
      // The answering sign-in must be the one that computer registered with.
      if (!d.tokens.includes(token)) return err(409, 'device_not_registered');
      p.approverTokens.push(token);
      if (!taken) {
        p.approverKey = String(body.key);
        p.approverDeviceId = String(body.deviceId);
        p.status = 'answered';
      }
      return withNonce();
    }
    if (step === 'reveal') {
      if (!creator) return err(404, 'not_found');
      if (p.status !== 'answered') return err(409, 'pair_state');
      if (!server.pairing.skipCommitCheck) {
        const c = await pairCommitment(fromHex(p.vaultId), p.generation, fromHex(p.pairId), fromHex(p.deviceId), fromBase64(String(body.key)));
        if (toHex(c) !== p.commitment) {
          p.status = 'cancelled';
          p.cancelReason = 'bad_message';
          wipe(p);
          return err(400, 'pair_commit_mismatch');
        }
      }
      p.newKey = String(body.key);
      p.status = 'revealed';
      return response(200, { pairing: pairingView(p, token) });
    }
    if (step === 'bundle') {
      const refused = await checkProof(req, method, pathAndQuery);
      if (refused) return refused;
      if (!answerer) return err(404, 'not_found');
      if (p.status !== 'revealed' || fromBase64(String(body.box)).length !== 324) return err(409, 'pair_state');
      p.box = String(body.box);
      p.status = 'sealed';
      return withNonce();
    }
    if (step === 'done') {
      const refused = await checkProof(req, method, pathAndQuery);
      if (refused) return refused;
      if (!creator) return err(404, 'not_found');
      if (p.status !== 'sealed') return err(409, 'pair_state');
      const joined = v.devices.get(p.deviceId);
      if (!joined || joined.removed || !joined.tokens.includes(p.newToken)) return err(409, 'device_not_registered');
      p.status = 'done';
      p.box = null;
      return withNonce();
    }
    return err(404, 'not_found');
  }

  async function handleApi(method: string, path: string, query: URLSearchParams, req: NetRequest, token = ''): Promise<NetResponse> {
    const pathAndQuery = `/api/app/v1${path}${query.size ? `?${query.toString()}` : ''}`;
    const body = typeof req.body === 'string' && req.body ? (JSON.parse(req.body) as Record<string, unknown>) : {};
    const changing = (extra: Record<string, unknown> = {}) => response(200, { ok: true, ...extra, nextNonce: newNonce() });

    if (method === 'POST' && path === '/vault/nonce') return vault ? response(200, newNonce()) : err(404, 'no_vault');
    if (method === 'POST' && path === '/vault/confirm') {
      const token = `dsv_${confirms.size + 1}`;
      confirms.set(token, { action: String(body.action), status: server.approveAll ? 'approved' : 'pending' });
      return response(200, { code: `CODE-${confirms.size}`, url: 'https://mentor.test/vault/confirm', token, expiresAt: '' });
    }
    if (method === 'GET' && path === '/vault/confirm') {
      const c = confirms.get(req.headers['x-vault-confirm'] ?? '');
      return c ? response(200, { action: c.action, status: c.status, expiresAt: '' }) : err(404, 'not_found');
    }
    if (path === '/vault' && method === 'GET') return vault ? response(200, { vault: view(vault) }) : err(404, 'no_vault');
    if (path === '/vault' && method === 'POST') {
      if (vault) return err(409, 'vault_exists');
      const refused = spendConfirm(req, 'create');
      if (refused) return refused;
      const device = body.device as { deviceId: string; name: string } | null;
      vault = {
        vaultId: String(body.vaultId),
        generation: 1,
        indexObjectId: String(body.indexObjectId),
        proofKey: fromHex(String(body.proofKey)),
        passwordWrap: String(body.passwordWrap),
        passwordProof: String(body.passwordProof),
        codeWrap: null,
        codeProof: null,
        devices: new Map(device ? [[device.deviceId, { name: device.name, removed: false, generation: 1, tokens: [token] }]] : []),
        indexRevision: 0,
        history: new Map(),
        wrongTries: 0,
      };
      return response(200, { vault: view(vault), nextNonce: newNonce() });
    }
    if (!vault) return err(404, 'no_vault');
    const paired = await handlePairing(method, path, req, body, token, pathAndQuery);
    if (paired) return paired;
    if (method === 'GET' && path === '/vault/unlock') {
      return response(200, {
        vaultId: vault.vaultId,
        generation: vault.generation,
        kdf: kdfOf(vault.passwordWrap),
        hasCode: vault.codeWrap !== null,
        triesLeft: { hour: Math.max(0, 5 - vault.wrongTries), day: Math.max(0, 20 - vault.wrongTries) },
        locked: false,
      });
    }
    if (method === 'POST' && path === '/vault/unlock') {
      if (vault.wrongTries >= 5) return err(429, 'rate_limited', { triesLeft: { hour: 0, day: 15 } });
      if (body.proof !== vault.passwordProof) {
        vault.wrongTries += 1;
        return err(403, 'wrong_proof', { triesLeft: { hour: 5 - vault.wrongTries, day: 20 - vault.wrongTries } });
      }
      vault.wrongTries = 0;
      if (!sealed) return err(503, 'records_unreadable');
      return response(200, { wrap: vault.passwordWrap, generation: vault.generation });
    }
    if (method === 'POST' && path === '/vault/unlock/code') {
      if (vault.wrongTries >= 5) return err(429, 'rate_limited', { triesLeft: { hour: 0, day: 15 } });
      if (vault.codeWrap === null) return err(404, 'no_code');
      if (body.proof !== vault.codeProof) {
        vault.wrongTries += 1;
        return err(403, 'wrong_proof', { triesLeft: { hour: 5 - vault.wrongTries, day: 20 - vault.wrongTries } });
      }
      vault.wrongTries = 0;
      if (!sealed) return err(503, 'records_unreadable');
      return response(200, { wrap: vault.codeWrap, generation: vault.generation });
    }
    if (method === 'POST' && path === '/vault/devices') {
      const refused = await checkProof(req, method, pathAndQuery);
      if (refused) return refused;
      const id = String(body.deviceId);
      const was = vault.devices.get(id);
      if (was?.removed) return err(409, 'device_removed');
      vault.devices.set(id, { name: String(body.name), removed: false, generation: vault.generation, tokens: [...(was?.tokens ?? []).filter((t) => t !== token), token] });
      return changing();
    }
    const device = /^\/vault\/devices\/([0-9a-f]{32})$/.exec(path);
    if (method === 'DELETE' && device) {
      const refused = await checkProof(req, method, pathAndQuery);
      if (refused) return refused;
      const d = vault.devices.get(device[1]);
      if (!d) return err(404, 'not_found');
      d.removed = true;
      return changing();
    }
    if (method === 'PUT' && path === '/vault/password') {
      const refused = await checkProof(req, method, pathAndQuery);
      if (refused) return refused;
      if (body.currentProof !== undefined) {
        if (body.currentProof !== vault.passwordProof) return err(403, 'wrong_proof');
      } else {
        const no = spendConfirm(req, 'forgot_password');
        if (no) return no;
      }
      if (kdfOf(String(body.passwordWrap)).salt === kdfOf(vault.passwordWrap).salt) return err(422, 'salt_reused');
      vault.passwordWrap = String(body.passwordWrap);
      vault.passwordProof = String(body.passwordProof);
      return changing();
    }
    if (method === 'PUT' && path === '/vault/code') {
      const refused = await checkProof(req, method, pathAndQuery);
      if (refused) return refused;
      vault.codeWrap = String(body.codeWrap);
      vault.codeProof = String(body.codeProof);
      return changing();
    }
    if (method === 'DELETE' && path === '/vault/code') {
      const refused = await checkProof(req, method, pathAndQuery);
      if (refused) return refused;
      vault.codeWrap = null;
      vault.codeProof = null;
      return changing();
    }
    if (method === 'POST' && path === '/vault/records') {
      const refused = await checkProof(req, method, pathAndQuery);
      if (refused) return refused;
      return changing({ passwordWrap: vault.passwordWrap, codeWrap: vault.codeWrap });
    }
    if (method === 'DELETE' && path === '/vault') {
      if (req.headers['x-vault-proof']) {
        const refused = await checkProof(req, method, pathAndQuery);
        if (refused) return refused;
      }
      const no = spendConfirm(req, 'delete');
      if (no) return no;
      endAllStale();
      vault = null;
      deletedVault = true;
      objects.clear();
      return response(200, { ok: true, purgeAfter: '' });
    }
    if (method === 'POST' && path === '/vault/reseal') {
      // Mentor docs/VAULT.md § 13: no proof key (it is what was lost), a `reseal` confirmation and the password's proof.
      if (Number(body.generation) !== vault.generation) return err(409, 'generation_mismatch', { generation: vault.generation });
      if (sealed) return err(409, 'records_readable');
      const wrap = String(body.passwordWrap ?? '');
      let record: Uint8Array;
      try {
        record = fromBase64(wrap);
      } catch {
        return err(422, 'record_mismatch');
      }
      const same = (a: ReturnType<typeof kdfOf>, b: ReturnType<typeof kdfOf>) =>
        a.memoryKib === b.memoryKib && a.passes === b.passes && a.lanes === b.lanes && a.salt === b.salt;
      if (
        record.length !== 164 ||
        toHex(record.subarray(8, 24)) !== vault.vaultId ||
        readU32(record, 24) !== vault.generation ||
        !same(kdfOf(wrap), kdfOf(vault.passwordWrap)) ||
        !/^[0-9a-f]{64}$/.test(String(body.proofKey))
      ) {
        return err(422, 'record_mismatch');
      }
      if (vault.wrongTries >= 5) return err(429, 'rate_limited', { triesLeft: { hour: 0, day: 15 } });
      if (body.currentProof !== vault.passwordProof) {
        vault.wrongTries += 1;
        return err(403, 'wrong_proof', { triesLeft: { hour: 5 - vault.wrongTries, day: 20 - vault.wrongTries } });
      }
      const no = spendConfirm(req, 'reseal');
      if (no) return no;
      vault.passwordWrap = wrap;
      vault.proofKey = fromHex(String(body.proofKey));
      vault.codeWrap = null;
      vault.codeProof = null;
      vault.wrongTries = 0;
      sealed = true;
      nonces.clear();
      return response(200, { ok: true, nextNonce: newNonce() });
    }
    if (method === 'POST' && path === '/vault/rekey') {
      const refused = await checkProof(req, method, pathAndQuery);
      if (refused) return refused;
      const generation = Number(body.generation);
      if (generation !== vault.generation + 1) return err(409, 'generation_mismatch', { generation: vault.generation });
      const expect = Number(body.expectRevision);
      const newIndex = String(body.indexObjectId);
      const indexUpload = Number((body.index as { revision: number }).revision);
      const listed = (body.objects as { objectId: string; revision: number }[]) ?? [];
      if (!req.headers['x-vault-confirm']) return err(403, 'confirm_required', { action: 'rekey' });
      const all = [{ objectId: newIndex, revision: indexUpload }, ...listed];
      const bad = checkUploads(all, generation, newIndex);
      if (bad) return bad;
      if (failCommit) {
        failCommit = false;
        return err(409, 'conflict', { indexRevision: vault.indexRevision });
      }
      if (expect !== vault.indexRevision) return err(409, 'conflict', { indexRevision: vault.indexRevision });
      const devices = (body.devices as { deviceId: string; name: string }[]) ?? [];
      if (devices.some((d) => !vault!.devices.has(d.deviceId))) return err(422, 'unknown_device', { field: 'devices' });
      const no = spendConfirm(req, 'rekey');
      if (no) return no;
      for (const o of objects.values()) if (o.generation < generation) o.deleted = true;
      for (const o of all) {
        const so = objects.get(o.objectId)!;
        so.revisions.get(o.revision)!.committed = true;
        so.current = o.revision;
        so.deleted = false;
      }
      const label = expect + 1;
      vault.generation = generation;
      endAllStale();
      vault.proofKey = fromHex(String(body.proofKey));
      vault.passwordWrap = String(body.passwordWrap);
      vault.passwordProof = String(body.passwordProof);
      vault.codeWrap = (body.codeWrap as string | null) ?? null;
      vault.codeProof = (body.codeProof as string | null) ?? null;
      vault.indexObjectId = newIndex;
      vault.indexRevision = label;
      vault.history.set(label, { objectId: newIndex, upload: indexUpload });
      vault.wrongTries = 0;
      for (const d of devices) {
        const row = vault.devices.get(d.deviceId)!;
        row.name = d.name;
        row.generation = generation;
      }
      nonces.clear();
      return response(200, { ok: true, generation, indexRevision: label, nextNonce: newNonce() });
    }
    const upload = /^\/vault\/objects\/([0-9a-f]{64})\/upload$/.exec(path);
    if (method === 'POST' && upload) {
      const refused = await checkProof(req, method, pathAndQuery);
      if (refused) return refused;
      const size = Number(body.size);
      if (!Number.isInteger(size) || size < 233) return err(400, 'invalid_request', { field: 'size' });
      const g = Number(body.generation);
      if (g !== vault.generation && g !== vault.generation + 1) return err(409, 'generation_mismatch', { generation: vault.generation });
      const o = objectOf(upload[1], g);
      if (o.generation !== g) return err(409, 'generation_mismatch', { generation: vault.generation });
      o.last += 1;
      o.revisions.set(o.last, { bytes: null, size, committed: false });
      return response(200, {
        objectId: upload[1],
        revision: o.last,
        url: `${R2}/${upload[1]}/${o.last}`,
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream', 'If-None-Match': '*' },
        expiresAt: '',
        nextNonce: newNonce(),
      });
    }
    if (method === 'POST' && path === '/vault/index/commit') {
      const refused = await checkProof(req, method, pathAndQuery);
      if (refused) return refused;
      const expect = Number(body.expectRevision);
      const indexUpload = Number((body.index as { revision: number }).revision);
      const listed = (body.objects as { objectId: string; revision: number }[]) ?? [];
      const all = [{ objectId: vault.indexObjectId, revision: indexUpload }, ...listed];
      const bad = checkUploads(all, vault.generation, vault.indexObjectId);
      if (bad) return bad;
      if (failCommit) {
        failCommit = false;
        return err(409, 'conflict', { indexRevision: vault.indexRevision });
      }
      if (expect !== vault.indexRevision) return err(409, 'conflict', { indexRevision: vault.indexRevision });
      const label = body.revision === undefined ? expect + 1 : Number(body.revision);
      if (label !== expect + 1) {
        const no = spendConfirm(req, 'republish');
        if (no) return no;
      }
      for (const o of all) {
        const so = objects.get(o.objectId)!;
        so.revisions.get(o.revision)!.committed = true;
        so.current = o.revision;
        so.deleted = false;
      }
      vault.indexRevision = label;
      vault.history.set(label, { objectId: vault.indexObjectId, upload: indexUpload });
      return response(200, { indexRevision: label, nextNonce: newNonce() });
    }
    if (method === 'GET' && path === '/vault/index') {
      if (vault.indexRevision === 0) return response(200, { indexRevision: 0, revisions: [], complete: true });
      if (query.has('revision')) {
        const label = Number(query.get('revision'));
        if (!vault.history.has(label)) return err(404, 'gone');
        return response(200, { indexRevision: vault.indexRevision, revisions: [indexLink(label)], complete: true });
      }
      if (query.has('after')) {
        const after = Number(query.get('after'));
        const labels = [...vault.history.keys()].filter((l) => l > after && l <= vault!.indexRevision).sort((a, b) => a - b);
        const complete = labels.length === vault.indexRevision - after;
        return response(200, { indexRevision: vault.indexRevision, revisions: labels.map(indexLink), complete });
      }
      return response(200, { indexRevision: vault.indexRevision, revisions: [indexLink(vault.indexRevision)], complete: true });
    }
    const one = /^\/vault\/objects\/([0-9a-f]{64})$/.exec(path);
    if (one && method === 'GET') {
      const o = objects.get(one[1]);
      if (!o || o.current === null) return err(404, 'not_found');
      if (o.deleted) return err(404, 'deleted');
      const r = o.revisions.get(o.current)!;
      return response(200, { objectId: one[1], revision: o.current, size: r.size, current: true, url: `${R2}/${one[1]}/${o.current}`, expiresAt: '' });
    }
    if (one && method === 'DELETE') {
      const refused = await checkProof(req, method, pathAndQuery);
      if (refused) return refused;
      if (one[1] === vault.indexObjectId) return err(409, 'index_object');
      const o = objects.get(one[1]);
      if (!o) return err(404, 'not_found');
      o.deleted = true;
      return changing();
    }
    return err(404, 'not_found');
  }

  function handleR2(method: string, path: string, req: NetRequest): NetResponse {
    const m = /^\/([0-9a-f]{64})\/(\d+)$/.exec(path);
    const o = m ? objects.get(m[1]) : undefined;
    const r = o?.revisions.get(Number(m?.[2]));
    if (!m || !o || !r) return { ...response(404, undefined), status: 404 };
    if (method === 'PUT') {
      const there = files.get(path);
      if (there) {
        r.bytes = there; // R2 holds a file at this key: Mentor's HEAD check sees that one
        return response(412, undefined);
      }
      const bytes = req.body instanceof Uint8Array ? req.body.slice() : encoder.encode(String(req.body ?? ''));
      if (bytes.length !== r.size) return response(403, undefined); // content-length is signed
      r.bytes = bytes;
      files.set(path, bytes);
      return response(200, undefined);
    }
    if (withheld.has(m[1])) return response(404, undefined);
    const bad = corrupted.get(m[1]);
    if (bad && Number(m[2]) === o.current) return blob(bad);
    return r.bytes ? blob(r.bytes) : response(404, undefined);
  }

  const server: FakeVaultServer = {
    api: API,
    approveAll: true,
    offline: false,
    log,
    addToken: (token) => tokens.add(token),
    pairing: {},
    pairingRow(pairId) {
      const p = pairings.get(pairId);
      return p ? { status: p.status, cancelReason: p.cancelReason, holdsBox: p.box !== null, holdsKeys: p.newKey !== null || p.approverKey !== null } : null;
    },
    cancelPairing(pairId, reason) {
      const p = pairings.get(pairId);
      if (p && !ENDED.has(p.status)) {
        p.status = 'cancelled';
        p.cancelReason = reason;
        wipe(p);
      }
    },
    advance(ms) {
      clockOffset += ms;
    },
    fetchFor(token) {
      tokens.add(token);
      return async (url, req) => {
        if (server.offline) throw new TypeError('Failed to fetch');
        const u = new URL(url);
        log.push(`${req.method} ${u.origin === R2 ? 'r2' : u.pathname.replace('/api/app/v1', '')}`);
        if (u.origin === R2) return handleR2(req.method, u.pathname, req);
        if (req.headers.authorization !== `Bearer ${token}` || !tokens.has(token)) return err(401, 'unauthorized');
        return handleApi(req.method, u.pathname.replace('/api/app/v1', ''), u.searchParams, req, token);
      };
    },
    approve(token) {
      const c = confirms.get(token);
      if (c && c.status === 'pending') c.status = 'approved';
    },
    withhold(objectId, on = true) {
      if (on) withheld.add(objectId);
      else withheld.delete(objectId);
    },
    corrupt(objectId, bytes) {
      if (bytes) corrupted.set(objectId, bytes);
      else corrupted.delete(objectId);
    },
    backup() {
      const v = structuredClone(vault);
      const o = structuredClone(objects);
      return (sweep) => {
        vault = structuredClone(v);
        objects.clear();
        for (const [k, x] of structuredClone(o)) objects.set(k, x);
        if (sweep) for (const path of [...files.keys()]) {
          const [, id, rev] = path.split('/');
          if (!objects.get(id)?.revisions.has(Number(rev))) files.delete(path);
        }
      };
    },
    rollbackIndex(label) {
      if (!vault || !vault.history.has(label)) throw new Error('no such label');
      vault.indexRevision = label;
      for (const l of [...vault.history.keys()]) if (l > label) vault.history.delete(l);
      const at = vault.history.get(label)!;
      objects.get(at.objectId)!.current = at.upload;
    },
    loseSealKey() {
      sealed = false;
    },
    setRecords(records) {
      if (!vault) return;
      if (records.passwordWrap !== undefined) vault.passwordWrap = records.passwordWrap;
      if (records.codeWrap !== undefined) vault.codeWrap = records.codeWrap;
    },
    failNextCommit() {
      failCommit = true;
    },
    vault: () =>
      vault
        ? {
            indexRevision: vault.indexRevision,
            devices: vault.devices.size,
            objects: objects.size,
            wrongTries: vault.wrongTries,
            generation: vault.generation,
            hasCode: vault.codeWrap !== null,
            passwordWrap: vault.passwordWrap,
            removed: [...vault.devices].filter(([, d]) => d.removed).map(([id]) => id),
            deleted: false,
          }
        : deletedVault
          ? { indexRevision: 0, devices: 0, objects: 0, wrongTries: 0, generation: 0, hasCode: false, passwordWrap: '', removed: [], deleted: true }
          : null,
  };
  return server;
}

/** Test helper: a base64 of a few bytes, for corrupt(). */
export const someBytes = (text: string) => fromBase64(toBase64(encoder.encode(text)));
