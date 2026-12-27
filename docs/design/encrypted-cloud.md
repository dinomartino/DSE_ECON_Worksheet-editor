# Encrypted cloud: the `esv1` format

Status: **spec, phase 1 of the encrypted-cloud plan** (k-0810, 2026-12-09, user u-on1z). Plan and
reasons: the k-0804 notes (outside the repo: `PLAN.md` § 2–§ 4, § 8, § 10, § 11, `notes/opus-review.md`,
`RESEARCH.md`). Nothing here is built yet: no Rust, no app code, no Mentor routes, no schema change. The
reference implementation that produced the vectors is `scripts/esv1_reference.py` (a phase 2 seed, not app
code); the frozen vectors are in `vectors/esv1/`.

**Frozen 2026-12-10 with the user's pick (u-q6g4, "1. go for recommendation"):** the default Argon2id
settings for new wraps, 256 MiB, 3 passes, 4 lanes (§ 4.3), after phase 2's timing. They were the last
open part, so all of format version 1 is now fixed.

**Amended 2026-12-10 with the user's OK (u-u9f9, "OK spec fix"; found in phase 2, k-0814):** reader rules
only, no byte of any record, object or index changes, so this is still format version 1. § 8.5's chain walk
no longer trusts an object's unauthenticated generation byte to skip the check (`lastGeneration`), and four
details the phase 2 implementations all had to settle are now written down: a stream too short to hold
`L` (§ 6.5 step 14), JSON nesting (§ 8.2), index `version` 0 and a non-object entry (§ 8.4). The frozen files
in `vectors/esv1/` are unchanged and still pass; `index-walk.json` beside them covers the amended walk (§ 10). A change to anything fixed here is a new format version with new vector files
beside the old ones; the old files never change.

**Amended 2026-12-12 with the user's OK (k-0864, "Ok start building" on `Outbox/k-0864/DESIGN.md`: two
codes, this amendment, Mentor's pairing table):** adding a computer by approval from a set-up computer, with no
password (§ 11.4). It adds one building block (ECDH P-256, § 2.2), three KDF labels (§ 3.2), one sealed record
that only ever travels inside the pairing (`ESPB`) and its error codes (§ 9). No byte, rule or vector of
anything above changes: objects, `ESPW`, `ESCW`, `ESDN` and the index stay format version 1, and the pairing has
its own version byte. New vectors `pairing.json` and a vendored Wycheproof file sit beside the frozen ones (§ 10).

The words MUST, MUST NOT, SHOULD and MAY are used as in RFC 2119.

---

## 0. What this is, in one paragraph

A teacher who turns on **Encrypted cloud · 加密雲端（我們無法閱讀）** keeps every paper on their own
computers, as today, and gets one extra copy in DSEcon Mentor's storage (Cloudflare R2). The copy is
encrypted on the computer before it leaves, with keys that never reach Mentor. A random **vault key** (VK)
encrypts the papers; VK is locked by the **Cloud storage password · 雲端儲存密碼** the teacher chooses
(and by a **backup code**, which setup requires the teacher to make and type back, u-3ray; Mentor stores no key for it, so a vault made by an older build can still lack one). This document fixes every byte of that: the keys, the
records Mentor stores, the encrypted objects in R2, the encrypted index that lists them, and the rules a
computer follows before it believes anything the server sends.

Name rule (PLAN § 3.6, u-67v8): the password is always the **Cloud storage password**, never "password" or
"encryption password" in the interface. Below, "the password" means it.

---

## 1. Threat model

### 1.1 Parties

| Party | Holds | Trusted for |
|---|---|---|
| A **set-up computer** (the desktop app, Rust side) | VK for the current generation, in the OS keychain or only in memory | everything: it can already read the papers |
| A **new computer** | the Mentor sign-in, then the password or the backup code | nothing until it unlocks |
| **Mentor** (Vercel functions, Supabase database, its secrets) | wrap records sealed again with `VAULT_SEAL_KEY`, verifiers, encrypted device names, object metadata | availability only: storing and returning bytes |
| **Cloudflare R2** | encrypted objects | availability only |
| **Someone with the teacher's Mentor token** | a bearer token with the `vault` scope | nothing |

When a set-up computer approves a new one (§ 11.4), it is the **approver**; the new computer trusts what it
receives only after the teacher has typed a code on each computer. Mentor relays the pairing and is trusted for
nothing in it.

### 1.2 What esv1 must achieve

1. **Confidentiality against the server.** Mentor and R2, even both fully hostile, learn no paper content,
   title, folder, key name or picture. What they do learn is listed in § 1.4.
2. **Integrity against the server.** A computer never accepts a paper, an index or a key that a VK holder
   didn't write. Swapped, cut, reordered, extended, mixed or replayed objects are refused (§ 6.5).
3. **No silent loss.** A missing or bad object is *unreadable*, never *deleted* (§ 8.6). Deletion happens
   only through a tombstone in an index a VK holder wrote.
4. **Rollback and fork detection, as far as it can go** (§ 8.5): a computer that has synced before refuses
   an older index, notices an index that leaves out its own last commit or carries a commit under its id that
   it never made, and notices a computer's commit count going backwards. A brand-new computer can't (§ 13),
   so a computer without index state never trusts an old sync base either (§ 8.7).
5. **No key confusion.** Every key has one purpose, named by its KDF label; every encryption is bound to
   what it is (kind, vault, object, generation) in its associated data and its key derivation; every
   AES-GCM ciphertext carries a key commitment that is checked before decryption (§ 2.5).
6. **No downgrade.** Weaker Argon2id settings, older formats and older key generations are refused (§ 4.3,
   § 6.5, § 8.5). A newer format is never written over (§ 6.5 step 3).
7. **Offline guessing costs one Argon2id per guess**, and is only possible for someone with Mentor's
   database *and* its secrets, or with a record copied off a set-up computer (§ 4.6).
8. **Adding a computer by approval** (§ 11.4): a fully hostile Mentor relaying the pairing can't learn VK,
   can't hand the new computer a key of its own, and can't get a key of its own approved, except by guessing a
   6-digit code blind, once per pairing the teacher starts (1 in 10⁶), with every miss shown on screen. The new
   computer starts from its approver's latest index, so item 4's "brand-new computer" gap doesn't apply to it.

### 1.3 What esv1 doesn't try to do

- Protect a computer that is unlocked or has malware on it (keyloggers included).
- Protect against a bad app update (PLAN § 2, R13).
- Hide *that* a teacher uses Encrypted cloud, how much, or when (§ 1.4).
- Keep the cloud copy available: the server can delete or withhold it. The papers stay on the computers.
- Protect text sent to AI features (PLAN § 2).

### 1.4 What the server can see

Account email and IP addresses; the vault id; the generation number; the Argon2id settings and salt; how
many objects exist and their object ids (random-looking, stable for a paper within one generation); each
object's size, rounded up by Padmé (§ 6.2, at most about 12 % more, 2 % at the cap) plus a fixed overhead;
when each object and index revision was uploaded, so roughly how often each paper changes; the index's size,
which grows with the number of papers; how many computers there are and when each last synced (their
names are encrypted, § 7); wrong-password counts; for each pairing (§ 11.4), its id, both device ids, both
ephemeral public keys, the commitment, the 324-byte sealed bundle, which sign-ins took part, its timings and how
it ended (never a private key, the shared secret, either code or VK). Cloudflare and Vercel keep their own
request logs.

---

## 2. Conventions and building blocks

### 2.1 Bytes, integers, text, randomness

- `a ‖ b` is concatenation. `u8(n)`, `u32(n)`, `u64(n)` are unsigned big-endian integers of 1, 4 and 8
  bytes. (Argon2id is little-endian inside; that is RFC 9106's business, not esv1's.)
- Text is UTF-8. Passwords and key names are Unicode NFC (§ 4.1, § 3.4).
- Every key, salt and nonce comes from the operating system's random source (`getrandom` in Rust,
  `crypto.getRandomValues` in a browser, `os.urandom`/`secrets` in Python). Nothing else: no `Math.random`,
  no clock, no counter, no value derived from content (PLAN R19). The vectors replace randomness with fixed
  bytes so they can be reproduced; that substitution is only for the vectors.
- Comparisons of commitments, tags, ids and proofs MUST be constant-time.
- Hex in this document and the vectors is lower case.

### 2.2 Algorithms

| Use | Algorithm | Standard |
|---|---|---|
| Password hashing | Argon2id, version 0x13, 32-byte output, no secret K, no associated data X | RFC 9106 |
| Key derivation | HKDF-SHA-256 | RFC 5869 |
| Object ids | HMAC-SHA-256 | RFC 2104 |
| Encryption | AES-256-GCM, 96-bit IVs, 128-bit tags | NIST SP 800-38D |
| Hashes | SHA-256 | FIPS 180-4 |
| Key agreement (pairing only, § 11.4) | ECDH on P-256: the ECC CDH primitive, uncompressed SEC 1 public keys, full public-key validation | SP 800-56A Rev. 3 § 5.6.2.3.3, § 5.7.1.2; SP 800-186 § 3.2.1.3; SEC 1 v2 § 2.3.3–2.3.4 |

Nothing else. (Version 1 as frozen on 2026-12-10 had the first five rows; the key agreement row came with
§ 11.4 on 2026-12-12 and is used by nothing else.)

### 2.3 The esv1 KDF

Every derived value in esv1 comes from one function:

```
KDF(ikm, label, context, L = 32) =
    HKDF-Expand( HKDF-Extract(salt = 32 zero bytes, ikm),
                 info = "esv1 " ‖ label ‖ 0x00 ‖ context,
                 L )
```

- `label` is one of the ASCII strings in § 3.2, never containing 0x00, so `label ‖ 0x00 ‖ context` can't be
  read two ways. Every `context` used in esv1 has a fixed length for its label, so contexts can't run into
  each other either.
- **The salt is always 32 zero bytes** (RFC 5869 § 2.2's "not provided" value), because every esv1 `ikm` is
  already a uniformly random key (VK, a DK, a backup-code secret) or Argon2id output. What tells derivations
  apart (vault id, generation, object id, the per-upload random bytes) goes into `info`. RFC 5869 § 3.4
  says a salt must not be chosen or manipulated by an attacker; the per-upload random bytes sit in a header
  the server stores, so they belong in `info`, which RFC 5869 § 3.2 only requires to be independent of the
  `ikm` (it is). RFC 5869 § 3.3 allows a strong key to skip the extract step; esv1 keeps it so there is one
  code path.
- **One `ikm` is not uniform: the pairing's ECDH secret `Z`** (§ 11.4), the X coordinate of a curve point.
  For it the Extract step is not just one code path but what turns `Z` into a usable key: RFC 5869 § 3.3 says
  that for a Diffie-Hellman value "the extract part SHOULD NOT be skipped", since that value "is NOT a uniformly
  random or pseudorandom string". The salt stays 32 zero bytes, and the pairing's transcript hash goes into
  `info`, because Mentor relays every value in it and § 3.4 says a salt must not be attacker-chosen. That is
  the same key as SP 800-56C Rev. 2 § 5.1's default salt (an all-zero string one hash block long: HMAC pads a
  shorter key with zero bytes to the block length, RFC 2104 § 2).
- `L` is 32 everywhere.

### 2.4 AES-256-GCM rules (from NIST SP 800-38D)

- Keys are 32 bytes, IVs exactly 12 bytes (§ 5.2.1.1 recommends 96-bit IVs), tags exactly 16 bytes
  (§ 5.2.1.2 allows 128 down to 96 for ordinary use; esv1 uses only 128). Sealed output is
  `ciphertext ‖ tag`.
- **Each key uses exactly one IV construction for its whole life** (§ 8.2):
  - **Chunk keys** (one per upload, § 6.4) use the *deterministic* construction (§ 8.2.1): a fixed field of
    4 zero bytes, which § 8.2.1 allows when "a fresh key is limited to a single session", and an invocation
    field of the 7-byte chunk number and a 1-byte last-chunk flag. The chunk number never repeats under one
    key, so neither does the IV.
  - **Wrapping keys** (password, backup code, DK wrap, device names) use the *RBG-based* construction
    (§ 8.2.2): a 12-byte IV entirely from the OS random source, with the free field empty, as § 8.2.2
    recommends. § 8.3 then limits each key to 2³² encryptions. esv1's wrapping keys are each used a handful
    of times at most (§ 3.2), so the limit is never near.
- Per-message size: § 5.2.1.1 caps plaintext at 2³⁹−256 bits. A chunk is at most 64 KiB.
- **Key freshness and replay** (§ 8.1): a new key "shall, with high probability, be fresh", and key transport
  must give "strong assurance against replay". Upload keys are fresh by construction (32 new random bytes,
  § 6.4). Replay of old *wrapped* keys by the server is the hard case: § 8.5 and § 11.3 deal with it, § 13
  says what is left.
- **Failed checks** (Appendix B): GCM forgery chances grow with attempts, so "the system … should monitor
  and, if necessary, limit the number of unsuccessful verification attempts for each key". A computer counts
  `auth_failed` and `commit_mismatch` results. After 3 in one sync run it stops the run and shows the vault
  as unreadable rather than retrying (phase 4). Mentor's unlock rate limit (PLAN § 3.6) covers the
  password.
- Decryption may verify the tag before it produces plaintext (SP 800-38D § 7.2 allows that). Either way an
  implementation MUST NOT release any plaintext of a chunk that fails, or any plaintext of an object before
  every chunk and the framing (§ 6.5 steps 12–14) have passed.

### 2.5 Key commitment

AES-GCM doesn't commit to its key: someone who chooses the keys can make one ciphertext that opens under
two of them. esv1 adds a commitment to **every** GCM use. Each GCM key is derived together with a
**commitment** from the same input and context, under a sibling label:

```
enc key    = KDF(parent, "<name> key",    context)
commitment = KDF(parent, "<name> commit", context)
```

The commitment is stored beside the ciphertext and **checked (constant-time) before decryption**. Opening the
ciphertext under a second parent would need a second `parent` with the same 32-byte HKDF output: a
collision in HMAC-SHA-256. In v1 this isn't strictly needed (every key holder shares one VK); it makes a
wrong password or a wrong code a clean, specific result, and it is ready for several generations and later
for sharing (PLAN R9). The plan wrote the object commitment as `HKDF(upload key, "commit")`; esv1 derives it
as the upload key's sibling instead (one step fewer, same property).

---

## 3. Keys

### 3.1 The hierarchy

```
Cloud storage password (NFC UTF-8, § 4.1)                    backup code (16 random bytes, § 5)
   │ Argon2id(m, t, p, salt = vault id ‖ 32 B) → password key PK    │
   ├─ "password wrap key" ─┐                                       ├─ "code wrap key" ─┐
   ├─ "password wrap commit"                                       ├─ "code wrap commit"
   └─ "password unlock proof" → Mentor (verifier)                  └─ "code unlock proof" → Mentor
                           ▼                                                         ▼
                 VAULT KEY VK, generation g (32 random bytes, made on the first computer)
                  ├─ "object id"   → id key  → objectId = HMAC(id key, kind ‖ key name)      (§ 3.4)
                  ├─ "server auth" → proof key, authorises changes on Mentor                  (§ 3.5)
                  ├─ "device name key" / "device name commit" → computer names                (§ 7)
                  └─ "dk wrap key" / "dk wrap commit", per object → wraps that object's DK    (§ 6.3)
                                   ▼
                       DOCUMENT KEY DK (32 random bytes, one per object per generation)
                         └─ "upload key" / "upload commit" with 32 fresh random bytes N per upload
                                   ▼
                       upload key → the object's 64 KiB chunks                                  (§ 6.4)
```

- **VK is random**, not derived from the password. The password and the code only *wrap* it, so changing
  the password re-wraps 32 bytes and never re-encrypts papers.
- **Generations.** VK has a generation number `g` (u32, starting at 1). A full key change (§ 11.3) makes a
  new VK with `g + 1`, new DKs for everything, new object ids, and raises the minimum generation. Every
  record and object names its generation; a reader uses exactly that generation's VK and never tries others
  (PLAN R8).
- **DK** stays the same for an object for its whole life in one generation, and its wrap is copied verbatim
  into each new upload (§ 6.3). Each upload gets a fresh upload key from DK and 32 new random bytes.
- The **index** (§ 8) is an object like the papers, with its own DK.

### 3.2 Every KDF use

| Label | ikm | context | Gives | Used how often per key |
|---|---|---|---|---|
| `password wrap key` | PK | the password record's first 72 bytes (§ 4.4) | AES key sealing VK | once per record |
| `password wrap commit` | PK | same | commitment, 32 B | — |
| `password unlock proof` | PK | same | unlock proof sent to Mentor | — |
| `code wrap key` | code secret | the code record's first 28 bytes (§ 5.3) | AES key sealing VK | once per record |
| `code wrap commit` | code secret | same | commitment | — |
| `code unlock proof` | code secret | same | unlock proof for the code route | — |
| `object id` | VK | `vaultId ‖ u32(g)` | the id key (HMAC key) | — |
| `server auth` | VK | `vaultId ‖ u32(g)` | the proof key (§ 3.5) | — |
| `device name key` | VK | the name record's first 44 bytes (§ 7) | AES key for one computer's name | a few times (renames) |
| `device name commit` | VK | same | commitment | — |
| `dk wrap key` | VK | the object header's first 60 bytes (§ 6.1) | AES key wrapping this object's DK | once per object per generation |
| `dk wrap commit` | VK | same | commitment | — |
| `upload key` | DK | header bytes 0–60 ‖ N (92 bytes) | the chunk key for one upload | once |
| `upload commit` | DK | same | commitment | — |
| `pair code` | the pairing's `Z` | its transcript hash `TH` (32 bytes, § 11.4) | the two 6-digit codes | — |
| `pair bundle key` | `Z` | `TH` | AES key sealing the bundle | once (one pairing) |
| `pair bundle commit` | `Z` | `TH` | commitment | — |

On the wire each label is prefixed: the info for `object id` is the bytes of `esv1 object id`, then 0x00,
then the context. Labels are case-sensitive ASCII with single spaces.

Because the contexts include the vault id, the generation and (where it applies) the object id, the same
VK, code or password never yields the same key for two different things, and a record or object moved
to another vault, generation or object derives different keys and fails its commitment.

### 3.3 Identifiers

- **Vault id**: 16 random bytes, made with the vault, never changed (a full key change keeps it).
- **Device id**: 16 random bytes per computer, made when the computer is set up, kept in its local state.
- **Object id**: 32 bytes, § 3.4.

### 3.4 Object ids

```
id key   = KDF(VK, "object id", vaultId ‖ u32(g))
objectId = HMAC-SHA-256(id key, u8(kind) ‖ keyName)
```

- `kind` is 1 for a paper (any sync key) and 2 for the index. For the index, `keyName` is empty, so the
  index's id is `HMAC(id key, 0x02)`.
- `keyName` is the sync engine's logical key (`docs/design/sync-engine.md` § The source interface):
  `<id>.worksheet.json`, `trash/<id>.worksheet.json`, later `graphs/…` and the reserved names. It MUST be
  NFC UTF-8, 1–1024 bytes, without U+0000; anything else is `bad_key`.
- The same paper gets the same object id on every computer of one generation, so the server can
  compare-and-swap per paper (PLAN R1). It looks random to the server, which can't tell which paper it is,
  or link the same paper across generations.
- Moving a paper to Trash changes its key, so its object id: the engine sees a remove and a write, as it
  does today.

### 3.5 The proof key

```
proof key = KDF(VK, "server auth", vaultId ‖ u32(g))
```

Every computer holding VK has it; Mentor can't get VK from it. Mentor requires proof of it on every changing
route (new object versions, index commits, deletions, the password and code wraps, adding or removing
computers) (PLAN R5). **Starting over is the one exception** (PLAN § 3.6, Mentor k-0815): the proof key is
optional there, because a teacher who lost the password, the backup code and every set-up computer has no
proof key to send. See *Start over* below.

- **It crosses the wire once per generation**: at vault creation and at a full key change (both also need a
  fresh website sign-in, § 11.3), over TLS, never in a URL or a log. Mentor keeps it sealed with
  `VAULT_SEAL_KEY`, like the wraps.
- **Every changing request carries an HMAC, not the key**: `HMAC(proof key, "esv1 request" ‖ 0x00 ‖ a
  server nonce ‖ method ‖ path ‖ SHA-256(body))`. Phase 3 fixes the exact framing and the nonce's life; the
  rule fixed here is that the proof key is never a bearer value, so one captured request (a log, a monitoring
  tool) gives a replay of that request at most, not write power over the whole generation.
- **Start over (`DELETE /vault`) does not need the proof key.** It needs a **fresh website confirmation**
  (the sign-in page re-authenticates with `max_age=0`, so a stolen token alone can't do it). A proof sent
  with it must be valid (a wrong one is refused), but none is required. Without one, Mentor emails the
  account (a "deleted" notice) and keeps the old vault's rows and files for 30 days; there is no restore
  tool, so undoing it is a manual database job. This follows PLAN § 3.6 ("Losing things": no password, no
  code, no set-up computer → Settings → Start over), which can only work without the proof key; it
  replaces the earlier "starting over needs the proof key" in this section and in PLAN R5 (k-0815).
- A malicious Mentor that learns the proof key gains nothing it doesn't already have: it can already refuse or
  delete, and it still can't write an object or an index a computer will accept (that needs DKs and VK).

---

## 4. The Cloud storage password

### 4.1 Text rules

- The typed text is converted to Unicode **NFC**, then UTF-8. **Nothing is trimmed and case is kept.**
  Any script is allowed; NFC makes `é` typed as one code point (Windows) and as `e` + U+0301 (some macOS
  input) the same password.
- Refused, never "fixed": text that isn't valid Unicode (a lone UTF-16 surrogate: `bad_password_text`, never
  replaced with U+FFFD), empty text, and more than **1024 bytes** after NFC (`bad_password_text`). NIST
  SP 800-63B-4 asks verifiers to allow at least 64 characters; 1024 bytes is 64 characters in any script
  with plenty to spare, and keeps a hostile input from making Argon2id hash megabytes.
- The text checks run **before** the record is looked at (§ 4.5). In JavaScript, `String.prototype.normalize`
  passes lone surrogates through, so `isWellFormed()` runs first.
- **NFC, not NFKC.** NIST SP 800-63B-4 (Password Verifiers) says verifiers SHOULD normalize with NFC; the
  NFKC/NFKD advice was revision 3's. NFKC would also fold full-width letters into half-width ones, which
  Hong Kong input methods switch between (`Ａ` vs `A`, U+3000 vs space). esv1 keeps NFC, and the setup screen
  (phase 4) warns when a new password contains full-width Latin letters, digits or U+3000: "This password
  has full-width characters; you'll need to type it the same way every time."

### 4.2 Strength rule (only when setting or changing it)

- **At least 10 characters, counted as Unicode code points after NFC.** Changed from 15 to 10 on the
  user's word (u-apzt, 2026-12-15), after being told the trade-off. **This is below NIST SP 800-63B-4**
  (checked at pages.nist.gov, Password Verifiers), which says a password used as a single-factor
  authenticator "SHALL" be at least 15 characters, counting each code point as one character. The Cloud
  storage password is a single factor, and someone with full control of Mentor can try it offline (§ 4.6),
  where NIST's online throttling doesn't help; a shorter minimum makes that guessing cheaper. What keeps it
  bounded: the meter (PLAN § 3.6, phase 4) must still reach **Strong** before a password is accepted, Argon2id
  runs at the § 4.3 settings, and the "Suggest a passphrase" option (five EFF words) is far longer. A Chinese
  passphrase counts each character once.
- No composition rules (NIST says "SHALL NOT").
- This rule is checked **only** when a password is set or changed (vectors: `newPasswordRule`). Unlocking
  never refuses a password for being short: the rule may change, and a refused unlock would lock teachers
  out of their own papers.

### 4.3 Argon2id settings

| | Memory `m` (KiB) | Passes `t` | Lanes `p` |
|---|---|---|---|
| **Floor** (refused below: `weak_kdf_settings`) | 65,536 (64 MiB) | 3 | — |
| **Ceiling** (refused above: `kdf_settings_out_of_range`) | 1,048,576 (1 GiB) | 16 | 1 to 16 |
| **Default** for new wraps (frozen 2026-12-10, u-q6g4) | 262,144 (256 MiB) | 3 | 4 |

- The floor is RFC 9106's SECOND RECOMMENDED option (§ 4 step 2 and § 7.4: t=3, 64 MiB), as PLAN § 3.6
  set it. OWASP's lower floor (19 MiB, t=2) is not esv1's. Settings below the floor are refused **before**
  Argon2id runs, so a hostile server can't even make a computer compute a weak hash.
- The ceiling (1 GiB, 4× the default) exists so a hostile server can't make a computer allocate
  without limit: RFC 9106's FIRST RECOMMENDED 2 GiB would swap or fail on the 4–8 GB laptops schools buy.
  16 passes keeps the worst case to tens of seconds. Lanes have no floor beyond RFC 9106's 1; lanes outside
  1–16 are `kdf_settings_out_of_range`. A record both below the floor and above the ceiling (32 MiB with
  20 passes) is `weak_kdf_settings`: the floor is checked first.
- **Lanes: 4, not 1 as PLAN § 3.6 wrote.** Both RFC 9106 recommendations use p = 4 lanes (§ 4 steps 1, 2
  and 4: "Select p=4 lanes"). Lanes change the output, so they're fixed per wrap and stored in it. They
  don't change the attacker's cost per guess (the same memory and passes in total), but they let a
  multithreaded implementation finish up to four times sooner, which buys more memory for the same wait. A
  single-threaded implementation (hash-wasm in a browser) computes the 4 lanes one after another and gets
  the same result in the same time as p = 1.
- **Frozen 2026-12-10** (the user's pick, u-q6g4; numbers in `docs/design/argon2-timing.md`). Phase 2
  measured 256 MiB, 3 passes, 4 lanes at 0.10 s on a 10-core Apple silicon Mac and 0.18 s on a server. It
  estimated about 0.5 s on a 2015–2017 Intel MacBook and about 0.8 s on a low-end Windows laptop, inside the
  one-second aim. New password wraps use these settings. Only the default was
  ever open: the floor and ceiling are fixed, and every wrap carries its own settings, so a wrap with other
  settings within them still opens. `password-wrap.json`'s `provisional-default-256MiB` (named before the
  freeze) is a wrap at exactly this default.
- Writers SHOULD choose `t > log₂(m × 1024) − 26`: RFC 9106 § 7.2 says this many passes completely prevents
  the [AB16] trade-offs (stated for Argon2i; Argon2id's first half-pass is Argon2i). 256 MiB needs t ≥ 3;
  1 GiB would need t ≥ 5.
- RFC 9106 § 4 step 9 asks for memory wiping where side channels matter: the Rust side zeroes the password,
  PK and the Argon2 memory after use (`zeroize`).
- Salt: 32 bytes from the OS (RFC 9106 § 3.1 recommends 16 and allows any length; the plan chose 32). A new
  salt on every new wrap: setup, password change, re-wrap with stronger settings, full key change.
- Re-wrapping with stronger settings when the password is next typed on a faster computer (PLAN § 3.6) is
  allowed: it is a password change to the same password with a new salt (§ 11.1).

### 4.4 The password wrap record (`ESPW`, 164 bytes)

Stored by Mentor (in its database, sealed again with `VAULT_SEAL_KEY`; that outer seal is Mentor's and not
part of esv1), never in R2.

| Offset | Size | Field | Value |
|---|---|---|---|
| 0 | 4 | magic | `ESPW` (45 53 50 57) |
| 4 | 1 | format version | 1 |
| 5 | 1 | KDF | 1 = Argon2id v0x13 |
| 6 | 2 | reserved | 0 |
| 8 | 16 | vault id | |
| 24 | 4 | generation `g` | u32 |
| 28 | 4 | memory `m` (KiB) | u32 |
| 32 | 4 | passes `t` | u32 |
| 36 | 4 | lanes `p` | u32 |
| 40 | 32 | salt | random |
| 72 | 32 | commitment | `KDF(PK, "password wrap commit", Q)` |
| 104 | 12 | IV | random |
| 116 | 48 | sealed VK | AES-256-GCM(wrap key, IV, VK, AAD = Q): 32 + 16 bytes |

`Q` = bytes 0–72 (magic through salt). `PK = Argon2id(P = password bytes, S = vault id ‖ salt (48 bytes),
p, T = 32, m, t)`; `wrap key = KDF(PK, "password wrap key", Q)`; `unlock proof = KDF(PK, "password
unlock proof", Q)`.

**The vault id is part of Argon2id's salt input**, not only of the HKDF step after it: otherwise a hostile
server could hand many new computers the same salt and settings, compute one Argon2id per guess and test it
against every captured unlock proof at once (the HKDF step that names the vault is cheap). With the vault id
inside, each guess costs one Argon2id per vault.

Every field before the commitment is both in the KDF context and in the AAD, so a changed setting, salt,
generation or vault id gives a different key (seen as `wrong_password`) and can't be swapped in.

### 4.5 Opening a password wrap, in order

1. Check the typed text (§ 4.1) → `bad_password_text`.
2. Length < 8 → `bad_record`. Magic isn't `ESPW` → `bad_magic`. Version 0 → `bad_version`; above 1 →
   `newer_version`.
3. Length ≠ 164, KDF ≠ 1, or reserved ≠ 0 → `bad_record`.
4. Vault id ≠ the expected one → `wrong_vault`.
5. Generation below this computer's minimum (a new computer's minimum is 1) → `old_generation`.
6. Settings below the floor → `weak_kdf_settings`; above the ceiling, or lanes outside 1–16 →
   `kdf_settings_out_of_range`. (Before any Argon2id.)
7. PK = Argon2id(…); compare the commitment → `wrong_password`.
8. Open the sealed VK → `auth_failed` (right password, damaged record).

Result: `(g, VK)`. The computer then raises its minimum generation to `g` at once, not only when it next
reads an index, and keeps only this VK (and, read-only for § 8.5's chain walk, the previous one if it has it).

A **new computer** gets the record only after Mentor checks its unlock proof: it first
asks Mentor for the vault id, generation, settings and salt, builds `Q` from them, computes PK and the
unlock proof, sends the proof, receives the record, and then runs the steps above (checking that the record's
`Q` is the one it built). A server that lies about the settings is refused at step 6 or fails at step 7.

### 4.6 Who can guess the password

What lets someone test a guess offline: the record (one Argon2id per guess, then compare the commitment),
or the unlock proof. Mentor stores the record sealed with `VAULT_SEAL_KEY` and the proof only as
`HMAC(VAULT_PEPPER, unlock proof)`, both secrets outside the database. So a stolen database alone gives
nothing to test against; the database *and* Mentor's secrets (or a hostile operator) give one Argon2id
per guess. A computer's cached record (for the 30-day "Check you still remember it", PLAN § 3.6) is the same
exposure on that computer, which already holds VK anyway.

The unlock proof is a bearer value: anyone who sees it can fetch the record, but the record still needs the
password. Mentor never logs it.

A hostile server can also give a **new** computer weaker settings than the real record (any at or above the
floor) and a salt of its choosing. The record then won't open, but the unlock proof the computer sent is now
a guessing target at the cheaper settings: at the floor, about 4× cheaper per guess than the 256 MiB default.
A set-up computer never sends a new unlock proof; only new computers are exposed, and only to a server
that is already hostile. Listed in § 13.

---

## 5. The backup code

### 5.1 What it is

**16 random bytes (128 bits)**, printed as **26 Crockford base32 digits plus 2 check digits**, in seven
groups of four: `7KBV-38P8-6J52-HW46-8529-C0GZ-7C8C` (the vectors' code). Pinned here; the plan said
"130 random bits plus one check character". 26 digits carry 130 bits, so 2 of them must be zero: the value
is a 128-bit number and the first digit is always 0–7 (review R10). 128 random bits can't be guessed, so the
code needs no slow hashing.

- Alphabet (Crockford): `0123456789ABCDEFGHJKMNPQRSTVWXYZ` (no I, L, O, U).
- Data digits: the 128-bit big-endian number `n` as 26 base-32 digits, most significant first.
- Check digits: `c = n mod 1021` as two base-32 digits (`c >> 5`, `c & 31`). 1021 is prime and doesn't
  divide 32 or any digit difference (at most 31), so **every single mistyped character and every swap of
  two neighbouring characters is caught**; other typos slip through about once in 1021, and then the code
  wrap's commitment still says "wrong code" (§ 5.4).
- Why not Crockford's own check symbol (mod 37): it adds `* ~ $ = U`, which are easy to misread on paper
  and awkward to find on a keyboard. Two ordinary digits also make 28 characters, seven even groups.

### 5.2 Reading a typed code

- Any non-ASCII character (a full-width `７` from a Chinese input method, `ß`) → `bad_code_format`, before
  anything else: Unicode case mapping would turn `ß` into `SS`, and implementations would disagree.
- Upper-case it (ASCII only); drop `-` and spaces; read `O` as 0 and `I`, `L` as 1 (Crockford's own
  decoding, which is unambiguous by design).
- Not 28 characters after dropping `-` and spaces, or any other character (`U`, `*`, punctuation) →
  `bad_code_format`.
- First digit above 7 → `noncanonical_code` (never masked down to 128 bits).
- Check digits wrong → `bad_code_check`.

### 5.3 The code wrap record (`ESCW`, 120 bytes)

| Offset | Size | Field |
|---|---|---|
| 0 | 4 | magic `ESCW` |
| 4 | 1 | format version 1 |
| 5 | 3 | reserved, 0 |
| 8 | 16 | vault id |
| 24 | 4 | generation `g` |
| 28 | 32 | commitment `KDF(secret, "code wrap commit", Q)` |
| 60 | 12 | IV, random |
| 72 | 48 | sealed VK: AES-256-GCM(`KDF(secret, "code wrap key", Q)`, IV, VK, AAD = Q) |

`Q` = bytes 0–28. Unlock proof = `KDF(secret, "code unlock proof", Q)`. The commitment is also the plan's
"check value" that tells a wrong code from a damaged record (PLAN § 3.2): one value, not two.

A code wraps **one generation only**. Every full key change makes a new code (or removes it), even when the
old code wasn't exposed (§ 11.3): if the old code also opened the new generation's wrap, a hostile server
that kept the old generation's wrap could hand it to a new computer, which would unlock the old VK with the
code the teacher types.

### 5.4 Opening a code wrap, in order

1. Read the typed code (§ 5.2) → `bad_code_format`, `noncanonical_code`, `bad_code_check`. A mistyped
   code never reaches Mentor or the record.
2. Length < 8 → `bad_record`; magic → `bad_magic`; version → `bad_version` / `newer_version`.
3. Length ≠ 120 or reserved ≠ 0 → `bad_record`.
4. Vault id → `wrong_vault`; generation below the minimum → `old_generation`.
5. Commitment → `wrong_code`.
6. Open → `auth_failed`.

---

## 6. Objects (`ESV1`)

One object per paper revision, and one per index revision. Objects are immutable; R2 keeps them under
`vault/<userId>/<objectId>/<revision>` (PLAN § 5).

### 6.1 The header (216 bytes)

| Offset | Size | Field | Value |
|---|---|---|---|
| 0 | 4 | magic | `ESV1` (45 53 56 31) |
| 4 | 1 | format version | 1 |
| 5 | 1 | kind | 1 = paper, 2 = index |
| 6 | 1 | chunk shift | 16 (chunks of 2¹⁶ = 65,536 bytes) |
| 7 | 1 | reserved | 0 |
| 8 | 16 | vault id | |
| 24 | 32 | object id | § 3.4 |
| 56 | 4 | VK generation `g` | u32 |
| 60 | 32 | DK wrap commitment | `KDF(VK, "dk wrap commit", P)` |
| 92 | 12 | DK wrap IV | random |
| 104 | 48 | wrapped DK | AES-256-GCM(`KDF(VK, "dk wrap key", P)`, IV, DK, AAD = P) |
| 152 | 32 | upload nonce `N` | 32 fresh random bytes per upload |
| 184 | 32 | upload commitment | `KDF(DK, "upload commit", P ‖ N)` |

`P` = bytes 0–60 (magic through generation): exactly the plan's "format ‖ vault id ‖ object id ‖ kind ‖ g"
(R8), as fixed bytes. The header is a fixed binary layout (no JSON, no optional fields, no length field):
version 1 has one header size, so there is nothing to parse loosely. Fields that are readable are
authenticated: `P` by the DK wrap, the whole header by every chunk (§ 6.4).

Why these fields and this order: everything a reader must check *before* using a key (magic, version, kind,
vault, object, generation) is in the first 60 bytes and costs no cryptography; then comes what needs VK (the
DK wrap), then what needs DK (the upload commitment). The chunk shift is in the header (the plan listed a
chunk size) but only 16 is valid in version 1.

### 6.2 The plaintext stream: length, document, padding

```
stream = u64(L) ‖ document bytes (L of them) ‖ zero bytes up to padme(8 + L)
```

- The document bytes are exactly what the sync engine writes for that key today (a `.worksheet.json`), or
  the index JSON (§ 8.2). esv1 never parses a paper.
- **The true length is inside the encryption**, so the server sees only the padded size.
- **Padmé** (Nikitin et al., "Reducing Metadata Leakage from Encrypted Files and Communication with PURBs",
  PETS 2019, Algorithm 1, checked against the paper):

  ```
  E = floor(log2(X)); S = floor(log2(E)) + 1; z = E − S; m = 2^z − 1
  padme(X) = (X + m) & ~m            (for X ≥ 2; esv1 always has X = 8 + L ≥ 8)
  ```

  It leaks O(log log M) bits of the length and costs at most about 12 % (2 % near the cap).
- Readers MUST check the padding: the stream length equals `padme(8 + L)` exactly and every padding byte is
  zero (`bad_padding`); `L` beyond the stream is `bad_length`. Only a VK holder writes streams, so this is
  about one canonical encoding that catches implementation bugs early, not about an attack.
- **No compression** in version 1: compressing before encrypting leaks content through size, and adds a
  decompression surface. Pictures inside papers are already compressed.

### 6.3 The document key and its wrap

- A new object (a new key name, or every object after a full key change) gets a new random DK.
- The DK wrap (header bytes 60–152) is made once per object per generation and **copied byte for byte**
  into each later upload of that object, from the upload the accepted index lists (review R8). Its key is
  derived per object (`P` has the object id), so even without copying it would be used only a few times.
  Two computers that create the same key at once (the sync engine's derived-id conflict copy, a paper
  restored from Trash on two computers) each make their own DK: harmless (random IVs, a handful of wraps),
  and the next upload copies the wrap of whichever object the index kept.
- The wrap's AAD and KDF context both include `P`, so a header whose kind, vault, object or generation was
  changed can't open the DK (`commit_mismatch`).

### 6.4 Chunks

```
upload key  = KDF(DK, "upload key", P ‖ N)
AAD         = SHA-256(header, all 216 bytes)
stream      → chunks of 65,536 bytes; the last one holds the rest (1 to 65,536 bytes)
chunk i     = AES-256-GCM(upload key, IV_i, chunk bytes, AAD)        (length + 16)
IV_i        = 00 00 00 00 ‖ u56(i) ‖ (01 if i is the last chunk, else 00)
object      = header ‖ chunk 0 ‖ chunk 1 ‖ … ‖ chunk n−1
```

- This is the STREAM construction (Hoang, Reyhanitabar, Rogaway and Vizár, 2015), as age and libsodium's
  secretstream use: the counter stops reordering, dropping and duplicating chunks; the last-chunk flag
  stops truncation at a chunk boundary and anything appended after the end.
- The stream is never empty (it always has the 8-byte length), so **the last chunk is never empty**.
  A last chunk of 16 bytes (a tag and no data) is refused before any decryption (`empty_last_chunk`).
- `N` MUST be fresh random bytes for every upload, and MUST NOT be derived from anything. Re-sealing
  different bytes with an old `N` and the same DK would reuse every chunk IV under the same key: the one
  thing SP 800-38D Appendix A says breaks GCM completely. Uploading the *same* object bytes again (a retry)
  is fine.
- Every chunk's AAD is the whole header's hash, so a body can't be moved under another upload's header, and
  every header field is covered.

### 6.5 Reading an object, in order

The reader knows which vault, which kind, which object id (computed by the caller from the key name, or the
index's id, with the VK and generation it holds) and holds VK for one generation `g` with a local minimum
generation. These steps run in this order; the vectors assert the first error.

1. Length < 8 → `truncated`.
2. Magic isn't `ESV1` → `bad_magic`.
3. Version 0 → `bad_version`; above 1 → `newer_version`. The reader MUST NOT write over a newer object (no
   new upload of that object, no index commit that drops or replaces it), as `SYSTEM_ARCHITECTURE.md`
   § Schema evolution does for documents. But this byte is checked before any cryptography, so a server
   could flip it: a paper's object is first checked against the SHA-256 in the index (§ 8.6), which makes a
   flipped byte `unreadable`, not `newer_version`; an index's `newer_version` is never stored as a fact, is
   re-checked every run, and is worded "Update the app, or the cloud copy is damaged".
4. Length < 216 + 17 → `truncated`.
5. Kind not 1 or 2, chunk shift ≠ 16, or reserved ≠ 0 → `bad_header`.
6. Kind ≠ the expected kind → `wrong_kind`.
7. Vault id ≠ expected → `wrong_vault`.
8. Object id ≠ expected → `wrong_object`.
9. Generation below the local minimum, or below the generation of the VK held → `old_generation`; above it
   → `unknown_generation` (a newer generation: this computer must unlock again, § 11.3). An old object never
   prompts for the password. (§ 8.5's chain walk opens older-generation index objects with the kept previous
   VK, as a separate reader of that generation.)
10. Body (length − 216) above the cap (§ 6.6) → `too_large`. With `full = 65,552`, `n = ceil(body / full)`
    and the last chunk `body − (n − 1) × full` bytes: if that is below 17 → `empty_last_chunk`.
11. DK wrap commitment → `commit_mismatch`; open the DK → `auth_failed`.
12. Upload commitment → `commit_mismatch`.
13. Open every chunk `i` with `IV_i` (the last-chunk flag set only for `i = n − 1`) → `auth_failed`. A cut,
    dropped, reordered, appended or flipped chunk fails here.
14. Framing: a stream shorter than 8 bytes (so `L` can't be read) → `bad_length`; `L` (read as an
    unsigned 64-bit number) beyond the stream → `bad_length`; `L` above the cap →
    `too_large`; stream length ≠ `padme(8 + L)` or a non-zero padding byte → `bad_padding`.

Result: the document bytes. What the document *means* (the paper's own id matching the key name, the index
rules) is checked above this layer (§ 8).

### 6.6 Size cap

**25 MiB (26,214,400 bytes) of document text per object.** The largest body is then
`maxBody = padme(8 + 26,214,400) + 16 × ceil(padme(8 + 26,214,400) / 65,536)` = 26,745,216 bytes, and
the largest object 216 bytes more. Pinned here; the plan said "e.g. 25 MB". Why: the web
build already squeezes a paper's pictures into a shared 5 MB budget (`src/export/imageImport.ts`), so 25 MiB
is five times the largest web paper and leaves room for desktop papers with many photos; a 25 MiB
object costs at most a few times one chunk of memory when read chunk by chunk (review R18), or about
100 MB at the peak if it is read whole (UTF-16 text, UTF-8, stream, ciphertext), fine on a desktop; and it
keeps one teacher's 1 GiB quota from going in a few uploads. A paper above the cap is not uploaded: it stays
on the computers and the Storage tab says which one and why (phase 4). Big pictures can become their own
objects in a later format version.

---

## 7. Computer names (`ESDN`)

Mentor's computers list keeps each computer's name encrypted (PLAN § 2, R14):

| Offset | Size | Field |
|---|---|---|
| 0 | 4 | magic `ESDN` |
| 4 | 1 | format version 1 |
| 5 | 3 | reserved, 0 |
| 8 | 16 | vault id |
| 24 | 4 | generation `g` |
| 28 | 16 | device id |
| 44 | 32 | commitment `KDF(VK, "device name commit", Q)` |
| 76 | 12 | IV, random |
| 88 | 17–272 | the name (NFC UTF-8, 1–256 bytes), sealed with `KDF(VK, "device name key", Q)`, AAD = Q |

`Q` = bytes 0–44. Writers seal NFC UTF-8 names of 1–256 bytes. Reading: length < 8 → `bad_record`; magic →
`bad_magic`; version → `bad_version` / `newer_version`; length outside 105–360 bytes or reserved ≠ 0 →
`bad_record`; vault → `wrong_vault`; generation as § 6.5 step 9 → `old_generation` / `unknown_generation`;
device id ≠ the row's → `wrong_object`; commitment → `commit_mismatch`; open → `auth_failed`; not UTF-8 →
`bad_record`. Names are re-sealed under the new VK at a full key change.

---

## 8. The index and its compare-and-swap

### 8.1 What it is for

The index is the **only** list of papers a computer believes (PLAN R2) and the **commit point** of every
change (R1). It is an `ESV1` object of kind 2 at object id `HMAC(id key, 0x02)`, with its own DK.

### 8.2 Its plaintext: strict UTF-8 JSON

```json
{
  "format": "esv1-index",
  "version": 1,
  "vaultId": "<32 hex>",
  "generation": 1,
  "minGeneration": 1,
  "revision": 7,
  "prev": "<64 hex: SHA-256 of the whole revision-6 index object>",
  "writer": "<32 hex: device id of the computer that wrote this revision>",
  "devices": { "<device id hex>": { "revision": 7 }, "<device id hex>": { "revision": 5, "removed": true } },
  "passwordWrap": "<64 hex: SHA-256 of the current ESPW record>",
  "codeWrap": "<64 hex: SHA-256 of the current ESCW record> or null",
  "entries": [
    { "key": "<id>.worksheet.json", "objectId": "<64 hex>", "sha256": "<64 hex of the paper object>",
      "size": 18432, "deleted": false, "title": "…", "folder": "…", "updatedAt": "…" }
  ]
}
```

Required fields (all of them; any missing or of another type is `index_bad`, an entry's is `index_bad_entry`):

| Field | Type |
|---|---|
| `format` | the string `esv1-index` |
| `version` | integer (1) |
| `vaultId`, `writer` | 32 lower-case hex characters |
| `generation`, `minGeneration`, `revision` | integer |
| `prev` | 64 lower-case hex, or `null` exactly when `revision` is 1 |
| `devices` | object: keys 32 lower-case hex; values objects with integer `revision` and optional boolean `removed` |
| `passwordWrap` | 64 lower-case hex |
| `codeWrap` | 64 lower-case hex or `null` |
| `entries` | array of objects: `key` (a valid key name, § 3.4), `objectId` and `sha256` (64 lower-case hex), `size` (integer), `deleted` (boolean) |

**Strict JSON**, so that every implementation reads one index the same way (a former key holder, § 13,
could otherwise write an index the app and the independent decrypter read differently): UTF-8 without a
byte-order mark; **no duplicate key in any object at any depth**; numbers only as non-negative integer
tokens (no `.`, no exponent, no `-`, no leading zeros, no NaN or Infinity) below 2⁵³; strings valid Unicode
(no lone `\uD800`-style escapes); hex exactly the length given and lower case; **no value nested deeper than
64 levels** (the top-level value is level 0, each array element or object member one level below its
container; a value at level 65 or deeper, scalar or not, refuses the whole index; amended 2026-12-10, u-u9f9:
an index is four levels deep, and the limit keeps a hostile index from exhausting a reader's stack, the same
input in every implementation). Anything else is `index_bad`.

- `revision` starts at 1 and goes up by exactly 1 per commit. After a full key change the revision keeps
  counting and `prev` is the last old-generation index's hash, so the chain runs across generations.
- `devices[d].revision` is the last revision computer `d` committed. The writer sets its own entry to the new
  revision and copies every other entry, changing only `removed` when it is the computer doing "Remove this
  computer". A removed computer keeps its entry; entries are never deleted (a deleted entry would look like
  a rollback, § 8.5). `removed` is information for the computers list, not an authority: any VK holder can
  write any entry.
- `passwordWrap` and `codeWrap` let a set-up computer check that the records Mentor holds are the ones a VK
  holder set (PLAN § 3.4 point 5, R5). A mismatch means "Your backup code / cloud storage password may not
  work any more" with a fix-it button (phase 5); it never stops sync.
- `entries[].sha256` is the SHA-256 of the paper's **whole object** (header and chunks), which binds the
  index to exactly one upload. `size` is the object's byte length. `deleted: true` is a tombstone.
- App fields (`title`, `folder`, `updatedAt` and anything later) are allowed in entries and at the top
  level. **A writer MUST keep every top-level field it doesn't know, and every unknown field of an entry it
  doesn't change** (the `KNOWN_KEYS` lesson: a field that isn't carried forward vanishes on the next save).
  When a writer replaces an entry's object, it drops that entry's unknown fields: a newer build's per-entry
  field (a thumbnail pointer, a digest) would otherwise describe content that is gone. A future field that
  must always stay consistent with the data needs a new index `version`, which older builds open read-only.
- The index's identity is its object's SHA-256, not its JSON text, so the JSON needn't be byte-canonical.

### 8.3 Committing a change

```
write(key, text, expectRevision):
  1. seal the paper → object O (a new N; the DK wrap copied)          § 6
  2. upload O to the paper's object id                                (presigned PUT, Mentor checks the proof)
  3. build index revision r+1 from the accepted revision r:
       entry for key → { objectId, sha256(O), size(O), … }, devices[me] = r+1, prev = sha256(index r)
  4. seal it → index object X; save "pending: (r+1, sha256(X))" locally, durably
  5. compare-and-swap X on Mentor: expectRevision = r
  6. only when the swap lands is the write `ok`; then update the local state (§ 8.5) and clear pending
```

- On a lost swap (another computer committed first): clear pending, re-read the index (§ 8.5), merge (the
  sync engine's keep-both path for the same paper, plain merge for others), go to step 3. The uploaded `O`
  is reused; an object no index points to is an orphan that Mentor's sweep removes after 30 days.
- Mentor's revision counter is untrusted: a computer compares the authenticated `revision` inside with what
  Mentor labelled it (`index_server_revision_mismatch`).
- Deletions are a new index revision with `deleted: true` for the entry. A tombstone MAY be dropped from the
  index after 90 days; a computer that was away longer then sees the paper as gone and moves it to Trash,
  which is the right outcome for a deleted paper.
- A crash between steps 5 and 6 is safe: the next read shows the commit, and § 8.5 rule 7 accepts a
  `devices[me]` higher than the computer remembers **only** if it matches the saved pending commit.
- **Several commits can be waiting for an answer** (note 2026-12-24, k-1089; the rules are unchanged). A commit
  whose answer was lost may have landed, or may still land, when the next one for the same revision is
  sealed. So saving a pending commit never replaces an earlier unanswered one: the app keeps them all, in the
  state file beside the state (`unanswered`, which 1.0.1 passes over), and gives rule 7 the one whose SHA-256
  is the object in hand. At most one can land. A `conflict` answer doesn't clear them by itself (it can be the
  second answer to a commit that landed): the index is re-read, and accepting it settles every commit at or
  below its revision. Up to 1.0.1 only the newest was kept, and a computer could refuse its own commit for good.

### 8.4 Checks on one index (after § 6.5 has opened it), in order

1. Not strict JSON (§ 8.2) → `index_bad`. `format` ≠ `esv1-index` or `version` not an integer →
   `index_bad`; `version` above 1 → `index_newer_format` (read-only: never commit on top of it), checked
   before any other field, so a newer index with new fields gets this code; `version` 0 → `index_bad`.
2. Any required field missing or ill-typed (§ 8.2's table); `revision` < 1; `prev` null when `revision` > 1
   or present at 1; a device entry above `revision`; `devices[writer].revision` ≠ `revision` → `index_bad`.
3. `vaultId` ≠ the header's, `generation` ≠ the header's, or `minGeneration` not in 1…`generation` →
   `index_generation_mismatch`.
4. Each entry (after steps 1–3, so a wrongly typed entry is `index_bad_entry`, not `index_bad`; that
   includes an element of `entries` that isn't an object at all): well-typed, a valid key name, `objectId` = `HMAC(id key, 0x01 ‖ key)` for its `key`, no key
   twice → `index_bad_entry`.

### 8.5 Rollback and fork rules

A computer keeps, per vault (§ 8.7): the last accepted `revision`, its object's SHA-256 and its
`generation` (`lastGeneration`, added 2026-12-10, u-u9f9); its device id;
the last revision it committed (`myLastCommit`) and any pending commit (§ 8.3); the highest revision it has
seen for each device (`maxSeen`); the minimum generation; and, by its own clock, when it last accepted an
index. Accepting index object `I` (revision `R`) that Mentor labelled `rs`, after § 6.5 and § 8.4:

1. `rs` ≠ `R` → `index_server_revision_mismatch`.
2. `R` < last accepted → `index_rollback`.
3. `R` = last accepted: the same SHA-256 is fine (nothing new; rules 5–8 still run); a different one →
   `index_fork`.
4. `R` > last accepted: ask Mentor for every index revision in between (it keeps 30 days of revisions).
   - The list must hold exactly `R − last − 1` objects (checked first). Each, then `I`, must open, pass
     § 8.4, and have revision = previous + 1 and `prev` = SHA-256 of the previous object. Any failure →
     `index_chain_break`.
   - **Which key opens each object of the walk** (amended 2026-12-10, u-u9f9). The key is picked by the
     generation the object's header names, and that byte isn't authenticated until the object opens: a
     server can change it. So, with `G` the last accepted index's generation (`lastGeneration`), `g` the
     generation of the VK the computer holds and `x` the generation the object's header names, in this order:
     1. `x` > `g`, or `x` < `G`, or the object is too short to name one → `index_chain_break` (an honest chain
        never goes back below a generation already accepted, and a newer generation can't be opened);
     2. `x` = `g` → opened with the VK held;
     3. `x` = `g` − 1 (the previous generation) and the computer still keeps that VK → opened with it. A computer keeps
        the previous VK **read-only, only for this walk**, until it has accepted an index of the new generation;
     4. otherwise (`G` ≤ `x` < `g` with no key for `x`) → the walk stops here and the index is accepted with
        the note `chain_gap`; later objects, and `I`'s own link to the last one walked, are not checked.

     Only a computer that moved to a newer generation and no longer holds the old VK can reach step 4, and
     only for generations between the last index it accepted and its own. A computer that holds every key
     the walk needs, including one that never went through a key change, can't be pushed into a gap. (Before
     this amendment the walk stopped at any generation below `g` it had no key for, so a server could set one
     intermediate's generation byte to 0 and skip the whole check.) An object the walk opens that fails to
     open or fails § 8.4 is `index_chain_break`.
   - If Mentor says it no longer has them: when `R` is exactly one ahead, `I.prev` must still equal the
     remembered hash (`index_chain_break`). Further ahead, the computer accepts with `chain_gap` **only** if
     its own clock says it last accepted an index more than 25 days ago, or `R` is more than 256 revisions
     ahead (an honest Mentor keeps 30 days; `R` is authenticated, so a server can't inflate it). Otherwise
     → `index_chain_break`: "the history was pruned" is something a hostile server can always say.
   - Intermediates feed only the chain check, not `maxSeen`.
5. `minGeneration` lower than the computer's → `index_rollback`.
6. `devices[me].revision` (0 if absent) below `myLastCommit` → `index_own_commit_missing`: the server is
   hiding this computer's own commit.
7. `devices[me].revision` above `myLastCommit`: allowed only if it equals the pending commit's revision, and
   the index object at that revision is in hand (it is `I`, a walked object, or fetched by itself from
   Mentor's history) and has the pending SHA-256. A revision number alone is never enough.
   Otherwise → `index_foreign_writer`: someone else wrote under this computer's id (a cloned computer, § 8.7,
   or a former key holder).
8. For every device in `maxSeen`, its revision in `I` (absent = −1) below what was seen →
   `index_device_regression`: another computer's commit went backwards, so this computer is on a fork.

On success the computer stores `R`, `SHA-256(I)`, `I`'s `generation` as `lastGeneration`, the higher of `myLastCommit` and `devices[me]` (and clears
the pending commit once `myLastCommit` has reached its revision), the higher `maxSeen` values, the higher minimum generation, and the time. Any
`index_*` refusal stops sync for this vault and says "Encrypted cloud sent something this computer doesn't
trust" with Retry; papers stay as they are locally.

A computer with no state (§ 8.7) runs the same rules with empty state: rules 2–4, 6 and 8 have nothing to
compare; rule 5 uses the minimum from its unlock (§ 4.5); rule 7 refuses an index that already shows commits
under its brand-new id. It can't tell an old or forked index from the current one; § 13 says so.

### 8.6 Reading papers through the index

- The paper list comes **only** from the accepted index. An object the server lists that the index doesn't
  have is ignored.
- A paper object is checked against its entry's `sha256` **before** § 6.5 runs. If the server doesn't serve
  it or the hash differs, it is re-read once with a fresh index (the object may be newer than the index read:
  a race, not an attack); if it still doesn't match it is **unreadable**: held and retried, never "gone
  remotely", so the planner never moves it to Trash (PLAN R2). Because of this order, an unauthenticated
  header byte (such as the version) can't be flipped to lock a paper as "newer".
- After opening a paper, the app checks that the paper's own `id` in its JSON matches its key name (phase 4).

### 8.7 Local state, the sync base, and recovery

- **The index state (§ 8.5) and the sync engine's base for this vault live and die together.** The planner
  turns "local same, remote gone" into "move to Trash", so a base that outlives its index state lets a
  hostile server serve an old (genuine) index to a computer that has just unlocked again, and trash every
  paper made since. So: no index state means the run is a **first sync with no base** (keep both, never
  trash); the base only ever moves forward to an accepted index revision; and unlocking again on a computer
  that already knows this vault keeps its state.
- **One device id per real computer.** Migration Assistant, Time Machine or a disk image can copy the app's
  data to a second computer, giving two computers one device id. The device id and the index state are bound
  to a secret kept in a this-computer-only keychain item (phase 4); when that item is missing, the computer
  makes a new device id and starts with no state (and so, by the first rule, no base). Rule 7 of § 8.5
  catches a clone that slips through.
- **A commit the app forgot (k-1089, 2026-12-24).** Up to 1.0.1 the record of a landed commit could be lost
  (§ 8.3), so rule 7 refuses every index after it. The app gives that commit back to rule 7 as pending only
  when what it holds proves it this computer's own: revision `last accepted + 1` with `prev` = the remembered
  hash; written under this device id at the held generation; computers, records and minimum generation
  unchanged; and at most one entry changed, which is a paper this computer holds with the same content, or a
  tombstone for one it doesn't hold. So nothing this computer doesn't already have comes in, and all of § 8.5
  still runs on it and on the head, with the kept state and base. Anything else stays `index_foreign_writer`:
  the way out is to turn the cloud off on this computer and on again (a new device id, no state, no base).
- **Getting out of a refusal** (corrected and built 2026-12-27, k-1132, u-xd6r). An honest Mentor can roll
  back too (a database restore), and then every set-up computer refuses its index (`index_rollback`) forever.
  Settings → Storage offers **Re-publish from this computer** for `index_rollback`, `index_fork`,
  `index_chain_break`, `index_own_commit_missing` and `index_device_regression`, never for
  `index_foreign_writer` (a cloned computer). It needs the proof key and a fresh website confirmation. The
  computer reads Mentor's current head (it must open and pass § 8.4) and commits a new index on top of it,
  at revision `max(its last accepted, the head's, Mentor's label) + 1`, with `expectRevision` = Mentor's label
  (phase 3). Then it accepts that index from an empty state with **no base**, so its next run is a first
  sync: keep both, never trash.
  - **It vouches for its last accepted index only if it held every paper of it**: each live entry was in its
    sync base when a later run began (`whole` in the state file), and it can still bring each one. Then the
    new index carries its papers that the head lacks (one that differs goes in beside the head's, as the copy
    keep-both would make), its `devices` are the higher of the head's and `maxSeen`, and `prev` is **its own
    last accepted hash, unless the head's revision is higher: then the head's hash**.
  - **Otherwise it vouches for the head alone**: the head's papers and devices, `prev` = the head's hash. Its
    own papers follow in the first sync.
  - Other computers accept the new index if it extends their chain. One that saw anything the re-publisher
    can't vouch for refuses it (§ 8.5) and re-publishes in turn, once each, so the teacher ends up with every
    version kept. A paper deleted after the backup comes back.
  - **Why.** Until 2026-12-27 `prev` was always the computer's own hash; with one computer a revision behind,
    each re-publish then made the other refuse, for ever. And a computer that had read an index but not yet
    its papers would have spoken for papers it didn't have: the one computer holding them accepted the new
    index and moved them to Trash. Both are pinned in `src/encryptedCloud/source.test.ts`.
  - **Uploads after a restore.** Mentor hands out revision numbers again that files in R2 still use (until its
    daily cleanup), and R2 answers 412. That file is not this upload: the computer asks for the next number.
    Up to 1.0.4 a 412 was read as "stored", and a save could commit another computer's old bytes.
  - It can't undo a restore to before a full key change (the head doesn't open with the held key), and the
    password, code and removed-computer records are the head's: the screen says to check them.

---

## 9. Error codes

Every implementation reports the same code for the same input; the vectors assert them.

| Code | Means |
|---|---|
| `truncated` | object shorter than a header and one 1-byte chunk |
| `bad_magic` | not this kind of esv1 thing (also: one record type given for another) |
| `bad_version` | version 0 |
| `newer_version` | made by a newer format version: read-only, never written over |
| `bad_header` | unknown kind, chunk shift ≠ 16, or reserved ≠ 0 |
| `bad_record` | a wrap or name record of the wrong length, unknown KDF, or reserved ≠ 0 |
| `wrong_kind` | a paper where the index was asked for, or the reverse |
| `wrong_vault` | another vault's |
| `wrong_object` | another object's (or another computer's name) |
| `old_generation` | generation below this computer's minimum |
| `unknown_generation` | a generation this computer has no key for: unlock again |
| `too_large` | above the 25 MiB cap |
| `empty_last_chunk` | a last chunk with no data |
| `commit_mismatch` | a commitment doesn't match: the key would be the wrong one |
| `auth_failed` | an AES-GCM tag didn't verify |
| `bad_length` | the true length points past the end |
| `bad_padding` | padding not zero, or not the Padmé size |
| `bad_password_text` | the typed password isn't valid Unicode, is empty, or is over 1024 bytes |
| `weak_kdf_settings` | Argon2id settings below the floor |
| `kdf_settings_out_of_range` | Argon2id settings above the ceiling, or bad lanes |
| `wrong_password` | the password wrap's commitment doesn't match |
| `bad_code_format`, `noncanonical_code`, `bad_code_check` | the typed backup code (§ 5.2) |
| `wrong_code` | the code wrap's commitment doesn't match |
| `bad_key` | a key name that isn't NFC UTF-8 of 1–1024 bytes without U+0000 |
| `index_bad`, `index_bad_entry`, `index_newer_format`, `index_generation_mismatch` | § 8.4 |
| `index_server_revision_mismatch`, `index_rollback`, `index_fork`, `index_chain_break`, `index_own_commit_missing`, `index_foreign_writer`, `index_device_regression` | § 8.5 |
| `pair_bad_point` | a pairing public key that isn't 65 bytes `04 ‖ X ‖ Y` on P-256 with X, Y < p, or is the receiver's own (§ 11.4.1) |
| `pair_commit_mismatch` | the revealed key isn't the one the new computer committed to |
| `pair_bad_code_format` | a typed pairing code that isn't six ASCII digits (spaces dropped): not an attempt |
| `pair_wrong_code` | the typed pairing code doesn't match: the pairing is over |
| `pair_no_session` | no pairing in progress for this step (ended, out of order, or never started) |
| `pair_expired` | 600 seconds or more since this computer's start of the pairing |
| `pair_bad_bundle` | an opened bundle that doesn't fit the pairing (generation, anchor or record fields) |

Tampering with a wrap's settings, salt or generation reads as `wrong_password` (or `wrong_code`): the
server learns nothing from the difference, and the teacher sees the same message as for a typo.

---

## 10. Test vectors

`vectors/esv1/` (format version 1, frozen 2026-12-09; see its `README.md`):

| File | What |
|---|---|
| `primitives.json` | KDF outputs, object ids, proof keys, Padmé values, the caps, refused key names |
| `objects.json` | 7 valid objects (empty, small, exactly one full chunk, three chunks, Unicode, a second upload with the DK wrap copied, generation 2) and 34 must-fail ones: every header field flipped, a swapped vault id, a paper served for another key, truncation (header only, mid-chunk, at a chunk boundary), a dropped, reordered and appended chunk, an empty last chunk (by edit and as written), trailing bytes, an old generation, an unknown generation, a body under another upload's header, bad padding and length |
| `password-wrap.json` | 5 valid records (the floor, the 256 MiB default, NFC composed and decomposed input, a Chinese passphrase at generation 2) with their intermediate keys and unlock proofs, 28 must-fail (wrong password, case, trailing space, downgrades to 32 MiB, 2 passes and OWASP's 19 MiB/2, raised settings, changed lanes, out-of-range settings, flipped salt/commitment/IV/ciphertext, changed generation, old generation, other vault, wrong lengths, unknown KDF, newer version, a code record given as a password record, a lone surrogate, 1025 bytes, empty) and the new-password rule |
| `backup-code.json` | encodings (incl. all-zero and all-one secrets), lenient input, 8 refused inputs (mistyped, swapped, wrong lengths, `U`, `*`, a full-width digit, non-canonical), a valid code wrap and 8 must-fail (wrong code, mistyped, non-canonical, damaged, changed generation, old generation, wrong record type, trailing byte) |
| `device-names.json` | a computer name, and three must-fail |
| `index-walk.json` | added 2026-12-10 (u-u9f9) for the amended chain walk (§ 8.5 rule 4): intermediates whose generation byte a server changed (to 0, to a newer generation, an old-key relabel) are `index_chain_break`, with and without a kept previous VK; the honest walks and the honest gap still pass. It names index objects from `index.json` and edits of them, and gives `lastGeneration` in each state. **`index.json`'s states predate `lastGeneration`: read them with `lastGeneration` = 1**, the generation of every accepted state in it that reaches the walk |
| `index.json` | 18 index objects (two generations) and 29 scenarios: following a chain, a gap after a long absence, a "pruned" claim too soon, rollback, a repeat of the same revision, a fork at the same revision, a hidden own commit, crash recovery against a pending commit, a foreign writer under this computer's id (no pending, wrong pending hash), a fork noticed later, chain breaks, wrong and missing intermediates, the chain across a key change with and without the old key, an old-generation index after a key change, a mislabelled revision, a bad entry, a newer format, generation mismatches, a writer missing from `devices`, and strict JSON (duplicate key, `2.0`, `2e0`, upper-case hex) |
| `pairing.json` | added 2026-12-12 (k-0864) for § 11.4: 4 honest exchanges with every intermediate (keys, `C`, `TH`, `Z`, `S`, both codes, `ESPB`, box; one with leading-zero codes), 18 runs of the approver's side and 42 of the new computer's side, step by step with the expected first error (a key that isn't the committed one, a commitment from another pairing or device, off-curve, compressed, hybrid, out-of-range and reflected keys, the other point with the same X, key swaps towards either side, one attempt per code, formats that aren't attempts, expiry at 600 s and not at 599, steps out of order, every bundle and box field), the scalar rule, three public keys, code reading, and 7 index scenarios from an anchor (objects from `index.json`) |
| `wycheproof/ecdh_secp256r1_ecpoint_test.json` | Project Wycheproof's 355 ECDH P-256 tests on uncompressed points, vendored unchanged (Apache-2.0, `wycheproof/LICENSE`; C2SP/wycheproof commit c0cfeee0, SHA-256 648f16d0…): `valid` must give the listed shared secret; `invalid` and `acceptable` (a compressed key) must be `pair_bad_point`. It tests the curve library itself |

`scripts/esv1_reference.py verify vectors/esv1` checks every vector and that regenerating gives the same files
byte for byte (`pairing.json` comes from its own `generate-pairing`, which also refuses to overwrite). It also checks itself against RFC 5869 Appendix A test case 1 and RFC 9106 § 5.3 (Argon2id,
on OpenSSL and on the reference C code), and computes every Argon2id twice with those two implementations.

**The vectors are frozen.** Never regenerate them to make a test pass (`generate` refuses to overwrite).
If an implementation disagrees with a vector, the implementation or this spec is wrong; if the spec is
wrong, that is a new format version with new files beside these.

Phase 2's three implementations (Rust, TypeScript, an independent Python decrypter) must each pass every
vector. A first independent reading of this spec already did (§ 14).

---

## 11. Key changes

### 11.1 Changing the password (same VK)

On a set-up computer: the current password (or, for "Forgot your cloud storage password?", a fresh website
sign-in instead), the new one (strength rule § 4.2; refused if it opens the current record, one Argon2id),
then a new `ESPW` with a **new salt** and the current settings (or the stronger default), the new unlock
proof, and an index commit whose `passwordWrap` is the new record's hash. Mentor swaps the record and
verifier only with the proof key. Papers aren't touched; other computers keep working.

### 11.2 A new backup code (same VK)

On a set-up computer: a new random secret, a new `ESCW`, an index commit with the new `codeWrap`. The old
code stops opening Mentor's *current* record, but an old record may survive in Mentor's backups, so this is
only for a code that is **destroyed or was never seen**. A code that is lost somewhere it could be found
counts as seen: use § 11.3. (The phase 5 wording should say "I destroyed it", not "I lost it".)

### 11.3 A full key change (generation g + 1)

For "My cloud storage password may have leaked", "My backup code may have been seen" and a stolen computer
(PLAN § 4):

1. A fresh website sign-in. A thief with VK `g` and a token must not be able to change the keys first and
   lock the teacher out.
2. A new VK, `g + 1`; a new DK for every object and the index; new object ids (they come from VK).
3. Every paper, the index and every computer name re-sealed and uploaded (staged on Mentor), the index at
   `revision + 1` with `prev` chained to the last old index, `generation` and `minGeneration` = `g + 1`.
4. **A new Cloud storage password, always, and a new backup code (or none) if one existed.** Agreed by the
   user on 2026-12-10, also for the stolen-computer case, where the plan had kept the password: if the new generation's wraps
   open with the *same* password or code as the old ones, a hostile server that kept the old wraps can hand
   a *new* computer the old generation's wrap. That computer unlocks the old VK with what the teacher
   types, sees no newer index (the server hides it), and seals new work under keys the thief already has.
   With a new password and code, an old wrap no longer opens with what the teacher types.
5. One switch-over on Mentor with the new proof key (registered with the fresh sign-in); old objects deleted
   after 30 days. Cached password records for the 30-day remember-check are deleted on every computer.
6. Other set-up computers see `unknown_generation` on the next read and ask for the new password once.
   Every computer raises its minimum generation to `g + 1` and from then refuses `g` (`old_generation`).
   The computer that made the change shows, from the new generation's `devices`, which computers haven't
   moved yet, because a server colluding with the thief can keep a computer on `g` simply by not showing it
   the new index (§ 13).

   *Note (2026-12-11, k-0858; agreed by the user, u-ks0v; no change to any byte, rule or vector):* the § 6.5 read
   order checks the object id (step 8) before the generation (step 9), and a `g + 1` index has a new object id, so
   opening it with VK `g` fails as `wrong_object`, not `unknown_generation`. An implementation gets the behaviour
   this step describes by reading the header's generation byte before opening the head index: a value above the
   generation it holds means "ask for the new password" (the editor's sync source reports `unknown_generation` and
   stops with `relock`). That byte is unauthenticated, so it may only decide to ask for the password; it never makes
   anything readable or accepted, the same trust as Mentor's own `generation` field.

### 11.4 Adding a computer by approval (pairing, k-0864)

A computer that holds VK (the **approver**, A) hands it to a new computer (N) through Mentor, with no password.
The teacher reads a code on each computer and types it on the other. Design and reasons: `Outbox/k-0864/DESIGN.md`
(outside the repo); the review item behind it is PLAN *R15*.

**Why two codes.** A typed code tells only the computer it is typed on that both screens agree. With one code
typed on A, A knows it encrypts VK to N's real key, but N knows nothing: a hostile Mentor could play "A" towards
N with a key and a vault key of its own, and N would seal the teacher's papers under a key Mentor holds. So
**code A** is shown on N and typed on A (it protects A), and **code N** is shown on A, only after code A matched,
and typed on N (it protects N). N looks at nothing A sends before code N matches.

#### 11.4.1 Values

All fixed length. `vaultId` and `g` are what N read from Mentor; A checks them against what it holds.

```
pairId              16 random bytes, made by N
newDeviceId         16 random bytes, made by N; becomes its device id (§ 3.3)
approverDeviceId    A's device id
(n, Yn), (a, Ya)    N's and A's ephemeral P-256 key pairs, one per pairing

C   = SHA-256( "esv1 pair commit" ‖ 0x00 ‖ u8(1) ‖ vaultId ‖ u32(g) ‖ pairId ‖ newDeviceId ‖ Yn )
TH  = SHA-256( "esv1 pair transcript" ‖ 0x00 ‖ u8(1) ‖ vaultId ‖ u32(g) ‖ pairId ‖ newDeviceId ‖ C
               ‖ Ya ‖ approverDeviceId ‖ Yn )
Z   = the ECC CDH shared secret of n and Ya (= of a and Yn): the 32-byte X coordinate

S       = KDF(Z, "pair code", TH)
code A  = u64(S[0..8])  mod 1,000,000 as six digits, leading zeros kept        shown on N, typed on A
code N  = u64(S[8..16]) mod 1,000,000 as six digits, leading zeros kept        shown on A, typed on N

box = KDF(Z, "pair bundle commit", TH) ‖ IV ‖ AES-256-GCM(KDF(Z, "pair bundle key", TH), IV, ESPB, AAD = TH)
```

- `u8(1)` is the pairing protocol's version. Both hash inputs have a fixed length after their prefix. The IV is
  12 random bytes; the bundle key seals exactly one bundle.
- **Public keys** are exactly 65 bytes, uncompressed SEC 1 (`04 ‖ X ‖ Y`, § 2.3.3 of SEC 1 v2). A key is
  accepted only after **full public-key validation** (SP 800-56A Rev. 3 § 5.6.2.3.3): X and Y below p and the
  point on the curve. P-256's cofactor is 1, so such a point is never the identity and has order n (the
  routine's steps 1 and 4 then hold). Compressed (`02`/`03`), hybrid (`06`/`07`) and every other length or
  prefix are refused: one encoding, nothing to parse loosely. A key equal to the receiver's own public key is
  refused too. Anything refused is `pair_bad_point`.
- **Private keys**: 32 bytes from the OS random source (§ 2.1) read as a big-endian number; 0, or the group
  order n or above, means draw again. A library's own key generation from the OS source (WebCrypto's
  `generateKey`) is equivalent. Private keys, `Z`, `S` and the bundle key live only in memory, are never stored,
  and are wiped when the pairing ends in any way.
- **Z** follows SP 800-56A Rev. 3 § 5.7.1.2 (cofactor 1): the X coordinate as 32 big-endian bytes, leading zeros
  kept (its Appendix C.2). It is the one non-uniform KDF input in esv1 (§ 2.3).
- `mod 1,000,000` of a 64-bit number is biased by about 10⁻¹³.

#### 11.4.2 The bundle (`ESPB`, 264 bytes, only ever inside `box`; the box is 324 bytes)

| Offset | Size | Field | Value |
|---|---|---|---|
| 0 | 4 | magic | `ESPB` (45 53 50 42) |
| 4 | 1 | version | 1 |
| 5 | 1 | flags | bit 0: an anchor is given; bit 1: a password record is given; other bits 0 |
| 6 | 2 | reserved | 0 |
| 8 | 16 | vault id | |
| 24 | 4 | generation `g` | u32 |
| 28 | 32 | VK | of generation `g` |
| 60 | 8 | anchor revision | u64, 1 ≤ r < 2⁵³ when bit 0 is set; 0 when clear |
| 68 | 32 | anchor SHA-256 | of the index object A last accepted; zero when bit 0 is clear |
| 100 | 164 | password record | A's copy of the current `ESPW` (§ 4.4); zero when bit 1 is clear |

- **No other key**: no previous VK, no code wrap. N gets what a password unlock gives (VK of `g`), plus the
  anchor and A's copy of the password record (for the 30-day remember-check; N holds VK, which opens all the
  record protects).
- **The anchor** is the revision and SHA-256 of the index A's key core last accepted, given only when that
  index is of generation `g`. A accepts the head index (§ 8.5) right before it answers (a computer that can't
  accept it doesn't answer), so the anchor is the latest index at that moment.

#### 11.4.3 The exchange

| # | Who | What |
|---|---|---|
| 1 | N | Makes `pairId`, `newDeviceId`, `(n, Yn)`; sends `pairId, vaultId, g, newDeviceId, C` (Mentor holds at most one open request per vault; a newer one replaces it) |
| 2 | A | Holds VK; has accepted an index in this app run. Reads the request: **answer**. Keeps `pairId, newDeviceId, C` and never reads them again. Makes `(a, Ya)`; sends `Ya, approverDeviceId`. A's clock starts |
| 3 | N | Reads the first answer and never another: **reveal**. Computes `Z, TH, S`; sends `Yn`; shows code A |
| 4 | A | Reads `Yn`: **open the reveal**. Computes `Z, TH, S` |
| 5 | teacher | Types code A on A: **approve**. A seals the bundle, sends the box, shows code N, wipes `a`, `Z` and its copy of VK |
| 6 | teacher | Types code N on N: **check the code** |
| 7 | N | Reads the box: **receive**. Joins (§ 11.4.5) |

The commitment comes first and the key after: Mentor must commit to any key it puts in front of A before it sees
`Ya`, and must hand N a key "from A" before N reveals `Yn`. Either way the codes on the attacked side depend on a
fresh key Mentor hadn't seen, so a swapped key matches a typed code with probability 10⁻⁶, once per pairing.

#### 11.4.4 Checks, in order

The checks run in the order listed and the first failure is the one reported. Every refusal below **ends the
pairing on that computer** (keys wiped; a later step is `pair_no_session`), except `pair_bad_code_format`, which
isn't an attempt, and `pair_no_session` itself: a step out of order, or with no pairing in progress, is
`pair_no_session` and changes nothing. A pairing also ends after its last step succeeds (approve on A, receive
on N): nothing of it is kept. A step **600 seconds** or more after that computer's start (N: making the request; A: the
answer), by its own monotonic clock, is `pair_expired` and ends the pairing.

- **Reading a typed code**: drop ASCII spaces (U+0020); then exactly six ASCII digits, or
  `pair_bad_code_format` (full-width digits included: the page converts them as the teacher types, the key core
  doesn't). Checked before anything else.
- **Answer (A)** first ends any pairing in progress on A (even if this answer is then refused; N's making a
  request does the same on N), then: `pairId`, `vaultId`, `newDeviceId` not 16 bytes or `C` not 32 → `bad_record`; `vaultId` not the
  one held → `wrong_vault`; `g` below the generation held → `old_generation`, above → `unknown_generation`.
- **Reveal (N)**: no pairing / out of order → `pair_no_session`; expired → `pair_expired`; `Ya` fails validation
  or equals `Yn` → `pair_bad_point`; `approverDeviceId` not 16 bytes → `bad_record`.
- **Open the reveal (A)**: `pair_no_session`; `pair_expired`; `Yn` not 65 bytes → `pair_bad_point`; `C` ≠ the
  commitment over `Yn` with the kept `pairId` and `newDeviceId` (constant-time) → `pair_commit_mismatch`; `Yn`
  fails validation or equals `Ya` → `pair_bad_point`.
- **Approve (A)** and **check the code (N)**: the typed code's format; `pair_no_session`; `pair_expired`; then the
  attempt is **spent**, and only then compared (constant-time) with code A (on A) or code N (on N) →
  `pair_wrong_code`. One attempt per code.
- **Receive (N)**, only after code N matched (else `pair_no_session`); `pair_expired`; then: box not 324 bytes →
  `bad_record`; the commitment (constant-time) → `commit_mismatch`; open → `auth_failed`; magic ≠ `ESPB` →
  `bad_magic`; version 0 → `bad_version`, above 1 → `newer_version`; reserved ≠ 0 or an unknown flag bit →
  `bad_record`; vault id ≠ `vaultId` → `wrong_vault`; generation ≠ `g` → `pair_bad_bundle`; anchor bit set with a
  revision outside 1 … 2⁵³ − 1, or clear with a non-zero revision or SHA-256 → `pair_bad_bundle`; record bit clear
  with non-zero record bytes, or set with a record that isn't exactly magic `ESPW`, version 1, KDF 1, reserved 0,
  vault id `vaultId`, generation `g` (equal, not just at least), and settings within § 4.3's floor and ceiling →
  `pair_bad_bundle`. Every fault of the record is `pair_bad_bundle`, whatever § 4.5 would call it alone. A refusal here ends the pairing too.

#### 11.4.5 Joining, and the anchor

N then follows § 4.5's "Result" (it holds `(g, VK)` and its minimum generation is `g`), with `newDeviceId` as its
device id. With an anchor, its index state (§ 8.5) starts as `revision` = the anchor revision, its SHA-256,
`lastGeneration` = `g`, `myLastCommit` = 0, no `maxSeen`, no pending commit, accepted **now** by its own clock.
The first read then runs § 8.5 unchanged: older is `index_rollback`, another index at that revision is
`index_fork`, a newer one must chain back to the anchor, and "the history was pruned" minutes later is
`index_chain_break`. **The anchor is index state without a sync base**: the first run is still a first sync with
no base (keep both, never trash, § 8.7). Without an anchor, N starts with no state, as after a password unlock.

A pairing ends with N registering its name (§ 7) and telling Mentor it is done; Mentor then deletes the box.
Mentor's routes, limits and table: Mentor's `docs/VAULT.md` § 14.

---

## 12. Details pinned in this spec, and why

| Detail | Choice | Why |
|---|---|---|
| Minimum password length | **10** code points after NFC, on set/change only; Strong still required | The user's decision (u-apzt, 2026-12-15), below NIST SP 800-63B-4's 15 for single-factor passwords; the Strong meter and Argon2id stay (§ 4.2) |
| Maximum password length | 1024 bytes after NFC | ≥ 64 characters in any script (NIST asks ≥ 64); bounds hostile input (§ 4.1) |
| Text normalization | NFC (as the plan), not NFKC | NIST SP 800-63B-4 says NFC; full-width input gets a setup warning instead (§ 4.1) |
| Argon2id salt input | **vault id ‖ 32-byte salt** | a server can't amortise one guess across vaults by reusing a salt (§ 4.4) |
| Argon2id lanes | **4** (plan said 1), stored per wrap | RFC 9106 § 4 recommends 4; no cost for single-threaded code, faster with threads (§ 4.3) |
| Argon2id ceiling | 1 GiB, 16 passes, 1–16 lanes | a hostile server can't make a school laptop swap (§ 4.3) |
| Backup code | **128 bits, 26 digits + 2 check digits (mod 1021)**, 7 groups of 4, ASCII only (plan said 130 bits + 1 check character) | 26 digits hold 130 bits, so 2 must be zero; two plain check digits catch every single typo and neighbour swap without Crockford's `* ~ $ = U` (§ 5.1) |
| A code across generations | never: a new code at every full key change | an old code wrap replayed to a new computer would open the old VK (§ 5.3) |
| Header layout | fixed 216 bytes, checks before keys, `P` = first 60 bytes | § 6.1 |
| Chunk IVs | 4 zero bytes ‖ u56 counter ‖ last flag | SP 800-38D § 8.2.1 deterministic construction; STREAM (§ 6.4) |
| Chunk AAD | SHA-256 of the full header | binds every header field and the upload to every chunk |
| HKDF salt | 32 zero bytes; context in `info` | RFC 5869 § 3.4: no attacker-chosen salt; all ikm are uniform keys (§ 2.3) |
| Commitments | sibling KDF outputs for every GCM key (plan: upload commit from the upload key) | uniform, one step fewer, same property (§ 2.5) |
| Labels | the 17 in § 3.2 (14, and 3 for pairing since 2026-12-12), prefixed `esv1 ` and 0x00-terminated | one purpose per key; unambiguous encoding |
| Padding | Padmé on `8 + L`, verified exactly | the plan's choice; strict reading catches bugs (§ 6.2) |
| Compression | none | size side channel, decompression surface (§ 6.2) |
| Size cap | **25 MiB** of document per object | 5× the web build's picture budget; bounded memory; quota (§ 6.6) |
| Index | strict JSON inside an `ESV1` object; `devices` never deleted; unknown fields kept, except on an entry whose object changes | § 8.2 |
| Chain gaps | only after 25 days away (own clock) or > 256 revisions; in a walk, only at a generation between `lastGeneration` and the one held, with no key for it (amended 2026-12-10, u-u9f9) | "pruned" is a server's word; a generation byte is a server's word too until the object opens (§ 8.5) |
| Crash recovery | a pending commit saved before every swap; anything else under my id is `index_foreign_writer` | catches cloned computers (§ 8.3, § 8.7) |
| Index state and sync base | live and die together; no state = first sync with no base | an old index can't trash papers (§ 8.7) |
| Index tombstones | may be dropped after 90 days | bounded index; the late computer trashes a deleted paper, which is right |
| Full key change | fresh website sign-in; **always a new password, and a new code if one existed**, also after a stolen computer (the plan had kept the password there) | defeats the old-wrap replay to a new computer (§ 11.3). **Agreed by the user on 2026-12-10** |
| Failed decryptions | a sync run stops after 3 `auth_failed` / `commit_mismatch` | SP 800-38D Appendix B (§ 2.4) |
| Proof key | sent once per generation, sealed at rest; requests carry an HMAC | never a bearer value (§ 3.5); exact framing in phase 3 |
| Adding a computer | approval by ECDH P-256 with **two** typed 6-digit codes, one each way; the new computer commits to its key first | one code protects only the computer it is typed on; commit-then-reveal leaves a swapped key one blind 10⁻⁶ guess (§ 11.4). **Agreed by the user on 2026-12-12** |
| Pairing keys | uncompressed SEC 1 only, full validation, own key refused | one encoding; invalid-curve points refused (§ 11.4.1) |
| Pairing attempts and life | one attempt per code, spent before the comparison; a format error isn't an attempt; any other refusal ends the pairing; 600 s | a hostile relay gets one guess per pairing the teacher starts (§ 11.4.4) |
| Pairing bundle | VK of `g`, an anchor, the approver's `ESPW`; nothing else | no previous key or code wrap leaves the approver; the anchor closes § 13 item 1 for approved computers (§ 11.4.2) |

---

## 13. Limitations (honest list)

1. **A new computer trusts the first index it sees.** Unlocking with the password or the code, it has no
   memory to compare against, so a hostile server can show it an old or forked (but genuine) index. It
   finds out only if it later sees the true chain (§ 8.5). § 8.7 makes sure this can't trash papers through
   an old base. Removing it needs something outside Mentor (another computer, or a published log). A
   computer added by approval (§ 11.4) starts from its approver's latest index instead, so this doesn't apply
   to it beyond what the approver itself had seen.
2. **Forks are found late, not prevented.** Two computers can be shown different branches; each notices
   only when an index from the other branch reaches it, or when its own commit is left out (§ 8.5). After
   more than 25 days away, a gap is accepted with `chain_gap` and only the devices map protects.
3. **Old wraps live in Mentor's backups.** A password change or a new code (§ 11.1, § 11.2) doesn't take
   the old record out of database backups (Supabase retention: unverified). Someone with an old password
   or code and an old record gets that generation's VK, which reads everything up to the next full key
   change. Hence § 11.3 for anything that may have been seen. And if the teacher types an **old** password
   or code on a new computer, a hostile server can hand back the matching old record, which opens
   "successfully" and reassures them; the old generation is then all that computer sees.
4. **Offline guessing by whoever controls Mentor completely** (database and secrets): one Argon2id per
   guess, so the password's strength is the defence (§ 4.6). A hostile server can also make a *new*
   computer compute its unlock proof at the floor settings, about 4× cheaper to attack than the default.
5. **Availability is the server's.** It can delete, withhold or corrupt; computers keep their papers and
   mark cloud copies unreadable, but the cloud copy can be lost.
6. **Metadata** (§ 1.4): sizes (rounded), times, counts, IPs.
7. **Same-generation forgery by a former key holder.** A computer that once held VK `g` (stolen, or one
   removed without a full key change) can, with a hostile server's help, write papers and indexes the other
   computers accept, until the generation is raised. Removing a computer without § 11.3 only revokes its
   Mentor sign-in. **And a full key change protects only the computers that see it:** a server colluding
   with the thief can keep any computer the teacher doesn't personally re-unlock on generation `g`, with
   the thief writing `g` indexes that pass every rule. The computer that made the change lists the
   computers that haven't moved (§ 11.3).
8. **Keys on the computer are as safe as the computer.** The keychain, the Rust side and the app's memory
   protect against other apps' casual access, not against malware, an admin, or school IT on a managed
   computer (PLAN § 3.1).
9. **Unicode edge cases.** NFC is stable for assigned characters, but implementations built on different
   Unicode versions could differ on code points one of them doesn't know yet (newly added emoji). A
   password made only of long-assigned characters is never affected; the setup screen can warn on
   unassigned code points as it does on full-width ones.
10. **Padmé hides only part of the size**, and the rhythm of edits is visible.
11. **No forward secrecy** within a generation: VK opens every DK of that generation, past and future.
12. **One captured request can be replayed** until its server nonce expires (§ 3.5; phase 3 sets the life).
13. **The format is unreviewed by outsiders.** It uses standard parts in standard ways and was read
    adversarially once and implemented independently once (§ 14), but it hasn't had an outside
    cryptographic review. PLAN § 8 phase 6 planned one before release; the user dropped it (u-38n9,
    2026-12-12), so there will be none, and Encrypted cloud is released on the user's word. The pairing (§ 11.4)
    has its own adversarial self-review and an independent implementation from this spec alone (k-0864), and
    no outside review either.
14. **Approving a stranger's computer.** A teacher talked into typing a code read out by someone else (on the
    phone, in a message) approves that person's computer, which then holds VK. The screens say to approve only a
    computer in front of you and that DSEcon Mentor never asks for these codes, and Mentor emails every completed
    approval; the cure is Remove this computer and a full key change (§ 11.3).
15. **A hostile Mentor gets one blind try per pairing.** Each pairing the teacher starts gives a relay that swaps
    keys a 1-in-10⁶ chance against each side, and every miss shows on screen ("someone may be interfering").
    Mentor can also refuse, delay or cancel any pairing (availability, item 5).

---

## 14. Second opinion

Two independent subagents read the draft on 2026-12-09, neither shown the other's work or my conclusions.

**An independent implementation from the spec alone** (Node.js built-ins, not shown the Python reference)
passed all 191 checks of the draft's vectors at the first attempt, re-sealing every valid object and record
byte for byte. It listed 12 places where a third implementer could have diverged, none of which changed an
outcome. All 12 are now stated: the index's required fields and types (§ 8.2), the order of the version
check (§ 8.4), a bad key name in an entry (§ 8.4), floor before ceiling and lanes (§ 4.3), which VK the caller
uses for the expected object id (§ 6.5), `L` as u64 and `maxBody`'s formula (§ 6.5, § 6.6), intermediate
lists and failures (§ 8.5), a computer with no state (§ 8.5), the same revision twice (§ 8.5), a name's own
validity (§ 7), the code length after dropping separators (§ 5.2), and `isWellFormed()` before NFC in
JavaScript (§ 4.1). After the review below, the same implementer updated its code from the revised spec alone
and passed all 215 checks of the final vectors; its further notes (the walk's stopping point, a pending commit
that must be in hand, the README's scenario fields) are now stated in § 8.4, § 8.5 and `vectors/esv1/README.md`.

**An adversarial review** (malicious server, replay and rollback, key confusion; 2 must-fix, 11 should-fix, 4
nits; it found the core cryptography sound: KDF encoding, commitments, AAD, IVs, object ids, padding, the
settings checks, the check digits, no error oracle). Folded in:

| Finding | What changed |
|---|---|
| M1: § 5.3 let one backup code wrap several generations, reopening the replay § 11.3 closes | a code wraps one generation; new code at every full key change (§ 5.3, § 11.3); old-secret replay added to § 13 item 3 |
| M2: a computer with no index state but a surviving sync base would trash papers when shown an old index | § 8.7: index state and base live and die together; no state = first sync with no base |
| S1: "history pruned" is the server's word, so gaps skipped the chain check | gaps only after 25 days by the computer's own clock or > 256 revisions (§ 8.5 rule 4) |
| S2: the chain across a key change was undefined; an older generation prompted "unlock again"; unlock didn't raise the minimum | old VK kept read-only for the walk; lower generation = `old_generation`; minimum raised at unlock (§ 4.5, § 6.5, § 8.5) |
| S3: crash recovery trusted anything under my device id; cloned computers | pending commit saved before the swap, `index_foreign_writer`, device id bound to a this-computer-only secret (§ 8.3, § 8.5, § 8.7) |
| S4: no way back from a refusal after an honest database restore | Re-publish from this computer (§ 8.7) |
| S5: the unauthenticated version byte could lock a paper or the index as "newer" | papers hash-checked before § 6.5; an index's `newer_version` never stored (§ 6.5, § 8.6) |
| S6: loose JSON would be read differently by different implementations | strict JSON rules and four vectors (§ 8.2) |
| S7: blind carry-forward of unknown entry fields; `removed` contradicted "unchanged" | entry fields dropped when its object changes; who sets `removed`, and that it has no authority (§ 8.2) |
| S8: the Argon2id salt didn't name the vault, so a server could amortise guesses; floor settings to new computers | vault id in Argon2id's salt input (§ 4.4); the floor-settings gain stated (§ 4.6, § 13 item 4) |
| S10: the proof key was a bearer value; a thief could re-key first | sent once per generation, requests carry an HMAC (§ 3.5); re-key needs a fresh website sign-in (§ 11.3) |
| S11: a full key change's reach was overstated | § 13 item 7; the re-keying computer lists computers that haven't moved (§ 11.3) |
| Nits: 2 GiB ceiling; Unicode upper-casing of codes; one DK per object isn't always true; a password change to the same password; the cached record after a re-key | 1 GiB ceiling; ASCII-only codes + vector; § 6.3 wording; § 11.1; § 11.3 step 5 |

**Not adopted:**

- **S9, NFKC instead of NFC.** The reviewer recalled NIST recommending NFKC/NFKD; that was SP 800-63B
  revision 3. Revision 4, checked at the source, says verifiers SHOULD use NFC, and the plan chose NFC. The
  real worry, Hong Kong input methods switching full-width and half-width, is handled by a setup warning
  (§ 4.1), not by folding characters.
- **A signature scheme for the proof key** (the reviewer's first option for S10). An HMAC
  challenge-response with the key sealed at rest removes the bearer problem with the algorithms esv1
  already uses; a signature would add Ed25519 or ECDSA, which esv1 otherwise doesn't need.
- **Capping the chain walk at 64 revisions** (part of S1). The cap is 256 and applies only when the server
  has no history; when it does, the walk is cheap (index objects are small) and is never skipped.

**The pairing (§ 11.4, k-0864, 2026-12-12).** An independent implementation from this spec and the vectors
README alone (Node.js built-ins, not shown the Python reference) passed every pairing vector at the first
attempt: all intermediates of the 4 exchanges, 186 steps of the two sides' runs, the scalar, key and code rules,
and all 355 Wycheproof tests (it skipped the anchor scenarios, which reuse § 8.5). It listed 14 places it read
closely; three weren't settled by any vector and are now stated in § 11.4.4: a step out of order changes
nothing, an answer ends any earlier pairing even when refused, and every fault of the bundle's password record
is `pair_bad_bundle`. Also stated now: Z keeps its leading zeros (§ 11.4.1). The adversarial review of the
pairing comes with its Rust code (k-0864 step 8). A second independent implementation, written into the
independent decrypter `scripts/vault-decrypt.py` from this spec and the vectors alone (not shown the reference, the
Rust or the TypeScript), passed all 676 pairing checks at the first run, found no disagreement, and added
self-tests for the three rules no vector covers.

**The adversarial review of the pairing** (k-0864 step 8, 2026-12-12): a fresh reviewer read this section, the
Rust core and commands, the TypeScript mirror, the flows and Mentor's relay, not the design's conclusions, with
the brief "malicious relay, replay, key confusion, one-attempt bypass, state left behind". It found the
cryptography sound: no way for a hostile relay to learn VK or plant a key beyond one blind 1-in-10⁶ guess per
pairing; C and TH bind every id; no replay across pairings; distinct labels; reflection and invalid points
refused; one attempt per code in Rust, TypeScript and Python alike, with the same check order. Folded in:

| Finding | What changed |
|---|---|
| 1 (important): an N could open the box and never say "done", so no email, no computer in the list, and A said only "stopped" | Mentor emails when the box is posted (the moment VK leaves A). Once A has sent the box, any ending other than N's "done" is shown as "the key was sent but the new computer didn't finish; if it wasn't yours, change the key" |
| 2: a request could name a device id the vault already has, and N could then take over that computer's row | Mentor refuses such a start (`device_exists`) and accepts "done" only for a device registered after the request; A also refuses a request naming an id in the vault's list |
| 3: the answer's device id wasn't tied to the answering sign-in | Mentor takes an answer only from a sign-in that computer registered with; A re-registers its own device (its existing record) before answering, so a computer signed in again still can |
| 4: the anchor could be hours old on a long app run | A accepts the head right before answering (§ 11.4.2) |
| 5: a failure after N opened the box (registering, keeping) left VK in N's core, unkept, with no state | N saves the seeded state first, then registers and keeps; any failure forgets VK and the state and tells Mentor |
| 6: after a key change or Start over, a pairing's keys and box waited for the cleanup | Mentor ends going pairings as `stale` (wiped) in the key change and Start over themselves, and on the first stale request |
| 7: the capability text said more than holds: a script in the page can direct the commands (approve a pairing it runs against itself; it could already wrap VK under a password it picks) | reworded; this is § 13 item 8, and pairing adds nothing to it |

**Answered, not changed:** Rust's `Instant` doesn't advance while a Mac sleeps, so a hostile Mentor could keep
a pairing open past 10 minutes of wall-clock time across a sleep; it still gets one attempt, and an honest
Mentor's own clock ends it. `ring`'s ephemeral private key isn't zeroised on drop, and moves can leave stack
copies of Z; this is § 13 item 8's memory caveat. A thief with the teacher's sign-in can use up the day's starts
or replace a pairing in progress, and the requester line A shows comes from that sign-in: availability is
Mentor's and the sign-in holder's (§ 1.3), and the codes still protect VK.

**The pairing, live** (k-0864 step 9, 2026-12-14): the TypeScript core, flows and Mentor's dev relay, three
sign-ins of one account as A, B and C (`evals/encryptedCloudLive.eval.ts`, `K0864_LIVE=run`). Every outcome
matched § 11.4.4: a wrong code typed on A sent nothing; "Not mine" ended both sides; a wrong code typed on C
left the box unopened and Mentor wiped it, A saying the key had left; a pairing left waiting ended on Mentor's
600 s with both sides told; two approvers answering one request, the first answer won, the second was told it
was taken, and C joined with no password and synced both ways. The Rust core runs the same vectors but was not
in this run (no desktop shell on the server); a desktop check on one Mac is still to come.

---

## 15. Standards checked for this spec (read in full on 2026-12-09, not from memory)

- **NIST SP 800-38D** (GCM and GMAC, 2007), from nvlpubs.nist.gov: § 5.2.1.1 input lengths and the 96-bit
  IV recommendation; § 5.2.1.2 tag lengths; § 7.2 decryption (tag check may come first); § 8 uniqueness
  (probability of a repeat ≤ 2⁻³²); § 8.1 freshness and replay; § 8.2.1 deterministic and § 8.2.2 RBG IVs,
  one construction per key; § 8.3 the 2³² invocation limit for random IVs; Appendix A (why a repeated IV
  breaks GCM); Appendix B (limit failed verifications; data per key); Appendix C (short tags: not used).
- **RFC 9106** (Argon2, 2021): § 3.1 inputs (salt length, lanes 1…2²⁴−1, `m` ≥ 8p KiB, version 0x13);
  § 3.2 H₀ and the operation; § 4 parameter choice (FIRST: t=1, p=4, 2 GiB; SECOND: t=3, p=4, 64 MiB;
  salt 128 bits; tag 128+ bits; memory wiping); § 5.3 Argon2id test vector (used in the self-test); § 7.2
  time-space trade-offs (passes > log₂ memory − 26); § 7.4 recommendations.
- **RFC 5869** (HKDF, 2010): § 2.2 extract (salt default: HashLen zeros); § 2.3 expand (`L` ≤ 255 × 32);
  § 3.1 salt; § 3.2 `info` (bind context; independent of IKM); § 3.3 skipping extract; § 3.4 independence
  (salt not attacker-controlled); § 4 (HKDF is not a password hash: hence Argon2id first); Appendix A test
  case 1 (used in the self-test).
- **For the pairing (§ 11.4), read at the source on 2026-12-12:** NIST SP 800-56A Rev. 3 § 5.6.2.3.3 (ECC full
  public-key validation: not the identity, coordinates in [0, p − 1], on the curve, nQ = identity) and § 5.7.1.2
  (ECC CDH: Z = the X coordinate of h·d·Q, error at the identity); SP 800-186 § 3.2.1.3 (P-256's p, n, b and
  h = 1; the constants in `esv1_reference.py` were checked against it); SEC 1 v2 § 2.3.3–2.3.4 (point encodings);
  SP 800-56C Rev. 2 § 5.1 (the default salt); RFC 5869 § 3.3 (a Diffie-Hellman value needs the extract step);
  RFC 2104 § 2 (a short HMAC key is padded with zeros); Project Wycheproof's ECDH P-256 point tests.
- Also checked at the source: NIST SP 800-63B-4 Password Verifiers (15 characters single-factor, which we do not follow, § 4.2; code
  points, ≥ 64 allowed, no composition rules); Padmé, Algorithm 1 of the PURBs paper (arXiv 1806.03160).

## 16. CHANGELOG lines (shipped with 1.0.0)

1.0.0 was first to ship without Encrypted cloud (u-y26t), so the release flip (k-0859) held its three lines
here. The user then put it in 1.0.0, on Mac and Windows (k-0885; u-538g, u-khnd, u-6oh4): the lines are back
under Unreleased → Added in `CHANGELOG.md`, without "test builds only", in the commit that switched the
release builds on.
