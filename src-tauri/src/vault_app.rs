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
use std::time::Instant;

use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Deserializer, Serialize};
use tauri::State;
use zeroize::{Zeroize, ZeroizeOnDrop, Zeroizing};

use crate::vault::bytes::{ct_eq, from_hex_exact, read_u32, to_hex};
use crate::vault::backup_code::{
    code_unlock_proof, decode as decode_code, encode as encode_code, open_code_wrap_secret, seal_code_wrap, CodeSecret,
};
use crate::vault::device_name::{open_device_name, seal_device_name};
use crate::vault::gcm;
use crate::vault::index::{
    accept_index, check_index, open_index, AcceptInput, AcceptNote, IndexDoc, IndexDraft, IndexState, ReaderKeys,
};
use crate::vault::kdf::{hmac_sha256, id_key, index_object_id, kdf, label, paper_object_id, proof_key, sha256, Kind};
use crate::vault::object::{open_dk, open_object, seal_object_with, DkWrap, HEADER_LEN};
use crate::vault::pair::{self, Anchor, PairApprover, PairNew};
use crate::vault::password::{
    check_settings, derive_password_keys, password_text, seal_password_wrap, KdfSettings, PasswordText,
    PasswordWrapParams, DEFAULT_SETTINGS, MAGIC as WRAP_MAGIC, Q_LEN as WRAP_Q_LEN, RECORD_LEN as WRAP_RECORD_LEN,
};
use crate::vault::{rng, DeviceId, Key32, VaultError, VaultId, VaultKeys};
use crate::vault_keychain::{Shelf, SystemShelf};

type Res<T> = Result<T, String>;

/// Encrypted cloud ships with 1.0.0 on Mac and Windows (k-0885; u-538g, u-khnd, u-6oh4), so the
/// commands run in every build, a release (`NEXT_PUBLIC_RELEASE_BUILD=1`) included. While 1.0.0 was to
/// ship without it (u-y26t) a release build compiled this to `false`; `false` turns every command off.
const VAULT_ENABLED: bool = true;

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
    /// This computer holds a copy of the current password record (k-0858: the remember check).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub password_record: Option<bool>,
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
    /// `memoryKiB`, as TypeScript's `KdfSettings` spells it (camelCase would make it `memoryKib`,
    /// which nothing sends: k-0921, every desktop password unlock failed in 1.0.0).
    #[serde(rename = "memoryKiB")]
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
    /// A set-up computer unlocking again after a key change elsewhere (k-0858): Mentor's settings
    /// may not be weaker than the default (or this computer's record, if weaker than that).
    #[serde(default)]
    pub again: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnlockInput {
    pub wrap: String,
    pub device_name: String,
    /// Unlocking again after a key change elsewhere: keep this computer's device id (esv1 § 8.7).
    #[serde(default)]
    pub again: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeInfo {
    pub vault_id: String,
    pub generation: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeProofInput {
    pub code: Secret,
    pub info: CodeInfo,
}

#[derive(Deserialize, Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DeviceRecordJson {
    pub device_id: String,
    pub name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordsInput {
    pub password_wrap: String,
    pub code_wrap: Option<String>,
}

#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct RecordsMatch {
    pub password: bool,
    pub code: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewPasswordInput {
    pub password: Secret,
    #[serde(default)]
    pub current: Option<Secret>,
    #[serde(default)]
    pub info: Option<UnlockInfo>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase", tag = "status")]
pub enum ResealOut {
    #[serde(rename = "ok", rename_all = "camelCase")]
    Ok { generation: u32, password_wrap: String, current_proof: String, proof_key: String },
    #[serde(rename = "wrong")]
    Wrong,
    #[serde(rename = "no_record")]
    NoRecord,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase", tag = "status")]
pub enum NewPasswordOut {
    #[serde(rename = "ok", rename_all = "camelCase")]
    Ok {
        password_wrap: String,
        password_proof: String,
        sha256: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        current_proof: Option<String>,
    },
    #[serde(rename = "same")]
    Same,
    #[serde(rename = "wrong_current")]
    WrongCurrent,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NewCodeOut {
    pub code: String,
    pub code_wrap: String,
    pub code_proof: String,
    pub sha256: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RekeyInput {
    pub password: Secret,
    pub with_code: bool,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RekeyStart {
    pub generation: u32,
    pub index_object_id: String,
    pub proof_key: String,
    pub password_wrap: String,
    pub password_proof: String,
    pub code_wrap: Option<String>,
    pub code_proof: Option<String>,
    pub code: Option<String>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RekeySealed {
    pub bytes: String,
    pub sha256: String,
    pub size: usize,
    pub object_id: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RekeySealedIndex {
    pub bytes: String,
    pub sha256: String,
    pub size: usize,
    pub revision: u64,
    pub object_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RekeyIndexInput {
    pub papers: Vec<Upsert>,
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
pub struct WrapsOut {
    pub password_wrap: String,
    pub code_wrap: Option<String>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AcceptOutput {
    pub state: StateJson,
    pub revision: u64,
    pub sha256: String,
    pub entries: Vec<PlainEntry>,
    pub devices: BTreeMap<String, DeviceOut>,
    pub wraps: WrapsOut,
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
    #[serde(default)]
    pub remove_devices: Vec<String>,
    #[serde(default)]
    pub password_wrap: Option<String>,
    /// `{ "sha256": null }` = no backup code; absent = carried forward.
    #[serde(default)]
    pub code_wrap: Option<CodeWrapSet>,
}

#[derive(Deserialize)]
pub struct ReadIndexInput {
    pub bytes: String,
}

/// What an index object lists; nothing is accepted.
#[derive(Serialize, Debug)]
pub struct IndexListing {
    pub entries: Vec<PlainEntry>,
    pub devices: BTreeMap<String, DeviceOut>,
}

/// Re-publish from this computer (§ 8.7).
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepublishInput {
    pub state: StateJson,
    pub head: String,
    pub server_revision: u64,
    pub upserts: Vec<Upsert>,
    pub vouch: bool,
}

#[derive(Deserialize)]
pub struct CodeWrapSet {
    pub sha256: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProofInput {
    pub nonce: String,
    pub method: String,
    pub path: String,
    pub body_sha256: String,
}

// ---------------------------------------------------------------- pairing shapes (k-0864, esv1 § 11.4)

/// N, step 1: what Mentor said about the vault (`GET /vault`).
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairBeginInput {
    pub vault_id: String,
    pub generation: u32,
}

/// N, step 1: what N sends to `POST /vault/pair` (hex).
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PairBegun {
    pub pair_id: String,
    pub device_id: String,
    pub commitment: String,
}

/// A public key (65 bytes, base64) and a device id (hex), as Mentor relays them.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairKeyInput {
    pub pair_id: String,
    pub key: String,
    #[serde(default)]
    pub device_id: Option<String>,
}

/// N, step 3: `Yn` to send (`/reveal`) and code A to show.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PairRevealed {
    pub key: String,
    pub code_a: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairCodeInput {
    pub pair_id: String,
    pub code: String,
}

/// N, step 7: the box Mentor relayed, and this computer's name for its device record.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairFinishInput {
    pub pair_id: String,
    #[serde(rename = "box")]
    pub sealed: String,
    pub device_name: String,
}

/// N joined (§ 11.4.5): the device record to register, and the index state the anchor seeds
/// (none without an anchor). The state has no sync base: the first sync keeps both copies.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PairJoined {
    pub vault_id: String,
    pub generation: u32,
    pub device_id: String,
    pub device_record: String,
    pub state: Option<StateJson>,
}

/// A, step 2: the open request as Mentor listed it.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairRequestInput {
    pub pair_id: String,
    pub vault_id: String,
    pub generation: u32,
    pub device_id: String,
    pub commitment: String,
}

/// A, step 2: what A sends to `/answer`.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PairAnswered {
    pub key: String,
    pub device_id: String,
}

/// A, step 5: the box to send (`/bundle`) and code N to show.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PairApproved {
    #[serde(rename = "box")]
    pub sealed: String,
    pub code_n: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairCancelInput {
    pub pair_id: String,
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
    /// k-0858: this computer's copy of the current password record (base64), absent before.
    #[serde(default)]
    password_wrap: Option<String>,
    /// k-0858: the previous generation's VK (hex), read-only, for the chain walk (§ 8.5 rule 4).
    #[serde(default)]
    previous_vk: Option<String>,
    #[serde(default)]
    previous_generation: Option<u32>,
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
    /// This computer's copy of the current password record (the remember check, § 4.6).
    password_wrap: Option<Vec<u8>>,
    /// The previous generation and its VK, read-only, for the chain walk across a key change.
    previous: Option<(u32, Key32)>,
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

    /// The keychain item as JSON, built by hand into zeroizing memory (nothing needs escaping:
    /// hex and standard base64 only).
    fn item(&self) -> Zeroizing<String> {
        let vk = Zeroizing::new(to_hex(self.vk.as_bytes()));
        let mut out = Zeroizing::new(format!(
            "{{\"vaultId\":\"{}\",\"generation\":{},\"deviceId\":\"{}\",\"minGeneration\":{},\"vk\":\"{}\",\"passwordWrapSha256\":\"{}\"",
            to_hex(&self.vault_id),
            self.generation,
            to_hex(&self.device_id),
            self.min_generation,
            &*vk,
            to_hex(&self.password_wrap_sha256),
        ));
        if let Some(record) = &self.password_wrap {
            out.push_str(&format!(",\"passwordWrap\":\"{}\"", b64(record)));
        }
        if let Some((g, pvk)) = &self.previous {
            let hex = Zeroizing::new(to_hex(pvk.as_bytes()));
            out.push_str(&format!(",\"previousVk\":\"{}\",\"previousGeneration\":{}", &*hex, g));
        }
        out.push('}');
        out
    }

    fn from_item(raw: &[u8]) -> Res<Held> {
        let bad = || keychain("the stored vault key is unreadable".to_string());
        let item: KeptItem = serde_json::from_slice(raw).map_err(|_| bad())?;
        let vk = Zeroizing::new(from_hex_exact::<32>(&item.vk).ok_or_else(bad)?);
        let password_wrap = match &item.password_wrap {
            None => None,
            // A copy of another length is no record: held as none, so the key still loads and the next
            // records check (`adopt_records`) stores a good copy.
            Some(t) => Some(STANDARD.decode(t).map_err(|_| bad())?).filter(|r| r.len() == WRAP_RECORD_LEN),
        };
        let previous = match (&item.previous_vk, item.previous_generation) {
            (Some(hex), Some(g)) => Some((g, Key32::from_bytes(*Zeroizing::new(from_hex_exact::<32>(hex).ok_or_else(bad)?)))),
            (None, None) => None,
            _ => return Err(bad()),
        };
        Ok(Held {
            vk: Key32::from_bytes(*vk),
            vault_id: from_hex_exact::<16>(&item.vault_id).ok_or_else(bad)?,
            generation: item.generation,
            device_id: from_hex_exact::<16>(&item.device_id).ok_or_else(bad)?,
            min_generation: item.min_generation,
            password_wrap_sha256: from_hex_exact::<32>(&item.password_wrap_sha256).ok_or_else(bad)?,
            password_wrap,
            previous,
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

/// Between `vault_code_unlock_proof` and `vault_unlock_by_code` (§ 5.4).
struct UnlockingCode {
    secret: CodeSecret,
    vault_id: VaultId,
    generation: u32,
}

/// A full key change in progress (§ 11.3): the new generation beside the held one until the switch-over.
struct PendingRekey {
    vk: Key32,
    generation: u32,
    password_wrap: Vec<u8>,
    password_wrap_sha256: [u8; 32],
    code_wrap_sha256: Option<[u8; 32]>,
}

impl PendingRekey {
    fn keys(&self, vault_id: &VaultId) -> VaultKeys {
        VaultKeys { vault_id: *vault_id, generation: self.generation, vk: self.vk.clone(), min_generation: self.generation }
    }
}

#[derive(Default)]
struct Inner {
    loaded: bool,
    held: Option<Held>,
    kept: bool,
    accepted: Option<AcceptedIndex>,
    papers: HashMap<[u8; 32], Wrapped>,
    unlocking: Option<Unlocking>,
    unlocking_code: Option<UnlockingCode>,
    /// A new password record made by `new_password_wrap`, until Mentor takes it.
    pending_password: Option<Vec<u8>>,
    rekey: Option<PendingRekey>,
    /// A pairing this computer started as the new computer (§ 11.4), memory only.
    pair_new: Option<Timed<PairNew>>,
    /// A pairing this computer answered as the approver, memory only.
    pair_approver: Option<Timed<PairApprover>>,
}

/// A pairing side and the moment its 600 s started (this computer's monotonic clock).
struct Timed<T> {
    started: Instant,
    pair_id: [u8; 16],
    side: T,
}

impl Inner {
    fn fresh(&mut self, held: Held) {
        self.held = Some(held);
        self.loaded = true;
        self.kept = false;
        self.accepted = None;
        self.papers.clear();
        self.pending_password = None;
        self.rekey = None;
        self.pair_new = None;
        self.pair_approver = None;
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

fn plain_entries(index: &IndexDoc) -> Vec<PlainEntry> {
    index
        .entries
        .iter()
        .map(|e| PlainEntry {
            key: e.key.clone(),
            object_id: to_hex(&e.object_id),
            sha256: to_hex(&e.sha256),
            size: e.size,
            deleted: e.deleted,
        })
        .collect()
}

fn plain_devices(index: &IndexDoc) -> BTreeMap<String, DeviceOut> {
    index
        .devices
        .iter()
        .map(|(d, e)| (to_hex(d), DeviceOut { revision: e.revision, removed: e.removed.then_some(true) }))
        .collect()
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
            None => CoreStatus {
                unlocked: false,
                kept: false,
                vault_id: None,
                generation: None,
                device_id: None,
                min_generation: None,
                password_record: None,
            },
            Some(h) => CoreStatus {
                unlocked: true,
                kept,
                vault_id: Some(to_hex(&h.vault_id)),
                generation: Some(h.generation),
                device_id: Some(to_hex(&h.device_id)),
                min_generation: Some(h.min_generation),
                password_record: Some(h.password_wrap.is_some()),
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
            password_wrap: Some(wrap.clone()),
            previous: None,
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

    /// The weakest (memory, passes) a set-up computer sends a password proof at (§ 4.6): the
    /// default, or its own copy of the record when that is weaker.
    fn known_settings(&self, record: Option<&[u8]>) -> (u32, u32) {
        match record.filter(|r| r.len() == WRAP_RECORD_LEN) {
            Some(r) => (read_u32(r, 28).min(self.kdf.memory_kib), read_u32(r, 32).min(self.kdf.passes)),
            None => (self.kdf.memory_kib, self.kdf.passes),
        }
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
        if input.again {
            // Unlocking again is the one time a set-up computer sends a new unlock proof (§ 11.3
            // step 6). A hostile server could ask with cheaper settings to make that proof an
            // easier guessing target (§ 4.6): refuse anything below what this computer knows.
            let floor = {
                let mut inner = lock(&self.inner);
                self.ensure_loaded(&mut inner)?;
                self.known_settings(inner.held.as_ref().and_then(|h| h.password_wrap.as_deref()))
            };
            at_least(params.settings, floor)?;
        }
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
        self.after_unlock(vault_id, generation, vk, &input.device_name, input.again, Some(record), None)
    }

    /// § 5.4 step 1 (a mistyped code is refused here and never reaches Mentor), then the proof.
    pub fn code_unlock_proof(&self, input: CodeProofInput) -> Res<String> {
        let secret = decode_code(&input.code.0).map_err(code)?;
        let vault_id = hex_n::<16>(&input.info.vault_id, VaultError::WrongVault)?;
        let proof = code_unlock_proof(&secret, &vault_id, input.info.generation);
        lock(&self.inner).unlocking_code = Some(UnlockingCode { secret, vault_id, generation: input.info.generation });
        Ok(to_hex(proof.as_bytes()))
    }

    /// § 5.4 steps 2–6 on the record Mentor released; it must be of the generation the proof named.
    pub fn unlock_by_code(&self, input: UnlockInput) -> Res<UnlockedVault> {
        let pending = lock(&self.inner).unlocking_code.take().ok_or_else(|| code(VaultError::WrongCode))?;
        let record = unb64(&input.wrap)?;
        let opened = open_code_wrap_secret(&record, &pending.secret, &pending.vault_id, 1).map_err(code)?;
        if opened.generation != pending.generation {
            return Err(code(VaultError::WrongCode));
        }
        // No password record on a computer unlocked by its code: it sets a new password next.
        self.after_unlock(pending.vault_id, opened.generation, opened.vk, &input.device_name, input.again, None, None)
    }

    /// What an unlock leads to: a new device id; or, `again` on a computer that already holds a
    /// key of this vault, the same device id, its accepted index if the generation is the same,
    /// and the key it held kept as the previous generation's (§ 8.5 rule 4, § 8.7). A pairing
    /// passes `chosen`: the device id it committed to (`newDeviceId`, § 11.4.5).
    #[allow(clippy::too_many_arguments)]
    fn after_unlock(
        &self,
        vault_id: VaultId,
        generation: u32,
        vk: Key32,
        device_name: &str,
        again: bool,
        record: Option<Vec<u8>>,
        chosen: Option<DeviceId>,
    ) -> Res<UnlockedVault> {
        let mut inner = lock(&self.inner);
        if again {
            self.ensure_loaded(&mut inner)?;
        }
        let prior = match &inner.held {
            Some(h) if again && ct_eq(&h.vault_id, &vault_id) => Some((
                h.device_id,
                h.generation,
                h.min_generation,
                h.vk.clone(),
                h.previous.clone(),
                h.password_wrap_sha256,
            )),
            _ => None,
        };
        let (device_id, previous, min_generation, old_sha, same_generation) = match prior {
            Some((device_id, old_g, old_min, old_vk, old_prev, old_sha)) => {
                if generation < old_min {
                    return Err(code(VaultError::OldGeneration));
                }
                let previous = if generation == old_g + 1 {
                    Some((old_g, old_vk))
                } else if generation == old_g {
                    old_prev
                } else {
                    None
                };
                (device_id, previous, generation.max(old_min), Some(old_sha), generation == old_g)
            }
            None => (match chosen {
                Some(d) => d,
                None => rng::bytes::<16>().map_err(code)?,
            }, None, generation, None, false),
        };
        let password_wrap_sha256 = record.as_deref().map(sha256).or(old_sha).unwrap_or([0u8; 32]);
        let held = Held { vk, vault_id, generation, device_id, min_generation, password_wrap_sha256, password_wrap: record, previous };
        let device_record = seal_device_name(&held.keys(), &device_id, device_name).map_err(code)?;
        if old_sha.is_some() {
            let was_kept = inner.kept;
            let accepted = if same_generation { inner.accepted.take() } else { None };
            inner.fresh(held);
            inner.kept = was_kept;
            inner.accepted = accepted;
            if was_kept {
                let item = inner.held.as_ref().ok_or_else(no_key)?.item();
                self.shelf.store(item.as_bytes()).map_err(keychain)?;
            }
        } else {
            inner.unlocking = None;
            inner.fresh(held);
        }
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
        self.shelf.delete().map_err(keychain)?;
        // Read back: a platform can answer a delete it did not make (macOS through `keyring`), and
        // "turned off" must mean the key is gone from this computer.
        match self.shelf.load().map_err(keychain)? {
            None => Ok(()),
            Some(_) => Err(keychain("the vault key could not be deleted".to_string())),
        }
    }

    /// esv1 § 8.7: a new device id when this computer's local index state was lost.
    pub fn new_device(&self, input: NewDeviceInput) -> Res<NewDeviceOut> {
        let mut inner = lock(&self.inner);
        let h = self.held(&mut inner)?;
        let device_id: DeviceId = rng::bytes::<16>().map_err(code)?;
        let record = seal_device_name(&h.keys(), &device_id, &input.device_name).map_err(code)?;
        h.device_id = device_id;
        inner.accepted = None;
        inner.pair_approver = None;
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
        let reader = ReaderKeys { vault_id: h.vault_id, generation: h.generation, vk: h.vk.clone(), previous: h.previous.clone() };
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
        // § 8.5 rule 4: the previous generation's key was for the walk to this index, now done.
        let spent = result.index.generation == h.generation && h.previous.take().is_some();
        let out = AcceptOutput {
            state: state_to_json(&result.state),
            revision: result.index.revision,
            sha256: to_hex(&sha),
            entries: plain_entries(&result.index),
            devices: plain_devices(&result.index),
            wraps: WrapsOut {
                password_wrap: to_hex(&result.index.password_wrap),
                code_wrap: result.index.code_wrap.map(|c| to_hex(&c)),
            },
            note: match result.note {
                AcceptNote::None => None,
                AcceptNote::ChainGap => Some("chain_gap"),
            },
        };
        inner.accepted = Some(AcceptedIndex { doc: result.index, sha256: sha, wrapped });
        if raised {
            // § 4.5: the raised minimum survives a restart.
            self.rekeep(&inner)?;
        } else if spent {
            // The index is good either way; a refused store leaves the old item, tidied by the next one.
            let _ = self.rekeep(&inner);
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
        for d in &input.remove_devices {
            draft.set_removed(&hex_n::<16>(d, VaultError::IndexBad)?, true);
        }
        if let Some(sha) = &input.password_wrap {
            draft.set_password_wrap(&hex_n::<32>(sha, VaultError::IndexBad)?);
        }
        if let Some(set) = &input.code_wrap {
            match &set.sha256 {
                None => draft.set_code_wrap(None),
                Some(sha) => draft.set_code_wrap(Some(&hex_n::<32>(sha, VaultError::IndexBad)?)),
            }
        }
        let id = index_object_id(&vk, &vault_id, generation);
        let reuse = inner.accepted.as_ref().map(|a| a.wrapped.clone());
        let bytes = seal(&keys, Kind::Index, &id, &draft.to_bytes(), reuse.as_ref()).map_err(code)?;
        Ok(SealedIndex { sha256: to_hex(&sha256(&bytes)), size: bytes.len(), revision, bytes: b64(&bytes) })
    }

    /// § 6.5 and § 8.4 on an index object, and what it lists: nothing is accepted or remembered.
    pub fn read_index(&self, input: ReadIndexInput) -> Res<IndexListing> {
        let mut inner = lock(&self.inner);
        let keys = self.held(&mut inner)?.keys();
        let index = open_index(&unb64(&input.bytes)?, &keys).map_err(code)?;
        Ok(IndexListing { entries: plain_entries(&index), devices: plain_devices(&index) })
    }

    /// § 8.7: Mentor's head as this computer's new list. The page accepts it once Mentor took it.
    pub fn seal_republish(&self, input: RepublishInput) -> Res<SealedIndex> {
        let mut inner = lock(&self.inner);
        let h = self.held(&mut inner)?;
        if input.state.device_id.to_ascii_lowercase() != to_hex(&h.device_id) {
            return Err(code(VaultError::IndexForeignWriter));
        }
        let mut keys = h.keys();
        keys.min_generation = keys.min_generation.max(input.state.min_generation);
        let state = state_to_native(&input.state, None).map_err(code)?;
        let object = unb64(&input.head)?;
        let head = open_index(&object, &keys).map_err(code)?;
        let (mut draft, revision) = IndexDraft::republish(&head, &sha256(&object), input.server_revision, &state, input.vouch);
        for u in &input.upserts {
            let oid = paper_object_id(&h.vk, &h.vault_id, h.generation, &u.key).map_err(code)?;
            draft.put(&u.key, &oid, &hex_n::<32>(&u.sha256, VaultError::IndexBadEntry)?, u.size, Vec::new()).map_err(code)?;
        }
        let plain = draft.to_bytes();
        // A writer never makes a list its own readers would refuse (tsCore: `sealIndex`).
        check_index(&plain, &h.vault_id, h.generation, &id_key(&h.vk, &h.vault_id, h.generation)).map_err(code)?;
        let id = index_object_id(&h.vk, &h.vault_id, h.generation);
        let reuse = Wrapped::of_object(&object, &h.vk).map_err(code)?;
        let bytes = seal(&keys, Kind::Index, &id, &plain, Some(&reuse)).map_err(code)?;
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

    // ------------------------------------------------------------ k-0858

    fn rekeep(&self, inner: &Inner) -> Res<()> {
        if inner.kept {
            let item = inner.held.as_ref().ok_or_else(no_key)?.item();
            self.shelf.store(item.as_bytes()).map_err(keychain)?;
        }
        Ok(())
    }

    /// The computers list (§ 7): each name opened with the held VK, `None` for one that doesn't open.
    pub fn open_device_names(&self, records: Vec<DeviceRecordJson>) -> Res<Vec<Option<String>>> {
        let mut inner = lock(&self.inner);
        let keys = self.held(&mut inner)?.keys();
        Ok(records
            .iter()
            .map(|r| {
                let id = from_hex_exact::<16>(&r.device_id.to_ascii_lowercase())?;
                let bytes = STANDARD.decode(&r.name).ok()?;
                open_device_name(&bytes, &keys, &id).ok()
            })
            .collect())
    }

    /// Mentor's records against the accepted index's hashes (§ 8.2); a matching password record
    /// becomes this computer's copy.
    pub fn adopt_records(&self, input: RecordsInput) -> Res<RecordsMatch> {
        let mut inner = lock(&self.inner);
        self.ensure_loaded(&mut inner)?;
        let (index_pw, index_code) = match &inner.accepted {
            Some(a) => (a.doc.password_wrap, a.doc.code_wrap),
            None => return Err(code(VaultError::IndexBad)),
        };
        let record = unb64(&input.password_wrap)?;
        let pw_sha = sha256(&record);
        let password = ct_eq(&pw_sha, &index_pw);
        let code_sha = match &input.code_wrap {
            None => None,
            Some(t) => Some(sha256(&unb64(t)?)),
        };
        let code_ok = match (code_sha, index_code) {
            (None, None) => true,
            (Some(a), Some(b)) => ct_eq(&a, &b),
            _ => false,
        };
        let h = inner.held.as_mut().ok_or_else(no_key)?;
        if password && h.password_wrap.as_deref().map(sha256) != Some(pw_sha) {
            h.password_wrap = Some(record);
            h.password_wrap_sha256 = pw_sha;
            self.rekeep(&inner)?;
        }
        Ok(RecordsMatch { password, code: code_ok })
    }

    /// The 30-day remember check: one Argon2id on this computer's copy of the record, nothing sent.
    pub fn check_password(&self, password: Secret) -> Res<&'static str> {
        let (record, vk) = {
            let mut inner = lock(&self.inner);
            let h = self.held(&mut inner)?;
            match &h.password_wrap {
                None => return Ok("no_record"),
                Some(r) => (r.clone(), h.vk.clone()),
            }
        };
        let text = password.text()?;
        match open_own_record(&record, &text) {
            Ok((opened, _)) => Ok(if ct_eq(opened.as_bytes(), vk.as_bytes()) { "ok" } else { "wrong" }),
            Err(VaultError::WrongPassword) => Ok("wrong"),
            Err(e) => Err(code(e)),
        }
    }

    /// Mentor docs/VAULT.md § 13 (k-0858, u-ks0v): Mentor lost `VAULT_SEAL_KEY`. Hands back exactly what it
    /// held: this computer's copy of the current password record, its unlock proof and the proof key. Only
    /// when that record opens, with the password typed now, to the VK held at the held generation: never a
    /// new record, so Mentor learns nothing it didn't have.
    pub fn reseal_records(&self, password: Secret) -> Res<ResealOut> {
        let (record, vk, vault_id, generation) = {
            let mut inner = lock(&self.inner);
            let h = self.held(&mut inner)?;
            match &h.password_wrap {
                Some(r) if r.len() == WRAP_RECORD_LEN && read_u32(r, 24) == h.generation => (r.clone(), h.vk.clone(), h.vault_id, h.generation),
                _ => return Ok(ResealOut::NoRecord),
            }
        };
        let text = password.text()?;
        match open_own_record(&record, &text) {
            Ok((opened, proof)) if ct_eq(opened.as_bytes(), vk.as_bytes()) => Ok(ResealOut::Ok {
                generation,
                password_wrap: b64(&record),
                current_proof: to_hex(proof.as_bytes()),
                proof_key: to_hex(proof_key(&vk, &vault_id, generation).as_bytes()),
            }),
            Ok(_) | Err(VaultError::WrongPassword) => Ok(ResealOut::Wrong),
            Err(e) => Err(code(e)),
        }
    }

    /// § 11.1: a new password record of the held VK. Argon2id runs outside the lock.
    pub fn new_password_wrap(&self, input: NewPasswordInput) -> Res<NewPasswordOut> {
        let (record, vk, vault_id, generation) = {
            let mut inner = lock(&self.inner);
            let h = self.held(&mut inner)?;
            (h.password_wrap.clone(), h.vk.clone(), h.vault_id, h.generation)
        };
        let new_text = input.password.text()?;
        let mut current_proof = None;
        if let Some(current) = &input.current {
            let current_text = current.text()?;
            match &record {
                Some(r) => match open_own_record(r, &current_text) {
                    Ok((opened, proof)) => {
                        if !ct_eq(opened.as_bytes(), vk.as_bytes()) {
                            return Ok(NewPasswordOut::WrongCurrent);
                        }
                        current_proof = Some(to_hex(proof.as_bytes()));
                    }
                    Err(VaultError::WrongPassword) => return Ok(NewPasswordOut::WrongCurrent),
                    Err(e) => return Err(code(e)),
                },
                None => {
                    let info = input.info.as_ref().ok_or_else(|| code(VaultError::BadRecord))?;
                    let params = PasswordWrapParams {
                        vault_id,
                        generation: info.generation,
                        settings: KdfSettings { memory_kib: info.kdf.memory_kib, passes: info.kdf.passes, lanes: info.kdf.lanes },
                        salt: hex_n::<32>(&info.kdf.salt, VaultError::BadRecord)?,
                    };
                    // The same rule as unlocking again: this computer is set up (§ 4.6).
                    at_least(params.settings, self.known_settings(None))?;
                    let keys = derive_password_keys(&current_text, &params).map_err(code)?;
                    current_proof = Some(to_hex(keys.unlock_proof.as_bytes()));
                }
            }
        }
        // § 11.1: refused if it opens the current record (one Argon2id).
        match &record {
            Some(r) => match open_own_record(r, &new_text) {
                Ok(_) => return Ok(NewPasswordOut::Same),
                Err(VaultError::WrongPassword) => {}
                Err(e) => return Err(code(e)),
            },
            None => {
                if let Some(current) = &input.current {
                    if current.text()?.as_bytes() == new_text.as_bytes() {
                        return Ok(NewPasswordOut::Same);
                    }
                }
            }
        }
        let settings = settings_for(record.as_deref(), self.kdf);
        let (wrap, proof) = seal_password_wrap(&new_text, &vault_id, generation, settings, &vk).map_err(code)?;
        let sha = sha256(&wrap);
        let mut inner = lock(&self.inner);
        // The held key must still be the one the record wraps (no unlock or key change meanwhile).
        match &inner.held {
            Some(h) if ct_eq(h.vk.as_bytes(), vk.as_bytes()) => {}
            _ => return Err(no_key()),
        }
        inner.pending_password = Some(wrap.clone());
        Ok(NewPasswordOut::Ok {
            password_wrap: b64(&wrap),
            password_proof: to_hex(proof.as_bytes()),
            sha256: to_hex(&sha),
            current_proof,
        })
    }

    /// Mentor took the new record: it becomes the current one and this computer's copy.
    pub fn adopt_password_wrap(&self) -> Res<()> {
        let mut inner = lock(&self.inner);
        self.ensure_loaded(&mut inner)?;
        let record = inner.pending_password.take().ok_or_else(|| code(VaultError::BadRecord))?;
        let h = inner.held.as_mut().ok_or_else(no_key)?;
        h.password_wrap_sha256 = sha256(&record);
        h.password_wrap = Some(record);
        self.rekeep(&inner)
    }

    /// § 11.2: a new backup code of the held VK. The code text goes to the page once, to be printed.
    pub fn new_backup_code(&self) -> Res<NewCodeOut> {
        let mut inner = lock(&self.inner);
        let h = self.held(&mut inner)?;
        let secret = CodeSecret::generate().map_err(code)?;
        let (wrap, proof) = seal_code_wrap(&secret, &h.vault_id, h.generation, &h.vk).map_err(code)?;
        Ok(NewCodeOut { code: encode_code(&secret), code_wrap: b64(&wrap), code_proof: to_hex(proof.as_bytes()), sha256: to_hex(&sha256(&wrap)) })
    }

    /// § 11.3 steps 2 and 4: a new VK g + 1 beside the held one, its password record and maybe a code.
    pub fn begin_rekey(&self, input: RekeyInput) -> Res<RekeyStart> {
        let (vault_id, generation, record) = {
            let mut inner = lock(&self.inner);
            self.held(&mut inner)?;
            if inner.accepted.is_none() {
                return Err(code(VaultError::IndexBad));
            }
            let h = inner.held.as_ref().ok_or_else(no_key)?;
            (h.vault_id, h.generation.checked_add(1).ok_or_else(|| code(VaultError::BadRecord))?, h.password_wrap.clone())
        };
        let text = input.password.text()?;
        let vk = Key32::from_bytes(rng::bytes::<32>().map_err(code)?);
        let settings = settings_for(record.as_deref(), self.kdf);
        let (wrap, proof) = seal_password_wrap(&text, &vault_id, generation, settings, &vk).map_err(code)?;
        drop(text);
        let code_parts = if input.with_code {
            let secret = CodeSecret::generate().map_err(code)?;
            let (cw, cp) = seal_code_wrap(&secret, &vault_id, generation, &vk).map_err(code)?;
            Some((encode_code(&secret), cw, cp))
        } else {
            None
        };
        let start = RekeyStart {
            generation,
            index_object_id: to_hex(&index_object_id(&vk, &vault_id, generation)),
            proof_key: to_hex(proof_key(&vk, &vault_id, generation).as_bytes()),
            password_wrap: b64(&wrap),
            password_proof: to_hex(proof.as_bytes()),
            code_wrap: code_parts.as_ref().map(|(_, cw, _)| b64(cw)),
            code_proof: code_parts.as_ref().map(|(_, _, cp)| to_hex(cp.as_bytes())),
            code: code_parts.as_ref().map(|(t, _, _)| t.clone()),
        };
        let mut inner = lock(&self.inner);
        match &inner.held {
            Some(h) if ct_eq(&h.vault_id, &vault_id) && h.generation + 1 == generation => {}
            _ => return Err(no_key()),
        }
        inner.rekey = Some(PendingRekey {
            vk,
            generation,
            password_wrap_sha256: sha256(&wrap),
            password_wrap: wrap,
            code_wrap_sha256: code_parts.as_ref().map(|(_, cw, _)| sha256(cw)),
        });
        Ok(start)
    }

    fn rekey_parts(&self, inner: &mut Inner) -> Res<(VaultKeys, VaultKeys, DeviceId)> {
        let h = self.held(inner)?;
        let (old, vault_id, device_id) = (h.keys(), h.vault_id, h.device_id);
        let r = inner.rekey.as_ref().ok_or_else(|| code(VaultError::UnknownGeneration))?;
        Ok((old, r.keys(&vault_id), device_id))
    }

    /// A paper under the pending VK: a new DK, the new generation's object id.
    pub fn rekey_seal_paper(&self, key: &str, text: &str) -> Res<RekeySealed> {
        let mut inner = lock(&self.inner);
        let (_, new, _) = self.rekey_parts(&mut inner)?;
        let oid = paper_object_id(&new.vk, &new.vault_id, new.generation, key).map_err(code)?;
        let bytes = seal(&new, Kind::Paper, &oid, text.as_bytes(), None).map_err(code)?;
        Ok(RekeySealed { sha256: to_hex(&sha256(&bytes)), size: bytes.len(), object_id: to_hex(&oid), bytes: b64(&bytes) })
    }

    /// Every name that opens with the held VK, re-sealed under the pending one (§ 7).
    pub fn rekey_device_names(&self, records: Vec<DeviceRecordJson>) -> Res<Vec<DeviceRecordJson>> {
        let mut inner = lock(&self.inner);
        let (old, new, _) = self.rekey_parts(&mut inner)?;
        let mut out = Vec::new();
        for r in &records {
            let Some(id) = from_hex_exact::<16>(&r.device_id.to_ascii_lowercase()) else { continue };
            let Ok(bytes) = STANDARD.decode(&r.name) else { continue };
            let Ok(name) = open_device_name(&bytes, &old, &id) else { continue };
            let sealed = seal_device_name(&new, &id, &name).map_err(code)?;
            out.push(DeviceRecordJson { device_id: to_hex(&id), name: b64(&sealed) });
        }
        Ok(out)
    }

    /// The first index of the pending generation (§ 11.3 step 3), on the accepted one.
    pub fn rekey_seal_index(&self, input: RekeyIndexInput) -> Res<RekeySealedIndex> {
        let mut inner = lock(&self.inner);
        let (_, new, device_id) = self.rekey_parts(&mut inner)?;
        let r = inner.rekey.as_ref().ok_or_else(|| code(VaultError::UnknownGeneration))?;
        let (wrap_sha, code_sha) = (r.password_wrap_sha256, r.code_wrap_sha256);
        let a = inner.accepted.as_ref().ok_or_else(|| code(VaultError::IndexBad))?;
        let mut given: HashMap<&str, &Upsert> = HashMap::new();
        for p in &input.papers {
            if given.insert(p.key.as_str(), p).is_some() {
                return Err("rekey: a paper given twice".into());
            }
        }
        let mut draft = IndexDraft::next(&a.doc, &a.sha256, &device_id);
        draft.start_generation(new.generation);
        for e in &a.doc.entries {
            let oid = paper_object_id(&new.vk, &new.vault_id, new.generation, &e.key).map_err(code)?;
            if e.deleted {
                // A tombstone keeps telling other computers the paper is gone, under its new object id.
                draft.put(&e.key, &oid, &e.sha256, e.size, Vec::new()).map_err(code)?;
                draft.delete(&e.key);
                continue;
            }
            let p = given.remove(e.key.as_str()).ok_or_else(|| format!("rekey: paper not re-sealed: {}", e.key))?;
            draft.put(&e.key, &oid, &hex_n::<32>(&p.sha256, VaultError::IndexBadEntry)?, p.size, Vec::new()).map_err(code)?;
        }
        if !given.is_empty() {
            return Err("rekey: a paper the accepted index does not list".into());
        }
        draft.set_password_wrap(&wrap_sha);
        draft.set_code_wrap(code_sha.as_ref());
        let revision = a.doc.revision + 1;
        let id = index_object_id(&new.vk, &new.vault_id, new.generation);
        let plain = draft.to_bytes();
        // A writer never produces an index its own readers would refuse (§ 8.4).
        check_index(&plain, &new.vault_id, new.generation, &id_key(&new.vk, &new.vault_id, new.generation)).map_err(code)?;
        let bytes = seal(&new, Kind::Index, &id, &plain, None).map_err(code)?;
        Ok(RekeySealedIndex { sha256: to_hex(&sha256(&bytes)), size: bytes.len(), revision, object_id: to_hex(&id), bytes: b64(&bytes) })
    }

    /// After Mentor's switch-over (§ 11.3 step 5–6): the pending VK is the held one; the old one
    /// stays read-only as the previous generation's; the minimum generation is g + 1.
    pub fn commit_rekey(&self) -> Res<()> {
        let mut inner = lock(&self.inner);
        self.ensure_loaded(&mut inner)?;
        let r = inner.rekey.take().ok_or_else(|| code(VaultError::UnknownGeneration))?;
        let h = inner.held.as_mut().ok_or_else(no_key)?;
        if r.generation != h.generation + 1 {
            return Err(code(VaultError::UnknownGeneration));
        }
        let old = (h.generation, h.vk.clone());
        h.vk = r.vk.clone();
        h.generation = r.generation;
        h.min_generation = r.generation;
        h.password_wrap_sha256 = r.password_wrap_sha256;
        h.password_wrap = Some(r.password_wrap.clone());
        h.previous = Some(old);
        inner.accepted = None;
        inner.pair_approver = None;
        inner.papers.clear();
        inner.pending_password = None;
        self.rekeep(&inner)
    }

    pub fn cancel_rekey(&self) -> Res<()> {
        lock(&self.inner).rekey = None;
        Ok(())
    }

    // ------------------------------------------------------------ k-0864: pairing (§ 11.4)
    //
    // One pairing per side at a time, in memory only, each with its own 600 s from its start.
    // The page names the pairing it means (`pairId`); another id is `pair_no_session` and
    // changes nothing. Bytes that aren't valid hex or base64 reach the esv1 checks as empty,
    // so they fail there, with the spec's code, and end the pairing like any other refusal.

    /// N, step 1. Ends any pairing this computer had started. A computer that holds a key
    /// doesn't pair (`already_unlocked`): joining would replace its device id and index state.
    pub fn pair_begin(&self, input: PairBeginInput) -> Res<PairBegun> {
        let mut inner = lock(&self.inner);
        inner.pair_new = None;
        self.ensure_loaded(&mut inner)?;
        if inner.held.is_some() {
            return Err("already_unlocked".into());
        }
        let vault_id = hex_n::<16>(&input.vault_id, VaultError::BadRecord)?;
        let side = PairNew::begin(vault_id, input.generation).map_err(code)?;
        let out = PairBegun {
            pair_id: to_hex(&side.pair_id),
            device_id: to_hex(&side.new_device_id),
            commitment: to_hex(&side.commitment),
        };
        inner.pair_new = Some(Timed { started: Instant::now(), pair_id: side.pair_id, side });
        Ok(out)
    }

    /// N, step 3: the first answer (`Ya`, the approver's device id) → `Yn` and code A.
    pub fn pair_reveal(&self, input: PairKeyInput) -> Res<PairRevealed> {
        let mut inner = lock(&self.inner);
        let t = pair_side(&mut inner.pair_new, &input.pair_id)?;
        let device = unhex(input.device_id.as_deref().unwrap_or(""));
        let got = t.side.reveal(&unb64_or_empty(&input.key), &device, t.started.elapsed());
        let out = got.map(|code_a| PairRevealed { key: b64(&t.side.yn), code_a: pair::code_str(&code_a) });
        end_on_refusal(&mut inner.pair_new, out)
    }

    /// N, step 6: code N, typed. One attempt; the box isn't asked for before this passes.
    pub fn pair_check_code(&self, input: PairCodeInput) -> Res<()> {
        let mut inner = lock(&self.inner);
        let t = pair_side(&mut inner.pair_new, &input.pair_id)?;
        let got = t.side.check_code(&input.code, t.started.elapsed());
        end_on_refusal(&mut inner.pair_new, got)
    }

    /// N, step 7: opens the box and joins (§ 11.4.5). The pairing ends either way.
    pub fn pair_finish(&self, input: PairFinishInput) -> Res<PairJoined> {
        let (bundle, device_id) = {
            let mut inner = lock(&self.inner);
            let t = pair_side(&mut inner.pair_new, &input.pair_id)?;
            // The id N committed to: it is in TH, so the approver approved exactly this one.
            let device_id = t.side.new_device_id;
            let got = t.side.receive(&unb64_or_empty(&input.sealed), t.started.elapsed());
            let bundle = end_on_refusal(&mut inner.pair_new, got)?;
            // Received: nothing of the pairing is kept (§ 11.4.4).
            inner.pair_new = None;
            (bundle, device_id)
        };
        {
            let mut inner = lock(&self.inner);
            self.ensure_loaded(&mut inner)?;
            if inner.held.is_some() {
                return Err("already_unlocked".into());
            }
        }
        let pair::Bundle { vault_id, generation, vk, anchor, record } = bundle;
        let unlocked = self.after_unlock(vault_id, generation, vk, &input.device_name, false, record, Some(device_id))?;
        let state = anchor.map(|a| StateJson {
            device_id: unlocked.device_id.clone(),
            revision: a.revision,
            sha256: Some(to_hex(&a.sha256)),
            last_generation: generation,
            my_last_commit: 0,
            pending: None,
            max_seen: BTreeMap::new(),
            min_generation: generation,
        });
        Ok(PairJoined {
            vault_id: unlocked.vault_id,
            generation: unlocked.generation,
            device_id: unlocked.device_id,
            device_record: unlocked.device_record,
            state,
        })
    }

    /// A, step 2: answers the open request. Ends any pairing this computer had answered, even
    /// when this answer is refused. A must hold VK and have accepted an index in this app run
    /// (`pair_needs_sync` otherwise: the page syncs first, screen A5).
    pub fn pair_answer(&self, input: PairRequestInput) -> Res<PairAnswered> {
        let mut inner = lock(&self.inner);
        inner.pair_approver = None;
        let h = self.held(&mut inner)?;
        let (vault_id, generation, device_id) = (h.vault_id, h.generation, h.device_id);
        if inner.accepted.is_none() {
            return Err("pair_needs_sync".into());
        }
        let (pid, vid, nid, c) = (unhex(&input.pair_id), unhex(&input.vault_id), unhex(&input.device_id), unhex(&input.commitment));
        let req = pair::Request { pair_id: &pid, vault_id: &vid, generation: input.generation, new_device_id: &nid, commitment: &c };
        let mut side = PairApprover::new(vault_id, generation, device_id);
        let ya = side.answer(&req).map_err(code)?;
        let pair_id = *side.pair_id().ok_or_else(|| code(VaultError::PairNoSession))?;
        inner.pair_approver = Some(Timed { started: Instant::now(), pair_id, side });
        Ok(PairAnswered { key: b64(&ya), device_id: to_hex(&device_id) })
    }

    /// A, step 4: `Yn` from Mentor, checked against the commitment.
    pub fn pair_open_reveal(&self, input: PairKeyInput) -> Res<()> {
        let mut inner = lock(&self.inner);
        let t = pair_side(&mut inner.pair_approver, &input.pair_id)?;
        let got = t.side.open_reveal(&unb64_or_empty(&input.key), t.started.elapsed());
        end_on_refusal(&mut inner.pair_approver, got)
    }

    /// A, step 5: code A, typed. One attempt. On a match, the box (VK, the anchor from this
    /// computer's own accepted index, its copy of the password record) and code N. The pairing
    /// ends either way.
    pub fn pair_approve(&self, input: PairCodeInput) -> Res<PairApproved> {
        let mut inner = lock(&self.inner);
        self.ensure_loaded(&mut inner)?;
        let Inner { held, accepted, pair_approver, .. } = &mut *inner;
        let t = pair_side(pair_approver, &input.pair_id)?;
        let h = held.as_ref().ok_or_else(no_key)?;
        if h.generation != t.side.generation() {
            // The key changed under the pairing (fresh() and commit_rekey clear it; belt and braces).
            *pair_approver = None;
            return Err(code(VaultError::PairNoSession));
        }
        // The anchor: this computer's last accepted index, if it is of the generation paired.
        let anchor = accepted
            .as_ref()
            .filter(|a| a.doc.generation == h.generation && ct_eq(&a.doc.vault_id, &h.vault_id))
            .map(|a| Anchor { revision: a.doc.revision, sha256: a.sha256 });
        // The record only if it is this vault's at this generation (N checks it again).
        let record = h.password_wrap.as_deref().filter(|r| {
            r.len() == WRAP_RECORD_LEN && &r[0..4] == WRAP_MAGIC && ct_eq(&r[8..24], &h.vault_id) && read_u32(r, 24) == h.generation
        });
        let got = t.side.approve(&input.code, t.started.elapsed(), &h.vk, anchor.as_ref(), record);
        let (sealed, code_n) = end_on_refusal(pair_approver, got)?;
        // Approved: nothing of the pairing is kept (§ 11.4.4).
        *pair_approver = None;
        Ok(PairApproved { sealed: b64(&sealed), code_n: pair::code_str(&code_n) })
    }

    /// Either side: stops the pairing with this id (a cancel from the page or from Mentor).
    pub fn pair_cancel(&self, input: PairCancelInput) -> Res<()> {
        let mut inner = lock(&self.inner);
        let id = from_hex_exact::<16>(&input.pair_id.to_ascii_lowercase());
        if inner.pair_new.as_ref().is_some_and(|t| Some(t.pair_id) == id) {
            inner.pair_new = None;
        }
        if inner.pair_approver.as_ref().is_some_and(|t| Some(t.pair_id) == id) {
            inner.pair_approver = None;
        }
        Ok(())
    }
}

/// § 4.5 on a record this computer holds: one Argon2id with the record's own settings. Returns
/// the VK and the unlock proof.
fn open_own_record(record: &[u8], password: &PasswordText) -> Result<(Key32, Key32), VaultError> {
    if record.len() != WRAP_RECORD_LEN || &record[..4] != WRAP_MAGIC {
        return Err(VaultError::BadRecord);
    }
    let mut vault_id = [0u8; 16];
    vault_id.copy_from_slice(&record[8..24]);
    let mut salt = [0u8; 32];
    salt.copy_from_slice(&record[40..72]);
    let params = PasswordWrapParams {
        vault_id,
        generation: read_u32(record, 24),
        settings: KdfSettings { memory_kib: read_u32(record, 28), passes: read_u32(record, 32), lanes: read_u32(record, 36) },
        salt,
    };
    let keys = derive_password_keys(password, &params)?;
    let pending = Unlocking { pk: keys.pk.clone(), q: Zeroizing::new(params.q()) };
    let (_, vk) = open_record_with_pk(record, &pending)?;
    Ok((vk, keys.unlock_proof.clone()))
}

/// Refuses settings below `floor` (memory, passes) before any Argon2id.
fn at_least(settings: KdfSettings, floor: (u32, u32)) -> Res<()> {
    if settings.memory_kib < floor.0 || settings.passes < floor.1 {
        return Err(code(VaultError::WeakKdfSettings));
    }
    Ok(())
}

/// A new record's Argon2id settings: the current record's when at least the default, else the default.
fn settings_for(record: Option<&[u8]>, default: KdfSettings) -> KdfSettings {
    match record {
        Some(r) if r.len() == WRAP_RECORD_LEN => {
            let cur = KdfSettings { memory_kib: read_u32(r, 28), passes: read_u32(r, 32), lanes: read_u32(r, 36) };
            if cur.memory_kib >= default.memory_kib && cur.passes >= default.passes && check_settings(cur).is_ok() {
                cur
            } else {
                default
            }
        }
        _ => default,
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

// ---------------------------------------------------------------- pairing helpers

/// The open pairing on one side if the page named it; otherwise `pair_no_session`, unchanged.
fn pair_side<'a, T>(slot: &'a mut Option<Timed<T>>, pair_id: &str) -> Res<&'a mut Timed<T>> {
    let id = from_hex_exact::<16>(&pair_id.to_ascii_lowercase());
    match slot {
        Some(t) if Some(t.pair_id) == id => Ok(t),
        _ => Err(code(VaultError::PairNoSession)),
    }
}

/// § 11.4.4: a refusal ends the pairing, except a bad code format and `pair_no_session`.
fn end_on_refusal<T, U>(slot: &mut Option<Timed<U>>, got: Result<T, VaultError>) -> Res<T> {
    match got {
        Ok(v) => Ok(v),
        Err(e) => {
            if !matches!(e, VaultError::PairBadCodeFormat | VaultError::PairNoSession) {
                *slot = None;
            }
            Err(code(e))
        }
    }
}

/// Hex from Mentor, or nothing: the esv1 length checks then refuse it with the spec's code.
fn unhex(text: &str) -> Vec<u8> {
    let t = text.as_bytes();
    if t.len() % 2 != 0 {
        return Vec::new();
    }
    let digit = |c: u8| (c as char).to_digit(16).map(|d| d as u8);
    let mut out = Vec::with_capacity(t.len() / 2);
    for pair in t.chunks(2) {
        match (digit(pair[0]), digit(pair[1])) {
            (Some(h), Some(l)) => out.push(h << 4 | l),
            _ => return Vec::new(),
        }
    }
    out
}

fn unb64_or_empty(text: &str) -> Vec<u8> {
    STANDARD.decode(text).unwrap_or_default()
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
pub async fn vault_read_index(state: State<'_, VaultApp>, input: ReadIndexInput) -> Res<IndexListing> {
    run(&state, move |c| c.read_index(input)).await
}

#[tauri::command]
pub async fn vault_seal_republish(state: State<'_, VaultApp>, input: RepublishInput) -> Res<SealedIndex> {
    run(&state, move |c| c.seal_republish(input)).await
}

#[tauri::command]
pub async fn vault_seal_next_index(state: State<'_, VaultApp>, input: NextIndexInput) -> Res<SealedIndex> {
    run(&state, move |c| c.seal_next_index(input)).await
}

#[tauri::command]
pub async fn vault_request_proof(state: State<'_, VaultApp>, input: ProofInput) -> Res<String> {
    run(&state, move |c| c.request_proof(input)).await
}

#[tauri::command]
pub async fn vault_code_unlock_proof(state: State<'_, VaultApp>, input: CodeProofInput) -> Res<String> {
    run(&state, move |c| c.code_unlock_proof(input)).await
}

#[tauri::command]
pub async fn vault_unlock_by_code(state: State<'_, VaultApp>, input: UnlockInput) -> Res<UnlockedVault> {
    run(&state, move |c| c.unlock_by_code(input)).await
}

#[tauri::command]
pub async fn vault_open_device_names(state: State<'_, VaultApp>, records: Vec<DeviceRecordJson>) -> Res<Vec<Option<String>>> {
    run(&state, move |c| c.open_device_names(records)).await
}

#[tauri::command]
pub async fn vault_adopt_records(state: State<'_, VaultApp>, input: RecordsInput) -> Res<RecordsMatch> {
    run(&state, move |c| c.adopt_records(input)).await
}

#[tauri::command]
pub async fn vault_reseal_records(state: State<'_, VaultApp>, password: Secret) -> Res<ResealOut> {
    run(&state, move |c| c.reseal_records(password)).await
}

#[tauri::command]
pub async fn vault_check_password(state: State<'_, VaultApp>, password: Secret) -> Res<&'static str> {
    run(&state, move |c| c.check_password(password)).await
}

#[tauri::command]
pub async fn vault_new_password_wrap(state: State<'_, VaultApp>, input: NewPasswordInput) -> Res<NewPasswordOut> {
    run(&state, move |c| c.new_password_wrap(input)).await
}

#[tauri::command]
pub async fn vault_adopt_password_wrap(state: State<'_, VaultApp>) -> Res<()> {
    run(&state, |c| c.adopt_password_wrap()).await
}

#[tauri::command]
pub async fn vault_new_backup_code(state: State<'_, VaultApp>) -> Res<NewCodeOut> {
    run(&state, |c| c.new_backup_code()).await
}

#[tauri::command]
pub async fn vault_begin_rekey(state: State<'_, VaultApp>, input: RekeyInput) -> Res<RekeyStart> {
    run(&state, move |c| c.begin_rekey(input)).await
}

#[tauri::command]
pub async fn vault_rekey_seal_paper(state: State<'_, VaultApp>, key: String, text: String) -> Res<RekeySealed> {
    run(&state, move |c| c.rekey_seal_paper(&key, &text)).await
}

#[tauri::command]
pub async fn vault_rekey_device_names(state: State<'_, VaultApp>, records: Vec<DeviceRecordJson>) -> Res<Vec<DeviceRecordJson>> {
    run(&state, move |c| c.rekey_device_names(records)).await
}

#[tauri::command]
pub async fn vault_rekey_seal_index(state: State<'_, VaultApp>, input: RekeyIndexInput) -> Res<RekeySealedIndex> {
    run(&state, move |c| c.rekey_seal_index(input)).await
}

#[tauri::command]
pub async fn vault_commit_rekey(state: State<'_, VaultApp>) -> Res<()> {
    run(&state, |c| c.commit_rekey()).await
}

#[tauri::command]
pub async fn vault_cancel_rekey(state: State<'_, VaultApp>) -> Res<()> {
    run(&state, |c| c.cancel_rekey()).await
}

// ---------------------------------------------------------------- tests

#[tauri::command]
pub async fn vault_pair_begin(state: State<'_, VaultApp>, input: PairBeginInput) -> Res<PairBegun> {
    run(&state, move |c| c.pair_begin(input)).await
}

#[tauri::command]
pub async fn vault_pair_reveal(state: State<'_, VaultApp>, input: PairKeyInput) -> Res<PairRevealed> {
    run(&state, move |c| c.pair_reveal(input)).await
}

#[tauri::command]
pub async fn vault_pair_check_code(state: State<'_, VaultApp>, input: PairCodeInput) -> Res<()> {
    run(&state, move |c| c.pair_check_code(input)).await
}

#[tauri::command]
pub async fn vault_pair_finish(state: State<'_, VaultApp>, input: PairFinishInput) -> Res<PairJoined> {
    run(&state, move |c| c.pair_finish(input)).await
}

#[tauri::command]
pub async fn vault_pair_answer(state: State<'_, VaultApp>, input: PairRequestInput) -> Res<PairAnswered> {
    run(&state, move |c| c.pair_answer(input)).await
}

#[tauri::command]
pub async fn vault_pair_open_reveal(state: State<'_, VaultApp>, input: PairKeyInput) -> Res<()> {
    run(&state, move |c| c.pair_open_reveal(input)).await
}

#[tauri::command]
pub async fn vault_pair_approve(state: State<'_, VaultApp>, input: PairCodeInput) -> Res<PairApproved> {
    run(&state, move |c| c.pair_approve(input)).await
}

#[tauri::command]
pub async fn vault_pair_cancel(state: State<'_, VaultApp>, input: PairCancelInput) -> Res<()> {
    run(&state, move |c| c.pair_cancel(input)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::vault::index::open_index;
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
        assert_eq!(core.status().unwrap(), CoreStatus { unlocked: false, kept: false, vault_id: None, generation: None, device_id: None, min_generation: None, password_record: None });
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
            .seal_next_index(NextIndexInput { upserts: vec![upsert("a", 1, 10), upsert("b", 2, 20)], tombstones: vec![], remove_devices: vec![], password_wrap: None, code_wrap: None })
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
            .seal_next_index(NextIndexInput { upserts: vec![upsert("a", 9, 11), upsert("c", 3, 5)], tombstones: vec!["b".into()], remove_devices: vec![], password_wrap: None, code_wrap: None })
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
        let proof = b.unlock_proof(UnlockProofInput { password: secret(PASSWORD), info: info_of(&created), again: false }).unwrap();
        assert_eq!(proof, created.password_proof);
        let unlocked = b.unlock(UnlockInput { wrap: created.password_wrap.clone(), device_name: "Office desktop".into(), again: false }).unwrap();
        assert_eq!(unlocked.vault_id, created.vault_id);
        assert_eq!(unlocked.generation, 1);
        assert_ne!(unlocked.device_id, created.device_id);
        assert_eq!(b.open_paper("p", &sealed.bytes).unwrap(), "from computer A");
        assert_eq!(b.index_object_id().unwrap(), created.index_object_id);
        b.keep().unwrap();
        assert!(b_shelf.peek().is_some());
        // The pending step is used up.
        assert_eq!(
            b.unlock(UnlockInput { wrap: created.password_wrap.clone(), device_name: "x".into(), again: false }).unwrap_err(),
            "wrong_password"
        );

        // Wrong password: step 1 gives another proof, step 2 refuses.
        let c = core_on(&Arc::new(MemoryShelf::default()));
        let wrong = c.unlock_proof(UnlockProofInput { password: secret("a different password!"), info: info_of(&created), again: false }).unwrap();
        assert_ne!(wrong, created.password_proof);
        assert_eq!(
            c.unlock(UnlockInput { wrap: created.password_wrap.clone(), device_name: "x".into(), again: false }).unwrap_err(),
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
        b.unlock_proof(UnlockProofInput { password: secret(PASSWORD), info: info_of(&created), again: false }).unwrap();
        assert_eq!(b.unlock(UnlockInput { wrap: b64(&other), device_name: "x".into(), again: false }).unwrap_err(), "wrong_password");

        // Checks run in § 4.5's order before that: a record of another vault, a damaged one.
        let mut wrong_vault = unb64(&created.password_wrap).unwrap();
        wrong_vault[8] ^= 1;
        b.unlock_proof(UnlockProofInput { password: secret(PASSWORD), info: info_of(&created), again: false }).unwrap();
        assert_eq!(b.unlock(UnlockInput { wrap: b64(&wrong_vault), device_name: "x".into(), again: false }).unwrap_err(), "wrong_vault");
        b.unlock_proof(UnlockProofInput { password: secret(PASSWORD), info: info_of(&created), again: false }).unwrap();
        assert_eq!(b.unlock(UnlockInput { wrap: b64(&[1, 2, 3]), device_name: "x".into(), again: false }).unwrap_err(), "bad_record");
    }

    #[test]
    fn unlock_proof_refuses_weak_settings_before_argon2id() {
        let a = core_on(&Arc::new(MemoryShelf::default()));
        let created = create(&a);
        let mut info = info_of(&created);
        info.kdf.memory_kib = 1024;
        assert_eq!(a.unlock_proof(UnlockProofInput { password: secret(PASSWORD), info, again: false }).unwrap_err(), "weak_kdf_settings");
        assert_eq!(a.create(CreateInput { password: secret(""), device_name: "x".into() }).err().unwrap(), "bad_password_text");
    }

    /// k-0921: the exact JSON the TypeScript side sends to `vault_unlock_proof` (the fixture is
    /// pinned on that side by `src/encryptedCloud/vaultBridge.test.ts`). 1.0.0 named the field
    /// `memoryKib` here and `memoryKiB` there, so every password unlock on the desktop failed
    /// before it reached Mentor; tests that build these structs in Rust can't see that.
    #[test]
    fn the_unlock_proof_input_reads_what_typescript_sends() {
        let json = include_str!("../../src/test/fixtures/vaultBridge/unlockProofInput.json");
        let input: UnlockProofInput = serde_json::from_str(json).expect("the TypeScript unlock proof input deserializes");
        assert_eq!(input.info.kdf.memory_kib, 262_144);
        assert_eq!((input.info.kdf.passes, input.info.kdf.lanes, input.info.generation), (3, 4, 1));
        assert!(!input.again);
        // Change password sends the same `info` (manage.ts `infoFrom` → `vault_new_password_wrap`).
        let value: serde_json::Value = serde_json::from_str(json).unwrap();
        let change = serde_json::json!({ "password": "new one", "current": "old one", "info": value["info"] });
        let change: NewPasswordInput = serde_json::from_value(change).expect("the change-password input deserializes");
        assert_eq!(change.info.map(|i| i.kdf.memory_kib), Some(262_144));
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
    fn the_commands_run_in_every_build_release_included() {
        // k-0885: no build flag turns the vault off any more (run under NEXT_PUBLIC_RELEASE_BUILD=1 too).
        assert!(VAULT_ENABLED, "every build has the vault on");
    }

    #[test]
    fn new_device_changes_the_id_and_re_keeps_the_item() {
        let shelf = Arc::new(MemoryShelf::default());
        let core = core_on(&shelf);
        let created = create(&core);
        let sealed = core.seal_next_index(NextIndexInput { upserts: vec![upsert("a", 1, 1)], tombstones: vec![], remove_devices: vec![], password_wrap: None, code_wrap: None }).unwrap();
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
        assert_eq!(core.seal_next_index(NextIndexInput { upserts: vec![], tombstones: vec![], remove_devices: vec![], password_wrap: None, code_wrap: None }).unwrap().revision, 1);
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
        let sealed = core.seal_next_index(NextIndexInput { upserts: vec![upsert("a", 1, 1)], tombstones: vec![], remove_devices: vec![], password_wrap: None, code_wrap: None }).unwrap();
        let mut st = empty_state(&created.device_id);
        st.pending = Some(PendingJson { revision: 1, sha256: sealed.sha256.clone() });
        let out = accept(&core, st, &sealed, None).unwrap();
        assert_eq!(out.state.min_generation, 2);
        assert_eq!(core.status().unwrap().min_generation, Some(2));
        let after: serde_json::Value = serde_json::from_slice(&shelf.peek().unwrap()).unwrap();
        assert_eq!(after["minGeneration"], 2);
        assert_eq!(core_on(&shelf).status().unwrap().min_generation, Some(2));
    }

    // ------------------------------------------------------------ k-0858

    fn no_change() -> NextIndexInput {
        NextIndexInput { upserts: vec![], tombstones: vec![], remove_devices: vec![], password_wrap: None, code_wrap: None }
    }

    /// esv1 § 8.7 (k-1132), the same numbers as `buildRepublishedIndex`'s test in `src/vault/index.test.ts`.
    #[test]
    fn republish_goes_above_both_lists_and_speaks_for_its_own_only_when_it_vouches() {
        let shelf = Arc::new(MemoryShelf::default());
        let (core, created, at2, head, _) = vault_at_rev2(&shelf);
        let me = created.device_id.clone();
        let other = to_hex(&[5; 16]);
        let own_sha = to_hex(&[8; 32]);
        // This computer had accepted revision 9 and seen the other computer's commit 8; Mentor is back at 2.
        let mut state = at2.state.clone();
        state.revision = 9;
        state.sha256 = Some(own_sha.clone());
        state.my_last_commit = 7;
        state.max_seen = BTreeMap::from([(me.clone(), 7), (other.clone(), 8)]);
        let run = |state: &StateJson, server_revision: u64, vouch: bool| {
            let input = RepublishInput { state: state.clone(), head: head.bytes.clone(), server_revision, upserts: vec![upsert("c.worksheet.json", 3, 5)], vouch };
            let sealed = core.seal_republish(input).unwrap();
            let doc = {
                let mut inner = lock(&core.inner);
                let keys = core.held(&mut inner).unwrap().keys();
                open_index(&unb64(&sealed.bytes).unwrap(), &keys).unwrap()
            };
            (sealed, doc)
        };
        let dev = |doc: &IndexDoc, id: &str| doc.devices.get(&from_hex_exact::<16>(id).unwrap()).map(|d| d.revision);

        let (sealed, doc) = run(&state, 2, true);
        assert_eq!((sealed.revision, doc.revision), (10, 10));
        assert_eq!(doc.prev.map(|p| to_hex(&p)), Some(own_sha.clone()));
        assert_eq!((dev(&doc, &me), dev(&doc, &other)), (Some(10), Some(8)));
        assert_eq!(doc.entries.len(), 3, "Mentor's papers and the one brought");

        // Not vouching: it follows on from Mentor's list and claims nothing about the other computer.
        let (_, doc) = run(&state, 2, false);
        assert_eq!(doc.revision, 10);
        assert_eq!(doc.prev.map(|p| to_hex(&p)), Some(head.sha256.clone()));
        assert_eq!((dev(&doc, &me), dev(&doc, &other)), (Some(10), None));

        // Mentor's list is newer than this computer's: it follows on from Mentor's, vouching or not.
        state.revision = 1;
        state.my_last_commit = 1;
        state.max_seen = BTreeMap::from([(me.clone(), 1)]);
        let (_, doc) = run(&state, 2, true);
        assert_eq!((doc.revision, doc.prev.map(|p| to_hex(&p))), (3, Some(head.sha256.clone())));
        // Mentor's label counts too: it takes only a higher one.
        assert_eq!(run(&state, 6, true).1.revision, 7);

        // Accepted from no state, as the page does once Mentor took it.
        let (sealed, _) = run(&state, 2, true);
        let mut blank = empty_state(&me);
        blank.pending = Some(PendingJson { revision: 3, sha256: sealed.sha256.clone() });
        assert_eq!(accept(&core, blank, &sealed, None).unwrap().state.my_last_commit, 3);

        // Another computer's state, and a head that isn't an index of this vault, are refused.
        let foreign = RepublishInput { state: empty_state(&other), head: head.bytes.clone(), server_revision: 2, upserts: vec![], vouch: false };
        assert_eq!(core.seal_republish(foreign).err().as_deref(), Some("index_foreign_writer"));
        let mut broken = unb64(&head.bytes).unwrap();
        let end = broken.len() - 1;
        broken[end] ^= 1;
        assert!(core.read_index(ReadIndexInput { bytes: b64(&broken) }).is_err());
        let listed = core.read_index(ReadIndexInput { bytes: head.bytes.clone() }).unwrap();
        assert_eq!((listed.entries.len(), listed.entries.iter().filter(|e| e.deleted).count()), (2, 1));
    }

    /// A vault with revision 1 accepted (paper "a" and "b", "b" deleted at revision 2), kept.
    fn vault_at_rev2(shelf: &Arc<MemoryShelf>) -> (Core, CreatedVault, AcceptOutput, SealedIndex, Sealed) {
        let core = core_on(shelf);
        let created = create(&core);
        core.keep().unwrap();
        let paper = core.seal_paper("a.worksheet.json", "{\"id\":\"a\"}").unwrap();
        let first = core
            .seal_next_index(NextIndexInput {
                upserts: vec![
                    Upsert { key: "a.worksheet.json".into(), sha256: paper.sha256.clone(), size: paper.size as u64 },
                    upsert("b.worksheet.json", 2, 20),
                ],
                ..no_change()
            })
            .unwrap();
        let mut state = empty_state(&created.device_id);
        state.pending = Some(PendingJson { revision: 1, sha256: first.sha256.clone() });
        let out = accept(&core, state, &first, None).unwrap();
        let second = core.seal_next_index(NextIndexInput { tombstones: vec!["b.worksheet.json".into()], ..no_change() }).unwrap();
        let mut state = out.state.clone();
        state.pending = Some(PendingJson { revision: 2, sha256: second.sha256.clone() });
        let out2 = accept(&core, state, &second, None).unwrap();
        (core, created, out2, second, paper)
    }

    #[test]
    fn the_password_record_is_kept_and_checked_on_this_computer() {
        let shelf = Arc::new(MemoryShelf::default());
        let core = core_on(&shelf);
        let created = create(&core);
        core.keep().unwrap();
        assert_eq!(core.status().unwrap().password_record, Some(true));
        let item: serde_json::Value = serde_json::from_slice(&shelf.peek().unwrap()).unwrap();
        assert_eq!(item["passwordWrap"].as_str(), Some(created.password_wrap.as_str()));
        assert_eq!(core.check_password(secret(PASSWORD)).unwrap(), "ok");
        assert_eq!(core.check_password(secret("not the password at all")).unwrap(), "wrong");
        // After a restart the copy comes back from the keychain.
        let again = core_on(&shelf);
        assert_eq!(again.check_password(secret(PASSWORD)).unwrap(), "ok");
        // A keychain item from before k-0858 (no copy) loads, and the check says so.
        let mut old = item.clone();
        old.as_object_mut().unwrap().remove("passwordWrap");
        shelf.put(old.to_string().as_bytes());
        let older = core_on(&shelf);
        assert_eq!(older.status().unwrap().password_record, Some(false));
        assert_eq!(older.check_password(secret(PASSWORD)).unwrap(), "no_record");
    }

    #[test]
    fn restoring_mentors_records_hands_back_only_what_it_held() {
        // Mentor docs/VAULT.md § 13: after a lost VAULT_SEAL_KEY, the exact record, its proof and the proof key.
        let shelf = Arc::new(MemoryShelf::default());
        let core = core_on(&shelf);
        let created = create(&core);
        core.keep().unwrap();
        assert!(matches!(core.reseal_records(secret("not the password at all")).unwrap(), ResealOut::Wrong));
        let ResealOut::Ok { generation, password_wrap, current_proof, proof_key } = core.reseal_records(secret(PASSWORD)).unwrap() else {
            panic!("not ok")
        };
        assert_eq!(generation, created.generation);
        assert_eq!(password_wrap, created.password_wrap, "byte for byte the record Mentor stored");
        assert_eq!(current_proof, created.password_proof, "the proof Mentor's verifier was made from");
        assert_eq!(proof_key, created.proof_key);
        // No copy of the record on this computer (a keychain item from before k-0858): nothing to hand back.
        let mut item: serde_json::Value = serde_json::from_slice(&shelf.peek().unwrap()).unwrap();
        item.as_object_mut().unwrap().remove("passwordWrap");
        shelf.put(item.to_string().as_bytes());
        assert!(matches!(core_on(&shelf).reseal_records(secret(PASSWORD)).unwrap(), ResealOut::NoRecord));
    }

    #[test]
    fn changing_the_password_rewraps_the_same_key() {
        let shelf = Arc::new(MemoryShelf::default());
        let (core, created, _, _, paper) = vault_at_rev2(&shelf);
        let new_pw = "a brand new cloud storage password";
        // Wrong current: refused here, nothing to send.
        let wrong = core.new_password_wrap(NewPasswordInput { password: secret(new_pw), current: Some(secret("wrong current one!!")), info: None }).unwrap();
        assert!(matches!(wrong, NewPasswordOut::WrongCurrent));
        // The same password as now: refused.
        let same = core.new_password_wrap(NewPasswordInput { password: secret(PASSWORD), current: Some(secret(PASSWORD)), info: None }).unwrap();
        assert!(matches!(same, NewPasswordOut::Same));
        let out = core.new_password_wrap(NewPasswordInput { password: secret(new_pw), current: Some(secret(PASSWORD)), info: None }).unwrap();
        let NewPasswordOut::Ok { password_wrap, password_proof, sha256: sha, current_proof } = out else { panic!("not ok") };
        assert_eq!(current_proof.as_deref(), Some(created.password_proof.as_str()), "the current proof is Mentor's verifier's");
        let record = unb64(&password_wrap).unwrap();
        assert_eq!(to_hex(&sha256(&record)), sha);
        assert_ne!(&record[40..72], &unb64(&created.password_wrap).unwrap()[40..72], "a new salt");
        // Until adopted, the old password is still this computer's.
        assert_eq!(core.check_password(secret(PASSWORD)).unwrap(), "ok");
        core.adopt_password_wrap().unwrap();
        assert_eq!(core.check_password(secret(new_pw)).unwrap(), "ok");
        assert_eq!(core.check_password(secret(PASSWORD)).unwrap(), "wrong");
        // Another computer opens the new record with the new password and reads the same papers.
        let b = core_on(&Arc::new(MemoryShelf::default()));
        let mut info = info_of(&created);
        info.kdf.salt = to_hex(&record[40..72]);
        assert_eq!(b.unlock_proof(UnlockProofInput { password: secret(new_pw), info, again: false }).unwrap(), password_proof);
        b.unlock(UnlockInput { wrap: password_wrap.clone(), device_name: "B".into(), again: false }).unwrap();
        assert_eq!(b.open_paper("a.worksheet.json", &paper.bytes).unwrap(), "{\"id\":\"a\"}");
        // The index names the new record once a commit says so.
        let next = core.seal_next_index(NextIndexInput { password_wrap: Some(sha.clone()), ..no_change() }).unwrap();
        let doc = open_index(&unb64(&next.bytes).unwrap(), &VaultKeys {
            vault_id: hex_n::<16>(&created.vault_id, VaultError::WrongVault).unwrap(),
            generation: 1,
            vk: lock(&core.inner).held.as_ref().unwrap().vk.clone(),
            min_generation: 1,
        })
        .unwrap();
        assert_eq!(to_hex(&doc.password_wrap), sha);
        // Forgot (no current): allowed with the copy, still refuses the same password.
        let same2 = core.new_password_wrap(NewPasswordInput { password: secret(new_pw), current: None, info: None }).unwrap();
        assert!(matches!(same2, NewPasswordOut::Same));
        let forgot = core.new_password_wrap(NewPasswordInput { password: secret("yet another long password"), current: None, info: None }).unwrap();
        assert!(matches!(forgot, NewPasswordOut::Ok { current_proof: None, .. }));
    }

    #[test]
    fn records_are_adopted_only_when_the_index_names_them() {
        let shelf = Arc::new(MemoryShelf::default());
        let (core, created, out, _, _) = vault_at_rev2(&shelf);
        assert_eq!(out.wraps.password_wrap, to_hex(&sha256(&unb64(&created.password_wrap).unwrap())));
        assert_eq!(out.wraps.code_wrap, None);
        let ok = core.adopt_records(RecordsInput { password_wrap: created.password_wrap.clone(), code_wrap: None }).unwrap();
        assert_eq!(ok, RecordsMatch { password: true, code: true });
        let mut swapped = unb64(&created.password_wrap).unwrap();
        swapped[110] ^= 1;
        let bad = core.adopt_records(RecordsInput { password_wrap: b64(&swapped), code_wrap: Some(b64(&[0u8; 120])) }).unwrap();
        assert_eq!(bad, RecordsMatch { password: false, code: false });
        assert_eq!(core.check_password(secret(PASSWORD)).unwrap(), "ok", "a swapped record never replaces the copy");
    }

    #[test]
    fn a_backup_code_unlocks_a_new_computer_and_a_mistyped_one_never_leaves() {
        let shelf = Arc::new(MemoryShelf::default());
        let (core, created, _, _, paper) = vault_at_rev2(&shelf);
        let code_out = core.new_backup_code().unwrap();
        assert_eq!(code_out.code.len(), 34);
        let b = core_on(&Arc::new(MemoryShelf::default()));
        let info = || CodeInfo { vault_id: created.vault_id.clone(), generation: 1 };
        // One character changed: caught by the check digits before any proof exists.
        let mut typo: Vec<char> = code_out.code.chars().collect();
        typo[5] = if typo[5] == 'A' { 'B' } else { 'A' };
        let typo: String = typo.into_iter().collect();
        assert_eq!(b.code_unlock_proof(CodeProofInput { code: secret(&typo), info: info() }).unwrap_err(), "bad_code_check");
        let proof = b.code_unlock_proof(CodeProofInput { code: secret(&code_out.code.to_lowercase()), info: info() }).unwrap();
        assert_eq!(proof, code_out.code_proof);
        let unlocked = b.unlock_by_code(UnlockInput { wrap: code_out.code_wrap.clone(), device_name: "Home".into(), again: false }).unwrap();
        assert_eq!(unlocked.vault_id, created.vault_id);
        assert_eq!(b.open_paper("a.worksheet.json", &paper.bytes).unwrap(), "{\"id\":\"a\"}");
        assert_eq!(b.status().unwrap().password_record, Some(false), "no password record after a code unlock");
        // A record of another generation than the proof named is refused.
        let c = core_on(&Arc::new(MemoryShelf::default()));
        c.code_unlock_proof(CodeProofInput { code: secret(&code_out.code), info: CodeInfo { vault_id: created.vault_id.clone(), generation: 2 } }).unwrap();
        assert_eq!(c.unlock_by_code(UnlockInput { wrap: code_out.code_wrap.clone(), device_name: "x".into(), again: false }).unwrap_err(), "wrong_code");
    }

    #[test]
    fn a_full_key_change_and_another_computer_moving_to_it() {
        // Computer A at revision 2; computer B unlocked at revision 2 too (it accepted it).
        let a_shelf = Arc::new(MemoryShelf::default());
        let (a, created, a_out, rev2, _) = vault_at_rev2(&a_shelf);
        let b_shelf = Arc::new(MemoryShelf::default());
        let b = core_on(&b_shelf);
        b.unlock_proof(UnlockProofInput { password: secret(PASSWORD), info: info_of(&created), again: false }).unwrap();
        let b_un = b.unlock(UnlockInput { wrap: created.password_wrap.clone(), device_name: "B".into(), again: false }).unwrap();
        b.keep().unwrap();
        let b_out = b
            .accept_index(AcceptJson {
                state: empty_state(&b_un.device_id),
                bytes: rev2.bytes.clone(),
                server_revision: 2,
                intermediates: None,
                days_since_last_accept: 0.0,
                pending_object: None,
            })
            .unwrap();

        // A: the key change.
        let new_pw = "the new password after the leak";
        let start = a.begin_rekey(RekeyInput { password: secret(new_pw), with_code: true }).unwrap();
        assert_eq!(start.generation, 2);
        assert!(start.code.is_some() && start.code_wrap.is_some() && start.code_proof.is_some());
        assert_ne!(start.index_object_id, created.index_object_id);
        assert_ne!(start.proof_key, created.proof_key);
        // Nothing has changed for the held key yet.
        assert_eq!(a.status().unwrap().generation, Some(1));
        assert_eq!(a.index_object_id().unwrap(), created.index_object_id);
        let re = a.rekey_seal_paper("a.worksheet.json", "{\"id\":\"a\"}").unwrap();
        assert_ne!(re.object_id, a.object_id("a.worksheet.json").unwrap(), "new generation, new object id");
        let names = a
            .rekey_device_names(vec![
                DeviceRecordJson { device_id: created.device_id.clone(), name: created.device_record.clone() },
                DeviceRecordJson { device_id: b_un.device_id.clone(), name: b_un.device_record.clone() },
                DeviceRecordJson { device_id: to_hex(&[9; 16]), name: b64(&[1; 120]) },
            ])
            .unwrap();
        assert_eq!(names.len(), 2, "a record that doesn't open is left out");
        // Every live paper must be given.
        assert!(a.rekey_seal_index(RekeyIndexInput { papers: vec![] }).is_err());
        let idx = a
            .rekey_seal_index(RekeyIndexInput {
                papers: vec![Upsert { key: "a.worksheet.json".into(), sha256: re.sha256.clone(), size: re.size as u64 }],
            })
            .unwrap();
        assert_eq!(idx.revision, 3);
        assert_eq!(idx.object_id, start.index_object_id);

        // Mentor switches over; A takes the new key and accepts its own index.
        a.commit_rekey().unwrap();
        let st = a.status().unwrap();
        assert_eq!((st.generation, st.min_generation), (Some(2), Some(2)));
        let item: serde_json::Value = serde_json::from_slice(&a_shelf.peek().unwrap()).unwrap();
        assert_eq!(item["generation"], 2);
        assert_eq!(item["previousGeneration"], 1);
        assert_eq!(item["passwordWrap"].as_str(), Some(start.password_wrap.as_str()));
        let mut state = a_out.state.clone();
        state.pending = Some(PendingJson { revision: 3, sha256: idx.sha256.clone() });
        let idx_sealed = SealedIndex { bytes: idx.bytes.clone(), sha256: idx.sha256.clone(), size: idx.size, revision: 3 };
        let a3 = accept(&a, state, &idx_sealed, None).unwrap();
        assert_eq!(a3.state.last_generation, 2);
        assert_eq!(a3.state.min_generation, 2);
        let by_key: BTreeMap<_, _> = a3.entries.iter().map(|e| (e.key.as_str(), e)).collect();
        assert_eq!(by_key["a.worksheet.json"].object_id, re.object_id);
        assert!(by_key["b.worksheet.json"].deleted, "the tombstone is carried");
        assert_eq!(by_key["b.worksheet.json"].object_id, a.object_id("b.worksheet.json").unwrap());
        assert_eq!(a3.wraps.password_wrap, to_hex(&sha256(&unb64(&start.password_wrap).unwrap())));
        assert_eq!(a3.wraps.code_wrap, start.code_wrap.as_ref().map(|c| to_hex(&sha256(&unb64(c).unwrap()))));
        assert_eq!(a.open_paper("a.worksheet.json", &re.bytes).unwrap(), "{\"id\":\"a\"}");
        assert_eq!(a.check_password(secret(new_pw)).unwrap(), "ok");
        assert_eq!(a.check_password(secret(PASSWORD)).unwrap(), "wrong");
        // The old generation's index is refused from now on.
        let mut st2 = a3.state.clone();
        st2.pending = None;
        assert!(accept(&a, st2, &rev2, None).is_err());

        // B still holds generation 1: the new index is a generation it has no key for.
        let err = b
            .accept_index(AcceptJson {
                state: b_out.state.clone(),
                bytes: idx.bytes.clone(),
                server_revision: 3,
                intermediates: Some(vec![]),
                days_since_last_accept: 0.0,
                pending_object: None,
            })
            .unwrap_err();
        // § 6.5 checks the object id (step 8) before the generation (step 9), and the new
        // generation's index has a new id; the sync source peeks the header's generation first
        // and asks for the new password (source.ts, k-0858).
        assert_eq!(err, "wrong_object");
        // B unlocks again with the new password: same device id, the old key kept as previous.
        let new_wrap = unb64(&start.password_wrap).unwrap();
        let info = UnlockInfo {
            vault_id: created.vault_id.clone(),
            generation: 2,
            kdf: KdfInfo { memory_kib: read_u32(&new_wrap, 28), passes: read_u32(&new_wrap, 32), lanes: read_u32(&new_wrap, 36), salt: to_hex(&new_wrap[40..72]) },
        };
        b.unlock_proof(UnlockProofInput { password: secret(new_pw), info, again: true }).unwrap();
        let b2 = b.unlock(UnlockInput { wrap: start.password_wrap.clone(), device_name: "B".into(), again: true }).unwrap();
        assert_eq!(b2.device_id, b_un.device_id);
        assert_eq!(b2.generation, 2);
        let b_item: serde_json::Value = serde_json::from_slice(&b_shelf.peek().unwrap()).unwrap();
        assert_eq!(b_item["generation"], 2, "re-kept at once");
        assert_eq!(b_item["previousGeneration"], 1);
        let b3 = b
            .accept_index(AcceptJson {
                state: b_out.state.clone(),
                bytes: idx.bytes.clone(),
                server_revision: 3,
                intermediates: Some(vec![]),
                days_since_last_accept: 0.0,
                pending_object: None,
            })
            .unwrap();
        assert_eq!(b3.revision, 3);
        assert_eq!(b.open_paper("a.worksheet.json", &re.bytes).unwrap(), "{\"id\":\"a\"}");
        // B's name record from A's re-seal opens with the new key.
        let b_name = names.iter().find(|n| n.device_id == b_un.device_id).unwrap();
        assert_eq!(b.open_device_names(vec![b_name.clone()]).unwrap(), vec![Some("B".to_string())]);
        // The old password no longer opens anything new.
        let c = core_on(&Arc::new(MemoryShelf::default()));
        let mut info2 = info_of(&created);
        info2.generation = 2;
        info2.kdf.salt = to_hex(&new_wrap[40..72]);
        c.unlock_proof(UnlockProofInput { password: secret(PASSWORD), info: info2, again: false }).unwrap();
        assert_eq!(c.unlock(UnlockInput { wrap: start.password_wrap.clone(), device_name: "x".into(), again: false }).unwrap_err(), "wrong_password");
    }

    #[test]
    fn a_cancelled_key_change_leaves_the_key_as_it_was() {
        let shelf = Arc::new(MemoryShelf::default());
        let (core, created, _, _, _) = vault_at_rev2(&shelf);
        let before = shelf.peek().unwrap();
        core.begin_rekey(RekeyInput { password: secret("another long password here"), with_code: false }).unwrap();
        core.cancel_rekey().unwrap();
        assert_eq!(core.rekey_seal_paper("a.worksheet.json", "x").unwrap_err(), "unknown_generation");
        assert_eq!(core.commit_rekey().unwrap_err(), "unknown_generation");
        assert_eq!(shelf.peek().unwrap(), before);
        assert_eq!(core.index_object_id().unwrap(), created.index_object_id);
        // Remove this computer: the next index marks it removed, and only that.
        let next = core.seal_next_index(NextIndexInput { remove_devices: vec![created.device_id.clone()], ..no_change() }).unwrap();
        let doc = open_index(&unb64(&next.bytes).unwrap(), &lock(&core.inner).held.as_ref().unwrap().keys()).unwrap();
        let me = hex_n::<16>(&created.device_id, VaultError::IndexBad).unwrap();
        assert!(doc.devices[&me].removed);
    }

    #[test]
    fn unlocking_again_refuses_settings_weaker_than_this_computers() {
        // The default here is 64 MiB / 4 passes; a server offering the global floor (3 passes) to a
        // set-up computer unlocking again is refused before Argon2id, a new computer isn't.
        let strong = KdfSettings { memory_kib: 65_536, passes: 4, lanes: 1 };
        let core = Core::with(Arc::new(MemoryShelf::default()), strong);
        let created = core.create(CreateInput { password: secret(PASSWORD), device_name: "A".into() }).unwrap();
        let mut info = info_of(&created);
        info.kdf.passes = 3;
        let weaker = || UnlockInfo { vault_id: info.vault_id.clone(), generation: info.generation, kdf: KdfInfo { memory_kib: info.kdf.memory_kib, passes: 3, lanes: info.kdf.lanes, salt: info.kdf.salt.clone() } };
        assert_eq!(core.unlock_proof(UnlockProofInput { password: secret(PASSWORD), info: weaker(), again: true }).unwrap_err(), "weak_kdf_settings");
        assert!(core.unlock_proof(UnlockProofInput { password: secret(PASSWORD), info: weaker(), again: false }).is_ok());
    }

    /// A keychain that answers a delete it did not make.
    #[derive(Default)]
    struct StubbornShelf(MemoryShelf);
    impl Shelf for StubbornShelf {
        fn load(&self) -> Result<Option<Zeroizing<Vec<u8>>>, String> { self.0.load() }
        fn store(&self, item: &[u8]) -> Result<(), String> { self.0.store(item) }
        fn delete(&self) -> Result<(), String> { Ok(()) }
    }

    #[test]
    fn forget_is_an_error_when_the_key_is_still_in_the_keychain() {
        let shelf = Arc::new(StubbornShelf::default());
        let core = Core::with(shelf.clone(), TEST_KDF);
        create(&core);
        core.keep().unwrap();
        assert!(core.forget().is_err(), "the item is still there: Turn off must say so");
    }

    /// A set-up computer with no copy of the record sends no proof below the default settings either.
    #[test]
    fn changing_the_password_refuses_settings_weaker_than_the_default() {
        let strong = KdfSettings { memory_kib: 65_536, passes: 4, lanes: 1 };
        let shelf = Arc::new(MemoryShelf::default());
        let core = Core::with(shelf.clone(), strong);
        let created = core.create(CreateInput { password: secret(PASSWORD), device_name: "A".into() }).unwrap();
        core.keep().unwrap();
        let mut item: serde_json::Value = serde_json::from_slice(&shelf.peek().unwrap()).unwrap();
        item.as_object_mut().unwrap().remove("passwordWrap");
        shelf.put(item.to_string().as_bytes());
        let again = Core::with(shelf.clone(), strong);
        let mut info = info_of(&created);
        info.kdf.passes = 3; // the global floor, below this computer's default
        let out = again.new_password_wrap(NewPasswordInput {
            password: secret("a brand new cloud storage password"),
            current: Some(secret(PASSWORD)),
            info: Some(info),
        });
        assert_eq!(out.unwrap_err(), "weak_kdf_settings");
    }

    /// The old generation's key goes once an index of the new generation is accepted (§ 8.5 rule 4).
    #[test]
    fn the_previous_key_is_dropped_after_the_new_generation_is_accepted() {
        let shelf = Arc::new(MemoryShelf::default());
        let (a, _, a_out, _, _) = vault_at_rev2(&shelf);
        a.begin_rekey(RekeyInput { password: secret("the new password after the leak"), with_code: false }).unwrap();
        let re = a.rekey_seal_paper("a.worksheet.json", "{\"id\":\"a\"}").unwrap();
        let idx = a
            .rekey_seal_index(RekeyIndexInput {
                papers: vec![Upsert { key: "a.worksheet.json".into(), sha256: re.sha256.clone(), size: re.size as u64 }],
            })
            .unwrap();
        a.commit_rekey().unwrap();
        let mut state = a_out.state.clone();
        state.pending = Some(PendingJson { revision: 3, sha256: idx.sha256.clone() });
        let sealed = SealedIndex { bytes: idx.bytes.clone(), sha256: idx.sha256.clone(), size: idx.size, revision: 3 };
        let out = accept(&a, state, &sealed, None).unwrap();
        assert_eq!(out.state.last_generation, 2);
        let item: serde_json::Value = serde_json::from_slice(&shelf.peek().unwrap()).unwrap();
        assert!(item.get("previousVk").is_none(), "the old key is still in the keychain");
        // And the next commit is still accepted without it.
        let next = a.seal_next_index(no_change()).unwrap();
        let mut state = out.state.clone();
        state.pending = Some(PendingJson { revision: 4, sha256: next.sha256.clone() });
        accept(&a, state, &next, None).unwrap();
    }

    /// A kept item whose password record is too short.
    #[test]
    fn a_kept_password_record_of_the_wrong_length_counts_as_none() {
        let shelf = Arc::new(MemoryShelf::default());
        let core = core_on(&shelf);
        let created = create(&core);
        core.keep().unwrap();
        let mut item: serde_json::Value = serde_json::from_slice(&shelf.peek().unwrap()).unwrap();
        item["passwordWrap"] = serde_json::Value::String(b64(&[1u8; 10]));
        shelf.put(item.to_string().as_bytes());
        let again = core_on(&shelf);
        assert_eq!(again.status().unwrap().password_record, Some(false));
        again.unlock_proof(UnlockProofInput { password: secret(PASSWORD), info: info_of(&created), again: true }).unwrap();
        assert_eq!(again.check_password(secret(PASSWORD)).unwrap(), "no_record");
    }

    // ------------------------------------------------------------ k-0864: pairing

    /// A: a set-up computer that has accepted its index (revision 1, one paper).
    fn approver() -> (Core, CreatedVault, SealedIndex, Sealed) {
        let a = core_on(&Arc::new(MemoryShelf::default()));
        let created = create(&a);
        let paper = a.seal_paper("papers/one", "第一份").unwrap();
        let first = a
            .seal_next_index(NextIndexInput { upserts: vec![Upsert { key: "papers/one".into(), sha256: paper.sha256.clone(), size: paper.size as u64 }], tombstones: vec![], remove_devices: vec![], password_wrap: None, code_wrap: None })
            .unwrap();
        let mut state = empty_state(&created.device_id);
        state.pending = Some(PendingJson { revision: 1, sha256: first.sha256.clone() });
        accept(&a, state, &first, None).unwrap();
        (a, created, first, paper)
    }

    fn request_of(begun: &PairBegun, created: &CreatedVault) -> PairRequestInput {
        PairRequestInput { pair_id: begun.pair_id.clone(), vault_id: created.vault_id.clone(), generation: created.generation, device_id: begun.device_id.clone(), commitment: begun.commitment.clone() }
    }

    fn code_input(pair_id: &str, code: &str) -> PairCodeInput {
        PairCodeInput { pair_id: pair_id.into(), code: code.into() }
    }

    /// Both sides up to the codes: (N's begin, N's reveal, A's answer).
    fn up_to_codes(a: &Core, n: &Core, created: &CreatedVault) -> (PairBegun, PairRevealed, PairAnswered) {
        let begun = n.pair_begin(PairBeginInput { vault_id: created.vault_id.clone(), generation: created.generation }).unwrap();
        let answered = a.pair_answer(request_of(&begun, created)).unwrap();
        let revealed = n.pair_reveal(PairKeyInput { pair_id: begun.pair_id.clone(), key: answered.key.clone(), device_id: Some(answered.device_id.clone()) }).unwrap();
        a.pair_open_reveal(PairKeyInput { pair_id: begun.pair_id.clone(), key: revealed.key.clone(), device_id: None }).unwrap();
        (begun, revealed, answered)
    }

    #[test]
    fn a_new_computer_joins_by_approval() {
        let (a, created, first, paper) = approver();
        let n_shelf = Arc::new(MemoryShelf::default());
        let n = core_on(&n_shelf);
        let (begun, revealed, answered) = up_to_codes(&a, &n, &created);
        assert_eq!(answered.device_id, created.device_id);
        assert_eq!(revealed.code_a.len(), 6);

        // The teacher types code A on A, with a space, as read off the screen.
        let typed = format!("{} {}", &revealed.code_a[..3], &revealed.code_a[3..]);
        let approved = a.pair_approve(code_input(&begun.pair_id, &typed)).unwrap();
        assert_eq!(unb64(&approved.sealed).unwrap().len(), pair::BOX_LEN);
        // A keeps nothing of the pairing.
        assert!(lock(&a.inner).pair_approver.is_none());
        assert_eq!(a.pair_approve(code_input(&begun.pair_id, &revealed.code_a)).unwrap_err(), "pair_no_session");

        // The box is refused before code N passes, and that changes nothing.
        let finish = || PairFinishInput { pair_id: begun.pair_id.clone(), sealed: approved.sealed.clone(), device_name: "Staff room iMac".into() };
        assert_eq!(n.pair_finish(finish()).unwrap_err(), "pair_no_session");
        n.pair_check_code(code_input(&begun.pair_id, &approved.code_n)).unwrap();
        let joined = n.pair_finish(finish()).unwrap();
        assert!(lock(&n.inner).pair_new.is_none());
        assert_eq!(joined.vault_id, created.vault_id);
        assert_eq!(joined.generation, 1);
        assert_eq!(joined.device_id, begun.device_id, "the device id N committed to");
        assert_ne!(joined.device_id, created.device_id);
        let st = n.status().unwrap();
        assert!(st.unlocked && !st.kept);
        assert_eq!(st.password_record, Some(true), "A's copy of the password record came along");
        assert_eq!(n.pair_finish(finish()).unwrap_err(), "pair_no_session");

        // The seeded state: A's accepted index, no base, accepted now.
        let state = joined.state.clone().expect("an anchor");
        assert_eq!(state, StateJson { device_id: begun.device_id.clone(), revision: 1, sha256: Some(first.sha256.clone()), last_generation: 1, my_last_commit: 0, pending: None, max_seen: BTreeMap::new(), min_generation: 1 });
        // N's first read of the same index passes; N opens A's paper and A opens N's.
        let out = accept(&n, state.clone(), &first, None).unwrap();
        assert_eq!(out.revision, 1);
        assert_eq!(n.open_paper("papers/one", &paper.bytes).unwrap(), "第一份");
        let from_n = n.seal_paper("papers/two", "from N").unwrap();
        assert_eq!(a.open_paper("papers/two", &from_n.bytes).unwrap(), "from N");
        // N's device record opens under the vault key on A.
        let names = a.open_device_names(vec![DeviceRecordJson { device_id: joined.device_id.clone(), name: joined.device_record.clone() }]).unwrap();
        assert_eq!(names, vec![Some("Staff room iMac".to_string())]);
        // The same vault's ids, then kept for the next start.
        assert_eq!(n.index_object_id().unwrap(), created.index_object_id);
        n.keep().unwrap();
        assert!(n_shelf.peek().is_some());
    }

    #[test]
    fn a_wrong_code_ends_the_pairing_and_a_bad_format_does_not() {
        let (a, created, ..) = approver();
        let n = core_on(&Arc::new(MemoryShelf::default()));
        let (begun, revealed, _) = up_to_codes(&a, &n, &created);
        // Not attempts: nothing ends.
        for bad in ["12345", "1234567", "１２３４５６", "12a456", ""] {
            assert_eq!(a.pair_approve(code_input(&begun.pair_id, bad)).unwrap_err(), "pair_bad_code_format", "{bad:?}");
        }
        // Another pairing's id changes nothing either.
        assert_eq!(a.pair_approve(code_input(&to_hex(&[1; 16]), &revealed.code_a)).unwrap_err(), "pair_no_session");
        let wrong = format!("{:06}", (revealed.code_a.parse::<u32>().unwrap() + 1) % 1_000_000);
        assert_eq!(a.pair_approve(code_input(&begun.pair_id, &wrong)).unwrap_err(), "pair_wrong_code");
        // The one attempt is spent: the right code now finds no pairing.
        assert_eq!(a.pair_approve(code_input(&begun.pair_id, &revealed.code_a)).unwrap_err(), "pair_no_session");

        // On N: a second pairing, a wrong code N ends it, so the box is never opened.
        let (begun, revealed, _) = up_to_codes(&a, &n, &created);
        let approved = a.pair_approve(code_input(&begun.pair_id, &revealed.code_a)).unwrap();
        let wrong = format!("{:06}", (approved.code_n.parse::<u32>().unwrap() + 1) % 1_000_000);
        assert_eq!(n.pair_check_code(code_input(&begun.pair_id, "12 34")).unwrap_err(), "pair_bad_code_format");
        assert_eq!(n.pair_check_code(code_input(&begun.pair_id, &wrong)).unwrap_err(), "pair_wrong_code");
        assert_eq!(n.pair_check_code(code_input(&begun.pair_id, &approved.code_n)).unwrap_err(), "pair_no_session");
        let finish = PairFinishInput { pair_id: begun.pair_id.clone(), sealed: approved.sealed, device_name: "x".into() };
        assert_eq!(n.pair_finish(finish).unwrap_err(), "pair_no_session");
        assert!(!n.status().unwrap().unlocked);
    }

    #[test]
    fn a_key_swapped_by_the_relay_never_matches() {
        // Mentor answers N itself with its own key; the codes on N and A then disagree.
        let (a, created, ..) = approver();
        let n = core_on(&Arc::new(MemoryShelf::default()));
        let begun = n.pair_begin(PairBeginInput { vault_id: created.vault_id.clone(), generation: 1 }).unwrap();
        a.pair_answer(request_of(&begun, &created)).unwrap();
        // Mallory's key as "the answer": a fresh approver of a vault it made itself.
        let (m_core, m_created, ..) = approver();
        let fake_req = PairRequestInput { vault_id: m_created.vault_id.clone(), ..request_of(&begun, &created) };
        let fake = m_core.pair_answer(fake_req).unwrap();
        let revealed = n.pair_reveal(PairKeyInput { pair_id: begun.pair_id.clone(), key: fake.key, device_id: Some(fake.device_id) }).unwrap();
        a.pair_open_reveal(PairKeyInput { pair_id: begun.pair_id.clone(), key: revealed.key, device_id: None }).unwrap();
        // The teacher types N's code A on A: it isn't A's (1 in 10⁶), and A sends nothing.
        assert_eq!(a.pair_approve(code_input(&begun.pair_id, &revealed.code_a)).unwrap_err(), "pair_wrong_code");
    }

    #[test]
    fn pairing_refusals_and_their_effects() {
        let (a, created, ..) = approver();
        let n = core_on(&Arc::new(MemoryShelf::default()));
        // A set-up computer doesn't pair as the new one.
        assert_eq!(a.pair_begin(PairBeginInput { vault_id: created.vault_id.clone(), generation: 1 }).unwrap_err(), "already_unlocked");
        // An approver that hasn't accepted an index in this run must sync first.
        let fresh_a = core_on(&Arc::new(MemoryShelf::default()));
        let other = create(&fresh_a);
        let begun = n.pair_begin(PairBeginInput { vault_id: other.vault_id.clone(), generation: 1 }).unwrap();
        assert_eq!(fresh_a.pair_answer(request_of(&begun, &other)).unwrap_err(), "pair_needs_sync");
        // Another vault, another generation, a short commitment.
        let begun = n.pair_begin(PairBeginInput { vault_id: created.vault_id.clone(), generation: 1 }).unwrap();
        assert_eq!(a.pair_answer(request_of(&begun, &other)).unwrap_err(), "wrong_vault");
        assert_eq!(a.pair_answer(PairRequestInput { generation: 2, ..request_of(&begun, &created) }).unwrap_err(), "unknown_generation");
        assert_eq!(a.pair_answer(PairRequestInput { commitment: "zz".into(), ..request_of(&begun, &created) }).unwrap_err(), "bad_record");
        // A refused answer ended the earlier one on A.
        a.pair_answer(request_of(&begun, &created)).unwrap();
        assert_eq!(a.pair_answer(PairRequestInput { generation: 0, ..request_of(&begun, &created) }).unwrap_err(), "old_generation");
        assert_eq!(a.pair_open_reveal(PairKeyInput { pair_id: begun.pair_id.clone(), key: b64(&[4; 65]), device_id: None }).unwrap_err(), "pair_no_session");

        // A reveal that isn't the committed key ends A's side.
        let answered = a.pair_answer(request_of(&begun, &created)).unwrap();
        assert_eq!(a.pair_open_reveal(PairKeyInput { pair_id: begun.pair_id.clone(), key: answered.key.clone(), device_id: None }).unwrap_err(), "pair_commit_mismatch");
        assert_eq!(a.pair_open_reveal(PairKeyInput { pair_id: begun.pair_id.clone(), key: answered.key, device_id: None }).unwrap_err(), "pair_no_session");

        // N: not base64, the reflected key, and a short device id all end the pairing.
        for (key, device, want) in [("@@", to_hex(&[1; 16]), "pair_bad_point"), ("", to_hex(&[1; 16]), "pair_bad_point")] {
            let begun = n.pair_begin(PairBeginInput { vault_id: created.vault_id.clone(), generation: 1 }).unwrap();
            assert_eq!(n.pair_reveal(PairKeyInput { pair_id: begun.pair_id.clone(), key: key.into(), device_id: Some(device) }).unwrap_err(), want);
            assert_eq!(n.pair_check_code(code_input(&begun.pair_id, "000000")).unwrap_err(), "pair_no_session");
        }
        let begun = n.pair_begin(PairBeginInput { vault_id: created.vault_id.clone(), generation: 1 }).unwrap();
        let answered = a.pair_answer(request_of(&begun, &created)).unwrap();
        assert_eq!(n.pair_reveal(PairKeyInput { pair_id: begun.pair_id.clone(), key: answered.key.clone(), device_id: Some("abcd".into()) }).unwrap_err(), "bad_record");
        assert_eq!(n.pair_reveal(PairKeyInput { pair_id: begun.pair_id.clone(), key: answered.key, device_id: Some(answered.device_id) }).unwrap_err(), "pair_no_session");

        // A new request on N ends the earlier one.
        let first = n.pair_begin(PairBeginInput { vault_id: created.vault_id.clone(), generation: 1 }).unwrap();
        let _second = n.pair_begin(PairBeginInput { vault_id: created.vault_id.clone(), generation: 1 }).unwrap();
        let answered = a.pair_answer(request_of(&first, &created)).unwrap();
        assert_eq!(n.pair_reveal(PairKeyInput { pair_id: first.pair_id.clone(), key: answered.key, device_id: Some(answered.device_id) }).unwrap_err(), "pair_no_session");

        // So does a request that is then refused.
        let first = n.pair_begin(PairBeginInput { vault_id: created.vault_id.clone(), generation: 1 }).unwrap();
        assert_eq!(n.pair_begin(PairBeginInput { vault_id: "not hex".into(), generation: 1 }).unwrap_err(), "bad_record");
        let answered = a.pair_answer(request_of(&first, &created)).unwrap();
        assert_eq!(n.pair_reveal(PairKeyInput { pair_id: first.pair_id.clone(), key: answered.key, device_id: Some(answered.device_id) }).unwrap_err(), "pair_no_session");

        // Cancel ends a side; another id is ignored.
        let (begun, revealed, _) = up_to_codes(&a, &n, &created);
        a.pair_cancel(PairCancelInput { pair_id: to_hex(&[9; 16]) }).unwrap();
        a.pair_cancel(PairCancelInput { pair_id: begun.pair_id.clone() }).unwrap();
        assert_eq!(a.pair_approve(code_input(&begun.pair_id, &revealed.code_a)).unwrap_err(), "pair_no_session");
        n.pair_cancel(PairCancelInput { pair_id: begun.pair_id.clone() }).unwrap();
        assert_eq!(n.pair_check_code(code_input(&begun.pair_id, "000000")).unwrap_err(), "pair_no_session");
    }

    #[test]
    fn a_pairing_expires_after_600_seconds_on_each_side() {
        let (a, created, ..) = approver();
        let n = core_on(&Arc::new(MemoryShelf::default()));
        let age = |core: &Core, secs: u64| {
            let mut inner = lock(&core.inner);
            let back = Instant::now().checked_sub(std::time::Duration::from_secs(secs)).unwrap();
            if let Some(t) = inner.pair_new.as_mut() {
                t.started = back;
            }
            if let Some(t) = inner.pair_approver.as_mut() {
                t.started = back;
            }
        };
        let (begun, revealed, _) = up_to_codes(&a, &n, &created);
        age(&a, 600);
        assert_eq!(a.pair_approve(code_input(&begun.pair_id, &revealed.code_a)).unwrap_err(), "pair_expired");
        assert_eq!(a.pair_approve(code_input(&begun.pair_id, &revealed.code_a)).unwrap_err(), "pair_no_session");

        let (begun, revealed, _) = up_to_codes(&a, &n, &created);
        age(&a, 590);
        let approved = a.pair_approve(code_input(&begun.pair_id, &revealed.code_a)).unwrap();
        age(&n, 600);
        assert_eq!(n.pair_check_code(code_input(&begun.pair_id, &approved.code_n)).unwrap_err(), "pair_expired");
        assert_eq!(n.pair_check_code(code_input(&begun.pair_id, &approved.code_n)).unwrap_err(), "pair_no_session");
    }

    #[test]
    fn a_key_change_or_a_new_device_id_ends_the_approvers_pairing() {
        let (a, created, ..) = approver();
        let n = core_on(&Arc::new(MemoryShelf::default()));
        let (begun, revealed, _) = up_to_codes(&a, &n, &created);
        a.new_device(NewDeviceInput { device_name: "renamed".into() }).unwrap();
        assert_eq!(a.pair_approve(code_input(&begun.pair_id, &revealed.code_a)).unwrap_err(), "pair_no_session");
        a.forget().unwrap();
        assert_eq!(a.pair_answer(request_of(&begun, &created)).unwrap_err(), "no_key");
    }
}
