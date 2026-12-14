#!/usr/bin/env python3
"""vault-decrypt.py: an independent decrypter for the esv1 encrypted-cloud format.

What it is
    A decrypter (not a sealer) for format `esv1`, as written in docs/design/encrypted-cloud.md.
    It opens objects (spec 6.5), password wraps (4.1, 4.5), backup codes and code wraps (5.2, 5.4),
    computer names (7), key names (3.4), the strict index JSON and its checks (8.2, 8.4), and the
    rollback / fork / chain-walk rules for accepting an index (8.5), and (added 2026-12-12) the pairing
    of 11.4 for both sides: PairNew (the new computer) and PairApprover (the approver): ECDH on P-256,
    commit then reveal, the two 6-digit codes, the ESPB bundle and its sealed box, the 11.4.1 public-key
    checks done here by hand, the 11.4.4 checks in the listed order. `verify` also checks pairing.json
    and the 355 Wycheproof ECDH tests; `selftest` adds the 11.4.4 rules no vector exercises. Errors are the spec's codes (9),
    reported in the spec's order. Sealing exists only as clearly marked TEST-ONLY helpers used by
    `verify`, to prove that valid vectors re-seal byte for byte.

Provenance
    Written from the spec and the frozen vectors in vectors/esv1/ alone, 2026-12-10, task k-0814.
    It was written without reading scripts/esv1_reference.py or any other implementation.
    The pairing (11.4) was added the same way: written from the spec and the vectors alone, 2026-12-12,
    task k-0864, without reading scripts/esv1_reference.py, src-tauri/ or src/ (any implementation).

How to run (always with -I)
    /root/.venvs/esv1/bin/python -I scripts/vault-decrypt.py selftest
    /root/.venvs/esv1/bin/python -I scripts/vault-decrypt.py verify vectors/esv1
    /root/.venvs/esv1/bin/python -I scripts/vault-decrypt.py unlock --record espw.bin --vault-id HEX
            [--min-generation N] [--code] [--print-vk]
        asks for the Cloud storage password (or, with --code, the backup code against an ESCW record)
        with getpass. The password is never a command-line argument. Prints the generation and "ok";
        prints the vault key only with --print-vk.
    /root/.venvs/esv1/bin/python -I scripts/vault-decrypt.py open
            (--vk-hex HEX | --vk-file FILE) --vault-id HEX --generation N --kind paper|index
            [--key NAME] [--min-generation N] OBJECT -o OUT
        opens one object (a paper needs --key, the sync key name; the index does not) and writes the
        document. Exit status 1 and an error code on stderr when anything is wrong.

Libraries
    Python standard library; cryptography 51.x (AES-256-GCM; ECDH and public-key derivation on P-256,
    the point checks themselves are done here; HKDF only as a cross-check in selftest);
    argon2-cffi 25.x (argon2.low_level: Argon2id, version 0x13, the reference C code).
    HKDF and HMAC are done with hmac/hashlib from the standard library.
"""

import argparse
import base64
import getpass
import hashlib
import hmac
import json
import math
import os
import re
import sys
import time
import unicodedata

from argon2.low_level import Type, hash_secret_raw
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM


# ---------------------------------------------------------------- errors

class EsvError(Exception):
    """An esv1 refusal. `code` is one of the spec's section 9 codes."""

    def __init__(self, code, detail=""):
        super().__init__(code + (": " + detail if detail else ""))
        self.code = code


def fail(code, detail=""):
    raise EsvError(code, detail)


# ---------------------------------------------------------------- primitives (2.1 - 2.3)

def u8(n):
    return n.to_bytes(1, "big")


def u32(n):
    return n.to_bytes(4, "big")


def sha256(b):
    return hashlib.sha256(b).digest()


def ct_eq(a, b):
    return hmac.compare_digest(bytes(a), bytes(b))


def hkdf_extract(salt, ikm):
    return hmac.new(salt, ikm, hashlib.sha256).digest()


def hkdf_expand(prk, info, length):
    out, t, i = b"", b"", 1
    while len(out) < length:
        t = hmac.new(prk, t + info + bytes([i]), hashlib.sha256).digest()
        out += t
        i += 1
    return out[:length]


def kdf(ikm, label, context=b"", length=32):
    """esv1 KDF (2.3): HKDF-SHA-256, salt = 32 zero bytes, info = "esv1 " || label || 0x00 || context."""
    prk = hkdf_extract(b"\x00" * 32, ikm)
    return hkdf_expand(prk, b"esv1 " + label.encode("ascii") + b"\x00" + context, length)


def argon2id(password, salt, m_kib, t, p, out_len=32):
    return hash_secret_raw(secret=password, salt=salt, time_cost=t, memory_cost=m_kib,
                           parallelism=p, hash_len=out_len, type=Type.ID, version=19)


def gcm_open(key, iv, ct_and_tag, aad):
    try:
        return AESGCM(key).decrypt(iv, ct_and_tag, aad)
    except InvalidTag:
        fail("auth_failed")


# ---------------------------------------------------------------- key names, object ids (3.4)

MAX_KEY_BYTES = 1024


def check_key_name(key):
    if not isinstance(key, str):
        fail("bad_key", "not text")
    try:
        raw = key.encode("utf-8")
    except UnicodeEncodeError:
        fail("bad_key", "not valid Unicode")
    if not (1 <= len(raw) <= MAX_KEY_BYTES):
        fail("bad_key", "length")
    if "\x00" in key:
        fail("bad_key", "NUL")
    if unicodedata.normalize("NFC", key) != key:
        fail("bad_key", "not NFC")
    return raw


def id_key(vk, vault_id, gen):
    return kdf(vk, "object id", vault_id + u32(gen))


def object_id(vk, vault_id, gen, kind, key=""):
    if kind == 1:
        raw = check_key_name(key)
    elif kind == 2:
        raw = b""  # the index has an empty key name
    else:
        fail("bad_header", "kind")
    return hmac.new(id_key(vk, vault_id, gen), u8(kind) + raw, hashlib.sha256).digest()


def proof_key(vk, vault_id, gen):
    return kdf(vk, "server auth", vault_id + u32(gen))


# ---------------------------------------------------------------- Padme, caps (6.2, 6.6)

def padme(x):
    e = x.bit_length() - 1          # floor(log2 x)
    s = e.bit_length()              # floor(log2 e) + 1 for e >= 1
    z = e - s
    m = (1 << z) - 1
    return (x + m) & ~m


CHUNK = 65536
FULL = CHUNK + 16
HEADER_LEN = 216
MAX_DOC = 25 * 1024 * 1024
_MAXSTREAM = padme(8 + MAX_DOC)
MAX_BODY = _MAXSTREAM + 16 * (-(-_MAXSTREAM // CHUNK))


# ---------------------------------------------------------------- objects (6)

class Reader:
    """What a computer holds: vault id, VK per generation it may open with, local minimum generation.

    `gen`/`vk` is the current key. `prev` is an optional (gen, vk) kept read-only for the chain walk."""

    def __init__(self, vault_id, gen, vk, min_gen=1, prev=None, prev_min_gen=1):
        self.vault_id, self.gen, self.vk, self.min_gen = vault_id, gen, vk, min_gen
        self.prev, self.prev_min_gen = prev, prev_min_gen


def _generation_gate(g, min_gen, held_gen):
    """6.5 step 9 (also 7): below the minimum or below the key held -> old; above it -> unknown."""
    if g < min_gen or g < held_gen:
        fail("old_generation")
    if g > held_gen:
        fail("unknown_generation")


def open_object(data, *, vk, gen, vault_id, kind, obj_id, min_gen):
    """Open an esv1 object (6.5), in order. Returns the document bytes."""
    n = len(data)
    if n < 8:
        fail("truncated")                                               # 1
    if data[0:4] != b"ESV1":
        fail("bad_magic")                                               # 2
    if data[4] == 0:
        fail("bad_version")                                             # 3
    if data[4] > 1:
        fail("newer_version")
    if n < HEADER_LEN + 17:
        fail("truncated")                                               # 4
    if data[5] not in (1, 2) or data[6] != 16 or data[7] != 0:
        fail("bad_header")                                              # 5
    if data[5] != kind:
        fail("wrong_kind")                                              # 6
    if not ct_eq(data[8:24], vault_id):
        fail("wrong_vault")                                             # 7
    if not ct_eq(data[24:56], obj_id):
        fail("wrong_object")                                            # 8
    g = int.from_bytes(data[56:60], "big")
    _generation_gate(g, min_gen, gen)                                   # 9
    body_len = n - HEADER_LEN
    if body_len > MAX_BODY:
        fail("too_large")                                               # 10
    nchunks = -(-body_len // FULL)
    last_len = body_len - (nchunks - 1) * FULL
    if last_len < 17:
        fail("empty_last_chunk")
    P = data[0:60]
    if not ct_eq(data[60:92], kdf(vk, "dk wrap commit", P)):
        fail("commit_mismatch")                                         # 11
    dk = gcm_open(kdf(vk, "dk wrap key", P), data[92:104], data[104:152], P)
    N = data[152:184]
    if not ct_eq(data[184:216], kdf(dk, "upload commit", P + N)):
        fail("commit_mismatch")                                         # 12
    aead = AESGCM(kdf(dk, "upload key", P + N))
    aad = sha256(data[0:HEADER_LEN])
    parts = []
    for i in range(nchunks):                                            # 13
        start = HEADER_LEN + i * FULL
        chunk = data[start:start + FULL]
        iv = b"\x00\x00\x00\x00" + i.to_bytes(7, "big") + (b"\x01" if i == nchunks - 1 else b"\x00")
        try:
            parts.append(aead.decrypt(iv, chunk, aad))
        except InvalidTag:
            fail("auth_failed")
    stream = b"".join(parts)
    if len(stream) < 8:                                                 # 14
        fail("bad_length")
    L = int.from_bytes(stream[:8], "big")
    if L > len(stream) - 8:
        fail("bad_length")
    if L > MAX_DOC:
        fail("too_large")
    if len(stream) != padme(8 + L) or any(stream[8 + L:]):
        fail("bad_padding")
    return stream[8:8 + L]


# ---------------------------------------------------------------- password text, wrap (4)

def password_bytes(text):
    """4.1: NFC then UTF-8; refuse invalid Unicode, empty, over 1024 bytes."""
    try:
        text.encode("utf-8")
    except UnicodeEncodeError:
        fail("bad_password_text", "not valid Unicode")
    if text == "":
        fail("bad_password_text", "empty")
    raw = unicodedata.normalize("NFC", text).encode("utf-8")
    if len(raw) > 1024:
        fail("bad_password_text", "over 1024 bytes")
    return raw


def password_strength(text):
    """4.2, only for setting/changing: 'ok' or 'too_short' (15 code points after NFC)."""
    password_bytes(text)
    return "ok" if len(unicodedata.normalize("NFC", text)) >= 15 else "too_short"


FLOOR_M, FLOOR_T = 65536, 3
CEIL_M, CEIL_T, MIN_P, MAX_P = 1048576, 16, 1, 16
# 4.3's default for new wraps, frozen 2026-12-10 (u-q6g4). This decrypter makes no wraps; verify
# checks that the vector at the default carries it and that it obeys 4.3's rules.
DEFAULT_M, DEFAULT_T, DEFAULT_P = 262144, 3, 4


def _header_checks(rec, magic, length, version_pos=4):
    """Shared 'length < 8 / magic / version' prefix of 4.5 step 2, 5.4 step 2, 7."""
    if len(rec) < 8:
        fail("bad_record")
    if rec[0:4] != magic:
        fail("bad_magic")
    if rec[version_pos] == 0:
        fail("bad_version")
    if rec[version_pos] > 1:
        fail("newer_version")


def open_password_wrap(record, password_text, vault_id, min_gen):
    """4.5. Returns dict(generation, vk, pk, wrap_key, unlock_proof)."""
    pw = password_bytes(text=password_text)                             # 1
    _header_checks(record, b"ESPW", 164)                                # 2
    if len(record) != 164 or record[5] != 1 or record[6:8] != b"\x00\x00":
        fail("bad_record")                                              # 3
    if not ct_eq(record[8:24], vault_id):
        fail("wrong_vault")                                             # 4
    g = int.from_bytes(record[24:28], "big")
    if g < min_gen:
        fail("old_generation")                                          # 5
    m = int.from_bytes(record[28:32], "big")
    t = int.from_bytes(record[32:36], "big")
    p = int.from_bytes(record[36:40], "big")
    if m < FLOOR_M or t < FLOOR_T:
        fail("weak_kdf_settings")                                       # 6
    if m > CEIL_M or t > CEIL_T or not (MIN_P <= p <= MAX_P):
        fail("kdf_settings_out_of_range")
    Q = record[0:72]
    pk = argon2id(pw, vault_id + record[40:72], m, t, p)                # 7
    if not ct_eq(record[72:104], kdf(pk, "password wrap commit", Q)):
        fail("wrong_password")
    wrap_key = kdf(pk, "password wrap key", Q)                          # 8
    vk = gcm_open(wrap_key, record[104:116], record[116:164], Q)
    return dict(generation=g, vk=vk, pk=pk, wrap_key=wrap_key,
                unlock_proof=kdf(pk, "password unlock proof", Q))


# ---------------------------------------------------------------- backup code (5)

CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"


def read_code(text):
    """5.2: typed code -> 16-byte secret."""
    if any(ord(ch) > 127 for ch in text):
        fail("bad_code_format", "non-ASCII")
    s = "".join(ch.upper() if "a" <= ch <= "z" else ch for ch in text)
    s = s.replace("-", "").replace(" ", "")
    s = s.replace("O", "0").replace("I", "1").replace("L", "1")
    if len(s) != 28 or any(ch not in CROCKFORD for ch in s):
        fail("bad_code_format")
    digits = [CROCKFORD.index(ch) for ch in s]
    if digits[0] > 7:
        fail("noncanonical_code")
    n = 0
    for d in digits[:26]:
        n = n * 32 + d
    if (digits[26] << 5 | digits[27]) != n % 1021:
        fail("bad_code_check")
    return n.to_bytes(16, "big")


def open_code_wrap(record, code_text, vault_id, min_gen):
    """5.4. Returns dict(generation, vk, wrap_key, unlock_proof)."""
    secret = read_code(code_text)                                       # 1
    _header_checks(record, b"ESCW", 120)                                # 2
    if len(record) != 120 or record[5:8] != b"\x00\x00\x00":
        fail("bad_record")                                              # 3
    if not ct_eq(record[8:24], vault_id):
        fail("wrong_vault")                                             # 4
    g = int.from_bytes(record[24:28], "big")
    if g < min_gen:
        fail("old_generation")
    Q = record[0:28]
    if not ct_eq(record[28:60], kdf(secret, "code wrap commit", Q)):
        fail("wrong_code")                                              # 5
    wrap_key = kdf(secret, "code wrap key", Q)
    vk = gcm_open(wrap_key, record[60:72], record[72:120], Q)           # 6
    return dict(generation=g, vk=vk, wrap_key=wrap_key,
                unlock_proof=kdf(secret, "code unlock proof", Q))


# ---------------------------------------------------------------- computer names (7)

def open_device_name(record, vk, vault_id, gen, min_gen, device_id):
    """7. Returns the name (str)."""
    _header_checks(record, b"ESDN", None)
    if not (105 <= len(record) <= 360) or record[5:8] != b"\x00\x00\x00":
        fail("bad_record")
    if not ct_eq(record[8:24], vault_id):
        fail("wrong_vault")
    g = int.from_bytes(record[24:28], "big")
    _generation_gate(g, min_gen, gen)
    if not ct_eq(record[28:44], device_id):
        fail("wrong_object")
    Q = record[0:44]
    if not ct_eq(record[44:76], kdf(vk, "device name commit", Q)):
        fail("commit_mismatch")
    name = gcm_open(kdf(vk, "device name key", Q), record[76:88], record[88:], Q)
    try:
        return name.decode("utf-8")
    except UnicodeDecodeError:
        fail("bad_record", "name is not UTF-8")


# ---------------------------------------------------------------- the index (8.2, 8.4)

HEX32 = re.compile(r"[0-9a-f]{32}")
HEX64 = re.compile(r"[0-9a-f]{64}")
INT_TOKEN = re.compile(r"(0|[1-9][0-9]*)")


def _bad(detail=""):
    fail("index_bad", detail)


def _no_dups(pairs):
    d = {}
    for k, v in pairs:
        if k in d:
            _bad("duplicate key")
        d[k] = v
    return d


def _parse_int(tok):
    if INT_TOKEN.fullmatch(tok) is None or int(tok) >= 2 ** 53:
        _bad("number " + tok)
    return int(tok)


def _no_float(tok):
    _bad("non-integer number " + tok)


def _no_const(tok):
    _bad("constant " + tok)


def _check_strings(o):
    if isinstance(o, str):
        if any(0xD800 <= ord(ch) <= 0xDFFF for ch in o):
            _bad("lone surrogate")
    elif isinstance(o, dict):
        for k, v in o.items():
            _check_strings(k)
            _check_strings(v)
    elif isinstance(o, list):
        for v in o:
            _check_strings(v)


# 8.2 (amended 2026-12-10): no value nested deeper than 64 levels; the top-level value is level 0,
# a value at level 65 or deeper (scalar or not) refuses the index.
MAX_JSON_DEPTH = 64


def _check_depth(o, depth):
    if depth > MAX_JSON_DEPTH:
        _bad("nested too deep")
    if isinstance(o, dict):
        for v in o.values():
            _check_depth(v, depth + 1)
    elif isinstance(o, list):
        for v in o:
            _check_depth(v, depth + 1)


def parse_strict_json(raw):
    """8.2: UTF-8 without BOM, no duplicate keys, integer tokens only (< 2^53), valid Unicode strings."""
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        _bad("not UTF-8")
    if text.startswith("\ufeff"):
        _bad("byte-order mark")
    try:
        doc = json.loads(text, object_pairs_hook=_no_dups, parse_int=_parse_int,
                         parse_float=_no_float, parse_constant=_no_const)
        _check_strings(doc)
        _check_depth(doc, 0)
    except EsvError:
        raise
    except (ValueError, RecursionError):
        _bad("not JSON")
    return doc


def _is_int(v):
    return type(v) is int


def _is_hex(v, rx):
    return isinstance(v, str) and rx.fullmatch(v) is not None


def check_index_doc(doc, header_vault_id, header_gen, vk, vault_id):
    """8.4 steps 1-4 on an index plaintext already opened by 6.5. Returns the parsed dict."""
    if not isinstance(doc, dict):                                       # 1
        _bad("not an object")
    if doc.get("format") != "esv1-index" or not _is_int(doc.get("version")):
        _bad("format/version")
    if doc["version"] > 1:
        fail("index_newer_format")
    if doc["version"] != 1:
        _bad("version")
    # 2: required fields and types
    for f in ("vaultId", "writer", "generation", "minGeneration", "revision", "prev",
              "devices", "passwordWrap", "codeWrap", "entries"):
        if f not in doc:
            _bad("missing " + f)
    if not _is_hex(doc["vaultId"], HEX32) or not _is_hex(doc["writer"], HEX32):
        _bad("vaultId/writer")
    if not all(_is_int(doc[f]) for f in ("generation", "minGeneration", "revision")):
        _bad("integers")
    if doc["prev"] is not None and not _is_hex(doc["prev"], HEX64):
        _bad("prev")
    if not _is_hex(doc["passwordWrap"], HEX64):
        _bad("passwordWrap")
    if doc["codeWrap"] is not None and not _is_hex(doc["codeWrap"], HEX64):
        _bad("codeWrap")
    if not isinstance(doc["devices"], dict) or not isinstance(doc["entries"], list):
        _bad("devices/entries")
    for dk_, dv in doc["devices"].items():
        if not _is_hex(dk_, HEX32) or not isinstance(dv, dict) or not _is_int(dv.get("revision")):
            _bad("device entry")
        if "removed" in dv and type(dv["removed"]) is not bool:
            _bad("device removed")
    rev = doc["revision"]
    if rev < 1:
        _bad("revision < 1")
    if (doc["prev"] is None) != (rev == 1):
        _bad("prev vs revision")
    if any(dv["revision"] > rev for dv in doc["devices"].values()):
        _bad("device above revision")
    w = doc["devices"].get(doc["writer"])
    if w is None or w["revision"] != rev:
        _bad("writer not at revision")
    # 3
    if not ct_eq(bytes.fromhex(doc["vaultId"]), header_vault_id) or doc["generation"] != header_gen \
            or not (1 <= doc["minGeneration"] <= doc["generation"]):
        fail("index_generation_mismatch")
    # 4
    ik = id_key(vk, vault_id, header_gen)
    seen = set()
    for e in doc["entries"]:
        if not isinstance(e, dict):
            fail("index_bad_entry")
        key = e.get("key")
        if not isinstance(key, str):
            fail("index_bad_entry")
        try:
            raw = check_key_name(key)
        except EsvError:
            fail("index_bad_entry", "key name")
        if not _is_hex(e.get("objectId"), HEX64) or not _is_hex(e.get("sha256"), HEX64) \
                or not _is_int(e.get("size")) or type(e.get("deleted")) is not bool:
            fail("index_bad_entry")
        want = hmac.new(ik, b"\x01" + raw, hashlib.sha256).digest()
        if not ct_eq(bytes.fromhex(e["objectId"]), want):
            fail("index_bad_entry", "objectId")
        if key in seen:
            fail("index_bad_entry", "duplicate key")
        seen.add(key)
    return doc


def open_index_object(data, reader_gen, reader_vk, vault_id, min_gen):
    """6.5 for kind 2 (id from the held VK), then 8.4. Returns (doc, header generation)."""
    oid = object_id(reader_vk, vault_id, reader_gen, 2)
    raw = open_object(data, vk=reader_vk, gen=reader_gen, vault_id=vault_id, kind=2,
                      obj_id=oid, min_gen=min_gen)
    g = int.from_bytes(data[56:60], "big")
    doc = check_index_doc(parse_strict_json(raw), vault_id, g, reader_vk, vault_id)
    return doc, g


# ---------------------------------------------------------------- accepting an index (8.5)

class IndexState:
    """Per-vault local state (8.5 / 8.7). All fields empty for a computer with no state."""

    def __init__(self, device_id, revision=None, sha256=None, my_last_commit=0, max_seen=None,
                 min_generation=1, pending=None, last_generation=None):
        self.device_id = device_id            # 16 bytes
        self.revision = revision              # last accepted revision, or None
        self.sha256 = sha256                  # SHA-256 of that index object (bytes), or None
        self.last_generation = last_generation  # generation of that index (8.5, amended), or None
        self.my_last_commit = my_last_commit
        self.max_seen = dict(max_seen or {})  # device id hex -> revision
        self.min_generation = min_generation
        self.pending = pending                # (revision, sha256 bytes) or None


def accept_index(state, reader, data, server_revision, intermediates, days_since_accept=0):
    """8.5. Returns "ok" or "ok:chain_gap"; raises EsvError otherwise. Updates `state` only on success.

    `intermediates` is a list of index objects between the last accepted revision and this one, or None
    for "the server says it no longer has them"."""
    vault_id = reader.vault_id
    doc, _ = open_index_object(data, reader.gen, reader.vk, vault_id, state.min_generation)
    R = doc["revision"]
    sha_I = sha256(data)
    if server_revision != R:                                            # 1
        fail("index_server_revision_mismatch")
    last = state.revision
    if last is not None:
        if R < last:                                                    # 2
            fail("index_rollback")
        if R == last and not ct_eq(sha_I, state.sha256):                # 3
            fail("index_fork")
    in_hand = {R: sha_I}                  # revision -> sha256 of an object this run has in hand
    note = None
    if last is not None and R > last:                                   # 4
        if intermediates is None:
            if R == last + 1:
                if doc["prev"] is None or not ct_eq(bytes.fromhex(doc["prev"]), state.sha256):
                    fail("index_chain_break")
            elif days_since_accept > 25 or R - last > 256:
                note = "chain_gap"
            else:
                fail("index_chain_break")
        else:
            if len(intermediates) != R - last - 1:
                fail("index_chain_break")
            prev_rev, prev_sha = last, state.sha256
            gapped = False
            G = state.last_generation if state.last_generation is not None else 1
            for obj in intermediates:
                # 8.5 rule 4, "Which key opens each object of the walk", in this order
                x = int.from_bytes(obj[56:60], "big") if len(obj) >= 60 else None
                if x is None or x > reader.gen or x < G:                # step 1
                    fail("index_chain_break", "generation of an intermediate")
                if x == reader.gen:                                     # step 2
                    gen, vk, mn = reader.gen, reader.vk, state.min_generation
                elif reader.prev is not None and x == reader.gen - 1 and x == reader.prev[0]:   # step 3: x = g - 1
                    gen, vk, mn = reader.prev[0], reader.prev[1], reader.prev_min_gen
                else:                                                   # step 4: G <= x < g, no key
                    gapped = True
                    break
                try:
                    idoc, _ = open_index_object(obj, gen, vk, vault_id, mn)
                except EsvError:
                    fail("index_chain_break", "intermediate does not open")
                if idoc["revision"] != prev_rev + 1 or idoc["prev"] is None \
                        or not ct_eq(bytes.fromhex(idoc["prev"]), prev_sha):
                    fail("index_chain_break")
                prev_rev, prev_sha = idoc["revision"], sha256(obj)
                in_hand[prev_rev] = prev_sha
            if gapped:
                note = "chain_gap"
            else:
                if doc["revision"] != prev_rev + 1 or doc["prev"] is None \
                        or not ct_eq(bytes.fromhex(doc["prev"]), prev_sha):
                    fail("index_chain_break")
    if doc["minGeneration"] < state.min_generation:                     # 5
        fail("index_rollback")
    me = state.device_id.hex()
    mine = doc["devices"].get(me, {}).get("revision", 0)
    if mine < state.my_last_commit:                                     # 6
        fail("index_own_commit_missing")
    if mine > state.my_last_commit:                                     # 7
        ok = (state.pending is not None and state.pending[0] == mine and mine in in_hand
              and ct_eq(in_hand[mine], state.pending[1]))
        if not ok:
            fail("index_foreign_writer")
    for dev, seen in state.max_seen.items():                            # 8
        if doc["devices"].get(dev, {}).get("revision", -1) < seen:
            fail("index_device_regression")
    # success: update the state
    state.revision, state.sha256, state.last_generation = R, sha_I, doc["generation"]
    state.my_last_commit = max(state.my_last_commit, mine)
    if state.pending is not None and state.my_last_commit >= state.pending[0]:
        state.pending = None
    for dev, v in doc["devices"].items():
        state.max_seen[dev] = max(state.max_seen.get(dev, -1), v["revision"])
    state.min_generation = max(state.min_generation, doc["minGeneration"])
    return "ok:" + note if note else "ok"


# ---------------------------------------------------------------- pairing (11.4, k-0864)
#
# Adding a computer by approval: ECDH on P-256, commit then reveal, two 6-digit codes, the ESPB bundle
# in a sealed box. Both sides: PairNew (the new computer N) and PairApprover (the approver A).
# Python cannot truly wipe memory; "wiped" below means the references are dropped.

# P-256 domain parameters as given in NIST SP 800-186 section 3.2.1.3 (= FIPS 186-4 D.1.2.3, SEC 2
# secp256r1). They were typed from that standard, not copied from any implementation, and are
# cross-checked in selftest (G is on the curve, G is the public key of scalar 1, and n is the
# boundary of the scalar vectors).
P256_P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff
P256_A = P256_P - 3
P256_B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b
P256_N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551
P256_GX = 0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296
P256_GY = 0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5

PAIR_LIFETIME = 600          # seconds (11.4.4)
PAIR_DIGITS = "0123456789"   # ASCII only: str.isdigit() would accept other scripts


def pair_check_point(raw):
    """11.4.1: exactly 65 bytes 04 || X || Y, X and Y below p, on the curve. -> (x, y) or pair_bad_point.

    P-256's cofactor is 1, so a point that passes is never the identity and has order n (SP 800-56A
    Rev. 3 5.6.2.3.3 steps 1 and 4 then hold without further work)."""
    raw = bytes(raw)
    if len(raw) != 65 or raw[0] != 4:
        fail("pair_bad_point", "length or prefix")
    x = int.from_bytes(raw[1:33], "big")
    y = int.from_bytes(raw[33:65], "big")
    if x >= P256_P or y >= P256_P:
        fail("pair_bad_point", "coordinate not below p")
    if (y * y - (x * x * x + P256_A * x + P256_B)) % P256_P != 0:
        fail("pair_bad_point", "not on the curve")
    return x, y


def pair_scalar_ok(raw32):
    """11.4.1: a drawn 32-byte value, big-endian, is a private key unless it is 0 or n and above."""
    s = int.from_bytes(raw32, "big")
    return 1 <= s < P256_N


def pair_draw_scalar(rand):
    """Draw 32 bytes from `rand` until they are a valid scalar. Returns the integer."""
    while True:
        raw = rand(32)
        if len(raw) == 32 and pair_scalar_ok(raw):
            return int.from_bytes(raw, "big")


def pair_public(scalar):
    """The uncompressed SEC 1 public key (65 bytes) of a private scalar."""
    from cryptography.hazmat.primitives import serialization
    key = ec.derive_private_key(scalar, ec.SECP256R1())
    return key.public_key().public_bytes(serialization.Encoding.X962,
                                         serialization.PublicFormat.UncompressedPoint)


def pair_ecdh(scalar, peer_raw, own_public=None):
    """ECC CDH (SP 800-56A Rev. 3 5.7.1.2, cofactor 1): the 32-byte X coordinate, leading zeros kept.

    The peer key gets 11.4.1's full validation first, here, and is refused when equal to the receiver's
    own public key (`own_public`, when given)."""
    x, y = pair_check_point(peer_raw)
    if own_public is not None and bytes(peer_raw) == bytes(own_public):
        fail("pair_bad_point", "the receiver's own key")
    peer = ec.EllipticCurvePublicNumbers(x, y, ec.SECP256R1()).public_key()
    z = ec.derive_private_key(scalar, ec.SECP256R1()).exchange(ec.ECDH(), peer)
    assert len(z) == 32
    return z


def pair_commitment(vault_id, g, pair_id, new_device_id, yn):
    return sha256(b"esv1 pair commit" + b"\x00" + u8(1) + vault_id + u32(g) + pair_id + new_device_id + yn)


def pair_transcript(vault_id, g, pair_id, new_device_id, c, ya, approver_device_id, yn):
    return sha256(b"esv1 pair transcript" + b"\x00" + u8(1) + vault_id + u32(g) + pair_id + new_device_id
                  + c + ya + approver_device_id + yn)


def pair_codes(z, th):
    """-> (S, code A, code N); each code is six ASCII digits, leading zeros kept."""
    s = kdf(z, "pair code", th)
    return (s, "%06d" % (int.from_bytes(s[0:8], "big") % 1000000),
            "%06d" % (int.from_bytes(s[8:16], "big") % 1000000))


def pair_read_code(text):
    """11.4.4: drop ASCII spaces, then exactly six ASCII digits, else pair_bad_code_format."""
    if not isinstance(text, str):
        fail("pair_bad_code_format")
    t = text.replace(" ", "")
    if len(t) != 6 or any(ch not in PAIR_DIGITS for ch in t):
        fail("pair_bad_code_format")
    return t


def pair_build_bundle(vault_id, g, vk, anchor, record):
    """11.4.2: the 264-byte ESPB. `anchor` is (revision, sha256 bytes) or None; `record` is 164 bytes or None."""
    flags = (1 if anchor else 0) | (2 if record else 0)
    rev, sha = anchor if anchor else (0, b"\x00" * 32)
    rec = record if record else b"\x00" * 164
    b = (b"ESPB" + b"\x01" + u8(flags) + b"\x00\x00" + vault_id + u32(g) + vk + u64(rev) + sha + rec)
    assert len(b) == 264 and len(vk) == 32 and len(sha) == 32 and len(rec) == 164
    return b


def pair_seal_box(z, th, bundle, iv):
    """11.4.1: box = commitment (32) || IV (12) || AES-256-GCM(bundle key, IV, bundle, AAD = TH)."""
    return (kdf(z, "pair bundle commit", th) + iv
            + AESGCM(kdf(z, "pair bundle key", th)).encrypt(iv, bundle, th))


def pair_parse_bundle(bundle, vault_id, g):
    """11.4.4 'Receive', from the magic on. -> dict(vk, anchor, record). Order as listed there."""
    if bundle[0:4] != b"ESPB":
        fail("bad_magic")
    if bundle[4] == 0:
        fail("bad_version")
    if bundle[4] > 1:
        fail("newer_version")
    flags = bundle[5]
    if bundle[6:8] != b"\x00\x00" or flags & ~3:
        fail("bad_record", "reserved or unknown flag")
    if not ct_eq(bundle[8:24], vault_id):
        fail("wrong_vault")
    if int.from_bytes(bundle[24:28], "big") != g:
        fail("pair_bad_bundle", "generation")
    rev = int.from_bytes(bundle[60:68], "big")
    sha = bundle[68:100]
    rec = bundle[100:264]
    if flags & 1:
        if not (1 <= rev <= 2 ** 53 - 1):
            fail("pair_bad_bundle", "anchor revision")
    elif rev != 0 or sha != b"\x00" * 32:
        fail("pair_bad_bundle", "anchor clear but not zero")
    if flags & 2:
        m = int.from_bytes(rec[28:32], "big")
        t = int.from_bytes(rec[32:36], "big")
        p = int.from_bytes(rec[36:40], "big")
        if (rec[0:4] != b"ESPW" or rec[4] != 1 or rec[5] != 1 or rec[6:8] != b"\x00\x00"
                or not ct_eq(rec[8:24], vault_id) or int.from_bytes(rec[24:28], "big") != g
                or not (FLOOR_M <= m <= CEIL_M and FLOOR_T <= t <= CEIL_T and MIN_P <= p <= MAX_P)):
            fail("pair_bad_bundle", "password record")
    elif rec != b"\x00" * 164:
        fail("pair_bad_bundle", "record clear but not zero")
    return dict(vk=bundle[28:60], anchor=(rev, sha) if flags & 1 else None, record=rec if flags & 2 else None)


def pair_join_state(result, new_device_id, g, now_accepted=None):
    """11.4.5: the index state N starts with. With an anchor: revision, SHA-256, lastGeneration = g,
    myLastCommit 0, no maxSeen, no pending. Without: no state at all. Minimum generation g either way."""
    if result["anchor"] is None:
        return IndexState(new_device_id, min_generation=g)
    rev, sha = result["anchor"]
    return IndexState(new_device_id, revision=rev, sha256=sha, last_generation=g, min_generation=g)


def _pair_now(now):
    return time.monotonic() if now is None else now


class _PairBase:
    """What both sides share: a start time, a step state, and 'end the pairing on any refusal'."""

    def _end(self):
        self.state = None
        self.k = self.ya = self.yn = self.z = self.th = self.codes = self.vk_copy = None
        self.pair_id = self.new_device_id = self.c = self.approver_device_id = self.g = self.vault_id = None
        self.start = None

    def _expired(self, now):
        return _pair_now(now) - self.start >= PAIR_LIFETIME

    def _refuse(self, code, detail=""):
        self._end()
        fail(code, detail)

    def _need(self, state, now):
        """'pair_no_session' (changes nothing), then 'pair_expired' (ends the pairing)."""
        if self.state != state:
            fail("pair_no_session")
        if self._expired(now):
            self._refuse("pair_expired")

    def _try_code(self, text, now, state, mine):
        """Approve (A) and check the code (N): format, no session, expired, spend, compare."""
        code = pair_read_code(text)                       # not an attempt, changes nothing
        self._need(state, now)
        self.state = "spent"                              # the attempt is spent before it is compared
        if not ct_eq(code.encode("ascii"), mine.encode("ascii")):
            self._refuse("pair_wrong_code")
        return code


class PairNew(_PairBase):
    """The new computer N. `rand(n)` is the OS random source (the vectors replace it)."""

    def __init__(self, rand=os.urandom):
        self.rand = rand
        self._end()

    def begin(self, vault_id, g, now=None):
        """Step 1. Ends any pairing in progress on N. -> the request (pairId, vaultId, g, newDeviceId, C)."""
        self._end()
        self.vault_id, self.g = vault_id, g
        self.pair_id, self.new_device_id = self.rand(16), self.rand(16)
        self.k = pair_draw_scalar(self.rand)
        self.yn = pair_public(self.k)
        self.c = pair_commitment(vault_id, g, self.pair_id, self.new_device_id, self.yn)
        self.start = _pair_now(now)
        self.state = "started"
        return dict(pairId=self.pair_id, vaultId=vault_id, generation=g, newDeviceId=self.new_device_id,
                    commitment=self.c)

    def reveal(self, ya, approver_device_id, now=None):
        """Step 3. -> (Yn to send, code A to show)."""
        self._need("started", now)
        try:
            z = pair_ecdh(self.k, ya, own_public=self.yn)
        except EsvError as e:
            self._refuse(e.code)
        if len(approver_device_id) != 16:
            self._refuse("bad_record")
        th = pair_transcript(self.vault_id, self.g, self.pair_id, self.new_device_id, self.c, ya,
                             approver_device_id, self.yn)
        self.z, self.th = z, th
        s, code_a, code_n = pair_codes(z, th)
        self.codes = (code_a, code_n)
        self.state = "revealed"
        return self.yn, code_a

    def check_code(self, text, now=None):
        """Step 6: the teacher types code N."""
        self._try_code(text, now, "revealed", self.codes[1] if self.codes else "")
        self.state = "matched"

    def receive(self, box, now=None):
        """Step 7. -> dict(vk, generation, anchor, record, newDeviceId). The pairing ends (ok or not)."""
        self._need("matched", now)
        try:
            if len(box) != 324:
                fail("bad_record", "box length")
            if not ct_eq(box[0:32], kdf(self.z, "pair bundle commit", self.th)):
                fail("commit_mismatch")
            bundle = gcm_open(kdf(self.z, "pair bundle key", self.th), box[32:44], box[44:324], self.th)
            res = pair_parse_bundle(bundle, self.vault_id, self.g)
        except EsvError as e:
            self._refuse(e.code)
        res.update(generation=self.g, newDeviceId=self.new_device_id)
        self._end()
        return res


class PairApprover(_PairBase):
    """The approver A. `holder` = dict(vaultId, generation, vk, anchor, record) of what A holds."""

    def __init__(self, holder, device_id, rand=os.urandom):
        self.holder, self.device_id, self.rand = holder, device_id, rand
        self._end()

    def answer(self, pair_id, vault_id, g, new_device_id, c, now=None):
        """Step 2. First ends any pairing in progress (even if this is then refused).
        -> (Ya, approverDeviceId)."""
        self._end()
        if len(pair_id) != 16 or len(vault_id) != 16 or len(new_device_id) != 16 or len(c) != 32:
            fail("bad_record")
        if not ct_eq(vault_id, self.holder["vaultId"]):
            fail("wrong_vault")
        if g < self.holder["generation"]:
            fail("old_generation")
        if g > self.holder["generation"]:
            fail("unknown_generation")
        self.pair_id, self.vault_id, self.g, self.new_device_id, self.c = pair_id, vault_id, g, new_device_id, c
        self.k = pair_draw_scalar(self.rand)
        self.ya = pair_public(self.k)
        self.start = _pair_now(now)
        self.state = "answered"
        return self.ya, self.device_id

    def open_reveal(self, yn, now=None):
        """Step 4. -> code A (the teacher reads it off N, not off A; returned here for the tests)."""
        self._need("answered", now)
        if len(yn) != 65:
            self._refuse("pair_bad_point")
        if not ct_eq(self.c, pair_commitment(self.vault_id, self.g, self.pair_id, self.new_device_id, yn)):
            self._refuse("pair_commit_mismatch")
        try:
            z = pair_ecdh(self.k, yn, own_public=self.ya)
        except EsvError as e:
            self._refuse(e.code)
        th = pair_transcript(self.vault_id, self.g, self.pair_id, self.new_device_id, self.c, self.ya,
                             self.device_id, yn)
        self.z, self.th, self.yn = z, th, yn
        s, code_a, code_n = pair_codes(z, th)
        self.codes = (code_a, code_n)
        self.state = "revealed"
        return code_a

    def approve(self, text, now=None):
        """Step 5: the teacher types code A on A. -> (box, code N to show). The pairing ends."""
        self._try_code(text, now, "revealed", self.codes[0] if self.codes else "")
        h = self.holder
        bundle = pair_build_bundle(h["vaultId"], h["generation"], h["vk"], h.get("anchor"), h.get("record"))
        box = pair_seal_box(self.z, self.th, bundle, self.rand(12))
        code_n = self.codes[1]
        self._end()
        return box, code_n


# ================================================================ TEST-ONLY sealing helpers
# Used only by `verify`, to prove valid records and objects re-seal byte for byte with the
# vector's own salt / IV / N / DK. Nothing here is used when opening.

def _t_padme_stream(doc):
    L = len(doc)
    return u64(L) + doc + b"\x00" * (padme(8 + L) - 8 - L)


def u64(n):
    return n.to_bytes(8, "big")


def t_seal_object(*, vk, vault_id, gen, kind, obj_id, dk, wrap_iv, nonce, doc):
    P = (b"ESV1" + b"\x01" + u8(kind) + b"\x10" + b"\x00" + vault_id + obj_id + u32(gen))
    wrapped = AESGCM(kdf(vk, "dk wrap key", P)).encrypt(wrap_iv, dk, P)
    header = (P + kdf(vk, "dk wrap commit", P) + wrap_iv + wrapped + nonce
              + kdf(dk, "upload commit", P + nonce))
    assert len(header) == HEADER_LEN
    aead = AESGCM(kdf(dk, "upload key", P + nonce))
    aad = sha256(header)
    stream = _t_padme_stream(doc)
    chunks = [stream[i:i + CHUNK] for i in range(0, len(stream), CHUNK)]
    out = [header]
    for i, c in enumerate(chunks):
        iv = b"\x00\x00\x00\x00" + i.to_bytes(7, "big") + (b"\x01" if i == len(chunks) - 1 else b"\x00")
        out.append(aead.encrypt(iv, c, aad))
    return b"".join(out)


def t_seal_espw(*, vk, pk, vault_id, gen, m, t, p, salt, iv):
    Q = b"ESPW" + b"\x01\x01\x00\x00" + vault_id + u32(gen) + u32(m) + u32(t) + u32(p) + salt
    return (Q + kdf(pk, "password wrap commit", Q) + iv
            + AESGCM(kdf(pk, "password wrap key", Q)).encrypt(iv, vk, Q))


def t_seal_escw(*, vk, secret, vault_id, gen, iv):
    Q = b"ESCW" + b"\x01\x00\x00\x00" + vault_id + u32(gen)
    return (Q + kdf(secret, "code wrap commit", Q) + iv
            + AESGCM(kdf(secret, "code wrap key", Q)).encrypt(iv, vk, Q))


def t_seal_esdn(*, vk, vault_id, gen, device_id, iv, name):
    Q = b"ESDN" + b"\x01\x00\x00\x00" + vault_id + u32(gen) + device_id
    return (Q + kdf(vk, "device name commit", Q) + iv
            + AESGCM(kdf(vk, "device name key", Q)).encrypt(iv, name.encode("utf-8"), Q))


def t_encode_code(secret):
    n = int.from_bytes(secret, "big")
    digits = [(n >> (5 * (25 - i))) & 31 for i in range(26)]
    c = n % 1021
    digits += [c >> 5, c & 31]
    s = "".join(CROCKFORD[d] for d in digits)
    return "-".join(s[i:i + 4] for i in range(0, 28, 4))


# ================================================================ selftest

def selftest():
    """RFC 5869 Appendix A.1, RFC 9106 5.3 and the pairing self-tests (11.4). Returns a list of failure strings."""
    bad = []
    # RFC 5869 A.1 (HKDF-SHA-256, basic test case)
    ikm = bytes.fromhex("0b" * 22)
    salt = bytes.fromhex("000102030405060708090a0b0c")
    info = bytes.fromhex("f0f1f2f3f4f5f6f7f8f9")
    prk = hkdf_extract(salt, ikm)
    okm = hkdf_expand(prk, info, 42)
    if prk.hex() != "077709362c2e32df0ddc3f0dc47bba6390b6c73bb50f9c3122ec844ad7c2b3e5":
        bad.append("RFC 5869 A.1 PRK")
    if okm.hex() != ("3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf"
                     "34007208d5b887185865"):
        bad.append("RFC 5869 A.1 OKM")
    # second opinion from cryptography's HKDF
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF
    if HKDF(algorithm=hashes.SHA256(), length=42, salt=salt, info=info).derive(ikm) != okm:
        bad.append("RFC 5869 A.1 vs cryptography HKDF")
    # RFC 9106 5.3 Argon2id (with secret K and associated data X) through the low-level context
    from argon2.low_level import core, ffi
    pw = ffi.new("uint8_t[]", b"\x01" * 32)
    sl = ffi.new("uint8_t[]", b"\x02" * 16)
    sec = ffi.new("uint8_t[]", b"\x03" * 8)
    ad = ffi.new("uint8_t[]", b"\x04" * 12)
    out = ffi.new("uint8_t[]", 32)
    ctx = ffi.new("argon2_context *", {
        "out": out, "outlen": 32, "pwd": pw, "pwdlen": 32, "salt": sl, "saltlen": 16,
        "secret": sec, "secretlen": 8, "ad": ad, "adlen": 12, "t_cost": 3, "m_cost": 32,
        "lanes": 4, "threads": 4, "version": 0x13, "allocate_cbk": ffi.NULL,
        "free_cbk": ffi.NULL, "flags": 0})
    rc = core(ctx, Type.ID.value)
    tag = bytes(ffi.buffer(out, 32)).hex()
    if rc != 0:
        bad.append("RFC 9106 5.3 returned error %d" % rc)
    elif tag != "0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659":
        bad.append("RFC 9106 5.3 tag " + tag)
    # the plain high-level call, no K and X, must at least be deterministic and 32 bytes
    if len(argon2id(b"p", b"saltsalt", 8, 1, 1)) != 32:
        bad.append("argon2id length")
    bad += _selftest_pairing()
    return bad


def _selftest_pairing():
    """Pairing (11.4): curve constants, a full random round trip, and the 11.4.4 rules no vector exercises."""
    bad = []

    def expect(name, fn, code=None):
        r = _run(fn)
        if code is None:
            if r[0] != "ok":
                bad.append("pairing %s: expected ok, got %r" % (name, r))
        elif r != ("err", code):
            bad.append("pairing %s: expected %s, got %r" % (name, code, r))
        return r

    # curve constants: G is on the curve, G is the public key of scalar 1, n is the group order's boundary
    g_raw = b"\x04" + P256_GX.to_bytes(32, "big") + P256_GY.to_bytes(32, "big")
    if pair_public(1) != g_raw or _run(lambda: pair_check_point(g_raw))[0] != "ok":
        bad.append("pairing: P-256 G constants")
    if pair_public(P256_N - 1)[1:33] != P256_GX.to_bytes(32, "big"):
        bad.append("pairing: P-256 n constant ((n-1)G must have G's X)")
    if pair_scalar_ok(P256_N.to_bytes(32, "big")) or not pair_scalar_ok((P256_N - 1).to_bytes(32, "big")):
        bad.append("pairing: scalar range")

    vault, g, vk = os.urandom(16), 3, os.urandom(32)
    sha = os.urandom(32)
    rec = t_seal_espw(vk=vk, pk=os.urandom(32), vault_id=vault, gen=g, m=262144, t=3, p=4,
                      salt=os.urandom(32), iv=os.urandom(12))
    holder = dict(vaultId=vault, generation=g, vk=vk, anchor=(7, sha), record=rec)
    adev = os.urandom(16)

    def pair(rand_a=os.urandom):
        n, a = PairNew(), PairApprover(holder, adev, rand=rand_a)
        req = n.begin(vault, g, now=0)
        ya, _ = a.answer(req["pairId"], req["vaultId"], req["generation"], req["newDeviceId"],
                         req["commitment"], now=0)
        yn, code_a = n.reveal(ya, adev, now=1)
        if a.open_reveal(yn, now=1) != code_a:
            bad.append("pairing: the two sides compute different code A")
        return n, a, code_a

    # full round trip with real randomness
    n, a, code_a = pair()
    box, code_n = a.approve(" %s %s " % (code_a[:3], code_a[3:]), now=2)
    expect("check code N", lambda: n.check_code(code_n, now=3))
    r = expect("receive", lambda: n.receive(box, now=4))
    if r[0] == "ok":
        o = r[1]
        if (o["vk"], o["generation"], o["anchor"], o["record"]) != (vk, g, (7, sha), rec):
            bad.append("pairing: round trip returned other values")
    expect("pairing over after receive", lambda: n.receive(box, now=4), "pair_no_session")
    expect("pairing over after approve", lambda: a.approve(code_a, now=2), "pair_no_session")

    # an answer on A ends any earlier pairing, even when the answer is refused
    n, a, code_a = pair()
    expect("refused answer", lambda: a.answer(os.urandom(16), os.urandom(16), g, os.urandom(16),
                                              os.urandom(32), now=0), "wrong_vault")
    expect("approve after a refused answer", lambda: a.approve(code_a, now=1), "pair_no_session")
    n, a, code_a = pair()
    expect("short pairId answer", lambda: a.answer(b"x", vault, g, os.urandom(16), os.urandom(32)), "bad_record")
    expect("open reveal after refused answer", lambda: a.open_reveal(n.yn, now=1), "pair_no_session")
    # ... and an accepted second answer replaces the first: the first one's reveal no longer fits
    n1, a, _ = pair()
    n2 = PairNew()
    req2 = n2.begin(vault, g, now=0)
    a.answer(req2["pairId"], req2["vaultId"], g, req2["newDeviceId"], req2["commitment"], now=0)
    expect("a replaced pairing's reveal", lambda: a.open_reveal(n1.yn, now=1), "pair_commit_mismatch")
    # N's new request ends N's earlier one
    n, a, code_a = pair()
    n.begin(vault, g, now=0)
    expect("N's old pairing is gone (check code)", lambda: n.check_code("000000", now=1), "pair_no_session")

    # a step out of order is pair_no_session and changes nothing
    n = PairNew()
    expect("N no pairing: reveal", lambda: n.reveal(pair_public(5), adev), "pair_no_session")
    expect("N no pairing: check", lambda: n.check_code("123456"), "pair_no_session")
    expect("N no pairing: receive", lambda: n.receive(b"\x00" * 324), "pair_no_session")
    a = PairApprover(holder, adev)
    expect("A no pairing: open reveal", lambda: a.open_reveal(pair_public(5)), "pair_no_session")
    expect("A no pairing: approve", lambda: a.approve("123456"), "pair_no_session")
    n = PairNew()
    req = n.begin(vault, g, now=0)
    a = PairApprover(holder, adev)
    ya, _ = a.answer(req["pairId"], vault, g, req["newDeviceId"], req["commitment"], now=0)
    expect("A out of order: approve before reveal", lambda: a.approve("123456", now=1), "pair_no_session")
    expect("N out of order: check before reveal", lambda: n.check_code("123456", now=1), "pair_no_session")
    expect("N out of order: receive before reveal", lambda: n.receive(b"\x00" * 324, now=1), "pair_no_session")
    yn, code_a = n.reveal(ya, adev, now=2)       # N's pairing is still alive after those
    expect("N second reveal", lambda: n.reveal(ya, adev, now=2), "pair_no_session")
    expect("N receive before check", lambda: n.receive(b"\x00" * 324, now=2), "pair_no_session")
    if _run(lambda: a.open_reveal(yn, now=2))[0] != "ok":      # A's pairing is still alive after its stray step
        bad.append("pairing: A's pairing was changed by an out-of-order step")
    expect("A second open reveal", lambda: a.open_reveal(yn, now=2), "pair_no_session")
    box, code_n = a.approve(code_a, now=3)       # still alive after the stray steps
    expect("N check after stray steps", lambda: n.check_code(code_n, now=3))
    expect("N receive after stray steps", lambda: n.receive(box, now=3))

    # a bad code format is not an attempt: it changes nothing, and is reported before everything else
    expect("format with no pairing (A)", lambda: PairApprover(holder, adev).approve("12345"), "pair_bad_code_format")
    expect("format with no pairing (N)", lambda: PairNew().check_code("１２３４５６"), "pair_bad_code_format")
    n, a, code_a = pair()
    expect("format after the lifetime (A)", lambda: a.approve("12 34", now=10 ** 6), "pair_bad_code_format")
    expect("format 1", lambda: a.approve("abcdef", now=1), "pair_bad_code_format")
    expect("format 2", lambda: a.approve("1234567", now=1), "pair_bad_code_format")
    expect("format 3", lambda: a.approve("12 345", now=1), "pair_bad_code_format")
    expect("right code after formats", lambda: a.approve(code_a, now=599))
    n, a, code_a = pair()
    expect("format then expiry order", lambda: a.approve("x", now=600), "pair_bad_code_format")
    expect("expiry ends it", lambda: a.approve(code_a, now=600), "pair_expired")
    expect("then no session", lambda: a.approve(code_a, now=600), "pair_no_session")
    return bad


# ================================================================ verify

def _hexb(s):
    return bytes.fromhex(s)


def _run(fn):
    """-> ("ok", value) or ("err", code) or ("exc", text)"""
    try:
        return "ok", fn()
    except EsvError as e:
        return "err", e.code
    except Exception as e:  # a bug in this program, not a spec refusal
        return "exc", "%s: %s" % (type(e).__name__, e)


class Tally:
    def __init__(self, label):
        self.label, self.ok, self.bad, self.msgs = label, 0, 0, []

    def check(self, name, cond, expected, actual):
        if cond:
            self.ok += 1
        else:
            self.bad += 1
            self.msgs.append("  FAIL %s: %s expected=%r actual=%r" % (self.label, name, expected, actual))

    def expect_err(self, name, res, code):
        self.check(name, res == ("err", code), code, res[1] if res[0] != "ok" else "no error (opened)")

    def line(self):
        return "%-20s pass=%d fail=%d" % (self.label, self.ok, self.bad)


def _load(d, name):
    with open(os.path.join(d, name), encoding="utf-8") as f:
        return json.load(f)


def _apply_edit(base, edit):
    data = base
    if "slices" in edit:
        data = b"".join(base[a:b] for a, b in edit["slices"])
    if "flip" in edit:
        ba = bytearray(data)
        for fl in edit["flip"]:
            ba[fl["offset"]] ^= int(fl["xor"], 16)
        data = bytes(ba)
    if "appendHex" in edit:
        data += _hexb(edit["appendHex"])
    return data


def verify_primitives(d):
    t = Tally("primitives.json")
    v = _load(d, "primitives.json")
    vault = _hexb(v["vaultIdHex"])
    vks = {1: _hexb(v["vk1Hex"]), 2: _hexb(v["vk2Hex"])}
    for i, k in enumerate(v["kdf"]):
        got = kdf(_hexb(k["ikmHex"]), k["label"], _hexb(k["contextHex"])).hex()
        t.check("kdf[%d] %s" % (i, k["label"]), got == k["outputHex"], k["outputHex"], got)
    for o in v["objectIds"]:
        r = _run(lambda: object_id(vks[o["generation"]], vault, o["generation"], o["kind"], o["key"]).hex())
        t.check("objectId g%d k%d %r" % (o["generation"], o["kind"], o["key"][:24]),
                r == ("ok", o["objectIdHex"]), o["objectIdHex"], r)
    for o in v["proofKeys"]:
        got = proof_key(vks[o["generation"]], vault, o["generation"]).hex()
        t.check("proofKey g%d" % o["generation"], got == o["proofKeyHex"], o["proofKeyHex"], got)
    for o in v["padme"]:
        t.check("padme(%d)" % o["length"], padme(o["length"]) == o["padme"], o["padme"], padme(o["length"]))
    t.check("maxDoc", MAX_DOC == v["maxDoc"], v["maxDoc"], MAX_DOC)
    t.check("maxBody", MAX_BODY == v["maxBody"], v["maxBody"], MAX_BODY)
    for i, k in enumerate(v["badKeys"]):
        t.expect_err("badKeys[%d]" % i, _run(lambda: check_key_name(k)), "bad_key")
    return t


def verify_objects(d):
    t = Tally("objects.json")
    v = _load(d, "objects.json")
    vault = _hexb(v["vaultIdHex"])
    vks = {1: _hexb(v["vk1Hex"]), 2: _hexb(v["vk2Hex"])}

    def reader_of(item):
        rd = item.get("reader") or {}
        g = rd.get("generation", 1)
        return g, vks[g], rd.get("minGeneration", 1)

    def opener(data, item, kind, key):
        g, vk, mn = reader_of(item)
        oid = object_id(vk, vault, g, kind, key)
        return lambda: open_object(data, vk=vk, gen=g, vault_id=vault, kind=kind, obj_id=oid, min_gen=mn)

    bases = {}
    for it in v["valid"]:
        data = base64.b64decode(it["objectB64"])
        bases[it["name"]] = data
        doc = base64.b64decode(it["documentB64"])
        g, vk, _ = reader_of(it)
        t.check(it["name"] + " sha256", sha256(data).hex() == it["objectSha256Hex"],
                it["objectSha256Hex"], sha256(data).hex())
        t.check(it["name"] + " object id", object_id(vk, vault, g, it["kind"], it["key"]).hex()
                == it["objectIdHex"], it["objectIdHex"], "differs")
        r = _run(opener(data, it, it["kind"], it["key"]))
        t.check(it["name"] + " opens", r == ("ok", doc), "document", r[0] + ":" + str(r[1])[:60])
        # test-only: re-seal with the vector's wrap IV, nonce and DK
        resealed = t_seal_object(vk=vk, vault_id=vault, gen=g, kind=it["kind"],
                                 obj_id=_hexb(it["objectIdHex"]), dk=_hexb(it["dkHex"]),
                                 wrap_iv=data[92:104], nonce=data[152:184], doc=doc)
        t.check(it["name"] + " re-seals byte for byte", resealed == data, "same bytes", "differ")
    for it in v["mustFail"]:
        data = _apply_edit(bases[it["base"]], it["edit"])
        t.check(it["name"] + " result sha256", sha256(data).hex() == it["resultSha256Hex"],
                it["resultSha256Hex"], sha256(data).hex())
        g, vk, mn = reader_of(it)
        if it["expectKey"] == "__header__":
            oid = data[24:56]
            fn = (lambda data=data, vk=vk, g=g, mn=mn, oid=oid, it=it:
                  open_object(data, vk=vk, gen=g, vault_id=vault, kind=it["expectKind"], obj_id=oid, min_gen=mn))
        else:
            fn = opener(data, it, it["expectKind"], it["expectKey"])
        t.expect_err(it["name"], _run(fn), it["expectError"])
    for it in v.get("mustFailWhole", []):
        data = base64.b64decode(it["objectB64"])
        t.expect_err(it["name"], _run(opener(data, it, it["expectKind"], it["expectKey"])), it["expectError"])
    # robustness: every single-byte flip of a small valid object must fail
    small = bases["small"]
    it = next(x for x in v["valid"] if x["name"] == "small")
    survived = []
    for off in range(len(small)):
        ba = bytearray(small)
        ba[off] ^= 0x01
        r = _run(opener(bytes(ba), it, it["kind"], it["key"]))
        if r[0] == "ok":
            survived.append(off)
        elif r[0] == "exc":
            survived.append("%d(%s)" % (off, r[1]))
    t.check("every-byte-flip (%d offsets)" % len(small), not survived, "all rejected", survived[:5])
    return t


def verify_password(d):
    t = Tally("password-wrap.json")
    v = _load(d, "password-wrap.json")
    vault = _hexb(v["vaultIdHex"])
    for it in v["valid"]:
        rec = _hexb(it["recordHex"])
        r = _run(lambda: open_password_wrap(rec, it["password"], vault, 1))
        if r[0] != "ok":
            t.check(it["name"] + " opens", False, "ok", r)
            continue
        o = r[1]
        t.check(it["name"] + " vk", o["vk"].hex() == it["vkHex"], it["vkHex"], o["vk"].hex())
        t.check(it["name"] + " generation", o["generation"] == it["generation"], it["generation"], o["generation"])
        t.check(it["name"] + " password key", o["pk"].hex() == it["passwordKeyHex"], it["passwordKeyHex"], o["pk"].hex())
        t.check(it["name"] + " wrap key", o["wrap_key"].hex() == it["wrapKeyHex"], it["wrapKeyHex"], o["wrap_key"].hex())
        t.check(it["name"] + " unlock proof", o["unlock_proof"].hex() == it["unlockProofHex"],
                it["unlockProofHex"], o["unlock_proof"].hex())
        s = it["settings"]
        resealed = t_seal_espw(vk=o["vk"], pk=o["pk"], vault_id=vault, gen=o["generation"],
                               m=s["memoryKiB"], t=s["passes"], p=s["lanes"],
                               salt=rec[40:72], iv=rec[104:116])
        t.check(it["name"] + " re-seals byte for byte", resealed == rec, "same bytes", "differ")
    d_ok = (FLOOR_M <= DEFAULT_M <= CEIL_M and FLOOR_T <= DEFAULT_T <= CEIL_T and MIN_P <= DEFAULT_P <= MAX_P
            and DEFAULT_T > math.log2(DEFAULT_M * 1024) - 26)
    t.check("default settings within floor, ceiling and RFC 9106 7.2", d_ok, True, d_ok)
    dv = [it for it in v["valid"] if it["name"] == "provisional-default-256MiB"]
    got = dv and _hexb(dv[0]["recordHex"])[28:40]
    want = b"".join(n.to_bytes(4, "big") for n in (DEFAULT_M, DEFAULT_T, DEFAULT_P))
    t.check("provisional-default-256MiB carries the frozen default", got == want, want.hex(), got and got.hex())
    for it in v["mustFail"]:
        if "passwordUtf16Hex" in it:
            pw = _hexb(it["passwordUtf16Hex"]).decode("utf-16-be", "surrogatepass")
        else:
            pw = it["password"]
        rec = _hexb(it["recordHex"])
        r = _run(lambda: open_password_wrap(rec, pw, _hexb(it["expectVaultIdHex"]), it["minGeneration"]))
        t.expect_err(it["name"], r, it["expectError"])
    for i, it in enumerate(v["newPasswordRule"]):
        r = _run(lambda: password_strength(it["password"]))
        t.check("newPasswordRule[%d] %r" % (i, it["password"][:20]), r == ("ok", it["result"]), it["result"], r)
    return t


def verify_code(d):
    t = Tally("backup-code.json")
    v = _load(d, "backup-code.json")
    vault = _hexb(v["vaultIdHex"])
    for i, it in enumerate(v["encode"]):
        got = t_encode_code(_hexb(it["secretHex"]))
        t.check("encode[%d]" % i, got == it["code"], it["code"], got)
        r = _run(lambda: read_code(it["code"]).hex())
        t.check("decode-own[%d]" % i, r == ("ok", it["secretHex"]), it["secretHex"], r)
    for i, it in enumerate(v["decodeOk"]):
        r = _run(lambda: read_code(it["input"]).hex())
        t.check("decodeOk[%d]" % i, r == ("ok", it["secretHex"]), it["secretHex"], r)
    for i, it in enumerate(v["decodeFail"]):
        t.expect_err("decodeFail[%d] %s" % (i, it["why"]), _run(lambda: read_code(it["input"])), it["expectError"])
    for it in v["valid"]:
        rec = _hexb(it["recordHex"])
        r = _run(lambda: open_code_wrap(rec, it["code"], vault, 1))
        if r[0] != "ok":
            t.check("valid code wrap opens", False, "ok", r)
            continue
        o = r[1]
        t.check("code wrap vk", o["vk"].hex() == it["vkHex"], it["vkHex"], o["vk"].hex())
        t.check("code wrap generation", o["generation"] == it["generation"], it["generation"], o["generation"])
        t.check("code wrap key", o["wrap_key"].hex() == it["wrapKeyHex"], it["wrapKeyHex"], o["wrap_key"].hex())
        t.check("code unlock proof", o["unlock_proof"].hex() == it["unlockProofHex"],
                it["unlockProofHex"], o["unlock_proof"].hex())
        resealed = t_seal_escw(vk=o["vk"], secret=read_code(it["code"]), vault_id=vault,
                               gen=o["generation"], iv=rec[60:72])
        t.check("code wrap re-seals byte for byte", resealed == rec, "same bytes", "differ")
    for it in v["mustFail"]:
        rec = _hexb(it["recordHex"])
        r = _run(lambda: open_code_wrap(rec, it["code"], _hexb(it["expectVaultIdHex"]), it["minGeneration"]))
        t.expect_err(it["name"], r, it["expectError"])
    return t


def verify_names(d):
    t = Tally("device-names.json")
    v = _load(d, "device-names.json")
    vault = _hexb(v["vaultIdHex"])
    vk = _hexb(v["vk1Hex"])
    for it in v["valid"]:
        rec = _hexb(it["recordHex"])
        dev = _hexb(it["deviceIdHex"])
        r = _run(lambda: open_device_name(rec, vk, vault, 1, 1, dev))
        t.check("valid name", r == ("ok", it["name"]), it["name"], r)
        resealed = t_seal_esdn(vk=vk, vault_id=vault, gen=1, device_id=dev, iv=rec[76:88], name=it["name"])
        t.check("name re-seals byte for byte", resealed == rec, "same bytes", "differ")
    for it in v["mustFail"]:
        r = _run(lambda: open_device_name(_hexb(it["recordHex"]), vk, vault, 1, 1, _hexb(it["deviceIdHex"])))
        t.expect_err(it["name"], r, it["expectError"])
    return t


def verify_index(d):
    t = Tally("index.json")
    v = _load(d, "index.json")
    vault = _hexb(v["vaultIdHex"])
    vks = {1: _hexb(v["vk1Hex"]), 2: _hexb(v["vk2Hex"])}
    objs = {k: base64.b64decode(b) for k, b in v["objects"].items()}
    for g, key in ((1, "generation1Hex"), (2, "generation2Hex")):
        got = object_id(vks[g], vault, g, 2).hex()
        t.check("index object id g%d" % g, got == v["indexObjectIds"][key], v["indexObjectIds"][key], got)
    # every index object must open and pass 8.4 on its own (with its own generation's key)
    for name, data in objs.items():
        g = int.from_bytes(data[56:60], "big")
        r = _run(lambda: open_index_object(data, g, vks[g], vault, 1))
        # the "bad" ones are meant to fail 8.4; the rest must open
        t.check("object %s opens or fails with an index_* code" % name,
                r[0] == "ok" or (r[0] == "err" and r[1].startswith("index_")), "ok or index_*", r)
    _run_scenarios(t, v["scenarios"], objs, vault, vks)
    return t


def _run_scenarios(t, scenarios, objs, vault, vks):
    for sc in scenarios:
        rg = sc.get("readerGeneration", 1)
        prev = None
        if "previousGeneration" in sc:
            pg = sc["previousGeneration"]
            prev = (pg, vks[pg])
        reader = Reader(vault, rg, vks[rg], min_gen=rg, prev=prev, prev_min_gen=1)
        s = sc["state"]
        # index.json's states predate lastGeneration: read them with lastGeneration = 1
        st = IndexState(
            _hexb(s["deviceIdHex"]),
            revision=s.get("revision"),
            sha256=_hexb(s["sha256Hex"]) if "sha256Hex" in s else None,
            my_last_commit=s.get("myLastCommit", 0),
            max_seen=s.get("maxSeen"),
            min_generation=s.get("minGeneration", rg),
            pending=(s["pending"][0], _hexb(s["pending"][1])) if s.get("pending") else None,
            last_generation=s.get("lastGeneration", 1) if "revision" in s else None)
        for i, step in enumerate(sc["steps"]):
            inter = None if step["intermediates"] is None else [objs[n] for n in step["intermediates"]]
            r = _run(lambda: accept_index(st, reader, objs[step["object"]], step["serverRevision"], inter,
                                          step.get("daysSinceLastAccept", 0)))
            want = step["expect"]
            if want.startswith("ok"):
                t.check("%s step %d" % (sc["name"], i), r == ("ok", want), want, r)
            else:
                t.expect_err("%s step %d" % (sc["name"], i), r, want)


def verify_walk(d):
    t = Tally("index-walk.json")
    v = _load(d, "index-walk.json")
    base_file = _load(d, v["objectsFrom"])
    objs = {k: base64.b64decode(b) for k, b in base_file["objects"].items()}
    for name, spec in v["derived"].items():
        data = _apply_edit(objs[spec["base"]], {"flip": spec.get("flip", [])})
        t.check("derived %s sha256" % name, sha256(data).hex() == spec["sha256Hex"],
                spec["sha256Hex"], sha256(data).hex())
        objs[name] = data
    vault = _hexb(v["vaultIdHex"])
    vks = {1: _hexb(v["vk1Hex"]), 2: _hexb(v["vk2Hex"])}
    _run_scenarios(t, v["scenarios"], objs, vault, vks)
    return t


def _queue(*chunks):
    """A fake random source that hands out the given byte strings in order (vectors fix all randomness)."""
    items = list(chunks)

    def rand(n):
        b = items.pop(0)
        assert len(b) == n, "vector random of %d bytes asked for %d" % (len(b), n)
        return b
    return rand


def _opt_hex(s):
    return _hexb(s) if s else None


def _exchange_holder(ex, held_generation=None):
    anc = ex.get("anchor")
    return dict(vaultId=None, generation=held_generation or ex["generation"], vk=_hexb(ex["vkHex"]),
                anchor=(anc["revision"], _hexb(anc["sha256Hex"])) if anc else None,
                record=_opt_hex(ex.get("passwordRecordHex")))


def verify_pairing(d):
    t = Tally("pairing.json")
    v = _load(d, "pairing.json")
    vault = _hexb(v["vaultIdHex"])
    vks = {1: _hexb(v["vk1Hex"]), 2: _hexb(v["vk2Hex"])}
    idx = _load(d, "index.json")
    objs = {k: base64.b64decode(b) for k, b in idx["objects"].items()}
    approver_dev = _hexb(v["approverDeviceIdHex"])
    exch = {e["name"]: e for e in v["exchanges"]}

    # ---- every value of each honest exchange, computed from the two random scalars
    for e in v["exchanges"]:
        n = e["name"]
        g = e["generation"]
        pid, ndev = _hexb(e["pairIdHex"]), _hexb(e["newDeviceIdHex"])
        adev = _hexb(e["approverDeviceIdHex"])
        nr, ar = _hexb(e["newRandomHex"]), _hexb(e["approverRandomHex"])
        t.check(n + " scalars valid", pair_scalar_ok(nr) and pair_scalar_ok(ar), True, False)
        yn, ya = pair_public(int.from_bytes(nr, "big")), pair_public(int.from_bytes(ar, "big"))
        t.check(n + " Yn", yn.hex() == e["newPublicHex"], e["newPublicHex"], yn.hex())
        t.check(n + " Ya", ya.hex() == e["approverPublicHex"], e["approverPublicHex"], ya.hex())
        c = pair_commitment(vault, g, pid, ndev, yn)
        t.check(n + " C", c.hex() == e["commitmentHex"], e["commitmentHex"], c.hex())
        th = pair_transcript(vault, g, pid, ndev, c, ya, adev, yn)
        t.check(n + " TH", th.hex() == e["transcriptHex"], e["transcriptHex"], th.hex())
        z1 = pair_ecdh(int.from_bytes(nr, "big"), ya, own_public=yn)
        z2 = pair_ecdh(int.from_bytes(ar, "big"), yn, own_public=ya)
        t.check(n + " Z from N", z1.hex() == e["zHex"], e["zHex"], z1.hex())
        t.check(n + " Z from A", z2.hex() == e["zHex"], e["zHex"], z2.hex())
        s, ca, cn = pair_codes(z1, th)
        t.check(n + " S", s.hex() == e["codeBytesHex"], e["codeBytesHex"], s.hex())
        t.check(n + " code A", ca == e["codeA"], e["codeA"], ca)
        t.check(n + " code N", cn == e["codeN"], e["codeN"], cn)
        anc = e.get("anchor")
        if anc:
            t.check(n + " anchor names its index object",
                    sha256(objs[anc["indexObject"]]).hex() == anc["sha256Hex"], anc["sha256Hex"], "differs")
        h = _exchange_holder(e)
        bundle = pair_build_bundle(vault, g, h["vk"], h["anchor"], h["record"])
        t.check(n + " bundle", bundle.hex() == e["bundleHex"], e["bundleHex"], bundle.hex())
        box = pair_seal_box(z1, th, bundle, _hexb(e["boxIvHex"]))
        t.check(n + " box", box.hex() == e["boxHex"] and len(box) == 324, e["boxHex"], box.hex())
        r = _run(lambda: pair_parse_bundle(bundle, vault, g))
        t.check(n + " bundle parses", r[0] == "ok", "ok", r)
        t.check(n + " vk is the generation's", h["vk"] == vks[g], True, False)

    # ---- approverRuns
    for run in v["approverRuns"]:
        e = exch[run["exchange"]]
        h = _exchange_holder(e, run.get("heldGeneration"))
        if "heldGeneration" not in run and h["generation"] != e["generation"]:
            pass
        h["vaultId"] = vault
        h["vk"] = vks[h["generation"]]
        rand = _queue(_hexb(e["approverRandomHex"]), _hexb(e["boxIvHex"]))
        a = PairApprover(h, approver_dev, rand=rand)
        for i, st in enumerate(run["steps"]):
            label = "A %s step %d %s" % (run["name"], i, st["call"])
            now = st.get("at", 0)
            call = st["call"]
            if call == "answer":
                fn = lambda: a.answer(_hexb(st.get("pairIdHex", e["pairIdHex"])),
                                      _hexb(st.get("vaultIdHex", v["vaultIdHex"])),
                                      st.get("generation", e["generation"]),
                                      _hexb(st.get("newDeviceIdHex", e["newDeviceIdHex"])),
                                      _hexb(st.get("commitmentHex", e["commitmentHex"])), now=0)
            elif call == "openReveal":
                fn = lambda: a.open_reveal(_hexb(st.get("newPublicHex", e["newPublicHex"])), now=now)
            elif call == "approve":
                fn = lambda: a.approve(st.get("code", e["codeA"]), now=now)
            else:
                t.check(label, False, "a known call", call)
                continue
            r = _run(fn)
            want = st["expect"]
            if want != "ok":
                t.expect_err(label, r, want)
            elif r[0] != "ok":
                t.check(label, False, "ok", r)
            elif call == "answer":
                t.check(label, r[1] == (_hexb(e["approverPublicHex"]), approver_dev), "Ya, device id", r[1])
            elif call == "openReveal":
                w = st.get("expectCodeA", e["codeA"])
                t.check(label, r[1] == w, w, r[1])
            else:
                t.check(label, r[1] == (_hexb(e["boxHex"]), e["codeN"]), "box and code N", "differs")

    # ---- newRuns
    for run in v["newRuns"]:
        e = exch[run["exchange"]]
        rand = _queue(_hexb(e["pairIdHex"]), _hexb(e["newDeviceIdHex"]), _hexb(e["newRandomHex"]))
        nc = PairNew(rand=rand)
        req = nc.begin(vault, e["generation"], now=0)
        t.check("N %s begin" % run["name"],
                req["commitment"].hex() == e["commitmentHex"] and req["newDeviceId"].hex() == e["newDeviceIdHex"],
                e["commitmentHex"], req["commitment"].hex())
        for i, st in enumerate(run["steps"]):
            label = "N %s step %d %s" % (run["name"], i, st["call"])
            now = st.get("at", 0)
            call = st["call"]
            if call == "reveal":
                fn = lambda: nc.reveal(_hexb(st.get("approverPublicHex", e["approverPublicHex"])),
                                       _hexb(st.get("approverDeviceIdHex", e["approverDeviceIdHex"])), now=now)
            elif call == "checkCode":
                fn = lambda: nc.check_code(st.get("code", e["codeN"]), now=now)
            elif call == "receive":
                fn = lambda: nc.receive(_hexb(st.get("boxHex", e["boxHex"])), now=now)
            else:
                t.check(label, False, "a known call", call)
                continue
            r = _run(fn)
            want = st["expect"]
            if want != "ok":
                t.expect_err(label, r, want)
            elif r[0] != "ok":
                t.check(label, False, "ok", r)
            elif call == "reveal":
                w = st.get("expectCodeA", e["codeA"])
                t.check(label, r[1] == (_hexb(e["newPublicHex"]), w), w, r[1])
            elif call == "receive":
                got, anc = r[1], e.get("anchor")
                ok = (got["vk"] == _hexb(e["vkHex"]) and got["generation"] == e["generation"]
                      and got["newDeviceId"].hex() == e["newDeviceIdHex"]
                      and got["anchor"] == ((anc["revision"], _hexb(anc["sha256Hex"])) if anc else None)
                      and got["record"] == _opt_hex(e.get("passwordRecordHex")))
                t.check(label, ok, "the exchange's VK, generation, anchor and record", "differs")
            else:
                t.check(label, True, "", "")

    # ---- scalars, public keys, codes
    for s in v["scalars"]:
        want = s["result"] == "ok"
        t.check("scalar %s" % s["randomHex"][:8] + ".." + s["randomHex"][-4:],
                pair_scalar_ok(_hexb(s["randomHex"])) == want, s["result"], not want)
    for p in v["publicKeys"]:
        got = pair_public(int.from_bytes(_hexb(p["scalarHex"]), "big")).hex()
        t.check("public key %s" % p["scalarHex"][-4:], got == p["publicHex"], p["publicHex"], got)
    for c in v["codes"]:
        r = _run(lambda: pair_read_code(c["input"]))
        if "expectError" in c:
            t.expect_err("code %r" % c["input"], r, c["expectError"])
        else:
            t.check("code %r" % c["input"], r == ("ok", c["result"]), c["result"], r)

    # ---- anchor scenarios: N's state after joining, through the 8.5 acceptance code
    h = exch["honest"]
    for sc in v["anchorScenarios"]:
        s = sc["state"]
        # some scenarios anchor at another revision (r1): the join state for each is built the same way
        st = pair_join_state(dict(anchor=(s["revision"], _hexb(s["sha256Hex"]))), _hexb(h["newDeviceIdHex"]), 1)
        t.check("anchor %s state is what joining makes" % sc["name"],
                (set(s) == {"deviceIdHex", "revision", "sha256Hex", "lastGeneration"}
                 and (st.device_id.hex(), st.revision, st.sha256.hex(), st.last_generation, st.my_last_commit,
                      st.max_seen, st.pending, st.min_generation)
                 == (s["deviceIdHex"], s["revision"], s["sha256Hex"], s["lastGeneration"], 0, {}, None, 1)),
                s, "differs")
    _run_scenarios(t, v["anchorScenarios"], objs, vault, vks)
    # no anchor: no state at all
    ns = pair_join_state(dict(anchor=None), b"\x01" * 16, 1)
    t.check("no anchor: no index state", ns.revision is None and ns.sha256 is None and ns.last_generation is None,
            "empty", "has state")

    # ---- Wycheproof: the curve library itself
    w = _load(d, os.path.join("wycheproof", "ecdh_secp256r1_ecpoint_test.json"))
    count = 0
    for grp in w["testGroups"]:
        for tc in grp["tests"]:
            count += 1
            label = "wycheproof tc%d (%s)" % (tc["tcId"], tc["comment"])
            priv = int.from_bytes(_hexb(tc["private"]), "big")
            r = _run(lambda: pair_ecdh(priv, _hexb(tc["public"])))
            if tc["result"] == "valid":
                t.check(label, r == ("ok", _hexb(tc["shared"])), tc["shared"], r)
            else:
                t.expect_err(label, r, "pair_bad_point")
    t.check("wycheproof count", count == w["numberOfTests"] == 355, 355, count)
    return t


def verify(d):
    t0 = time.time()
    bad = selftest()
    print("selftest             %s" % ("pass" if not bad else "FAIL " + "; ".join(bad)))
    failed = bool(bad)
    for fn in (verify_primitives, verify_objects, verify_password, verify_code, verify_names, verify_index, verify_walk, verify_pairing):
        t = fn(d)
        print(t.line())
        for m in t.msgs:
            print(m)
        failed = failed or t.bad > 0
    print("total time %.1f s: %s" % (time.time() - t0, "FAILED" if failed else "all passed"))
    return 1 if failed else 0


# ================================================================ CLI

def _read_secret(prompt):
    return getpass.getpass(prompt)


def cmd_unlock(a):
    vault = bytes.fromhex(a.vault_id)
    with open(a.record, "rb") as f:
        rec = f.read()
    if a.code:
        o = open_code_wrap(rec, _read_secret("Backup code: "), vault, a.min_generation)
    else:
        o = open_password_wrap(rec, _read_secret("Cloud storage password: "), vault, a.min_generation)
    print("ok generation=%d" % o["generation"])
    if a.print_vk:
        print(o["vk"].hex())
    return 0


def cmd_open(a):
    vault = bytes.fromhex(a.vault_id)
    vk_hex = a.vk_hex
    if a.vk_file:
        with open(a.vk_file, encoding="ascii") as f:
            vk_hex = f.read().strip()
    vk = bytes.fromhex(vk_hex)
    if len(vk) != 32:
        print("bad vault key length", file=sys.stderr)
        return 2
    with open(a.object, "rb") as f:
        data = f.read()
    kind = 1 if a.kind == "paper" else 2
    if kind == 1 and a.key is None:
        print("--key is required for a paper", file=sys.stderr)
        return 2
    oid = object_id(vk, vault, a.generation, kind, a.key or "")
    doc = open_object(data, vk=vk, gen=a.generation, vault_id=vault, kind=kind, obj_id=oid,
                      min_gen=a.min_generation)
    if kind == 2:  # also run the index checks (8.2, 8.4) before handing the text over
        check_index_doc(parse_strict_json(doc), vault, a.generation, vk, vault)
    with open(a.output, "wb") as f:
        f.write(doc)
    print("ok %d bytes" % len(doc))
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser(description="esv1 independent decrypter (k-0814)")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("selftest")
    p = sub.add_parser("verify")
    p.add_argument("dir")
    p = sub.add_parser("unlock")
    p.add_argument("--record", required=True)
    p.add_argument("--vault-id", required=True)
    p.add_argument("--min-generation", type=int, default=1)
    p.add_argument("--code", action="store_true", help="the record is an ESCW and a backup code is asked")
    p.add_argument("--print-vk", action="store_true")
    p = sub.add_parser("open")
    g = p.add_mutually_exclusive_group(required=True)
    g.add_argument("--vk-hex")
    g.add_argument("--vk-file")
    p.add_argument("--vault-id", required=True)
    p.add_argument("--generation", type=int, required=True)
    p.add_argument("--kind", choices=("paper", "index"), required=True)
    p.add_argument("--key")
    p.add_argument("--min-generation", type=int, default=1)
    p.add_argument("object")
    p.add_argument("-o", "--output", required=True)
    a = ap.parse_args(argv)
    try:
        if a.cmd == "selftest":
            bad = selftest()
            print("selftest: " + ("pass" if not bad else "FAIL " + "; ".join(bad)))
            return 1 if bad else 0
        if a.cmd == "verify":
            return verify(a.dir)
        if a.cmd == "unlock":
            return cmd_unlock(a)
        if a.cmd == "open":
            return cmd_open(a)
    except EsvError as e:
        print("error: %s" % e, file=sys.stderr)
        return 1
    return 2


if __name__ == "__main__":
    sys.exit(main())
