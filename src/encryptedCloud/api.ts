import { safeMentorUrl } from '@/ai/mentor';
import { toHex } from '@/vault/bytes';
import { sha256 } from '@/vault/kdf';
import type { VaultCore } from './core';
import type { NetFetch, NetResponse } from './net';

/**
 * Mentor's vault API (Mentor `docs/VAULT.md`, OpenAPI tag `vault`, 1.17.0), as the editor calls it.
 * Changing routes carry `X-Vault-Proof`: the MAC is made by the core (`requestProof`) over the exact
 * body bytes sent, with a single-use nonce from the last answer's `nextNonce` (or `POST /vault/nonce`).
 * A spent or expired nonce (`proof_nonce`) is replaced once and the request sent again.
 */

export type ConfirmAction = 'create' | 'forgot_password' | 'delete' | 'unlock_reset' | 'republish' | 'rekey' | 'reseal';

export interface VaultTries {
  hour: number;
  day: number;
}

/** A refused or failed call: `code` is Mentor's `error` field (`no_vault`, `conflict`, `wrong_proof` …). */
export class VaultApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly body: Record<string, unknown> = {},
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(`vault ${status} ${code}`);
    this.name = 'VaultApiError';
  }
  get triesLeft(): VaultTries | null {
    const t = this.body.triesLeft as Partial<VaultTries> | undefined;
    return t && typeof t.hour === 'number' && typeof t.day === 'number' ? { hour: t.hour, day: t.day } : null;
  }
}

/** The network itself failed (offline, DNS, CORS refused, a cut-off answer): what Mentor did, if anything, is unknown. */
export class VaultNetworkError extends Error {
  constructor(readonly detail: string) {
    super(`vault network: ${detail}`);
    this.name = 'VaultNetworkError';
  }
}

export interface VaultInfo {
  vaultId: string;
  generation: number;
  indexObjectId: string;
  indexRevision: number;
  hasCode: boolean;
  locked: boolean;
  usage: { bytes: number; quotaBytes: number | null; objects: number };
  devices: { deviceId: string; name: string; generation: number; lastSeenAt: string; removed: boolean }[];
  /** Mentor can open the records it keeps (false after a lost `VAULT_SEAL_KEY`, Mentor docs/VAULT.md § 13). */
  recordsReadable?: boolean;
}

/** The switch-over of a full key change (Mentor `POST /vault/rekey`, docs/VAULT.md § 12; esv1 § 11.3). */
export interface RekeyBody {
  generation: number;
  expectRevision: number;
  indexObjectId: string;
  index: { revision: number };
  objects: { objectId: string; revision: number }[];
  proofKey: string;
  passwordWrap: string;
  passwordProof: string;
  codeWrap: string | null;
  codeProof: string | null;
  devices: { deviceId: string; name: string }[];
  deviceId: string | null;
}

export interface UnlockInfoResponse {
  vaultId: string;
  generation: number;
  kdf: { memoryKib: number; passes: number; lanes: number; salt: string };
  hasCode: boolean;
  triesLeft: VaultTries;
  locked: boolean;
}

export interface UploadGrant {
  objectId: string;
  revision: number;
  url: string;
  method: 'PUT';
  headers: Record<string, string>;
}

export interface IndexRevisionLink {
  revision: number;
  upload: number;
  size: number;
  url: string;
}

export interface IndexList {
  indexRevision: number;
  revisions: IndexRevisionLink[];
  complete: boolean;
}

export interface ConfirmStart {
  code: string;
  url: string;
  token: string;
  expiresAt: string;
}

export type ConfirmState = 'pending' | 'approved' | 'denied' | 'used' | 'expired';

/** k-0864: one pairing as Mentor shows it to one side (docs/VAULT.md § 14). Each side sees what the other posted. */
export interface PairingView {
  pairId: string;
  status: 'open' | 'answered' | 'revealed' | 'sealed' | 'done' | 'cancelled' | 'replaced' | 'expired';
  generation: number;
  expiresAt: string;
  /** To the new computer: the approver's key (base64) and device id. */
  answer: { key: string; deviceId: string } | null;
  /** To the approver: the new computer's key (base64). */
  reveal: { key: string } | null;
  /** To the new computer: the sealed box (base64, 324 bytes). */
  box: string | null;
  cancelReason: string | null;
}

/** k-0864: the open request, as an approver lists it (`GET /vault/pair`). */
export interface PairRequestView {
  pairId: string;
  vaultId: string;
  generation: number;
  deviceId: string;
  commitment: string;
  status: string;
  requester: { platform: string; label: string | null; appVersion: string | null; signedInAt: string | null };
  requestedAt: string;
  expiresAt: string;
}

export type PairCancelReason = 'cancelled' | 'not_mine' | 'code_mismatch' | 'bad_message' | 'expired';

export interface CommitBody {
  expectRevision: number;
  revision?: number;
  index: { revision: number };
  objects: { objectId: string; revision: number }[];
  deviceId: string | null;
}

export interface VaultApiOptions {
  /** `MENTOR.api`: `https://host/api/app/v1`. */
  api: string;
  /** The vault-scope sign-in's token, or null when signed out. */
  token(): Promise<string | null>;
  core: Pick<VaultCore, 'requestProof'>;
  /** The one network door, `browserFetch` from `net.ts` (a fake in tests). */
  send: NetFetch;
}

const encoder = new TextEncoder();

/**
 * How long a request may take before it counts as a dropped line (k-1109). A Wi-Fi that goes without
 * closing the connection never answers, and sync, the computers list and Turn off would wait for ever.
 * Mentor's own answers are small; a sealed object gets time by its size, enough for a very slow line.
 */
export const ANSWER_MS = 60_000;
const SLOWEST_BYTES_PER_MS = 32;
export const blobMs = (size: number): number => ANSWER_MS + Math.ceil(size / SLOWEST_BYTES_PER_MS);
/** For a download whose size isn't known: the largest object there is (25 MiB). */
const UNKNOWN_SIZE = 25 * 1024 * 1024;

export interface VaultApi {
  getVault(): Promise<VaultInfo>;
  createVault(body: Record<string, unknown>, confirm: string): Promise<VaultInfo>;
  confirmStart(action: ConfirmAction): Promise<ConfirmStart>;
  confirmStatus(token: string): Promise<ConfirmState>;
  unlockInfo(): Promise<UnlockInfoResponse>;
  unlock(proof: string, confirm?: string): Promise<{ wrap: string; generation: number }>;
  registerDevice(deviceId: string, name: string): Promise<void>;
  uploadGrant(objectId: string, size: number, generation: number): Promise<UploadGrant>;
  commit(body: CommitBody, confirm?: string): Promise<{ indexRevision: number }>;
  index(query?: { after?: number; revision?: number }): Promise<IndexList>;
  objectLink(objectId: string): Promise<{ revision: number; size: number; url: string }>;
  deleteObject(objectId: string): Promise<void>;
  // k-0858
  /** PUT /vault/password: with `currentProof` (Change) or a `forgot_password` confirmation (Forgot). */
  setPassword(body: { passwordWrap: string; passwordProof: string; currentProof?: string }, confirm?: string): Promise<void>;
  setCode(body: { codeWrap: string; codeProof: string }): Promise<void>;
  deleteCode(): Promise<void>;
  /** POST /vault/unlock/code: the code wrap for a right code proof (same tries as the password). */
  unlockCode(proof: string, confirm?: string): Promise<{ wrap: string; generation: number }>;
  /** POST /vault/records: the exact current records, for a computer holding the key. */
  records(): Promise<{ passwordWrap: string; codeWrap: string | null }>;
  removeDevice(deviceId: string): Promise<void>;
  /** DELETE /vault (Start over): the `delete` confirmation; the proof key only when this computer has it. */
  deleteVault(confirm: string, withProof: boolean): Promise<void>;
  rekey(body: RekeyBody, confirm: string): Promise<{ generation: number; indexRevision: number }>;
  /**
   * POST /vault/reseal (Mentor docs/VAULT.md § 13): after Mentor lost `VAULT_SEAL_KEY`, the records it held,
   * with the `reseal` confirmation and the current password's proof instead of the (unreadable) proof key.
   */
  reseal(body: { generation: number; proofKey: string; passwordWrap: string; currentProof: string }, confirm: string): Promise<void>;
  // k-0864: adding a computer by approval (Mentor docs/VAULT.md § 14)
  /** N: a new request (replaces this vault's open one). */
  pairStart(body: { pairId: string; vaultId: string; generation: number; deviceId: string; commitment: string }): Promise<PairingView>;
  /** A: this vault's open request, if any. */
  pairOpen(): Promise<PairRequestView | null>;
  /** Either side: the pairing as this side may see it. */
  pairStatus(pairId: string): Promise<PairingView>;
  /** A: the answer (proof key). */
  pairAnswer(pairId: string, body: { key: string; deviceId: string }): Promise<PairingView>;
  /** N: its key, checked against the commitment by Mentor. */
  pairReveal(pairId: string, key: string): Promise<PairingView>;
  /** A: the sealed box (proof key). */
  pairBundle(pairId: string, box: string): Promise<PairingView>;
  pairCancel(pairId: string, reason: PairCancelReason): Promise<PairingView>;
  /** N: joined and registered (proof key, now held). */
  pairDone(pairId: string): Promise<PairingView>;
  /**
   * PUT sealed bytes to a presigned URL with the grant's headers. `taken`: a file is already at this
   * revision's key, and it may not be this one, so the caller asks for the next revision.
   */
  putBlob(grant: UploadGrant, bytes: Uint8Array<ArrayBuffer>): Promise<'stored' | 'taken'>;
  /** GET a presigned URL; null for 404 (withheld or gone). */
  getBlob(url: string, size?: number): Promise<Uint8Array<ArrayBuffer> | null>;
  /** Forget the held nonce (tests; a new sign-in). */
  reset(): void;
}

export function createVaultApi(options: VaultApiOptions): VaultApi {
  const apiPath = new URL(options.api).pathname.replace(/\/+$/, '');
  let nonce: string | null = null;

  const online = async <T>(work: () => Promise<T>): Promise<T> => {
    try {
      return await work();
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      throw new VaultNetworkError(error instanceof Error ? error.message : String(error));
    }
  };

  /** `work`, or a network failure once `ms` have passed: the request is dropped, answered or not. */
  const inTime = <T>(work: () => Promise<T>, ms: number, line: AbortController): Promise<T> =>
    online(
      () =>
        new Promise<T>((resolve, reject) => {
          const timer = setTimeout(() => {
            reject(new Error('timed out'));
            line.abort();
          }, ms);
          work()
            .then(resolve, reject)
            .finally(() => clearTimeout(timer));
        }),
    );

  /** The line can go while the body arrives too, after a good status: the same failure (k-1089). */
  const send = async (url: string, init: Parameters<NetFetch>[1], ms = ANSWER_MS): Promise<NetResponse> => {
    const line = new AbortController();
    const res = await inTime(() => options.send(url, { ...init, signal: line.signal }), ms, line);
    return {
      status: res.status,
      header: (name) => res.header(name),
      text: () => inTime(() => res.text(), ms, line),
      bytes: () => inTime(() => res.bytes(), ms, line),
    };
  };

  const readJson = async (res: NetResponse): Promise<Record<string, unknown>> => {
    const text = await res.text();
    if (!text) return {};
    try {
      const value = JSON.parse(text) as unknown;
      return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  };

  const refusal = async (res: NetResponse): Promise<VaultApiError> => {
    const body = await readJson(res);
    const retry = Number(res.header('retry-after'));
    const code = typeof body.error === 'string' ? body.error : `http_${res.status}`;
    return new VaultApiError(res.status, code, body, Number.isFinite(retry) && retry > 0 ? retry : null);
  };

  const keepNonce = (body: Record<string, unknown>) => {
    const next = body.nextNonce as { nonce?: unknown } | undefined;
    if (next && typeof next.nonce === 'string' && /^[0-9a-f]{64}$/.test(next.nonce)) nonce = next.nonce;
  };

  async function call(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    route: string,
    options2: { body?: unknown; proof?: boolean; confirm?: string; retried?: boolean } = {},
  ): Promise<Record<string, unknown>> {
    const token = await options.token();
    if (!token) throw new VaultApiError(401, 'unauthorized');
    const text = options2.body === undefined ? '' : JSON.stringify(options2.body);
    const headers: Record<string, string> = { authorization: `Bearer ${token}` };
    if (options2.body !== undefined) headers['content-type'] = 'application/json';
    if (options2.confirm) headers['x-vault-confirm'] = options2.confirm;
    if (options2.proof) {
      if (!nonce) {
        const fresh = await call('POST', '/vault/nonce');
        nonce = typeof fresh.nonce === 'string' ? fresh.nonce : null;
        if (!nonce) throw new VaultApiError(500, 'bad_nonce');
      }
      const used = nonce;
      nonce = null; // single use, whatever the answer
      const bodySha256 = toHex(await sha256(encoder.encode(text)));
      const mac = await options.core.requestProof({ nonce: used, method, path: `${apiPath}${route}`, bodySha256 });
      headers['x-vault-proof'] = `v1.${used}.${mac}`;
    }
    const res = await send(`${options.api}${route}`, { method, headers, ...(text ? { body: text } : {}) });
    if (res.status >= 200 && res.status < 300) {
      const body = await readJson(res);
      keepNonce(body);
      return body;
    }
    const error = await refusal(res);
    keepNonce(error.body);
    if (options2.proof && error.code === 'proof_nonce' && !options2.retried) {
      nonce = null;
      return call(method, route, { ...options2, retried: true });
    }
    throw error;
  }

  const readVault = (body: Record<string, unknown>): VaultInfo => {
    const v = body.vault as VaultInfo | undefined;
    if (!v || typeof v.vaultId !== 'string' || typeof v.indexRevision !== 'number') throw new VaultApiError(500, 'bad_answer');
    return v;
  };

  const readPairing = (body: Record<string, unknown>): PairingView => {
    const p = body.pairing as PairingView | undefined;
    if (!p || typeof p.pairId !== 'string' || typeof p.status !== 'string') throw new VaultApiError(500, 'bad_answer');
    return { ...p, answer: p.answer ?? null, reveal: p.reveal ?? null, box: p.box ?? null, cancelReason: p.cancelReason ?? null };
  };

  return {
    async getVault() {
      return readVault(await call('GET', '/vault'));
    },
    async createVault(body, confirm) {
      return readVault(await call('POST', '/vault', { body, confirm }));
    },
    async confirmStart(action) {
      const b = await call('POST', '/vault/confirm', { body: { action } });
      // It opens in the teacher's browser, to be signed in to: only ever a page of Mentor's.
      const url = safeMentorUrl(b.url, options.api);
      if (typeof b.token !== 'string' || typeof b.code !== 'string' || !url) {
        throw new VaultApiError(500, 'bad_answer');
      }
      return { code: b.code, url, token: b.token, expiresAt: String(b.expiresAt ?? '') };
    },
    async confirmStatus(token) {
      const b = await call('GET', '/vault/confirm', { confirm: token });
      return (typeof b.status === 'string' ? b.status : 'pending') as ConfirmState;
    },
    async unlockInfo() {
      return (await call('GET', '/vault/unlock')) as unknown as UnlockInfoResponse;
    },
    async unlock(proof, confirm) {
      const b = await call('POST', '/vault/unlock', { body: { proof }, ...(confirm ? { confirm } : {}) });
      if (typeof b.wrap !== 'string' || typeof b.generation !== 'number') throw new VaultApiError(500, 'bad_answer');
      return { wrap: b.wrap, generation: b.generation };
    },
    async registerDevice(deviceId, name) {
      await call('POST', '/vault/devices', { body: { deviceId, name }, proof: true });
    },
    async uploadGrant(objectId, size, generation) {
      const b = await call('POST', `/vault/objects/${objectId}/upload`, { body: { size, generation }, proof: true });
      if (typeof b.url !== 'string' || typeof b.revision !== 'number') throw new VaultApiError(500, 'bad_answer');
      const headers: Record<string, string> = {};
      if (b.headers && typeof b.headers === 'object') {
        for (const [k, v] of Object.entries(b.headers as Record<string, unknown>)) if (typeof v === 'string') headers[k] = v;
      }
      return { objectId, revision: b.revision, url: b.url, method: 'PUT', headers };
    },
    async commit(body, confirm) {
      const b = await call('POST', '/vault/index/commit', { body, proof: true, ...(confirm ? { confirm } : {}) });
      if (typeof b.indexRevision !== 'number') throw new VaultApiError(500, 'bad_answer');
      return { indexRevision: b.indexRevision };
    },
    async index(query = {}) {
      const q = query.after !== undefined ? `?after=${query.after}` : query.revision !== undefined ? `?revision=${query.revision}` : '';
      const b = await call('GET', `/vault/index${q}`);
      if (typeof b.indexRevision !== 'number' || !Array.isArray(b.revisions)) throw new VaultApiError(500, 'bad_answer');
      return { indexRevision: b.indexRevision, revisions: b.revisions as IndexRevisionLink[], complete: b.complete !== false };
    },
    async objectLink(objectId) {
      const b = await call('GET', `/vault/objects/${objectId}`);
      if (typeof b.url !== 'string' || typeof b.revision !== 'number') throw new VaultApiError(500, 'bad_answer');
      return { revision: b.revision, size: Number(b.size), url: b.url };
    },
    async deleteObject(objectId) {
      await call('DELETE', `/vault/objects/${objectId}`, { proof: true });
    },
    async setPassword(body, confirm) {
      await call('PUT', '/vault/password', { body, proof: true, ...(confirm ? { confirm } : {}) });
    },
    async setCode(body) {
      await call('PUT', '/vault/code', { body, proof: true });
    },
    async deleteCode() {
      await call('DELETE', '/vault/code', { proof: true });
    },
    async unlockCode(proof, confirm) {
      const b = await call('POST', '/vault/unlock/code', { body: { proof }, ...(confirm ? { confirm } : {}) });
      if (typeof b.wrap !== 'string' || typeof b.generation !== 'number') throw new VaultApiError(500, 'bad_answer');
      return { wrap: b.wrap, generation: b.generation };
    },
    async records() {
      const b = await call('POST', '/vault/records', { body: {}, proof: true });
      if (typeof b.passwordWrap !== 'string' || (b.codeWrap !== null && typeof b.codeWrap !== 'string')) {
        throw new VaultApiError(500, 'bad_answer');
      }
      return { passwordWrap: b.passwordWrap, codeWrap: b.codeWrap as string | null };
    },
    async removeDevice(deviceId) {
      await call('DELETE', `/vault/devices/${deviceId}`, { proof: true });
    },
    async deleteVault(confirm, withProof) {
      await call('DELETE', '/vault', { confirm, proof: withProof });
      nonce = null;
    },
    async rekey(body, confirm) {
      const b = await call('POST', '/vault/rekey', { body, proof: true, confirm });
      if (typeof b.generation !== 'number' || typeof b.indexRevision !== 'number') throw new VaultApiError(500, 'bad_answer');
      return { generation: b.generation, indexRevision: b.indexRevision };
    },
    async reseal(body, confirm) {
      await call('POST', '/vault/reseal', { body, confirm });
    },
    async pairStart(body) {
      return readPairing(await call('POST', '/vault/pair', { body }));
    },
    async pairOpen() {
      const b = await call('GET', '/vault/pair');
      const r = b.request as PairRequestView | null | undefined;
      if (r === null || r === undefined) return null;
      if (typeof r.pairId !== 'string' || typeof r.commitment !== 'string' || typeof r.generation !== 'number') throw new VaultApiError(500, 'bad_answer');
      return r;
    },
    async pairStatus(pairId) {
      return readPairing(await call('GET', `/vault/pair/${pairId}`));
    },
    async pairAnswer(pairId, body) {
      return readPairing(await call('POST', `/vault/pair/${pairId}/answer`, { body, proof: true }));
    },
    async pairReveal(pairId, key) {
      return readPairing(await call('POST', `/vault/pair/${pairId}/reveal`, { body: { key } }));
    },
    async pairBundle(pairId, box) {
      return readPairing(await call('POST', `/vault/pair/${pairId}/bundle`, { body: { box }, proof: true }));
    },
    async pairCancel(pairId, reason) {
      return readPairing(await call('POST', `/vault/pair/${pairId}/cancel`, { body: { reason } }));
    },
    async pairDone(pairId) {
      return readPairing(await call('POST', `/vault/pair/${pairId}/done`, { body: {}, proof: true }));
    },
    async putBlob(grant, bytes) {
      const res = await send(grant.url, { method: 'PUT', headers: grant.headers, body: bytes }, blobMs(bytes.length));
      // 412: something is already at this revision's key (write-once, Mentor docs/VAULT.md § 6). Mostly
      // this same PUT sent twice by the network; but after Mentor restores its database the revision
      // numbers start again below files that are still there, and those hold another computer's bytes (k-1132).
      if (res.status === 412) return 'taken';
      if (res.status < 200 || res.status >= 300) throw new VaultApiError(res.status, `upload_${res.status}`);
      return 'stored';
    },
    async getBlob(url, size = UNKNOWN_SIZE) {
      const res = await send(url, { method: 'GET', headers: {} }, blobMs(size));
      if (res.status === 404) return null;
      if (res.status < 200 || res.status >= 300) throw new VaultApiError(res.status, `download_${res.status}`);
      return res.bytes();
    },
    reset() {
      nonce = null;
    },
  };
}
