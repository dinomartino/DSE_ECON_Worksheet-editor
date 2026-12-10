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
