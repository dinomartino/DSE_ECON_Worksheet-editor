# esv1 test vectors (format version 1) — FROZEN

The spec is `docs/design/encrypted-cloud.md`. These files were produced by `scripts/esv1_reference.py`
on 2026-12-09 (k-0810) and **never change**: an implementation that disagrees is wrong, or the spec is,
and a spec change is a new format version with new files beside these. `generate` refuses to overwrite.

Check them: `python3 -I scripts/esv1_reference.py verify vectors/esv1` (needs `cryptography` ≥ 44 and
`argon2-cffi`; see the script's header).

## Encodings

- Fields ending in `Hex` are lower-case hex; fields ending in `B64` are standard base64 with padding.
- `password`, `code`, `key`, `name` and `input` are JSON strings in UTF-8, code points as written (a decomposed `é` stays `e` + U+0301).
  `passwordUtf16Hex` (one vector) is UTF-16BE code units, for a lone surrogate JSON tools may not keep.
- Every file repeats `vaultIdHex`, `vk1Hex` (generation 1) and `vk2Hex` (generation 2).

## The default reader

Unless a vector says otherwise (`reader`, `minGeneration`), the reader is a set-up computer of vault
`vaultIdHex`, holding `vk1Hex` for generation 1, with minimum generation 1. `reader: {generation: 2}`
means it holds `vk2Hex` instead.

## objects.json

- `valid`: open `objectB64` expecting `kind`, the object id for `key` (also given as `objectIdHex`) → must
  give `documentB64`. `objectSha256Hex` is the object's SHA-256.
- `mustFail`: start from the `valid` object named `base`, apply `edit`, check that the result's SHA-256 is
  `resultSha256Hex`, then open it expecting `expectKind` and the object id for `expectKey` → must fail
  with `expectError`. `expectKey: "__header__"` means: expect the object id written in the edited header
  itself (bytes 24–56), so the check gets past step 8 to the step under test.
- `edit` is applied in this order: `slices` (a list of `[start, end)` byte ranges of the base, joined),
  then `flip` (each `{offset, xor}`: XOR that byte with the hex byte), then `appendHex`. An empty edit is
  the base itself (used where only the expected key changes).
- `mustFailWhole`: complete objects (they needed the keys to build) → must fail with `expectError`.

## password-wrap.json, backup-code.json, device-names.json

- `valid` records must open to `vkHex` (or the name) and give the listed intermediate values.
  Sealing again with the same salt and IV must reproduce the record byte for byte.
- `mustFail`: open `recordHex` with `password`/`code`, expecting vault `expectVaultIdHex` and minimum
  generation `minGeneration` → must fail with `expectError`, the first failure in the spec's order.
- `newPasswordRule`: only for setting or changing a password (§ 4.2), never for unlocking.
- `decodeOk` / `decodeFail`: reading a typed backup code (§ 5.2).

## index.json

Each scenario starts from `state` (`deviceIdHex`, and optionally `revision`, `sha256Hex`, `myLastCommit`,
`maxSeen`, `minGeneration` (default 1), `pending` as `[revision, sha256Hex]`) and feeds `steps` in order.
The reader holds `vk1Hex` at generation 1, minimum 1; with `readerGeneration: 2` it holds `vk2Hex` with
minimum 2; with `previousGeneration: 1` it also keeps `vk1Hex` (minimum 1), read-only, for the chain walk
across the key change. `indexObjectIds` gives the index's object id for each generation. Each step gives the index object by name (from
`objects`), the revision the server claims (`serverRevision`), optional `daysSinceLastAccept` (this
computer's own clock; default 0), and `intermediates`: the names of the index
objects between the last accepted revision and this one, `[]` for none, or `null` for "the server says it
no longer has them". `expect` is `ok`, `ok:chain_gap`, or an error code. The state changes only after an
`ok`.

## pairing.json (added 2026-12-12, k-0864; spec § 11.4)

Written once by `scripts/esv1_reference.py generate-pairing vectors/esv1` (refuses to overwrite) and frozen like
the others. All runs use vault `vaultIdHex`; the approver's device id is `approverDeviceIdHex`.

- `exchanges`: honest pairings. `newRandomHex` / `approverRandomHex` are the 32 bytes each side drew (valid
  scalars, big-endian); everything else follows from them and the ids: `newPublicHex`, `commitmentHex` (`C`),
  `approverPublicHex`, `transcriptHex` (`TH`), `zHex`, `codeBytesHex` (`S`), `codeA`, `codeN`, `bundleHex`
  (`ESPB`), `boxIvHex`, `boxHex`. The approver holds `vkHex` at `generation`; `anchor` (`revision`,
  `sha256Hex`; `indexObject` names the `index.json` object it hashes) and `passwordRecordHex` (an `ESPW` from
  `password-wrap.json`) are what it puts in the bundle, `null` for none. Sealing with the given IV must give
  `boxHex` byte for byte.
- `approverRuns` / `newRuns`: one side of one pairing (`exchange` names the honest one it starts from), driven
  step by step. Each step has `call`, optional overrides, optional `at` (seconds since that side's start,
  default 0) and `expect` (`ok` or the first error). A field not given is the exchange's.
  - Approver (holding the exchange's generation, or `heldGeneration`, and that generation's VK):
    `answer` (overrides `pairIdHex`, `vaultIdHex`, `generation`, `newDeviceIdHex`, `commitmentHex`; draws
    `approverRandomHex`, so `ok` gives `approverPublicHex`), `openReveal` (`newPublicHex`; on `ok`, its code A must
    be `expectCodeA` if given, else the exchange's), `approve` (`code`, default the exchange's `codeA`; seals with
    the exchange's IV, anchor and record, so `ok` must give `boxHex` and `codeN`).
  - New computer (begun with the exchange's ids and `newRandomHex`): `reveal` (`approverPublicHex`,
    `approverDeviceIdHex`; on `ok` its code A must be `expectCodeA` if given, else the exchange's),
    `checkCode` (`code`, default `codeN`), `receive` (`boxHex`, default the exchange's; `ok` must give the
    exchange's VK, generation, anchor and record).
  - After any error other than `pair_bad_code_format`, the pairing is over: later steps expect
    `pair_no_session`.
- `scalars`: 32 drawn bytes → `ok` or `drawAgain` (§ 11.4.1). `publicKeys`: scalar → uncompressed public key.
- `codes`: reading a typed code → `result` or `expectError`.
- `anchorScenarios`: like `index.json`'s scenarios (its objects, read with `vk1Hex` at generation 1), starting
  from the state a pairing leaves: the new device id, the anchor's `revision` and `sha256Hex`, `lastGeneration`
  1, nothing else.

## wycheproof/ (added 2026-12-12, k-0864)

`ecdh_secp256r1_ecpoint_test.json` is Project Wycheproof's file, unchanged (github.com/C2SP/wycheproof, commit
c0cfeee0654850a5f407628a00381e6e685227cd, `testvectors_v1/`, SHA-256
648f16d077caf2400d02331ca51f44744c72c799830c8d0595d0b18b6dd9f886), under the Apache License 2.0 in `LICENSE`.
Each test gives a private key (hex, possibly with a leading `00`), a public key as an encoded point, and a result:
`valid` → the ECDH shared secret must be `shared`; `invalid` or `acceptable` (a compressed key) →
`pair_bad_point` (§ 11.4.1 accepts only uncompressed keys).
