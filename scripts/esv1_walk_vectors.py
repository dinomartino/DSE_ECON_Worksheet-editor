#!/usr/bin/env python3
"""Writes vectors/esv1/index-walk.json: the amended chain walk (spec § 8.5 rule 4, 2026-12-10, u-u9f9).

Standard library only, no cryptography: every object is an index object of the frozen
vectors/esv1/index.json, or one of them with one byte changed. The expected outcomes are written
here by hand from the spec's text; no implementation produced them.

    python3 -I scripts/esv1_walk_vectors.py vectors/esv1        (refuses to overwrite)

Once written the file is frozen like the others (k-0814 follow-up).
"""
import base64
import hashlib
import json
import os
import sys

C = "27cf88d93adfefb273aa487ebba7a1eb"  # computer C of index.json (no commits of its own)

# The generation byte is header byte 59 (bytes 56-60 are u32 big-endian).
DERIVED = {
    "r3-gen0": ("r3", 0x01, "r3 (generation 1) with its generation byte set to 0"),
    "r3-gen3": ("r3", 0x02, "r3 (generation 1) claiming generation 3"),
    "r4-gen0": ("r4", 0x01, "r4 (generation 1) with its generation byte set to 0"),
    "k5-gen1": ("k5", 0x03, "k5 (generation 2) relabelled generation 1"),
}


def scenarios(sha):
    after_r2 = [
        {"object": "r1", "serverRevision": 1, "intermediates": [], "expect": "ok"},
        {"object": "r2", "serverRevision": 2, "intermediates": [], "expect": "ok"},
    ]
    key_change_state = {"deviceIdHex": C, "revision": 3, "sha256Hex": sha["r3"], "lastGeneration": 1}
    return [
        {
            "name": "honest-walk-control",
            "state": {"deviceIdHex": C},
            "steps": after_r2 + [{"object": "r4", "serverRevision": 4, "intermediates": ["r3"], "expect": "ok"}],
        },
        {
            "name": "forced-gap-generation-zero-hides-a-broken-chain",
            "state": {"deviceIdHex": C},
            "steps": after_r2 + [{
                "object": "r4-badprev", "serverRevision": 4, "intermediates": ["r3-gen0"],
                "expect": "index_chain_break",
                "note": "the attack the amendment closes: before it, r3's generation byte set to 0 made the walk stop with chain_gap and r4-badprev (prev is not r3) was accepted",
            }],
        },
        {
            "name": "forced-gap-generation-zero-on-an-honest-index",
            "state": {"deviceIdHex": C},
            "steps": after_r2 + [{
                "object": "r4", "serverRevision": 4, "intermediates": ["r3-gen0"],
                "expect": "index_chain_break",
                "note": "x = 0 < lastGeneration = 1: refused before any key is picked",
            }],
        },
        {
            "name": "intermediate-claims-a-newer-generation",
            "state": {"deviceIdHex": C},
            "steps": after_r2 + [{"object": "r4", "serverRevision": 4, "intermediates": ["r3-gen3"], "expect": "index_chain_break"}],
        },
        {
            "name": "key-change-with-the-old-key-honest",
            "state": dict(key_change_state),
            "readerGeneration": 2,
            "previousGeneration": 1,
            "steps": [{"object": "k6", "serverRevision": 6, "intermediates": ["r4", "k5"], "expect": "ok"}],
        },
        {
            "name": "key-change-with-the-old-key-forged-generation-zero",
            "state": dict(key_change_state),
            "readerGeneration": 2,
            "previousGeneration": 1,
            "steps": [{"object": "k6", "serverRevision": 6, "intermediates": ["r4-gen0", "k5"], "expect": "index_chain_break"}],
        },
        {
            "name": "key-change-with-the-old-key-new-object-relabelled-old",
            "state": dict(key_change_state),
            "readerGeneration": 2,
            "previousGeneration": 1,
            "steps": [{
                "object": "k6", "serverRevision": 6, "intermediates": ["r4", "k5-gen1"],
                "expect": "index_chain_break",
                "note": "x = 1 is the kept previous generation, so k5-gen1 is opened with the old VK and fails",
            }],
        },
        {
            "name": "key-change-without-the-old-key-honest-gap",
            "state": dict(key_change_state),
            "readerGeneration": 2,
            "steps": [{
                "object": "k6", "serverRevision": 6, "intermediates": ["r4", "k5"], "expect": "ok:chain_gap",
                "note": "the gap the spec keeps: lastGeneration 1 <= x = 1 < 2 and no key for generation 1",
            }],
        },
        {
            "name": "key-change-without-the-old-key-forged-generation-zero",
            "state": dict(key_change_state),
            "readerGeneration": 2,
            "steps": [{"object": "k6", "serverRevision": 6, "intermediates": ["r4-gen0", "k5"], "expect": "index_chain_break"}],
        },
        {
            "name": "key-change-without-the-old-key-later-objects-unchecked",
            "state": dict(key_change_state),
            "readerGeneration": 2,
            "steps": [{
                "object": "k6", "serverRevision": 6, "intermediates": ["r4", "k5-gen1"], "expect": "ok:chain_gap",
                "note": "what is left (spec § 8.5 rule 4 step 4): the walk stops at r4, the first object it has no key for, so k5-gen1 is never looked at",
            }],
        },
        {
            "name": "last-generation-moves-with-each-accept",
            "state": dict(key_change_state),
            "readerGeneration": 2,
            "previousGeneration": 1,
            "steps": [
                {"object": "k5", "serverRevision": 5, "intermediates": ["r4"], "expect": "ok"},
                {"object": "k6", "serverRevision": 6, "intermediates": [], "expect": "ok"},
            ],
        },
    ]


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    folder = sys.argv[1]
    out = os.path.join(folder, "index-walk.json")
    if os.path.exists(out):
        sys.exit(f"{out} exists: vector files are frozen, never regenerated")
    with open(os.path.join(folder, "index.json"), encoding="utf-8") as f:
        base = json.load(f)
    objects = {k: base64.b64decode(v) for k, v in base["objects"].items()}
    sha = {k: hashlib.sha256(v).hexdigest() for k, v in objects.items()}
    derived = {}
    for name, (src, xor, why) in DERIVED.items():
        b = bytearray(objects[src])
        b[59] ^= xor
        derived[name] = {"base": src, "flip": [{"offset": 59, "xor": f"{xor:02x}"}],
                         "sha256Hex": hashlib.sha256(bytes(b)).hexdigest(), "why": why}
    doc = {
        "vaultIdHex": base["vaultIdHex"],
        "vk1Hex": base["vk1Hex"],
        "vk2Hex": base["vk2Hex"],
        "description": (
            "The amended chain walk (spec § 8.5 rule 4, amended 2026-12-10 with the user's OK, u-u9f9). "
            "Objects are named from index.json's 'objects', or from 'derived' here: an index.json object with "
            "the listed byte XORed (check the result's SHA-256). Scenarios read exactly as index.json's (see "
            "README.md: state, steps, readerGeneration, previousGeneration, intermediates, expect), and every "
            "state with a 'revision' also gives 'lastGeneration', the generation of that last accepted index. "
            "Under the amended rules index.json's own scenarios still pass, read with lastGeneration = 1."
        ),
        "objectsFrom": "index.json",
        "derived": derived,
        "scenarios": scenarios(sha),
    }
    with open(out, "x", encoding="utf-8") as f:
        json.dump(doc, f, indent=2, ensure_ascii=False)
        f.write("\n")
    print(f"wrote {out}: {len(derived)} derived objects, {len(doc['scenarios'])} scenarios")


if __name__ == "__main__":
    main()
