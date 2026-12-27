//! The index (§ 8): its strict JSON plaintext, the checks on one index (§ 8.4), the rollback
//! and fork rules for accepting one (§ 8.5), and the writer of the next revision (§ 8.2, § 8.3).

use std::collections::BTreeMap;

use super::bytes::{from_hex_exact, to_hex};
use super::json::{self, Json};
use super::kdf::{check_key_name, id_key, index_object_id, object_id_with, sha256, Kind};
use super::object::{header_generation, open_object};
use super::{DeviceId, Key32, ObjectId, Result, VaultError, VaultId, VaultKeys};

pub const FORMAT: &str = "esv1-index";
pub const VERSION: u64 = 1;
/// A gap in the history is accepted only after this long away (§ 8.5 rule 4), by this
/// computer's own clock.
pub const GAP_AFTER_SECS: u64 = 25 * 86_400;
/// …or when the index is this many revisions ahead.
pub const GAP_AFTER_REVISIONS: u64 = 256;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DeviceEntry {
    pub revision: u64,
    pub removed: bool,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Entry {
    pub key: String,
    pub object_id: ObjectId,
    pub sha256: [u8; 32],
    pub size: u64,
    pub deleted: bool,
}

/// One index that passed § 8.4. `json` is the whole document, unknown fields included.
#[derive(Clone, Debug)]
pub struct IndexDoc {
    pub json: Json,
    pub vault_id: VaultId,
    pub generation: u32,
    pub min_generation: u32,
    pub revision: u64,
    pub prev: Option<[u8; 32]>,
    pub writer: DeviceId,
    pub devices: BTreeMap<DeviceId, DeviceEntry>,
    pub password_wrap: [u8; 32],
    pub code_wrap: Option<[u8; 32]>,
    pub entries: Vec<Entry>,
}

fn hex16(v: Option<&Json>) -> Option<[u8; 16]> {
    from_hex_exact::<16>(v?.as_str()?)
}
fn hex32(v: Option<&Json>) -> Option<[u8; 32]> {
    from_hex_exact::<32>(v?.as_str()?)
}

/// § 8.4 on an opened index's plaintext. `header_vault` and `header_generation` are the
/// object header's (already checked by § 6.5); `id_key` is that generation's id key.
pub fn check_index(plain: &[u8], header_vault: &VaultId, header_generation: u32, id_key: &Key32) -> Result<IndexDoc> {
    use VaultError::{IndexBad as Bad, IndexBadEntry as BadEntry};

    // 1. Strict JSON; format; version (newer checked before any other field).
    let json = json::parse(plain).ok_or(Bad)?;
    if !matches!(json, Json::Obj(_)) {
        return Err(Bad);
    }
    if json.get("format").and_then(Json::as_str) != Some(FORMAT) {
        return Err(Bad);
    }
    let version = json.get("version").and_then(Json::as_int).ok_or(Bad)?;
    if version > VERSION {
        return Err(VaultError::IndexNewerFormat);
    }
    if version != VERSION {
        return Err(Bad);
    }

    // 2. Required fields and their types.
    let vault_id = hex16(json.get("vaultId")).ok_or(Bad)?;
    let writer = hex16(json.get("writer")).ok_or(Bad)?;
    let int = |k: &str| json.get(k).and_then(Json::as_int).ok_or(Bad);
    let generation = int("generation")?;
    let min_generation = int("minGeneration")?;
    let revision = int("revision")?;
    if revision < 1 {
        return Err(Bad);
    }
    let prev = match json.get("prev").ok_or(Bad)? {
        Json::Null if revision == 1 => None,
        Json::Str(s) if revision > 1 => Some(from_hex_exact::<32>(s).ok_or(Bad)?),
        _ => return Err(Bad),
    };
    let Some(Json::Obj(device_fields)) = json.get("devices") else {
        return Err(Bad);
    };
    let mut devices = BTreeMap::new();
    for (k, v) in device_fields {
        let id = from_hex_exact::<16>(k).ok_or(Bad)?;
        if !matches!(v, Json::Obj(_)) {
            return Err(Bad);
        }
        let rev = v.get("revision").and_then(Json::as_int).ok_or(Bad)?;
        let removed = match v.get("removed") {
            None => false,
            Some(Json::Bool(b)) => *b,
            Some(_) => return Err(Bad),
        };
        if rev > revision {
            return Err(Bad);
        }
        devices.insert(id, DeviceEntry { revision: rev, removed });
    }
    if devices.get(&writer).map(|d| d.revision) != Some(revision) {
        return Err(Bad);
    }
    let password_wrap = hex32(json.get("passwordWrap")).ok_or(Bad)?;
    let code_wrap = match json.get("codeWrap").ok_or(Bad)? {
        Json::Null => None,
        Json::Str(s) => Some(from_hex_exact::<32>(s).ok_or(Bad)?),
        _ => return Err(Bad),
    };
    let Some(Json::Arr(raw_entries)) = json.get("entries") else {
        return Err(Bad);
    };

    // 3. Against the header.
    if vault_id != *header_vault || generation != header_generation as u64 || min_generation < 1 || min_generation > generation {
        return Err(VaultError::IndexGenerationMismatch);
    }

    // 4. Each entry.
    let mut entries = Vec::with_capacity(raw_entries.len());
    let mut keys = std::collections::HashSet::new();
    for e in raw_entries {
        if !matches!(e, Json::Obj(_)) {
            return Err(BadEntry);
        }
        let key = e.get("key").and_then(Json::as_str).ok_or(BadEntry)?;
        check_key_name(key).map_err(|_| BadEntry)?;
        let object_id = hex32(e.get("objectId")).ok_or(BadEntry)?;
        let sha = hex32(e.get("sha256")).ok_or(BadEntry)?;
        let size = e.get("size").and_then(Json::as_int).ok_or(BadEntry)?;
        let deleted = e.get("deleted").and_then(Json::as_bool).ok_or(BadEntry)?;
        if !super::bytes::ct_eq(&object_id_with(id_key, Kind::Paper, key), &object_id) {
            return Err(BadEntry);
        }
        if !keys.insert(key.to_string()) {
            return Err(BadEntry);
        }
        entries.push(Entry { key: key.to_string(), object_id, sha256: sha, size, deleted });
    }

    Ok(IndexDoc {
        vault_id,
        generation: generation as u32,
        min_generation: min_generation as u32,
        revision,
        prev,
        writer,
        devices,
        password_wrap,
        code_wrap,
        entries,
        json,
    })
}

/// § 6.5 then § 8.4 for an index object, with the keys of one generation.
pub fn open_index(object: &[u8], keys: &VaultKeys) -> Result<IndexDoc> {
    let id = index_object_id(&keys.vk, &keys.vault_id, keys.generation);
    let plain = open_object(object, keys, Kind::Index, &id)?;
    check_index(&plain, &keys.vault_id, keys.generation, &id_key(&keys.vk, &keys.vault_id, keys.generation))
}

// ---------------------------------------------------------------- § 8.5

/// What a computer keeps per vault (§ 8.5, § 8.7). A computer with no state starts from
/// [`IndexState::new`].
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct IndexState {
    pub device_id: DeviceId,
    /// The last accepted revision and its object's SHA-256.
    pub accepted: Option<(u64, [u8; 32])>,
    /// The generation of that last accepted index (`lastGeneration`, § 8.5, amended
    /// 2026-12-10): the chain walk never goes below it. Meaningless while `accepted` is `None`.
    pub last_generation: u32,
    pub my_last_commit: u64,
    /// Saved before every compare-and-swap (§ 8.3 step 4).
    pub pending: Option<(u64, [u8; 32])>,
    pub max_seen: BTreeMap<DeviceId, u64>,
    pub min_generation: u32,
    /// When this computer last accepted an index, in seconds by its own clock.
    pub last_accept_at: Option<u64>,
}

impl IndexState {
    pub fn new(device_id: DeviceId, min_generation: u32) -> Self {
        IndexState {
            device_id,
            accepted: None,
            last_generation: 0,
            my_last_commit: 0,
            pending: None,
            max_seen: BTreeMap::new(),
            min_generation,
            last_accept_at: None,
        }
    }
}

/// The keys an accepting computer holds: VK of its generation, and the previous
/// generation's VK, read-only, only for the chain walk across a full key change.
pub struct ReaderKeys {
    pub vault_id: VaultId,
    pub generation: u32,
    pub vk: Key32,
    pub previous: Option<(u32, Key32)>,
}

pub struct AcceptInput<'a> {
    /// The index object Mentor served.
    pub object: &'a [u8],
    /// The revision Mentor labelled it with (untrusted).
    pub server_revision: u64,
    /// The index objects between the last accepted revision and this one, oldest first;
    /// `None` when Mentor says it no longer has them.
    pub intermediates: Option<&'a [&'a [u8]]>,
    /// The index object at the pending commit's revision, fetched by itself from Mentor's
    /// history, when it is neither `object` nor an intermediate (§ 8.5 rule 7).
    pub pending_object: Option<&'a [u8]>,
    /// Now, in seconds, by this computer's own clock.
    pub now: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AcceptNote {
    None,
    /// Accepted without checking the history in between (§ 8.5 rule 4).
    ChainGap,
}

#[derive(Debug)]
pub struct Accepted {
    pub index: IndexDoc,
    pub note: AcceptNote,
    /// The state to store; the old state is unchanged on any refusal.
    pub state: IndexState,
}

fn links(doc: &IndexDoc, prev_rev: u64, prev_sha: &[u8; 32]) -> bool {
    doc.revision == prev_rev + 1 && doc.prev.as_ref() == Some(prev_sha)
}

/// Accepts an index object, § 6.5 and § 8.4 first, then § 8.5's rules 1–8 in order.
pub fn accept_index(state: &IndexState, keys: &ReaderKeys, input: &AcceptInput<'_>) -> Result<Accepted> {
    use VaultError::IndexChainBreak as Break;

    let current = VaultKeys {
        vault_id: keys.vault_id,
        generation: keys.generation,
        vk: keys.vk.clone(),
        min_generation: state.min_generation,
    };
    let doc = open_index(input.object, &current)?;
    let sha_i = sha256(input.object);
    let r = doc.revision;

    if input.server_revision != r {
        return Err(VaultError::IndexServerRevisionMismatch); // 1
    }

    let mut note = AcceptNote::None;
    // Objects walked in rule 4, as (revision, SHA-256), for rule 7.
    let mut walked: Vec<(u64, [u8; 32])> = Vec::new();
    if let Some((last_rev, last_sha)) = state.accepted {
        if r < last_rev {
            return Err(VaultError::IndexRollback); // 2
        }
        if r == last_rev && sha_i != last_sha {
            return Err(VaultError::IndexFork); // 3
        }
        if r > last_rev {
            // 4
            match input.intermediates {
                Some(list) => {
                    if list.len() as u64 != r - last_rev - 1 {
                        return Err(Break);
                    }
                    let previous = keys.previous.as_ref().map(|(g, vk)| VaultKeys {
                        vault_id: keys.vault_id,
                        generation: *g,
                        vk: vk.clone(),
                        min_generation: *g,
                    });
                    let (mut prev_rev, mut prev_sha) = (last_rev, last_sha);
                    let mut gap = false;
                    for obj in list {
                        // Which key opens it (§ 8.5 rule 4, amended 2026-12-10, u-u9f9). The
                        // header's generation isn't authenticated until the object opens.
                        let x = header_generation(obj).ok_or(Break)?;
                        if x > keys.generation || x < state.last_generation {
                            return Err(Break); // 1
                        }
                        let reader = if x == keys.generation {
                            &current // 2
                        } else {
                            match &previous {
                                Some(p) if p.generation == x && x + 1 == keys.generation => p, // 3
                                // 4: lastGeneration ≤ x < held, no key for x: stop here;
                                // later objects and I's link are not checked.
                                _ => {
                                    gap = true;
                                    break;
                                }
                            }
                        };
                        let step = open_index(obj, reader).map_err(|_| Break)?;
                        if !links(&step, prev_rev, &prev_sha) {
                            return Err(Break);
                        }
                        prev_rev = step.revision;
                        prev_sha = sha256(obj);
                        walked.push((prev_rev, prev_sha));
                    }
                    if gap {
                        note = AcceptNote::ChainGap;
                    } else if !links(&doc, prev_rev, &prev_sha) {
                        return Err(Break);
                    }
                }
                None => {
                    if r == last_rev + 1 {
                        if doc.prev != Some(last_sha) {
                            return Err(Break);
                        }
                    } else {
                        let away = state.last_accept_at.map_or(0, |t| input.now.saturating_sub(t));
                        if away > GAP_AFTER_SECS || r - last_rev > GAP_AFTER_REVISIONS {
                            note = AcceptNote::ChainGap;
                        } else {
                            return Err(Break);
                        }
                    }
                }
            }
        }
    }

    if doc.min_generation < state.min_generation {
        return Err(VaultError::IndexRollback); // 5
    }

    let mine = doc.devices.get(&state.device_id).map_or(0, |d| d.revision);
    if mine < state.my_last_commit {
        return Err(VaultError::IndexOwnCommitMissing); // 6
    }
    if mine > state.my_last_commit {
        // 7: only our own saved pending commit, with its object in hand.
        let ok = match state.pending {
            Some((p_rev, p_sha)) if p_rev == mine => {
                (r == p_rev && sha_i == p_sha)
                    || walked.iter().any(|(rev, sha)| *rev == p_rev && *sha == p_sha)
                    || input.pending_object.is_some_and(|o| sha256(o) == p_sha)
            }
            _ => false,
        };
        if !ok {
            return Err(VaultError::IndexForeignWriter);
        }
    }

    for (d, seen) in &state.max_seen {
        let now_rev = doc.devices.get(d).map_or(-1i128, |e| e.revision as i128);
        if now_rev < *seen as i128 {
            return Err(VaultError::IndexDeviceRegression); // 8
        }
    }

    let mut next = state.clone();
    next.accepted = Some((r, sha_i));
    next.last_generation = doc.generation;
    next.my_last_commit = state.my_last_commit.max(mine);
    if let Some((p_rev, _)) = next.pending {
        if next.my_last_commit >= p_rev {
            next.pending = None;
        }
    }
    for (d, e) in &doc.devices {
        let slot = next.max_seen.entry(*d).or_insert(0);
        *slot = (*slot).max(e.revision);
    }
    next.min_generation = state.min_generation.max(doc.min_generation);
    next.last_accept_at = Some(input.now);
    Ok(Accepted { index: doc, note, state: next })
}

// ---------------------------------------------------------------- writing (§ 8.2, § 8.3)

/// The next index revision, built from the accepted one. Unknown top-level fields and the
/// unknown fields of entries it doesn't change are carried forward; an entry whose object
/// is replaced loses its unknown fields (§ 8.2).
#[derive(Clone, Debug)]
pub struct IndexDraft {
    json: Json,
}

fn obj(fields: Vec<(&str, Json)>) -> Json {
    Json::Obj(fields.into_iter().map(|(k, v)| (k.to_string(), v)).collect())
}

impl IndexDraft {
    /// Revision 1 of a new vault.
    pub fn first(vault_id: &VaultId, generation: u32, writer: &DeviceId, password_wrap: &[u8; 32], code_wrap: Option<&[u8; 32]>) -> Self {
        IndexDraft {
            json: obj(vec![
                ("format", Json::Str(FORMAT.into())),
                ("version", Json::Int(VERSION)),
                ("vaultId", Json::Str(to_hex(vault_id))),
                ("generation", Json::Int(generation as u64)),
                ("minGeneration", Json::Int(generation as u64)),
                ("revision", Json::Int(1)),
                ("prev", Json::Null),
                ("writer", Json::Str(to_hex(writer))),
                ("devices", obj(vec![(&to_hex(writer), obj(vec![("revision", Json::Int(1))]))])),
                ("passwordWrap", Json::Str(to_hex(password_wrap))),
                ("codeWrap", code_wrap.map_or(Json::Null, |c| Json::Str(to_hex(c)))),
                ("entries", Json::Arr(Vec::new())),
            ]),
        }
    }

    /// Revision `r + 1` on top of the accepted revision `r` whose object hashed to
    /// `accepted_sha`: `prev`, `writer` and `devices[writer]` set, everything else copied.
    pub fn next(accepted: &IndexDoc, accepted_sha: &[u8; 32], writer: &DeviceId) -> Self {
        let r = accepted.revision + 1;
        let mut json = accepted.json.clone();
        json.set("revision", Json::Int(r));
        json.set("prev", Json::Str(to_hex(accepted_sha)));
        json.set("writer", Json::Str(to_hex(writer)));
        if let Some(Json::Obj(devices)) = match &mut json {
            Json::Obj(f) => f.iter_mut().find(|(k, _)| k == "devices").map(|(_, v)| v),
            _ => None,
        } {
            let me = to_hex(writer);
            match devices.iter_mut().find(|(k, _)| *k == me) {
                Some((_, entry)) => entry.set("revision", Json::Int(r)),
                None => devices.push((me, obj(vec![("revision", Json::Int(r))]))),
            }
        }
        IndexDraft { json }
    }

    /// § 8.7 "Re-publish from this computer" (`buildRepublishedIndex` in `src/vault/index.ts`): Mentor's
    /// head as a new list above it, Mentor's label for it and this computer's last accepted revision.
    /// With `vouch` (this computer holds every paper of its last accepted list, and brings what the
    /// head lacks) the list speaks for the commits it has seen, and follows on from its own last list
    /// unless the head is newer. Returns the draft and its revision.
    pub fn republish(head: &IndexDoc, head_sha: &[u8; 32], label: u64, state: &IndexState, vouch: bool) -> (Self, u64) {
        let last = state.accepted.map_or(0, |(r, _)| r);
        let revision = head.revision.max(label).max(last) + 1;
        let mut draft = IndexDraft::next(head, head_sha, &state.device_id);
        draft.json.set("revision", Json::Int(revision));
        if vouch {
            if let Some((r, sha)) = state.accepted {
                if head.revision <= r {
                    draft.json.set("prev", Json::Str(to_hex(&sha)));
                }
            }
            for (device, seen) in &state.max_seen {
                draft.raise_device(device, *seen);
            }
        }
        draft.raise_device(&state.device_id, revision);
        (draft, revision)
    }

    /// `devices[device].revision` is at least `revision`; its other fields stay.
    fn raise_device(&mut self, device: &DeviceId, revision: u64) {
        let id = to_hex(device);
        if let Some(Json::Obj(devices)) = self.field_mut("devices") {
            match devices.iter_mut().find(|(k, _)| *k == id) {
                Some((_, e)) => {
                    let known = match e.get("revision") {
                        Some(Json::Int(r)) => *r,
                        _ => 0,
                    };
                    e.set("revision", Json::Int(known.max(revision)));
                }
                None => devices.push((id, obj(vec![("revision", Json::Int(revision))]))),
            }
        }
    }

    fn field_mut(&mut self, key: &str) -> Option<&mut Json> {
        match &mut self.json {
            Json::Obj(f) => f.iter_mut().find(|(k, _)| k == key).map(|(_, v)| v),
            _ => None,
        }
    }

    fn entries_mut(&mut self) -> &mut Vec<Json> {
        match self.field_mut("entries") {
            Some(Json::Arr(a)) => a,
            _ => unreachable!("a draft always has an entries array"),
        }
    }

    /// Points `key` at a new upload. The entry's own unknown fields are dropped; `app_fields`
    /// (title, folder, updatedAt …) are written after the required ones.
    pub fn put(&mut self, key: &str, object_id: &ObjectId, sha: &[u8; 32], size: u64, app_fields: Vec<(String, Json)>) -> Result<()> {
        check_key_name(key)?;
        let mut fields = vec![
            ("key".to_string(), Json::Str(key.into())),
            ("objectId".to_string(), Json::Str(to_hex(object_id))),
            ("sha256".to_string(), Json::Str(to_hex(sha))),
            ("size".to_string(), Json::Int(size)),
            ("deleted".to_string(), Json::Bool(false)),
        ];
        for (k, v) in app_fields {
            if !fields.iter().any(|(f, _)| *f == k) {
                fields.push((k, v));
            }
        }
        let entry = Json::Obj(fields);
        let entries = self.entries_mut();
        match entries.iter_mut().find(|e| e.get("key").and_then(Json::as_str) == Some(key)) {
            Some(slot) => *slot = entry,
            None => entries.push(entry),
        }
        Ok(())
    }

    /// Marks `key` deleted (a tombstone). Its object fields stay; `false` if it isn't listed.
    pub fn delete(&mut self, key: &str) -> bool {
        match self.entries_mut().iter_mut().find(|e| e.get("key").and_then(Json::as_str) == Some(key)) {
            Some(e) => {
                e.set("deleted", Json::Bool(true));
                true
            }
            None => false,
        }
    }

    /// Drops a tombstone (allowed after 90 days, § 8.3).
    pub fn drop_tombstone(&mut self, key: &str) {
        self.entries_mut()
            .retain(|e| !(e.get("key").and_then(Json::as_str) == Some(key) && e.get("deleted") == Some(&Json::Bool(true))));
    }

    /// "Remove this computer" (§ 8.2): only `removed` changes; entries are never deleted.
    pub fn set_removed(&mut self, device: &DeviceId, removed: bool) {
        if let Some(Json::Obj(devices)) = self.field_mut("devices") {
            let id = to_hex(device);
            if let Some((_, e)) = devices.iter_mut().find(|(k, _)| *k == id) {
                e.set("removed", Json::Bool(removed));
            }
        }
    }

    pub fn set_password_wrap(&mut self, sha: &[u8; 32]) {
        self.json.set("passwordWrap", Json::Str(to_hex(sha)));
    }

    pub fn set_code_wrap(&mut self, sha: Option<&[u8; 32]>) {
        self.json.set("codeWrap", sha.map_or(Json::Null, |c| Json::Str(to_hex(c))));
    }

    /// A full key change (§ 11.3 step 3): the new generation and minimum, and no entries
    /// (every paper is re-sealed under new object ids and `put` again).
    pub fn start_generation(&mut self, generation: u32) {
        self.json.set("generation", Json::Int(generation as u64));
        self.json.set("minGeneration", Json::Int(generation as u64));
        self.entries_mut().clear();
    }

    pub fn to_bytes(&self) -> Vec<u8> {
        self.json.to_text().into_bytes()
    }
}
