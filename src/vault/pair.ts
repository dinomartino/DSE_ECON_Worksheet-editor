/**
 * Adding a computer by approval: the pairing of docs/design/encrypted-cloud.md § 11.4 (k-0864).
 *
 * N is the new computer, A the approver (it holds VK). Mentor relays every message and is trusted
 * for nothing: the teacher types code A (shown on N) on A, and code N (shown on A only after code A
 * matched) on N. N looks at nothing A sends before code N matches.
 *
 * ECDH P-256 is WebCrypto's. Public keys are checked by hand first (§ 11.4.1: 65 bytes, 0x04, X and
 * Y below p, on the curve) so the rule doesn't depend on a library's leniency; WebCrypto checks
 * again when it imports. A private key is 32 random bytes read big-endian, drawn again unless in
 * [1, n), and imported as PKCS #8 without its public half (WebCrypto derives it).
 *
 * Rules kept here (§ 11.4.4): every refusal ends the pairing on this side except
 * `pair_bad_code_format`, which isn't an attempt, and `pair_no_session`, which changes nothing; a
 * code is spent before it is compared; 600 s from this side's start. Each step marks the side
 * ended before its first `await`, so two calls can't race past a check.
 *
 * Mirrors `src-tauri/src/vault/pair.rs` (the app's) and `scripts/esv1_reference.py`.
 */
import { concat, constantTimeEqual, own, readU32, readU64, systemRandom, u32, u64, u8, type RandomSource } from './bytes';
import { fail } from './errors';
import { aesGcmOpen, aesGcmSeal, kdf, sha256 } from './kdf';
import { checkKdfSettings, ESPW_LENGTH } from './password';

const subtle = (): SubtleCrypto => globalThis.crypto.subtle;
const encoder = new TextEncoder();

/** P-256 (SP 800-186 § 3.2.1.3). */
const P = BigInt('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff');
const B = BigInt('0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b');
const N = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
// BigInt literals need ES2020; the build targets ES2017.
const ZERO = BigInt(0);
const ONE = BigInt(1);
const THREE = BigInt(3);
const EIGHT = BigInt(8);
const MILLION = BigInt(1_000_000);

export const PAIR_VERSION = 1;
export const PAIR_KEY_LENGTH = 65;
export const BUNDLE_LENGTH = 264;
export const BOX_LENGTH = 324;
export const PAIR_LIFETIME_SECONDS = 600;
const FLAG_ANCHOR = 0x01;
const FLAG_RECORD = 0x02;
const JSON_SAFE = BigInt(Number.MAX_SAFE_INTEGER) + BigInt(1);
const BUNDLE_MAGIC = encoder.encode('ESPB');
const ESPW_MAGIC = encoder.encode('ESPW');
const ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const;

function bigintOf(bytes: Uint8Array): bigint {
  let n = ZERO;
  for (const b of bytes) n = (n << EIGHT) | BigInt(b);
  return n;
}

/** § 11.4.1: 32 random bytes, big-endian; `null` (draw again) unless in [1, n). */
export function p256Scalar(random32: Uint8Array): bigint | null {
  if (random32.length !== 32) throw new Error('a scalar is drawn from 32 bytes');
  const d = bigintOf(random32);
  return d > ZERO && d < N ? d : null;
}

/** Full public-key validation of an uncompressed key (SP 800-56A Rev. 3 § 5.6.2.3.3), or `pair_bad_point`. */
export function checkPublicKey(key: Uint8Array): void {
  if (key.length !== PAIR_KEY_LENGTH || key[0] !== 0x04) fail('pair_bad_point');
  const x = bigintOf(key.subarray(1, 33));
  const y = bigintOf(key.subarray(33, 65));
  if (x >= P || y >= P) fail('pair_bad_point');
  if ((((y * y - (x * x * x - THREE * x + B)) % P) + P) % P !== ZERO) fail('pair_bad_point');
}

/** PKCS #8 (RFC 5208) of an ECPrivateKey (RFC 5915) with no public key: WebCrypto derives it. */
function pkcs8Of(d32: Uint8Array): Uint8Array<ArrayBuffer> {
  const ecPrivateKey = concat(Uint8Array.of(0x30, 0x25, 0x02, 0x01, 0x01, 0x04, 0x20), d32);
  const algorithm = Uint8Array.of(
    0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07,
  );
  const body = concat(Uint8Array.of(0x02, 0x01, 0x00), algorithm, Uint8Array.of(0x04, ecPrivateKey.length), ecPrivateKey);
  return concat(Uint8Array.of(0x30, body.length), body);
}

export interface PairKeyPair {
  privateKey: CryptoKey;
  /** Uncompressed SEC 1, 65 bytes. */
  publicKey: Uint8Array<ArrayBuffer>;
}

/** A private key from `random` as § 11.4.1 says (drawing again while out of range), and its public key. */
export async function newPairKey(random: RandomSource = systemRandom): Promise<PairKeyPair> {
  for (let tries = 0; tries < 100; tries++) {
    const bytes = own(random(32));
    if (p256Scalar(bytes) === null) continue;
    const pkcs8 = pkcs8Of(bytes);
    bytes.fill(0);
    // Extractable only long enough to read the public point WebCrypto derived.
    const loaded = await subtle().importKey('pkcs8', pkcs8, ECDH, true, ['deriveBits']);
    pkcs8.fill(0);
    const jwk = await subtle().exportKey('jwk', loaded);
    const privateKey = await subtle().importKey('jwk', jwk, ECDH, false, ['deriveBits']);
    const coordinate = (b64url: string | undefined) =>
      Uint8Array.from(atob((b64url ?? '').replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    return { privateKey, publicKey: concat(u8(0x04), coordinate(jwk.x), coordinate(jwk.y)) };
  }
  throw new Error('the random source never gave a P-256 scalar');
}

/** ECC CDH (SP 800-56A Rev. 3 § 5.7.1.2): Z = the X coordinate of d·peer, 32 bytes, or `pair_bad_point`. */
export async function agree(privateKey: CryptoKey, peer: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  checkPublicKey(peer);
  let publicKey: CryptoKey;
  try {
    publicKey = await subtle().importKey('raw', own(peer), ECDH, false, []);
  } catch {
    fail('pair_bad_point');
  }
  try {
    return new Uint8Array(await subtle().deriveBits({ name: 'ECDH', public: publicKey }, privateKey, 256));
  } catch {
    fail('pair_bad_point');
  }
}

/** `C` (§ 11.4.1). */
export function pairCommitment(
  vaultId: Uint8Array,
  generation: number,
  pairId: Uint8Array,
  newDeviceId: Uint8Array,
  yn: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  return sha256(concat(encoder.encode('esv1 pair commit'), u8(0), u8(PAIR_VERSION), vaultId, u32(generation), pairId, newDeviceId, yn));
}

/** `TH` (§ 11.4.1). */
export function pairTranscript(
  vaultId: Uint8Array,
  generation: number,
  pairId: Uint8Array,
  newDeviceId: Uint8Array,
  commitment: Uint8Array,
  ya: Uint8Array,
  approverDeviceId: Uint8Array,
  yn: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  const body = concat(u8(PAIR_VERSION), vaultId, u32(generation), pairId, newDeviceId, commitment, ya, approverDeviceId, yn);
  if (body.length !== 231) throw new Error('transcript fields of the wrong length');
  return sha256(concat(encoder.encode('esv1 pair transcript'), u8(0), body));
}

function sixDigits(bytes: Uint8Array): string {
  return (readU64(bytes, 0) % MILLION).toString().padStart(6, '0');
}

/** Code A (shown on N, typed on A) and code N (shown on A, typed on N), from `S = KDF(Z, "pair code", TH)`. */
export async function pairCodes(z: Uint8Array, th: Uint8Array): Promise<{ codeA: string; codeN: string; s: Uint8Array }> {
  const s = await kdf(z, 'pair code', th);
  return { codeA: sixDigits(s.subarray(0, 8)), codeN: sixDigits(s.subarray(8, 16)), s };
}

/** A typed code: ASCII spaces dropped, then exactly six ASCII digits, or `pair_bad_code_format` (not an attempt). */
export function readPairCode(text: string): string {
  const t = text.replace(/ /g, '');
  if (!/^[0-9]{6}$/.test(t)) fail('pair_bad_code_format');
  return t;
}

export interface PairAnchor {
  revision: number;
  /** 32 bytes. */
  sha256: Uint8Array;
}

export interface PairBundle {
  vaultId: Uint8Array;
  generation: number;
  vk: Uint8Array;
  anchor: PairAnchor | null;
  /** The approver's copy of the password record (`ESPW`, 164 bytes). */
  record: Uint8Array | null;
}

export function buildBundle(
  vaultId: Uint8Array,
  generation: number,
  vk: Uint8Array,
  anchor: PairAnchor | null,
  record: Uint8Array | null,
): Uint8Array<ArrayBuffer> {
  if (record && record.length !== ESPW_LENGTH) throw new Error('a password record is 164 bytes');
  const flags = (anchor ? FLAG_ANCHOR : 0) | (record ? FLAG_RECORD : 0);
  const out = concat(
    BUNDLE_MAGIC,
    u8(PAIR_VERSION),
    u8(flags),
    new Uint8Array(2),
    vaultId,
    u32(generation),
    vk,
    anchor ? concat(u64(anchor.revision), anchor.sha256) : new Uint8Array(40),
    record ?? new Uint8Array(ESPW_LENGTH),
  );
  if (out.length !== BUNDLE_LENGTH) throw new Error('bundle fields of the wrong length');
  return out;
}

export async function sealBox(z: Uint8Array, th: Uint8Array, bundle: Uint8Array, iv: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const commit = await kdf(z, 'pair bundle commit', th);
  const key = await kdf(z, 'pair bundle key', th);
  return concat(commit, iv, await aesGcmSeal(key, iv, bundle, th));
}

/** § 11.4.4: the record is exactly an `ESPW` of this vault and generation with settings within § 4.3; any fault is `pair_bad_bundle`. */
function checkBundleRecord(r: Uint8Array, vaultId: Uint8Array, generation: number): void {
  const ok =
    constantTimeEqual(r.subarray(0, 4), ESPW_MAGIC) &&
    r[4] === 1 &&
    r[5] === 1 &&
    r[6] === 0 &&
    r[7] === 0 &&
    constantTimeEqual(r.subarray(8, 24), vaultId) &&
    readU32(r, 24) === generation;
  if (!ok) fail('pair_bad_bundle');
  try {
    checkKdfSettings({ memoryKiB: readU32(r, 28), passes: readU32(r, 32), lanes: readU32(r, 36) });
  } catch {
    fail('pair_bad_bundle');
  }
}

/** § 11.4.4 "Receive", in order. */
export async function openBox(z: Uint8Array, th: Uint8Array, box: Uint8Array, vaultId: Uint8Array, generation: number): Promise<PairBundle> {
  if (box.length !== BOX_LENGTH) fail('bad_record');
  if (!constantTimeEqual(box.subarray(0, 32), await kdf(z, 'pair bundle commit', th))) fail('commit_mismatch');
  const b = await aesGcmOpen(await kdf(z, 'pair bundle key', th), box.subarray(32, 44), box.subarray(44), th);
  if (!constantTimeEqual(b.subarray(0, 4), BUNDLE_MAGIC)) fail('bad_magic');
  if (b[4] === 0) fail('bad_version');
  if (b[4] > PAIR_VERSION) fail('newer_version');
  const flags = b[5];
  if (b[6] !== 0 || b[7] !== 0 || (flags & ~(FLAG_ANCHOR | FLAG_RECORD)) !== 0) fail('bad_record');
  if (!constantTimeEqual(b.subarray(8, 24), vaultId)) fail('wrong_vault');
  if (readU32(b, 24) !== generation) fail('pair_bad_bundle');
  const revision = readU64(b, 60);
  const anchorSha = b.slice(68, 100);
  let anchor: PairAnchor | null = null;
  if (flags & FLAG_ANCHOR) {
    if (revision < ONE || revision >= JSON_SAFE) fail('pair_bad_bundle');
    anchor = { revision: Number(revision), sha256: anchorSha };
  } else if (revision !== ZERO || anchorSha.some((x) => x !== 0)) {
    fail('pair_bad_bundle');
  }
  const rec = b.slice(100, BUNDLE_LENGTH);
  let record: Uint8Array | null = null;
  if (flags & FLAG_RECORD) {
    checkBundleRecord(rec, vaultId, generation);
    record = rec;
  } else if (rec.some((x) => x !== 0)) {
    fail('pair_bad_bundle');
  }
  const out = { vaultId: b.slice(8, 24), generation, vk: b.slice(28, 60), anchor, record };
  b.fill(0);
  return out;
}

function live(elapsedSeconds: number): void {
  if (elapsedSeconds >= PAIR_LIFETIME_SECONDS) fail('pair_expired');
}

// ---------------------------------------------------------------- the new computer

type NewStep =
  | { at: 'begun'; key: CryptoKey }
  | { at: 'revealed'; z: Uint8Array; th: Uint8Array; codeN: string }
  | { at: 'code-ok'; z: Uint8Array; th: Uint8Array }
  | { at: 'ended' };

/** The new computer's side. Its clock starts when it is made (the caller keeps the clock). */
export class PairNew {
  private step: NewStep;

  private constructor(
    readonly vaultId: Uint8Array,
    readonly generation: number,
    readonly pairId: Uint8Array,
    readonly newDeviceId: Uint8Array,
    readonly yn: Uint8Array,
    readonly commitment: Uint8Array,
    key: CryptoKey,
  ) {
    this.step = { at: 'begun', key };
  }

  /** A new request: `pairId`, `newDeviceId` and the key pair from `random`. */
  static async begin(vaultId: Uint8Array, generation: number, random: RandomSource = systemRandom): Promise<PairNew> {
    const pairId = own(random(16));
    const newDeviceId = own(random(16));
    return PairNew.beginWith(vaultId, generation, pairId, newDeviceId, random);
  }

  /** With the ids given (the vectors). */
  static async beginWith(vaultId: Uint8Array, generation: number, pairId: Uint8Array, newDeviceId: Uint8Array, random: RandomSource = systemRandom): Promise<PairNew> {
    const { privateKey, publicKey } = await newPairKey(random);
    const commitment = await pairCommitment(vaultId, generation, pairId, newDeviceId, publicKey);
    return new PairNew(own(vaultId), generation, own(pairId), own(newDeviceId), publicKey, commitment, privateKey);
  }

  /** § 11.4.4 "Reveal": the first answer → code A to show (`yn` is what to send). */
  async reveal(ya: Uint8Array, approverDeviceId: Uint8Array, elapsedSeconds: number): Promise<string> {
    const step = this.step;
    if (step.at !== 'begun') fail('pair_no_session');
    this.step = { at: 'ended' };
    live(elapsedSeconds);
    const z = await agree(step.key, ya);
    if (constantTimeEqual(ya, this.yn)) fail('pair_bad_point');
    if (approverDeviceId.length !== 16) fail('bad_record');
    const th = await pairTranscript(this.vaultId, this.generation, this.pairId, this.newDeviceId, this.commitment, ya, approverDeviceId, this.yn);
    const { codeA, codeN } = await pairCodes(z, th);
    this.step = { at: 'revealed', z, th, codeN };
    return codeA;
  }

  /** § 11.4.4 "Check the code": code N, one attempt, spent before it is compared. */
  checkCode(typed: string, elapsedSeconds: number): void {
    const code = readPairCode(typed);
    const step = this.step;
    if (step.at !== 'revealed') fail('pair_no_session');
    this.step = { at: 'ended' };
    live(elapsedSeconds);
    if (!constantTimeEqual(encoder.encode(code), encoder.encode(step.codeN))) fail('pair_wrong_code');
    this.step = { at: 'code-ok', z: step.z, th: step.th };
  }

  /** § 11.4.4 "Receive": only after code N matched. The pairing ends either way. */
  async receive(box: Uint8Array, elapsedSeconds: number): Promise<PairBundle> {
    const step = this.step;
    if (step.at !== 'code-ok') fail('pair_no_session');
    this.step = { at: 'ended' };
    live(elapsedSeconds);
    try {
      return await openBox(step.z, step.th, box, this.vaultId, this.generation);
    } finally {
      step.z.fill(0);
    }
  }

  end(): void {
    this.step = { at: 'ended' };
  }

  /** For the vectors: `TH` and `Z` once revealed. */
  peek(): { th: Uint8Array; z: Uint8Array } | null {
    return this.step.at === 'revealed' || this.step.at === 'code-ok' ? { th: this.step.th, z: this.step.z } : null;
  }
}

// ---------------------------------------------------------------- the approver

type ApproverStep =
  | { at: 'idle' }
  | { at: 'answered'; key: CryptoKey; pairId: Uint8Array; newDeviceId: Uint8Array; commitment: Uint8Array; ya: Uint8Array }
  | { at: 'revealed'; z: Uint8Array; th: Uint8Array; codeA: string; codeN: string; pairId: Uint8Array }
  | { at: 'ended' };

/** A request as the approver read it from Mentor (§ 11.4.3 step 2). */
export interface PairRequest {
  pairId: Uint8Array;
  vaultId: Uint8Array;
  generation: number;
  newDeviceId: Uint8Array;
  commitment: Uint8Array;
}

/**
 * The approver's side: a set-up computer holding the vault at `generation`. One pairing at a time;
 * `answer` ends any earlier one first, even when it is refused. VK is not kept here: `approve` takes it.
 */
export class PairApprover {
  private step: ApproverStep = { at: 'idle' };

  constructor(
    readonly vaultId: Uint8Array,
    readonly generation: number,
    readonly deviceId: Uint8Array,
  ) {}

  /** The pairing this side answered, while it is open. */
  get pairId(): Uint8Array | null {
    return this.step.at === 'answered' || this.step.at === 'revealed' ? this.step.pairId : null;
  }

  /** § 11.4.4 "Answer": returns `Ya`. The request's fields are kept and never read again. */
  async answer(req: PairRequest, random: RandomSource = systemRandom): Promise<Uint8Array> {
    this.step = { at: 'ended' };
    if (req.pairId.length !== 16 || req.vaultId.length !== 16 || req.newDeviceId.length !== 16 || req.commitment.length !== 32) {
      fail('bad_record');
    }
    if (!constantTimeEqual(req.vaultId, this.vaultId)) fail('wrong_vault');
    if (req.generation < this.generation) fail('old_generation');
    if (req.generation > this.generation) fail('unknown_generation');
    const { privateKey, publicKey } = await newPairKey(random);
    this.step = {
      at: 'answered',
      key: privateKey,
      pairId: own(req.pairId),
      newDeviceId: own(req.newDeviceId),
      commitment: own(req.commitment),
      ya: publicKey,
    };
    return publicKey;
  }

  /** § 11.4.4 "Open the reveal": `Yn` must match the commitment, then be a valid key. */
  async openReveal(yn: Uint8Array, elapsedSeconds: number): Promise<void> {
    const step = this.step;
    if (step.at !== 'answered') fail('pair_no_session');
    this.step = { at: 'ended' };
    live(elapsedSeconds);
    if (yn.length !== PAIR_KEY_LENGTH) fail('pair_bad_point');
    const c = await pairCommitment(this.vaultId, this.generation, step.pairId, step.newDeviceId, yn);
    if (!constantTimeEqual(c, step.commitment)) fail('pair_commit_mismatch');
    const z = await agree(step.key, yn);
    if (constantTimeEqual(yn, step.ya)) fail('pair_bad_point');
    const th = await pairTranscript(this.vaultId, this.generation, step.pairId, step.newDeviceId, step.commitment, step.ya, this.deviceId, yn);
    const { codeA, codeN } = await pairCodes(z, th);
    this.step = { at: 'revealed', z, th, codeA, codeN, pairId: step.pairId };
  }

  /**
   * § 11.4.4 "Approve": code A, one attempt, spent before it is compared. On a match, the sealed box
   * and code N to show. `vk` is this computer's VK of `generation`; `iv` is drawn from `random`.
   */
  async approve(
    typed: string,
    elapsedSeconds: number,
    vk: Uint8Array,
    anchor: PairAnchor | null,
    record: Uint8Array | null,
    random: RandomSource = systemRandom,
  ): Promise<{ box: Uint8Array; codeN: string }> {
    const code = readPairCode(typed);
    const step = this.step;
    if (step.at !== 'revealed') fail('pair_no_session');
    this.step = { at: 'ended' };
    live(elapsedSeconds);
    if (!constantTimeEqual(encoder.encode(code), encoder.encode(step.codeA))) fail('pair_wrong_code');
    const bundle = buildBundle(this.vaultId, this.generation, vk, anchor, record);
    try {
      const box = await sealBox(step.z, step.th, bundle, random(12));
      return { box, codeN: step.codeN };
    } finally {
      bundle.fill(0);
      step.z.fill(0);
    }
  }

  end(): void {
    this.step = { at: 'ended' };
  }

  /** For the vectors: code A once the reveal is open. */
  peekCodeA(): string | null {
    return this.step.at === 'revealed' ? this.step.codeA : null;
  }
}
