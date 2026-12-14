//! The esv1 KDF (§ 2.3), its labels (§ 3.2), object ids (§ 3.4) and the proof key (§ 3.5).

use hkdf::Hkdf;
use hmac::{Hmac, KeyInit, Mac};
use sha2_011::{Digest, Sha256};

use super::{bytes::u32_be, Key32, ObjectId, VaultId};

/// The 17 labels of § 3.2 (the last three are the pairing's, § 11.4). Case-sensitive ASCII, no 0x00.
pub mod label {
    pub const PASSWORD_WRAP_KEY: &str = "password wrap key";
    pub const PASSWORD_WRAP_COMMIT: &str = "password wrap commit";
    pub const PASSWORD_UNLOCK_PROOF: &str = "password unlock proof";
    pub const CODE_WRAP_KEY: &str = "code wrap key";
    pub const CODE_WRAP_COMMIT: &str = "code wrap commit";
    pub const CODE_UNLOCK_PROOF: &str = "code unlock proof";
    pub const OBJECT_ID: &str = "object id";
    pub const SERVER_AUTH: &str = "server auth";
    pub const DEVICE_NAME_KEY: &str = "device name key";
    pub const DEVICE_NAME_COMMIT: &str = "device name commit";
    pub const DK_WRAP_KEY: &str = "dk wrap key";
    pub const DK_WRAP_COMMIT: &str = "dk wrap commit";
    pub const UPLOAD_KEY: &str = "upload key";
    pub const UPLOAD_COMMIT: &str = "upload commit";
    pub const PAIR_CODE: &str = "pair code";
    pub const PAIR_BUNDLE_KEY: &str = "pair bundle key";
    pub const PAIR_BUNDLE_COMMIT: &str = "pair bundle commit";
}

/// `KDF(ikm, label, context)` = HKDF-SHA-256 with a salt of 32 zero bytes and
/// `info = "esv1 " ‖ label ‖ 0x00 ‖ context`, L = 32 (§ 2.3).
pub fn kdf(ikm: &[u8], label: &str, context: &[u8]) -> Key32 {
    debug_assert!(!label.as_bytes().contains(&0));
    let hk = Hkdf::<Sha256>::new(Some(&[0u8; 32]), ikm);
    let mut out = [0u8; 32];
    hk.expand_multi_info(&[b"esv1 ", label.as_bytes(), &[0u8], context], &mut out)
        .expect("32 bytes is a valid HKDF-SHA-256 length");
    Key32(out)
}

pub fn sha256(data: &[u8]) -> [u8; 32] {
    Sha256::digest(data).into()
}

pub fn hmac_sha256(key: &[u8], parts: &[&[u8]]) -> [u8; 32] {
    let mut mac = <Hmac<Sha256> as KeyInit>::new_from_slice(key).expect("HMAC takes any key length");
    for p in parts {
        mac.update(p);
    }
    mac.finalize().into_bytes().into()
}

/// `vaultId ‖ u32(g)`, the context of `object id` and `server auth`.
fn vault_context(vault_id: &VaultId, generation: u32) -> [u8; 20] {
    let mut c = [0u8; 20];
    c[..16].copy_from_slice(vault_id);
    c[16..].copy_from_slice(&u32_be(generation));
    c
}

/// Object kinds (§ 3.4, § 6.1).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Kind {
    Paper = 1,
    Index = 2,
}

impl Kind {
    pub fn from_byte(b: u8) -> Option<Kind> {
        match b {
            1 => Some(Kind::Paper),
            2 => Some(Kind::Index),
            _ => None,
        }
    }
}

/// The id key: `KDF(VK, "object id", vaultId ‖ u32(g))` (§ 3.4).
pub fn id_key(vk: &Key32, vault_id: &VaultId, generation: u32) -> Key32 {
    kdf(vk.as_bytes(), label::OBJECT_ID, &vault_context(vault_id, generation))
}

/// `objectId = HMAC-SHA-256(id key, u8(kind) ‖ keyName)` (§ 3.4). For a paper the key name
/// must be valid ([`check_key_name`]); the index's key name is empty.
pub fn object_id_with(id_key: &Key32, kind: Kind, key_name: &str) -> ObjectId {
    hmac_sha256(id_key.as_bytes(), &[&[kind as u8], key_name.as_bytes()])
}

/// A paper's object id, checking its key name first (`bad_key`).
pub fn paper_object_id(vk: &Key32, vault_id: &VaultId, generation: u32, key_name: &str) -> super::Result<ObjectId> {
    check_key_name(key_name)?;
    Ok(object_id_with(&id_key(vk, vault_id, generation), Kind::Paper, key_name))
}

/// The index's object id, `HMAC(id key, 0x02)`.
pub fn index_object_id(vk: &Key32, vault_id: &VaultId, generation: u32) -> ObjectId {
    object_id_with(&id_key(vk, vault_id, generation), Kind::Index, "")
}

/// `proof key = KDF(VK, "server auth", vaultId ‖ u32(g))` (§ 3.5).
pub fn proof_key(vk: &Key32, vault_id: &VaultId, generation: u32) -> Key32 {
    kdf(vk.as_bytes(), label::SERVER_AUTH, &vault_context(vault_id, generation))
}

/// A key name is NFC UTF-8 of 1–1024 bytes without U+0000 (§ 3.4); else `bad_key`.
pub fn check_key_name(key_name: &str) -> super::Result<()> {
    let n = key_name.len();
    if n == 0 || n > 1024 || key_name.contains('\0') || !unicode_normalization::is_nfc(key_name) {
        return Err(super::VaultError::BadKey);
    }
    Ok(())
}
