//! The key-holding half of Encrypted cloud, as Tauri commands (k-0857, PLAN § 3.1 / § 6).
//!
//! The page never holds the vault key VK, a document key DK or the proof key: it sends text,
//! sealed bytes and ids, and gets sealed bytes, ids and index state back. One command per method
//! of the TypeScript `VaultCore` (`src/encryptedCloud/core.ts`); `tsCore.ts` is the reference this
//! file follows, and both sit over the same esv1 format (`vault/`, spec
//! `docs/design/encrypted-cloud.md`).
//!
//! JSON shapes are the TypeScript types': camelCase, bytes as standard padded base64, ids and
//! hashes as lower-case hex. Every error is a bare esv1 code (`"wrong_password"`), `"no_key"`
//! when nothing is held, or `"keychain: <platform message>"`; never key material.
//!
//! Slow work (Argon2id, sealing, opening, the keychain) runs on the blocking pool, and Argon2id
//! runs outside the state lock so `vault_status` stays quick.

use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex, MutexGuard};

use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Deserializer, Serialize};
use tauri::State;
use zeroize::{Zeroize, ZeroizeOnDrop, Zeroizing};

use crate::vault::bytes::{ct_eq, from_hex_exact, read_u32, to_hex};
use crate::vault::device_name::seal_device_name;
use crate::vault::gcm;
use crate::vault::index::{
    accept_index, AcceptInput, AcceptNote, IndexDoc, IndexDraft, IndexState, ReaderKeys,
};
use crate::vault::kdf::{hmac_sha256, index_object_id, kdf, label, paper_object_id, proof_key, sha256, Kind};
use crate::vault::object::{open_dk, open_object, seal_object_with, DkWrap, HEADER_LEN};
use crate::vault::password::{
    check_settings, derive_password_keys, password_text, seal_password_wrap, KdfSettings, PasswordText,
    PasswordWrapParams, DEFAULT_SETTINGS, MAGIC as WRAP_MAGIC, Q_LEN as WRAP_Q_LEN, RECORD_LEN as WRAP_RECORD_LEN,
};
use crate::vault::{rng, DeviceId, Key32, VaultError, VaultId, VaultKeys};
use crate::vault_keychain::{Shelf, SystemShelf};

type Res<T> = Result<T, String>;

/// u-y26t: nothing of Encrypted cloud in a release build. The Release workflow compiles with
/// `NEXT_PUBLIC_RELEASE_BUILD=1`; then every command answers `off` before touching state or keychain.
const fn enabled_for(flag: Option<&str>) -> bool {
    match flag {
        Some(f) => !matches!(f.as_bytes(), b"1"),
        None => true,
    }
}
const VAULT_ENABLED: bool = enabled_for(option_env!("NEXT_PUBLIC_RELEASE_BUILD"));

/// DK wrap bytes of an object header: offsets 60..152 (§ 6.1).
const WRAP_FROM: usize = 60;
const WRAP_TO: usize = 152;
const WRAP_LEN: usize = WRAP_TO - WRAP_FROM;

fn code(e: VaultError) -> String {
    e.code().to_string()
}
fn no_key() -> String {
    "no_key".to_string()
}
fn keychain(message: String) -> String {
    format!("keychain: {message}")
}
fn bad_base64() -> String {
    "bad base64".to_string()
}

fn b64(bytes: &[u8]) -> String {
    STANDARD.encode(bytes)
}
fn unb64(text: &str) -> Res<Vec<u8>> {
    STANDARD.decode(text).map_err(|_| bad_base64())
}
fn hex_n<const N: usize>(text: &str, err: VaultError) -> Res<[u8; N]> {
    from_hex_exact::<N>(&text.to_ascii_lowercase()).ok_or_else(|| code(err))
}

// ---------------------------------------------------------------- JSON shapes (core.ts)

/// A password from the page: moved into zeroizing memory the moment it is deserialized.
pub struct Secret(Zeroizing<String>);

impl<'de> Deserialize<'de> for Secret {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        String::deserialize(d).map(|s| Secret(Zeroizing::new(s)))
    }
}

impl Secret {
    fn text(&self) -> Res<PasswordText> {
        password_text(&self.0).map_err(code)
    }
}

#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CoreStatus {
    pub unlocked: bool,
    pub kept: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub vault_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub generation: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub device_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub min_generation: Option<u32>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Sealed {
    pub bytes: String,
    pub sha256: String,
    pub size: usize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SealedIndex {
    pub bytes: String,
    pub sha256: String,
    pub size: usize,
    pub revision: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateInput {
    pub password: Secret,
    pub device_name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatedVault {
    pub vault_id: String,
    pub generation: u32,
    pub device_id: String,
    pub index_object_id: String,
    pub proof_key: String,
    pub password_wrap: String,
    pub password_proof: String,
    pub device_record: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KdfInfo {
    pub memory_kib: u32,
    pub passes: u32,
    pub lanes: u32,
    pub salt: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnlockInfo {
    pub vault_id: String,
    pub generation: u32,
    pub kdf: KdfInfo,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnlockProofInput {
    pub password: Secret,
    pub info: UnlockInfo,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnlockInput {
    pub wrap: String,
    pub device_name: String,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct UnlockedVault {
    pub vault_id: String,
    pub generation: u32,
    pub device_id: String,
    pub device_record: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewDeviceInput {
    pub device_name: String,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NewDeviceOut {
    pub device_id: String,
    pub device_record: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PendingJson {
    pub revision: u64,
    pub sha256: String,
}

/// `IndexState` of `src/vault/index.ts`.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StateJson {
    pub device_id: String,
    pub revision: u64,
    pub sha256: Option<String>,
    pub last_generation: u32,
    pub my_last_commit: u64,
    pub pending: Option<PendingJson>,
    pub max_seen: BTreeMap<String, u64>,
    pub min_generation: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AcceptJson {
    pub state: StateJson,
    pub bytes: String,
    pub server_revision: u64,
    pub intermediates: Option<Vec<String>>,
    pub days_since_last_accept: f64,
    pub pending_object: Option<String>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PlainEntry {
    pub key: String,
    pub object_id: String,
    pub sha256: String,
    pub size: u64,
    pub deleted: bool,
}

#[derive(Serialize, Debug)]
pub struct DeviceOut {
    pub revision: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub removed: Option<bool>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AcceptOutput {
    pub state: StateJson,
    pub revision: u64,
    pub sha256: String,
    pub entries: Vec<PlainEntry>,
    pub devices: BTreeMap<String, DeviceOut>,
    pub note: Option<&'static str>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Upsert {
    pub key: String,
    pub sha256: String,
    pub size: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NextIndexInput {
    pub upserts: Vec<Upsert>,
    pub tombstones: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProofInput {
    pub nonce: String,
    pub method: String,
    pub path: String,
    pub body_sha256: String,
}

// ---------------------------------------------------------------- the kept item (keychain)

/// What `keep` stores: the whole of what a computer needs to come back unlocked.
#[derive(Deserialize, Zeroize, ZeroizeOnDrop)]
#[serde(rename_all = "camelCase")]
struct KeptItem {
    vault_id: String,
    generation: u32,
    device_id: String,
    min_generation: u32,
    vk: String,
    password_wrap_sha256: String,
}

// ---------------------------------------------------------------- state

struct Held {
    vk: Key32,
    vault_id: VaultId,
    generation: u32,
    device_id: DeviceId,
    min_generation: u32,
    /// SHA-256 of the current password wrap (the first index names it).
    password_wrap_sha256: [u8; 32],
}

impl Held {
    fn keys(&self) -> VaultKeys {
        VaultKeys {
            vault_id: self.vault_id,
            generation: self.generation,
            vk: self.vk.clone(),
            min_generation: self.min_generation,
        }
    }

    /// The keychain item as JSON, built by hand into zeroizing memory (nothing needs escaping).
    fn item(&self) -> Zeroizing<String> {
        let vk = Zeroizing::new(to_hex(self.vk.as_bytes()));
        Zeroizing::new(format!(
            "{{\"vaultId\":\"{}\",\"generation\":{},\"deviceId\":\"{}\",\"minGeneration\":{},\"vk\":\"{}\",\"passwordWrapSha256\":\"{}\"}}",
            to_hex(&self.vault_id),
            self.generation,
            to_hex(&self.device_id),
            self.min_generation,
            &*vk,
            to_hex(&self.password_wrap_sha256),
        ))
    }

    fn from_item(raw: &[u8]) -> Res<Held> {
        let bad = || keychain("the stored vault key is unreadable".to_string());
        let item: KeptItem = serde_json::from_slice(raw).map_err(|_| bad())?;
        let vk = Zeroizing::new(from_hex_exact::<32>(&item.vk).ok_or_else(bad)?);
        Ok(Held {
            vk: Key32::from_bytes(*vk),
            vault_id: from_hex_exact::<16>(&item.vault_id).ok_or_else(bad)?,
            generation: item.generation,
            device_id: from_hex_exact::<16>(&item.device_id).ok_or_else(bad)?,
            min_generation: item.min_generation,
            password_wrap_sha256: from_hex_exact::<32>(&item.password_wrap_sha256).ok_or_else(bad)?,
        })
    }
}

/// A DK and its 92-byte wrap, as copied into the next upload of the same object (§ 6.3).
#[derive(Clone)]
struct Wrapped {
    dk: Key32,
    wrap: [u8; WRAP_LEN],
}

impl Wrapped {
    /// From an object that has just been opened or sealed under `vk`.
    fn of_object(object: &[u8], vk: &Key32) -> Result<Wrapped, VaultError> {
        if object.len() < HEADER_LEN {
            return Err(VaultError::Truncated);
        }
        let dk = open_dk(&object[..HEADER_LEN], vk)?;
        let mut wrap = [0u8; WRAP_LEN];
        wrap.copy_from_slice(&object[WRAP_FROM..WRAP_TO]);
        Ok(Wrapped { dk, wrap })
    }

    fn dk_wrap(&self) -> (Key32, DkWrap) {
        (self.dk.clone(), DkWrap::Copy(self.wrap))
    }
}

struct AcceptedIndex {
    doc: IndexDoc,
    sha256: [u8; 32],
    wrapped: Wrapped,
}

/// Between `vault_unlock_proof` and `vault_unlock`: the Argon2id output and the Q built from
/// Mentor's info (§ 4.5). The second step never runs Argon2id again.
struct Unlocking {
    pk: Key32,
    q: Zeroizing<[u8; WRAP_Q_LEN]>,
}

#[derive(Default)]
struct Inner {
    loaded: bool,
    held: Option<Held>,
    kept: bool,
    accepted: Option<AcceptedIndex>,
    papers: HashMap<[u8; 32], Wrapped>,
    unlocking: Option<Unlocking>,
}

impl Inner {
    fn fresh(&mut self, held: Held) {
        self.held = Some(held);
        self.loaded = true;
        self.kept = false;
        self.accepted = None;
        self.papers.clear();
    }
}

pub struct Core {
    shelf: Arc<dyn Shelf>,
    kdf: KdfSettings,
    inner: Mutex<Inner>,
}

/// The managed state of the app: the commands use the frozen default Argon2id settings.
pub struct VaultApp(Arc<Core>);

impl Default for VaultApp {
    fn default() -> Self {
        VaultApp(Arc::new(Core::with(Arc::new(SystemShelf), DEFAULT_SETTINGS)))
    }
}

fn state_to_native(s: &StateJson, last_accept_at: Option<u64>) -> Result<IndexState, VaultError> {
    let device_id = from_hex_exact::<16>(&s.device_id).ok_or(VaultError::IndexBad)?;
    let accepted = match (s.revision, &s.sha256) {
        (0, _) => None,
        (r, Some(sha)) => Some((r, from_hex_exact::<32>(sha).ok_or(VaultError::IndexBad)?)),
        (_, None) => return Err(VaultError::IndexBad),
    };
    let pending = match &s.pending {
        None => None,
        Some(p) => Some((p.revision, from_hex_exact::<32>(&p.sha256).ok_or(VaultError::IndexBad)?)),
    };
    let mut max_seen = BTreeMap::new();
    for (id, rev) in &s.max_seen {
        max_seen.insert(from_hex_exact::<16>(id).ok_or(VaultError::IndexBad)?, *rev);
    }
    Ok(IndexState {
        device_id,
        accepted,
        last_generation: s.last_generation,
        my_last_commit: s.my_last_commit,
        pending,
        max_seen,
        min_generation: s.min_generation,
        last_accept_at,
    })
}

fn state_to_json(s: &IndexState) -> StateJson {
    StateJson {
        device_id: to_hex(&s.device_id),
        revision: s.accepted.map_or(0, |(r, _)| r),
        sha256: s.accepted.map(|(_, sha)| to_hex(&sha)),
        last_generation: if s.accepted.is_some() { s.last_generation } else { 0 },
        my_last_commit: s.my_last_commit,
        pending: s.pending.map(|(revision, sha)| PendingJson { revision, sha256: to_hex(&sha) }),
        max_seen: s.max_seen.iter().map(|(d, r)| (to_hex(d), *r)).collect(),
        min_generation: s.min_generation,
    }
}

fn lock(m: &Mutex<Inner>) -> MutexGuard<'_, Inner> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl Core {
    pub fn with(shelf: Arc<dyn Shelf>, kdf: KdfSettings) -> Core {
        Core { shelf, kdf, inner: Mutex::new(Inner::default()) }
    }

    /// Loads the kept key on first use (a keychain failure leaves it to be tried again).
    fn ensure_loaded(&self, inner: &mut Inner) -> Res<()> {
        if inner.loaded {
            return Ok(());
        }
        if let Some(raw) = self.shelf.load().map_err(keychain)? {
            inner.held = Some(Held::from_item(&raw)?);
            inner.kept = true;
        }
        inner.loaded = true;
        Ok(())
    }

    fn held<'a>(&self, inner: &'a mut Inner) -> Res<&'a mut Held> {
        self.ensure_loaded(inner)?;
        inner.held.as_mut().ok_or_else(no_key)
    }

    pub fn status(&self) -> Res<CoreStatus> {
        let mut inner = lock(&self.inner);
        self.ensure_loaded(&mut inner)?;
        let kept = inner.kept;
        Ok(match &inner.held {
            None => CoreStatus { unlocked: false, kept: false, vault_id: None, generation: None, device_id: None, min_generation: None },
            Some(h) => CoreStatus {
                unlocked: true,
                kept,
                vault_id: Some(to_hex(&h.vault_id)),
                generation: Some(h.generation),
                device_id: Some(to_hex(&h.device_id)),
                min_generation: Some(h.min_generation),
            },
        })
    }

    pub fn create(&self, input: CreateInput) -> Res<CreatedVault> {
        let password = input.password.text()?;
        let vk = Key32::from_bytes(rng::bytes::<32>().map_err(code)?);
        let vault_id: VaultId = rng::bytes::<16>().map_err(code)?;
        let device_id: DeviceId = rng::bytes::<16>().map_err(code)?;
        let generation = 1;
        // Argon2id, outside the lock.
        let (wrap, unlock_proof) = seal_password_wrap(&password, &vault_id, generation, self.kdf, &vk).map_err(code)?;
        drop(password);
        let held = Held {
            vk,
            vault_id,
            generation,
            device_id,
            min_generation: 1,
            password_wrap_sha256: sha256(&wrap),
        };
        let device_record = seal_device_name(&held.keys(), &device_id, &input.device_name).map_err(code)?;
        let created = CreatedVault {
            vault_id: to_hex(&vault_id),
            generation,
            device_id: to_hex(&device_id),
            index_object_id: to_hex(&index_object_id(&held.vk, &vault_id, generation)),
            proof_key: to_hex(proof_key(&held.vk, &vault_id, generation).as_bytes()),
            password_wrap: b64(&wrap),
            password_proof: to_hex(unlock_proof.as_bytes()),
            device_record: b64(&device_record),
        };
        let mut inner = lock(&self.inner);
        inner.unlocking = None;
        inner.fresh(held);
        Ok(created)
    }

    pub fn unlock_proof(&self, input: UnlockProofInput) -> Res<String> {
        let password = input.password.text()?;
        let info = input.info;
        let params = PasswordWrapParams {
            vault_id: hex_n::<16>(&info.vault_id, VaultError::WrongVault)?,
            generation: info.generation,
            settings: KdfSettings { memory_kib: info.kdf.memory_kib, passes: info.kdf.passes, lanes: info.kdf.lanes },
            salt: hex_n::<32>(&info.kdf.salt, VaultError::BadRecord)?,
        };
        // Argon2id once, outside the lock; settings are checked first (§ 4.5 step 6).
        let keys = derive_password_keys(&password, &params).map_err(code)?;
        let proof = to_hex(keys.unlock_proof.as_bytes());
        let mut inner = lock(&self.inner);
        inner.unlocking = Some(Unlocking { pk: keys.pk.clone(), q: Zeroizing::new(params.q()) });
        Ok(proof)
    }

    pub fn unlock(&self, input: UnlockInput) -> Res<UnlockedVault> {
        let pending = lock(&self.inner).unlocking.take().ok_or_else(|| code(VaultError::WrongPassword))?;
        let record = unb64(&input.wrap)?;
        let (generation, vk) = open_record_with_pk(&record, &pending).map_err(code)?;
        let mut vault_id = [0u8; 16];
        vault_id.copy_from_slice(&record[8..24]);
        let device_id: DeviceId = rng::bytes::<16>().map_err(code)?;
        let held = Held {
            vk,
            vault_id,
            generation,
            device_id,
            min_generation: generation,
            password_wrap_sha256: sha256(&record),
        };
        let device_record = seal_device_name(&held.keys(), &device_id, &input.device_name).map_err(code)?;
        lock(&self.inner).fresh(held);
        Ok(UnlockedVault {
            vault_id: to_hex(&vault_id),
            generation,
            device_id: to_hex(&device_id),
            device_record: b64(&device_record),
        })
    }

    pub fn keep(&self) -> Res<()> {
        let mut inner = lock(&self.inner);
        let item = self.held(&mut inner)?.item();
        self.shelf.store(item.as_bytes()).map_err(keychain)?;
        inner.kept = true;
        Ok(())
    }

    pub fn forget(&self) -> Res<()> {
        {
            let mut inner = lock(&self.inner);
            *inner = Inner { loaded: true, ..Inner::default() };
        }
        self.shelf.delete().map_err(keychain)
    }

    /// esv1 § 8.7: a new device id when this computer's local index state was lost.
    pub fn new_device(&self, input: NewDeviceInput) -> Res<NewDeviceOut> {
        let mut inner = lock(&self.inner);
        let h = self.held(&mut inner)?;
        let device_id: DeviceId = rng::bytes::<16>().map_err(code)?;
        let record = seal_device_name(&h.keys(), &device_id, &input.device_name).map_err(code)?;
        h.device_id = device_id;
        inner.accepted = None;
        if inner.kept {
            let item = inner.held.as_ref().ok_or_else(no_key)?.item();
            self.shelf.store(item.as_bytes()).map_err(keychain)?;
        }
        Ok(NewDeviceOut { device_id: to_hex(&device_id), device_record: b64(&record) })
    }

    pub fn object_id(&self, key: &str) -> Res<String> {
        let mut inner = lock(&self.inner);
        let h = self.held(&mut inner)?;
        Ok(to_hex(&paper_object_id(&h.vk, &h.vault_id, h.generation, key).map_err(code)?))
    }

    pub fn index_object_id(&self) -> Res<String> {
        let mut inner = lock(&self.inner);
        let h = self.held(&mut inner)?;
        Ok(to_hex(&index_object_id(&h.vk, &h.vault_id, h.generation)))
    }

    pub fn seal_paper(&self, key: &str, text: &str) -> Res<Sealed> {
        let mut inner = lock(&self.inner);
        let h = self.held(&mut inner)?;
        let oid = paper_object_id(&h.vk, &h.vault_id, h.generation, key).map_err(code)?;
        let keys = h.keys();
        let reuse = inner.papers.get(&oid).cloned();
        let bytes = seal(&keys, Kind::Paper, &oid, text.as_bytes(), reuse.as_ref()).map_err(code)?;
        // A fresh DK is remembered too, so the next upload of this paper copies its wrap (§ 6.3).
        inner.papers.insert(oid, Wrapped::of_object(&bytes, &keys.vk).map_err(code)?);
        Ok(Sealed { sha256: to_hex(&sha256(&bytes)), size: bytes.len(), bytes: b64(&bytes) })
    }

    pub fn open_paper(&self, key: &str, bytes: &str) -> Res<String> {
        let mut inner = lock(&self.inner);
        let h = self.held(&mut inner)?;
        let oid = paper_object_id(&h.vk, &h.vault_id, h.generation, key).map_err(code)?;
        let keys = h.keys();
        let object = unb64(bytes)?;
        let document = open_object(&object, &keys, Kind::Paper, &oid).map_err(code)?;
        inner.papers.insert(oid, Wrapped::of_object(&object, &keys.vk).map_err(code)?);
        String::from_utf8(document).map_err(|_| code(VaultError::BadLength))
    }

    pub fn accept_index(&self, input: AcceptJson) -> Res<AcceptOutput> {
        let mut inner = lock(&self.inner);
        let h = self.held(&mut inner)?;
        if input.state.device_id.to_ascii_lowercase() != to_hex(&h.device_id) {
            return Err(code(VaultError::IndexForeignWriter));
        }
        let mut state = state_to_native(&input.state, Some(0)).map_err(code)?;
        // The state's minimum and the computer's, whichever is higher (tsCore: `reader.minGeneration`).
        state.min_generation = state.min_generation.max(h.min_generation);
        let object = unb64(&input.bytes)?;
        let intermediates = match &input.intermediates {
            None => None,
            Some(list) => Some(list.iter().map(|t| unb64(t)).collect::<Res<Vec<_>>>()?),
        };
        let pending_object = match &input.pending_object {
            None => None,
            Some(t) => Some(unb64(t)?),
        };
        let slices: Option<Vec<&[u8]>> = intermediates.as_ref().map(|l| l.iter().map(|v| v.as_slice()).collect());
        let days = if input.days_since_last_accept.is_finite() && input.days_since_last_accept > 0.0 {
            input.days_since_last_accept
        } else {
            0.0
        };
        let reader = ReaderKeys { vault_id: h.vault_id, generation: h.generation, vk: h.vk.clone(), previous: None };
        let result = accept_index(
            &state,
            &reader,
            &AcceptInput {
                object: &object,
                server_revision: input.server_revision,
                intermediates: slices.as_deref(),
                pending_object: pending_object.as_deref(),
                now: (days * 86_400.0) as u64,
            },
        )
        .map_err(code)?;
        let sha = sha256(&object);
        let wrapped = Wrapped::of_object(&object, &h.vk).map_err(code)?;
        let raised = result.state.min_generation > h.min_generation;
        if raised {
            h.min_generation = result.state.min_generation;
        }
        let out = AcceptOutput {
            state: state_to_json(&result.state),
            revision: result.index.revision,
            sha256: to_hex(&sha),
            entries: result
                .index
                .entries
                .iter()
                .map(|e| PlainEntry {
                    key: e.key.clone(),
                    object_id: to_hex(&e.object_id),
                    sha256: to_hex(&e.sha256),
                    size: e.size,
                    deleted: e.deleted,
                })
                .collect(),
            devices: result
                .index
                .devices
                .iter()
                .map(|(d, e)| (to_hex(d), DeviceOut { revision: e.revision, removed: e.removed.then_some(true) }))
                .collect(),
            note: match result.note {
                AcceptNote::None => None,
                AcceptNote::ChainGap => Some("chain_gap"),
            },
        };
        inner.accepted = Some(AcceptedIndex { doc: result.index, sha256: sha, wrapped });
        // § 4.5: the raised minimum survives a restart.
        if raised && inner.kept {
            let item = inner.held.as_ref().ok_or_else(no_key)?.item();
            self.shelf.store(item.as_bytes()).map_err(keychain)?;
        }
        Ok(out)
    }

    pub fn seal_next_index(&self, input: NextIndexInput) -> Res<SealedIndex> {
        let mut inner = lock(&self.inner);
        let h = self.held(&mut inner)?;
        let keys = h.keys();
        let (vk, vault_id, generation, device_id, wrap_sha) =
            (h.vk.clone(), h.vault_id, h.generation, h.device_id, h.password_wrap_sha256);
        let mut upserts = Vec::with_capacity(input.upserts.len());
        for u in &input.upserts {
            let oid = paper_object_id(&vk, &vault_id, generation, &u.key).map_err(code)?;
            upserts.push((u, oid, hex_n::<32>(&u.sha256, VaultError::IndexBadEntry)?));
        }
        let (mut draft, revision) = match &inner.accepted {
            Some(a) => (IndexDraft::next(&a.doc, &a.sha256, &device_id), a.doc.revision + 1),
            // The very first index (revision 1, § 8.2): no prev, only this computer.
            None => (IndexDraft::first(&vault_id, generation, &device_id, &wrap_sha, None), 1),
        };
        for (u, oid, sha) in &upserts {
            draft.put(&u.key, oid, sha, u.size, Vec::new()).map_err(code)?;
        }
        for key in &input.tombstones {
            draft.delete(key);
        }
        let id = index_object_id(&vk, &vault_id, generation);
        let reuse = inner.accepted.as_ref().map(|a| a.wrapped.clone());
        let bytes = seal(&keys, Kind::Index, &id, &draft.to_bytes(), reuse.as_ref()).map_err(code)?;
        Ok(SealedIndex { sha256: to_hex(&sha256(&bytes)), size: bytes.len(), revision, bytes: b64(&bytes) })
    }

    pub fn request_proof(&self, input: ProofInput) -> Res<String> {
        let mut inner = lock(&self.inner);
        let h = self.held(&mut inner)?;
        let bad = || "bad proof input".to_string();
        let nonce = from_hex_exact::<32>(&input.nonce.to_ascii_lowercase()).ok_or_else(bad)?;
        let body = from_hex_exact::<32>(&input.body_sha256.to_ascii_lowercase()).ok_or_else(bad)?;
        if input.path.contains('\0') {
            return Err(bad());
        }
        let pk = proof_key(&h.vk, &h.vault_id, h.generation);
        Ok(to_hex(&request_mac(pk.as_bytes(), &nonce, &input.method, &input.path, &body)))
    }
}

/// Mentor's `X-Vault-Proof` (Mentor docs/VAULT.md § 3):
/// `HMAC-SHA-256(proof key, "esv1 request\0" ‖ nonce ‖ METHOD ‖ 0x00 ‖ path ‖ 0x00 ‖ SHA-256(body))`.
fn request_mac(proof_key: &[u8], nonce: &[u8; 32], method: &str, path: &str, body_sha256: &[u8; 32]) -> [u8; 32] {
    let tail = format!("{}\0{}\0", method.to_uppercase(), path);
    hmac_sha256(proof_key, &[b"esv1 request\0", nonce, tail.as_bytes(), body_sha256])
}

/// Seals one object, copying the DK wrap of an earlier upload when there is one (§ 6.3), else a new DK.
fn seal(keys: &VaultKeys, kind: Kind, id: &[u8; 32], document: &[u8], reuse: Option<&Wrapped>) -> Result<Vec<u8>, VaultError> {
    let n = rng::bytes::<32>()?;
    let (dk, wrap) = match reuse {
        Some(w) => w.dk_wrap(),
        None => (Key32::from_bytes(rng::bytes::<32>()?), DkWrap::New { iv: rng::bytes::<12>()? }),
    };
    seal_object_with(keys, kind, id, document, &dk, wrap, &n)
}

/// § 4.5 steps 2–8 on the record Mentor released, with the PK from step 1 instead of a second
/// Argon2id run. The record's Q must be the Q step 1 built, else `wrong_password`.
fn open_record_with_pk(record: &[u8], pending: &Unlocking) -> Result<(u32, Key32), VaultError> {
    if record.len() < 8 {
        return Err(VaultError::BadRecord);
    }
    if &record[..4] != WRAP_MAGIC {
        return Err(VaultError::BadMagic);
    }
    match record[4] {
        0 => return Err(VaultError::BadVersion),
        1 => {}
        _ => return Err(VaultError::NewerVersion),
    }
    if record.len() != WRAP_RECORD_LEN || record[5] != 1 || record[6] != 0 || record[7] != 0 {
        return Err(VaultError::BadRecord);
    }
    if !ct_eq(&record[8..24], &pending.q[8..24]) {
        return Err(VaultError::WrongVault);
    }
    let generation = read_u32(record, 24);
    if generation < 1 {
        return Err(VaultError::OldGeneration);
    }
    check_settings(KdfSettings {
        memory_kib: read_u32(record, 28),
        passes: read_u32(record, 32),
        lanes: read_u32(record, 36),
    })?;
    if !ct_eq(&record[..WRAP_Q_LEN], &pending.q[..]) {
        return Err(VaultError::WrongPassword);
    }
    let q = &record[..WRAP_Q_LEN];
    let commit = kdf(pending.pk.as_bytes(), label::PASSWORD_WRAP_COMMIT, q);
    if !ct_eq(commit.as_bytes(), &record[72..104]) {
        return Err(VaultError::WrongPassword);
    }
    let wrap_key = kdf(pending.pk.as_bytes(), label::PASSWORD_WRAP_KEY, q);
    let mut iv = [0u8; 12];
    iv.copy_from_slice(&record[104..116]);
    let vk = gcm::open_key(&wrap_key, &iv, &record[116..164], q)?;
    Ok((generation, vk))
}

// ---------------------------------------------------------------- commands

async fn run<T, F>(state: &State<'_, VaultApp>, f: F) -> Res<T>
where
    T: Send + 'static,
    F: FnOnce(&Core) -> Res<T> + Send + 'static,
{
    if !VAULT_ENABLED {
        return Err("off".into());
    }
    let core = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || f(&core))
        .await
        .map_err(|_| "vault task failed".to_string())?
}

#[tauri::command]
pub async fn vault_status(state: State<'_, VaultApp>) -> Res<CoreStatus> {
    run(&state, |c| c.status()).await
}

#[tauri::command]
pub async fn vault_create(state: State<'_, VaultApp>, input: CreateInput) -> Res<CreatedVault> {
    run(&state, move |c| c.create(input)).await
}

#[tauri::command]
pub async fn vault_unlock_proof(state: State<'_, VaultApp>, input: UnlockProofInput) -> Res<String> {
    run(&state, move |c| c.unlock_proof(input)).await
}

#[tauri::command]
pub async fn vault_unlock(state: State<'_, VaultApp>, input: UnlockInput) -> Res<UnlockedVault> {
    run(&state, move |c| c.unlock(input)).await
}

#[tauri::command]
pub async fn vault_new_device(state: State<'_, VaultApp>, input: NewDeviceInput) -> Res<NewDeviceOut> {
    run(&state, move |c| c.new_device(input)).await
}

#[tauri::command]
pub async fn vault_keep(state: State<'_, VaultApp>) -> Res<()> {
    run(&state, |c| c.keep()).await
}

#[tauri::command]
pub async fn vault_forget(state: State<'_, VaultApp>) -> Res<()> {
    run(&state, |c| c.forget()).await
}

#[tauri::command]
pub async fn vault_object_id(state: State<'_, VaultApp>, key: String) -> Res<String> {
    run(&state, move |c| c.object_id(&key)).await
}

#[tauri::command]
pub async fn vault_index_object_id(state: State<'_, VaultApp>) -> Res<String> {
    run(&state, |c| c.index_object_id()).await
}

#[tauri::command]
pub async fn vault_seal_paper(state: State<'_, VaultApp>, key: String, text: String) -> Res<Sealed> {
    run(&state, move |c| c.seal_paper(&key, &text)).await
}

#[tauri::command]
pub async fn vault_open_paper(state: State<'_, VaultApp>, key: String, bytes: String) -> Res<String> {
    run(&state, move |c| c.open_paper(&key, &bytes)).await
}

#[tauri::command]
pub async fn vault_accept_index(state: State<'_, VaultApp>, input: AcceptJson) -> Res<AcceptOutput> {
    run(&state, move |c| c.accept_index(input)).await
}

#[tauri::command]
pub async fn vault_seal_next_index(state: State<'_, VaultApp>, input: NextIndexInput) -> Res<SealedIndex> {
    run(&state, move |c| c.seal_next_index(input)).await
}

#[tauri::command]
pub async fn vault_request_proof(state: State<'_, VaultApp>, input: ProofInput) -> Res<String> {
    run(&state, move |c| c.request_proof(input)).await
}

// ---------------------------------------------------------------- tests

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault_keychain::MemoryShelf;

    /// The floor: 64 MiB, 3 passes (the commands use `DEFAULT_SETTINGS`).
    const TEST_KDF: KdfSettings = KdfSettings { memory_kib: 65_536, passes: 3, lanes: 1 };
    const PASSWORD: &str = "correct horse battery staple";

    fn core_on(shelf: &Arc<MemoryShelf>) -> Core {
        Core::with(shelf.clone(), TEST_KDF)
    }

    fn secret(text: &str) -> Secret {
        Secret(Zeroizing::new(text.to_string()))
    }

    fn create(core: &Core) -> CreatedVault {
        core.create(CreateInput { password: secret(PASSWORD), device_name: "Room 3 laptop".into() }).unwrap()
    }

    /// What Mentor would say about a wrap record.
    fn info_of(created: &CreatedVault) -> UnlockInfo {
        let wrap = unb64(&created.password_wrap).unwrap();
        UnlockInfo {
            vault_id: created.vault_id.clone(),
            generation: created.generation,
            kdf: KdfInfo {
                memory_kib: read_u32(&wrap, 28),
                passes: read_u32(&wrap, 32),
                lanes: read_u32(&wrap, 36),
                salt: to_hex(&wrap[40..72]),
            },
        }
    }

    fn empty_state(device_id: &str) -> StateJson {
        StateJson {
            device_id: device_id.into(),
            revision: 0,
            sha256: None,
            last_generation: 0,
            my_last_commit: 0,
            pending: None,
            max_seen: BTreeMap::new(),
            min_generation: 1,
        }
    }

    fn accept(core: &Core, state: StateJson, sealed: &SealedIndex, pending_object: Option<String>) -> Res<AcceptOutput> {
        core.accept_index(AcceptJson {
            state,
            bytes: sealed.bytes.clone(),
            server_revision: sealed.revision,
            intermediates: Some(Vec::new()),
            days_since_last_accept: 0.0,
            pending_object,
        })
    }

    fn upsert(key: &str, sha: u8, size: u64) -> Upsert {
        Upsert { key: key.into(), sha256: to_hex(&[sha; 32]), size }
    }

    #[test]
    fn create_keep_reload_then_seal_and_open_a_paper() {
        let shelf = Arc::new(MemoryShelf::default());
        let core = core_on(&shelf);
        assert_eq!(core.status().unwrap(), CoreStatus { unlocked: false, kept: false, vault_id: None, generation: None, device_id: None, min_generation: None });
        let created = create(&core);
        assert_eq!(created.generation, 1);
        assert_eq!(created.password_proof.len(), 64);
        let st = core.status().unwrap();
        assert!(st.unlocked && !st.kept);
        assert_eq!(st.vault_id.as_deref(), Some(created.vault_id.as_str()));
        assert!(shelf.peek().is_none(), "nothing is kept before keep()");

        core.keep().unwrap();
        let item = String::from_utf8(shelf.peek().unwrap()).unwrap();
        let json: serde_json::Value = serde_json::from_str(&item).unwrap();
        for k in ["vaultId", "generation", "deviceId", "minGeneration", "vk", "passwordWrapSha256"] {
            assert!(json.get(k).is_some(), "{k}");
        }
        assert_eq!(json["vaultId"], created.vault_id);
        assert_eq!(json["passwordWrapSha256"], to_hex(&sha256(&unb64(&created.password_wrap).unwrap())));

        // "Restart": a new core reads the shelf lazily.
        let again = core_on(&shelf);
        let st = again.status().unwrap();
        assert!(st.unlocked && st.kept);
        assert_eq!(st.device_id.as_deref(), Some(created.device_id.as_str()));
        assert_eq!(again.index_object_id().unwrap(), created.index_object_id);

        let text = "第一份 worksheet ✓";
        let sealed = again.seal_paper("papers/one", text).unwrap();
        assert_eq!(sealed.size, unb64(&sealed.bytes).unwrap().len());
        assert_eq!(sealed.sha256, to_hex(&sha256(&unb64(&sealed.bytes).unwrap())));
        assert_eq!(core.open_paper("papers/one", &sealed.bytes).unwrap(), text);
        // The same key's wrap is copied on the next seal (§ 6.3).
        let second = again.seal_paper("papers/one", "changed").unwrap();
        let (a, b) = (unb64(&sealed.bytes).unwrap(), unb64(&second.bytes).unwrap());
        assert_eq!(a[WRAP_FROM..WRAP_TO], b[WRAP_FROM..WRAP_TO]);
        assert_ne!(a[152..184], b[152..184], "a fresh N every upload");
        assert_eq!(core.open_paper("papers/one", &second.bytes).unwrap(), "changed");
        // Another key never opens it.
        assert_eq!(core.open_paper("papers/two", &sealed.bytes).unwrap_err(), "wrong_object");
        assert_eq!(again.object_id("").unwrap_err(), "bad_key");

        again.forget().unwrap();
        assert!(shelf.peek().is_none());
        assert_eq!(again.status().unwrap().unlocked, false);
        assert_eq!(again.seal_paper("papers/one", "x").err().unwrap(), "no_key");
        assert_eq!(core_on(&shelf).status().unwrap().unlocked, false);
    }

    #[test]
    fn a_non_utf8_paper_is_bad_length() {
        let shelf = Arc::new(MemoryShelf::default());
        let core = core_on(&shelf);
        create(&core);
        let (keys, oid) = {
            let mut inner = lock(&core.inner);
            let h = core.held(&mut inner).unwrap();
            (h.keys(), paper_object_id(&h.vk, &h.vault_id, h.generation, "p").unwrap())
        };
        let bytes = seal(&keys, Kind::Paper, &oid, &[0xff, 0xfe, 0x41], None).unwrap();
        assert_eq!(core.open_paper("p", &b64(&bytes)).unwrap_err(), "bad_length");
    }

    #[test]
    fn first_index_accepted_then_next_index_with_upsert_and_tombstone() {
        let shelf = Arc::new(MemoryShelf::default());
        let core = core_on(&shelf);
        let created = create(&core);

        // Revision 1: literal, no prev, only this computer.
        let first = core
            .seal_next_index(NextIndexInput { upserts: vec![upsert("a", 1, 10), upsert("b", 2, 20)], tombstones: vec![] })
            .unwrap();
        assert_eq!(first.revision, 1);
        let mut state = empty_state(&created.device_id);
        state.my_last_commit = 0;
        state.pending = Some(PendingJson { revision: 1, sha256: first.sha256.clone() });
        let out = accept(&core, state, &first, None).unwrap();
        assert_eq!(out.revision, 1);
        assert_eq!(out.sha256, first.sha256);
        assert_eq!(out.entries.len(), 2);
        assert!(out.entries.iter().all(|e| !e.deleted));
        assert_eq!(out.entries[0].object_id, core.object_id("a").unwrap());
        assert_eq!(out.devices[&created.device_id].revision, 1);
        assert!(out.note.is_none());
        assert_eq!(out.state.revision, 1);
        assert_eq!(out.state.sha256.as_deref(), Some(first.sha256.as_str()));
        assert_eq!(out.state.my_last_commit, 1);
        assert!(out.state.pending.is_none());
        let first_wrap = unb64(&first.bytes).unwrap()[WRAP_FROM..WRAP_TO].to_vec();

        // Revision 2: an upsert of a and a tombstone of b.
        let next = core
            .seal_next_index(NextIndexInput { upserts: vec![upsert("a", 9, 11), upsert("c", 3, 5)], tombstones: vec!["b".into()] })
            .unwrap();
        assert_eq!(next.revision, 2);
        assert_eq!(unb64(&next.bytes).unwrap()[WRAP_FROM..WRAP_TO], first_wrap[..], "the index's DK wrap is copied");
        let mut state = out.state.clone();
        state.pending = Some(PendingJson { revision: 2, sha256: next.sha256.clone() });
        let out2 = accept(&core, state.clone(), &next, None).unwrap();
        assert_eq!(out2.revision, 2);
        let by_key: BTreeMap<_, _> = out2.entries.iter().map(|e| (e.key.as_str(), e)).collect();
        assert_eq!(by_key["a"].sha256, to_hex(&[9; 32]));
        assert_eq!(by_key["a"].size, 11);
        assert!(by_key["b"].deleted);
        assert!(!by_key["c"].deleted);
        assert_eq!(out2.state.my_last_commit, 2);

        // With the pending object supplied instead of the head (§ 8.5 rule 7): the saved
        // pending commit is revision 2 and Mentor's head is revision 2 too, so its own object counts.
        let mut state = out.state.clone();
        state.pending = Some(PendingJson { revision: 2, sha256: next.sha256.clone() });
        assert!(accept(&core, state, &next, Some(next.bytes.clone())).is_ok());

        // A pending commit the object doesn't match is a foreign writer.
        let mut state = out.state.clone();
        state.pending = Some(PendingJson { revision: 2, sha256: to_hex(&[7; 32]) });
        assert_eq!(accept(&core, state, &next, None).unwrap_err(), "index_foreign_writer");
        // A state of another device id is refused up front.
        assert_eq!(accept(&core, empty_state(&to_hex(&[5; 16])), &next, None).unwrap_err(), "index_foreign_writer");
        // A rolled-back head is refused by § 8.5.
        let mut state = out2.state.clone();
        state.pending = None;
        assert_eq!(accept(&core, state, &first, None).unwrap_err(), "index_rollback");
    }

    #[test]
    fn a_second_computer_unlocks_from_the_wrap_and_a_wrong_password_is_refused() {
        let a_shelf = Arc::new(MemoryShelf::default());
        let a = core_on(&a_shelf);
        let created = create(&a);
        let sealed = a.seal_paper("p", "from computer A").unwrap();

        let b_shelf = Arc::new(MemoryShelf::default());
        let b = core_on(&b_shelf);
        let proof = b.unlock_proof(UnlockProofInput { password: secret(PASSWORD), info: info_of(&created) }).unwrap();
        assert_eq!(proof, created.password_proof);
        let unlocked = b.unlock(UnlockInput { wrap: created.password_wrap.clone(), device_name: "Office desktop".into() }).unwrap();
        assert_eq!(unlocked.vault_id, created.vault_id);
        assert_eq!(unlocked.generation, 1);
        assert_ne!(unlocked.device_id, created.device_id);
        assert_eq!(b.open_paper("p", &sealed.bytes).unwrap(), "from computer A");
        assert_eq!(b.index_object_id().unwrap(), created.index_object_id);
        b.keep().unwrap();
        assert!(b_shelf.peek().is_some());
        // The pending step is used up.
        assert_eq!(
            b.unlock(UnlockInput { wrap: created.password_wrap.clone(), device_name: "x".into() }).unwrap_err(),
            "wrong_password"
        );

        // Wrong password: step 1 gives another proof, step 2 refuses.
        let c = core_on(&Arc::new(MemoryShelf::default()));
        let wrong = c.unlock_proof(UnlockProofInput { password: secret("a different password!"), info: info_of(&created) }).unwrap();
        assert_ne!(wrong, created.password_proof);
        assert_eq!(
            c.unlock(UnlockInput { wrap: created.password_wrap.clone(), device_name: "x".into() }).unwrap_err(),
            "wrong_password"
        );
        assert_eq!(c.status().unwrap().unlocked, false);
    }

    #[test]
    fn a_record_whose_q_differs_from_the_proofs_is_wrong_password() {
        let a = core_on(&Arc::new(MemoryShelf::default()));
        let created = create(&a);
        // A record for the same vault and password with another salt: well-formed, right VK, other Q.
        let (vk, vault_id) = {
            let mut inner = lock(&a.inner);
            let h = a.held(&mut inner).unwrap();
            (h.vk.clone(), h.vault_id)
        };
        let other = {
            let pw = password_text(PASSWORD).unwrap();
            seal_password_wrap(&pw, &vault_id, 1, TEST_KDF, &vk).unwrap().0
        };
        assert_ne!(other[..WRAP_Q_LEN], unb64(&created.password_wrap).unwrap()[..WRAP_Q_LEN]);
        let b = core_on(&Arc::new(MemoryShelf::default()));
        b.unlock_proof(UnlockProofInput { password: secret(PASSWORD), info: info_of(&created) }).unwrap();
        assert_eq!(b.unlock(UnlockInput { wrap: b64(&other), device_name: "x".into() }).unwrap_err(), "wrong_password");

        // Checks run in § 4.5's order before that: a record of another vault, a damaged one.
        let mut wrong_vault = unb64(&created.password_wrap).unwrap();
        wrong_vault[8] ^= 1;
        b.unlock_proof(UnlockProofInput { password: secret(PASSWORD), info: info_of(&created) }).unwrap();
        assert_eq!(b.unlock(UnlockInput { wrap: b64(&wrong_vault), device_name: "x".into() }).unwrap_err(), "wrong_vault");
        b.unlock_proof(UnlockProofInput { password: secret(PASSWORD), info: info_of(&created) }).unwrap();
        assert_eq!(b.unlock(UnlockInput { wrap: b64(&[1, 2, 3]), device_name: "x".into() }).unwrap_err(), "bad_record");
    }

    #[test]
    fn unlock_proof_refuses_weak_settings_before_argon2id() {
        let a = core_on(&Arc::new(MemoryShelf::default()));
        let created = create(&a);
        let mut info = info_of(&created);
        info.kdf.memory_kib = 1024;
        assert_eq!(a.unlock_proof(UnlockProofInput { password: secret(PASSWORD), info }).unwrap_err(), "weak_kdf_settings");
        assert_eq!(a.create(CreateInput { password: secret(""), device_name: "x".into() }).err().unwrap(), "bad_password_text");
    }

    #[test]
    fn the_request_mac_matches_mentors_vector() {
        let pk = [0x11u8; 32];
        let nonce = [0x22u8; 32];
        let body = sha256(br#"{"a":1}"#);
        assert_eq!(to_hex(&body), "015abd7f5cc57a2dd94b7590f04ad8084273905ee33ec5cebeae62276a97f862");
        let mac = request_mac(&pk, &nonce, "POST", "/api/app/v1/vault/index/commit", &body);
        assert_eq!(to_hex(&mac), "f28cf76f67971cea5c9da6121b2576fc7428432270298052b85a39120b84d16c");
    }

    #[test]
    fn request_proof_uses_the_proof_key_and_the_same_framing() {
        let a = core_on(&Arc::new(MemoryShelf::default()));
        let created = create(&a);
        let input = |method: &str| ProofInput {
            nonce: to_hex(&[0x22; 32]),
            method: method.into(),
            path: "/api/app/v1/vault/index/commit".into(),
            body_sha256: "015abd7f5cc57a2dd94b7590f04ad8084273905ee33ec5cebeae62276a97f862".into(),
        };
        let pk = from_hex_exact::<32>(&created.proof_key).unwrap();
        let body = sha256(br#"{"a":1}"#);
        let expected = hmac_sha256(&pk, &[b"esv1 request\0", &[0x22u8; 32], b"POST\0/api/app/v1/vault/index/commit\0", &body]);
        assert_eq!(a.request_proof(input("post")).unwrap(), to_hex(&expected));
        assert_ne!(a.request_proof(input("PUT")).unwrap(), to_hex(&expected));
        let mut bad = input("POST");
        bad.nonce = "00".into();
        assert_eq!(a.request_proof(bad).unwrap_err(), "bad proof input");
    }

    #[test]
    fn state_json_round_trips() {
        let mut s = empty_state(&to_hex(&[1; 16]));
        s.revision = 4;
        s.sha256 = Some(to_hex(&[2; 32]));
        s.last_generation = 1;
        s.my_last_commit = 3;
        s.pending = Some(PendingJson { revision: 4, sha256: to_hex(&[3; 32]) });
        s.max_seen.insert(to_hex(&[1; 16]), 4);
        s.max_seen.insert(to_hex(&[9; 16]), 2);
        let native = state_to_native(&s, Some(0)).unwrap();
        assert_eq!(state_to_json(&native), s);
        let json = serde_json::to_value(&s).unwrap();
        assert!(json.get("deviceId").is_some() && json.get("myLastCommit").is_some() && json.get("maxSeen").is_some());
        let mut broken = s.clone();
        broken.sha256 = None;
        assert_eq!(state_to_native(&broken, None).unwrap_err(), VaultError::IndexBad);
    }

    #[test]
    fn a_broken_keychain_item_is_a_keychain_error_and_forget_clears_it() {
        let shelf = Arc::new(MemoryShelf::default());
        shelf.put(b"not json");
        let core = core_on(&shelf);
        assert!(core.status().unwrap_err().starts_with("keychain: "));
        core.forget().unwrap();
        assert!(shelf.peek().is_none());
        assert_eq!(core.status().unwrap().unlocked, false);
    }

    #[test]
    fn the_release_flag_turns_the_commands_off() {
        assert!(!enabled_for(Some("1")));
        assert!(enabled_for(None));
        assert!(enabled_for(Some("0")));
        assert!(enabled_for(Some("")));
        assert!(VAULT_ENABLED, "a dev build has the vault on");
    }

    #[test]
    fn new_device_changes_the_id_and_re_keeps_the_item() {
        let shelf = Arc::new(MemoryShelf::default());
        let core = core_on(&shelf);
        let created = create(&core);
        let sealed = core.seal_next_index(NextIndexInput { upserts: vec![upsert("a", 1, 1)], tombstones: vec![] }).unwrap();
        let mut st = empty_state(&created.device_id);
        st.pending = Some(PendingJson { revision: 1, sha256: sealed.sha256.clone() });
        accept(&core, st, &sealed, None).unwrap();
        core.keep().unwrap();
        let out = core.new_device(NewDeviceInput { device_name: "Same laptop".into() }).unwrap();
        assert_ne!(out.device_id, created.device_id);
        assert!(!out.device_record.is_empty());
        assert_eq!(core.status().unwrap().device_id.as_deref(), Some(out.device_id.as_str()));
        let item: serde_json::Value = serde_json::from_slice(&shelf.peek().unwrap()).unwrap();
        assert_eq!(item["deviceId"], out.device_id);
        assert_eq!(core_on(&shelf).status().unwrap().device_id.as_deref(), Some(out.device_id.as_str()));
        // No accepted index is cached any more: the next one is a first index.
        assert_eq!(core.seal_next_index(NextIndexInput { upserts: vec![], tombstones: vec![] }).unwrap().revision, 1);
        // Not kept: memory only, the shelf is untouched.
        let loose = core_on(&Arc::new(MemoryShelf::default()));
        create(&loose);
        assert!(loose.new_device(NewDeviceInput { device_name: "x".into() }).is_ok());
    }

    #[test]
    fn a_raised_min_generation_is_re_kept() {
        let shelf = Arc::new(MemoryShelf::default());
        let core = core_on(&shelf);
        let created = create(&core);
        // A computer at generation 2 whose minimum is still 1: the first index it accepts says 2.
        lock(&core.inner).held.as_mut().unwrap().generation = 2;
        core.keep().unwrap();
        let before: serde_json::Value = serde_json::from_slice(&shelf.peek().unwrap()).unwrap();
        assert_eq!(before["minGeneration"], 1);
        let sealed = core.seal_next_index(NextIndexInput { upserts: vec![upsert("a", 1, 1)], tombstones: vec![] }).unwrap();
        let mut st = empty_state(&created.device_id);
        st.pending = Some(PendingJson { revision: 1, sha256: sealed.sha256.clone() });
        let out = accept(&core, st, &sealed, None).unwrap();
        assert_eq!(out.state.min_generation, 2);
        assert_eq!(core.status().unwrap().min_generation, Some(2));
        let after: serde_json::Value = serde_json::from_slice(&shelf.peek().unwrap()).unwrap();
        assert_eq!(after["minGeneration"], 2);
        assert_eq!(core_on(&shelf).status().unwrap().min_generation, Some(2));
    }
}
