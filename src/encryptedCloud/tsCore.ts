import { concat, constantTimeEqual, fromHex, readU32, systemRandom, toHex, type RandomSource } from '@/vault/bytes';
import { codeUnlockProof, decodeBackupCode, encodeBackupCode, newCodeSecret, openCodeWrap, sealCodeWrap } from '@/vault/backupCode';
import { openDeviceName, sealDeviceName } from '@/vault/deviceName';
import { fail, VaultError } from '@/vault/errors';
import {
  acceptIndex,
  buildNextIndex,
  buildRepublishedIndex,
  indexObjectId,
  openIndex,
  sealIndex,
  type ParsedIndex,
} from '@/vault/index';
import { hmacSha256, objectId, proofKey, sha256 } from '@/vault/kdf';
import { openObject, sealObject } from '@/vault/object';
import { PairApprover, PairNew } from '@/vault/pair';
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
  type DeviceRecord,
  type NewPasswordWrap,
  type NextIndexInput,
  type PairJoined,
  type RekeyStart,
  type RepublishInput,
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
  /** This computer's copy of the current password record, base64 (k-0858: the remember check). */
  passwordWrap?: string;
  /** The previous generation's VK, hex, kept read-only for the chain walk across a key change (§ 8.5 rule 4). */
  previousVk?: string;
  previousGeneration?: number;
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
  passwordWrap: Uint8Array | null;
  previous: { vk: Uint8Array; generation: number } | null;
}

/** A key change in progress (esv1 § 11.3): the new generation, beside the held one until the switch-over. */
interface PendingRekey {
  vk: Uint8Array;
  generation: number;
  passwordWrap: Uint8Array;
  passwordWrapSha256: string;
  codeWrapSha256: string | null;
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
  /** A monotonic clock in seconds, for the pairing's 600 s (k-0864); default `performance.now()`. */
  clock?: () => number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

const plainEntries = (index: ParsedIndex) =>
  index.entries.map(({ key, objectId: oid, sha256: sha, size, deleted }) => ({ key, objectId: oid, sha256: sha, size, deleted }));

export function tsVaultCore(options: TsCoreOptions = {}): VaultCore & { held(): KeptVault | null } {
  const shelf = options.shelf ?? memoryShelf();
  const random = options.random ?? systemRandom;
  const kdfSettings = options.kdf ?? DEFAULT_KDF_SETTINGS;
  const clock = options.clock ?? (() => performance.now() / 1000);

  let held: Held | null = null;
  let kept = false;
  let accepted: Accepted | null = null;
  /** DK and its wrap per paper object id, from an open or a seal this session (esv1 § 6.3). */
  const dks = new Map<string, { dk: Uint8Array; wrap: Uint8Array }>();
  let unlocking: { password: string; info: UnlockInfo } | null = null;
  let unlockingCode: { secret: Uint8Array; vaultId: string; generation: number } | null = null;
  let pendingPassword: { record: Uint8Array; sha256: string } | null = null;
  let rekey: PendingRekey | null = null;
  /** k-0864: one pairing per side, in memory only, with the moment its 600 s started. */
  let pairNew: { started: number; pairId: string; side: PairNew } | null = null;
  let pairApprover: { started: number; pairId: string; side: PairApprover } | null = null;

  const fromShelf = shelf.get();
  if (fromShelf) {
    held = {
      vk: fromHex(fromShelf.vk),
      vaultId: fromHex(fromShelf.vaultId),
      generation: fromShelf.generation,
      deviceId: fromShelf.deviceId,
      minGeneration: fromShelf.minGeneration,
      passwordWrapSha256: fromShelf.passwordWrapSha256,
      passwordWrap: fromShelf.passwordWrap ? fromBase64(fromShelf.passwordWrap) : null,
      previous:
        fromShelf.previousVk && fromShelf.previousGeneration
          ? { vk: fromHex(fromShelf.previousVk), generation: fromShelf.previousGeneration }
          : null,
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
    ...(h.passwordWrap ? { passwordWrap: toBase64(h.passwordWrap) } : {}),
    ...(h.previous ? { previousVk: toHex(h.previous.vk), previousGeneration: h.previous.generation } : {}),
  });
  const fresh = (h: Held) => {
    held = h;
    kept = false;
    accepted = null;
    dks.clear();
    pendingPassword = null;
    rekey = null;
    pairNew = null;
    pairApprover = null;
  };
  const rekeep = (h: Held) => {
    if (kept) shelf.set(keptForm(h));
  };

  /**
   * What an unlock (password or code) leads to: a new device id, or with `again` on a computer that
   * already holds this vault's key, the same device id and the old key kept as the previous one.
   */
  const afterUnlock = async (
    vaultIdHex: string,
    opened: { generation: number; vk: Uint8Array },
    deviceName: string,
    again: boolean,
    passwordWrap: Uint8Array | null,
    chosenDeviceId: Uint8Array | null = null,
  ): Promise<UnlockedVault> => {
    const vaultId = fromHex(vaultIdHex);
    const same = again && held !== null && constantTimeEqual(held.vaultId, vaultId);
    const prior = same ? held : null;
    if (prior && opened.generation < prior.minGeneration) fail('old_generation');
    const deviceId = prior ? fromHex(prior.deviceId) : (chosenDeviceId ?? random(16));
    let previous: Held['previous'] = null;
    if (prior && opened.generation === prior.generation + 1) previous = { vk: prior.vk, generation: prior.generation };
    else if (prior && opened.generation === prior.generation) previous = prior.previous;
    const deviceRecord = await sealDeviceName({
      vk: opened.vk,
      vaultId,
      generation: opened.generation,
      deviceId,
      name: deviceName,
      random,
    });
    const wasKept = kept;
    const priorAccepted = accepted;
    fresh({
      vk: opened.vk,
      vaultId,
      generation: opened.generation,
      deviceId: toHex(deviceId),
      minGeneration: Math.max(opened.generation, prior?.minGeneration ?? 1),
      passwordWrapSha256: passwordWrap ? toHex(await sha256(passwordWrap)) : (prior?.passwordWrapSha256 ?? ''),
      passwordWrap,
      previous,
    });
    if (prior) {
      // Same computer, same vault: still kept where it was; the accepted index of the same
      // generation stays (another generation's can't be built on).
      kept = wasKept;
      if (priorAccepted && opened.generation === prior.generation) accepted = priorAccepted;
      if (held) rekeep(held);
    }
    return { vaultId: vaultIdHex, generation: opened.generation, deviceId: toHex(deviceId), deviceRecord: toBase64(deviceRecord) };
  };

  /** Settings for a new password record: the current record's when at least the default, else the default. */
  const settingsFor = (h: Held): KdfSettings => {
    if (!h.passwordWrap) return kdfSettings;
    const r = h.passwordWrap;
    const cur = { memoryKiB: readU32(r, 28), passes: readU32(r, 32), lanes: readU32(r, 36) };
    return cur.memoryKiB >= kdfSettings.memoryKiB && cur.passes >= kdfSettings.passes ? cur : kdfSettings;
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
        passwordRecord: held.passwordWrap !== null,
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
        passwordWrap: wrap.record,
        previous: null,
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

    async unlockProof({ password, info, again }): Promise<string> {
      if (again && held) {
        // Unlocking again is the one time a set-up computer sends a new unlock proof (§ 11.3 step
        // 6): settings weaker than this computer knows would make it a cheaper guessing target.
        const own = held.passwordWrap;
        const floor = own
          ? { m: Math.min(readU32(own, 28), kdfSettings.memoryKiB), t: Math.min(readU32(own, 32), kdfSettings.passes) }
          : { m: kdfSettings.memoryKiB, t: kdfSettings.passes };
        if (info.kdf.memoryKiB < floor.m || info.kdf.passes < floor.t) fail('weak_kdf_settings');
      }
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

    async unlock({ wrap, deviceName, again }): Promise<UnlockedVault> {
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
      return afterUnlock(pending.info.vaultId, opened, deviceName, again === true, record);
    },

    async codeUnlockProof({ code, info }) {
      const secret = decodeBackupCode(code); // § 5.4 step 1: a mistyped code throws here
      const proof = await codeUnlockProof(secret, fromHex(info.vaultId), info.generation);
      unlockingCode = { secret, vaultId: info.vaultId, generation: info.generation };
      return toHex(proof);
    },

    async unlockByCode({ wrap, deviceName, again }) {
      const pending = unlockingCode ?? fail('wrong_code', 'codeUnlockProof first');
      const record = fromBase64(wrap);
      const opened = await openCodeWrap({
        record,
        code: encodeBackupCode(pending.secret),
        vaultId: fromHex(pending.vaultId),
        minGeneration: 1,
      });
      // The record Mentor released must be the one the proof was made for (Q = vault id ‖ generation).
      if (opened.generation !== pending.generation) fail('wrong_code', 'record is not the one the proof was made for');
      unlockingCode = null;
      // No password record here: a computer unlocked by its code sets a new password next.
      return afterUnlock(pending.vaultId, opened, deviceName, again === true, null);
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
      pairApprover = null;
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
      unlockingCode = null;
      pendingPassword = null;
      rekey = null;
      pairNew = null;
      pairApprover = null;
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
        reader: {
          vk: h.vk,
          vaultId: h.vaultId,
          generation: h.generation,
          minGeneration: h.minGeneration,
          ...(h.previous ? { previous: h.previous } : {}),
        },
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
        entries: plainEntries(result.index),
        devices: { ...result.index.devices },
        wraps: { passwordWrap: result.index.passwordWrap, codeWrap: result.index.codeWrap },
        note: result.note,
      };
    },

    async sealNextIndex({ upserts, tombstones, removeDevices, passwordWrap, codeWrap }: NextIndexInput): Promise<Sealed & { revision: number }> {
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
          ...(removeDevices?.length ? { removeDevices } : {}),
          ...(passwordWrap !== undefined ? { passwordWrap } : {}),
          ...(codeWrap !== undefined ? { codeWrap: codeWrap.sha256 } : {}),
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
          passwordWrap: passwordWrap ?? h.passwordWrapSha256,
          codeWrap: codeWrap?.sha256 ?? null,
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

    async readIndex({ bytes }) {
      const { index } = await openIndex(fromBase64(bytes), need());
      return { entries: plainEntries(index), devices: { ...index.devices } };
    },

    async sealRepublish({ state, head, serverRevision, upserts, vouch }: RepublishInput): Promise<Sealed & { revision: number }> {
      const h = need();
      if (state.deviceId !== h.deviceId) fail('index_foreign_writer');
      const opened = await openIndex(fromBase64(head), {
        vk: h.vk,
        vaultId: h.vaultId,
        generation: h.generation,
        minGeneration: Math.max(h.minGeneration, state.minGeneration),
      });
      const withIds = await Promise.all(
        upserts.map(async (u) => ({ ...u, objectId: toHex(await objectId(h.vk, h.vaultId, h.generation, 1, u.key)) })),
      );
      const document = buildRepublishedIndex({ head: opened, serverRevision, state, upserts: withIds, vouch });
      const sealed = await sealIndex({
        document,
        vk: h.vk,
        vaultId: h.vaultId,
        generation: h.generation,
        reuse: { dk: opened.dk, wrap: opened.wrap },
        random,
      });
      return { bytes: toBase64(sealed.bytes), sha256: sealed.sha256, size: sealed.bytes.length, revision: document.revision as number };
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

    // ── k-0858 ─────────────────────────────────────────────────────────────

    async openDeviceNames(records: DeviceRecord[]) {
      const h = need();
      return Promise.all(
        records.map(async (r) => {
          try {
            return await openDeviceName({
              record: fromBase64(r.name),
              vk: h.vk,
              vaultId: h.vaultId,
              generation: h.generation,
              minGeneration: h.minGeneration,
              deviceId: fromHex(r.deviceId),
            });
          } catch (error) {
            if (error instanceof VaultError) return null;
            throw error;
          }
        }),
      );
    },

    async adoptRecords({ passwordWrap, codeWrap }) {
      const h = need();
      const a = accepted ?? fail('index_bad', 'no accepted index yet');
      const pw = fromBase64(passwordWrap);
      const pwSha = toHex(await sha256(pw));
      const password = pwSha === a.index.passwordWrap;
      const codeSha = codeWrap === null ? null : toHex(await sha256(fromBase64(codeWrap)));
      const code = codeSha === a.index.codeWrap;
      if (password && (!h.passwordWrap || toHex(await sha256(h.passwordWrap)) !== pwSha)) {
        h.passwordWrap = pw;
        h.passwordWrapSha256 = pwSha;
        rekeep(h);
      }
      return { password, code };
    },

    async checkPassword(password) {
      const h = need();
      if (!h.passwordWrap) return 'no_record';
      try {
        const opened = await openPasswordWrap({ record: h.passwordWrap, password, vaultId: h.vaultId, minGeneration: 1 });
        return constantTimeEqual(opened.vk, h.vk) ? 'ok' : 'wrong';
      } catch (error) {
        if (error instanceof VaultError && error.code === 'wrong_password') return 'wrong';
        throw error;
      }
    },

    async resealRecords(password) {
      const h = need();
      if (!h.passwordWrap || h.passwordWrap.length !== 164 || new DataView(h.passwordWrap.buffer, h.passwordWrap.byteOffset).getUint32(24) !== h.generation) {
        return { status: 'no_record' } as const;
      }
      try {
        const opened = await openPasswordWrap({ record: h.passwordWrap, password, vaultId: h.vaultId, minGeneration: 1 });
        if (!constantTimeEqual(opened.vk, h.vk)) return { status: 'wrong' } as const;
        return {
          status: 'ok',
          generation: h.generation,
          passwordWrap: toBase64(h.passwordWrap),
          currentProof: toHex(opened.unlockProof),
          proofKey: toHex(await proofKey(h.vk, h.vaultId, h.generation)),
        } as const;
      } catch (error) {
        if (error instanceof VaultError && error.code === 'wrong_password') return { status: 'wrong' } as const;
        throw error;
      }
    },

    async newPasswordWrap({ password, current, info }): Promise<NewPasswordWrap> {
      const h = need();
      let currentProof: string | undefined;
      if (current !== undefined) {
        if (h.passwordWrap) {
          try {
            const opened = await openPasswordWrap({ record: h.passwordWrap, password: current, vaultId: h.vaultId, minGeneration: 1 });
            if (!constantTimeEqual(opened.vk, h.vk)) return { status: 'wrong_current' };
            currentProof = toHex(opened.unlockProof);
          } catch (error) {
            if (error instanceof VaultError && error.code === 'wrong_password') return { status: 'wrong_current' };
            throw error;
          }
        } else {
          const i = info ?? fail('bad_record', 'the current settings are needed without a copy of the record');
          currentProof = toHex(
            await passwordUnlockProof({
              password: current,
              vaultId: h.vaultId,
              generation: i.generation,
              settings: { memoryKiB: i.kdf.memoryKiB, passes: i.kdf.passes, lanes: i.kdf.lanes },
              salt: fromHex(i.kdf.salt),
            }),
          );
        }
      }
      // § 11.1: refused if it opens the current record (one Argon2id).
      if (h.passwordWrap) {
        try {
          await openPasswordWrap({ record: h.passwordWrap, password, vaultId: h.vaultId, minGeneration: 1 });
          return { status: 'same' };
        } catch (error) {
          if (!(error instanceof VaultError && error.code === 'wrong_password')) throw error;
        }
      } else if (current !== undefined && current.normalize('NFC') === password.normalize('NFC')) {
        return { status: 'same' };
      }
      const wrap = await sealPasswordWrap({ password, vk: h.vk, vaultId: h.vaultId, generation: h.generation, settings: settingsFor(h), random });
      const sha = toHex(await sha256(wrap.record));
      pendingPassword = { record: wrap.record, sha256: sha };
      return {
        status: 'ok',
        passwordWrap: toBase64(wrap.record),
        passwordProof: toHex(wrap.unlockProof),
        sha256: sha,
        ...(currentProof !== undefined ? { currentProof } : {}),
      };
    },

    async adoptPasswordWrap() {
      const h = need();
      const p = pendingPassword ?? fail('bad_record', 'no new password record to adopt');
      pendingPassword = null;
      h.passwordWrap = p.record;
      h.passwordWrapSha256 = p.sha256;
      rekeep(h);
    },

    async newBackupCode() {
      const h = need();
      const secret = newCodeSecret(random);
      const wrap = await sealCodeWrap({ secret, vk: h.vk, vaultId: h.vaultId, generation: h.generation, random });
      return {
        code: encodeBackupCode(secret),
        codeWrap: toBase64(wrap.record),
        codeProof: toHex(wrap.unlockProof),
        sha256: toHex(await sha256(wrap.record)),
      };
    },

    async beginRekey({ password, withCode }): Promise<RekeyStart> {
      const h = need();
      if (!accepted) fail('index_bad', 'a key change starts from an accepted index');
      const generation = h.generation + 1;
      const vk = random(32);
      const wrap = await sealPasswordWrap({ password, vk, vaultId: h.vaultId, generation, settings: settingsFor(h), random });
      let code: { text: string; record: Uint8Array; proof: Uint8Array } | null = null;
      if (withCode) {
        const secret = newCodeSecret(random);
        const c = await sealCodeWrap({ secret, vk, vaultId: h.vaultId, generation, random });
        code = { text: encodeBackupCode(secret), record: c.record, proof: c.unlockProof };
      }
      rekey = {
        vk,
        generation,
        passwordWrap: wrap.record,
        passwordWrapSha256: toHex(await sha256(wrap.record)),
        codeWrapSha256: code ? toHex(await sha256(code.record)) : null,
      };
      return {
        generation,
        indexObjectId: toHex(await indexObjectId(vk, h.vaultId, generation)),
        proofKey: toHex(await proofKey(vk, h.vaultId, generation)),
        passwordWrap: toBase64(wrap.record),
        passwordProof: toHex(wrap.unlockProof),
        codeWrap: code ? toBase64(code.record) : null,
        codeProof: code ? toHex(code.proof) : null,
        code: code ? code.text : null,
      };
    },

    async rekeySealPaper(key, text) {
      const h = need();
      const r = rekey ?? fail('unknown_generation', 'no key change in progress');
      const oid = await objectId(r.vk, h.vaultId, r.generation, 1, key);
      const sealed = await sealObject({
        vk: r.vk,
        vaultId: h.vaultId,
        generation: r.generation,
        kind: 1,
        objectId: oid,
        document: encoder.encode(text),
        random,
      });
      return {
        bytes: toBase64(sealed.bytes),
        sha256: toHex(await sha256(sealed.bytes)),
        size: sealed.bytes.length,
        objectId: toHex(oid),
      };
    },

    async rekeyDeviceNames(records: DeviceRecord[]) {
      const h = need();
      const r = rekey ?? fail('unknown_generation', 'no key change in progress');
      const out: DeviceRecord[] = [];
      for (const rec of records) {
        let name: string;
        try {
          name = await openDeviceName({
            record: fromBase64(rec.name),
            vk: h.vk,
            vaultId: h.vaultId,
            generation: h.generation,
            minGeneration: h.minGeneration,
            deviceId: fromHex(rec.deviceId),
          });
        } catch (error) {
          if (error instanceof VaultError) continue;
          throw error;
        }
        const sealed = await sealDeviceName({
          vk: r.vk,
          vaultId: h.vaultId,
          generation: r.generation,
          deviceId: fromHex(rec.deviceId),
          name,
          random,
        });
        out.push({ deviceId: rec.deviceId, name: toBase64(sealed) });
      }
      return out;
    },

    async rekeySealIndex({ papers }) {
      const h = need();
      const r = rekey ?? fail('unknown_generation', 'no key change in progress');
      const a = accepted ?? fail('index_bad', 'a key change starts from an accepted index');
      const given = new Map(papers.map((p) => [p.key, p]));
      const upserts = [];
      for (const e of a.index.entries) {
        const newId = toHex(await objectId(r.vk, h.vaultId, r.generation, 1, e.key));
        if (e.deleted) {
          // A tombstone keeps telling other computers the paper is gone, under its new object id.
          upserts.push({ key: e.key, objectId: newId, sha256: e.sha256, size: e.size, deleted: true });
          continue;
        }
        const p = given.get(e.key);
        if (!p) throw new Error(`rekey: paper not re-sealed: ${e.key}`);
        given.delete(e.key);
        upserts.push({ key: e.key, objectId: newId, sha256: p.sha256, size: p.size });
      }
      if (given.size > 0) throw new Error('rekey: a paper the accepted index does not list');
      const document = buildNextIndex({
        accepted: a.index,
        acceptedSha256: a.sha256,
        deviceId: h.deviceId,
        upserts,
        generation: r.generation,
        minGeneration: r.generation,
        passwordWrap: r.passwordWrapSha256,
        codeWrap: r.codeWrapSha256,
      });
      const sealed = await sealIndex({ document, vk: r.vk, vaultId: h.vaultId, generation: r.generation, random });
      return {
        bytes: toBase64(sealed.bytes),
        sha256: sealed.sha256,
        size: sealed.bytes.length,
        revision: document.revision as number,
        objectId: toHex(await indexObjectId(r.vk, h.vaultId, r.generation)),
      };
    },

    async commitRekey() {
      const h = need();
      const r = rekey ?? fail('unknown_generation', 'no key change in progress');
      rekey = null;
      held = {
        vk: r.vk,
        vaultId: h.vaultId,
        generation: r.generation,
        deviceId: h.deviceId,
        minGeneration: r.generation,
        passwordWrapSha256: r.passwordWrapSha256,
        passwordWrap: r.passwordWrap,
        previous: { vk: h.vk, generation: h.generation },
      };
      accepted = null;
      pairApprover = null;
      dks.clear();
      pendingPassword = null;
      rekeep(held);
    },

    async cancelRekey() {
      rekey = null;
    },

    // ── k-0864: pairing (esv1 § 11.4), as vault_app.rs does it ─────────────────────────

    async pairBegin({ vaultId, generation }) {
      pairNew = null;
      if (held) throw new Error('already_unlocked');
      const id = hexOrEmpty(vaultId);
      if (id.length !== 16) fail('bad_record');
      const side = await PairNew.begin(id, generation, random);
      pairNew = { started: clock(), pairId: toHex(side.pairId), side };
      return { pairId: toHex(side.pairId), deviceId: toHex(side.newDeviceId), commitment: toHex(side.commitment) };
    },

    async pairReveal({ pairId, key, deviceId }) {
      const t = pairSide(pairNew, pairId);
      const codeA = await endOnRefusal(
        () => t.side.reveal(base64OrEmpty(key), hexOrEmpty(deviceId), clock() - t.started),
        () => {
          if (pairNew === t) pairNew = null;
        },
      );
      return { key: toBase64(t.side.yn), codeA };
    },

    async pairCheckCode({ pairId, code }) {
      const t = pairSide(pairNew, pairId);
      await endOnRefusal(
        async () => t.side.checkCode(code, clock() - t.started),
        () => {
          if (pairNew === t) pairNew = null;
        },
      );
    },

    async pairFinish({ pairId, box, deviceName }): Promise<PairJoined> {
      const t = pairSide(pairNew, pairId);
      const bundle = await endOnRefusal(
        () => t.side.receive(base64OrEmpty(box), clock() - t.started),
        () => {
          if (pairNew === t) pairNew = null;
        },
      );
      if (pairNew === t) pairNew = null;
      if (held) throw new Error('already_unlocked');
      const unlocked = await afterUnlock(toHex(bundle.vaultId), { generation: bundle.generation, vk: bundle.vk }, deviceName, false, bundle.record, t.side.newDeviceId);
      const state = bundle.anchor
        ? {
            deviceId: unlocked.deviceId,
            revision: bundle.anchor.revision,
            sha256: toHex(bundle.anchor.sha256),
            lastGeneration: bundle.generation,
            myLastCommit: 0,
            pending: null,
            maxSeen: {},
            minGeneration: bundle.generation,
          }
        : null;
      return { ...unlocked, state };
    },

    async pairAnswer(input) {
      pairApprover = null;
      const h = need();
      if (!accepted) throw new Error('pair_needs_sync');
      const side = new PairApprover(h.vaultId, h.generation, fromHex(h.deviceId));
      const ya = await side.answer(
        {
          pairId: hexOrEmpty(input.pairId),
          vaultId: hexOrEmpty(input.vaultId),
          generation: input.generation,
          newDeviceId: hexOrEmpty(input.deviceId),
          commitment: hexOrEmpty(input.commitment),
        },
        random,
      );
      const id = side.pairId ?? fail('pair_no_session');
      pairApprover = { started: clock(), pairId: toHex(id), side };
      return { key: toBase64(ya), deviceId: h.deviceId };
    },

    async pairOpenReveal({ pairId, key }) {
      const t = pairSide(pairApprover, pairId);
      await endOnRefusal(
        () => t.side.openReveal(base64OrEmpty(key), clock() - t.started),
        () => {
          if (pairApprover === t) pairApprover = null;
        },
      );
    },

    async pairApprove({ pairId, code }) {
      const t = pairSide(pairApprover, pairId);
      const h = need();
      if (h.generation !== t.side.generation) {
        pairApprover = null;
        fail('pair_no_session');
      }
      const anchor =
        accepted && accepted.index.generation === h.generation && accepted.index.vaultId === toHex(h.vaultId)
          ? { revision: accepted.index.revision, sha256: fromHex(accepted.sha256) }
          : null;
      const r = h.passwordWrap;
      const record =
        r && r.length === 164 && toHex(r.subarray(0, 4)) === '45535057' && constantTimeEqual(r.subarray(8, 24), h.vaultId) && readU32(r, 24) === h.generation
          ? r
          : null;
      const out = await endOnRefusal(
        () => t.side.approve(code, clock() - t.started, h.vk, anchor, record, random),
        () => {
          if (pairApprover === t) pairApprover = null;
        },
      );
      if (pairApprover === t) pairApprover = null;
      return { box: toBase64(out.box), codeN: out.codeN };
    },

    async pairCancel({ pairId }) {
      const id = pairId.toLowerCase();
      if (pairNew?.pairId === id) pairNew = null;
      if (pairApprover?.pairId === id) pairApprover = null;
    },
  };
}

// ── k-0864: pairing helpers (vault_app.rs keeps the same rules) ─────────────────────────

/** The open pairing on one side if the page named it; otherwise `pair_no_session`, unchanged. */
function pairSide<T extends { pairId: string }>(slot: T | null, pairId: string): T {
  if (!slot || slot.pairId !== pairId.toLowerCase()) fail('pair_no_session');
  return slot;
}

/** § 11.4.4: a refusal ends the pairing, except a bad code format and `pair_no_session`. */
async function endOnRefusal<T>(step: () => Promise<T>, end: () => void): Promise<T> {
  try {
    return await step();
  } catch (e) {
    if (!(e instanceof VaultError && (e.code === 'pair_bad_code_format' || e.code === 'pair_no_session'))) end();
    throw e;
  }
}

/** Hex from Mentor, or nothing: the esv1 length checks then refuse it with the spec's code. */
function hexOrEmpty(text: string): Uint8Array {
  return /^(?:[0-9a-fA-F]{2})*$/.test(text) ? fromHex(text.toLowerCase()) : new Uint8Array(0);
}

function base64OrEmpty(text: string): Uint8Array {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(text)) return new Uint8Array(0);
  return fromBase64(text);
}
