#!/usr/bin/env python3
"""esv1 reference implementation: Encrypted cloud format, version 1 (k-0810).

PHASE 2 SEED. This file exists to generate and check the frozen test vectors in
`vectors/esv1/` for the spec `docs/design/encrypted-cloud.md`. It is not app code:
the app's implementation is the Rust core (`src-tauri/src/vault/`, phase 2) with a
TypeScript mirror for tests. Phase 2 grows this file into the independent decrypter
(`scripts/vault-decrypt.py`). Where this file and the spec disagree, one of them is
wrong: stop and fix the spec first, never the frozen vectors.

Run it with an isolated interpreter that has `cryptography` (>= 44, for its Argon2id)
and `argon2-cffi` (the reference Argon2 C code), for example:

    uv venv /root/.venvs/esv1 && uv pip install --python /root/.venvs/esv1/bin/python \
        cryptography argon2-cffi
    /root/.venvs/esv1/bin/python -I scripts/esv1_reference.py selftest
    /root/.venvs/esv1/bin/python -I scripts/esv1_reference.py verify vectors/esv1
    /root/.venvs/esv1/bin/python -I scripts/esv1_reference.py generate vectors/esv1   # refuses to overwrite

Only `generate` writes files, and it refuses if any vector file already exists: the
vectors are frozen. A new format version gets new files beside them.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import hmac
import json
import os
import struct
import sys
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path

import argon2.low_level as argon2_ll
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.argon2 import Argon2id as CryptoArgon2id
from cryptography.hazmat.primitives.kdf.hkdf import HKDF as CryptoHKDF

# ---------------------------------------------------------------------------------------
# Constants (spec § 2, § 5, § 6)
# ---------------------------------------------------------------------------------------

FORMAT_VERSION = 1

OBJ_MAGIC = b"ESV1"
PW_MAGIC = b"ESPW"
CODE_MAGIC = b"ESCW"
NAME_MAGIC = b"ESDN"

KIND_DOC = 1
KIND_INDEX = 2

CHUNK_SHIFT = 16
CHUNK = 1 << CHUNK_SHIFT  # 65,536 plaintext bytes per chunk
TAG = 16  # AES-GCM tag, 128 bits (SP 800-38D § 5.2.1.2)
NONCE = 12  # 96-bit IVs only (SP 800-38D § 5.2.1.1 recommendation)

HEADER_LEN = 216
HEADER_PREFIX_LEN = 60  # magic .. generation: the DK wrap's AAD and KDF context
MIN_BODY = 1 + TAG  # one chunk holding at least one byte

MAX_DOC = 25 * 1024 * 1024  # 26,214,400 bytes of document text (spec § 6.6)

PW_RECORD_LEN = 164
PW_PREFIX_LEN = 72
CODE_RECORD_LEN = 120
CODE_PREFIX_LEN = 28
NAME_PREFIX_LEN = 44
NAME_MIN = 1
NAME_MAX = 256

KDF_ARGON2ID = 1
ARGON2_VERSION = 0x13
ARGON2_MIN_M_KIB = 64 * 1024  # 64 MiB floor, refused if weaker (PLAN § 3.6)
ARGON2_MIN_T = 3
ARGON2_MAX_M_KIB = 1024 * 1024  # 1 GiB: a hostile server must not make a school laptop swap
ARGON2_MAX_T = 16
ARGON2_MIN_P = 1
ARGON2_MAX_P = 16
ARGON2_DEFAULT = (256 * 1024, 3, 4)  # (m KiB, t, p): frozen 2026-12-10 after phase 2's timing (u-q6g4)
SALT_LEN = 32

PASSWORD_MAX_BYTES = 1024
PASSWORD_MIN_CODE_POINTS = 15  # only when a password is set or changed (spec § 4.2)

KEY_MAX_BYTES = 1024

CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
CODE_DATA_CHARS = 26
CODE_CHECK_CHARS = 2
CODE_CHECK_MOD = 1021

INDEX_FORMAT = "esv1-index"
INDEX_VERSION = 1


class Esv1Error(Exception):
    """A refusal. `code` is one of the error names in spec § 9; vectors assert it."""

    def __init__(self, code: str, detail: str = ""):
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code = code


# ---------------------------------------------------------------------------------------
# Primitives (spec § 2)
# ---------------------------------------------------------------------------------------


def u8(n: int) -> bytes:
    return struct.pack(">B", n)


def u32(n: int) -> bytes:
    return struct.pack(">I", n)


def u64(n: int) -> bytes:
    return struct.pack(">Q", n)


def sha256(b: bytes) -> bytes:
    return hashlib.sha256(b).digest()


def hkdf_extract(salt: bytes, ikm: bytes) -> bytes:
    """RFC 5869 § 2.2: PRK = HMAC-Hash(salt, IKM)."""
    return hmac.new(salt, ikm, hashlib.sha256).digest()


def hkdf_expand(prk: bytes, info: bytes, length: int) -> bytes:
    """RFC 5869 § 2.3."""
    if length > 255 * 32:
        raise ValueError("L too large")
    out, t, i = b"", b"", 1
    while len(out) < length:
        t = hmac.new(prk, t + info + bytes([i]), hashlib.sha256).digest()
        out += t
        i += 1
    return out[:length]


KDF_SALT = bytes(32)  # HashLen zeros: every esv1 IKM is already a uniformly random key


def kdf(ikm: bytes, label: str, context: bytes, length: int = 32) -> bytes:
    """esv1 KDF (spec § 2.3): HKDF-SHA-256, salt = 32 zero bytes,
    info = "esv1 " || label || 0x00 || context."""
    assert label.isascii() and "\x00" not in label
    info = b"esv1 " + label.encode("ascii") + b"\x00" + context
    return hkdf_expand(hkdf_extract(KDF_SALT, ikm), info, length)


def ct_eq(a: bytes, b: bytes) -> bool:
    return hmac.compare_digest(a, b)


def gcm_seal(key: bytes, nonce: bytes, plaintext: bytes, aad: bytes) -> bytes:
    assert len(key) == 32 and len(nonce) == NONCE
    return AESGCM(key).encrypt(nonce, plaintext, aad)


def gcm_open(key: bytes, nonce: bytes, sealed: bytes, aad: bytes) -> bytes:
    try:
        return AESGCM(key).decrypt(nonce, sealed, aad)
    except InvalidTag:
        raise Esv1Error("auth_failed") from None


def argon2id(password: bytes, salt: bytes, m_kib: int, t: int, p: int) -> bytes:
    """RFC 9106 Argon2id v0x13, 32-byte tag, no secret K, no associated data X.
    Computed twice, by the reference C code (argon2-cffi) and by OpenSSL (cryptography),
    and refused if they differ."""
    a = argon2_ll.hash_secret_raw(
        secret=password,
        salt=salt,
        time_cost=t,
        memory_cost=m_kib,
        parallelism=p,
        hash_len=32,
        type=argon2_ll.Type.ID,
        version=ARGON2_VERSION,
    )
    b = CryptoArgon2id(salt=salt, length=32, iterations=t, lanes=p, memory_cost=m_kib).derive(password)
    if a != b:
        raise RuntimeError("the two Argon2id implementations disagree")
    return a


def padme(length: int) -> int:
    """Padme (Nikitin et al., "Reducing Metadata Leakage from Encrypted Files and Communication
    with PURBs", PETS 2019, Algorithm 1). Defined for length >= 2; esv1 calls it with >= 8."""
    assert length >= 2
    e = length.bit_length() - 1  # floor(log2 L)
    s = e.bit_length()  # floor(log2 E) + 1
    last_bits = e - s
    mask = (1 << last_bits) - 1
    return (length + mask) & ~mask


def max_body() -> int:
    b = padme(8 + MAX_DOC)
    chunks = -(-b // CHUNK)
    return b + chunks * TAG


# ---------------------------------------------------------------------------------------
# Text (spec § 4.1)
# ---------------------------------------------------------------------------------------


def password_bytes(text: str) -> bytes:
    """NFC, nothing trimmed, case kept; refuses text that is not valid Unicode or too long."""
    try:
        text.encode("utf-8")
    except UnicodeEncodeError:
        raise Esv1Error("bad_password_text", "not valid Unicode (lone surrogate)") from None
    nfc = unicodedata.normalize("NFC", text)
    b = nfc.encode("utf-8")
    if len(b) == 0:
        raise Esv1Error("bad_password_text", "empty")
    if len(b) > PASSWORD_MAX_BYTES:
        raise Esv1Error("bad_password_text", "longer than 1024 bytes")
    return b


def new_password_rule(text: str) -> str:
    """Setting or changing a password only (never on unlock): 'ok' or 'too_short'."""
    b = password_bytes(text)
    return "ok" if len(b.decode("utf-8")) >= PASSWORD_MIN_CODE_POINTS else "too_short"


def key_bytes(key: str) -> bytes:
    try:
        b = key.encode("utf-8")
    except UnicodeEncodeError:
        raise Esv1Error("bad_key") from None
    if not b or len(b) > KEY_MAX_BYTES or "\x00" in key or unicodedata.normalize("NFC", key) != key:
        raise Esv1Error("bad_key")
    return b


# ---------------------------------------------------------------------------------------
# Vault-key derivations (spec § 3.3)
# ---------------------------------------------------------------------------------------


def vk_context(vault_id: bytes, gen: int) -> bytes:
    assert len(vault_id) == 16
    return vault_id + u32(gen)


def object_id_key(vk: bytes, vault_id: bytes, gen: int) -> bytes:
    return kdf(vk, "object id", vk_context(vault_id, gen))


def object_id(vk: bytes, vault_id: bytes, gen: int, kind: int, key: str) -> bytes:
    data = u8(kind) + (key_bytes(key) if kind == KIND_DOC else b"")
    if kind == KIND_INDEX and key != "":
        raise Esv1Error("bad_key")
    return hmac.new(object_id_key(vk, vault_id, gen), data, hashlib.sha256).digest()


def proof_key(vk: bytes, vault_id: bytes, gen: int) -> bytes:
    return kdf(vk, "server auth", vk_context(vault_id, gen))


# ---------------------------------------------------------------------------------------
# Objects (spec § 6)
# ---------------------------------------------------------------------------------------


def header_prefix(kind: int, vault_id: bytes, obj_id: bytes, gen: int) -> bytes:
    p = OBJ_MAGIC + u8(FORMAT_VERSION) + u8(kind) + u8(CHUNK_SHIFT) + u8(0) + vault_id + obj_id + u32(gen)
    assert len(p) == HEADER_PREFIX_LEN
    return p


def frame(doc: bytes) -> bytes:
    if len(doc) > MAX_DOC:
        raise Esv1Error("too_large")
    n = 8 + len(doc)
    return u64(len(doc)) + doc + bytes(padme(n) - n)


def chunk_nonce(i: int, last: bool) -> bytes:
    assert 0 <= i < (1 << 56)
    return bytes(4) + i.to_bytes(7, "big") + (b"\x01" if last else b"\x00")


def wrap_dk(vk: bytes, prefix: bytes, dk: bytes, nonce: bytes) -> bytes:
    commit = kdf(vk, "dk wrap commit", prefix)
    sealed = gcm_seal(kdf(vk, "dk wrap key", prefix), nonce, dk, prefix)
    return commit + nonce + sealed  # 32 + 12 + 48 = 92


def seal_object(
    vk: bytes,
    vault_id: bytes,
    gen: int,
    kind: int,
    obj_id: bytes,
    dk: bytes,
    upload_nonce: bytes,
    doc: bytes,
    dk_wrap: bytes | None = None,
    dk_wrap_nonce: bytes | None = None,
    _stream: bytes | None = None,
    _chunks: list[tuple[bytes, bool]] | None = None,
) -> bytes:
    """`dk_wrap`: copied verbatim from the previous upload of this object (spec § 6.3);
    otherwise a new wrap is made with `dk_wrap_nonce`. `_stream`/`_chunks` exist only to
    build must-fail vectors (a bad frame, an empty last chunk)."""
    prefix = header_prefix(kind, vault_id, obj_id, gen)
    if dk_wrap is None:
        dk_wrap = wrap_dk(vk, prefix, dk, dk_wrap_nonce)
    assert len(dk_wrap) == 92 and len(upload_nonce) == 32
    ctx = prefix + upload_nonce
    k_up = kdf(dk, "upload key", ctx)
    commit = kdf(dk, "upload commit", ctx)
    header = prefix + dk_wrap + upload_nonce + commit
    assert len(header) == HEADER_LEN
    aad = sha256(header)
    if _chunks is None:
        stream = frame(doc) if _stream is None else _stream
        n = -(-len(stream) // CHUNK)
        _chunks = [(stream[i * CHUNK : (i + 1) * CHUNK], i == n - 1) for i in range(n)]
    body = b"".join(gcm_seal(k_up, chunk_nonce(i, last), c, aad) for i, (c, last) in enumerate(_chunks))
    return header + body


@dataclass
class Reader:
    """What a set-up computer holds (spec § 6.5): one VK per generation, a local minimum."""

    vault_id: bytes
    gen: int
    vk: bytes
    min_gen: int = 1


def open_object(r: Reader, obj: bytes, expect_kind: int, expect_object_id: bytes) -> bytes:
    """Spec § 6.5, steps 1-14, in this order. Returns the document bytes."""
    if len(obj) < 8:
        raise Esv1Error("truncated")
    if obj[0:4] != OBJ_MAGIC:
        raise Esv1Error("bad_magic")
    if obj[4] == 0:
        raise Esv1Error("bad_version")
    if obj[4] > FORMAT_VERSION:
        raise Esv1Error("newer_version")
    if len(obj) < HEADER_LEN + MIN_BODY:
        raise Esv1Error("truncated")
    kind = obj[5]
    if kind not in (KIND_DOC, KIND_INDEX) or obj[6] != CHUNK_SHIFT or obj[7] != 0:
        raise Esv1Error("bad_header")
    if kind != expect_kind:
        raise Esv1Error("wrong_kind")
    if not ct_eq(obj[8:24], r.vault_id):
        raise Esv1Error("wrong_vault")
    if not ct_eq(obj[24:56], expect_object_id):
        raise Esv1Error("wrong_object")
    gen = struct.unpack(">I", obj[56:60])[0]
    if gen < r.min_gen or gen < r.gen:
        raise Esv1Error("old_generation")
    if gen != r.gen:
        raise Esv1Error("unknown_generation")
    body_len = len(obj) - HEADER_LEN
    if body_len > max_body():
        raise Esv1Error("too_large")
    full = CHUNK + TAG
    n = -(-body_len // full)
    last_len = body_len - (n - 1) * full
    if last_len < MIN_BODY:
        raise Esv1Error("empty_last_chunk")
    header = obj[:HEADER_LEN]
    prefix = header[:HEADER_PREFIX_LEN]
    dk_commit, dk_nonce, dk_sealed = header[60:92], header[92:104], header[104:152]
    if not ct_eq(dk_commit, kdf(r.vk, "dk wrap commit", prefix)):
        raise Esv1Error("commit_mismatch")
    dk = gcm_open(kdf(r.vk, "dk wrap key", prefix), dk_nonce, dk_sealed, prefix)
    upload_nonce, up_commit = header[152:184], header[184:216]
    ctx = prefix + upload_nonce
    if not ct_eq(up_commit, kdf(dk, "upload commit", ctx)):
        raise Esv1Error("commit_mismatch")
    k_up = kdf(dk, "upload key", ctx)
    aad = sha256(header)
    body = obj[HEADER_LEN:]
    stream = b"".join(
        gcm_open(k_up, chunk_nonce(i, i == n - 1), body[i * full : (i + 1) * full], aad) for i in range(n)
    )
    length = struct.unpack(">Q", stream[0:8])[0] if len(stream) >= 8 else None
    if length is None or length > len(stream) - 8:
        raise Esv1Error("bad_length")
    if length > MAX_DOC:
        raise Esv1Error("too_large")
    if len(stream) != padme(8 + length) or any(stream[8 + length :]):
        raise Esv1Error("bad_padding")
    return stream[8 : 8 + length]


# ---------------------------------------------------------------------------------------
# Password wrap (spec § 4)
# ---------------------------------------------------------------------------------------


def pw_prefix(vault_id: bytes, gen: int, m: int, t: int, p: int, salt: bytes) -> bytes:
    q = PW_MAGIC + u8(FORMAT_VERSION) + u8(KDF_ARGON2ID) + bytes(2) + vault_id + u32(gen) + u32(m) + u32(t) + u32(p) + salt
    assert len(q) == PW_PREFIX_LEN
    return q


def check_settings(m: int, t: int, p: int) -> None:
    if m < ARGON2_MIN_M_KIB or t < ARGON2_MIN_T:
        raise Esv1Error("weak_kdf_settings")
    if m > ARGON2_MAX_M_KIB or t > ARGON2_MAX_T or not (ARGON2_MIN_P <= p <= ARGON2_MAX_P) or m < 8 * p:
        raise Esv1Error("kdf_settings_out_of_range")


def password_keys(password: bytes, q: bytes) -> dict[str, bytes]:
    """`password`: the NFC UTF-8 bytes from password_bytes(); `q`: the record's first 72 bytes."""
    m, t, p = struct.unpack(">III", q[28:40])
    # Argon2id salt input = vault id || stored salt (48 bytes): one guess can't be
    # amortised across vaults, even if a server hands several of them the same salt.
    pk = argon2id(password, q[8:24] + q[40:72], m, t, p)
    return {
        "passwordKey": pk,
        "wrapKey": kdf(pk, "password wrap key", q),
        "commit": kdf(pk, "password wrap commit", q),
        "unlockProof": kdf(pk, "password unlock proof", q),
    }


def seal_password_wrap(password: str, vault_id: bytes, gen: int, vk: bytes, salt: bytes, nonce: bytes, settings=ARGON2_DEFAULT) -> bytes:
    m, t, p = settings
    check_settings(m, t, p)
    q = pw_prefix(vault_id, gen, m, t, p, salt)
    k = password_keys(password_bytes(password), q)
    rec = q + k["commit"] + nonce + gcm_seal(k["wrapKey"], nonce, vk, q)
    assert len(rec) == PW_RECORD_LEN
    return rec


def open_password_wrap(rec: bytes, password: str, expect_vault_id: bytes, min_gen: int = 1) -> tuple[int, bytes]:
    """Spec § 4.5. Returns (generation, VK). The typed text is checked first."""
    pwb = password_bytes(password)
    if len(rec) < 8:
        raise Esv1Error("bad_record")
    if rec[0:4] != PW_MAGIC:
        raise Esv1Error("bad_magic")
    if rec[4] == 0:
        raise Esv1Error("bad_version")
    if rec[4] > FORMAT_VERSION:
        raise Esv1Error("newer_version")
    if len(rec) != PW_RECORD_LEN or rec[5] != KDF_ARGON2ID or rec[6:8] != b"\x00\x00":
        raise Esv1Error("bad_record")
    if not ct_eq(rec[8:24], expect_vault_id):
        raise Esv1Error("wrong_vault")
    gen = struct.unpack(">I", rec[24:28])[0]
    if gen < min_gen:
        raise Esv1Error("old_generation")
    m, t, p = struct.unpack(">III", rec[28:40])
    check_settings(m, t, p)
    q = rec[:PW_PREFIX_LEN]
    k = password_keys(pwb, q)
    if not ct_eq(rec[72:104], k["commit"]):
        raise Esv1Error("wrong_password")
    return gen, gcm_open(k["wrapKey"], rec[104:116], rec[116:164], q)


# ---------------------------------------------------------------------------------------
# Backup code (spec § 5)
# ---------------------------------------------------------------------------------------


def encode_code(secret: bytes) -> str:
    assert len(secret) == 16
    n = int.from_bytes(secret, "big")
    digits = [(n >> (5 * (CODE_DATA_CHARS - 1 - i))) & 31 for i in range(CODE_DATA_CHARS)]
    c = n % CODE_CHECK_MOD
    digits += [c >> 5, c & 31]
    s = "".join(CROCKFORD[d] for d in digits)
    return "-".join(s[i : i + 4] for i in range(0, len(s), 4))


_DECODE = {ch: i for i, ch in enumerate(CROCKFORD)}
_DECODE.update({"O": 0, "I": 1, "L": 1})


def decode_code(text: str) -> bytes:
    """Spec § 5.2: case-insensitive; '-' and spaces ignored; O→0, I/L→1 (Crockford's own
    decoding). Anything else is refused, never guessed at."""
    if not text.isascii():
        raise Esv1Error("bad_code_format")  # before upper-casing: no 'ß' -> 'SS' surprises
    s = [ch for ch in text.upper() if ch not in "- "]
    if len(s) != CODE_DATA_CHARS + CODE_CHECK_CHARS:
        raise Esv1Error("bad_code_format")
    try:
        digits = [_DECODE[ch] for ch in s]
    except KeyError:
        raise Esv1Error("bad_code_format") from None
    if digits[0] > 7:
        raise Esv1Error("noncanonical_code")
    n = 0
    for d in digits[:CODE_DATA_CHARS]:
        n = (n << 5) | d
    check = (digits[CODE_DATA_CHARS] << 5) | digits[CODE_DATA_CHARS + 1]
    if check >= CODE_CHECK_MOD or check != n % CODE_CHECK_MOD:
        raise Esv1Error("bad_code_check")
    return n.to_bytes(16, "big")


def code_prefix(vault_id: bytes, gen: int) -> bytes:
    q = CODE_MAGIC + u8(FORMAT_VERSION) + bytes(3) + vault_id + u32(gen)
    assert len(q) == CODE_PREFIX_LEN
    return q


def code_keys(secret: bytes, q: bytes) -> dict[str, bytes]:
    return {
        "wrapKey": kdf(secret, "code wrap key", q),
        "commit": kdf(secret, "code wrap commit", q),
        "unlockProof": kdf(secret, "code unlock proof", q),
    }


def seal_code_wrap(code: str, vault_id: bytes, gen: int, vk: bytes, nonce: bytes) -> bytes:
    q = code_prefix(vault_id, gen)
    k = code_keys(decode_code(code), q)
    rec = q + k["commit"] + nonce + gcm_seal(k["wrapKey"], nonce, vk, q)
    assert len(rec) == CODE_RECORD_LEN
    return rec


def open_code_wrap(rec: bytes, code: str, expect_vault_id: bytes, min_gen: int = 1) -> tuple[int, bytes]:
    """Spec § 5.4. The code is parsed first: a mistyped code never reaches the record."""
    secret = decode_code(code)
    if len(rec) < 8:
        raise Esv1Error("bad_record")
    if rec[0:4] != CODE_MAGIC:
        raise Esv1Error("bad_magic")
    if rec[4] == 0:
        raise Esv1Error("bad_version")
    if rec[4] > FORMAT_VERSION:
        raise Esv1Error("newer_version")
    if len(rec) != CODE_RECORD_LEN or rec[5:8] != b"\x00\x00\x00":
        raise Esv1Error("bad_record")
    if not ct_eq(rec[8:24], expect_vault_id):
        raise Esv1Error("wrong_vault")
    gen = struct.unpack(">I", rec[24:28])[0]
    if gen < min_gen:
        raise Esv1Error("old_generation")
    q = rec[:CODE_PREFIX_LEN]
    k = code_keys(secret, q)
    if not ct_eq(rec[28:60], k["commit"]):
        raise Esv1Error("wrong_code")
    return gen, gcm_open(k["wrapKey"], rec[60:72], rec[72:120], q)


# ---------------------------------------------------------------------------------------
# Device names (spec § 7)
# ---------------------------------------------------------------------------------------


def name_prefix(vault_id: bytes, gen: int, device_id: bytes) -> bytes:
    q = NAME_MAGIC + u8(FORMAT_VERSION) + bytes(3) + vault_id + u32(gen) + device_id
    assert len(q) == NAME_PREFIX_LEN
    return q


def seal_device_name(vk: bytes, vault_id: bytes, gen: int, device_id: bytes, name: str, nonce: bytes) -> bytes:
    b = unicodedata.normalize("NFC", name).encode("utf-8")
    assert NAME_MIN <= len(b) <= NAME_MAX
    q = name_prefix(vault_id, gen, device_id)
    return q + kdf(vk, "device name commit", q) + nonce + gcm_seal(kdf(vk, "device name key", q), nonce, b, q)


def open_device_name(r: Reader, rec: bytes, expect_device_id: bytes) -> str:
    if len(rec) < 8:
        raise Esv1Error("bad_record")
    if rec[0:4] != NAME_MAGIC:
        raise Esv1Error("bad_magic")
    if rec[4] == 0:
        raise Esv1Error("bad_version")
    if rec[4] > FORMAT_VERSION:
        raise Esv1Error("newer_version")
    if not (NAME_PREFIX_LEN + 32 + NONCE + NAME_MIN + TAG <= len(rec) <= NAME_PREFIX_LEN + 32 + NONCE + NAME_MAX + TAG) or rec[5:8] != b"\x00\x00\x00":
        raise Esv1Error("bad_record")
    if not ct_eq(rec[8:24], r.vault_id):
        raise Esv1Error("wrong_vault")
    gen = struct.unpack(">I", rec[24:28])[0]
    if gen < r.min_gen or gen < r.gen:
        raise Esv1Error("old_generation")
    if gen != r.gen:
        raise Esv1Error("unknown_generation")
    if not ct_eq(rec[28:44], expect_device_id):
        raise Esv1Error("wrong_object")
    q = rec[:NAME_PREFIX_LEN]
    if not ct_eq(rec[44:76], kdf(r.vk, "device name commit", q)):
        raise Esv1Error("commit_mismatch")
    b = gcm_open(kdf(r.vk, "device name key", q), rec[76:88], rec[88:], q)
    try:
        s = b.decode("utf-8")
    except UnicodeDecodeError:
        raise Esv1Error("bad_record") from None
    return s


# ---------------------------------------------------------------------------------------
# Index (spec § 8)
# ---------------------------------------------------------------------------------------


def hexs(b: bytes) -> str:
    return b.hex()


def is_hex(s, n: int) -> bool:
    return isinstance(s, str) and len(s) == 2 * n and all(c in "0123456789abcdef" for c in s)


def is_uint(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and 0 <= v < 2**53


def index_json(index: dict) -> bytes:
    """Writers emit UTF-8 JSON; byte-exact output is not required, the object hash is."""
    return json.dumps(index, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")


def strict_json(doc: bytes):
    """Spec § 8.2 strict JSON: UTF-8, no duplicate keys at any depth, integers only
    (no '.', exponent, minus sign, NaN or Infinity), strings valid Unicode."""

    def pairs(ps):
        keys = [k for k, _ in ps]
        if len(set(keys)) != len(keys):
            raise ValueError("duplicate key")
        return dict(ps)

    def refuse(_):
        raise ValueError("not an integer")

    def integer(tok: str) -> int:
        if tok.startswith("-"):
            raise ValueError("negative")
        return int(tok)

    v = json.loads(doc.decode("utf-8"), object_pairs_hook=pairs, parse_float=refuse, parse_constant=refuse, parse_int=integer)

    def walk(x):
        if isinstance(x, str):
            x.encode("utf-8")  # a lone surrogate escape raises UnicodeEncodeError (a ValueError)
        elif isinstance(x, dict):
            for k, val in x.items():
                walk(k)
                walk(val)
        elif isinstance(x, list):
            for val in x:
                walk(val)

    walk(v)
    return v


def parse_index(r: Reader, doc: bytes, header_gen: int) -> dict:
    """Spec § 8.4 steps 1-6: what a single index says about itself."""
    try:
        idx = strict_json(doc)
    except (UnicodeDecodeError, ValueError):
        raise Esv1Error("index_bad") from None
    if not isinstance(idx, dict) or idx.get("format") != INDEX_FORMAT or not is_uint(idx.get("version")):
        raise Esv1Error("index_bad")
    if idx["version"] > INDEX_VERSION:
        raise Esv1Error("index_newer_format")
    if idx["version"] < 1:
        raise Esv1Error("index_bad")
    for k in ("generation", "minGeneration", "revision"):
        if not is_uint(idx.get(k)):
            raise Esv1Error("index_bad")
    if not is_hex(idx.get("vaultId"), 16) or not is_hex(idx.get("writer"), 16) or not is_hex(idx.get("passwordWrap"), 32):
        raise Esv1Error("index_bad")
    if idx.get("codeWrap") is not None and not is_hex(idx.get("codeWrap"), 32):
        raise Esv1Error("index_bad")
    if idx["revision"] < 1 or (idx["revision"] == 1) != (idx.get("prev") is None):
        raise Esv1Error("index_bad")
    if idx.get("prev") is not None and not is_hex(idx["prev"], 32):
        raise Esv1Error("index_bad")
    devices = idx.get("devices")
    if not isinstance(devices, dict) or not all(
        is_hex(d, 16) and isinstance(v, dict) and is_uint(v.get("revision")) and isinstance(v.get("removed", False), bool) for d, v in devices.items()
    ):
        raise Esv1Error("index_bad")
    if devices.get(idx["writer"], {}).get("revision") != idx["revision"]:
        raise Esv1Error("index_bad")
    if any(v["revision"] > idx["revision"] for v in devices.values()):
        raise Esv1Error("index_bad")
    if idx["vaultId"] != hexs(r.vault_id) or idx["generation"] != header_gen or not (1 <= idx["minGeneration"] <= idx["generation"]):
        raise Esv1Error("index_generation_mismatch")
    entries = idx.get("entries")
    if not isinstance(entries, list):
        raise Esv1Error("index_bad")
    seen = set()
    for e in entries:
        if not isinstance(e, dict) or not isinstance(e.get("key"), str) or not is_hex(e.get("objectId"), 32) or not is_hex(e.get("sha256"), 32) or not is_uint(e.get("size")) or not isinstance(e.get("deleted"), bool):
            raise Esv1Error("index_bad_entry")
        try:
            oid = object_id(r.vk, r.vault_id, header_gen, KIND_DOC, e["key"])
        except Esv1Error:
            raise Esv1Error("index_bad_entry") from None
        if e["objectId"] != hexs(oid) or e["key"] in seen:
            raise Esv1Error("index_bad_entry")
        seen.add(e["key"])
    return idx


@dataclass
class IndexState:
    """What a computer remembers between index reads (spec § 8.5). It lives and dies with
    the sync engine's base for this vault (spec § 8.7)."""

    device_id: str
    revision: int = 0
    sha256: str | None = None
    min_generation: int = 1
    my_last_commit: int = 0
    max_seen: dict[str, int] = field(default_factory=dict)
    pending: tuple[int, str] | None = None  # (revision, object SHA-256) saved before a swap


GAP_DAYS = 25  # Mentor keeps 30 days of index revisions
GAP_REVISIONS = 256


def accept_index(
    r: Reader,
    st: IndexState,
    obj: bytes,
    server_revision: int,
    intermediates: list[bytes] | None,
    days_since_last_accept: float = 0,
    previous: Reader | None = None,
) -> tuple[dict, list[str]]:
    """Spec § 8.5. `intermediates`: the index objects for revisions st.revision+1 ..
    revision-1 in order, or None if the server says it no longer has them.
    `days_since_last_accept`: by this computer's own clock. `previous`: the prior
    generation's VK, kept read-only for the chain walk across a key change (§ 8.5 rule 4).
    Returns the index and notes ("chain_gap"). On success updates `st`."""
    expect = object_id(r.vk, r.vault_id, r.gen, KIND_INDEX, "")
    doc = open_object(r, obj, KIND_INDEX, expect)
    idx = parse_index(r, doc, r.gen)
    notes: list[str] = []
    if server_revision != idx["revision"]:
        raise Esv1Error("index_server_revision_mismatch")
    h = hexs(sha256(obj))
    seen_hashes = {idx["revision"]: h}
    if st.revision:
        if idx["revision"] < st.revision:
            raise Esv1Error("index_rollback")
        if idx["revision"] == st.revision and h != st.sha256:
            raise Esv1Error("index_fork")
        if idx["revision"] > st.revision:
            behind = idx["revision"] - st.revision
            if intermediates is None:
                if behind == 1:
                    if idx["prev"] != st.sha256:
                        raise Esv1Error("index_chain_break")
                elif days_since_last_accept > GAP_DAYS or behind > GAP_REVISIONS:
                    notes.append("chain_gap")
                else:
                    raise Esv1Error("index_chain_break")
            else:
                if len(intermediates) != behind - 1:
                    raise Esv1Error("index_chain_break")
                prev_h, prev_rev = st.sha256, st.revision
                for o in intermediates + [obj]:
                    gen = struct.unpack(">I", o[56:60])[0] if len(o) >= 60 else 0
                    rd = r if gen == r.gen else previous if (previous and gen == previous.gen) else None
                    if rd is None:
                        if gen < r.gen:  # an older generation this computer no longer holds
                            notes.append("chain_gap")
                            break
                        raise Esv1Error("index_chain_break")
                    try:
                        d = parse_index(rd, open_object(rd, o, KIND_INDEX, object_id(rd.vk, rd.vault_id, rd.gen, KIND_INDEX, "")), rd.gen)
                    except Esv1Error:
                        raise Esv1Error("index_chain_break") from None
                    if d["revision"] != prev_rev + 1 or d["prev"] != prev_h:
                        raise Esv1Error("index_chain_break")
                    prev_h, prev_rev = hexs(sha256(o)), d["revision"]
                    seen_hashes[d["revision"]] = prev_h
    if idx["minGeneration"] < st.min_generation:
        raise Esv1Error("index_rollback")
    mine = idx["devices"].get(st.device_id, {}).get("revision", 0)
    if mine < st.my_last_commit:
        raise Esv1Error("index_own_commit_missing")
    if mine > st.my_last_commit:
        # Only a commit this computer recorded before its swap (a crash between swap and
        # saving state). Anything else carrying our device id is someone else's.
        if st.pending is None or st.pending[0] != mine or seen_hashes.get(mine) != st.pending[1]:
            raise Esv1Error("index_foreign_writer")
    for d, rev in st.max_seen.items():
        if idx["devices"].get(d, {}).get("revision", -1) < rev:
            raise Esv1Error("index_device_regression")
    st.revision, st.sha256 = idx["revision"], h
    st.min_generation = max(st.min_generation, idx["minGeneration"])
    st.my_last_commit = max(st.my_last_commit, mine)
    if st.pending and st.pending[0] <= st.my_last_commit:
        st.pending = None
    for d, v in idx["devices"].items():
        st.max_seen[d] = max(st.max_seen.get(d, 0), v["revision"])
    return idx, notes


# ---------------------------------------------------------------------------------------
# Self-test against the standards' own vectors (RFC 5869 A.1, RFC 9106 § 5.3)
# ---------------------------------------------------------------------------------------


def selftest() -> None:
    # RFC 5869 Appendix A, Test Case 1 (copied from the RFC text, not from memory).
    ikm = bytes.fromhex("0b" * 22)
    salt = bytes.fromhex("000102030405060708090a0b0c")
    info = bytes.fromhex("f0f1f2f3f4f5f6f7f8f9")
    prk = hkdf_extract(salt, ikm)
    assert prk.hex() == "077709362c2e32df0ddc3f0dc47bba6390b6c73bb50f9c3122ec844ad7c2b3e5", prk.hex()
    okm = hkdf_expand(prk, info, 42)
    assert okm.hex() == "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865", okm.hex()
    # And this HKDF agrees with the library's.
    assert CryptoHKDF(algorithm=hashes.SHA256(), length=42, salt=salt, info=info).derive(ikm) == okm
    assert CryptoHKDF(algorithm=hashes.SHA256(), length=32, salt=KDF_SALT, info=b"esv1 x\x00y").derive(b"k" * 32) == kdf(b"k" * 32, "x", b"y")
    # RFC 9106 § 5.3 Argon2id (needs secret K and associated data X, which only the
    # cryptography API exposes; esv1 itself uses neither).
    tag = CryptoArgon2id(
        salt=bytes([2] * 16), length=32, iterations=3, lanes=4, memory_cost=32, ad=bytes([4] * 12), secret=bytes([3] * 8)
    ).derive(bytes([1] * 32))
    assert tag.hex() == "0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659", tag.hex()
    # The reference C code, through argon2-cffi's raw context, on the same vector.
    ffi, lib = argon2_ll.ffi, argon2_ll.lib
    out = ffi.new("uint8_t[]", 32)
    pwd, sal, sec, ad = (ffi.new("uint8_t[]", bytes(b)) for b in ([1] * 32, [2] * 16, [3] * 8, [4] * 12))
    ctx = ffi.new(
        "argon2_context *",
        dict(
            out=out, outlen=32, pwd=pwd, pwdlen=32, salt=sal, saltlen=16, secret=sec, secretlen=8, ad=ad, adlen=12,
            t_cost=3, m_cost=32, lanes=4, threads=4, version=ARGON2_VERSION, flags=lib.ARGON2_DEFAULT_FLAGS,
        ),
    )
    assert argon2_ll.core(ctx, argon2_ll.Type.ID.value) == lib.ARGON2_OK
    assert bytes(ffi.buffer(out, 32)).hex() == tag.hex()
    # PADMÉ spot values (paper's Table/definition) and the format's fixed sizes.
    # Worked by hand from the paper's Algorithm 1 (arXiv 1806.03160): e.g. 100 -> E=6, S=3,
    # z=3, (100+7)&~7 = 104; 70000 -> E=16, S=5, z=11, (70000+2047)&~2047 = 71680.
    assert [padme(x) for x in (8, 9, 100, 1000, 65536, 70000)] == [8, 10, 104, 1024, 65536, 71680]
    assert len(header_prefix(KIND_DOC, bytes(16), bytes(32), 1)) == HEADER_PREFIX_LEN
    print("selftest ok: RFC 5869 A.1, RFC 9106 § 5.3 (OpenSSL and reference C), PADMÉ, sizes")


# ---------------------------------------------------------------------------------------
# Vectors (spec § 10): generate (once) and verify
# ---------------------------------------------------------------------------------------


def det(name: str, n: int) -> bytes:
    """Deterministic stand-in for the OS random source, used ONLY to make the vectors
    reproducible. Real keys, salts and nonces come from the OS (spec § 2.1)."""
    out, i = b"", 0
    while len(out) < n:
        out += sha256(b"esv1 vectors\x00" + name.encode() + b"\x00" + u32(i))
        i += 1
    return out[:n]


def b64(b: bytes) -> str:
    return base64.b64encode(b).decode()


def unb64(s: str) -> bytes:
    return base64.b64decode(s, validate=True)


def apply_edits(base: bytes, edit: dict) -> bytes:
    """Byte edits that turn a valid object into a must-fail one (vectors/esv1/README.md)."""
    out = base
    if "slices" in edit:
        out = b"".join(base[a:b] for a, b in edit["slices"])
    if "flip" in edit:
        buf = bytearray(out)
        for f in edit["flip"]:
            buf[f["offset"]] ^= int(f["xor"], 16)
        out = bytes(buf)
    if "appendHex" in edit:
        out += bytes.fromhex(edit["appendHex"])
    return out


def doc_text(n: int, seed: str) -> bytes:
    """A worksheet-like JSON document of exactly n bytes (ASCII, deterministic)."""
    head = '{"id":"%s","schemaVersion":4,"title":"Vector paper","body":"' % seed
    tail = '"}'
    filler_len = n - len(head) - len(tail)
    assert filler_len >= 0
    filler = (det("filler-" + seed, (filler_len + 1) // 2).hex())[:filler_len]
    out = (head + filler + tail).encode()
    assert len(out) == n
    return out


# Fixed vault for all vectors.
V_VAULT = det("vault id", 16)
V_VK1 = det("vk generation 1", 32)
V_VK2 = det("vk generation 2", 32)
V_DEV_A = det("device A", 16)
V_DEV_B = det("device B", 16)
V_DEV_C = det("device C", 16)
FLOOR = (ARGON2_MIN_M_KIB, ARGON2_MIN_T, 4)


def gen_vectors() -> dict[str, dict]:
    files: dict[str, dict] = {}
    common = {"vaultIdHex": V_VAULT.hex(), "vk1Hex": V_VK1.hex(), "vk2Hex": V_VK2.hex()}

    # --- primitives.json: KDF outputs and the derived values every implementation needs.
    kdf_cases = []
    for label, ikm, ctx in [
        ("object id", V_VK1, vk_context(V_VAULT, 1)),
        ("server auth", V_VK1, vk_context(V_VAULT, 1)),
        ("object id", V_VK2, vk_context(V_VAULT, 2)),
        ("upload key", det("dk", 32), b"ctx"),
    ]:
        kdf_cases.append({"label": label, "ikmHex": ikm.hex(), "contextHex": ctx.hex(), "outputHex": kdf(ikm, label, ctx).hex()})
    ids = []
    for gen, vk in ((1, V_VK1), (2, V_VK2)):
        for kind, key in ((KIND_DOC, "3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b.worksheet.json"), (KIND_DOC, "trash/3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b.worksheet.json"), (KIND_DOC, "試卷.worksheet.json"), (KIND_INDEX, "")):
            ids.append({"generation": gen, "kind": kind, "key": key, "objectIdHex": object_id(vk, V_VAULT, gen, kind, key).hex()})
    pads = [{"length": n, "padme": padme(n)} for n in (8, 9, 15, 16, 17, 100, 255, 256, 257, 1000, 4097, 65536, 65537, 70000, 1 << 20, (1 << 20) + 1, 8 + MAX_DOC)]
    files["primitives.json"] = {
        **common,
        "description": "esv1 KDF outputs, object ids, proof keys and PADMÉ values (spec § 2, § 3.3, § 6.2).",
        "kdf": kdf_cases,
        "objectIds": ids,
        "proofKeys": [
            {"generation": 1, "proofKeyHex": proof_key(V_VK1, V_VAULT, 1).hex()},
            {"generation": 2, "proofKeyHex": proof_key(V_VK2, V_VAULT, 2).hex()},
        ],
        "padme": pads,
        "maxDoc": MAX_DOC,
        "maxBody": max_body(),
        "badKeys": ["", "a\u0000b", "e\u0301.worksheet.json", "x" * (KEY_MAX_BYTES + 1)],
    }

    # --- objects.json: valid documents and indexes, then must-fail ones.
    key = "3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b.worksheet.json"
    oid1 = object_id(V_VK1, V_VAULT, 1, KIND_DOC, key)
    dk = det("dk paper", 32)

    def mk(name, doc, gen=1, vk=V_VK1, kind=KIND_DOC, oid=None, dkey=None, **kw):
        oid = oid if oid is not None else (oid1 if gen == 1 else object_id(vk, V_VAULT, gen, KIND_DOC, key))
        return seal_object(vk, V_VAULT, gen, kind, oid, dkey or dk, det("upload " + name, 32), doc, dk_wrap_nonce=det("dk wrap " + name, 12), **kw)

    valid = []
    docs = {
        "empty": b"",
        "small": doc_text(300, "small"),
        "one-full-chunk": doc_text(CHUNK - 8, "one-full-chunk"),  # stream is exactly 65,536 bytes
        "three-chunks": doc_text(2 * CHUNK + 1000, "three-chunks"),  # padme rounds; 3 chunks
        "unicode": '{"id":"u","title":"需求與供給 — Demand & supply","body":"彈性 élasticité"}'.encode("utf-8"),
    }
    objs = {}
    for name, d in docs.items():
        o = mk(name, d)
        objs[name] = o
        valid.append({"name": name, "kind": KIND_DOC, "generation": 1, "key": key, "objectIdHex": oid1.hex(), "dkHex": dk.hex(), "documentB64": b64(d), "objectB64": b64(o), "objectSha256Hex": sha256(o).hex()})
    # Same paper, a second upload: DK wrap copied verbatim, new upload nonce.
    second_doc = doc_text(320, "small-v2")
    second = seal_object(V_VK1, V_VAULT, 1, KIND_DOC, oid1, dk, det("upload small-v2", 32), second_doc, dk_wrap=objs["small"][60:152])
    valid.append({"name": "small-second-upload", "kind": KIND_DOC, "generation": 1, "key": key, "objectIdHex": oid1.hex(), "dkHex": dk.hex(), "documentB64": b64(second_doc), "objectB64": b64(second), "objectSha256Hex": sha256(second).hex(), "note": "bytes 60..152 (the DK wrap) equal those of 'small'"})
    g2 = mk("gen2", doc_text(200, "gen2"), gen=2, vk=V_VK2, dkey=det("dk paper gen2", 32))
    valid.append({"name": "generation-2", "kind": KIND_DOC, "generation": 2, "key": key, "objectIdHex": object_id(V_VK2, V_VAULT, 2, KIND_DOC, key).hex(), "dkHex": det("dk paper gen2", 32).hex(), "documentB64": b64(doc_text(200, "gen2")), "objectB64": b64(g2), "objectSha256Hex": sha256(g2).hex(), "reader": {"generation": 2, "minGeneration": 2}})

    full = CHUNK + TAG
    small, three = objs["small"], objs["three-chunks"]
    H = HEADER_LEN
    bad = []

    def edit(name, base, e, expect, why, reader=None, expect_key=key, expect_kind=KIND_DOC):
        out = apply_edits({"small": small, "three-chunks": three, "generation-2": g2}[base], e)
        bad.append({"name": name, "base": base, "edit": e, "resultSha256Hex": sha256(out).hex(), "expectKey": expect_key, "expectKind": expect_kind, "expectError": expect, "why": why, **({"reader": reader} if reader else {})})

    edit("flipped-magic", "small", {"flip": [{"offset": 0, "xor": "01"}]}, "bad_magic", "not an esv1 object")
    edit("version-0", "small", {"flip": [{"offset": 4, "xor": "01"}]}, "bad_version", "version 0 never existed")
    edit("newer-version", "small", {"flip": [{"offset": 4, "xor": "03"}]}, "newer_version", "version 2: opened read-only by a newer build, never by this one")
    edit("unknown-kind", "small", {"flip": [{"offset": 5, "xor": "07"}]}, "bad_header", "kind 6 is not defined")
    edit("relabelled-as-index", "small", {"flip": [{"offset": 5, "xor": "03"}]}, "wrong_kind", "a paper's header relabelled kind 2 (index) when a paper was asked for")
    edit("chunk-shift-17", "small", {"flip": [{"offset": 6, "xor": "01"}]}, "bad_header", "only 64 KiB chunks exist in version 1")
    edit("reserved-nonzero", "small", {"flip": [{"offset": 7, "xor": "80"}]}, "bad_header", "reserved byte must be zero")
    edit("swapped-vault-id", "small", {"flip": [{"offset": 8, "xor": "01"}]}, "wrong_vault", "another vault's object")
    edit("served-for-another-paper", "small", {}, "wrong_object", "the server answers a request for one paper with another paper's object", expect_key="trash/" + key)
    edit("header-object-id-rewritten", "small", {"flip": [{"offset": 24, "xor": "01"}]}, "commit_mismatch", "header claims another object id: the DK wrap is bound to the real one", expect_key="__header__")
    edit("old-generation", "generation-2", {}, "old_generation", "the reader's minimum generation is 3", reader={"generation": 2, "minGeneration": 3})
    edit("generation-field-lowered", "generation-2", {"flip": [{"offset": 59, "xor": "03"}]}, "old_generation", "header generation 1 when the reader's minimum is 2", reader={"generation": 2, "minGeneration": 2}, expect_key="__header__")
    edit("generation-unknown", "small", {"flip": [{"offset": 59, "xor": "02"}]}, "unknown_generation", "generation 3: this computer has no key for it (unlock again)", expect_key="__header__")
    edit("flipped-dk-wrap-commit", "small", {"flip": [{"offset": 60, "xor": "01"}]}, "commit_mismatch", "DK wrap commitment changed")
    edit("flipped-dk-wrap-nonce", "small", {"flip": [{"offset": 92, "xor": "01"}]}, "auth_failed", "DK wrap nonce changed")
    edit("flipped-dk-wrap-ciphertext", "small", {"flip": [{"offset": 110, "xor": "01"}]}, "auth_failed", "wrapped DK changed")
    edit("flipped-upload-nonce", "small", {"flip": [{"offset": 152, "xor": "01"}]}, "commit_mismatch", "upload nonce changed: a different upload key")
    edit("flipped-upload-commit", "small", {"flip": [{"offset": 184, "xor": "01"}]}, "commit_mismatch", "upload commitment changed")
    edit("flipped-body-byte", "small", {"flip": [{"offset": H + 5, "xor": "01"}]}, "auth_failed", "one ciphertext byte flipped")
    edit("flipped-tag-byte", "small", {"flip": [{"offset": len(small) - 1, "xor": "80"}]}, "auth_failed", "last tag byte flipped")
    edit("header-only", "small", {"slices": [[0, H]]}, "truncated", "no body at all")
    edit("body-of-16-bytes", "small", {"slices": [[0, H + 16]]}, "truncated", "body shorter than one 1-byte chunk")
    edit("truncated-mid-chunk", "small", {"slices": [[0, len(small) - 7]]}, "auth_failed", "last chunk cut short")
    edit("truncated-at-chunk-boundary", "three-chunks", {"slices": [[0, H + 2 * full]]}, "auth_failed", "third chunk dropped: chunk 2 was not sealed as the last")
    edit("dropped-middle-chunk", "three-chunks", {"slices": [[0, H + full], [H + 2 * full, len(three)]]}, "auth_failed", "chunk 1 missing: chunk 2 now sits at position 1")
    edit("reordered-chunks", "three-chunks", {"slices": [[0, H], [H + full, H + 2 * full], [H, H + full], [H + 2 * full, len(three)]]}, "auth_failed", "chunks 0 and 1 swapped")
    edit("extra-chunk-appended", "three-chunks", {"slices": [[0, len(three)], [H, H + full]]}, "auth_failed", "a copy of chunk 0 after the last chunk")
    edit("trailing-byte", "small", {"appendHex": "00"}, "auth_failed", "one byte after the last chunk")
    edit("empty-last-chunk-by-edit", "three-chunks", {"slices": [[0, H + 2 * full], [len(three) - 16, len(three)]]}, "empty_last_chunk", "a last chunk of only 16 bytes (a tag with no data) is refused before decrypting")

    # Must-fail objects that need the keys to build (stored whole).
    whole = []
    stream_full = frame(doc_text(CHUNK - 8, "empty-last"))  # exactly one full chunk
    o = seal_object(V_VK1, V_VAULT, 1, KIND_DOC, oid1, dk, det("upload empty-last", 32), b"", dk_wrap_nonce=det("dk wrap empty-last", 12), _chunks=[(stream_full, False), (b"", True)])
    whole.append({"name": "empty-last-chunk", "objectB64": b64(o), "expectKey": key, "expectKind": KIND_DOC, "expectError": "empty_last_chunk", "why": "a writer that sealed an empty final chunk after a full one; esv1 never writes one (the stream is never empty and never ends on an empty chunk)"})
    d = doc_text(300, "badpad")
    st = frame(d)
    st = st[:-1] + b"\x01"
    o = seal_object(V_VK1, V_VAULT, 1, KIND_DOC, oid1, dk, det("upload badpad", 32), b"", dk_wrap_nonce=det("dk wrap badpad", 12), _stream=st)
    whole.append({"name": "nonzero-padding", "objectB64": b64(o), "expectKey": key, "expectKind": KIND_DOC, "expectError": "bad_padding", "why": "padding bytes must be zero"})
    st = u64(len(d)) + d + bytes(17)  # not a PADMÉ size
    o = seal_object(V_VK1, V_VAULT, 1, KIND_DOC, oid1, dk, det("upload badsize", 32), b"", dk_wrap_nonce=det("dk wrap badsize", 12), _stream=st)
    whole.append({"name": "wrong-padded-size", "objectB64": b64(o), "expectKey": key, "expectKind": KIND_DOC, "expectError": "bad_padding", "why": "the stream length must be exactly padme(8 + length)"})
    st = u64(len(d) + 1000) + d
    st += bytes(padme(len(st)) - len(st))
    o = seal_object(V_VK1, V_VAULT, 1, KIND_DOC, oid1, dk, det("upload badlen", 32), b"", dk_wrap_nonce=det("dk wrap badlen", 12), _stream=st)
    whole.append({"name": "length-past-end", "objectB64": b64(o), "expectKey": key, "expectKind": KIND_DOC, "expectError": "bad_length", "why": "the true length points past the end of the stream"})
    # Header from one upload, body from another upload of the same paper.
    mixed = small[:H] + second[H:]
    whole.append({"name": "header-and-body-from-different-uploads", "objectB64": b64(mixed), "expectKey": key, "expectKind": KIND_DOC, "expectError": "auth_failed", "why": "body moved under another upload's header (the per-upload key and the header hash differ)"})
    # A paper sealed with a different DK but the real VK and object id: opens fine (it IS
    # a valid object written by a key holder); kept as a positive control in 'valid'.
    files["objects.json"] = {
        **common,
        "description": "esv1 objects (spec § 6). 'valid' must open to documentB64 and, sealed again with the same inputs, give objectB64 byte for byte. 'mustFail' are edits of a valid object; 'mustFailWhole' are complete objects. expectKey '__header__' means: expect the object id that the edited header itself names, so the check reaches the step under test. Default reader: generation 1, minimum generation 1, holding vk1.",
        "valid": valid,
        "mustFail": bad,
        "mustFailWhole": whole,
    }

    # --- password-wrap.json
    pw_valid, pw_bad = [], []
    pw = "correct horse battery staple 2026"
    rec_floor = seal_password_wrap(pw, V_VAULT, 1, V_VK1, det("salt floor", 32), det("pw nonce floor", 12), FLOOR)
    k = password_keys(password_bytes(pw), rec_floor[:PW_PREFIX_LEN])
    pw_valid.append({"name": "floor-settings", "password": pw, "recordHex": rec_floor.hex(), "generation": 1, "vkHex": V_VK1.hex(), "passwordKeyHex": k["passwordKey"].hex(), "wrapKeyHex": k["wrapKey"].hex(), "unlockProofHex": k["unlockProof"].hex(), "settings": {"memoryKiB": FLOOR[0], "passes": FLOOR[1], "lanes": FLOOR[2]}})
    rec_def = seal_password_wrap(pw, V_VAULT, 1, V_VK1, det("salt default", 32), det("pw nonce default", 12), ARGON2_DEFAULT)
    k = password_keys(password_bytes(pw), rec_def[:PW_PREFIX_LEN])
    pw_valid.append({"name": "provisional-default-256MiB", "password": pw, "recordHex": rec_def.hex(), "generation": 1, "vkHex": V_VK1.hex(), "passwordKeyHex": k["passwordKey"].hex(), "wrapKeyHex": k["wrapKey"].hex(), "unlockProofHex": k["unlockProof"].hex(), "settings": {"memoryKiB": ARGON2_DEFAULT[0], "passes": ARGON2_DEFAULT[1], "lanes": ARGON2_DEFAULT[2]}})
    pw_cafe = "Caf\u00e9 au lait, Tuesday 7am!"
    rec_cafe = seal_password_wrap(pw_cafe, V_VAULT, 1, V_VK1, det("salt cafe", 32), det("pw nonce cafe", 12), FLOOR)
    k = password_keys(password_bytes(pw_cafe), rec_cafe[:PW_PREFIX_LEN])
    pw_valid.append({"name": "nfc-composed", "password": pw_cafe, "recordHex": rec_cafe.hex(), "generation": 1, "vkHex": V_VK1.hex(), "passwordKeyHex": k["passwordKey"].hex(), "wrapKeyHex": k["wrapKey"].hex(), "unlockProofHex": k["unlockProof"].hex(), "settings": {"memoryKiB": FLOOR[0], "passes": FLOOR[1], "lanes": FLOOR[2]}})
    pw_valid.append({"name": "nfc-decomposed-input-opens-the-same-record", "password": "Cafe\u0301 au lait, Tuesday 7am!", "recordHex": rec_cafe.hex(), "generation": 1, "vkHex": V_VK1.hex(), "passwordKeyHex": k["passwordKey"].hex(), "wrapKeyHex": k["wrapKey"].hex(), "unlockProofHex": k["unlockProof"].hex(), "settings": {"memoryKiB": FLOOR[0], "passes": FLOOR[1], "lanes": FLOOR[2]}, "note": "typed as e + U+0301 (as macOS may send it); NFC makes it the record's U+00E9"})
    pw_zh = "我每朝七點半返學校教經濟科"
    rec_zh = seal_password_wrap(pw_zh, V_VAULT, 2, V_VK2, det("salt zh", 32), det("pw nonce zh", 12), FLOOR)
    k = password_keys(password_bytes(pw_zh), rec_zh[:PW_PREFIX_LEN])
    pw_valid.append({"name": "chinese-passphrase-generation-2", "password": pw_zh, "recordHex": rec_zh.hex(), "generation": 2, "vkHex": V_VK2.hex(), "passwordKeyHex": k["passwordKey"].hex(), "wrapKeyHex": k["wrapKey"].hex(), "unlockProofHex": k["unlockProof"].hex(), "settings": {"memoryKiB": FLOOR[0], "passes": FLOOR[1], "lanes": FLOOR[2]}})

    def pwbad(name, rec, password, expect, why, min_gen=1, vault=V_VAULT):
        pw_bad.append({"name": name, "recordHex": rec.hex(), "password": password, "expectVaultIdHex": vault.hex(), "minGeneration": min_gen, "expectError": expect, "why": why})

    def with_settings(rec, m, t, p):
        return rec[:28] + u32(m) + u32(t) + u32(p) + rec[40:]

    pwbad("wrong-password", rec_floor, "correct horse battery staple 2025", "wrong_password", "one character different")
    pwbad("case-changed", rec_floor, "Correct horse battery staple 2026", "wrong_password", "case is kept, never folded")
    pwbad("trailing-space", rec_floor, pw + " ", "wrong_password", "nothing is trimmed")
    pwbad("downgrade-memory-32MiB", with_settings(rec_floor, 32 * 1024, 3, 4), pw, "weak_kdf_settings", "refused before running Argon2id: below the 64 MiB floor")
    pwbad("downgrade-passes-2", with_settings(rec_floor, FLOOR[0], 2, 4), pw, "weak_kdf_settings", "refused before running Argon2id: below 3 passes")
    pwbad("downgrade-owasp-19MiB-2", with_settings(rec_floor, 19 * 1024, 2, 1), pw, "weak_kdf_settings", "OWASP's floor is not esv1's floor")
    pwbad("settings-raised-by-server", with_settings(rec_floor, 128 * 1024, 3, 4), pw, "wrong_password", "stronger settings than the wrap was made with: a different key, so it looks like a wrong password (no oracle)")
    pwbad("lanes-changed", with_settings(rec_floor, FLOOR[0], 3, 1), pw, "wrong_password", "lanes are part of the key derivation")
    pwbad("lanes-0", with_settings(rec_floor, FLOOR[0], 3, 0), pw, "kdf_settings_out_of_range", "RFC 9106 lanes start at 1")
    pwbad("memory-2GiB", with_settings(rec_floor, 2 * 1024 * 1024, 3, 4), pw, "kdf_settings_out_of_range", "above the 1 GiB ceiling: a server must not make a computer allocate without limit")
    pwbad("passes-17", with_settings(rec_floor, FLOOR[0], 17, 4), pw, "kdf_settings_out_of_range", "above the 16-pass ceiling")
    pwbad("salt-flipped", rec_floor[:40] + bytes([rec_floor[40] ^ 1]) + rec_floor[41:], pw, "wrong_password", "different salt, different key")
    pwbad("commit-flipped", rec_floor[:72] + bytes([rec_floor[72] ^ 1]) + rec_floor[73:], pw, "wrong_password", "the commitment is what says 'wrong password'")
    pwbad("nonce-flipped", rec_floor[:104] + bytes([rec_floor[104] ^ 1]) + rec_floor[105:], pw, "auth_failed", "right password, damaged record")
    pwbad("ciphertext-flipped", rec_floor[:120] + bytes([rec_floor[120] ^ 1]) + rec_floor[121:], pw, "auth_failed", "right password, damaged record")
    pwbad("generation-field-changed", rec_floor[:27] + b"\x02" + rec_floor[28:], pw, "wrong_password", "generation is bound into the key derivation")
    pwbad("old-generation", rec_floor, pw, "old_generation", "a set-up computer whose minimum generation is 2 is shown a generation-1 wrap", min_gen=2)
    pwbad("other-vault", rec_floor, pw, "wrong_vault", "a wrap from another vault", vault=det("other vault", 16))
    pwbad("vault-id-rewritten", rec_floor[:8] + det("other vault", 16) + rec_floor[24:], pw, "wrong_password", "the record claims the expected vault but was made for another: bound into the key", vault=det("other vault", 16))
    pwbad("trailing-byte", rec_floor + b"\x00", pw, "bad_record", "records have one fixed length")
    pwbad("short-record", rec_floor[:100], pw, "bad_record", "records have one fixed length")
    pwbad("kdf-id-2", rec_floor[:5] + b"\x02" + rec_floor[6:], pw, "bad_record", "only Argon2id (1) exists")
    pwbad("reserved-nonzero", rec_floor[:7] + b"\x01" + rec_floor[8:], pw, "bad_record", "reserved bytes must be zero")
    pwbad("newer-version", rec_floor[:4] + b"\x02" + rec_floor[5:], pw, "newer_version", "a newer build's record")
    pwbad("code-wrap-given-as-password-wrap", seal_code_wrap(encode_code(det("code secret", 16)), V_VAULT, 1, V_VK1, det("code nonce", 12)), pw, "bad_magic", "record types never stand in for each other")
    lone = {"name": "lone-surrogate", "recordHex": rec_floor.hex(), "passwordUtf16Hex": "d800", "expectVaultIdHex": V_VAULT.hex(), "minGeneration": 1, "expectError": "bad_password_text", "why": "not valid Unicode: refused, never replaced with U+FFFD"}
    pw_bad.append(lone)
    pwbad("password-1025-bytes", rec_floor, "a" * 1025, "bad_password_text", "longer than 1024 bytes after NFC")
    pwbad("empty-password", rec_floor, "", "bad_password_text", "empty")
    rules = [
        {"password": "fourteen chars", "result": "too_short"},
        {"password": "fifteen chars!!", "result": "ok"},
        {"password": "經濟科密碼十四個中文字字字字", "result": "too_short"},
        {"password": "經濟科密碼十五個中文字字字字字", "result": "ok"},
        {"password": "Cafe\u0301 Cafe\u0301 1234", "result": "too_short", "note": "16 code points as typed, 14 after NFC: NFC first, then count"},
        {"password": "\U0001F469\u200d\U0001F3EB teach econ!!!", "result": "ok", "note": "each code point counts once (NIST SP 800-63B-4): the ZWJ emoji is 3"},
    ]
    files["password-wrap.json"] = {
        **common,
        "description": "Cloud storage password wrap records (spec § 4). 'valid' must open to vkHex and give the listed intermediate keys; sealing again with the same salt and nonce must reproduce recordHex. 'mustFail' must fail with expectError, in the spec's check order. 'newPasswordRule' applies only when a password is set or changed, never on unlock.",
        "valid": pw_valid,
        "mustFail": pw_bad,
        "newPasswordRule": rules,
    }

    # --- backup-code.json
    secret = det("code secret", 16)
    code = encode_code(secret)
    rec_code = seal_code_wrap(code, V_VAULT, 1, V_VK1, det("code nonce", 12))
    qk = code_keys(secret, rec_code[:CODE_PREFIX_LEN])
    secret2 = det("code secret 2", 16)
    code2 = encode_code(secret2)
    edge = [bytes(16), b"\xff" * 16, bytes(15) + b"\x01"]
    raw = code.replace("-", "")

    def bump(ch):
        return CROCKFORD[(CROCKFORD.index(ch) + 1) % 32]

    typo = raw[:5] + bump(raw[5]) + raw[6:]
    swapped = raw[:9] + raw[10] + raw[9] + raw[11:] if raw[9] != raw[10] else raw[:11] + raw[12] + raw[11] + raw[13:]
    big_n = (8 << 125) | int.from_bytes(secret, "big")
    big_digits = [(big_n >> (5 * (25 - i))) & 31 for i in range(26)]
    c = big_n % CODE_CHECK_MOD
    noncanon = "".join(CROCKFORD[d] for d in big_digits + [c >> 5, c & 31])
    # A valid code whose secret differs: passes parsing, fails the commitment.
    lenient = code.lower().replace("-", " ")
    lenient_sub = raw.replace("0", "O").replace("1", "L")
    files["backup-code.json"] = {
        **common,
        "description": "Backup code text format and code wrap records (spec § 5). A code is 16 random bytes as 26 Crockford base32 digits (first digit 0-7) plus 2 check digits = n mod 1021, printed in 7 groups of 4.",
        "encode": [{"secretHex": s.hex(), "code": encode_code(s)} for s in [secret, secret2, *edge]],
        "decodeOk": [
            {"input": code, "secretHex": secret.hex()},
            {"input": lenient, "secretHex": secret.hex(), "note": "lower case and spaces"},
            {"input": lenient_sub, "secretHex": secret.hex(), "note": "O for 0 and L for 1, Crockford's own decoding"},
        ],
        "decodeFail": [
            {"input": typo, "expectError": "bad_code_check", "why": "one character mistyped"},
            {"input": swapped, "expectError": "bad_code_check", "why": "two neighbouring characters swapped"},
            {"input": raw[:-1], "expectError": "bad_code_format", "why": "27 characters"},
            {"input": raw + "0", "expectError": "bad_code_format", "why": "29 characters"},
            {"input": "U" + raw[1:], "expectError": "bad_code_format", "why": "U is not in the alphabet"},
            {"input": raw[:3] + "*" + raw[4:], "expectError": "bad_code_format", "why": "Crockford's check symbols are not used"},
            {"input": noncanon, "expectError": "noncanonical_code", "why": "first digit 8: more than 128 bits; refused rather than masked"},
            {"input": "\uff17" + raw[1:], "expectError": "bad_code_format", "why": "a full-width digit (Chinese input method): refused before any case mapping, never folded"},
        ],
        "valid": [{"code": code, "recordHex": rec_code.hex(), "generation": 1, "vkHex": V_VK1.hex(), "wrapKeyHex": qk["wrapKey"].hex(), "unlockProofHex": qk["unlockProof"].hex()}],
        "mustFail": [
            {"name": "wrong-code", "code": code2, "recordHex": rec_code.hex(), "expectVaultIdHex": V_VAULT.hex(), "minGeneration": 1, "expectError": "wrong_code", "why": "a well-formed code that is not this vault's"},
            {"name": "mistyped-code", "code": typo, "recordHex": rec_code.hex(), "expectVaultIdHex": V_VAULT.hex(), "minGeneration": 1, "expectError": "bad_code_check", "why": "caught by the check digits before the record is touched"},
            {"name": "noncanonical-code", "code": noncanon, "recordHex": rec_code.hex(), "expectVaultIdHex": V_VAULT.hex(), "minGeneration": 1, "expectError": "noncanonical_code", "why": "never masked down to 128 bits"},
            {"name": "ciphertext-flipped", "code": code, "recordHex": (rec_code[:80] + bytes([rec_code[80] ^ 1]) + rec_code[81:]).hex(), "expectVaultIdHex": V_VAULT.hex(), "minGeneration": 1, "expectError": "auth_failed", "why": "right code, damaged record"},
            {"name": "generation-field-changed", "code": code, "recordHex": (rec_code[:27] + b"\x02" + rec_code[28:]).hex(), "expectVaultIdHex": V_VAULT.hex(), "minGeneration": 1, "expectError": "wrong_code", "why": "generation is bound into the key derivation"},
            {"name": "old-generation", "code": code, "recordHex": rec_code.hex(), "expectVaultIdHex": V_VAULT.hex(), "minGeneration": 2, "expectError": "old_generation", "why": "below this computer's minimum"},
            {"name": "password-wrap-given-as-code-wrap", "code": code, "recordHex": rec_floor.hex(), "expectVaultIdHex": V_VAULT.hex(), "minGeneration": 1, "expectError": "bad_magic", "why": "record types never stand in for each other"},
            {"name": "trailing-byte", "code": code, "recordHex": (rec_code + b"\x00").hex(), "expectVaultIdHex": V_VAULT.hex(), "minGeneration": 1, "expectError": "bad_record", "why": "records have one fixed length"},
        ],
    }

    # --- device-names.json
    nm = seal_device_name(V_VK1, V_VAULT, 1, V_DEV_A, "Staff room PC 教員室", det("name nonce", 12))
    files["device-names.json"] = {
        **common,
        "description": "Encrypted computer names (spec § 7).",
        "valid": [{"deviceIdHex": V_DEV_A.hex(), "name": "Staff room PC 教員室", "recordHex": nm.hex()}],
        "mustFail": [
            {"name": "other-device", "deviceIdHex": V_DEV_B.hex(), "recordHex": nm.hex(), "expectError": "wrong_object", "why": "a name moved to another computer's row"},
            {"name": "device-id-rewritten", "deviceIdHex": V_DEV_B.hex(), "recordHex": (nm[:28] + V_DEV_B + nm[44:]).hex(), "expectError": "commit_mismatch", "why": "bound to the device id"},
            {"name": "flipped", "deviceIdHex": V_DEV_A.hex(), "recordHex": (nm[:-1] + bytes([nm[-1] ^ 1])).hex(), "expectError": "auth_failed", "why": "damaged"},
        ],
    }

    # --- index.json: index objects and the reader's acceptance rules.
    ioid = object_id(V_VK1, V_VAULT, 1, KIND_INDEX, "")
    ioid2 = object_id(V_VK2, V_VAULT, 2, KIND_INDEX, "")
    idk, idk2 = det("dk index", 32), det("dk index gen2", 32)
    pwh = sha256(rec_floor).hex()
    a, b_, c_ = V_DEV_A.hex(), V_DEV_B.hex(), V_DEV_C.hex()

    def entry(k, doc_obj, deleted=False, gen=1):
        vk = V_VK1 if gen == 1 else V_VK2
        return {"key": k, "objectId": object_id(vk, V_VAULT, gen, KIND_DOC, k).hex(), "sha256": sha256(doc_obj).hex(), "size": len(doc_obj), "deleted": deleted, "title": "Vector paper"}

    def index_obj(name, rev, prev, writer, devices, entries, min_gen=1, extra=None, gen=1, raw=None):
        body = {"format": INDEX_FORMAT, "version": INDEX_VERSION, "vaultId": V_VAULT.hex(), "generation": gen, "minGeneration": min_gen, "revision": rev, "prev": prev, "writer": writer, "devices": {d: {"revision": v} for d, v in devices.items()}, "passwordWrap": pwh, "codeWrap": sha256(rec_code).hex(), "entries": entries}
        if extra:
            body.update(extra)
        text = index_json(body)
        if raw:
            text = raw(text)
        vk, oid, k = (V_VK1, ioid, idk) if gen == 1 else (V_VK2, ioid2, idk2)
        return seal_object(vk, V_VAULT, gen, KIND_INDEX, oid, k, det("upload index " + name, 32), text, dk_wrap_nonce=det("dk wrap index g%d" % gen, 12)), body

    e1 = entry(key, small)
    i1, j1 = index_obj("r1", 1, None, a, {a: 1}, [e1])
    i2, j2 = index_obj("r2", 2, sha256(i1).hex(), b_, {a: 1, b_: 2}, [entry(key, second)], extra={"futureField": {"kept": True}})
    i3, j3 = index_obj("r3", 3, sha256(i2).hex(), a, {a: 3, b_: 2}, [entry(key, second), entry("trash/old.worksheet.json", small, deleted=True)], extra={"futureField": {"kept": True}})
    # A fork: another revision 3 written by B on top of r2 that A never saw.
    i3f, _ = index_obj("r3-fork", 3, sha256(i2).hex(), b_, {a: 1, b_: 3}, [entry(key, second)])
    # Revision 4 on top of the fork (drops A's commit 3).
    i4f, _ = index_obj("r4-fork", 4, sha256(i3f).hex(), b_, {a: 1, b_: 4}, [entry(key, second)])
    # Revision 4 whose prev doesn't match r3.
    i4x, _ = index_obj("r4-badprev", 4, sha256(i1).hex(), b_, {a: 3, b_: 4}, [entry(key, second)])
    i4, _ = index_obj("r4", 4, sha256(i3).hex(), b_, {a: 3, b_: 4}, [entry(key, second)])
    # A full key change by B: revision 5 is the first generation-2 index, chained to r4.
    k5, _ = index_obj("k5", 5, sha256(i4).hex(), b_, {a: 3, b_: 5}, [entry(key, g2, gen=2)], min_gen=2, gen=2)
    k6, _ = index_obj("k6", 6, sha256(k5).hex(), b_, {a: 3, b_: 6}, [entry(key, g2, gen=2)], min_gen=2, gen=2)
    bad_entry, _ = index_obj("bad-entry", 2, sha256(i1).hex(), a, {a: 2}, [{**entry(key, small), "objectId": object_id(V_VK1, V_VAULT, 1, KIND_DOC, "other.worksheet.json").hex()}])
    newer, _ = index_obj("newer", 2, sha256(i1).hex(), a, {a: 2}, [], extra={"version": 2})
    genmis, _ = index_obj("genmis", 2, sha256(i1).hex(), a, {a: 2}, [], extra={"generation": 2})
    minlow, _ = index_obj("minlow", 2, sha256(i1).hex(), a, {a: 2}, [], extra={"minGeneration": 2, "generation": 1})
    writer_missing, _ = index_obj("writer-missing", 2, sha256(i1).hex(), a, {b_: 2}, [])
    rev2 = b'"revision":2'
    dup, _ = index_obj("dup-key", 2, sha256(i1).hex(), a, {a: 2}, [], raw=lambda t: b'{"revision":2,' + t[1:])
    flt, _ = index_obj("float", 2, sha256(i1).hex(), a, {a: 2}, [], raw=lambda t: t.replace(rev2, b'"revision":2.0'))
    expo, _ = index_obj("exponent", 2, sha256(i1).hex(), a, {a: 2}, [], raw=lambda t: t.replace(rev2, b'"revision":2e0'))
    upper, _ = index_obj("upper-hex", 2, sha256(i1).hex(), a.upper(), {a.upper(): 2}, [])
    named = [("r1", i1), ("r2", i2), ("r3", i3), ("r3-fork", i3f), ("r4-fork", i4f), ("r4-badprev", i4x), ("r4", i4), ("k5", k5), ("k6", k6), ("bad-entry", bad_entry), ("newer", newer), ("genmis", genmis), ("minlow", minlow), ("writer-missing", writer_missing), ("dup-key", dup), ("float", flt), ("exponent", expo), ("upper-hex", upper)]
    i2h, i3h = sha256(i2).hex(), sha256(i3).hex()

    def one(name, obj, expect, rev=2):
        return {"name": name, "state": {"deviceIdHex": c_}, "steps": [{"object": obj, "serverRevision": rev, "intermediates": None, "expect": expect}]}

    files["index.json"] = {
        **common,
        "description": "Index objects (kind 2) and the acceptance rules (spec § 8.4, § 8.5). Each scenario starts from 'state' and feeds 'steps' in order: the object by name, the revision the server claims, the intermediates (names, [] for none, null for 'the server says it no longer has them'), optional daysSinceLastAccept (this computer's own clock, default 0), and the outcome ('ok', 'ok:chain_gap' or an error). Reader: vk1 at generation 1 unless the scenario gives readerGeneration 2 (vk2), and previousGeneration 1 when vk1 is still kept for the chain walk. State changes only after an 'ok'.",
        "indexObjectIds": {"generation1Hex": ioid.hex(), "generation2Hex": ioid2.hex()},
        "objects": {n: b64(o) for n, o in named},
        "plaintextOfR2": j2,
        "scenarios": [
            {"name": "first-sync-then-follow", "state": {"deviceIdHex": c_}, "steps": [
                {"object": "r1", "serverRevision": 1, "intermediates": [], "expect": "ok"},
                {"object": "r3", "serverRevision": 3, "intermediates": ["r2"], "expect": "ok"},
                {"object": "r4", "serverRevision": 4, "intermediates": [], "expect": "ok"}]},
            {"name": "gap-after-a-long-absence", "state": {"deviceIdHex": c_}, "steps": [
                {"object": "r1", "serverRevision": 1, "intermediates": [], "expect": "ok"},
                {"object": "r4", "serverRevision": 4, "intermediates": None, "daysSinceLastAccept": 40, "expect": "ok:chain_gap"}]},
            {"name": "server-claims-history-pruned-too-soon", "state": {"deviceIdHex": c_}, "steps": [
                {"object": "r1", "serverRevision": 1, "intermediates": [], "expect": "ok"},
                {"object": "r4", "serverRevision": 4, "intermediates": None, "daysSinceLastAccept": 3, "expect": "index_chain_break", "note": "Mentor keeps 30 days of index revisions: after 3 days it must still have them"}]},
            {"name": "rollback", "state": {"deviceIdHex": c_}, "steps": [
                {"object": "r1", "serverRevision": 1, "intermediates": [], "expect": "ok"},
                {"object": "r2", "serverRevision": 2, "intermediates": [], "expect": "ok"},
                {"object": "r1", "serverRevision": 1, "intermediates": [], "expect": "index_rollback"}]},
            {"name": "same-revision-same-object-is-fine", "state": {"deviceIdHex": c_}, "steps": [
                {"object": "r1", "serverRevision": 1, "intermediates": [], "expect": "ok"},
                {"object": "r1", "serverRevision": 1, "intermediates": [], "expect": "ok"}]},
            {"name": "fork-same-revision", "state": {"deviceIdHex": c_}, "steps": [
                {"object": "r1", "serverRevision": 1, "intermediates": [], "expect": "ok"},
                {"object": "r3", "serverRevision": 3, "intermediates": ["r2"], "expect": "ok"},
                {"object": "r3-fork", "serverRevision": 3, "intermediates": [], "expect": "index_fork"}]},
            {"name": "fork-hides-my-commit", "state": {"deviceIdHex": a, "myLastCommit": 3}, "steps": [
                {"object": "r2", "serverRevision": 2, "intermediates": [], "expect": "index_own_commit_missing", "note": "A committed revision 3 and is now shown r2, which doesn't include it"}]},
            {"name": "crash-recovery-matches-pending-commit", "state": {"deviceIdHex": a, "revision": 2, "sha256Hex": i2h, "myLastCommit": 1, "pending": [3, i3h]}, "steps": [
                {"object": "r3", "serverRevision": 3, "intermediates": [], "expect": "ok", "note": "A crashed after its swap to revision 3 landed, before saving its state; it had saved the pending commit first"}]},
            {"name": "foreign-writer-with-my-device-id", "state": {"deviceIdHex": a, "revision": 2, "sha256Hex": i2h, "myLastCommit": 1}, "steps": [
                {"object": "r3", "serverRevision": 3, "intermediates": [], "expect": "index_foreign_writer", "note": "a commit under A's id that A never recorded: a cloned computer, or a former key holder"}]},
            {"name": "foreign-writer-pending-hash-differs", "state": {"deviceIdHex": a, "revision": 2, "sha256Hex": i2h, "myLastCommit": 1, "pending": [3, sha256(i3f).hex()]}, "steps": [
                {"object": "r3", "serverRevision": 3, "intermediates": [], "expect": "index_foreign_writer"}]},
            {"name": "fork-later-noticed", "state": {"deviceIdHex": c_}, "steps": [
                {"object": "r3", "serverRevision": 3, "intermediates": [], "expect": "ok", "note": "C first sees A's revision 3"},
                {"object": "r4-fork", "serverRevision": 4, "intermediates": [], "expect": "index_chain_break", "note": "r4-fork's prev is r3-fork, not r3"}]},
            {"name": "one-ahead-needs-no-intermediates-but-must-chain", "state": {"deviceIdHex": c_}, "steps": [
                {"object": "r3", "serverRevision": 3, "intermediates": [], "expect": "ok"},
                {"object": "r4-fork", "serverRevision": 4, "intermediates": None, "expect": "index_chain_break"}]},
            {"name": "device-regression-across-a-gap", "state": {"deviceIdHex": c_, "revision": 1, "sha256Hex": sha256(i1).hex(), "maxSeen": {a: 3, b_: 2}}, "steps": [
                {"object": "r4-fork", "serverRevision": 4, "intermediates": None, "daysSinceLastAccept": 40, "expect": "index_device_regression", "note": "this computer once saw A at revision 3; r4-fork says A's last commit is 1"}]},
            {"name": "chain-break", "state": {"deviceIdHex": c_}, "steps": [
                {"object": "r1", "serverRevision": 1, "intermediates": [], "expect": "ok"},
                {"object": "r3", "serverRevision": 3, "intermediates": ["r2"], "expect": "ok"},
                {"object": "r4-badprev", "serverRevision": 4, "intermediates": [], "expect": "index_chain_break"}]},
            {"name": "wrong-intermediates", "state": {"deviceIdHex": c_}, "steps": [
                {"object": "r1", "serverRevision": 1, "intermediates": [], "expect": "ok"},
                {"object": "r4", "serverRevision": 4, "intermediates": ["r2", "r3-fork"], "expect": "index_chain_break"}]},
            {"name": "missing-intermediates-list-too-short", "state": {"deviceIdHex": c_}, "steps": [
                {"object": "r1", "serverRevision": 1, "intermediates": [], "expect": "ok"},
                {"object": "r4", "serverRevision": 4, "intermediates": ["r2"], "expect": "index_chain_break"}]},
            {"name": "chain-across-a-key-change", "readerGeneration": 2, "previousGeneration": 1, "state": {"deviceIdHex": c_, "revision": 3, "sha256Hex": i3h}, "steps": [
                {"object": "k6", "serverRevision": 6, "intermediates": ["r4", "k5"], "expect": "ok", "note": "r4 is generation 1, opened with the kept old VK only for this walk"}]},
            {"name": "chain-across-a-key-change-without-the-old-key", "readerGeneration": 2, "state": {"deviceIdHex": c_, "revision": 3, "sha256Hex": i3h}, "steps": [
                {"object": "k6", "serverRevision": 6, "intermediates": ["r4", "k5"], "expect": "ok:chain_gap"}]},
            {"name": "old-generation-index-after-a-key-change", "readerGeneration": 2, "state": {"deviceIdHex": c_, "revision": 6, "sha256Hex": sha256(k6).hex(), "minGeneration": 2}, "steps": [
                {"object": "r4", "serverRevision": 4, "intermediates": None, "expect": "wrong_object", "note": "a generation-1 index served to a computer that has moved to generation 2: object ids come from VK, so step 8 refuses it before step 9 would"}]},
            {"name": "server-mislabels-revision", "state": {"deviceIdHex": c_}, "steps": [
                {"object": "r2", "serverRevision": 5, "intermediates": None, "expect": "index_server_revision_mismatch"}]},
            one("entry-object-id-wrong", "bad-entry", "index_bad_entry"),
            one("newer-index-format", "newer", "index_newer_format"),
            one("generation-disagrees-with-header", "genmis", "index_generation_mismatch"),
            one("min-generation-above-generation", "minlow", "index_generation_mismatch"),
            one("writer-not-in-devices", "writer-missing", "index_bad"),
            one("duplicate-json-key", "dup-key", "index_bad"),
            one("float-revision", "float", "index_bad"),
            one("exponent-revision", "exponent", "index_bad"),
            one("upper-case-hex-device-id", "upper-hex", "index_bad"),
        ],
    }
    return files


# --- verify -------------------------------------------------------------------------------


def _reader(v: dict | None) -> Reader:
    v = v or {}
    g = v.get("generation", 1)
    return Reader(V_VAULT, g, V_VK1 if g == 1 else V_VK2, v.get("minGeneration", 1))


def _expect_fail(fn, code: str, name: str) -> None:
    try:
        fn()
    except Esv1Error as e:
        if e.code != code:
            raise AssertionError(f"{name}: expected {code}, got {e.code}") from None
        return
    raise AssertionError(f"{name}: expected {code}, but it succeeded")


def verify(dirpath: Path) -> int:
    count = 0
    files = {p.name: json.loads(p.read_text("utf-8")) for p in sorted(dirpath.glob("*.json"))}
    expected = gen_vectors()
    for name, data in expected.items():
        if files.get(name) != json.loads(json.dumps(data)):
            raise AssertionError(f"{name}: the frozen file differs from what this implementation generates")

    p = files["primitives.json"]
    for c in p["kdf"]:
        assert kdf(bytes.fromhex(c["ikmHex"]), c["label"], bytes.fromhex(c["contextHex"])).hex() == c["outputHex"]
        count += 1
    for c in p["objectIds"]:
        vk = V_VK1 if c["generation"] == 1 else V_VK2
        assert object_id(vk, V_VAULT, c["generation"], c["kind"], c["key"]).hex() == c["objectIdHex"]
        count += 1
    for c in p["padme"]:
        assert padme(c["length"]) == c["padme"]
        count += 1
    for k in p["badKeys"]:
        _expect_fail(lambda k=k: key_bytes(k), "bad_key", repr(k))
        count += 1

    o = files["objects.json"]
    bases = {}
    for v in o["valid"]:
        r = _reader(v.get("reader"))
        obj = unb64(v["objectB64"])
        bases[v["name"]] = obj
        assert sha256(obj).hex() == v["objectSha256Hex"]
        assert open_object(r, obj, v["kind"], bytes.fromhex(v["objectIdHex"])) == unb64(v["documentB64"]), v["name"]
        count += 1
    for v in o["mustFail"]:
        obj = apply_edits(bases[v["base"]], v["edit"])
        assert sha256(obj).hex() == v["resultSha256Hex"], v["name"]
        r = _reader(v.get("reader"))
        if v["expectKey"] == "__header__":
            oid = obj[24:56]
        else:
            oid = object_id(r.vk, V_VAULT, r.gen, v["expectKind"], v["expectKey"])
        _expect_fail(lambda: open_object(r, obj, v["expectKind"], oid), v["expectError"], v["name"])
        count += 1
    for v in o["mustFailWhole"]:
        r = _reader(v.get("reader"))
        oid = object_id(r.vk, V_VAULT, r.gen, v["expectKind"], v["expectKey"])
        _expect_fail(lambda: open_object(r, unb64(v["objectB64"]), v["expectKind"], oid), v["expectError"], v["name"])
        count += 1

    w = files["password-wrap.json"]
    for v in w["valid"]:
        rec = bytes.fromhex(v["recordHex"])
        gen, vk = open_password_wrap(rec, v["password"], V_VAULT)
        assert gen == v["generation"] and vk.hex() == v["vkHex"], v["name"]
        k = password_keys(password_bytes(v["password"]), rec[:PW_PREFIX_LEN])
        assert k["passwordKey"].hex() == v["passwordKeyHex"] and k["unlockProof"].hex() == v["unlockProofHex"] and k["wrapKey"].hex() == v["wrapKeyHex"]
        count += 1
    for v in w["mustFail"]:
        pw = v["password"] if "password" in v else bytes.fromhex(v["passwordUtf16Hex"]).decode("utf-16-be", "surrogatepass")
        _expect_fail(lambda: open_password_wrap(bytes.fromhex(v["recordHex"]), pw, bytes.fromhex(v["expectVaultIdHex"]), v["minGeneration"]), v["expectError"], v["name"])
        count += 1
    for v in w["newPasswordRule"]:
        assert new_password_rule(v["password"]) == v["result"], v
        count += 1

    c = files["backup-code.json"]
    for v in c["encode"]:
        assert encode_code(bytes.fromhex(v["secretHex"])) == v["code"]
        assert decode_code(v["code"]).hex() == v["secretHex"]
        count += 1
    for v in c["decodeOk"]:
        assert decode_code(v["input"]).hex() == v["secretHex"]
        count += 1
    for v in c["decodeFail"]:
        _expect_fail(lambda: decode_code(v["input"]), v["expectError"], v["input"])
        count += 1
    for v in c["valid"]:
        gen, vk = open_code_wrap(bytes.fromhex(v["recordHex"]), v["code"], V_VAULT)
        assert vk.hex() == v["vkHex"] and gen == v["generation"]
        count += 1
    for v in c["mustFail"]:
        _expect_fail(lambda: open_code_wrap(bytes.fromhex(v["recordHex"]), v["code"], bytes.fromhex(v["expectVaultIdHex"]), v["minGeneration"]), v["expectError"], v["name"])
        count += 1

    d = files["device-names.json"]
    r1 = Reader(V_VAULT, 1, V_VK1)
    for v in d["valid"]:
        assert open_device_name(r1, bytes.fromhex(v["recordHex"]), bytes.fromhex(v["deviceIdHex"])) == v["name"]
        count += 1
    for v in d["mustFail"]:
        _expect_fail(lambda: open_device_name(r1, bytes.fromhex(v["recordHex"]), bytes.fromhex(v["deviceIdHex"])), v["expectError"], v["name"])
        count += 1

    ix = files["index.json"]
    objs = {n: unb64(s) for n, s in ix["objects"].items()}
    for sc in ix["scenarios"]:
        s0 = sc["state"]
        rd = Reader(V_VAULT, 2, V_VK2, 2) if sc.get("readerGeneration") == 2 else Reader(V_VAULT, 1, V_VK1)
        prev = Reader(V_VAULT, 1, V_VK1) if sc.get("previousGeneration") == 1 else None
        st = IndexState(s0["deviceIdHex"], s0.get("revision", 0), s0.get("sha256Hex"), s0.get("minGeneration", 1), s0.get("myLastCommit", 0), dict(s0.get("maxSeen", {})), tuple(s0["pending"]) if s0.get("pending") else None)
        for step in sc["steps"]:
            inter = None if step["intermediates"] is None else [objs[n] for n in step["intermediates"]]
            try:
                _, notes = accept_index(rd, st, objs[step["object"]], step["serverRevision"], inter, step.get("daysSinceLastAccept", 0), prev)
                got = "ok" + "".join(":" + n for n in notes)
            except Esv1Error as e:
                got = e.code
            assert got == step["expect"], f"{sc['name']}/{step['object']}: expected {step['expect']}, got {got}"
            count += 1
    return count


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("selftest")
    g = sub.add_parser("generate")
    g.add_argument("dir", type=Path)
    v = sub.add_parser("verify")
    v.add_argument("dir", type=Path)
    a = ap.parse_args()
    if a.cmd == "selftest":
        selftest()
    elif a.cmd == "generate":
        a.dir.mkdir(parents=True, exist_ok=True)
        files = gen_vectors()
        existing = [n for n in files if (a.dir / n).exists()]
        if existing:
            print(f"refusing: frozen vector files exist ({', '.join(existing)})", file=sys.stderr)
            return 1
        for n, data in files.items():
            (a.dir / n).write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", "utf-8")
        print(f"wrote {len(files)} files to {a.dir}")
    elif a.cmd == "verify":
        selftest()
        n = verify(a.dir)
        print(f"verify ok: {n} vector checks in {a.dir}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
