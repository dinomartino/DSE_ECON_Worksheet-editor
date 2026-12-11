#!/usr/bin/env python3
"""vault-decrypt.py: an independent decrypter for the esv1 encrypted-cloud format.

What it is
    A decrypter (not a sealer) for format `esv1`, as written in docs/design/encrypted-cloud.md.
    It opens objects (spec 6.5), password wraps (4.1, 4.5), backup codes and code wraps (5.2, 5.4),
    computer names (7), key names (3.4), the strict index JSON and its checks (8.2, 8.4), and the
    rollback / fork / chain-walk rules for accepting an index (8.5). Errors are the spec's codes (9),
    reported in the spec's order. Sealing exists only as clearly marked TEST-ONLY helpers used by
    `verify`, to prove that valid vectors re-seal byte for byte.

Provenance
    Written from the spec and the frozen vectors in vectors/esv1/ alone, 2026-12-10, task k-0814.
    It was written without reading scripts/esv1_reference.py or any other implementation.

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
    Python standard library; cryptography 51.x (AES-256-GCM; HKDF only as a cross-check in selftest);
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
    """RFC 5869 Appendix A.1 and RFC 9106 5.3. Returns a list of failure strings."""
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


def verify(d):
    t0 = time.time()
    bad = selftest()
    print("selftest             %s" % ("pass" if not bad else "FAIL " + "; ".join(bad)))
    failed = bool(bad)
    for fn in (verify_primitives, verify_objects, verify_password, verify_code, verify_names, verify_index, verify_walk):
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
