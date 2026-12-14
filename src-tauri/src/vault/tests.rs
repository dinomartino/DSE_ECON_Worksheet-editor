//! Every frozen vector in `vectors/esv1/` (spec § 10), plus RFC 5869 Appendix A.1 and
//! RFC 9106 § 5.3. The vectors never change: if one fails, the code (or the spec) is wrong.

use std::collections::BTreeMap;
use std::path::PathBuf;

use base64::Engine as _;
use serde_json::Value;

use super::backup_code::{self, CodeSecret};
use super::bytes::{from_hex_exact, to_hex};
use super::device_name;
use super::index::{accept_index, AcceptInput, AcceptNote, IndexState, ReaderKeys};
use super::kdf::{self, Kind};
use super::object::{self, DkWrap};
use super::padme::padme;
use super::password::{self, KdfSettings, NewPasswordRule, PasswordWrapParams};
use super::pair;
use super::{Key32, VaultError, VaultKeys};

fn load(name: &str) -> Value {
    let p = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../vectors/esv1").join(name);
    serde_json::from_str(&std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{}: {e}", p.display()))).unwrap()
}

fn hex(v: &Value) -> Vec<u8> {
    let s = v.as_str().expect("hex string");
    assert!(s.len() % 2 == 0);
    (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
}
fn hex_n<const N: usize>(v: &Value) -> [u8; N] {
    hex(v).try_into().expect("length")
}
fn b64(v: &Value) -> Vec<u8> {
    base64::engine::general_purpose::STANDARD.decode(v.as_str().unwrap()).unwrap()
}
fn s(v: &Value) -> &str {
    v.as_str().unwrap()
}
fn u(v: &Value) -> u64 {
    v.as_u64().unwrap()
}

struct Common {
    vault: [u8; 16],
    vk1: Key32,
    vk2: Key32,
}

fn common(d: &Value) -> Common {
    Common { vault: hex_n(&d["vaultIdHex"]), vk1: Key32(hex_n(&d["vk1Hex"])), vk2: Key32(hex_n(&d["vk2Hex"])) }
}

impl Common {
    fn vk(&self, g: u32) -> Key32 {
        match g {
            1 => self.vk1.clone(),
            2 => self.vk2.clone(),
            _ => panic!("no VK for generation {g}"),
        }
    }
    /// The default reader (README § The default reader), or the vector's `reader`.
    fn reader(&self, v: &Value) -> VaultKeys {
        let (g, min) = match v.get("reader") {
            Some(r) if !r.is_null() => {
                let g = u(&r["generation"]) as u32;
                (g, r.get("minGeneration").map_or(g, |m| u(m) as u32))
            }
            _ => (1, 1),
        };
        VaultKeys { vault_id: self.vault, generation: g, vk: self.vk(g), min_generation: min }
    }
}

fn expect_err<T: std::fmt::Debug>(name: &str, got: Result<T, VaultError>, want: &Value) {
    match got {
        Err(e) => assert_eq!(e.code(), s(want), "{name}"),
        Ok(v) => panic!("{name}: expected {}, got Ok({v:?})", s(want)),
    }
}

// ---------------------------------------------------------------- RFCs

#[test]
fn rfc5869_appendix_a1_hkdf_sha256() {
    use hkdf::Hkdf;
    let ikm = [0x0bu8; 22];
    let salt: Vec<u8> = (0x00..=0x0c).collect();
    let info: Vec<u8> = (0xf0..=0xf9).collect();
    let (prk, hk) = Hkdf::<sha2_011::Sha256>::extract(Some(&salt), &ikm);
    assert_eq!(to_hex(&prk), "077709362c2e32df0ddc3f0dc47bba6390b6c73bb50f9c3122ec844ad7c2b3e5");
    let mut okm = [0u8; 42];
    hk.expand(&info, &mut okm).unwrap();
    assert_eq!(
        to_hex(&okm),
        "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865"
    );
}

#[test]
fn rfc9106_section_5_3_argon2id() {
    let tag = password::argon2id(
        &[0x01; 32],
        &[0x02; 16],
        KdfSettings { memory_kib: 32, passes: 3, lanes: 4 },
        Some(&[0x03; 8]),
        Some(&[0x04; 12]),
    )
    .unwrap();
    assert_eq!(to_hex(tag.as_bytes()), "0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659");
}

// ---------------------------------------------------------------- primitives.json

#[test]
fn primitives() {
    let d = load("primitives.json");
    let c = common(&d);
    for v in d["kdf"].as_array().unwrap() {
        let out = kdf::kdf(&hex(&v["ikmHex"]), s(&v["label"]), &hex(&v["contextHex"]));
        assert_eq!(to_hex(out.as_bytes()), s(&v["outputHex"]), "kdf {}", s(&v["label"]));
    }
    for v in d["objectIds"].as_array().unwrap() {
        let g = u(&v["generation"]) as u32;
        let id = match u(&v["kind"]) {
            1 => kdf::paper_object_id(&c.vk(g), &c.vault, g, s(&v["key"])).unwrap(),
            2 => kdf::index_object_id(&c.vk(g), &c.vault, g),
            k => panic!("kind {k}"),
        };
        assert_eq!(to_hex(&id), s(&v["objectIdHex"]), "object id {}", s(&v["key"]));
    }
    for v in d["proofKeys"].as_array().unwrap() {
        let g = u(&v["generation"]) as u32;
        assert_eq!(to_hex(kdf::proof_key(&c.vk(g), &c.vault, g).as_bytes()), s(&v["proofKeyHex"]));
    }
    for v in d["padme"].as_array().unwrap() {
        assert_eq!(padme(u(&v["length"])), u(&v["padme"]), "padme({})", u(&v["length"]));
    }
    assert_eq!(object::MAX_DOC, u(&d["maxDoc"]));
    assert_eq!(object::max_body(), u(&d["maxBody"]));
    for k in d["badKeys"].as_array().unwrap() {
        assert_eq!(kdf::check_key_name(s(k)), Err(VaultError::BadKey), "{:?}", s(k));
        assert_eq!(kdf::paper_object_id(&c.vk1, &c.vault, 1, s(k)).unwrap_err(), VaultError::BadKey);
    }
}

// ---------------------------------------------------------------- objects.json

fn expected_object_id(c: &Common, reader: &VaultKeys, kind: u64, key: &str, edited: &[u8]) -> [u8; 32] {
    if key == "__header__" {
        return edited[24..56].try_into().unwrap();
    }
    match kind {
        1 => kdf::paper_object_id(&reader.vk, &c.vault, reader.generation, key).unwrap(),
        _ => kdf::index_object_id(&reader.vk, &c.vault, reader.generation),
    }
}

fn kind_of(k: u64) -> Kind {
    Kind::from_byte(k as u8).unwrap()
}

#[test]
fn objects() {
    let d = load("objects.json");
    let c = common(&d);
    let mut bases: BTreeMap<String, Vec<u8>> = BTreeMap::new();
    for v in d["valid"].as_array().unwrap() {
        let name = s(&v["name"]);
        let obj = b64(&v["objectB64"]);
        assert_eq!(to_hex(&kdf::sha256(&obj)), s(&v["objectSha256Hex"]), "{name}");
        let reader = c.reader(v);
        assert_eq!(reader.generation as u64, u(&v["generation"]));
        let id = expected_object_id(&c, &reader, u(&v["kind"]), s(&v["key"]), &obj);
        assert_eq!(to_hex(&id), s(&v["objectIdHex"]), "{name}");
        let doc = object::open_object(&obj, &reader, kind_of(u(&v["kind"])), &id).unwrap_or_else(|e| panic!("{name}: {e}"));
        assert_eq!(doc, b64(&v["documentB64"]), "{name}");

        // Re-sealing with the same DK, IV and N gives the same bytes.
        let dk = Key32(hex_n(&v["dkHex"]));
        let iv: [u8; 12] = obj[92..104].try_into().unwrap();
        let n: [u8; 32] = obj[152..184].try_into().unwrap();
        let again = object::seal_object_with(&reader, kind_of(u(&v["kind"])), &id, &doc, &dk, DkWrap::New { iv }, &n).unwrap();
        assert!(again == obj, "{name}: re-seal differs");
        let wrap: [u8; 92] = obj[60..152].try_into().unwrap();
        let copied = object::seal_object_with(&reader, kind_of(u(&v["kind"])), &id, &doc, &dk, DkWrap::Copy(wrap), &n).unwrap();
        assert!(copied == obj, "{name}: re-seal with the DK wrap copied differs");
        bases.insert(name.to_string(), obj);
    }
    // The second upload copied the first one's DK wrap byte for byte (§ 6.3).
    assert_eq!(bases["small"][60..152], bases["small-second-upload"][60..152]);
    assert_ne!(bases["small"][152..184], bases["small-second-upload"][152..184]);

    for v in d["mustFail"].as_array().unwrap() {
        let name = s(&v["name"]);
        let base = &bases[s(&v["base"])];
        let edit = &v["edit"];
        let mut obj: Vec<u8> = match edit.get("slices") {
            Some(sl) => sl.as_array().unwrap().iter().flat_map(|r| base[u(&r[0]) as usize..u(&r[1]) as usize].to_vec()).collect(),
            None => base.clone(),
        };
        for f in edit.get("flip").and_then(Value::as_array).into_iter().flatten() {
            obj[u(&f["offset"]) as usize] ^= hex(&f["xor"])[0];
        }
        if let Some(a) = edit.get("appendHex") {
            obj.extend(hex(a));
        }
        assert_eq!(to_hex(&kdf::sha256(&obj)), s(&v["resultSha256Hex"]), "{name}: edit");
        let reader = c.reader(v);
        let id = expected_object_id(&c, &reader, u(&v["expectKind"]), s(&v["expectKey"]), &obj);
        expect_err(name, object::open_object(&obj, &reader, kind_of(u(&v["expectKind"])), &id), &v["expectError"]);
    }
    for v in d["mustFailWhole"].as_array().unwrap() {
        let name = s(&v["name"]);
        let obj = b64(&v["objectB64"]);
        let reader = c.reader(v);
        let id = expected_object_id(&c, &reader, u(&v["expectKind"]), s(&v["expectKey"]), &obj);
        expect_err(name, object::open_object(&obj, &reader, kind_of(u(&v["expectKind"])), &id), &v["expectError"]);
    }
}

// ---------------------------------------------------------------- password-wrap.json

fn password_of(v: &Value) -> Result<password::PasswordText, VaultError> {
    match v.get("passwordUtf16Hex") {
        Some(h) => {
            let b = hex(h);
            let units: Vec<u16> = b.chunks(2).map(|p| u16::from_be_bytes([p[0], p[1]])).collect();
            password::password_text_from_utf16(&units)
        }
        None => password::password_text(s(&v["password"])),
    }
}

#[test]
fn password_wraps() {
    let d = load("password-wrap.json");
    let c = common(&d);
    for v in d["valid"].as_array().unwrap() {
        let name = s(&v["name"]);
        let record = hex(&v["recordHex"]);
        let got = password::open_password_wrap(&record, s(&v["password"]), &c.vault, 1).unwrap_or_else(|e| panic!("{name}: {e}"));
        assert_eq!(got.generation as u64, u(&v["generation"]), "{name}");
        assert_eq!(to_hex(got.vk.as_bytes()), s(&v["vkHex"]), "{name}");

        let st = &v["settings"];
        let params = PasswordWrapParams {
            vault_id: c.vault,
            generation: got.generation,
            settings: KdfSettings { memory_kib: u(&st["memoryKiB"]) as u32, passes: u(&st["passes"]) as u32, lanes: u(&st["lanes"]) as u32 },
            salt: record[40..72].try_into().unwrap(),
        };
        assert_eq!(params.q()[..], record[..72], "{name}: Q");
        let pw = password::password_text(s(&v["password"])).unwrap();
        let keys = password::derive_password_keys(&pw, &params).unwrap();
        assert_eq!(to_hex(keys.pk.as_bytes()), s(&v["passwordKeyHex"]), "{name}: PK");
        assert_eq!(to_hex(keys.wrap_key.as_bytes()), s(&v["wrapKeyHex"]), "{name}: wrap key");
        assert_eq!(to_hex(keys.unlock_proof.as_bytes()), s(&v["unlockProofHex"]), "{name}: unlock proof");
        let iv: [u8; 12] = record[104..116].try_into().unwrap();
        let (again, proof) = password::seal_password_wrap_with(&pw, &params, &got.vk, &iv).unwrap();
        assert_eq!(to_hex(&again), s(&v["recordHex"]), "{name}: re-seal");
        assert_eq!(to_hex(proof.as_bytes()), s(&v["unlockProofHex"]));
    }
    for v in d["mustFail"].as_array().unwrap() {
        let name = s(&v["name"]);
        let record = hex(&v["recordHex"]);
        let vault: [u8; 16] = hex_n(&v["expectVaultIdHex"]);
        let min = u(&v["minGeneration"]) as u32;
        let got = password_of(v).and_then(|pw| password::open_password_wrap_checked(&record, &pw, &vault, min));
        expect_err(name, got, &v["expectError"]);
    }
    for v in d["newPasswordRule"].as_array().unwrap() {
        let want = match s(&v["result"]) {
            "ok" => NewPasswordRule::Ok,
            "too_short" => NewPasswordRule::TooShort,
            r => panic!("{r}"),
        };
        assert_eq!(password::check_new_password(s(&v["password"])), Ok(want), "{:?}", s(&v["password"]));
    }
}

/// § 4.3's default for new wraps, frozen 2026-12-10 (u-q6g4): 256 MiB, 3 passes, 4 lanes. It is the
/// settings of the frozen vector `provisional-default-256MiB` (named before the freeze), passes the
/// floor and ceiling and RFC 9106 § 7.2's pass rule, and a wrap sealed with it opens. One step below
/// the floor on either axis is still refused before Argon2id.
#[test]
fn default_settings_are_frozen() {
    let def = password::DEFAULT_SETTINGS;
    assert_eq!(def, KdfSettings { memory_kib: 262_144, passes: 3, lanes: 4 });
    assert_eq!(password::check_settings(def), Ok(()));
    assert!(i64::from(def.passes) > i64::from((u64::from(def.memory_kib) * 1024).ilog2()) - 26, "RFC 9106 § 7.2");

    let d = load("password-wrap.json");
    let c = common(&d);
    let v = d["valid"].as_array().unwrap().iter().find(|v| s(&v["name"]) == "provisional-default-256MiB").expect("default vector");
    let record = hex(&v["recordHex"]);
    let mut want = Vec::new();
    for n in [def.memory_kib, def.passes, def.lanes] {
        want.extend_from_slice(&n.to_be_bytes());
    }
    assert_eq!(record[28..40], want[..], "the vector's m, t, p are the default");

    let pw = password::password_text("correct horse battery staple 2026").unwrap();
    let vk = Key32([7u8; 32]);
    let (sealed, _) = password::seal_password_wrap(&pw, &c.vault, 1, def, &vk).unwrap();
    assert_eq!(sealed[28..40], want[..]);
    let got = password::open_password_wrap(&sealed, "correct horse battery staple 2026", &c.vault, 1).unwrap();
    assert_eq!(got.vk.as_bytes(), vk.as_bytes());

    for weaker in [KdfSettings { memory_kib: 65_535, ..def }, KdfSettings { passes: 2, ..def }] {
        assert_eq!(password::check_settings(weaker), Err(VaultError::WeakKdfSettings), "{weaker:?}");
        assert_eq!(password::seal_password_wrap(&pw, &c.vault, 1, weaker, &vk).map(|_| ()), Err(VaultError::WeakKdfSettings), "{weaker:?}");
    }
}

// ---------------------------------------------------------------- backup-code.json

#[test]
fn backup_codes() {
    let d = load("backup-code.json");
    let c = common(&d);
    for v in d["encode"].as_array().unwrap() {
        let secret = CodeSecret(hex_n(&v["secretHex"]));
        assert_eq!(backup_code::encode(&secret), s(&v["code"]));
        assert_eq!(backup_code::decode(s(&v["code"])).unwrap(), secret);
    }
    for v in d["decodeOk"].as_array().unwrap() {
        assert_eq!(backup_code::decode(s(&v["input"])).unwrap().0, hex_n::<16>(&v["secretHex"]), "{:?}", s(&v["input"]));
    }
    for v in d["decodeFail"].as_array().unwrap() {
        expect_err(s(&v["input"]), backup_code::decode(s(&v["input"])), &v["expectError"]);
    }
    for v in d["valid"].as_array().unwrap() {
        let record = hex(&v["recordHex"]);
        let got = backup_code::open_code_wrap(&record, s(&v["code"]), &c.vault, 1).unwrap();
        assert_eq!(got.generation as u64, u(&v["generation"]));
        assert_eq!(to_hex(got.vk.as_bytes()), s(&v["vkHex"]));
        let secret = backup_code::decode(s(&v["code"])).unwrap();
        let keys = backup_code::derive_code_keys(&secret, &record[..28]);
        assert_eq!(to_hex(keys.wrap_key.as_bytes()), s(&v["wrapKeyHex"]));
        assert_eq!(to_hex(keys.unlock_proof.as_bytes()), s(&v["unlockProofHex"]));
        assert_eq!(
            to_hex(backup_code::code_unlock_proof(&secret, &c.vault, got.generation).as_bytes()),
            s(&v["unlockProofHex"])
        );
        let iv: [u8; 12] = record[60..72].try_into().unwrap();
        let (again, _) = backup_code::seal_code_wrap_with(&secret, &c.vault, got.generation, &got.vk, &iv);
        assert_eq!(again, record, "code wrap re-seal");
    }
    for v in d["mustFail"].as_array().unwrap() {
        let name = s(&v["name"]);
        let got = backup_code::open_code_wrap(
            &hex(&v["recordHex"]),
            s(&v["code"]),
            &hex_n(&v["expectVaultIdHex"]),
            u(&v["minGeneration"]) as u32,
        );
        expect_err(name, got, &v["expectError"]);
    }
}

// ---------------------------------------------------------------- device-names.json

#[test]
fn device_names() {
    let d = load("device-names.json");
    let c = common(&d);
    for v in d["valid"].as_array().unwrap() {
        let record = hex(&v["recordHex"]);
        let reader = c.reader(v);
        let device: [u8; 16] = hex_n(&v["deviceIdHex"]);
        assert_eq!(device_name::open_device_name(&record, &reader, &device).unwrap(), s(&v["name"]));
        let iv: [u8; 12] = record[76..88].try_into().unwrap();
        assert_eq!(device_name::seal_device_name_with(&reader, &device, s(&v["name"]), &iv).unwrap(), record);
    }
    for v in d["mustFail"].as_array().unwrap() {
        let got = device_name::open_device_name(&hex(&v["recordHex"]), &c.reader(v), &hex_n(&v["deviceIdHex"]));
        expect_err(s(&v["name"]), got, &v["expectError"]);
    }
}

// ---------------------------------------------------------------- index.json

/// Runs one vector file's scenarios. `objects` are the index objects by name; a state with a
/// `revision` takes `lastGeneration` from the file, or `default_last_generation` (index.json
/// predates it: spec § 10 says read it with 1).
fn run_scenarios(c: &Common, scenarios: &Value, objects: &BTreeMap<String, Vec<u8>>, default_last_generation: Option<u32>) -> usize {
    let mut count = 0;
    for sc in scenarios.as_array().unwrap() {
        let name = s(&sc["name"]);
        let st = &sc["state"];
        let reader_gen = sc.get("readerGeneration").map_or(1, |g| u(g) as u32);
        let keys = ReaderKeys {
            vault_id: c.vault,
            generation: reader_gen,
            vk: c.vk(reader_gen),
            previous: sc.get("previousGeneration").map(|g| (u(g) as u32, c.vk(u(g) as u32))),
        };
        let mut state = IndexState::new(hex_n(&st["deviceIdHex"]), st.get("minGeneration").map_or(reader_gen, |m| u(m) as u32));
        if let Some(r) = st.get("revision") {
            state.accepted = Some((u(r), hex_n(&st["sha256Hex"])));
            state.last_accept_at = Some(0);
            state.last_generation = match st.get("lastGeneration") {
                Some(g) => u(g) as u32,
                None => default_last_generation.unwrap_or_else(|| panic!("{name}: state without lastGeneration")),
            };
        }
        if let Some(m) = st.get("myLastCommit") {
            state.my_last_commit = u(m);
        }
        if let Some(p) = st.get("pending") {
            state.pending = Some((u(&p[0]), hex_n(&p[1])));
        }
        if let Some(m) = st.get("maxSeen") {
            for (k, v) in m.as_object().unwrap() {
                state.max_seen.insert(from_hex_exact::<16>(k).unwrap(), u(v));
            }
        }
        for (i, step) in sc["steps"].as_array().unwrap().iter().enumerate() {
            let object = &objects[s(&step["object"])];
            let inter: Option<Vec<&[u8]>> = step["intermediates"]
                .as_array()
                .map(|a| a.iter().map(|n| objects[s(n)].as_slice()).collect());
            let days = step.get("daysSinceLastAccept").map_or(0, u);
            let now = state.last_accept_at.unwrap_or(0) + days * 86_400;
            let input = AcceptInput {
                object,
                server_revision: u(&step["serverRevision"]),
                intermediates: inter.as_deref(),
                pending_object: None,
                now,
            };
            let got = accept_index(&state, &keys, &input);
            let want = s(&step["expect"]);
            let what = format!("{name} step {i}");
            match (want, got) {
                ("ok", Ok(a)) => {
                    assert_eq!(a.note, AcceptNote::None, "{what}");
                    assert_eq!(a.state.last_generation, a.index.generation, "{what}: lastGeneration stored");
                    state = a.state;
                }
                ("ok:chain_gap", Ok(a)) => {
                    assert_eq!(a.note, AcceptNote::ChainGap, "{what}");
                    state = a.state;
                }
                (w, Err(e)) => assert_eq!(e.code(), w, "{what}"),
                (w, Ok(a)) => panic!("{what}: expected {w}, got ok ({:?})", a.note),
            }
            count += 1;
        }
    }
    count
}

fn index_objects(d: &Value) -> BTreeMap<String, Vec<u8>> {
    d["objects"].as_object().unwrap().iter().map(|(k, v)| (k.clone(), b64(v))).collect()
}

#[test]
fn index_scenarios() {
    let d = load("index.json");
    let c = common(&d);
    let objects = index_objects(&d);
    let ids = &d["indexObjectIds"];
    assert_eq!(to_hex(&kdf::index_object_id(&c.vk1, &c.vault, 1)), s(&ids["generation1Hex"]));
    assert_eq!(to_hex(&kdf::index_object_id(&c.vk2, &c.vault, 2)), s(&ids["generation2Hex"]));

    // The README's sample plaintext is what r2 opens to.
    let r1_keys = VaultKeys { vault_id: c.vault, generation: 1, vk: c.vk1.clone(), min_generation: 1 };
    let r2 = super::index::open_index(&objects["r2"], &r1_keys).unwrap();
    let want: Value = d["plaintextOfR2"].clone();
    let got: Value = serde_json::from_str(&r2.json.to_text()).unwrap();
    assert_eq!(got, want);

    assert!(run_scenarios(&c, &d["scenarios"], &objects, Some(1)) >= 29);
}

/// index-walk.json (spec § 10, amended 2026-12-10): forged generation bytes in the walk.
#[test]
fn index_walk_scenarios() {
    let d = load("index-walk.json");
    let c = common(&d);
    assert_eq!(s(&d["objectsFrom"]), "index.json");
    let base = load("index.json");
    let mut objects = index_objects(&base);
    for (name, v) in d["derived"].as_object().unwrap() {
        let mut b = objects[s(&v["base"])].clone();
        for f in v["flip"].as_array().unwrap() {
            b[u(&f["offset"]) as usize] ^= hex(&f["xor"])[0];
        }
        assert_eq!(to_hex(&kdf::sha256(&b)), s(&v["sha256Hex"]), "{name}");
        objects.insert(name.clone(), b);
    }
    assert!(run_scenarios(&c, &d["scenarios"], &objects, None) >= 11);
}

// ------------------------------------------------------------------ pairing (§ 11.4, k-0864)

/// `ring` draws a private key from 32 random bytes; this hands it the vector's bytes. Its
/// `test` module is deprecated as an internal API, so it is used here only, never in the app.
#[allow(deprecated)]
fn fixed(bytes: &[u8]) -> ring::test::rand::FixedSliceRandom<'_> {
    ring::test::rand::FixedSliceRandom { bytes }
}

fn at(step: &Value) -> std::time::Duration {
    std::time::Duration::from_secs(step.get("at").map_or(0, u))
}

fn pair_anchor(e: &Value) -> Option<pair::Anchor> {
    (!e["anchor"].is_null()).then(|| pair::Anchor { revision: u(&e["anchor"]["revision"]), sha256: hex_n(&e["anchor"]["sha256Hex"]) })
}

fn pair_record(e: &Value) -> Option<Vec<u8>> {
    (!e["passwordRecordHex"].is_null()).then(|| hex(&e["passwordRecordHex"]))
}

fn or<'a>(step: &'a Value, e: &'a Value, key: &str) -> &'a Value {
    step.get(key).unwrap_or(&e[key])
}

fn check_step<T>(what: &str, got: Result<T, VaultError>, want: &str, on_ok: impl FnOnce(T)) {
    match got {
        Ok(v) => {
            assert_eq!(want, "ok", "{what}: expected {want}, got ok");
            on_ok(v);
        }
        Err(err) => assert_eq!(err.code(), want, "{what}"),
    }
}

fn run_approver(c: &Common, run: &Value, e: &Value) -> usize {
    let name = s(&run["name"]);
    let g = run.get("heldGeneration").map_or(u(&e["generation"]), u) as u32;
    let vk = c.vk(g);
    let mut a = pair::PairApprover::new(c.vault, g, hex_n(&e["approverDeviceIdHex"]));
    let anchor = pair_anchor(e);
    let record = pair_record(e);
    let mut n = 0;
    for (i, st) in run["steps"].as_array().unwrap().iter().enumerate() {
        let call = s(&st["call"]);
        let what = format!("approver {name} step {i} {call}");
        let want = s(&st["expect"]);
        match call {
            "answer" => {
                let (pid, vid, nid, cm) = (hex(or(st, e, "pairIdHex")), st.get("vaultIdHex").map_or(c.vault.to_vec(), hex), hex(or(st, e, "newDeviceIdHex")), hex(or(st, e, "commitmentHex")));
                let req = pair::Request { pair_id: &pid, vault_id: &vid, generation: st.get("generation").map_or(u(&e["generation"]), u) as u32, new_device_id: &nid, commitment: &cm };
                let rand = hex(&e["approverRandomHex"]);
                check_step(&what, a.answer_with(&req, &fixed(&rand)), want, |ya| assert_eq!(to_hex(&ya), s(&e["approverPublicHex"]), "{what}"));
            }
            "openReveal" => {
                let got = a.open_reveal(&hex(or(st, e, "newPublicHex")), at(st));
                check_step(&what, got, want, |()| {
                    let code_a = a.code_a().map(|c| pair::code_str(&c));
                    assert_eq!(code_a.as_deref(), Some(s(st.get("expectCodeA").unwrap_or(&e["codeA"]))), "{what}");
                });
            }
            "approve" => {
                let iv: [u8; 12] = hex_n(&e["boxIvHex"]);
                let got = a.approve_with(s(st.get("code").unwrap_or(&e["codeA"])), at(st), &vk, anchor.as_ref(), record.as_deref(), &iv);
                check_step(&what, got, want, |(sealed, code_n)| {
                    assert_eq!(to_hex(&sealed), s(&e["boxHex"]), "{what}");
                    assert_eq!(pair::code_str(&code_n), s(&e["codeN"]), "{what}");
                });
            }
            other => panic!("{what}: unknown call {other}"),
        }
        n += 1;
    }
    n
}

fn run_new(c: &Common, run: &Value, e: &Value) -> usize {
    let name = s(&run["name"]);
    let gen = u(&e["generation"]) as u32;
    let rand = hex(&e["newRandomHex"]);
    let mut p = pair::PairNew::begin_with(c.vault, gen, hex_n(&e["pairIdHex"]), hex_n(&e["newDeviceIdHex"]), &fixed(&rand)).unwrap();
    assert_eq!(to_hex(&p.yn), s(&e["newPublicHex"]), "{name}");
    assert_eq!(to_hex(&p.commitment), s(&e["commitmentHex"]), "{name}");
    let mut n = 0;
    for (i, st) in run["steps"].as_array().unwrap().iter().enumerate() {
        let call = s(&st["call"]);
        let what = format!("new {name} step {i} {call}");
        let want = s(&st["expect"]);
        match call {
            "reveal" => {
                let got = p.reveal(&hex(or(st, e, "approverPublicHex")), &hex(or(st, e, "approverDeviceIdHex")), at(st));
                let ok = got.is_ok();
                check_step(&what, got, want, |code_a| {
                    let expect = st.get("expectCodeA").unwrap_or(&e["codeA"]);
                    assert_eq!(pair::code_str(&code_a), s(expect), "{what}");
                });
                if ok && st.get("approverPublicHex").is_none() {
                    let (th, z) = p.transcript_and_z().unwrap();
                    assert_eq!(to_hex(&th), s(&e["transcriptHex"]), "{what}");
                    assert_eq!(to_hex(&z), s(&e["zHex"]), "{what}");
                }
            }
            "checkCode" => check_step(&what, p.check_code(s(st.get("code").unwrap_or(&e["codeN"])), at(st)), want, |()| ()),
            "receive" => {
                let got = p.receive(&hex(or(st, e, "boxHex")), at(st));
                check_step(&what, got, want, |b| {
                    assert_eq!(b.vk.as_bytes(), c.vk(gen).as_bytes(), "{what}");
                    assert_eq!(b.anchor, pair_anchor(e), "{what}");
                    assert_eq!(b.record, pair_record(e), "{what}");
                    assert_eq!(b.vault_id, c.vault, "{what}");
                    assert_eq!(b.generation, gen, "{what}");
                });
            }
            other => panic!("{what}: unknown call {other}"),
        }
        n += 1;
    }
    n
}

/// pairing.json (spec § 10, amended 2026-12-12 for § 11.4).
#[test]
fn pairing() {
    let d = load("pairing.json");
    let c = common(&d);
    let exs: BTreeMap<&str, &Value> = d["exchanges"].as_array().unwrap().iter().map(|e| (s(&e["name"]), e)).collect();
    let mut count = 0;
    for e in exs.values() {
        let name = s(&e["name"]);
        let gen = u(&e["generation"]) as u32;
        let (yn, ya) = (hex_n::<65>(&e["newPublicHex"]), hex_n::<65>(&e["approverPublicHex"]));
        let (pid, nid, aid) = (hex_n(&e["pairIdHex"]), hex_n(&e["newDeviceIdHex"]), hex_n(&e["approverDeviceIdHex"]));
        let cm = pair::commitment(&c.vault, gen, &pid, &nid, &yn);
        assert_eq!(to_hex(&cm), s(&e["commitmentHex"]), "{name}");
        let th = pair::transcript(&c.vault, gen, &pid, &nid, &cm, &ya, &aid, &yn);
        assert_eq!(to_hex(&th), s(&e["transcriptHex"]), "{name}");
        // Z both ways, from the drawn bytes.
        for (rand, peer) in [(&e["newRandomHex"], &ya), (&e["approverRandomHex"], &yn)] {
            let r = hex(rand);
            let key = ring::agreement::EphemeralPrivateKey::generate(&ring::agreement::ECDH_P256, &fixed(&r)).unwrap();
            let z = pair::agree(key, peer).unwrap();
            assert_eq!(to_hex(z.as_bytes()), s(&e["zHex"]), "{name}");
        }
        let z = Key32(hex_n(&e["zHex"]));
        let (ca, cn) = pair::codes(&z, &th);
        assert_eq!((pair::code_str(&ca).as_str(), pair::code_str(&cn).as_str()), (s(&e["codeA"]), s(&e["codeN"])), "{name}");
        let sb = kdf::kdf(z.as_bytes(), kdf::label::PAIR_CODE, &th);
        assert_eq!(to_hex(&sb.as_bytes()[..]), s(&e["codeBytesHex"]), "{name}");
        let bundle = pair::build_bundle(&c.vault, gen, &c.vk(gen), pair_anchor(e).as_ref(), pair_record(e).as_deref());
        assert_eq!(to_hex(&bundle), s(&e["bundleHex"]), "{name}");
        let sealed = pair::seal_box(&z, &th, &bundle, &hex_n(&e["boxIvHex"]));
        assert_eq!(to_hex(&sealed), s(&e["boxHex"]), "{name}");
        assert_eq!(sealed.len(), pair::BOX_LEN);
        count += 1;
    }
    for run in d["approverRuns"].as_array().unwrap() {
        count += run_approver(&c, run, exs[s(&run["exchange"])]);
    }
    for run in d["newRuns"].as_array().unwrap() {
        count += run_new(&c, run, exs[s(&run["exchange"])]);
    }
    for v in d["scalars"].as_array().unwrap() {
        // ring redraws up to 100 times; fixed bytes that are out of range never pass.
        let r = hex(&v["randomHex"]);
        let got = ring::agreement::EphemeralPrivateKey::generate(&ring::agreement::ECDH_P256, &fixed(&r));
        assert_eq!(got.is_err(), s(&v["result"]) == "drawAgain", "scalar {}", s(&v["randomHex"]));
        count += 1;
    }
    for v in d["publicKeys"].as_array().unwrap() {
        let r = hex(&v["scalarHex"]);
        let key = ring::agreement::EphemeralPrivateKey::generate(&ring::agreement::ECDH_P256, &fixed(&r)).unwrap();
        assert_eq!(to_hex(key.compute_public_key().unwrap().as_ref()), s(&v["publicHex"]));
        count += 1;
    }
    for v in d["codes"].as_array().unwrap() {
        let input = s(&v["input"]);
        match v.get("expectError") {
            Some(want) => expect_err(input, pair::read_code(input), want),
            None => assert_eq!(pair::code_str(&pair::read_code(input).unwrap()), s(&v["result"]), "{input:?}"),
        }
        count += 1;
    }
    let ix = load("index.json");
    count += run_scenarios(&c, &d["anchorScenarios"], &index_objects(&ix), Some(1));
    assert!(count >= 4 + 18 + 42 + 6 + 3 + 10 + 7, "{count}");
}

/// Wycheproof's P-256 ECDH tests with uncompressed points (vendored unchanged, § 10): `valid`
/// gives its shared secret, `invalid` and `acceptable` are pair_bad_point.
#[test]
fn wycheproof_ecdh_p256() {
    let w = load("wycheproof/ecdh_secp256r1_ecpoint_test.json");
    let mut n = 0;
    for t in w["testGroups"][0]["tests"].as_array().unwrap() {
        let id = u(&t["tcId"]);
        let mut d = hex(&t["private"]);
        while d.len() > 32 && d[0] == 0 {
            d.remove(0);
        }
        let mut r = vec![0u8; 32 - d.len()];
        r.extend_from_slice(&d);
        let key = ring::agreement::EphemeralPrivateKey::generate(&ring::agreement::ECDH_P256, &fixed(&r)).unwrap();
        let got = pair::agree(key, &hex(&t["public"]));
        match s(&t["result"]) {
            "valid" => assert_eq!(to_hex(got.unwrap().as_bytes()), s(&t["shared"]), "tcId {id}"),
            _ => assert_eq!(got.err(), Some(VaultError::PairBadPoint), "tcId {id}"),
        }
        n += 1;
    }
    assert_eq!(n, 355);
}

/// The real draws: two sides with OS randomness reach the same codes and VK.
#[test]
fn pairing_with_os_randomness() {
    let vault = [7u8; 16];
    let vk = Key32([9u8; 32]);
    let mut nw = pair::PairNew::begin(vault, 1).unwrap();
    let mut ap = pair::PairApprover::new(vault, 1, [3u8; 16]);
    let req = pair::Request { pair_id: &nw.pair_id, vault_id: &vault, generation: 1, new_device_id: &nw.new_device_id, commitment: &nw.commitment };
    let ya = ap.answer(&req).unwrap();
    let code_a = nw.reveal(&ya, &[3u8; 16], std::time::Duration::ZERO).unwrap();
    ap.open_reveal(&nw.yn.clone(), std::time::Duration::ZERO).unwrap();
    let (sealed, code_n) = ap.approve(&pair::code_str(&code_a), std::time::Duration::from_secs(1), &vk, None, None).unwrap();
    nw.check_code(&pair::code_str(&code_n), std::time::Duration::from_secs(2)).unwrap();
    let b = nw.receive(&sealed, std::time::Duration::from_secs(3)).unwrap();
    assert_eq!(b.vk.as_bytes(), vk.as_bytes());
    // Each side is spent.
    assert_eq!(nw.receive(&sealed, std::time::Duration::ZERO).err(), Some(VaultError::PairNoSession));
    assert_eq!(ap.approve(&pair::code_str(&code_a), std::time::Duration::ZERO, &vk, None, None).err(), Some(VaultError::PairNoSession));
}

/// § 11.4.4: an answer ends any earlier pairing on the approver even when it is refused. No
/// vector covers it (each run answers once), so it is checked here.
#[test]
fn refused_answer_ends_the_earlier_pairing() {
    let d = load("pairing.json");
    let c = common(&d);
    let e = &d["exchanges"][0];
    let (pid, nid, cm) = (hex(&e["pairIdHex"]), hex(&e["newDeviceIdHex"]), hex(&e["commitmentHex"]));
    let rand = hex(&e["approverRandomHex"]);
    let mut a = pair::PairApprover::new(c.vault, 1, hex_n(&e["approverDeviceIdHex"]));
    let honest = pair::Request { pair_id: &pid, vault_id: &c.vault, generation: 1, new_device_id: &nid, commitment: &cm };
    a.answer_with(&honest, &fixed(&rand)).unwrap();
    let other = [0u8; 16];
    let refused = pair::Request { vault_id: &other, ..honest };
    assert_eq!(a.answer_with(&refused, &fixed(&rand)).err(), Some(VaultError::WrongVault));
    assert_eq!(a.pair_id(), None);
    assert_eq!(a.open_reveal(&hex(&e["newPublicHex"]), std::time::Duration::ZERO).err(), Some(VaultError::PairNoSession));
}
