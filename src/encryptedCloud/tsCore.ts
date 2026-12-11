import { concat, constantTimeEqual, fromHex, systemRandom, toHex, type RandomSource } from '@/vault/bytes';
import { sealDeviceName } from '@/vault/deviceName';
import { fail } from '@/vault/errors';
import {
  acceptIndex,
  buildNextIndex,
  indexObjectId,
  sealIndex,
  type ParsedIndex,
} from '@/vault/index';
import { hmacSha256, objectId, proofKey, sha256 } from '@/vault/kdf';
import { openObject, sealObject } from '@/vault/object';
import {
  DEFAULT_KDF_SETTINGS,
  openPasswordWrap,
  passwordUnlockProof,
  sealPasswordWrap,
  type KdfSettings,
} from '@/vault/password';
import type { JsonObject } from '@/vault/strictJson';
import {
  fromBase64,
  toBase64,
  type AcceptInput,
  type AcceptOutput,
  type CoreStatus,
  type CreatedVault,
  type NextIndexInput,
  type Sealed,
  type UnlockInfo,
  type UnlockedVault,
  type VaultCore,
} from './core';

/**
 * `VaultCore` over `src/vault/` (k-0857): the reference the Rust core (`src-tauri/src/vault_app.rs`)
 * follows, and the core of the tests and the two-computer harness. **Not used by the app**: there
 * the key stays in Rust (PLAN § 3.1). The key lives in this object's memory; `keep` hands it to a
 * `KeyShelf` (a test's stand-in for the keychain) so a "restart" can load it again.
 */

/** What `keep` stores: the whole of what a computer needs to come back unlocked. */
export interface KeptVault {
  vaultId: string;
  generation: number;
  deviceId: string;
  minGeneration: number;
  /** VK, hex. */
  vk: string;
  /** SHA-256 of the current password wrap, hex (the first index names it). */
  passwordWrapSha256: string;
}

export interface KeyShelf {
  get(): KeptVault | null;
  set(kept: KeptVault | null): void;
}

export function memoryShelf(initial: KeptVault | null = null): KeyShelf {
  let kept = initial;
  return {
    get: () => (kept ? { ...kept } : null),
    set: (next) => {
      kept = next ? { ...next } : null;
    },
  };
}

interface Held {
  vk: Uint8Array;
  vaultId: Uint8Array;
  generation: number;
  deviceId: string;
  minGeneration: number;
  passwordWrapSha256: string;
}

interface Accepted {
  index: ParsedIndex;
  sha256: string;
  dk: Uint8Array;
  wrap: Uint8Array;
}

export interface TsCoreOptions {
  shelf?: KeyShelf;
  random?: RandomSource;
  /** Argon2id settings for new wraps; default the frozen 256 MiB/3/4 (tests pass the 64 MiB floor). */
  kdf?: KdfSettings;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export function tsVaultCore(options: TsCoreOptions = {}): VaultCore & { held(): KeptVault | null } {
  const shelf = options.shelf ?? memoryShelf();
  const random = options.random ?? systemRandom;
  const kdfSettings = options.kdf ?? DEFAULT_KDF_SETTINGS;

  let held: Held | null = null;
  let kept = false;
  let accepted: Accepted | null = null;
  /** DK and its wrap per paper object id, from an open or a seal this session (esv1 § 6.3). */
  const dks = new Map<string, { dk: Uint8Array; wrap: Uint8Array }>();
  let unlocking: { password: string; info: UnlockInfo } | null = null;

  const fromShelf = shelf.get();
  if (fromShelf) {
    held = {
      vk: fromHex(fromShelf.vk),
      vaultId: fromHex(fromShelf.vaultId),
      generation: fromShelf.generation,
      deviceId: fromShelf.deviceId,
      minGeneration: fromShelf.minGeneration,
      passwordWrapSha256: fromShelf.passwordWrapSha256,
    };
    kept = true;
  }

  const need = (): Held => held ?? fail('unknown_generation', 'no vault key on this computer');
  const keptForm = (h: Held): KeptVault => ({
    vaultId: toHex(h.vaultId),
    generation: h.generation,
    deviceId: h.deviceId,
    minGeneration: h.minGeneration,
    vk: toHex(h.vk),
    passwordWrapSha256: h.passwordWrapSha256,
  });
  const fresh = (h: Held) => {
    held = h;
    kept = false;
    accepted = null;
    dks.clear();
  };

  return {
    held: () => (held ? keptForm(held) : null),

    async status(): Promise<CoreStatus> {
      if (!held) return { unlocked: false, kept: false };
      return {
        unlocked: true,
        kept,
        vaultId: toHex(held.vaultId),
        generation: held.generation,
        deviceId: held.deviceId,
        minGeneration: held.minGeneration,
      };
    },

    async create({ password, deviceName }): Promise<CreatedVault> {
      const vk = random(32);
      const vaultId = random(16);
      const deviceId = random(16);
      const generation = 1;
      const wrap = await sealPasswordWrap({ password, vk, vaultId, generation, settings: kdfSettings, random });
      const deviceRecord = await sealDeviceName({ vk, vaultId, generation, deviceId, name: deviceName, random });
      fresh({
        vk,
        vaultId,
        generation,
        deviceId: toHex(deviceId),
        minGeneration: 1,
        passwordWrapSha256: toHex(await sha256(wrap.record)),
      });
      return {
        vaultId: toHex(vaultId),
        generation,
        deviceId: toHex(deviceId),
        indexObjectId: toHex(await indexObjectId(vk, vaultId, generation)),
        proofKey: toHex(await proofKey(vk, vaultId, generation)),
        passwordWrap: toBase64(wrap.record),
        passwordProof: toHex(wrap.unlockProof),
        deviceRecord: toBase64(deviceRecord),
      };
    },

    async unlockProof({ password, info }): Promise<string> {
      const proof = await passwordUnlockProof({
        password,
        vaultId: fromHex(info.vaultId),
        generation: info.generation,
        settings: { memoryKiB: info.kdf.memoryKiB, passes: info.kdf.passes, lanes: info.kdf.lanes },
        salt: fromHex(info.kdf.salt),
      });
      unlocking = { password, info };
      return toHex(proof);
    },

    async unlock({ wrap, deviceName }): Promise<UnlockedVault> {
      const pending = unlocking ?? fail('wrong_password', 'unlockProof first');
      const record = fromBase64(wrap);
      const vaultId = fromHex(pending.info.vaultId);
      const opened = await openPasswordWrap({ record, password: pending.password, vaultId, minGeneration: 1 });
      // The record Mentor released must be the one the proof was made for (§ 4.5).
      const salt = record.subarray(40, 72);
      if (
        opened.generation !== pending.info.generation ||
        !constantTimeEqual(salt, fromHex(pending.info.kdf.salt)) ||
        opened.settings.memoryKiB !== pending.info.kdf.memoryKiB ||
        opened.settings.passes !== pending.info.kdf.passes ||
        opened.settings.lanes !== pending.info.kdf.lanes
      ) {
        fail('wrong_password', 'record is not the one the proof was made for');
      }
      unlocking = null;
      const deviceId = random(16);
      const deviceRecord = await sealDeviceName({
        vk: opened.vk,
        vaultId,
        generation: opened.generation,
        deviceId,
        name: deviceName,
        random,
      });
      fresh({
        vk: opened.vk,
        vaultId,
        generation: opened.generation,
        deviceId: toHex(deviceId),
        minGeneration: opened.generation,
        passwordWrapSha256: toHex(await sha256(record)),
      });
      return { vaultId: pending.info.vaultId, generation: opened.generation, deviceId: toHex(deviceId), deviceRecord: toBase64(deviceRecord) };
    },

    async newDevice({ deviceName }) {
      const h = need();
      const deviceId = random(16);
      const deviceRecord = await sealDeviceName({
        vk: h.vk,
        vaultId: h.vaultId,
        generation: h.generation,
        deviceId,
        name: deviceName,
        random,
      });
      h.deviceId = toHex(deviceId);
      accepted = null;
      if (kept) shelf.set(keptForm(h));
      return { deviceId: h.deviceId, deviceRecord: toBase64(deviceRecord) };
    },

    async keep() {
      shelf.set(keptForm(need()));
      kept = true;
    },

    async forget() {
      held = null;
      kept = false;
      accepted = null;
      unlocking = null;
      dks.clear();
      shelf.set(null);
    },

    async objectId(key) {
      const h = need();
      return toHex(await objectId(h.vk, h.vaultId, h.generation, 1, key));
    },

    async indexObjectId() {
      const h = need();
      return toHex(await indexObjectId(h.vk, h.vaultId, h.generation));
    },

    async sealPaper(key, text): Promise<Sealed> {
      const h = need();
      const oid = await objectId(h.vk, h.vaultId, h.generation, 1, key);
      const reuse = dks.get(toHex(oid));
      const sealed = await sealObject({
        vk: h.vk,
        vaultId: h.vaultId,
        generation: h.generation,
        kind: 1,
        objectId: oid,
        document: encoder.encode(text),
        ...(reuse ? { reuse } : {}),
        random,
      });
      dks.set(toHex(oid), { dk: sealed.dk, wrap: sealed.wrap });
      return { bytes: toBase64(sealed.bytes), sha256: toHex(await sha256(sealed.bytes)), size: sealed.bytes.length };
    },

    async openPaper(key, bytes) {
      const h = need();
      const oid = await objectId(h.vk, h.vaultId, h.generation, 1, key);
      const opened = await openObject({
        bytes: fromBase64(bytes),
        vk: h.vk,
        vaultId: h.vaultId,
        generation: h.generation,
        minGeneration: h.minGeneration,
        expectedKind: 1,
        expectedObjectId: oid,
      });
      dks.set(toHex(oid), { dk: opened.dk, wrap: opened.wrap });
      let text: string;
      try {
        text = decoder.decode(opened.document);
      } catch {
        return fail('bad_length', 'paper is not UTF-8');
      }
      return text;
    },

    async acceptIndex(input: AcceptInput): Promise<AcceptOutput> {
      const h = need();
      if (input.state.deviceId !== h.deviceId) fail('index_foreign_writer', 'state of another device id');
      const pendingObject = input.pendingObject === null ? null : fromBase64(input.pendingObject);
      const result = await acceptIndex({
        reader: { vk: h.vk, vaultId: h.vaultId, generation: h.generation, minGeneration: h.minGeneration },
        state: input.state,
        bytes: fromBase64(input.bytes),
        serverRevision: input.serverRevision,
        intermediates: input.intermediates === null ? null : input.intermediates.map(fromBase64),
        daysSinceLastAccept: input.daysSinceLastAccept,
        fetchRevision: async (revision) =>
          pendingObject && input.state.pending?.revision === revision ? pendingObject : null,
      });
      accepted = { index: result.index, sha256: result.sha256, dk: result.dk, wrap: result.wrap };
      if (result.state.minGeneration > h.minGeneration) {
        h.minGeneration = result.state.minGeneration;
        if (kept) shelf.set(keptForm(h));
      }
      return {
        state: result.state,
        revision: result.index.revision,
        sha256: result.sha256,
        entries: result.index.entries.map(({ key, objectId: oid, sha256: sha, size, deleted }) => ({
          key,
          objectId: oid,
          sha256: sha,
          size,
          deleted,
        })),
        devices: { ...result.index.devices },
        note: result.note,
      };
    },

    async sealNextIndex({ upserts, tombstones }: NextIndexInput): Promise<Sealed & { revision: number }> {
      const h = need();
      const withIds = await Promise.all(
        upserts.map(async (u) => ({
          key: u.key,
          objectId: toHex(await objectId(h.vk, h.vaultId, h.generation, 1, u.key)),
          sha256: u.sha256,
          size: u.size,
        })),
      );
      let document: JsonObject;
      if (accepted) {
        document = buildNextIndex({
          accepted: accepted.index,
          acceptedSha256: accepted.sha256,
          deviceId: h.deviceId,
          upserts: withIds,
          tombstones,
        });
      } else {
        // The very first index (revision 1, esv1 § 8.2): no prev, only this computer.
        document = {
          format: 'esv1-index',
          version: 1,
          vaultId: toHex(h.vaultId),
          generation: h.generation,
          minGeneration: h.minGeneration,
          revision: 1,
          prev: null,
          writer: h.deviceId,
          devices: { [h.deviceId]: { revision: 1 } },
          passwordWrap: h.passwordWrapSha256,
          codeWrap: null,
          entries: withIds.map((u) => ({ ...u, deleted: false })),
        };
      }
      const sealed = await sealIndex({
        document,
        vk: h.vk,
        vaultId: h.vaultId,
        generation: h.generation,
        ...(accepted ? { reuse: { dk: accepted.dk, wrap: accepted.wrap } } : {}),
        random,
      });
      return {
        bytes: toBase64(sealed.bytes),
        sha256: sealed.sha256,
        size: sealed.bytes.length,
        revision: document.revision as number,
      };
    },

    async requestProof({ nonce, method, path, bodySha256 }) {
      const h = need();
      const pk = await proofKey(h.vk, h.vaultId, h.generation);
      const nonceBytes = fromHex(nonce);
      const bodyHash = fromHex(bodySha256);
      if (nonceBytes.length !== 32 || bodyHash.length !== 32 || /\0/.test(path)) throw new Error('bad proof input');
      const mac = await hmacSha256(
        pk,
        concat(encoder.encode('esv1 request\0'), nonceBytes, encoder.encode(`${method.toUpperCase()}\0${path}\0`), bodyHash),
      );
      return toHex(mac);
    },
  };
}
