//! Property tests: seal → open round-trips, and any single flipped byte, any cut, any
//! appended byte makes opening fail (never returns plaintext). Fixed seed via proptest's
//! deterministic runner, so a red run is the code's fault.

use proptest::prelude::*;
use proptest::test_runner::{Config, RngAlgorithm, TestRng, TestRunner};

use super::backup_code::{self, CodeSecret};
use super::device_name;
use super::index::{accept_index, open_index, AcceptInput, AcceptNote, IndexDraft, IndexState, ReaderKeys};
use super::json::{self, Json};
use super::kdf::{index_object_id, paper_object_id, sha256, Kind};
use super::object::{open_object, seal_object, CHUNK_LEN};
use super::{Key32, VaultKeys};

const VAULT: [u8; 16] = [7; 16];

fn keys(g: u32) -> VaultKeys {
    VaultKeys { vault_id: VAULT, generation: g, vk: Key32([g as u8; 32]), min_generation: g }
}

fn runner(cases: u32) -> TestRunner {
    let config = Config { cases, failure_persistence: None, ..Config::default() };
    TestRunner::new_with_rng(config, TestRng::from_seed(RngAlgorithm::ChaCha, &[14u8; 32]))
}

/// Document sizes around the chunk boundary and Padmé's steps, plus small random ones.
fn doc_len() -> impl Strategy<Value = usize> {
    // The stream is 8 + L before padding: 65,528 bytes of document fill one chunk exactly.
    let edge = CHUNK_LEN - 8;
    prop_oneof![
        0usize..300,
        (edge - 40)..(edge + 40),
        (2 * CHUNK_LEN - 60)..(2 * CHUNK_LEN + 20),
        prop::sample::select(vec![1usize, 7, 8, 9, 120, 121, 1000, 4096, 100_000]),
    ]
}

#[test]
fn objects_round_trip() {
    runner(48)
        .run(&(doc_len(), any::<u64>(), 1u32..3), |(len, seed, g)| {
            let k = keys(g);
            let doc: Vec<u8> = (0..len).map(|i| (seed.wrapping_mul(i as u64 + 1) >> 7) as u8).collect();
            let id = paper_object_id(&k.vk, &VAULT, g, "p.worksheet.json").unwrap();
            let first = seal_object(&k, Kind::Paper, &id, &doc, None).unwrap();
            prop_assert_eq!(open_object(&first, &k, Kind::Paper, &id).unwrap(), doc.clone());
            // A later upload copies the DK wrap and gets a fresh N.
            let second = seal_object(&k, Kind::Paper, &id, &doc, Some(&first)).unwrap();
            prop_assert_eq!(&first[60..152], &second[60..152]);
            prop_assert_ne!(&first[152..184], &second[152..184]);
            prop_assert_eq!(open_object(&second, &k, Kind::Paper, &id).unwrap(), doc);
            Ok(())
        })
        .unwrap();
}

#[test]
fn any_flipped_byte_cut_or_append_fails() {
    let k = keys(1);
    let id = paper_object_id(&k.vk, &VAULT, 1, "p.worksheet.json").unwrap();
    let doc: Vec<u8> = (0..(CHUNK_LEN + 300)).map(|i| (i * 31) as u8).collect();
    let obj = seal_object(&k, Kind::Paper, &id, &doc, None).unwrap();
    runner(400)
        .run(&(0..obj.len(), 1u8..=255), |(at, x)| {
            let mut bad = obj.clone();
            bad[at] ^= x;
            prop_assert!(open_object(&bad, &k, Kind::Paper, &id).is_err(), "flip at {} opened", at);
            Ok(())
        })
        .unwrap();
    runner(200)
        .run(&(0..obj.len()), |cut| {
            prop_assert!(open_object(&obj[..cut], &k, Kind::Paper, &id).is_err(), "cut at {} opened", cut);
            Ok(())
        })
        .unwrap();
    runner(50)
        .run(&prop::collection::vec(any::<u8>(), 1..40), |tail| {
            let mut long = obj.clone();
            long.extend(tail);
            prop_assert!(open_object(&long, &k, Kind::Paper, &id).is_err());
            Ok(())
        })
        .unwrap();
}

/// § 6.5 step 9 at its edges: an object one generation ahead of the VK held is
/// `unknown_generation` (the vectors flip to two ahead), one behind is `old_generation`.
#[test]
fn generation_one_ahead_or_behind() {
    let (k1, k2) = (keys(1), keys(2));
    let id2 = paper_object_id(&k2.vk, &VAULT, 2, "p.worksheet.json").unwrap();
    let obj2 = seal_object(&k2, Kind::Paper, &id2, b"x", None).unwrap();
    assert_eq!(open_object(&obj2, &k1, Kind::Paper, &id2).unwrap_err(), super::VaultError::UnknownGeneration);
    let id1 = paper_object_id(&k1.vk, &VAULT, 1, "p.worksheet.json").unwrap();
    let obj1 = seal_object(&k1, Kind::Paper, &id1, b"x", None).unwrap();
    assert_eq!(open_object(&obj1, &k2, Kind::Paper, &id1).unwrap_err(), super::VaultError::OldGeneration);
}

#[test]
fn every_byte_of_a_small_object_is_covered() {
    let k = keys(1);
    let id = paper_object_id(&k.vk, &VAULT, 1, "a.worksheet.json").unwrap();
    let obj = seal_object(&k, Kind::Paper, &id, b"{\"id\":\"a\"}", None).unwrap();
    for at in 0..obj.len() {
        let mut bad = obj.clone();
        bad[at] ^= 0x01;
        assert!(open_object(&bad, &k, Kind::Paper, &id).is_err(), "flip at {at}");
    }
}

#[test]
fn records_round_trip_and_refuse_flips() {
    let k = keys(1);
    // Code wraps: cheap, so every byte.
    let secret = CodeSecret([0x5a; 16]);
    let code = backup_code::encode(&secret);
    let (rec, _) = backup_code::seal_code_wrap(&secret, &VAULT, 1, &k.vk).unwrap();
    assert_eq!(backup_code::open_code_wrap(&rec, &code, &VAULT, 1).unwrap().vk.as_bytes(), k.vk.as_bytes());
    for at in 0..rec.len() {
        let mut bad = rec.clone();
        bad[at] ^= 0x10;
        assert!(backup_code::open_code_wrap(&bad, &code, &VAULT, 1).is_err(), "code wrap flip at {at}");
    }
    // Computer names.
    let dev = [3u8; 16];
    runner(40)
        .run(&"\\PC{1,60}", |name| {
            let rec = device_name::seal_device_name(&k, &dev, &name).unwrap();
            let nfc: String = unicode_normalization::UnicodeNormalization::nfc(name.as_str()).collect();
            prop_assert_eq!(device_name::open_device_name(&rec, &k, &dev).unwrap(), nfc);
            Ok(())
        })
        .unwrap();
    let rec = device_name::seal_device_name(&k, &dev, "Staff room 教員室").unwrap();
    for at in 0..rec.len() {
        let mut bad = rec.clone();
        bad[at] ^= 0x01;
        assert!(device_name::open_device_name(&bad, &k, &dev).is_err(), "name flip at {at}");
    }
}

#[test]
fn password_wrap_round_trip_and_flips() {
    use super::password::{open_password_wrap, password_text, seal_password_wrap, KdfSettings};
    let k = keys(1);
    let floor = KdfSettings { memory_kib: 65_536, passes: 3, lanes: 4 };
    let pw = password_text("a long cloud storage password").unwrap();
    let (rec, _) = seal_password_wrap(&pw, &VAULT, 1, floor, &k.vk).unwrap();
    assert_eq!(open_password_wrap(&rec, "a long cloud storage password", &VAULT, 1).unwrap().vk.as_bytes(), k.vk.as_bytes());
    // One flip in each field (an Argon2id each: a handful, not every byte).
    for at in [0usize, 4, 5, 6, 8, 24, 28, 32, 36, 40, 71, 72, 103, 104, 115, 116, 163] {
        let mut bad = rec.clone();
        bad[at] ^= 0x01;
        assert!(open_password_wrap(&bad, "a long cloud storage password", &VAULT, 1).is_err(), "flip at {at}");
    }
}

#[test]
fn backup_code_check_digits_catch_every_single_typo_and_swap() {
    runner(64)
        .run(&any::<[u8; 16]>(), |b| {
            let secret = CodeSecret(b);
            let code: Vec<u8> = backup_code::encode(&secret).bytes().filter(|&c| c != b'-').collect();
            prop_assert_eq!(backup_code::decode(std::str::from_utf8(&code).unwrap()).unwrap(), secret);
            let alphabet = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
            for i in 0..code.len() {
                for &a in alphabet {
                    if a == code[i] {
                        continue;
                    }
                    let mut t = code.clone();
                    t[i] = a;
                    prop_assert!(backup_code::decode(std::str::from_utf8(&t).unwrap()).is_err());
                }
                if i + 1 < code.len() && code[i] != code[i + 1] {
                    let mut t = code.clone();
                    t.swap(i, i + 1);
                    prop_assert!(backup_code::decode(std::str::from_utf8(&t).unwrap()).is_err());
                }
            }
            Ok(())
        })
        .unwrap();
}

#[test]
fn strict_json_round_trips_its_own_output() {
    let leaf = prop_oneof![
        Just(Json::Null),
        any::<bool>().prop_map(Json::Bool),
        (0u64..=json::MAX_INT).prop_map(Json::Int),
        "\\PC{0,12}".prop_map(Json::Str),
    ];
    let value = leaf.prop_recursive(4, 32, 6, |inner| {
        prop_oneof![
            prop::collection::vec(inner.clone(), 0..5).prop_map(Json::Arr),
            prop::collection::btree_map("[a-z]{1,4}", inner, 0..5).prop_map(|m| Json::Obj(m.into_iter().collect())),
        ]
    });
    runner(200)
        .run(&value, |v| {
            prop_assert_eq!(json::parse(v.to_text().as_bytes()), Some(v));
            Ok(())
        })
        .unwrap();
    for bad in ["{\"a\":1,\"a\":2}", "2.0", "2e0", "-1", "01", "NaN", "\"\\ud800\"", "\u{feff}{}", "[1,]", "{\"a\":1}x", "9007199254740992"] {
        assert_eq!(json::parse(bad.as_bytes()), None, "{bad:?}");
    }
    assert_eq!(json::parse(b"9007199254740991"), Some(Json::Int(json::MAX_INT)));
    // Depth: no value deeper than 64, the top-level value being depth 0 (same rule in the
    // TypeScript mirror and scripts/vault-decrypt.py).
    let nest = |n: usize, inner: &str| format!("{}{inner}{}", "[".repeat(n), "]".repeat(n));
    assert!(json::parse(nest(65, "").as_bytes()).is_some());
    assert_eq!(json::parse(nest(65, "1").as_bytes()), None);
    assert_eq!(json::parse(nest(66, "").as_bytes()), None);
    assert_eq!(json::parse("\"\\ud83d\\ude00\"".as_bytes()), Some(Json::Str("😀".into())));
}

/// A chain written by two computers, accepted revision by revision, with unknown fields
/// carried forward and a replaced entry losing its own.
#[test]
fn index_chain_written_and_accepted() {
    let k = keys(1);
    let (a, b, c) = ([0xaa; 16], [0xbb; 16], [0xcc; 16]);
    let index_id = index_object_id(&k.vk, &VAULT, 1);
    let reader = ReaderKeys { vault_id: VAULT, generation: 1, vk: k.vk.clone(), previous: None };
    let mut state = IndexState::new(a, 1);

    let mut draft = IndexDraft::first(&VAULT, 1, &a, &[1; 32], None);
    let pid = paper_object_id(&k.vk, &VAULT, 1, "x.worksheet.json").unwrap();
    draft.put("x.worksheet.json", &pid, &[2; 32], 100, vec![("title".into(), Json::Str("T".into())), ("thumb".into(), Json::Int(5))]).unwrap();
    let mut prev_obj = seal_object(&k, Kind::Index, &index_id, &draft.to_bytes(), None).unwrap();
    state.pending = Some((1, sha256(&prev_obj)));
    let acc = accept_index(&state, &reader, &AcceptInput { object: &prev_obj, server_revision: 1, intermediates: None, pending_object: None, now: 0 }).unwrap();
    state = acc.state;
    assert_eq!((state.my_last_commit, state.pending), (1, None));
    let mut doc = acc.index;

    let mut objects = vec![prev_obj.clone()];
    for r in 2..=6u64 {
        let writer = if r % 2 == 0 { b } else { c };
        let mut next = IndexDraft::next(&doc, &sha256(&prev_obj), &writer);
        if r == 2 {
            let mut top = doc.json.clone();
            top.set("futureTop", Json::Bool(true));
            next = IndexDraft::next(&super::index::check_index(top.to_text().as_bytes(), &VAULT, 1, &super::kdf::id_key(&k.vk, &VAULT, 1)).unwrap(), &sha256(&prev_obj), &writer);
        }
        if r == 4 {
            next.put("x.worksheet.json", &pid, &[4; 32], 120, vec![]).unwrap();
        }
        if r == 5 {
            assert!(next.delete("x.worksheet.json"));
        }
        let obj = seal_object(&k, Kind::Index, &index_id, &next.to_bytes(), Some(&prev_obj)).unwrap();
        doc = open_index(&obj, &k).unwrap();
        assert_eq!(doc.revision, r);
        assert_eq!(doc.json.get("futureTop").is_some(), r >= 2, "unknown top-level field carried");
        let thumb = doc.json.get("entries").and_then(|e| match e { Json::Arr(a) => a[0].get("thumb").cloned(), _ => None });
        assert_eq!(thumb.is_some(), r < 4, "entry's unknown field dropped only when its object changed");
        objects.push(obj.clone());
        prev_obj = obj;
    }
    // A walks from revision 1 to 6 with the intermediates.
    let inter: Vec<&[u8]> = objects[1..5].iter().map(|o| o.as_slice()).collect();
    let acc = accept_index(&state, &reader, &AcceptInput { object: &objects[5], server_revision: 6, intermediates: Some(&inter), pending_object: None, now: 10 })
        .unwrap();
    assert_eq!(acc.note, AcceptNote::None);
    assert_eq!(acc.state.accepted.unwrap().0, 6);
    assert!(acc.index.entries[0].deleted);
    // …and any one intermediate swapped for another breaks the chain.
    let mut swapped = inter.clone();
    swapped.swap(1, 2);
    assert!(accept_index(&state, &reader, &AcceptInput { object: &objects[5], server_revision: 6, intermediates: Some(&swapped), pending_object: None, now: 10 }).is_err());
}
