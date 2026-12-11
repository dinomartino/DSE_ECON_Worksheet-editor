import { concat, constantTimeEqual, fromHex, readU32, toHex } from '@/vault/bytes';
import { hmacSha256, sha256 } from '@/vault/kdf';
import { fromBase64, toBase64 } from './core';
import type { NetFetch, NetRequest, NetResponse } from './net';

/**
 * A stand-in for Mentor's vault API (k-0857) in tests: the routes, codes and rules of Mentor
 * `docs/VAULT.md` (§ 3 proof MAC + single-use nonces, § 4 confirmations, § 5 unlock tries,
 * § 6 uploads, commit compare-and-swap, labels, history) and presigned R2 URLs on a fake host.
 * It checks the proof MAC from the description (as Mentor's own test does), so a framing slip
 * in the editor fails here. Faults for the hostile-server tests: `withhold`, `corrupt`,
 * `rollbackIndex`, `offline`, `failNextCommit`. Shipped code never imports it.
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
  devices: Map<string, { name: string; removed: boolean }>;
  indexRevision: number;
  /** label → upload revision of the index object */
  history: Map<number, number>;
  wrongTries: number;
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
  offline: boolean;
  /** The next commit answers 409 conflict as if another computer had just committed. */
  failNextCommit(): void;
  vault(): { indexRevision: number; devices: number; objects: number; wrongTries: number } | null;
  /** Every request seen: method + route (no query), for asserting what left the computer. */
  log: string[];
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
  const corrupted = new Map<string, Uint8Array<ArrayBuffer>>();
  let vault: Vault | null = null;
  let nonceCounter = 0;
  let failCommit = false;
  const log: string[] = [];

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
    hasCode: false,
    locked: false,
    createdAt: new Date(0).toISOString(),
    usage: { bytes: 0, quotaBytes: 1 << 30, objects: objects.size },
    devices: [...v.devices].map(([deviceId, d]) => ({
      deviceId,
      name: d.name,
      generation: v.generation,
      createdAt: new Date(0).toISOString(),
      lastSeenAt: new Date(0).toISOString(),
      removed: d.removed,
    })),
  });

  function kdfOf(wrapB64: string) {
    const r = fromBase64(wrapB64);
    return { memoryKib: readU32(r, 28), passes: readU32(r, 32), lanes: readU32(r, 36), salt: toHex(r.subarray(40, 72)) };
  }

  async function checkProof(req: NetRequest, method: string, pathAndQuery: string): Promise<NetResponse | null> {
    if (!vault) return err(404, 'no_vault');
    const header = req.headers['x-vault-proof'];
    const m = header ? /^v1\.([0-9a-f]{64})\.([0-9a-f]{64})$/.exec(header) : null;
    if (!m) return err(403, 'proof_required');
    if (!nonces.has(m[1])) return err(403, 'proof_nonce');
    nonces.delete(m[1]); // spent before the MAC is compared, as Mentor does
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

  const objectOf = (id: string): StoredObject => {
    let o = objects.get(id);
    if (!o) {
      o = { revisions: new Map(), current: null, last: 0, deleted: false };
      objects.set(id, o);
    }
    return o;
  };

  const indexLink = (label: number) => {
    const upload = vault!.history.get(label)!;
    const rev = objects.get(vault!.indexObjectId)!.revisions.get(upload)!;
    return { revision: label, upload, size: rev.size, url: `${R2}/${vault!.indexObjectId}/${upload}`, expiresAt: '' };
  };

  async function handleApi(method: string, path: string, query: URLSearchParams, req: NetRequest): Promise<NetResponse> {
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
        devices: new Map(device ? [[device.deviceId, { name: device.name, removed: false }]] : []),
        indexRevision: 0,
        history: new Map(),
        wrongTries: 0,
      };
      return response(200, { vault: view(vault), nextNonce: newNonce() });
    }
    if (!vault) return err(404, 'no_vault');
    if (method === 'GET' && path === '/vault/unlock') {
      return response(200, {
        vaultId: vault.vaultId,
        generation: vault.generation,
        kdf: kdfOf(vault.passwordWrap),
        hasCode: false,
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
      return response(200, { wrap: vault.passwordWrap, generation: vault.generation });
    }
    if (method === 'POST' && path === '/vault/devices') {
      const refused = await checkProof(req, method, pathAndQuery);
      if (refused) return refused;
      vault.devices.set(String(body.deviceId), { name: String(body.name), removed: false });
      return changing();
    }
    const upload = /^\/vault\/objects\/([0-9a-f]{64})\/upload$/.exec(path);
    if (method === 'POST' && upload) {
      const refused = await checkProof(req, method, pathAndQuery);
      if (refused) return refused;
      const size = Number(body.size);
      if (!Number.isInteger(size) || size < 233) return err(400, 'invalid_request', { field: 'size' });
      if (body.generation !== vault.generation) return err(409, 'generation_mismatch');
      const o = objectOf(upload[1]);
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
      for (const o of all) {
        const r = objects.get(o.objectId)?.revisions.get(o.revision);
        if (!r || !r.bytes) return err(409, 'upload_missing', { objectId: o.objectId, revision: o.revision });
        if (r.bytes.length !== r.size) return err(409, 'size_mismatch', { objectId: o.objectId, revision: o.revision });
        if (r.committed && o.objectId === vault.indexObjectId) return err(409, 'stale_revision');
      }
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
      vault.history.set(label, indexUpload);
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
      if (r.bytes) return response(412, undefined);
      const bytes = req.body instanceof Uint8Array ? req.body.slice() : encoder.encode(String(req.body ?? ''));
      if (bytes.length !== r.size) return response(403, undefined); // content-length is signed
      r.bytes = bytes;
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
    fetchFor(token) {
      tokens.add(token);
      return async (url, req) => {
        if (server.offline) throw new TypeError('Failed to fetch');
        const u = new URL(url);
        log.push(`${req.method} ${u.origin === R2 ? 'r2' : u.pathname.replace('/api/app/v1', '')}`);
        if (u.origin === R2) return handleR2(req.method, u.pathname, req);
        if (req.headers.authorization !== `Bearer ${token}` || !tokens.has(token)) return err(401, 'unauthorized');
        return handleApi(req.method, u.pathname.replace('/api/app/v1', ''), u.searchParams, req);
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
    rollbackIndex(label) {
      if (!vault || !vault.history.has(label)) throw new Error('no such label');
      vault.indexRevision = label;
      for (const l of [...vault.history.keys()]) if (l > label) vault.history.delete(l);
      const io = objects.get(vault.indexObjectId)!;
      io.current = vault.history.get(label)!;
    },
    failNextCommit() {
      failCommit = true;
    },
    vault: () =>
      vault
        ? { indexRevision: vault.indexRevision, devices: vault.devices.size, objects: objects.size, wrongTries: vault.wrongTries }
        : null,
  };
  return server;
}

/** Test helper: a base64 of a few bytes, for corrupt(). */
export const someBytes = (text: string) => fromBase64(toBase64(encoder.encode(text)));
