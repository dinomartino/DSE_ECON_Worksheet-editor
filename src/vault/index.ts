/**
 * The encrypted index and its compare-and-swap (docs/design/encrypted-cloud.md § 8): its strict JSON
 * plaintext § 8.2, building and sealing the next revision § 8.2/§ 8.3, the checks on one index § 8.4,
 * and the accept / rollback / fork rules with the chain walk § 8.5. Pure: no network, no clock (the
 * caller passes `daysSinceLastAccept`), no storage (the caller keeps the returned state).
 */
import { constantTimeEqual, systemRandom, toHex, type RandomSource } from './bytes';
import { fail } from './errors';
import { hmacSha256, idKey, isValidKeyName, objectId, sha256 } from './kdf';
import { openObject, peekGeneration, sealObject, type SealedObject } from './object';
import { parseStrictJson, type JsonObject, type JsonValue } from './strictJson';

const HEX32 = /^[0-9a-f]{32}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const encoder = new TextEncoder();

export interface IndexEntry {
  key: string;
  objectId: string;
  sha256: string;
  size: number;
  deleted: boolean;
  /** The entry as read, with every field (known and unknown). */
  raw: JsonObject;
}

export interface IndexDevice {
  revision: number;
  removed?: boolean;
}

export interface ParsedIndex {
  vaultId: string;
  generation: number;
  minGeneration: number;
  revision: number;
  prev: string | null;
  writer: string;
  devices: Record<string, IndexDevice>;
  passwordWrap: string;
  codeWrap: string | null;
  entries: IndexEntry[];
  /** The whole top-level object as read, to carry unknown fields forward. */
  raw: JsonObject;
}

/** What a computer holds to read index objects of one generation. */
export interface IndexReader {
  vk: Uint8Array;
  vaultId: Uint8Array;
  /** Generation of `vk`. */
  generation: number;
  /** The minimum generation from unlock (§ 4.5). */
  minGeneration: number;
  /** The previous generation's VK, kept read-only for the chain walk across a key change (§ 8.5 rule 4). */
  previous?: { vk: Uint8Array; generation: number };
}

function isObject(v: JsonValue | undefined): v is JsonObject {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function isInt(v: JsonValue | undefined): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
}
function isHex(v: JsonValue | undefined, re: RegExp): v is string {
  return typeof v === 'string' && re.test(v);
}
function textEqual(a: string, b: string): boolean {
  return constantTimeEqual(encoder.encode(a), encoder.encode(b));
}
const own = (o: JsonObject, k: string): JsonValue | undefined => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);

/**
 * § 8.4 steps 1 to 4 on the decrypted plaintext of an index object. `vaultId` and `generation` are
 * the object header's; `idKeyBytes` is the id key of that generation (§ 3.4).
 */
export async function parseIndex(
  plaintext: Uint8Array,
  header: { vaultId: Uint8Array; generation: number },
  idKeyBytes: Uint8Array,
): Promise<ParsedIndex> {
  // 1
  const doc = parseStrictJson(plaintext);
  if (!isObject(doc)) return fail('index_bad', 'not an object');
  if (own(doc, 'format') !== 'esv1-index') fail('index_bad', 'format');
  const version = own(doc, 'version');
  if (!isInt(version)) fail('index_bad', 'version');
  if (version > 1) fail('index_newer_format');
  // 2
  if (version !== 1) fail('index_bad', 'version');
  const vaultId = own(doc, 'vaultId');
  const writer = own(doc, 'writer');
  const generation = own(doc, 'generation');
  const minGeneration = own(doc, 'minGeneration');
  const revision = own(doc, 'revision');
  const prev = own(doc, 'prev');
  const devicesRaw = own(doc, 'devices');
  const passwordWrap = own(doc, 'passwordWrap');
  const codeWrap = own(doc, 'codeWrap');
  const entriesRaw = own(doc, 'entries');
  if (!isHex(vaultId, HEX32) || !isHex(writer, HEX32)) return fail('index_bad', 'ids');
  if (!isInt(generation) || !isInt(minGeneration) || !isInt(revision)) return fail('index_bad', 'integers');
  if (revision < 1) fail('index_bad', 'revision');
  if (prev === undefined || (prev !== null && !isHex(prev, HEX64))) return fail('index_bad', 'prev');
  if ((prev === null) !== (revision === 1)) fail('index_bad', 'prev against revision');
  if (!isObject(devicesRaw)) return fail('index_bad', 'devices');
  if (!isHex(passwordWrap, HEX64)) return fail('index_bad', 'passwordWrap');
  if (codeWrap === undefined || (codeWrap !== null && !isHex(codeWrap, HEX64))) return fail('index_bad', 'codeWrap');
  if (!Array.isArray(entriesRaw)) return fail('index_bad', 'entries');
  const devices: Record<string, IndexDevice> = Object.create(null) as Record<string, IndexDevice>;
  for (const id of Object.keys(devicesRaw)) {
    const d = devicesRaw[id];
    if (!HEX32.test(id) || !isObject(d) || !isInt(own(d, 'revision'))) return fail('index_bad', 'device entry');
    const removed = own(d, 'removed');
    if (removed !== undefined && typeof removed !== 'boolean') return fail('index_bad', 'device removed');
    const rev = own(d, 'revision') as number;
    if (rev > revision) fail('index_bad', 'device above revision');
    devices[id] = removed === undefined ? { revision: rev } : { revision: rev, removed };
  }
  if (!Object.prototype.hasOwnProperty.call(devices, writer) || devices[writer].revision !== revision) {
    fail('index_bad', 'writer entry');
  }
  // 3
  if (!textEqual(vaultId, toHex(header.vaultId)) || generation !== header.generation) fail('index_generation_mismatch');
  if (minGeneration < 1 || minGeneration > generation) fail('index_generation_mismatch');
  // 4
  const entries: IndexEntry[] = [];
  const seen = new Set<string>();
  for (const e of entriesRaw) {
    if (!isObject(e)) return fail('index_bad_entry');
    const key = own(e, 'key');
    const oid = own(e, 'objectId');
    const sha = own(e, 'sha256');
    const size = own(e, 'size');
    const deleted = own(e, 'deleted');
    if (typeof key !== 'string' || !isValidKeyName(key)) return fail('index_bad_entry', 'key');
    if (!isHex(oid, HEX64) || !isHex(sha, HEX64) || !isInt(size) || typeof deleted !== 'boolean') {
      return fail('index_bad_entry', 'fields');
    }
    const expected = await hmacSha256(idKeyBytes, new Uint8Array([1, ...encoder.encode(key)]));
    if (!textEqual(oid, toHex(expected))) fail('index_bad_entry', 'object id');
    if (seen.has(key)) fail('index_bad_entry', 'duplicate key');
    seen.add(key);
    entries.push({ key, objectId: oid, sha256: sha, size, deleted, raw: e });
  }
  return {
    vaultId,
    generation,
    minGeneration,
    revision,
    prev,
    writer,
    devices,
    passwordWrap,
    codeWrap,
    entries,
    raw: doc,
  };
}

export interface OpenedIndex {
  index: ParsedIndex;
  /** SHA-256 of the whole index object, lower-case hex: the index's identity (§ 8.2). */
  sha256: string;
  /** To copy into the next revision (§ 6.3). */
  dk: Uint8Array;
  wrap: Uint8Array;
}

/** The index object's own id for a generation (§ 3.4: HMAC(id key, 0x02)). */
export function indexObjectId(vk: Uint8Array, vaultId: Uint8Array, generation: number): Promise<Uint8Array> {
  return objectId(vk, vaultId, generation, 2, '');
}

/** § 6.5 then § 8.4 for one index object. */
export async function openIndex(
  bytes: Uint8Array,
  reader: { vk: Uint8Array; vaultId: Uint8Array; generation: number; minGeneration: number },
): Promise<OpenedIndex> {
  const opened = await openObject({
    bytes,
    vk: reader.vk,
    vaultId: reader.vaultId,
    generation: reader.generation,
    minGeneration: reader.minGeneration,
    expectedKind: 2,
    expectedObjectId: await indexObjectId(reader.vk, reader.vaultId, reader.generation),
  });
  const ik = await idKey(reader.vk, reader.vaultId, reader.generation);
  const index = await parseIndex(opened.document, { vaultId: reader.vaultId, generation: reader.generation }, ik);
  return { index, sha256: toHex(opened.sha256), dk: opened.dk, wrap: opened.wrap };
}

// ---------------------------------------------------------------- local state and § 8.5

/** What a computer remembers per vault (§ 8.5). Hex is lower case. */
export interface IndexState {
  deviceId: string;
  /** Last accepted revision; 0 when there is no state. */
  revision: number;
  /** SHA-256 of the last accepted index object, or null with no state. */
  sha256: string | null;
  /** The generation of the last accepted index (§ 8.5, amended 2026-12-10); 0 with no state. */
  lastGeneration: number;
  /** The last revision this computer committed. */
  myLastCommit: number;
  pending: { revision: number; sha256: string } | null;
  /** The highest revision seen for each device. */
  maxSeen: Record<string, number>;
  minGeneration: number;
}

export function emptyIndexState(deviceId: string, minGeneration = 1): IndexState {
  return { deviceId, revision: 0, sha256: null, lastGeneration: 0, myLastCommit: 0, pending: null, maxSeen: {}, minGeneration };
}

export interface AcceptIndexInput {
  reader: IndexReader;
  state: IndexState;
  /** The index object Mentor served. */
  bytes: Uint8Array;
  /** The revision Mentor labelled it with. */
  serverRevision: number;
  /**
   * Every index object between the last accepted revision and this one, oldest first; `[]` for none;
   * `null` when Mentor says it no longer has them.
   */
  intermediates: Uint8Array[] | null;
  /** By this computer's own clock; default 0. */
  daysSinceLastAccept?: number;
  /** Fetches one index object by revision from Mentor's history, for § 8.5 rule 7. */
  fetchRevision?: (revision: number) => Promise<Uint8Array | null>;
}

export interface AcceptedIndex {
  state: IndexState;
  index: ParsedIndex;
  sha256: string;
  /** `'chain_gap'` when the walk was not completed (§ 8.5 rule 4), else null. */
  note: 'chain_gap' | null;
  dk: Uint8Array;
  wrap: Uint8Array;
}

/** Accepting one index object (§ 8.5). Throws a VaultError for every refusal; returns the new state otherwise. */
export async function acceptIndex(input: AcceptIndexInput): Promise<AcceptedIndex> {
  const { reader, state } = input;
  const minGeneration = Math.max(reader.minGeneration, state.minGeneration);
  const current = { vk: reader.vk, vaultId: reader.vaultId, generation: reader.generation, minGeneration };
  const opened = await openIndex(input.bytes, current);
  const idx = opened.index;
  const R = idx.revision;

  // 1
  if (input.serverRevision !== R) fail('index_server_revision_mismatch');
  const last = state.revision;
  const walked = new Map<number, string>();
  let note: 'chain_gap' | null = null;
  if (last > 0) {
    // 2
    if (R < last) fail('index_rollback');
    if (R === last) {
      // 3
      if (state.sha256 === null || !textEqual(state.sha256, opened.sha256)) fail('index_fork');
    } else {
      // 4
      note = await walkChain(input, opened, current, last, walked);
    }
  }
  walked.set(R, opened.sha256);
  // 5
  if (idx.minGeneration < minGeneration) fail('index_rollback');
  // 6, 7
  const me = state.deviceId;
  const mine = Object.prototype.hasOwnProperty.call(idx.devices, me) ? idx.devices[me].revision : 0;
  if (mine < state.myLastCommit) fail('index_own_commit_missing');
  if (mine > state.myLastCommit) {
    const pending = state.pending;
    if (!pending || pending.revision !== mine) fail('index_foreign_writer');
    let have = walked.get(mine);
    if (have === undefined && input.fetchRevision) {
      const fetched = await input.fetchRevision(mine);
      if (fetched) have = toHex(await sha256(fetched));
    }
    if (have === undefined || !textEqual(have, pending.sha256)) fail('index_foreign_writer');
  }
  // 8
  for (const id of Object.keys(state.maxSeen)) {
    const rev = Object.prototype.hasOwnProperty.call(idx.devices, id) ? idx.devices[id].revision : -1;
    if (rev < state.maxSeen[id]) fail('index_device_regression');
  }

  const maxSeen: Record<string, number> = { ...state.maxSeen };
  for (const id of Object.keys(idx.devices)) maxSeen[id] = Math.max(maxSeen[id] ?? -1, idx.devices[id].revision);
  const myLastCommit = Math.max(state.myLastCommit, mine);
  const pending = state.pending && myLastCommit >= state.pending.revision ? null : state.pending;
  return {
    state: {
      deviceId: state.deviceId,
      revision: R,
      sha256: opened.sha256,
      lastGeneration: idx.generation,
      myLastCommit,
      pending,
      maxSeen,
      minGeneration: Math.max(minGeneration, idx.minGeneration),
    },
    index: idx,
    sha256: opened.sha256,
    note,
    dk: opened.dk,
    wrap: opened.wrap,
  };
}

/** § 8.5 rule 4. Returns 'chain_gap' when the walk ends early by the spec's own allowance. */
async function walkChain(
  input: AcceptIndexInput,
  last: OpenedIndex,
  current: { vk: Uint8Array; vaultId: Uint8Array; generation: number; minGeneration: number },
  lastAccepted: number,
  walked: Map<number, string>,
): Promise<'chain_gap' | null> {
  const { state, reader } = input;
  const R = last.index.revision;
  const rememberedHash = state.sha256 ?? '';
  const mids = input.intermediates;
  if (mids === null) {
    if (R === lastAccepted + 1) {
      if (last.index.prev === null || !textEqual(last.index.prev, rememberedHash)) fail('index_chain_break');
      return null;
    }
    const days = input.daysSinceLastAccept ?? 0;
    if (days > 25 || R - lastAccepted > 256) return 'chain_gap';
    return fail('index_chain_break');
  }
  if (mids.length !== R - lastAccepted - 1) fail('index_chain_break');

  let prevRevision = lastAccepted;
  let prevHash = rememberedHash;
  for (const bytes of mids) {
    // § 8.5 rule 4, "Which key opens each object of the walk": the header's generation byte is not
    // authenticated until the object opens, so it only picks a key inside [lastGeneration, held].
    const x = peekGeneration(bytes);
    const G = state.lastGeneration;
    if (x === null || x > current.generation || x < G) return fail('index_chain_break');
    let r: { vk: Uint8Array; vaultId: Uint8Array; generation: number; minGeneration: number };
    if (x === current.generation) r = current;
    else if (reader.previous && x === current.generation - 1 && x === reader.previous.generation) {
      r = { vk: reader.previous.vk, vaultId: reader.vaultId, generation: x, minGeneration: 1 };
    } else {
      return 'chain_gap'; // G <= x < g with no key for x: the walk stops here
    }
    let o: OpenedIndex;
    try {
      o = await openIndex(bytes, r);
    } catch {
      return fail('index_chain_break');
    }
    if (o.index.revision !== prevRevision + 1 || o.index.prev === null || !textEqual(o.index.prev, prevHash)) {
      fail('index_chain_break');
    }
    prevRevision = o.index.revision;
    prevHash = o.sha256;
    walked.set(o.index.revision, o.sha256);
  }
  if (R !== prevRevision + 1 || last.index.prev === null || !textEqual(last.index.prev, prevHash)) fail('index_chain_break');
  return null;
}

// ---------------------------------------------------------------- building the next revision

export interface EntryUpsert {
  key: string;
  objectId: string;
  sha256: string;
  size: number;
  deleted?: boolean;
  /** App fields (title, folder, updatedAt …) for the new entry; fields not given here are dropped (§ 8.2). */
  fields?: JsonObject;
}

export interface NextIndexOptions {
  /** The accepted revision r and its object's SHA-256 (hex). */
  accepted: ParsedIndex;
  acceptedSha256: string;
  /** This computer's device id (hex). */
  deviceId: string;
  /** New or replaced entries: the object changed, so unknown fields of an old entry are dropped. */
  upserts?: EntryUpsert[];
  /** Keys to mark `deleted: true`; everything else of the entry stays. */
  tombstones?: string[];
  /** Keys to remove from the list (tombstones older than 90 days). */
  drop?: string[];
  /** Devices this computer marks `removed` ("Remove this computer"). Others are copied unchanged. */
  removeDevices?: string[];
  /** SHA-256 hex of the current ESPW / ESCW record; carried forward when not given. `codeWrap: null` means no code. */
  passwordWrap?: string;
  codeWrap?: string | null;
  /** For a full key change (§ 11.3): the new generation and minimum. The caller supplies the matching entries. */
  generation?: number;
  minGeneration?: number;
}

/** § 8.2 and § 8.3 step 3: revision r + 1, `prev`, devices, wraps, entries, unknown fields carried forward. */
export function buildNextIndex(o: NextIndexOptions): JsonObject {
  const a = o.accepted;
  const rev = a.revision + 1;
  const doc: JsonObject = Object.create(null) as JsonObject;
  for (const k of Object.keys(a.raw)) doc[k] = a.raw[k]; // top-level unknown fields stay
  doc.format = 'esv1-index';
  doc.version = 1;
  doc.vaultId = a.vaultId;
  doc.generation = o.generation ?? a.generation;
  doc.minGeneration = o.minGeneration ?? a.minGeneration;
  doc.revision = rev;
  doc.prev = o.acceptedSha256;
  doc.writer = o.deviceId;

  const rawDevices = a.raw.devices as JsonObject;
  const devices: JsonObject = Object.create(null) as JsonObject;
  for (const id of Object.keys(rawDevices)) {
    const d = rawDevices[id] as JsonObject;
    const copy: JsonObject = Object.create(null) as JsonObject;
    for (const k of Object.keys(d)) copy[k] = d[k];
    if (o.removeDevices?.includes(id)) copy.removed = true;
    devices[id] = copy;
  }
  const mineOld = Object.prototype.hasOwnProperty.call(devices, o.deviceId) ? (devices[o.deviceId] as JsonObject) : null;
  const mine: JsonObject = Object.create(null) as JsonObject;
  if (mineOld) for (const k of Object.keys(mineOld)) mine[k] = mineOld[k];
  mine.revision = rev;
  devices[o.deviceId] = mine;
  doc.devices = devices;

  doc.passwordWrap = o.passwordWrap ?? a.passwordWrap;
  doc.codeWrap = o.codeWrap === undefined ? a.codeWrap : o.codeWrap;

  const drop = new Set(o.drop ?? []);
  const tomb = new Set(o.tombstones ?? []);
  const upserts = new Map((o.upserts ?? []).map((u) => [u.key, u]));
  const entries: JsonValue[] = [];
  for (const e of a.entries) {
    if (drop.has(e.key)) continue;
    const up = upserts.get(e.key);
    if (up) {
      entries.push(entryFrom(up));
      upserts.delete(e.key);
      continue;
    }
    const copy: JsonObject = Object.create(null) as JsonObject;
    for (const k of Object.keys(e.raw)) copy[k] = e.raw[k];
    if (tomb.has(e.key)) copy.deleted = true;
    entries.push(copy);
  }
  for (const up of upserts.values()) entries.push(entryFrom(up));
  doc.entries = entries;
  return doc;
}

/**
 * § 8.7 "Re-publish from this computer": Mentor's head as a new list above both its revision and this
 * computer's last accepted one. With `vouch` (this computer holds every paper of its last accepted
 * list, and `upserts` brings what the head lacks) the list speaks for the commits this computer has
 * seen, and follows on from its own last list unless the head is newer. Without it the list vouches for
 * the head alone, so a computer that saw more refuses it and re-publishes in turn, and loses nothing.
 */
export function buildRepublishedIndex(o: {
  head: Pick<OpenedIndex, 'index' | 'sha256'>;
  /** Mentor's label for the head. */
  serverRevision: number;
  state: IndexState;
  upserts: EntryUpsert[];
  vouch: boolean;
}): JsonObject {
  const { head, state } = o;
  const revision = Math.max(head.index.revision, o.serverRevision, state.revision) + 1;
  const doc = buildNextIndex({ accepted: head.index, acceptedSha256: head.sha256, deviceId: state.deviceId, upserts: o.upserts });
  doc.revision = revision;
  const devices = doc.devices as JsonObject;
  if (o.vouch) {
    if (head.index.revision <= state.revision && state.sha256 !== null) doc.prev = state.sha256;
    for (const id of Object.keys(state.maxSeen)) {
      const known = Object.prototype.hasOwnProperty.call(devices, id) ? (devices[id] as JsonObject) : null;
      const seen = Math.max(state.maxSeen[id], 0);
      if (!known) devices[id] = { revision: seen };
      else if ((known.revision as number) < seen) known.revision = seen;
    }
  }
  (devices[state.deviceId] as JsonObject).revision = revision;
  return doc;
}

function entryFrom(u: EntryUpsert): JsonObject {
  const e: JsonObject = Object.create(null) as JsonObject;
  if (u.fields) for (const k of Object.keys(u.fields)) e[k] = u.fields[k];
  e.key = u.key;
  e.objectId = u.objectId;
  e.sha256 = u.sha256;
  e.size = u.size;
  e.deleted = u.deleted ?? false;
  return e;
}

export interface SealIndexInput {
  /** A document from `buildNextIndex`. */
  document: JsonObject;
  vk: Uint8Array;
  vaultId: Uint8Array;
  generation: number;
  /** The index's DK and wrap from the accepted revision, copied (§ 6.3); omit for the very first index. */
  reuse?: { dk: Uint8Array; wrap: Uint8Array };
  random?: RandomSource;
}

/**
 * Seals an index document as an `ESV1` kind-2 object. The plaintext is checked against § 8.4 first
 * (a writer must never produce an index its own readers would refuse). Returns the object and its SHA-256 hex.
 */
export async function sealIndex(input: SealIndexInput): Promise<SealedObject & { sha256: string }> {
  const plaintext = encoder.encode(JSON.stringify(input.document));
  const ik = await idKey(input.vk, input.vaultId, input.generation);
  await parseIndex(plaintext, { vaultId: input.vaultId, generation: input.generation }, ik);
  const sealed = await sealObject({
    vk: input.vk,
    vaultId: input.vaultId,
    generation: input.generation,
    kind: 2,
    objectId: await indexObjectId(input.vk, input.vaultId, input.generation),
    document: plaintext,
    reuse: input.reuse,
    random: input.random ?? systemRandom,
  });
  return { ...sealed, sha256: toHex(await sha256(sealed.bytes)) };
}
