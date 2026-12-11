//! The Cloud storage password (§ 4): text rules, the strength rule, Argon2id settings and the
//! password wrap record `ESPW`.

use argon2::{Algorithm, Argon2, AssociatedData, Block, ParamsBuilder, Version};
use unicode_normalization::UnicodeNormalization;
use zeroize::{Zeroize, Zeroizing};

use super::bytes::{ct_eq, read_u32};
use super::gcm::{self, IV_LEN};
use super::kdf::{kdf, label};
use super::{rng, Key32, Result, VaultError, VaultId};

// ---------------------------------------------------------------- text (§ 4.1, § 4.2)

/// The password as Argon2id sees it: NFC, UTF-8, 1–1024 bytes. Wiped on drop.
pub struct PasswordText(Zeroizing<String>);

impl PasswordText {
    pub fn as_bytes(&self) -> &[u8] {
        self.0.as_bytes()
    }
}

/// § 4.1: NFC, nothing trimmed, case kept; empty or over 1024 bytes after NFC is
/// `bad_password_text`. (A Rust `&str` is always valid Unicode; text that arrives as UTF-16
/// goes through [`password_text_from_utf16`].)
pub fn password_text(typed: &str) -> Result<PasswordText> {
    let nfc: Zeroizing<String> = Zeroizing::new(typed.nfc().collect());
    if nfc.is_empty() || nfc.len() > 1024 {
        return Err(VaultError::BadPasswordText);
    }
    Ok(PasswordText(nfc))
}

/// UTF-16 input (a JavaScript string): a lone surrogate is `bad_password_text`, never
/// replaced with U+FFFD.
pub fn password_text_from_utf16(units: &[u16]) -> Result<PasswordText> {
    let s = Zeroizing::new(String::from_utf16(units).map_err(|_| VaultError::BadPasswordText)?);
    password_text(&s)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NewPasswordRule {
    Ok,
    TooShort,
}

pub const MIN_NEW_PASSWORD_CHARS: usize = 15;

/// § 4.2, only when a password is set or changed (never on unlock): at least 15 code points
/// after NFC. The text rules of § 4.1 run first.
pub fn check_new_password(typed: &str) -> Result<NewPasswordRule> {
    let text = password_text(typed)?;
    Ok(if text.0.chars().count() >= MIN_NEW_PASSWORD_CHARS {
        NewPasswordRule::Ok
    } else {
        NewPasswordRule::TooShort
    })
}

// ---------------------------------------------------------------- Argon2id (§ 4.3)

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct KdfSettings {
    pub memory_kib: u32,
    pub passes: u32,
    pub lanes: u32,
}

pub const FLOOR_MEMORY_KIB: u32 = 65_536;
pub const FLOOR_PASSES: u32 = 3;
pub const CEILING_MEMORY_KIB: u32 = 1_048_576;
pub const CEILING_PASSES: u32 = 16;
pub const MAX_LANES: u32 = 16;
/// The settings of every new password wrap (§ 4.3): frozen 2026-12-10 from phase 2's timing, the
/// user's pick (u-q6g4). Records with other settings within the floor and ceiling still open.
pub const DEFAULT_SETTINGS: KdfSettings = KdfSettings { memory_kib: 262_144, passes: 3, lanes: 4 };

/// § 4.3 / § 4.5 step 6, before any Argon2id: the floor first, then the ceiling and lanes.
pub fn check_settings(s: KdfSettings) -> Result<()> {
    if s.memory_kib < FLOOR_MEMORY_KIB || s.passes < FLOOR_PASSES {
        return Err(VaultError::WeakKdfSettings);
    }
    if s.memory_kib > CEILING_MEMORY_KIB || s.passes > CEILING_PASSES || s.lanes < 1 || s.lanes > MAX_LANES {
        return Err(VaultError::KdfSettingsOutOfRange);
    }
    Ok(())
}

/// Raw Argon2id v0x13, 32-byte output (RFC 9106), with an optional secret `K` and associated
/// data `X` (esv1 uses neither; RFC 9106 § 5.3's vector does). It does not check esv1's
/// floor or ceiling: callers that take settings from a record call [`check_settings`] first.
/// The memory is reserved fallibly (a failed reservation is `System`, not an abort) and
/// wiped after use, as is everything else Argon2 held (§ 4.3, RFC 9106 § 4 step 9).
pub fn argon2id(password: &[u8], salt: &[u8], s: KdfSettings, secret: Option<&[u8]>, ad: Option<&[u8]>) -> Result<Key32> {
    let mut b = ParamsBuilder::new();
    b.m_cost(s.memory_kib).t_cost(s.passes).p_cost(s.lanes).output_len(32);
    if let Some(ad) = ad {
        b.data(AssociatedData::new(ad).map_err(|_| VaultError::System)?);
    }
    let params = b.build().map_err(|_| VaultError::System)?;
    let blocks = params.block_count();
    let a2 = match secret {
        Some(k) => Argon2::new_with_secret(k, Algorithm::Argon2id, Version::V0x13, params).map_err(|_| VaultError::System)?,
        None => Argon2::new(Algorithm::Argon2id, Version::V0x13, params),
    };
    let mut memory: Vec<Block> = Vec::new();
    memory.try_reserve_exact(blocks).map_err(|_| VaultError::System)?;
    memory.resize(blocks, Block::new());
    let mut out = [0u8; 32];
    let r = a2.hash_password_into_with_memory(password, salt, &mut out, memory.as_mut_slice());
    for block in memory.iter_mut() {
        block.zeroize();
    }
    drop(memory);
    match r {
        Ok(()) => Ok(Key32(out)),
        Err(_) => {
            out.zeroize();
            Err(VaultError::System)
        }
    }
}

// ---------------------------------------------------------------- ESPW (§ 4.4, § 4.5)

pub const MAGIC: &[u8; 4] = b"ESPW";
pub const RECORD_LEN: usize = 164;
/// `Q` = bytes 0–72.
pub const Q_LEN: usize = 72;
const KDF_ARGON2ID: u8 = 1;

/// The readable fields of a password wrap: what a new computer asks Mentor for (§ 4.5).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PasswordWrapParams {
    pub vault_id: VaultId,
    pub generation: u32,
    pub settings: KdfSettings,
    pub salt: [u8; 32],
}

impl PasswordWrapParams {
    /// `Q`: magic through salt.
    pub fn q(&self) -> [u8; Q_LEN] {
        let mut q = [0u8; Q_LEN];
        q[..4].copy_from_slice(MAGIC);
        q[4] = 1;
        q[5] = KDF_ARGON2ID;
        q[8..24].copy_from_slice(&self.vault_id);
        q[24..28].copy_from_slice(&self.generation.to_be_bytes());
        q[28..32].copy_from_slice(&self.settings.memory_kib.to_be_bytes());
        q[32..36].copy_from_slice(&self.settings.passes.to_be_bytes());
        q[36..40].copy_from_slice(&self.settings.lanes.to_be_bytes());
        q[40..72].copy_from_slice(&self.salt);
        q
    }
}

/// PK and everything derived from it for one `Q`.
pub(crate) struct PasswordKeys {
    pub pk: Key32,
    pub wrap_key: Key32,
    pub commit: Key32,
    pub unlock_proof: Key32,
}

/// `PK = Argon2id(P = password, S = vault id ‖ salt, p, 32, m, t)` and its three siblings.
/// `q` must already have passed the settings check.
fn derive(password: &PasswordText, q: &[u8; Q_LEN]) -> Result<PasswordKeys> {
    let settings = KdfSettings { memory_kib: read_u32(q, 28), passes: read_u32(q, 32), lanes: read_u32(q, 36) };
    let mut salt = [0u8; 48];
    salt[..16].copy_from_slice(&q[8..24]);
    salt[16..].copy_from_slice(&q[40..72]);
    let pk = argon2id(password.as_bytes(), &salt, settings, None, None)?;
    Ok(PasswordKeys {
        wrap_key: kdf(pk.as_bytes(), label::PASSWORD_WRAP_KEY, q),
        commit: kdf(pk.as_bytes(), label::PASSWORD_WRAP_COMMIT, q),
        unlock_proof: kdf(pk.as_bytes(), label::PASSWORD_UNLOCK_PROOF, q),
        pk,
    })
}

pub(crate) fn derive_password_keys(password: &PasswordText, params: &PasswordWrapParams) -> Result<PasswordKeys> {
    check_settings(params.settings)?;
    derive(password, &params.q())
}

/// The unlock proof a new computer sends before Mentor returns the record (§ 4.5). Settings
/// below the floor or above the ceiling are refused before Argon2id runs.
pub fn unlock_proof(password: &PasswordText, params: &PasswordWrapParams) -> Result<Key32> {
    Ok(derive_password_keys(password, params)?.unlock_proof.clone())
}

pub(crate) fn seal_password_wrap_with(
    password: &PasswordText,
    params: &PasswordWrapParams,
    vk: &Key32,
    iv: &[u8; IV_LEN],
) -> Result<(Vec<u8>, Key32)> {
    let keys = derive_password_keys(password, params)?;
    let q = params.q();
    let mut r = Vec::with_capacity(RECORD_LEN);
    r.extend_from_slice(&q);
    r.extend_from_slice(keys.commit.as_bytes());
    r.extend_from_slice(iv);
    r.extend_from_slice(&gcm::seal(&keys.wrap_key, iv, vk.as_bytes(), &q));
    debug_assert_eq!(r.len(), RECORD_LEN);
    Ok((r, keys.unlock_proof.clone()))
}

/// A new password wrap of `vk` (setup, password change, re-wrap, full key change): a new
/// salt and IV from the OS every time (§ 4.3). Returns the record and its unlock proof.
pub fn seal_password_wrap(
    password: &PasswordText,
    vault_id: &VaultId,
    generation: u32,
    settings: KdfSettings,
    vk: &Key32,
) -> Result<(Vec<u8>, Key32)> {
    let params = PasswordWrapParams { vault_id: *vault_id, generation, settings, salt: rng::bytes::<32>()? };
    let iv = rng::bytes::<IV_LEN>()?;
    seal_password_wrap_with(password, &params, vk, &iv)
}

/// What an unlock gives: the generation and its VK.
#[derive(Debug)]
pub struct Unlocked {
    pub generation: u32,
    pub vk: Key32,
}

/// Opens a password wrap, § 4.5 steps 1–8 in order. The caller then raises its minimum
/// generation to the result's generation at once.
pub fn open_password_wrap(record: &[u8], typed: &str, expect_vault: &VaultId, min_generation: u32) -> Result<Unlocked> {
    let password = password_text(typed)?; // 1
    open_password_wrap_checked(record, &password, expect_vault, min_generation)
}

/// § 4.5 steps 2–8, for a password that already passed [`password_text`].
pub fn open_password_wrap_checked(
    record: &[u8],
    password: &PasswordText,
    expect_vault: &VaultId,
    min_generation: u32,
) -> Result<Unlocked> {
    if record.len() < 8 {
        return Err(VaultError::BadRecord);
    }
    if &record[..4] != MAGIC {
        return Err(VaultError::BadMagic);
    }
    match record[4] {
        0 => return Err(VaultError::BadVersion),
        1 => {}
        _ => return Err(VaultError::NewerVersion),
    }
    if record.len() != RECORD_LEN || record[5] != KDF_ARGON2ID || record[6] != 0 || record[7] != 0 {
        return Err(VaultError::BadRecord);
    }
    if !ct_eq(&record[8..24], expect_vault) {
        return Err(VaultError::WrongVault);
    }
    let generation = read_u32(record, 24);
    if generation < min_generation {
        return Err(VaultError::OldGeneration);
    }
    let settings = KdfSettings { memory_kib: read_u32(record, 28), passes: read_u32(record, 32), lanes: read_u32(record, 36) };
    check_settings(settings)?;
    let mut q = [0u8; Q_LEN];
    q.copy_from_slice(&record[..Q_LEN]);
    let keys = derive(password, &q)?;
    if !ct_eq(keys.commit.as_bytes(), &record[72..104]) {
        return Err(VaultError::WrongPassword);
    }
    let mut iv = [0u8; IV_LEN];
    iv.copy_from_slice(&record[104..116]);
    let vk = gcm::open_key(&keys.wrap_key, &iv, &record[116..164], &q)?;
    Ok(Unlocked { generation, vk })
}
